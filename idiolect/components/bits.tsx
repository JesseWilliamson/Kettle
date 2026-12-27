"use client";

import { type ReactNode } from "react";
import { Volume2 } from "lucide-react";
import { phraseKey, playPhrase, stopPlaying, usePlaying, useSpeaks } from "@/lib/speech/player";
import { languageName } from "@/lib/speech/languages";
import { useServer, useSettings } from "@/lib/settings";
import type { WordType } from "@/lib/types";

export const colourOf = (type: WordType) => `var(--${type})`;

export function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-9 max-w-[62ch]">
      <h1 className="text-[34px] sm:text-[46px]">{title}</h1>
      {children && <p className="mt-4 text-soft">{children}</p>}
    </header>
  );
}
/** Says something in the language. Without any voice for it there is no button. */
export function Hear({ text, small, className = "" }: { text: string; small?: boolean; className?: string }) {
  const lang = useSettings((s) => s.lang);
  const phrase = { lang, text };
  const on = usePlaying(phraseKey(phrase));
  // Again when the server has said whether it has a voice.
  useServer((s) => s.voice);
  if (!useSpeaks(lang)) return null;
  return (
    <button
      type="button"
      aria-label={`Hear “${text}”`}
      aria-pressed={!!on}
      onClick={() => (on ? stopPlaying() : void playPhrase(phrase).catch(() => {}))}
      className={`${small ? "size-9 border-transparent" : ""} btn btn-round ${on ? "text-red" : "text-soft"} ${className}`}
    >
      <Volume2 size={small ? 17 : 19} aria-hidden />
    </button>
  );
}
/** Said once on the pages that need it. */
export function VoiceNote() {
  const lang = useSettings((s) => s.lang);
  const voice = useServer((s) => s.voice);
  if (useSpeaks(lang) || voice === undefined) return null;
  return <p className="text-[13.5px] text-faint">This browser has no {languageName(lang)} voice, so words can’t be heard. Settings says how to get one.</p>;
}
export function Problem({ children, onAgain }: { children: ReactNode; onAgain?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-3 border-l-2 border-red py-1 pl-4">
      <p className="max-w-[60ch]">{children}</p>
      {onAgain && (
        <button type="button" className="btn" onClick={onAgain}>
          Try again
        </button>
      )}
    </div>
  );
}
/** What to do where Claude is needed and isn't there. */
export function NoClaude() {
  const claude = useServer((s) => s.claude);
  if (claude === "missing") return <Problem>This needs Claude Code on this computer. Install it from claude.com/claude-code, sign in with your plan, and reload.</Problem>;
  if (claude === "signed-out") return <Problem>Claude isn’t signed in on this computer. Run “claude” in a terminal, sign in with your plan, and reload.</Problem>;
  return null;
}
