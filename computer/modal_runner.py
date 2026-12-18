"""Trusted bridge. User code is passed only to the remote interpreter via stdin."""
from pathlib import Path
import json
import signal
import sys

import modal
from modal.stream_type import StreamType

GUEST = """import json,sys
payload=json.load(sys.stdin)
exec(compile(payload['program'],'assignment.py','exec'),{'data':payload['data'],'__name__':'__main__'})
"""


def dispatch(job, sdk=modal):
    dev = set(job)=={"files","suite"} and job["suite"] in ("node","python")
    if not dev and set(job)!={"program","data"}:
        raise ValueError()
    source = Path(__file__).with_name("guest.py").read_text() if dev else GUEST
    image = (sdk.Image.from_registry("node:24-bookworm-slim", add_python="3.12").entrypoint([])
             if dev and job["suite"]=="node" else sdk.Image.debian_slim(python_version="3.12"))
    app = sdk.App.lookup("kettle-computers", create_if_missing=True)
    vm = sdk.Sandbox.create(
        app=app, image=image,
        runtime="vm", block_network=True, timeout=45,
        cpu=(0.5, 1.0), memory=(512, 1024),
    )
    try:
        proc = vm.exec("python", "-I", "-c", source, text=False,
                       timeout=25, stderr=StreamType.DEVNULL)
        proc.stdin.write(json.dumps(job).encode())
        proc.stdin.write_eof()
        proc.stdin.drain()
        output = bytearray()
        for chunk in proc.stdout:
            if len(output) + len(chunk) > 32000:
                raise ValueError("report too long")
            output.extend(chunk)
        if proc.wait() != 0 or not output.strip():
            raise RuntimeError("no report")
        return output.decode()
    finally:
        vm.terminate(wait=True)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    try:
        job = json.load(sys.stdin)
        print(json.dumps({"report": dispatch(job)}))
    except Exception:
        sys.exit(1)
