"""Single-action helper for the disposable Linux VM, never a host shell.

The VM is the security boundary. Only trusted fixtures may invoke this on a host.
"""
import base64
import gzip
import io
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tarfile
import tempfile
import threading

PACKED = 6 * 1024 * 1024
EXPANDED = 40 * 1024 * 1024
MAX_FILES = 15000
TEXT = 16000
SKIP = {
    ".git", ".svn", ".hg", "node_modules", ".next", ".nuxt", ".svelte-kit",
    ".output", ".turbo", ".parcel-cache", ".vite", "coverage", "dist", "build",
    ".cache", ".venv", "venv", "__pycache__", ".pytest_cache", "target",
    ".ssh", ".gnupg", ".aws", ".azure", ".docker", ".kube", ".npmrc",
    ".netrc", ".pypirc", ".git-credentials", ".ds_store", "playwright-report",
    "test-results", ".yarn-cache", ".npm", ".gradle", ".terraform",
}
SECRET = re.compile(
    r"(^|[._-])(secrets?|credentials?|passwords?|tokens?|id_rsa|id_ed25519|"
    r"private[-_]?keys?|service[-_]?account|keystore|keychain)([._-]|$)"
    r"|\.(pem|p12|pfx|jks|key|pyc|log|sqlite3?|db|tfstate)$|^\.env"
)
SENSITIVE = re.compile(
    rb"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|sk-proj-)"
    rb"[A-Za-z0-9_-]{16,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"
)


def check(condition, message="Invalid request"):
    if not condition:
        raise ValueError(message)


def exclude(part):
    lower = part.lower()
    return lower in SKIP or SECRET.search(lower)


def parts(name):
    check(isinstance(name, str) and 0 < len(name) <= 1024 and "\\" not in name and
          not re.search(r"[\x00-\x1f\x7f:]", name), "Unsafe project path")
    names = name.split("/")
    check(len(names) <= 64 and all(p not in ("", ".", "..") and len(p.encode()) <= 255
                                   for p in names), "Unsafe project path")
    return names


def target(names):
    path = Path()
    for name in names:
        path /= name
        check(not path.is_symlink(), "Symlinks are not supported")
    return path


def restore(payload, strip):
    check(not any(Path().iterdir()), "Workspace must be empty")
    if payload == "":
        return "Started an empty workspace"
    check(isinstance(payload, str) and len(payload) <= PACKED * 4 // 3,
          "Archive exceeds 6 MiB")
    packed = base64.b64decode(payload, validate=True)
    with gzip.GzipFile(fileobj=io.BytesIO(packed)) as gz:
        raw = gz.read(EXPANDED + 1)
    check(len(raw) <= EXPANDED, "Expanded archive exceeds 40 MiB")
    root = None
    seen = set()
    files = []
    total = 0
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as tar:
        for index, member in enumerate(tar):
            check(index < MAX_FILES, "Too many archive entries")
            names = parts(member.name.rstrip("/"))
            if strip:
                if root is None:
                    root = names[0]
                check(names[0] == root, "Multiple archive roots")
                names = names[1:]
            if member.isdir():
                continue
            check(names and member.isreg() and not member.issparse(),
                  "Only ordinary project files are supported")
            if any(exclude(p) for p in names):
                continue
            path = target(names)
            check(path not in seen, "Duplicate archive entry")
            seen.add(path)
            total += member.size
            check(0 <= member.size and total <= EXPANDED, "Too much file data")
            data = tar.extractfile(member).read()
            check(len(data) == member.size and not SENSITIVE.search(data),
                  "Invalid file or suspected credential in archive")
            files.append((path, data, member.mode & 0o111))
    for path, data, executable in files:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as f:
            f.write(data)
        path.chmod(0o755 if executable else 0o644)
    return f"Restored {len(files)} source files"


def sources():
    count = 0
    for parent, folders, files in os.walk("."):
        folders[:] = sorted(d for d in folders if not exclude(d)
                            and not (Path(parent) / d).is_symlink())
        for name in sorted(files):
            path = Path(parent) / name
            if exclude(name) or not stat.S_ISREG(path.lstat().st_mode):
                continue
            parts(str(path))
            count += 1
            check(count <= MAX_FILES, "Too many project files")
            yield path


def archive():
    raw = io.BytesIO()
    count = 0
    with tarfile.open(mode="w", fileobj=raw) as tar:
        for path in sources():
            with open_regular(path) as f:
                data = f.read(EXPANDED - raw.tell() + 1)
            check(raw.tell() + len(data) <= EXPANDED, "Expanded source exceeds 40 MiB")
            check(not SENSITIVE.search(data), "Suspected credential in source")
            info = tarfile.TarInfo(str(path))
            info.size = len(data)
            info.mode = 0o755 if path.stat().st_mode & 0o111 else 0o644
            tar.addfile(info, io.BytesIO(data))
            check(raw.tell() <= EXPANDED, "Expanded source exceeds 40 MiB")
            count += 1
    check(raw.tell() <= EXPANDED, "Expanded source exceeds 40 MiB")
    check(count > 0, "Nothing to save")
    compressed = gzip.compress(raw.getvalue(), compresslevel=4, mtime=0)
    check(len(compressed) <= PACKED, "Source archive exceeds 6 MiB")
    return dict(archive=base64.b64encode(compressed).decode(), text=f"Saved {count} files")


def open_regular(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError("Not a regular file")
    return os.fdopen(fd, "rb")


def stream_tail(pipe, tail):
    with pipe:
        while True:
            data = pipe.read1(8192)
            if not data:
                return
            tail.extend(data)
            del tail[:-32000]


def run(job, preview):
    command = job.get("command")
    check(isinstance(command, str) and command.strip() and len(command) <= 16000)
    if preview:
        port = job.get("port")
        route = job.get("path") or "/"
        check(type(port) is int and 1 <= port <= 65535, "Invalid port")
        check(isinstance(route, str) and re.match(r"^/(?!/)", route)
              and "\\" not in route and len(route) <= 2048, "Invalid preview path")
    tail = bytearray()
    proc = subprocess.Popen(["/bin/sh", "-c", command], start_new_session=True,
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT)
    reader = threading.Thread(target=stream_tail, args=(proc.stdout, tail), daemon=True)
    reader.start()
    result = {}
    try:
        if preview:
            probe = subprocess.run(["node", str(Path(__file__).with_name("app_browser.cjs")),
                                    str(port), route], input=json.dumps(job.get("actions", [])).encode(),
                                   capture_output=True, timeout=45)
            check(probe.returncode == 0, "Browser probe failed")
            result = json.loads(probe.stdout)
            if proc.poll() is not None:
                result.update(ok=False, text="Preview server exited before verification")
        else:
            code = proc.wait(timeout=90)
            result = dict(ok=code == 0, text=f"Exit {code}")
    except subprocess.TimeoutExpired:
        result = dict(ok=False, text="Preview timed out" if preview else "Command timed out")
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait()
        reader.join(timeout=0.5)
    log = tail.decode(errors="replace")
    result["text"] += "\n" + log[-(TEXT-1-min(len(result["text"]),8000)):]
    return result


def action(job):
    op = job["op"]
    if op == "init":
        return dict(text=restore(job.get("archive", ""), job.get("strip", False)))
    if op == "list":
        return dict(text="\n".join(str(p) for p in sources()) or "(empty workspace)")
    if op == "export":
        return archive()
    if op in ("shell", "preview"):
        return run(job, op == "preview")
    check(op in ("read", "write"), "Unknown action")
    names = parts(job["path"])
    check(not any(exclude(p) for p in names), "Excluded path")
    path = target(names)
    if op == "read":
        with open_regular(path) as f:
            content = f.read(TEXT * 4 + 1)
        check(b"\0" not in content and not SENSITIVE.search(content),
              "Binary or sensitive file")
        return dict(text=content.decode(errors="replace"))
    data = job["content"].encode()
    check(len(data) <= 1024 * 1024 and not SENSITIVE.search(data),
          "File too large or sensitive")
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    os.chmod(tmp.name, 0o755 if path.is_file() and os.access(path, os.X_OK) else 0o644)
    os.replace(tmp.name, path)
    return dict(text=f"Wrote {len(data)} bytes to {path}")


if __name__ == "__main__":
    try:
        result = action(json.load(sys.stdin))
        result.setdefault("ok", True)
        if len(result["text"]) > TEXT:
            result["text"] = result["text"][:TEXT-16] + "\n… [truncated]"
    except Exception as exc:
        result = dict(ok=False, text=str(exc)[:TEXT] or "Action failed")
    print(json.dumps(result))
