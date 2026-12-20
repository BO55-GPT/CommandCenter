import hashlib
import io
import ipaddress
import json
import logging
from pathlib import Path
import re
import secrets
import inspector
import sqlite3
import threading
import time
from urllib.parse import unquote

from flask import Flask, abort, g, jsonify, request, send_file
from werkzeug.exceptions import HTTPException
import qrcode

from limits import Quotas
from metrics import Monitor
from storage import BAD, safe_name, folders, stamp, receive, deliver

PORT = 8765
LOCAL = f"http://127.0.0.1:{PORT}"
COOKIE = "cc_device"


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


class Center:
    def __init__(self, base, adapter, interface):
        self.base = base.resolve()
        self.base.mkdir(parents=True, exist_ok=True)
        self.monitor = Monitor(adapter)
        self.quotas = Quotas()
        self.interface = interface
        self.fingerprint = None
        self.notify = lambda *args: None
        self.lock = threading.RLock()
        self.db = sqlite3.connect(self.base/"center.db", check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS options (k TEXT PRIMARY KEY, v TEXT);
            CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, name TEXT, token TEXT UNIQUE, auto INTEGER);
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, src TEXT, dst TEXT,
                sender TEXT, recipient TEXT, kind TEXT, content TEXT, size INTEGER, path TEXT, stamp TEXT);
        """)
        if not self.get("pc"):
            self.put("pc", secrets.token_urlsafe(32))
        self.ticket = None
        self.battery_keys=self.get("batteryKeys",{})
        self.last = {}
        self.revision = time.time_ns()//1000
        self.uploads = threading.BoundedSemaphore(2)

    @property
    def url(self):
        return f"https://{self.interface.ip}:{PORT}" if self.interface else None

    @property
    def folder(self):
        return self.get("folder", str(Path.home()/"Downloads"/"AirLink"))

    def get(self, k, default=None):
        with self.lock:
            row = self.db.execute("SELECT v FROM options WHERE k=?", (k,)).fetchone()
            return json.loads(row[0]) if row else default

    def put(self, k, value):
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO options VALUES (?,?)", (k, json.dumps(value)))

    def start(self):
        self.inspector.start()
        threading.Thread(target=self.warnings,daemon=True).start()
        threading.Thread(target=self.monitor.run, daemon=True).start()
        threading.Thread(target=self.quotas.run, args=(lambda: self.get("manual"),), daemon=True).start()

    def warnings(self):
        while True:
            time.sleep(10)
            limits=self.get("alerts",{})
            if not limits or not self.monitor.buffer:
                continue
            latest=self.monitor.buffer[-1]
            with self.lock:
                batteries=[h[-1][1] for h in self.inspector.battery.values() if h and time.time()-h[-1][0]<3600]
            quota=[q["left"] for q in (self.get("manual") or self.quotas.status["values"]).values()
                   if not q.get("reset") or q["reset"]>time.time()]
            for k,value,label in [("temp",latest["temp"],"GPU °C"),("ram",latest["ram"],"RAM %"),
                    ("battery",min(batteries,default=None),"Заряд %"),("quota",min(quota,default=None),"Codex %")]:
                threshold=limits.get(k)
                if threshold and value is not None and (value>=threshold if k in ("temp","ram") else value<=threshold):
                    if time.time()-self.inspector.last_alert.get(k,0)>1800:
                        self.inspector.last_alert[k]=time.time()
                        self.notify(label,"alert",str(value),False)

    def issue_launch(self):
        code = secrets.token_urlsafe(32)
        self.put("launch", [digest(code), time.time()+60])
        return code

    def who(self, token, local):
        if not token:
            return
        with self.lock:
            if local and secrets.compare_digest(digest(token), digest(self.get("pc"))):
                return dict(id="pc", name="Windows", auto=False)
            if not local:
                row = self.db.execute("SELECT id,name,auto FROM devices WHERE token=?", (digest(token),)).fetchone()
                return dict(row) if row else None

    def devices(self):
        with self.lock:
            rows = [dict(row) for row in self.db.execute("SELECT id,name,auto FROM devices")]
            return [dict(id="pc", name="Windows", auto=False)] + rows

    def prune(self, before):
        paths = self.db.execute("SELECT path FROM messages WHERE dst!='pc' AND kind='file' AND id<=?", (before,)).fetchall()
        self.db.execute("DELETE FROM messages WHERE id<=?", (before,))
        for row in paths:
            try:
                path = Path(row["path"])
                if path.parent == self.base/"outbox" and path.suffix==".bin":
                    path.unlink(missing_ok=True)
            except OSError:
                logging.warning("Outbox file busy")

    def add(self, dst, kind, content, size, path=None):
        with self.lock:
            me = self.who(request.cookies.get(COOKIE), g.local)
            if not me:
                abort(403)
            targets = {d["id"]: d["name"] for d in self.devices()}
            if dst not in targets or dst == me["id"]:
                abort(400, "Выберите подключённое устройство")
            cur = self.db.execute("INSERT INTO messages VALUES(NULL,?,?,?,?,?,?,?,?,?,?)",
                (int(time.time()),me["id"],dst,me["name"],targets[dst],kind,content,size,
                 str(path) if path else None, stamp(path.stat()) if path else None))
            self.revision += 1
            if cur.lastrowid % 100 == 0:
                self.prune(cur.lastrowid-1000)
        if dst == "pc":
            try:
                self.notify(me["name"], kind, content, me["auto"])
            except Exception:
                logging.exception("Windows integration")
        return {"ok": True}


def create_app(center):
    app = Flask(__name__,static_folder="static")
    app.config.update(MAX_CONTENT_LENGTH=4*1024**3)
    c = center

    def require_pc():
        if not g.local or not g.me or g.me["id"] != "pc":
            abort(403)

    inspector.register(app,c,require_pc)

    def data():
        value = request.get_json()
        if not isinstance(value,dict):
            abort(400)
        return value

    @app.before_request
    def guard():
        addr = ipaddress.ip_address(request.remote_addr)
        g.local = addr == ipaddress.ip_address("127.0.0.1")
        expected = LOCAL if g.local else c.url
        if not expected or (not g.local and (addr not in c.interface.network or not request.is_secure)):
            abort(403)
        if request.host_url.rstrip("/") != expected:
            abort(403)
        if request.method not in ("GET","HEAD"):
            if request.headers.get("Origin",expected) != expected or (request.endpoint!="battery_post" and request.headers.get("X-Center") != "1"):
                abort(403)
        if request.endpoint != "upload":
            request.max_content_length = 512*1024
        g.me = c.who(request.cookies.get(COOKIE), g.local)
        if request.endpoint not in ("index","static","login","hello","icon","battery_post") and not g.me:
            abort(401, "Требуется подключение")

    @app.after_request
    def headers(res):
        res.headers.update({"Cache-Control":"no-store", "X-Content-Type-Options":"nosniff",
            "Content-Security-Policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
            "Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"})
        return res

    @app.errorhandler(HTTPException)
    def error(exc):
        return jsonify(error=exc.description), exc.code

    @app.errorhandler(OSError)
    def disk_error(exc):
        logging.warning("Filesystem error %s", exc.errno)
        return jsonify(error="Проверьте доступ к папке, длину пути и свободное место"), 409

    @app.get("/")
    def index():
        return app.send_static_file("index.html")

    @app.get("/icon.png")
    def icon():
        return send_file(c.base/"icon.png")

    @app.get("/api/hello")
    def hello():
        return dict(local=g.local, me=g.me)

    @app.post("/api/login")
    def login():
        body = data()
        code = str(body.get("code",""))
        with c.lock:
            if g.local:
                launch, expires = c.get("launch", ["",0])
                if time.time()>expires or not secrets.compare_digest(digest(code),launch):
                    abort(403, "Откройте Command Center из трея")
                c.put("launch",["",0])
                token = c.get("pc")
            else:
                name = str(body.get("name","")).strip()
                if not name or len(name)>32 or BAD.search(name) or name.lower()=="windows":
                    abort(400, "Введите имя устройства до 32 символов")
                ticket = c.ticket
                if not ticket or ticket["expires"] <= time.time():
                    abort(403, "Создайте новый код на ПК")
                if not secrets.compare_digest(digest(code),digest(ticket["code"])):
                    ticket["attempts"] -= 1
                    if not ticket["attempts"]:
                        c.ticket = None
                    abort(403, "Неверный код")
                if any(d["name"].casefold()==name.casefold() for d in c.devices()):
                    abort(409, "Имя занято. Выберите другое или удалите прежнее устройство на ПК")
                token = secrets.token_urlsafe(32)
                c.db.execute("INSERT INTO devices VALUES(?,?,?,0)", (secrets.token_hex(10),name,digest(token)))
                c.ticket = None
                c.revision += 1
        res = jsonify(ok=True)
        res.set_cookie(COOKIE,token,max_age=3600*24*180,httponly=True,secure=not g.local,samesite="Strict")
        return res

    @app.post("/api/pair")
    def pair():
        require_pc()
        with c.lock:
            if not c.url:
                abort(409,"Нет доступного подключения к локальной сети")
            if data().get("cancel"):
                c.ticket = None
                return dict(ok=True)
            c.ticket = dict(code=f"{secrets.randbelow(10**8):08d}", expires=int(time.time())+120, attempts=5)
            return c.ticket

    @app.get("/api/qr")
    def qr():
        require_pc()
        with c.lock:
            if not c.ticket or c.ticket["expires"] <= time.time():
                abort(410)
            img = qrcode.make(c.url+"/#pair="+c.ticket["code"],box_size=8,border=4)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        buf.seek(0)
        return send_file(buf,mimetype="image/png")

    @app.post("/api/battery-key")
    def battery_key():
        require_pc()
        name=str(data().get("name","")).strip()
        if not name or len(name)>32 or BAD.search(name):
            abort(400)
        with c.lock:
            if data().get("remove"):
                c.battery_keys.pop(name,None)
                c.inspector.battery.pop(name,None)
                key=None
            else:
                key=secrets.token_urlsafe(32)
                c.battery_keys[name]=digest(key)
            c.put("batteryKeys",c.battery_keys)
        return dict(key=key)

    @app.post("/api/battery")
    def battery_post():
        if g.local or not request.headers.get("Authorization","").startswith("Bearer "):
            abort(403)
        token=digest(request.headers["Authorization"][7:])
        with c.lock:
            name=next((k for k,v in c.battery_keys.items() if secrets.compare_digest(v,token)),None)
            if not name:
                abort(403)
            level=data().get("level")
            charging=data().get("charging")
            if type(level) not in (float,int) or not 0<=level<=100 or type(charging) not in (bool,type(None)):
                abort(400)
            history=c.inspector.battery.setdefault(name,[])
            if history and time.time()-history[-1][0]<5:
                abort(429)
            history.append([int(time.time()),level,charging])
            del history[:-144]
        return dict(ok=True)

    @app.get("/api/batteries")
    def batteries():
        require_pc()
        with c.lock:
            return jsonify([dict(name=n,history=c.inspector.battery.get(n,[])) for n in c.battery_keys])

    @app.post("/api/settings")
    def settings():
        require_pc()
        body = data()
        if "alerts" in body:
            alerts=body["alerts"]
            if not isinstance(alerts,dict) or any(k not in {"temp","ram","battery","quota"} or type(v)!=int or not 0<=v<=120 for k,v in alerts.items()):
                abort(400)
            c.put("alerts",alerts)
        elif "folder" in body:
            c.put("folder", str(folders(str(body["folder"]),c.base)))
        elif "manual" in body:
            manual = body["manual"]
            if manual is not None:
                if not isinstance(manual,dict) or not manual or not set(manual)<= {"300","10080"}:
                    abort(400)
                for v in manual.values():
                    if (not isinstance(v,dict) or type(v.get("left")) not in (int,float)
                        or not 0 <= v["left"] <= 100 or type(v.get("reset")) is not int
                        or not 0 < v["reset"] < 10**11):
                        abort(400, "Проверьте процент и время сброса")
            c.put("manual",manual)
            c.quotas.refresh.set()
        elif "device" in body:
            with c.lock:
                target = str(body["device"])
                if "name" in body:
                    name=str(body["name"]).strip()
                    if not name or len(name)>32 or BAD.search(name) or any(d["name"].casefold()==name.casefold() for d in c.devices()):
                        abort(400,"Недопустимое или занятое имя")
                    c.db.execute("UPDATE devices SET name=? WHERE id=?", (name,target))
                elif body.get("revoke"):
                    c.db.execute("DELETE FROM devices WHERE id=?", (target,))
                else:
                    c.db.execute("UPDATE devices SET auto=? WHERE id=?", (int(body.get("auto") is True),target))
                c.revision += 1
        elif body.get("clear"):
            with c.lock:
                c.prune(2**62)
                c.revision += 1
        else:
            abort(400)
        return dict(ok=True)

    @app.get("/api/state")
    def state():
        since = request.args.get("since",0,type=int)
        span = min(86400,max(60,request.args.get("span",60,type=int)))
        manual = c.get("manual")
        q = dict(values=manual,manual=True) if manual else c.quotas.status
        with c.lock:
            c.last[g.me["id"]] = time.time()
            devices = c.devices()
            for d in devices:
                d["online"] = d["id"]=="pc" or time.time()-c.last.get(d["id"],0)<8
                if not g.local:
                    d.pop("auto",None)
            if q.get("updated") and q["values"] and (not c.inspector.usage or c.inspector.usage[-1][0]!=q["updated"]):
                c.inspector.usage.append([q["updated"],q["values"]])
            return dict(alerts=c.get("alerts",{}) if g.local else {},info=c.monitor.info, extra=c.inspector.extra, quotasHistory=list(c.inspector.usage)[-12:],
                        network=c.monitor.network if g.local else {}, volumes=c.monitor.volumes if g.local else [],
                        latest=c.monitor.buffer[-1] if c.monitor.buffer else None, samples=c.monitor.history(since,span), quotas=q,
                        devices=devices, revision=c.revision, url=c.url if g.local else None,
                        folder=c.folder if g.local else None, fingerprint=c.fingerprint if g.local else None,
                        pairing=bool(c.ticket and c.ticket["expires"]>time.time()) if g.local else False)

    @app.post("/api/text")
    def text():
        body = data()
        kind, value = body.get("kind"), body.get("content")
        if kind not in ("text","code","link","prompt") or not isinstance(value,str) or not value.strip() or "\0" in value or len(value)>65536:
            abort(400,"Введите от 1 до 65 536 символов")
        if kind=="link" and not re.fullmatch(r"https?://[^\s]+",value,re.I):
            abort(400, "Нужен адрес с http:// или https://")
        return c.add(str(body.get("dst")),kind,value,len(value.encode()))

    @app.post("/api/upload/<dst>")
    def upload(dst):
        if request.mimetype != "application/octet-stream" or request.content_length is None:
            abort(400, "Требуется размер файла")
        if dst == g.me["id"] or dst not in {d["id"] for d in c.devices()}:
            abort(400,"Получатель недоступен")
        name = safe_name(unquote(request.headers.get("X-Name","")))
        if not c.uploads.acquire(False):
            abort(429,"Две передачи уже выполняются")
        try:
            return receive(c, dst, name)
        finally:
            c.uploads.release()

    @app.get("/api/messages")
    def messages():
        with c.lock:
            me = g.me["id"]
            before = request.args.get("before",2**62,type=int)
            rows = c.db.execute("""SELECT id,ts,src,dst,sender,recipient,kind,content,size
                FROM messages WHERE (src=? OR dst=?) AND id<? ORDER BY id DESC LIMIT 30""",
                (me,me,min(2**62,max(0,before))))
            return jsonify([dict(r) for r in rows])

    @app.get("/api/file/<int:item>")
    def download(item):
        with c.lock:
            row = c.db.execute("SELECT * FROM messages WHERE id=? AND kind='file'",(item,)).fetchone() if item<2**63 else None
        if not row or g.me["id"] not in (row["src"],row["dst"]):
            abort(404)
        return deliver(row)

    return app
