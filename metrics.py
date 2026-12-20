"""One sampler shared by all clients. Readings are always nullable."""
import collections
import ctypes
import ipaddress
import json
import logging
import socket
import subprocess
import threading
import time
import winreg

import psutil
import pynvml as nv


def attempt(fn, *args):
    try:
        return fn(*args)
    except Exception:
        return None


def lan():
    stats = psutil.net_if_stats()
    options = []
    private = [ipaddress.ip_network(cidr) for cidr in ("192.168.0.0/16","10.0.0.0/8","172.16.0.0/12")]
    for name, entries in psutil.net_if_addrs().items():
        if not stats.get(name) or not stats[name].isup:
            continue
        if not any(a.family == psutil.AF_LINK and a.address for a in entries):
            continue
        if any(s in name.lower() for s in ("virtual", "vethernet", "vpn", "tun", "tap", "vmware", "hyper-v")):
            continue
        for a in entries:
            if a.family == socket.AF_INET and a.netmask:
                addr = ipaddress.ip_interface(f"{a.address}/{a.netmask}")
                if any(addr.network.subnet_of(net) for net in private):
                    options.append((int("*" in name), name, addr))
    return min(options)[1:] if options else (None, None)


def physical_disks():
    ps = r"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-PhysicalDisk | Select-Object DeviceId,FriendlyName,@{n='Type';e={[string]$_.MediaType}} | ConvertTo-Json -Compress"
    output = subprocess.check_output(["powershell.exe","-NoProfile","-NonInteractive","-Command",ps],
                                     timeout=12, encoding="utf-8-sig", stderr=subprocess.DEVNULL,
                                     creationflags=subprocess.CREATE_NO_WINDOW)
    items = json.loads(output)
    return items if isinstance(items, list) else [items]


def cpu_name():
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as reg:
        return " ".join(winreg.QueryValueEx(reg, "ProcessorNameString")[0].split())


class Clock:
    """Windows performance counter, reported as % of nominal frequency."""
    def __init__(self):
        self.dll = ctypes.WinDLL("pdh")
        self.query, self.counter = ctypes.c_void_p(), ctypes.c_void_p()
        self.base = psutil.cpu_freq().max
        if self.dll.PdhOpenQueryW(None, 0, ctypes.byref(self.query)):
            raise OSError()
        path = r"\Processor Information(_Total)\% Processor Performance"
        if self.dll.PdhAddEnglishCounterW(self.query, path, 0, ctypes.byref(self.counter)):
            self.dll.PdhCloseQuery(self.query)
            raise OSError()

    def read(self):
        class Value(ctypes.Structure):
            _fields_ = [("status", ctypes.c_ulong), ("number", ctypes.c_double)]
        v = Value()
        if self.dll.PdhCollectQueryData(self.query):
            return
        if not self.dll.PdhGetFormattedCounterValue(self.counter, 0x8200, None, ctypes.byref(v)):
            if v.status in (0, 1) and 0 < v.number < 500 and self.base:
                return round(v.number * self.base / 100)


class Monitor:
    def __init__(self, adapter):
        self.adapter = adapter
        self.info = dict(pc=socket.gethostname(), cpu=attempt(cpu_name), gpu=None,
                         adapter=adapter, disk="Все диски", nominal=attempt(lambda: psutil.cpu_freq().max))
        self.buffer = collections.deque(maxlen=3600)
        self.minutes = collections.deque(maxlen=1440)
        self.bucket = []
        self.network = {}
        self.volumes = []
        self.info.update(physical=psutil.cpu_count(False),logical=psutil.cpu_count(),boot=psutil.boot_time())
        self.lock = threading.Lock()
        self.previous = {}
        self.disks = []
        self.gpu = None
        self.clock = None

    def detect_disks(self):
        disks = attempt(physical_disks) or []
        ssd = [d for d in disks if d["Type"] == "SSD"]
        if ssd:
            self.disks = ["PhysicalDrive"+str(d["DeviceId"]) for d in ssd]
            self.info["disk"] = "SSD · " + ", ".join(d["FriendlyName"] for d in ssd)

    def counters(self, now, kind, pair):
        old = self.previous.get(kind)
        self.previous[kind] = now, pair
        if old and pair and old[1] and 0 < now - old[0] < 4:
            return [round((a-b)/(now-old[0])) if a >= b else None for a,b in zip(pair, old[1])]
        return [None, None]

    def sample(self):
        now = time.monotonic()
        cores = attempt(psutil.cpu_percent, None, True) or []
        ram = attempt(psutil.virtual_memory)
        video = attempt(nv.nvmlDeviceGetMemoryInfo, self.gpu) if self.gpu is not None else None
        util = attempt(nv.nvmlDeviceGetUtilizationRates, self.gpu) if self.gpu is not None else None
        interfaces = attempt(psutil.net_io_counters, True) or {}
        net = interfaces.get(self.adapter)
        self.network = {name:[*self.counters(now,"nic:"+name,(v.bytes_recv,v.bytes_sent)),v.bytes_recv,v.bytes_sent]
                        for name,v in interfaces.items()}
        if not self.volumes or len(self.bucket)==0:
            self.volumes = []
            for part in attempt(psutil.disk_partitions) or []:
                if "cdrom" in part.opts or "remote" in part.opts:
                    continue
                d=attempt(psutil.disk_usage,part.mountpoint)
                if d:
                    self.volumes.append([part.mountpoint,d.total,d.free])
        swap=attempt(psutil.swap_memory)
        watts=attempt(nv.nvmlDeviceGetPowerUsage,self.gpu) if self.gpu is not None else None
        reasons=attempt(nv.nvmlDeviceGetCurrentClocksThrottleReasons,self.gpu) if self.gpu is not None else None
        enc=attempt(nv.nvmlDeviceGetEncoderUtilization,self.gpu) if self.gpu is not None else None
        dec=attempt(nv.nvmlDeviceGetDecoderUtilization,self.gpu) if self.gpu is not None else None
        disks = attempt(psutil.disk_io_counters, True) or {}
        drives = [disks.get(d) for d in self.disks] if self.disks else list(disks.values())
        values = None
        if drives and all(drives):
            values = (sum(d.read_bytes for d in drives), sum(d.write_bytes for d in drives))
        read, write = self.counters(now, "disk", values)
        down, up = self.counters(now, "net", (net.bytes_recv, net.bytes_sent) if net else None)

        def sensor(fn, flag):
            return attempt(fn, self.gpu, flag) if self.gpu is not None else None

        return dict(t=round(time.time()*1000), cores=cores,
                    cpu=round(sum(cores)/len(cores),1) if cores else None,
                    mhz=attempt(self.clock.read) if self.clock else None,
                    ram=ram.percent if ram else None, used=ram.total-ram.available if ram else None,
                    total=ram.total if ram else None, gpu=util.gpu if util else None,
                    temp=sensor(nv.nvmlDeviceGetTemperature, nv.NVML_TEMPERATURE_GPU),
                    graphics=sensor(nv.nvmlDeviceGetClockInfo, nv.NVML_CLOCK_GRAPHICS),
                    memory=sensor(nv.nvmlDeviceGetClockInfo, nv.NVML_CLOCK_MEM),
                    vram=video.used if video else None, capacity=video.total if video else None,
                    watts=round(watts/1000,1) if watts is not None else None,
                    fan=attempt(nv.nvmlDeviceGetFanSpeed,self.gpu) if self.gpu is not None else None,
                    throttle=int(bool(reasons & 0x60)) if reasons is not None else None,
                    encoder=enc[0] if enc else None,decoder=dec[0] if dec else None,
                    swap=swap.used if swap else None, processes=len(psutil.pids()),
                    read=read, write=write, down=down, up=up)

    def history(self, since, span):
        cutoff = max(since, time.time()*1000 - 1000*span)
        with self.lock:
            rows = []
            for item in reversed(self.minutes if span>3600 else self.buffer):
                if item["t"] <= cutoff:
                    break
                rows.append(item)
        rows.reverse()
        return rows

    def run(self):
        threading.Thread(target=self.detect_disks, daemon=True).start()
        self.clock = attempt(Clock)
        attempt(nv.nvmlInit)
        self.gpu = attempt(nv.nvmlDeviceGetHandleByIndex, 0)
        if self.gpu is not None:
            self.info["gpu"] = attempt(nv.nvmlDeviceGetName, self.gpu)
        psutil.cpu_percent(percpu=True)
        self.sample()
        deadline = time.monotonic()
        while True:
            deadline = max(deadline+1, time.monotonic())
            time.sleep(max(0, deadline-time.monotonic()))
            try:
                sample = self.sample()
                with self.lock:
                    self.buffer.append(sample)
                    self.bucket.append(sample)
                    if len(self.bucket)>=60:
                        minute={"t":sample["t"],"cores":sample["cores"]}
                        for k in sample.keys()-minute.keys():
                            vals=[v[k] for v in self.bucket if v.get(k) is not None]
                            minute[k]=round(sum(vals)/len(vals),2) if vals else None
                        self.minutes.append(minute)
                        self.bucket.clear()
            except Exception:
                logging.exception("Sampling failed")
