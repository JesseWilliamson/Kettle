"""Only hardcoded trusted fixtures. No cloud calls or user projects."""
import base64
import io
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tarfile
import tempfile
import unittest

HERE = Path(__file__).resolve().parent


class GuestTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cwd = Path(tmp.name)

    def ask(self, op, **kw):
        env = {"PATH":os.environ["PATH"], "HOME":str(self.cwd.parent)}
        for key in ("KETTLE_CHROMIUM","KETTLE_PLAYWRIGHT_PATH"):
            if key in os.environ:
                env[key] = os.environ[key]
        result = json.loads(subprocess.check_output(
            [sys.executable, "-I", HERE/"app_guest.py"], cwd=self.cwd, env=env,
            input=json.dumps(dict(op=op, **kw)).encode(),timeout=55))
        self.assertLessEqual(len(result["text"]),16000)
        return result

    def test_shell(self):
        self.assertTrue(self.ask("shell",command="echo result")["ok"])
        self.assertFalse(self.ask("shell",command="exit 1")["ok"])
        self.assertEqual(len(self.ask("shell",command="yes output | head -10000")["text"]),16000)

    def test_archive(self):
        self.assertTrue(self.ask("init",archive="")["ok"])
        name = "src/main.js"
        self.assertTrue(self.ask("write",path=name,content="hello")["ok"])
        (self.cwd/".env").write_text("hidden")
        (self.cwd/"linked").symlink_to(self.cwd/"src")
        for path in ["linked/main.js","../file","/etc","a/../x",".env","node_modules/x"]:
            self.assertFalse(self.ask("write",path=path,content="no")["ok"])
        self.assertEqual(self.ask("list")["text"],name)
        archive=self.ask("export")["archive"]
        self.setUp()
        self.assertTrue(self.ask("init",archive=archive)["ok"])
        self.assertEqual(self.ask("read",path=name)["text"],"hello")

    def test_strip_and_traversal(self):
        for path in ["repo/../unsafe","repo/ok"]:
            raw=io.BytesIO()
            with tarfile.open(fileobj=raw,mode="w:gz") as tar:
                tar.addfile(tarfile.TarInfo(path))
            result=self.ask("init",archive=base64.b64encode(raw.getvalue()).decode(),strip=True)
            self.assertEqual(result["ok"],path.endswith("ok"))
        self.assertTrue((self.cwd/"ok").is_file())

    def test_browser(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1",0))
            port=s.getsockname()[1]
        (self.cwd/"index.html").write_text("""<label>Name<input id="name"></label>
          <button onclick="document.querySelector('p').textContent='Hello '+document.querySelector('input').value">Greet</button><p></p>""")
        result=self.ask("preview",command=f"python3 -m http.server {port} --bind 127.0.0.1",
                        port=port,path="/",actions=[{"fill":"Name","value":"Jesse"},{"click":"Greet"},{"expect":"Hello Jesse"}])
        self.assertTrue(result["ok"],result["text"])
        self.assertIn("Hello Jesse",result["text"])
        data=base64.b64decode(result["preview"])
        self.assertLessEqual(len(data),400000)
        self.assertTrue(data.startswith(b"\x89PNG"))


if __name__=="__main__":
    unittest.main()
