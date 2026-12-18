"""This file is sent as source to the disposable VM. Never import it on the host."""
import json
import pathlib
import re
import subprocess
import sys
import tempfile

job = json.load(sys.stdin)
with tempfile.TemporaryDirectory() as work:
    for name, content in job["files"].items():
        rel = pathlib.PurePosixPath(name)
        if rel.is_absolute() or any(p.startswith(".") for p in rel.parts):
            raise ValueError()
        path = pathlib.Path(work) / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content.encode())
    node = job["suite"] == "node"
    command = ["node", "--test", "--test-reporter=tap"] if node else [sys.executable, "-m", "unittest", "discover"]
    with tempfile.TemporaryFile() as log:
        try:
            outcome = subprocess.run(command, cwd=work, stdin=subprocess.DEVNULL,
                                     stdout=log, stderr=subprocess.STDOUT, timeout=18)
            code = outcome.returncode
            log.seek(max(0,log.tell()-6000))
            text = log.read(6000).decode(errors="replace")
            pattern = r"^# pass [1-9]\d*\s*$" if node else r"^Ran [1-9]\d* tests? in "
            if code == 0 and (not re.search(pattern,text,re.M) or
                              (not node and re.search(r"OK \(skipped=(\d+)\)",text) and
                               re.search(r"Ran (\d+)",text)[1]==re.search(r"skipped=(\d+)",text)[1])):
                code, text = 2, "No passing tests detected.\n" + text
        except subprocess.TimeoutExpired:
            code, text = 124, "Test command timed out."
        print(json.dumps(dict(exit=code,log=text),ensure_ascii=False))
