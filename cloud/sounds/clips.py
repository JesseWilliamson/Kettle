# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2"]
# ///
"""Makes public/sounds: one short recording for each speech sound.

    uv run cloud/sounds/clips.py [folder with originals, named by their SHA-1]

clips.json beside this file lists the recordings on Wikimedia Commons. People
there replace each other's files, so each is named with its SHA-1: other bytes
under the same address are refused, and the credit stays the right one. All are
made equally loud and cut to where there is a sound. Needs ffmpeg.
"""
import hashlib, json, pathlib, subprocess, sys, time, urllib.error, urllib.request

import numpy as np

HERE = pathlib.Path(__file__).parent
ROOT = HERE.parent.parent
# Browsers keep the files for ever: a changed recording needs a new folder.
VERSION = "1"
RATE = 44_100
LEVEL_DB, PEAK_DB = -18, -1.5


def fetch(url: str) -> bytes:
    while True:
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "speech-sound-clips/1.0"}), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            # Commons names the wait, and it can be ten minutes.
            wait = int(e.headers.get("retry-after") or 600)
            print(f"  asked to wait {wait} s", flush=True)
            time.sleep(wait + 1)


def original(clip: dict, kept: pathlib.Path) -> bytes:
    file = kept / clip["sha1"]
    data = file.read_bytes() if file.exists() else fetch(clip["url"])
    if hashlib.sha1(data).hexdigest() != clip["sha1"]:
        raise SystemExit(f"{clip['title']} isn't the recording it was. Look at its history on Commons, and whose the new one is.")
    if not file.exists():
        kept.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        time.sleep(20)
    return data


def even(x: np.ndarray) -> np.ndarray:
    piece = RATE // 100
    loud = np.array([np.sqrt(np.mean(x[i : i + piece] ** 2)) for i in range(0, len(x) - piece, piece)])
    heard = np.flatnonzero(loud > loud.max() * 0.02)
    x = x[max(0, heard[0] * piece - RATE // 25) : (heard[-1] + 1) * piece + RATE // 12].copy()
    rise, fall = RATE // 125, RATE // 33
    x[:rise] *= np.linspace(0, 1, rise)
    x[-fall:] *= np.linspace(1, 0, fall)
    # The level of the voice, not of the pauses in "pa … apa".
    piece = RATE // 50
    power = np.array([np.mean(x[i : i + piece] ** 2) for i in range(0, len(x) - piece, piece)])
    level = 10 * np.log10(power[power > power.max() * 0.01].mean())
    return x * min(10 ** ((LEVEL_DB - level) / 20), 10 ** (PEAK_DB / 20) / np.abs(x).max())


def ffmpeg(*args: str, data: bytes) -> bytes:
    return subprocess.run(["ffmpeg", "-v", "error", *args], input=data, capture_output=True, check=True).stdout


def main():
    clips = json.loads((HERE / "clips.json").read_text())
    kept = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / ".originals"
    out = ROOT / "public/sounds" / VERSION
    out.mkdir(parents=True, exist_ok=True)
    shown = {}
    for clip in clips:
        pcm = ffmpeg("-i", "-", "-ac", "1", "-ar", str(RATE), "-af", "highpass=f=50", "-f", "f32le", "-", data=original(clip, kept))
        x = even(np.frombuffer(pcm, np.float32).astype(np.float64))
        name = "-".join(f"{ord(c):04x}" for c in clip["sound"])
        # Every browser reads MP3, also the free Chromium that the tests use.
        mp3 = ffmpeg("-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "64k", "-map_metadata", "-1", "-f", "mp3", "-", data=x.astype(np.float32).tobytes())
        (out / f"{name}.mp3").write_bytes(mp3)
        shown[clip["sound"]] = {"file": f"{VERSION}/{name}.mp3", "by": clip["by"], "title": clip["title"], "licence": clip["licence"]}
        print(clip["sound"], f"{len(x) / RATE:.2f} s", f"{len(mp3) / 1000:.1f} KB", flush=True)
    (ROOT / "lib/speech/sounds/clips.json").write_text(json.dumps(shown, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
