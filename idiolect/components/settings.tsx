"use client";

import { useRef, useState } from "react";
import { PACES } from "@/lib/engine/pace";
import { accentNow, useServer, useSettings } from "@/lib/settings";
import { accentsOf, languageName } from "@/lib/speech/languages";
import { useSpeaks } from "@/lib/speech/player";
import { backup, changeSettings, restore } from "@/lib/store";
import { Head, NoClaude } from "./bits";
import { Start } from "./start";

const Row = ({ title, about, children }: { title: string; about: string; children: React.ReactNode }) => (
  <section className="grid gap-x-10 gap-y-4 border-t py-7 md:grid-cols-[1fr_1.2fr]">
    <div>
      <h2 className="text-[19px] font-normal tracking-normal">{title}</h2>
      <p className="mt-1 text-[14px] text-soft">{about}</p>
    </div>
    <div>{children}</div>
  </section>
);

export function SettingsPage() {
  const { lang, pace } = useSettings();
  useSettings((s) => s.accents);
  const server = useServer();
  const speaks = useSpeaks(lang);
  const file = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  const [other, setOther] = useState(false);
  async function save() {
    const url = URL.createObjectURL(new Blob([await backup()], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `idiolect-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  if (other) return <Start />;
  return (
    <>
      <Head title="Settings" />
      {lang && (
        <>
          <Row title="Language" about="Each language keeps its own words and history.">
            <p className="flex flex-wrap items-center gap-4">
              {languageName(lang)}
              <button type="button" className="btn" onClick={() => setOther(true)}>
                Learn another
              </button>
            </p>
            {accentsOf(lang).length > 1 && (
              <label className="mt-5 block">
                Accent
                <select className="field mt-1" value={accentNow(lang)} onChange={(e) => void changeSettings({ accents: { ...useSettings.getState().accents, [lang]: e.target.value } })}>
                  {accentsOf(lang).map((a) => (
                    <option key={a.name}>{a.name}</option>
                  ))}
                </select>
              </label>
            )}
          </Row>
          <Row title="New words a day" about="Every new word brings more reviews in the weeks after. When too many wait, fewer new ones come, whatever is chosen here.">
            <div role="radiogroup" aria-label="New words a day" className="flex flex-wrap gap-2">
              {PACES.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={n === pace} className={`btn min-w-16 ${n === pace ? "btn-main" : ""}`} onClick={() => void changeSettings({ pace: n })}>
                  {n}
                </button>
              ))}
            </div>
          </Row>
          <Row title="Voice" about="Who says the words.">
            <p>{server.voice ? "ElevenLabs, set up on this server." : speaks ? "A voice of this browser." : `This browser has no ${languageName(lang)} voice.`}</p>
            {!server.voice && (
              <p className="mt-2 text-[14px] text-soft">
                For another one, add a {languageName(lang)} voice in your computer’s speech settings and restart the browser, or give the server an ElevenLabs key (README.md).
              </p>
            )}
          </Row>
        </>
      )}
      <Row title="Claude" about="Conversation, stories and new word lists.">
        {server.claude === "ready" ? <p>Signed in with your plan, through Claude Code on this computer.</p> : server.claude ? <NoClaude /> : <p>The server can’t be reached.</p>}
      </Row>
      <Row title="Your data" about="Words and reviews are kept in this browser only. Clearing its data deletes them, so save a copy now and then.">
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn" onClick={() => void save()}>
            Save a copy
          </button>
          <button type="button" className="btn" onClick={() => file.current?.click()}>
            Bring in a copy
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="Copy to bring in"
            onChange={async (e) => {
              const chosen = e.target.files?.[0];
              e.target.value = "";
              if (!chosen) return;
              setNote(await chosen.text().then(restore).then((n) => `Brought in ${n} ${n === 1 ? "review" : "reviews"}. Nothing that was here is lost.`, (e) => (e as Error).message));
            }}
          />
        </div>
        <p role="status" className="mt-3">
          {note}
        </p>
      </Row>
    </>
  );
}
