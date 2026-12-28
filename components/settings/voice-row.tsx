import { useId, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { Play } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import type { VoiceChoice } from "@/lib/api";
import { playSample, stopSample, useSample } from "@/lib/voice/sample";

async function hear(voice: string, next?: string) {
  try {
    await playSample(voice, next);
  } catch {
    toast("Couldn’t play that voice. Try again.", { tone: "error" });
  }
}

/** A voice. All of it plays its sample; `children` are what else can be done with it. */
export function VoiceRow({ voice, next, tabbable = true, large, note, children }: { voice: VoiceChoice; next?: string; tabbable?: boolean; large?: boolean; note?: ReactNode; children?: ReactNode }) {
  const { id, name, about, sample } = voice;
  const playing = useSample((s) => s.voice === id);
  const seconds = useSample((s) => (s.voice === id ? s.seconds : undefined));
  // The same voice can be on the page more than once.
  const described = useId();
  return (
    <div className={cn("relative hover:bg-accent/50", playing && "bg-accent/60")}>
      <div className="flex items-center gap-2 pr-3">
        <button
          data-play={id}
          tabIndex={tabbable ? 0 : -1}
          aria-label={!sample ? `${name}, without a sample` : (playing ? "Stop the sample of " : "Play a sample of ") + name}
          aria-describedby={described}
          aria-disabled={!sample || undefined}
          className={cn("flex min-w-0 flex-1 items-center gap-3.5 pl-[18px] text-left -outline-offset-2 max-sm:pl-3.5", large ? "py-4" : "py-2.5")}
          onClick={() => (playing ? stopSample() : sample && void hear(id, next))}
        >
          <span
            className={cn(
              "grid flex-none place-items-center rounded-full border transition-colors duration-120",
              large ? "size-11" : "size-9",
              playing ? "border-brand bg-brand-soft text-brand-ink" : "border-input text-muted-foreground",
              !sample && "opacity-40",
            )}
            aria-hidden="true"
          >
            {!playing ? <Play className="ml-0.5 size-[15px] fill-current" /> : seconds ? <Bars /> : <Spinner />}
          </span>
          <span className="min-w-0">
            <span className={cn("block truncate font-[550]", large ? "text-base" : "text-sm")}>{name}</span>
            <span id={described} className="mt-0.5 block text-[13px] text-pretty text-muted-foreground">
              {about}
            </span>
          </span>
        </button>
        {children}
      </div>
      {note}
      {seconds && <span className="absolute inset-x-0 bottom-0 h-0.5 origin-left animate-sample bg-brand motion-reduce:hidden" style={{ animationDuration: seconds + "s" }} aria-hidden="true" />}
    </div>
  );
}
/** Three bars that move while it sounds. */
const Bars = () => (
  <span className="flex h-3.5 items-center gap-[3px]">
    {[0, 0.25, 0.12].map((delay) => (
      <span key={delay} className="h-full w-[3px] animate-sounding rounded-full bg-current" style={{ animationDelay: -delay * 3 + "s" }} />
    ))}
  </span>
);

/** Keys in a list of voices: the arrows move on, and while one is heard the next
    is heard at once. `at`: which one Tab leads to. */
export function listKeys(voices: VoiceChoice[], setAt: (index: number) => void) {
  return {
    onFocus({ target }: FocusEvent<HTMLElement>) {
      const index = [...target.closest("ul")!.children].indexOf(target.closest("li")!);
      if (index >= 0) setAt(index);
    },
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
      const row = (e.target as HTMLElement).closest("li");
      if (!step || !row || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const rows = [...row.parentElement!.children];
      const index = Math.min(voices.length - 1, Math.max(0, rows.indexOf(row) + step));
      const to = rows[index]?.querySelector<HTMLElement>("[data-play]");
      if (!to || rows[index] === row) return;
      to.focus({ preventScroll: true });
      rows[index].scrollIntoView({ block: "nearest" });
      if (useSample.getState().voice && voices[index].sample) void hear(voices[index].id, voices[index + Math.sign(step)]?.id);
    },
  };
}
