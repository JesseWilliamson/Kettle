import { useEffect, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Panel, PanelButton, Problem } from "@/components/settings/panel";
import { Button } from "@/components/ui/button";
import { isLocal } from "@/lib/account";
import { failure } from "@/lib/api";
import { exportAll, importAll, loadDesktop, useDesktop } from "@/lib/desktop";

/** Settings, This computer: where everything is, and how to take it along. */
export default function Computer() {
  const desktop = useDesktop((s) => s.desktop);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [file, setFile] = useState<File>();
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => void loadDesktop().catch(() => {}), []);
  async function run(what: string, work: () => Promise<void>) {
    setBusy(what);
    setError("");
    await work().catch((e) => setError(failure(e)));
    setBusy("");
  }
  return (
    <>
      <Panel>
        <p className="mb-2.5 text-[14.5px]">{isLocal ? "Everything you write is kept on this computer." : "What you write now is kept in your account."}</p>
        <p className="mb-2.5 text-muted-foreground">
          {isLocal
            ? "What is here isn’t on learnbetter.dev or on your other devices. Only what a reply needs goes to the model you connected."
            : "What was written here without the account is still on this computer, apart from it, with your keys and connected models. Log out in Account to see it again, and to export or import it."}
        </p>
        {desktop && (
          <p className="text-muted-foreground">
            It is in <span className="font-mono text-[13px] break-all text-foreground">{desktop.folder}</span>. Include that folder in your backups. Version {desktop.version}.
          </p>
        )}
      </Panel>
      {isLocal && (
        <Panel className="mt-4">
          <p className="mb-1 font-[550]">Everything as one file</p>
          <p className="mb-3 text-muted-foreground">
            A ZIP with your chats, notes, graph and files. Notes and chats are in it as Markdown too, for any other program. Keys and connected models aren’t.
          </p>
          <div className="flex flex-wrap gap-2">
            <PanelButton
              disabled={!!busy}
              onClick={() =>
                void run("export", async () => {
                  const { file, name } = await exportAll();
                  const link = document.createElement("a");
                  link.href = URL.createObjectURL(file);
                  link.download = name;
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
                })
              }
            >
              <Download /> {busy === "export" ? "Putting it together…" : "Export"}
            </PanelButton>
            <PanelButton disabled={!!busy} onClick={() => picker.current?.click()}>
              <Upload /> Import…
            </PanelButton>
            <input
              ref={picker}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              aria-label="File to import"
              onChange={(e) => {
                setFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          {file && (
            <div className="mt-3.5 rounded-xl border border-warn/40 bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] px-4 py-3.5" role="alert">
              <p className="mb-3">
                “{file.name}” takes the place of everything in this app. What is here now is kept in the folder above as state-before-import.bin, until the next import.
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={!!busy}
                  onClick={() =>
                    void run("import", async () => {
                      await importAll(file);
                      location.assign("/");
                    })
                  }
                >
                  {busy === "import" ? "Importing…" : "Replace everything"}
                </Button>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setFile(undefined)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {error && <Problem>{error}</Problem>}
        </Panel>
      )}
    </>
  );
}
