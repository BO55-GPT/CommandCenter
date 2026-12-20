import hashlib
import ctypes
import os
from pathlib import Path
import re
import secrets
import shutil
import tempfile

from flask import abort, request, send_file

__all__ = ["BAD", "safe_name", "folders", "stamp", "receive", "deliver"]
BAD = re.compile(r'[\x00-\x1f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]')
RESERVED = re.compile(r"(?i)^(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(\.|$)")


def safe_name(name):
    if (not name or len(name.encode("utf-16-le")) > 360 or BAD.search(name)
            or name.endswith((" ", ".")) or RESERVED.match(name) or name.startswith(".")):
        abort(400, "Недопустимое имя файла")
    if Path(name).suffix.lower() in {".lnk",".scf",".url",".library-ms",".search-ms",".website",".desktop",".settingcontent-ms"} or name.lower() in {"desktop.ini","autorun.inf"}:
        name += ".download"
    return name


def folders(path, base):
    if not re.match(r"^[A-Za-z]:[\\/]", path) or ":" in path[2:] or "\0" in path:
        abort(400, "Нужен абсолютный путь к локальной папке Windows")
    dst = Path(path)
    if ctypes.windll.kernel32.GetDriveTypeW(dst.anchor) not in (2, 3):
        abort(400, "Выберите локальный диск")
    if any(p.is_symlink() or p.is_junction() for p in (dst, *dst.parents)):
        abort(400, "Папка не должна быть ссылкой")
    dst = dst.resolve()
    if dst.is_relative_to(base) or dst.is_relative_to(Path(__file__).parent) or "startup" in [s.lower() for s in dst.parts]:
        abort(400, "Выберите отдельную папку для загрузок")
    dst.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryFile(dir=dst):
        pass
    return dst


def stamp(st):
    return f"{st.st_dev}/{st.st_ino}/{st.st_size}/{st.st_mtime_ns}"


def receive(c, dst, name):
    if dst=="pc":
        folder = folders(c.folder,c.base)
    else:
        folder = c.base/"outbox"
        folder.mkdir(exist_ok=True)
    if shutil.disk_usage(folder).free < request.content_length + 128*1024**2:
        abort(507,"Недостаточно места")
    temp = folder/(secrets.token_hex(16)+".part")
    try:
        with temp.open("xb") as f:
            checksum = hashlib.sha256()
            while chunk := request.stream.read(256*1024):
                checksum.update(chunk)
                f.write(chunk)
            size = f.tell()
        if request.headers.get("X-SHA256",checksum.hexdigest()) != checksum.hexdigest():
            abort(400,"Контрольная сумма не совпала")
        if size != request.content_length:
            abort(400,"Передача прервана")
        with c.lock:
            for n in range(1000):
                label = name if not n else f"{Path(name).stem} ({n}){Path(name).suffix}"
                dest = folder/label if dst=="pc" else folder/(secrets.token_hex(16)+".bin")
                try:
                    # On Windows rename never overwrites an existing file.
                    temp.rename(dest)
                    break
                except FileExistsError:
                    continue
            else:
                abort(409, "Слишком много одноимённых файлов")
            try:
                return dict(c.add(dst,"file",label,size,dest),sha256=checksum.hexdigest())
            except Exception:
                dest.unlink(missing_ok=True)
                raise
    finally:
        temp.unlink(missing_ok=True)


def deliver(row):
    path = Path(row["path"])
    if not path.is_file() or path.is_symlink():
        abort(410,"Файл перемещён или удалён")
    f = path.open("rb")
    if stamp(os.fstat(f.fileno())) != row["stamp"]:
        f.close()
        abort(410,"Файл изменён после получения")
    response = send_file(f,mimetype="application/octet-stream",download_name=row["content"],
                         as_attachment=True,conditional=False,etag=False)
    response.content_length = row["size"]
    return response
