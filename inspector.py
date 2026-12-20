"""Optional read-only hardware sources, independent of the one-second sampler."""
import collections
import csv
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time

import psutil
from flask import abort, request


def query(code):
    exe = Path(os.environ["SystemRoot"])/"System32/WindowsPowerShell/v1.0/powershell.exe"
    raw = subprocess.check_output([str(exe), "-NoProfile", "-NonInteractive", "-Command",
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference='SilentlyContinue';"+code+
        " | ConvertTo-Json -Compress -Depth 5"], timeout=22, stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW)
    return json.loads(raw.decode("utf-8-sig") or "null")


INVENTORY = r"""
[ordered]@{
 Windows=(Get-CimInstance Win32_OperatingSystem|select Caption,Version,BuildNumber)
 BIOS=(Get-CimInstance Win32_BIOS|select Manufacturer,SMBIOSBIOSVersion)
 Board=(Get-CimInstance Win32_BaseBoard|select Manufacturer,Product)
 CPU=(Get-CimInstance Win32_Processor|select Name,NumberOfCores,NumberOfLogicalProcessors,L2CacheSize,L3CacheSize)
 GPU=@(Get-CimInstance Win32_VideoController|select Name,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate)
 RAM=@(Get-CimInstance Win32_PhysicalMemory|select Manufacturer,Speed,ConfiguredClockSpeed,SMBIOSMemoryType,@{n='GiB';e={$_.Capacity/1GB}})
 Storage=@(Get-PhysicalDisk|ForEach-Object {
 $r=$_|Get-StorageReliabilityCounter
 [ordered]@{Model=$_.FriendlyName;Type=[string]$_.MediaType;Bus=[string]$_.BusType;GiB=[math]::Round($_.Size/1GB,1);Health=[string]$_.HealthStatus;Hours=$r.PowerOnHours;Wear=$r.Wear}
 })
 Network=@(Get-NetAdapter -Physical|select InterfaceDescription,LinkSpeed)
}
"""
THERMAL = r"""
[ordered]@{
 Hardware=@(foreach($ns in 'LibreHardwareMonitor','OpenHardwareMonitor'){
 Get-CimInstance -Namespace ("root\"+$ns) -ClassName Sensor | Where-Object {$_.SensorType -in 'Temperature','Fan','Power','Voltage','Control','Clock','Load'} | Select-Object Name,SensorType,Value,Identifier,@{n='Source';e={$ns}}
 })
 Zones=@(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature | Where-Object {$_.CurrentTemperature -gt 0} | ForEach-Object {$i++;[ordered]@{Name="Zone $i";Value=($_.CurrentTemperature/10-273.15);SensorType="Temperature";Source="ACPI";Identifier=$i}})
 Disks=@(Get-PhysicalDisk|ForEach-Object {
 $r=$_|Get-StorageReliabilityCounter
 if($r.Temperature -gt 0){[ordered]@{Name=$_.FriendlyName;Value=$r.Temperature;SensorType='Temperature';Source='Storage';Identifier=[string]$_.DeviceId}}
 })
}
"""


def frame_stats(durations):
    if not durations:
        return {}
    values = sorted(durations,reverse=True)
    def rate(frames):
        return round(1000*len(frames)/sum(frames),2)
    return dict(avg=rate(values),minimum=rate(values[:1]),maximum=rate(values[-1:]),
                low=rate(values[:math.ceil(len(values)*.01)]),
                rare=rate(values[:math.ceil(len(values)*.001)]))


class Inspector:
    def __init__(self,c):
        self.c=c
        self.inventory={}
        self.extra={}
        self.processes=[]
        self.until=0
        self.capture=None
        self.current={}
        self.status="PresentMon.exe" if shutil.which("PresentMon.exe") else "PresentMon.exe отсутствует в PATH"
        self.last_alert={}
        self.usage=collections.deque(maxlen=288)
        self.battery={}
        self.sessions=c.get("sessions",[])

    def start(self):
        for f in (self.hardware,self.tasks):
            threading.Thread(target=f,daemon=True).start()

    def hardware(self):
        try:
            self.inventory=query(INVENTORY) or {}
        except Exception:
            pass
        while True:
            readings={}
            try:
                data=query(THERMAL) or {}
                for item in (data.get("Hardware") or [])+(data.get("Disks") or [])+(data.get("Zones") or []):
                    v=item["Value"]
                    if isinstance(v,(int,float)) and math.isfinite(v):
                        key=f'{item["Source"]} {item["Identifier"]} · {item["Name"]}'
                        readings[key]=dict(value=round(v,2),kind=item["SensorType"],time=int(time.time()))
            except Exception:
                pass
            self.extra=readings
            time.sleep(8 if readings else 60)

    def tasks(self):
        previous={}
        while True:
            if time.monotonic()<self.until:
                rows=[]
                now=time.time()
                latest={}
                for p in psutil.process_iter():
                    try:
                        with p.oneshot():
                            name=p.name()
                            if not p.pid:
                                continue
                            cpu=p.cpu_percent()/psutil.cpu_count()
                            io=p.io_counters()
                            total=io.read_bytes+io.write_bytes
                            latest[p.pid]=(now,total)
                            old=previous.get(p.pid)
                            rate=round((total-old[1])/(now-old[0])) if old and now>old[0] and total>=old[1] else None
                            rows.append(dict(name=name,pid=p.pid,cpu=round(cpu,1) if old else None,
                                 ram=p.memory_info().rss,io=rate,seconds=int(now-p.create_time())))
                    except (psutil.Error,OSError):
                        continue
                previous=latest
                self.processes=sorted(rows,key=lambda x:x["cpu"] or 0,reverse=True)
            else:
                previous={}
            time.sleep(2)

    def run_capture(self,pid,name):
        from array import array
        frames=array("f")
        points=[]
        start=time.time()
        self.status="Ожидание кадров"
        try:
            with subprocess.Popen([shutil.which("PresentMon.exe"),"--process_id",str(pid),
                 "--output_stdout","--terminate_on_proc_exit","--no_console_stats"],
                 stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,encoding="utf-8",errors="replace",
                 creationflags=subprocess.CREATE_NO_WINDOW) as proc:
                self.capture=proc
                last=start
                offset=0
                for row in csv.DictReader(proc.stdout):
                    try:
                        ms=float(row.get("MsBetweenPresents") or row.get("CPUFrameTime") or row.get("FrameTime"))
                    except (TypeError,ValueError):
                        continue
                    if ms<=0 or not math.isfinite(ms):
                        continue
                    frames.append(ms)
                    now=time.time()
                    if now-last>=1:
                        part=frames[offset:]
                        sample=self.c.monitor.history(0,3)
                        s=sample[-1] if sample else {}
                        points.append(dict(t=int(now),fps=frame_stats(part)["avg"],ms=round(sum(part)/len(part),2),
                              **{k:s.get(k) for k in ("cpu","gpu","temp","used","vram","watts","throttle")}))
                        self.current=dict(name=name,start=int(start),points=points[-120:])
                        self.status="Запись"
                        offset=len(frames)
                        last=now
                    if len(frames)>=2000000 or len(points)>=10800:
                        proc.terminate()
                        break
                if proc.poll() is None:
                    proc.wait(timeout=3)
        except Exception:
            if self.capture and self.capture.poll() is None:
                self.capture.terminate()
        finally:
            self.status="Завершено" if frames else "Нет кадров. Проверьте права ETW и версию PresentMon"
            if frames:
                report=dict(name=name,start=int(start),duration=round(time.time()-start),points=points,**frame_stats(frames))
                self.sessions=([report]+self.sessions)[:8]
                self.c.put("sessions",self.sessions)
            self.current={}
            self.capture=None

    def close(self):
        if self.capture:
            self.capture.terminate()


def register(app,c,require_pc):
    x=Inspector(c)
    c.inspector=x

    @app.get("/api/inspector")
    def inspect():
        require_pc()
        x.until=time.monotonic()+6
        return dict(inventory=x.inventory,processes=x.processes,status=x.status,current=x.current,
                    running=bool(x.capture),available=bool(shutil.which("PresentMon.exe")),
                    sessions=[{k:v for k,v in r.items() if k!="points"} for r in x.sessions])

    @app.get("/api/report/<int:index>")
    def report(index):
        require_pc()
        if index>=len(x.sessions):
            abort(404)
        return x.sessions[index]

    @app.post("/api/capture")
    def capture():
        require_pc()
        pid=request.get_json().get("pid")
        if pid is None:
            x.close()
        else:
            target=next((p for p in x.processes if p["pid"]==pid),None)
            if not target or x.capture or not shutil.which("PresentMon.exe"):
                abort(409)
            threading.Thread(target=x.run_capture,args=(pid,target["name"]),daemon=True).start()
        return dict(ok=True)
