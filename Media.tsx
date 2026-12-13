import { useEffect, useState, useRef } from "react";
import {
  Download,
  Minus,
  Plus,
  RotateCcw,
  Mic,
  Square,
  FileWarning,
} from "lucide-react";
import { getAttachment, saveAttachment } from "./vault";
import PdfView from "./PdfView";
export function Attachment({
  path,
  page = 1,
}: {
  path: string;
  page?: number;
}) {
  const [url, Url] = useState(""),
    [failed, Fail] = useState(false),
    [zoom, Zoom] = useState(1);
  useEffect(() => {
    let cancelled = false,
      src = "";
    getAttachment(path)
      .then((u) => {
        if (!u) throw Error("Missing attachment");
        if (cancelled) {
          URL.revokeObjectURL(u);
          return;
        }
        src = u;
        Url(u);
      })
      .catch(() => Fail(true));
    return () => {
      cancelled = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [path]);
  if (failed)
    return (
      <div className="empty">
        <FileWarning />
        Could not open {path}. Check the file format and size (50 MB maximum).
      </div>
    );
  if (!url) return <div className="empty">Loading…</div>;
  if (/\.pdf$/i.test(path))
    return <PdfView url={url + "#page=" + page} path={path} />;
  const image = /\.(png|avif|webp|gif|jpe?g)$/i.test(path);
  return (
    <div className="media-view">
      <div className="row">
        {image && (
          <>
            <button
              aria-label="Zoom out"
              onClick={() => Zoom(Math.max(0.1, zoom / 1.25))}
            >
              <Minus />
            </button>
            {Math.round(100 * zoom)}%
            <button
              aria-label="Zoom in"
              onClick={() => Zoom(Math.min(6, zoom * 1.25))}
            >
              <Plus />
            </button>
            <button aria-label="Reset zoom" onClick={() => Zoom(1)}>
              <RotateCcw />
            </button>
          </>
        )}
        <a download={path.split("/").pop()} href={url}>
          <Download />
        </a>
      </div>
      <div className="media-stage">
        {image ? (
          <img
            src={url}
            onError={() => Fail(true)}
            alt={path}
            style={{ width: zoom * 100 + "%" }}
          />
        ) : /\.(ogg|wav|m4a|flac|mp3)$/i.test(path) ||
          /Recording .*\.webm$/i.test(path) ? (
          <audio src={url} controls />
        ) : (
          <video src={url} controls />
        )}
      </div>
    </div>
  );
}
export function useRecording(
  on: boolean,
  path: string,
  attach: (file: string, note: string) => void,
  error: (msg: string) => void,
) {
  const [seconds, S] = useState(0),
    [active, A] = useState(false),
    [backup, B] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  useEffect(() => {
    if (active) {
      const interval = setInterval(() => S((t) => t + 1), 1000);
      return () => clearInterval(interval);
    }
  }, [active]);
  useEffect(
    () => () => {
      if (backup) URL.revokeObjectURL(backup);
    },
    [backup],
  );
  async function toggle() {
    if (active) {
      if (recorder.current?.state === "recording") recorder.current.stop();
      return;
    }
    if (!on || !path.toLowerCase().endsWith(".md"))
      return error("Open a Markdown note in a folder vault to record audio.");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      return error("A microphone and MediaRecorder are required.");
    S(0);
    A(true);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream, {
        mimeType: "audio/webm",
        audioBitsPerSecond: 96000,
      });
      const buffers: Blob[] = [];
      let size = 0;
      const name =
        "Attachments/Recording " +
        new Date().toISOString().replace(/[:.]/g, "-") +
        ".webm";
      r.ondataavailable = (e) => {
        buffers.push(e.data);
        size += e.data.size;
        if (size > 47000000 && r.state === "recording") r.stop();
      };
      r.onstop = async () => {
        stream?.getTracks().forEach((t) => t.stop());
        const audio = new Blob(buffers, { type: "audio/webm" });
        try {
          await saveAttachment(name, audio);
          attach(name, path);
        } catch (e: any) {
          B(URL.createObjectURL(audio));
          error(
            "Could not save recording. Use the audio download in the ribbon. " +
              e.message,
          );
        } finally {
          A(false);
          recorder.current = null;
        }
      };
      recorder.current = r;
      r.start(1000);
    } catch (e: any) {
      stream?.getTracks().forEach((t) => t.stop());
      A(false);
      error(e.message);
    }
  }
  const button = (
    <>
      <button
        aria-label={active ? "Stop recording" : "Start audio recording"}
        title={active ? "Stop recording" : "Start audio recording"}
        className={active ? "rec-active" : ""}
        onClick={toggle}
      >
        {active ? <Square /> : <Mic />}
      </button>
      {active && (
        <small>
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </small>
      )}
      {backup && (
        <a href={backup} download="Recording.webm">
          <Download />
        </a>
      )}
    </>
  );
  return { active, button, toggle };
}
