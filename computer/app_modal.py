"""Trusted, single-run Modal client. Only fixed RPC entrypoints run on the host."""
import json
from pathlib import Path
import signal
import sys
import modal
from modal.stream_type import StreamType


def image(sdk):
    base = Path(__file__).resolve().parent
    return (sdk.Image.from_registry("node:24-bookworm-slim", add_python="3.12")
            .entrypoint([])
            .apt_install("chromium", "git", "fonts-liberation", "ca-certificates")
            .run_commands("mkdir -p /opt/kettle /project",
                          "npm install --prefix /opt/kettle --ignore-scripts --no-audit --no-fund playwright-core@1.56.1")
            .add_local_file(base / "app_browser.cjs", "/opt/kettle/app_browser.cjs", copy=True)
            .add_local_file(base / "app_guest.py", "/opt/kettle/app_guest.py", copy=True))


def invoke(vm, job):
    if job.get("op") not in ("init", "list", "read", "write", "shell", "preview", "export"):
        raise ValueError()
    p = vm.exec("python", "-I", "/opt/kettle/app_guest.py", workdir="/project",
                stderr=StreamType.DEVNULL, timeout=110, text=False)
    payload = json.dumps(job, ensure_ascii=False).encode()
    for i in range(0, len(payload), 512*1024):
        p.stdin.write(payload[i:i+512*1024])
        p.stdin.drain()
    p.stdin.write_eof()
    p.stdin.drain()
    output = bytearray()
    limit = 9_000_000 if job["op"] == "export" else 900_000
    for block in p.stdout:
        if len(output)+len(block) > limit:
            raise ValueError()
        output.extend(block)
    if p.wait() != 0:
        raise RuntimeError()
    data = json.loads(output)
    result = dict(ok=data.get("ok") is True, text=str(data.get("text", ""))[:16000])
    for op, key in (("preview", "preview"), ("export", "archive")):
        if op == job["op"] and isinstance(data.get(key), str):
            result[key] = data[key]
    return result


def session(lines, send, sdk=modal):
    options = json.loads(next(lines))
    if type(options.get("online")) is not bool:
        raise ValueError()
    app = sdk.App.lookup("kettle-computers", create_if_missing=True)
    vm = sdk.Sandbox.create(app=app, image=image(sdk), runtime="vm",
                            block_network=not options["online"], timeout=900,
                            cpu=(0.5, 2.0), memory=(1024, 4096))
    try:
        send(dict(ok=True, text="Ready"))
        for line in lines:
            job = json.loads(line)
            if job["op"] == "close":
                break
            send(invoke(vm, job))
    finally:
        vm.terminate(wait=True)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    try:
        session(iter(sys.stdin), lambda result: print(json.dumps(result), flush=True))
    except Exception:
        sys.exit(1)
