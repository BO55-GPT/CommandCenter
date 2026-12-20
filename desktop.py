import ctypes
from ctypes import wintypes as wt
from datetime import datetime, timedelta, timezone
import logging
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import webbrowser

from cheroot.wsgi import Server
from cheroot.ssl.builtin import BuiltinSSLAdapter
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec
from PIL import Image, ImageDraw
import pystray

from metrics import lan
from service import Center, create_app, PORT, LOCAL

BASE = Path(os.environ["LOCALAPPDATA"])/"CommandCenter"
BASE.mkdir(exist_ok=True)
if sys.stderr is None:
    # pythonw has no console. Cheroot writes rejected TLS handshakes here.
    sys.stderr = open(os.devnull, "w", encoding="utf-8")
logging.basicConfig(filename=BASE/"center.log", level=logging.WARNING, encoding="utf-8",
                    format="%(asctime)s %(message)s")


def certificate(c):
    public, private = c.base/"lan.crt", c.base/"lan.key"
    ip = c.interface.ip
    now = datetime.now(timezone.utc)
    try:
        cert = x509.load_pem_x509_certificate(public.read_bytes())
        names = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName)
        if ip not in names.value.get_values_for_type(x509.IPAddress) or cert.not_valid_after_utc < now+timedelta(days=1) or not private.exists():
            raise ValueError()
    except (OSError,ValueError,x509.ExtensionNotFound):
        key = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,"Command Center")])
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
                .public_key(key.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(now-timedelta(hours=1)).not_valid_after(now+timedelta(days=180))
                .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip)]),False)
                .add_extension(x509.ExtendedKeyUsage([x509.ExtendedKeyUsageOID.SERVER_AUTH]),False)
                .sign(key,hashes.SHA256()))
        private.write_bytes(key.private_bytes(ser.Encoding.PEM,ser.PrivateFormat.PKCS8,ser.NoEncryption()))
        public.write_bytes(cert.public_bytes(ser.Encoding.PEM))
    c.fingerprint = cert.fingerprint(hashes.SHA256()).hex(":").upper()
    return BuiltinSSLAdapter(str(public),str(private))


def copy_text(text):
    kernel,user = ctypes.windll.kernel32,ctypes.windll.user32
    kernel.GlobalAlloc.argtypes, kernel.GlobalAlloc.restype = [wt.UINT,ctypes.c_size_t],wt.HGLOBAL
    kernel.GlobalLock.argtypes, kernel.GlobalLock.restype = [wt.HGLOBAL],ctypes.c_void_p
    kernel.GlobalFree.argtypes = kernel.GlobalUnlock.argtypes = [wt.HGLOBAL]
    user.SetClipboardData.argtypes, user.SetClipboardData.restype = [wt.UINT,wt.HANDLE],wt.HANDLE
    user.OpenClipboard.argtypes = [wt.HWND]
    user.GetDesktopWindow.restype = wt.HWND
    data = (text+"\0").encode("utf-16-le")
    for _ in range(10):
        if user.OpenClipboard(user.GetDesktopWindow()):
            break
        time.sleep(0.04)
    else:
        return False
    h = kernel.GlobalAlloc(2,len(data))
    try:
        ptr = kernel.GlobalLock(h)
        if ptr:
            ctypes.memmove(ptr,data,len(data))
            kernel.GlobalUnlock(h)
            if user.EmptyClipboard() and user.SetClipboardData(13,h):
                h = None
                return True
        return False
    finally:
        if h:
            kernel.GlobalFree(h)
        user.CloseClipboard()


def icon_image():
    image = Image.new("RGB",(512,512),"#0d1530")
    draw = ImageDraw.Draw(image)
    for n in range(400):
        draw.line((55,56+n,457,56+n), (28,38,47))
    mask = Image.new("L",image.size)
    ImageDraw.Draw(mask).rounded_rectangle((55,56,457,455),110,fill=255)
    image = Image.composite(image,Image.new("RGB",image.size,"#0d1530"),mask)
    draw = ImageDraw.Draw(image)
    for i,h in enumerate([86,176,262,142,78]):
        x = 119+i*59
        draw.rounded_rectangle((x,256-h//2,x+38,256+h//2),19,fill="#76dfce" if i==2 else "#ecf2f4")
    image.save(BASE/"icon.png")
    return image


def serve(addr, app, tls=None):
    server = Server((addr,PORT), app, numthreads=5, request_queue_size=16, timeout=30)
    server.max_request_body_size = 4*1024**3
    server.max_request_header_size = 32768
    if tls:
        server.ssl_adapter = tls
    server.prepare()
    threading.Thread(target=server.serve,daemon=True).start()
    return server


def main():
    kernel = ctypes.windll.kernel32
    kernel.CreateMutexW.restype = wt.HANDLE
    mutex = kernel.CreateMutexW(None,False,r"Local\CommandCenter8765")
    duplicate = kernel.GetLastError()==183
    c = Center(BASE,*lan())

    def show():
        url = LOCAL+"/#pc="+c.issue_launch()
        for location in ("ProgramFiles(x86)","ProgramFiles"):
            exe = Path(os.environ[location])/r"Microsoft\Edge\Application\msedge.exe"
            if exe.is_file():
                subprocess.Popen([str(exe),"--app="+url],creationflags=subprocess.CREATE_NO_WINDOW)
                return
        webbrowser.open(url)

    if duplicate:
        show()
        return
    image = icon_image()
    app = create_app(c)
    servers = [serve("127.0.0.1",app)]
    if c.interface:
        try:
            servers.append(serve(str(c.interface.ip),app,certificate(c)))
        except Exception:
            logging.exception("LAN unavailable")
            c.interface = None
    c.start()
    icon = pystray.Icon("CommandCenter",image,"Command Center",menu=pystray.Menu(
        pystray.MenuItem("Открыть Command Center",show,default=True),
        pystray.MenuItem(c.url or "Только этот компьютер",None,enabled=False),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Завершить работу",lambda icon:icon.stop())))

    def notify(name,kind,value,auto):
        if kind=="alert":
            icon.notify(name+" · "+value,"Command Center")
            return
        note = "Получен файл" if kind=="file" else "Получен текст"
        if auto and kind!="file":
            note = "Текст скопирован" if copy_text(value) else "Буфер обмена занят"
        icon.notify(note+" · "+name,"AirLink")

    c.notify = notify
    def ready(tray):
        tray.visible = True
        show()
    try:
        icon.run(ready)
    finally:
        c.inspector.close()
        for s in servers:
            s.stop()
        kernel.CloseHandle(wt.HANDLE(mutex))


if __name__=="__main__":
    try:
        if sys.argv[1:]==["--self-test"]:
            import tempfile
            import urllib.request
            with tempfile.TemporaryDirectory() as tmp:
                BASE=Path(tmp)
                icon_image()
                c=Center(BASE,*lan())
                if c.interface:
                    certificate(c)
                app=create_app(c)
                threading.Thread(target=c.monitor.run,daemon=True).start()
                time.sleep(3)
                with app.test_client() as test:
                    assert test.get("/",base_url=LOCAL).status_code==200
                    assert test.get("/static/ui.js",base_url=LOCAL).status_code==200
                    assert c.monitor.buffer and c.monitor.buffer[-1]["cores"]
                c.db.close()
        else:
            main()
    except Exception as exc:
        logging.exception("Startup failed")
        if "--self-test" in sys.argv:
            sys.exit(1)
        ctypes.windll.user32.MessageBoxW(None,f"{exc}\nЖурнал: {BASE/'center.log'}","Command Center",16)
