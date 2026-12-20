"""Exercise the actual servers in temporary profiles. Requires Playwright and Edge."""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import psutil
import time
import desktop
import service
service.PORT=desktop.PORT=18765
service.LOCAL=desktop.LOCAL="http://127.0.0.1:18765"


def check():
    Path(".qa").mkdir(exist_ok=True)
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        desktop.BASE = root/"test"
        c = desktop.Center(desktop.BASE,*desktop.lan())
        assert c.url
        c.put("folder",str(root/"received"))
        desktop.icon_image()
        app = desktop.create_app(c)
        local = desktop.serve("127.0.0.1",app)
        lan = desktop.serve(str(c.interface.ip),app,desktop.certificate(c))
        c.start()
        try:
            process=psutil.Process()
            process.cpu_percent()
            time.sleep(6)
            print("Idle CPU total %",process.cpu_percent()/psutil.cpu_count(),"RSS MiB",process.memory_info().rss/2**20)
            print("Sensors",list(c.inspector.extra),"NVML",[(k,v) for k,v in c.monitor.buffer[-1].items() if k in ("temp","fan","watts","encoder","decoder","throttle")])
            subprocess.run(["node","qa.cjs"],check=True,env={**os.environ,"TEST_DIR":tmp,"TEST_PC":c.issue_launch(),"TEST_LAN":c.url})
            print("Active CPU total %",process.cpu_percent()/psutil.cpu_count(),"RSS MiB",process.memory_info().rss/2**20)
        finally:
            local.stop()
            lan.stop()
            c.db.close()


if __name__=="__main__":
    check()
