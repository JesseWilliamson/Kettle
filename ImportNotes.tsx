import { useEffect, useRef, useState } from "react";
import { Files, FolderOpen, Upload } from "lucide-react";
import { type ImportPlan, acceptedFiles, prepareImport } from "./importNotes";

export function ImportNotes({
  files,
  folders,
  incoming,
  name,
  commit,
}: {
  files: string[];
  folders: string[];
  incoming: File[];
  name: string;
  commit: (plan: ImportPlan) => Promise<void>;
}) {
  const [plan, preview] = useState<ImportPlan>();
  const [error, fail] = useState("");
  const [busy, setBusy] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  async function read(input: File[]) {
    if (!input.length || busy) return;
    preview(undefined);
    setBusy("Checking files…");
    fail("");
    try {
      preview(await prepareImport(input, files, folders));
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not read these files.");
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    folder.current?.setAttribute("webkitdirectory", "");
    if (incoming.length) void read(incoming);
  }, []);
  function select(e: React.ChangeEvent<HTMLInputElement>) {
    void read(Array.from(e.currentTarget.files || []));
    e.currentTarget.value = "";
  }
  const paths = plan ? [...Object.keys(plan.notes), ...plan.media.keys()] : [];
  return (
    <section className="notes-import">
      <p>
        Copy files into <strong>{name}</strong>. Existing files stay in place.
      </p>
      <div
        className="notes-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void read(Array.from(e.dataTransfer.files));
        }}
      >
        <Upload size={22} />
        <strong>Drop files or a ZIP here</strong>
        <div>
          <button disabled={!!busy} onClick={() => picker.current?.click()}>
            <Files /> Choose files
          </button>
          <button disabled={!!busy} onClick={() => folder.current?.click()}>
            <FolderOpen /> Choose folder
          </button>
        </div>
        <input
          aria-label="Choose files to import"
          hidden
          type="file"
          multiple
          ref={picker}
          accept={acceptedFiles}
          onChange={select}
        />
        <input
          aria-label="Choose folder to import"
          hidden
          type="file"
          multiple
          ref={folder}
          onChange={select}
        />
      </div>
      <p>
        Markdown, text, canvas, base, PDF, images, audio and video. Text files
        become Markdown notes. Hidden files and app settings are skipped.
      </p>
      {plan && (
        <>
          <strong>
            {Object.keys(plan.notes).length}{" "}
            {Object.keys(plan.notes).length === 1 ? "document" : "documents"} ·{" "}
            {plan.media.size}{" "}
            {plan.media.size === 1 ? "attachment" : "attachments"}
          </strong>
          <ul>
            {paths.slice(0, 60).map((path) => (
              <li key={path}>{path}</li>
            ))}
            {paths.length > 60 && <li>And {paths.length - 60} more</li>}
          </ul>
          {plan.renamed > 0 && (
            <p>
              Added a number to {plan.renamed} duplicate{" "}
              {plan.renamed === 1 ? "name" : "names"}. Check links to renamed
              files after importing.
            </p>
          )}
          {!!plan.skipped.length && (
            <details>
              <summary>
                Skipped {plan.skipped.length} unsupported{" "}
                {plan.skipped.length === 1 ? "file" : "files"}
              </summary>
              <ul>
                {plan.skipped.slice(0, 40).map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </details>
          )}
          <button
            className="primary"
            disabled={!!busy}
            onClick={async () => {
              setBusy("Importing…");
              try {
                await commit(plan);
              } catch (e) {
                fail(e instanceof Error ? e.message : "Import stopped.");
                preview(undefined);
              } finally {
                setBusy("");
              }
            }}
          >
            Import {paths.length} {paths.length === 1 ? "file" : "files"}
          </button>
        </>
      )}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
