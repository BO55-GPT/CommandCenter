"""Build a self-contained, unsigned Windows x64 folder and verify it outside the checkout."""
import hashlib
from importlib import metadata
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

VERSION="2.0.0-beta.1"
ROOT=Path(__file__).resolve().parent
os.chdir(ROOT)
if sys.platform!="win32" or sys.maxsize<2**32:
    raise SystemExit("Use 64-bit Windows Python 3.12")
from PIL import Image
import desktop
out=ROOT/"dist"/"CommandCenter"
work=ROOT/"build"
work.mkdir(exist_ok=True)
desktop.BASE=work
desktop.icon_image().save(work/"app.ico",sizes=[(16,16),(32,32),(48,48),(128,128),(256,256)])
subprocess.run([sys.executable,"-m","PyInstaller","--noconfirm","--clean","--onedir","--windowed",
    "--log-level","WARN","--noupx","--name","CommandCenter","--icon","build/app.ico",
    "--add-data","static;static","--exclude-module","pystray","--hidden-import","six",
    "--hidden-import","queue","--hidden-import","PIL.IcoImagePlugin","--hidden-import","PIL.PngImagePlugin",
    "--copy-metadata","cheroot","--copy-metadata","jaraco.functools","desktop.py"],check=True)
# Keep the LGPL tray package separately replaceable, including its Python source.
shutil.copytree(Path(desktop.pystray.__file__).parent,out/"_internal"/"pystray",
                ignore=shutil.ignore_patterns("__pycache__","*.pyc"))
notices=out/"licenses"
notices.mkdir()
for name in "pystray pyinstaller pillow cheroot jaraco.functools more-itertools packaging six click colorama cryptography psutil qrcode Flask Werkzeug MarkupSafe Jinja2 itsdangerous blinker cffi pycparser".split():
    d=metadata.distribution(name)
    for f in d.files or []:
        if f.name.lower().startswith(("license","copying")) and ".dist-info" in str(f):
            shutil.copyfile(d.locate_file(f),notices/(name+"-"+f.name))
nv=Path(metadata.distribution("nvidia-ml-py").locate_file("pynvml.py"))
(notices/"NVIDIA.txt").write_text(nv.read_text(encoding="utf-8").split("#####")[1],encoding="utf-8")
shutil.copyfile(Path(sys.base_prefix)/"LICENSE.txt",notices/"Python.txt")
for file in ("LICENSE","THIRD_PARTY_NOTICES.md","README.md","README.ru.md"):
    if Path(file).exists():
        shutil.copyfile(file,out/file)
for file in out.rglob("*"):
    if file.is_file():
        if file.suffix.lower() in {".key",".pem",".db",".log",".crt",".sqlite",".pfx",".env"}:
            raise ValueError(file.name)
        raw=file.read_bytes().lower()
        # The upstream cryptography wheel contains Rust source locations from
        # its own GitHub runner. Ignore only that exact upstream path prefix
        # in the scan, and only for the unmodified installed extension.
        if os.getenv("GITHUB_ACTIONS")=="true" and file.name=="_rust.pyd":
            vendor=metadata.distribution("cryptography").locate_file("cryptography/hazmat/bindings/_rust.pyd")
            if file.read_bytes()!=vendor.read_bytes():
                raise ValueError("Unexpected cryptography extension")
            raw=raw.replace(b"c:\\users\\runneradmin\\.cargo\\registry\\src\\",b"")
        for value in (str(Path.home()),os.environ["USERNAME"]+"\\",os.environ["USERNAME"]+"/","-----BEGIN PRIVATE KEY-----"):
            if any(value.lower().encode(enc) in raw for enc in ["utf-8","utf-16le"]):
                raise ValueError("Private path or key: "+file.name)
archive=ROOT/"dist"/f"CommandCenter-{VERSION}-win-x64.zip"
with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED) as z:
    for file in sorted(out.rglob("*")):
        if file.is_file():
            z.write(file,file.relative_to(out.parent))
with tempfile.TemporaryDirectory() as tmp:
    with zipfile.ZipFile(archive) as z:
        z.extractall(tmp)
    exe=Path(tmp)/"CommandCenter"/"CommandCenter.exe"
    # A slow storage query can outlive the sampler. Its inherited working
    # directory must not hold the extracted directory open on Windows.
    subprocess.run([exe,"--self-test"],cwd=Path(tmp).parent,check=True,timeout=45)
checksum=hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix(".zip.sha256").write_text(checksum+"  "+archive.name+"\n",encoding="ascii")
print(archive,checksum)
