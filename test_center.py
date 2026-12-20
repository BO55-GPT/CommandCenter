import ipaddress
from pathlib import Path
import tempfile
import time
import unittest
from urllib.parse import quote

from limits import decode_limits
from service import Center, create_app, LOCAL


class Tests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.c = Center(self.root/"state",None,ipaddress.ip_interface("192.0.2.3/24"))
        self.addCleanup(self.c.db.close)
        self.c.put("folder",str(self.root/"files"))
        self.app = create_app(self.c)
        self.app.testing = True
        self.pc = self.app.test_client()
        self.mobile = self.app.test_client()
        self.key = self.c.issue_launch()
        self.assertEqual(self.call(self.pc,"login",{"code":self.key}).status_code,200)

    def call(self, client, endpoint, payload=None, name=None, ip=None):
        pc = client is self.pc
        url = LOCAL if pc else self.c.url
        options = dict(base_url=url, environ_overrides={"REMOTE_ADDR":ip or ("127.0.0.1" if pc else "192.0.2.5")},
                       headers={"Origin":url,"X-Center":"1"})
        if name is not None:
            options["headers"]["X-Name"] = quote(name)
            return client.post("/api/"+endpoint,data=payload,content_type="application/octet-stream",**options)
        if payload is None:
            return client.get("/api/"+endpoint,**options)
        return client.post("/api/"+endpoint,json=payload,**options)

    def pair(self,client,name):
        pair = self.call(self.pc,"pair",{}).json
        login = {"code":pair["code"],"name":name}
        self.assertEqual(self.call(client,"login",login).status_code,200)
        self.assertEqual(self.call(client,"login",login).status_code,403)
        return self.call(client,"hello").json["me"]["id"]

    def test_auth(self):
        self.assertEqual(self.call(self.pc,"login",{"code":self.key}).status_code,403)
        self.assertEqual(self.call(self.mobile,"state").status_code,401)
        self.assertEqual(self.call(self.mobile,"hello",ip="198.51.100.2").status_code,403)
        self.assertEqual(self.pc.post("/api/pair",base_url=LOCAL,json={}).status_code,403)
        self.assertEqual(self.pc.get("/api/state",base_url="http://example.test:8765").status_code,403)
        code = self.call(self.pc,"pair",{}).json["code"]
        for _ in range(5):
            self.assertEqual(self.call(self.mobile,"login",{"name":"m","code":"bad"}).status_code,403)
        self.assertEqual(self.call(self.mobile,"login",{"name":"m","code":code}).status_code,403)
        code = self.call(self.pc,"pair",{}).json["code"]
        self.c.ticket["expires"] = time.time()-2
        self.assertEqual(self.call(self.mobile,"login",{"name":"m","code":code}).status_code,403)
        device = self.pair(self.mobile,"Phone")
        self.assertEqual(self.call(self.mobile,"settings",{"auto":True}).status_code,403)
        self.assertEqual(self.call(self.mobile,"pair",{}).status_code,403)
        self.call(self.pc,"settings",{"device":device,"revoke":True})
        self.assertEqual(self.call(self.mobile,"state").status_code,401)

    def test_files(self):
        self.pair(self.mobile,"Phone")
        for bad in ["..\\a.txt","../a","file:stream","con.txt","lpt1","NUL","abc.","a/b","abc ",".env"]:
            self.assertEqual(self.call(self.mobile,"upload/pc",b"1",bad).status_code,400,bad)
        for data in (b"file1",b"file2"):
            self.assertEqual(self.call(self.mobile,"upload/pc",data,"тест.txt").status_code,200)
        self.assertEqual((self.root/"files"/"тест.txt").read_bytes(),b"file1")
        self.assertEqual((self.root/"files"/"тест (1).txt").read_bytes(),b"file2")
        third = self.app.test_client()
        self.pair(third,"Tablet")
        self.assertFalse(self.call(third,"messages").json)
        self.assertEqual(self.call(third,"file/1").status_code,404)
        (self.root/"files"/"тест.txt").write_bytes(b"replacement")
        self.assertEqual(self.call(self.mobile,"file/1").status_code,410)
        self.assertEqual(self.call(self.pc,"settings",{"folder":r"\\example\files"}).status_code,400)
        self.assertEqual(self.call(self.pc,"settings",{"folder":str(self.root/"new")}).status_code,200)

    def test_text(self):
        device = self.pair(self.mobile,"iPad")
        seen = []
        self.c.notify = lambda *args: seen.append(args)
        for kind in ("text","prompt","code","link"):
            self.assertEqual(self.call(self.mobile,"text",dict(kind=kind,content="https://example.org",dst="pc")).status_code,200)
            self.assertFalse(seen[-1][-1])
        self.call(self.pc,"settings",dict(device=device,auto=True))
        self.call(self.mobile,"text",dict(kind="text",content="Hi",dst="pc"))
        self.assertTrue(seen[-1][-1])
        self.assertEqual(self.call(self.mobile,"text",dict(kind="link",content="file:///C:/",dst="pc")).status_code,400)

    def test_battery_and_integrity(self):
        key=self.call(self.pc,"battery-key",dict(name="Tablet")).json["key"]
        opts=dict(base_url=self.c.url,environ_overrides={"REMOTE_ADDR":"192.0.2.8"},
                  headers={"Authorization":"Bearer "+key})
        self.assertEqual(self.mobile.post("/api/battery",json={"level":45},**opts).status_code,200)
        self.assertEqual(self.mobile.get("/api/state",**opts).status_code,401)
        self.call(self.pc,"battery-key",dict(name="Tablet",remove=True))
        self.assertEqual(self.mobile.post("/api/battery",json={"level":45},**opts).status_code,403)
        self.pair(self.mobile,"Tablet")
        opts["headers"]={"X-Center":"1","X-Name":"test.bin","X-SHA256":"invalid"}
        self.assertEqual(self.mobile.post("/api/upload/pc",data=b"test",content_type="application/octet-stream",**opts).status_code,400)
        self.assertFalse(list((self.root/"files").iterdir()))

    def test_frame_math(self):
        from inspector import frame_stats
        stats=frame_stats([10]*999+[100])
        self.assertEqual(stats["rare"],10)
        self.assertAlmostEqual(stats["low"],52.63)
        self.assertEqual(stats["maximum"],100)

    def test_limits(self):
        v = {"300":{"left":25,"reset":int(time.time())+600}}
        self.call(self.pc,"settings",dict(manual=v))
        self.assertEqual(self.call(self.pc,"state").json["quotas"]["values"],v)
        sample = dict(primary=dict(windowDurationMins=300,usedPercent=75,resetsAt=v["300"]["reset"]),
                      secondary=dict(windowDurationMins=60,usedPercent=10))
        self.assertEqual(decode_limits({"rateLimits":sample}),v)
        self.assertFalse(decode_limits({"rateLimits":dict(sample,limitId="other")}))


if __name__=="__main__":
    unittest.main()
