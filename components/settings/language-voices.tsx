import { useEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { cn } from "cn";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { voiceHost } from "@/lib/account";
import { api, failure } from "@/lib/api";
import type { Learning } from "@/lib/schema/speech";
import type { LearningChange, LibraryVoice } from "@/lib/schema/voice";
import { accentsOf, languageName, languages } from "@/lib/speech/languages";
import { changeLearning, loadLearning, useLearning } from "@/lib/speech/learning";
import { PanelButton, Problem } from "./panel";
import { SampleButton } from "./sample-button";

const select = "h-[34px] rounded-[9px] border border-input bg-secondary px-[11px] text-[13.5px] font-[550] hover:border-muted-foreground pointer-coarse:h-11";

/** The languages being learnt: the accent of each, and the voice that says its phrases. */
export function LanguageVoices() {
  const learning = useLearning();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  /** The language whose voices are open. */
  const [open, setOpen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const load = () =>
    loadLearning().then(
      () => (setReady(true), setError("")),
      (e) => setError(failure(e, "Couldn’t load your languages.")),
    );
  useEffect(() => void load(), []);
  async function change(change: LearningChange) {
    setBusy(true);
    try {
      await changeLearning(change);
      return true;
    } catch (e) {
      toast("Couldn’t save that. " + failure(e), { tone: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  }
  /** Another accent needs another voice. */
  const set = async (lang: string, accent?: string) => {
    if (await change({ set: { lang, accent } })) setOpen(voiceHost ? lang : undefined);
  };
  const others = languages.filter((lang) => !learning.some((l) => l.lang === lang));
  return (
    <section aria-labelledby="learning-title" className="mt-8">
      <h3 id="learning-title" className="mb-1 text-[15px] font-[650]">
        Languages you’re learning
      </h3>
      <p className="mb-3.5 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
        {voiceHost
          ? "Phrases in a language you’re learning are said by a native voice of the accent you want. It’s also the voice you compare yourself with."
          : "The accent your teacher uses. Your browser’s own voice says the phrases, where it has one for the language."}
      </p>
      {!ready ? (
        error ? (
          <>
            <Problem>{error}</Problem>
            <Button variant="link" size="text" onClick={() => void load()}>
              Try again
            </Button>
          </>
        ) : (
          <p className="flex items-center gap-2.5 text-muted-foreground" role="status">
            <Spinner /> Loading…
          </p>
        )
      ) : (
        <>
          {learning.length > 0 && (
            <Card className="mb-3 divide-y overflow-hidden">
              {learning.map((l) => (
                <Language
                  key={l.lang}
                  learning={l}
                  open={open === l.lang}
                  busy={busy}
                  onOpen={(on) => setOpen(on ? l.lang : undefined)}
                  onAccent={(accent) => void set(l.lang, accent)}
                  onVoice={(voice) => change({ set: { lang: l.lang, accent: l.accent, voice: voice.id, ...(!voice.added && { owner: voice.owner }) } })}
                  onDrop={() => void change({ drop: l.lang })}
                />
              ))}
            </Card>
          )}
          <select className={select} aria-label="Add a language" value="" disabled={busy} onChange={(e) => void set(e.target.value)}>
            <option value="" disabled>
              Add a language…
            </option>
            {others.map((lang) => (
              <option key={lang} value={lang}>
                {languageName(lang)}
              </option>
            ))}
          </select>
        </>
      )}
    </section>
  );
}

function Language({
  learning: { lang, accent, voice },
  open,
  busy,
  onOpen,
  onAccent,
  onVoice,
  onDrop,
}: {
  learning: Learning;
  open: boolean;
  busy: boolean;
  onOpen: (open: boolean) => void;
  onAccent: (accent: string) => void;
  onVoice: (voice: LibraryVoice) => Promise<boolean>;
  onDrop: () => void;
}) {
  const name = languageName(lang);
  const accents = accentsOf(lang);
  const [library, setLibrary] = useState<{ accent?: string; voices: LibraryVoice[]; more: boolean }>();
  const [error, setError] = useState("");
  const [adding, setAdding] = useState<string>();
  const toggle = useRef<HTMLButtonElement>(null);
  /** Also when it is closed, for the name of the voice in use. */
  const wanted = !!voiceHost && (open || !!voice);
  // Again each time it opens: a voice may have been added at ElevenLabs meanwhile.
  useEffect(() => {
    if (!wanted || (!open && library)) return;
    let on = true;
    setLibrary((now) => (now?.accent === accent ? now : undefined));
    setError("");
    api.libraryVoices(lang, accent).then(
      (found) => on && setLibrary({ ...found, accent }),
      (e) => on && setError(failure(e, "Couldn’t load the voices.")),
    );
    return () => void (on = false);
  }, [wanted, open, lang, accent]);
  const current = library?.voices.find((v) => v.id === voice);
  async function choose(v: LibraryVoice) {
    setAdding(v.id);
    if (await onVoice(v)) {
      setLibrary((now) => now && { ...now, voices: now.voices.map((other) => (other.id === v.id ? { ...other, added: true } : other)) });
      onOpen(false);
      toggle.current?.focus();
    }
    setAdding(undefined);
  }
  const id = "voices-" + lang;
  return (
    <div role="group" aria-label={name}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 pr-3 pl-[18px] max-sm:pl-3.5">
        <div className="min-w-0 flex-[1_1_180px] max-sm:basis-[calc(100%-3.5rem)]">
          <p className="text-sm font-[550]">{name}</p>
          {voiceHost && (
            <p className="mt-0.5 text-[13px] text-pretty text-muted-foreground">
              {voice ? (current ? `${current.name} says its phrases.` : "Its own voice says the phrases.") : "The voice above says its phrases until you choose a native one."}
            </p>
          )}
        </div>
        {accents.length > 1 ? (
          <select className={cn(select, "max-sm:order-1")} aria-label={"Accent of " + name} value={accent} disabled={busy} onChange={(e) => onAccent(e.target.value)}>
            {accents.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>
        ) : (
          accent && <span className="text-[13px] text-muted-foreground max-sm:order-1">{accent}</span>
        )}
        {voiceHost && (
          <PanelButton ref={toggle} aria-expanded={open} aria-controls={id} aria-label={(voice ? "Change the voice for " : "Choose a voice for ") + name} onClick={() => onOpen(!open)} className="max-sm:order-1 pointer-coarse:h-11">
            {voice ? "Change voice" : "Choose a voice"} <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </PanelButton>
        )}
        <Button variant="ghost" size="icon" className="size-9 flex-none text-muted-foreground hover:text-foreground pointer-coarse:size-11" aria-label={"Remove " + name} disabled={busy} onClick={onDrop}>
          <X className="size-4" />
        </Button>
      </div>
      {open && (
        <div id={id} className="border-t bg-secondary/40 pt-3">
          <p className="mx-[18px] mb-2 max-w-[64ch] text-[13px] text-pretty text-muted-foreground max-sm:mx-3.5">
            Voices of native speakers from ElevenLabs’ library, the most used first. Listening is free. “Use” adds the voice to your ElevenLabs account, if it isn’t there yet.
          </p>
          {error ? (
            <div className="mx-[18px] pb-3 max-sm:mx-3.5">
              <Problem>{error}</Problem>
            </div>
          ) : !library ? (
            <p className="mx-[18px] flex items-center gap-2.5 pb-3.5 text-[13px] text-muted-foreground max-sm:mx-3.5" role="status">
              <Spinner /> Loading the voices…
            </p>
          ) : (
            <>
              <ul aria-label={"Voices for " + name} className="max-h-[420px] divide-y overflow-y-auto border-t">
                {library.voices.map((v) => (
                  <li key={v.id} className="flex items-center gap-1.5 py-2.5 pr-3 pl-[18px] max-sm:pl-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-[550]">{v.name}</p>
                      <p className="mt-0.5 text-[13px] text-pretty text-muted-foreground">
                        {v.about}
                        {v.added && " · In your ElevenLabs account"}
                      </p>
                    </div>
                    {v.sample && <SampleButton name={v.name} load={() => api.voiceSample(v.id, { lang, accent })} />}
                    <PanelButton className="flex-none pointer-coarse:h-11" aria-label={(v.id === voice ? "In use: " : "Use ") + v.name} disabled={busy || v.id === voice} onClick={() => void choose(v)}>
                      {adding === v.id && <Spinner />} {v.id === voice ? "In use" : "Use"}
                    </PanelButton>
                  </li>
                ))}
              </ul>
              {(library.more || !library.voices.length) && (
                <p className="mx-[18px] border-t py-3 text-[13px] text-pretty text-muted-foreground max-sm:mx-3.5">
                  {library.voices.length ? "There are more" : "There are none here. Look for one"} in the voice library at elevenlabs.io. Add a voice to your account there, open this list again, and it’s at the top.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
