"use client";

import Link from "next/link";
import { DAY, dayOf } from "@/lib/engine/memory";
import { balance, neglected } from "@/lib/engine/strands";
import { accentNow } from "@/lib/settings";
import { languageName } from "@/lib/speech/languages";
import { useStore } from "@/lib/store";
import { STRANDS, type Strand } from "@/lib/types";
import { useToday } from "./hooks";

const strandNames: Record<Strand, { name: string; how: string; to: string; do: string }> = {
  input: { name: "Understanding", how: "reading and listening", to: "/read", do: "Read a story" },
  output: { name: "Saying", how: "conversation", to: "/talk", do: "Have a conversation" },
  study: { name: "Studying", how: "cards", to: "/cards", do: "Do some cards" },
  fluency: { name: "Fluency", how: "fast talk with known words", to: "/talk?mode=fluency", do: "Do a fluency round" },
};
const minutes = (s: number) => (s && s < 60 ? "< 1" : Math.round(s / 60)) + " min";

export function Today() {
  const { words, of, room, fresh, now, lang } = useToday();
  const spent = useStore((s) => s.spent).filter((s) => s.lang === lang);
  const all = words.map(of);
  const known = all.filter((k) => k.stage === "known" || k.stage === "lasting").length;
  const met = all.filter((k) => k.stage !== "unmet").length;
  const due = all.filter((k) => k.stage !== "unmet" && [k.recognise, k.recall].some((m) => m && m.due <= now)).length;
  const accent = accentNow(lang);
  const least = neglected(spent, now);
  return (
    <>
      <p className="label">{languageName(lang) + (accent ? ", " + accent : "")}</p>
      <h1 className="mt-3 max-w-[18ch] text-[42px] sm:text-[64px]">
        {!met ? "Meet your first words" : due ? (due === 1 ? "One word is" : due + " words are") + " about to slip" : fresh.length ? "Nothing is slipping" : "That’s all for today"}
      </h1>
      <p className="mt-5 max-w-[56ch] text-[17px] text-soft">
        {!met
          ? `${fresh.length} today, one at a time. You’ll be asked for each of them before the round ends.`
          : room.why === "backlog"
            ? "No new words until fewer are waiting. Clearing them first is what keeps them."
            : fresh.length
              ? `There’s room for ${fresh.length} new ${fresh.length === 1 ? "word" : "words"} today.`
              : due
                ? "You’ve met today’s new words. These are due again."
                : "New words come tomorrow. Until then, use the ones you have."}
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href={due || fresh.length ? "/cards" : "/talk"} className="btn btn-main min-h-[52px] px-7">
          {due || fresh.length ? "Start the cards" : "Have a conversation"}
        </Link>
        {met > 0 && (due || fresh.length) ? (
          <Link href="/talk" className="btn min-h-[52px] px-7">
            Have a conversation
          </Link>
        ) : null}
      </div>
      <dl className="mt-16 grid grid-cols-3 border-y">
        {[
          ["known", known, "remembered on another day"],
          ["new", met - known, "met, not firm yet"],
          ["ahead", words.length - met, "in your list, not met"],
        ].map(([name, n, what]) => (
          <div key={name} className="flex flex-col py-6 pr-3 not-first:border-l not-first:pl-4 sm:not-first:pl-7">
            <dt className="order-2 mt-3">
              {name}
              <span className="block text-[13px] leading-snug text-faint">{what}</span>
            </dt>
            <dd className="figure text-[52px] sm:text-[76px]">{n}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-14 grid gap-14 md:grid-cols-2">
        <Ahead due={all.flatMap((k) => (k.stage === "unmet" ? [] : [Math.min(...[k.recognise, k.recall].flatMap((m) => (m ? [m.due] : [])))]))} now={now} />
        <section>
          <h2 className="text-[24px]">Your last seven days</h2>
          <p className="mt-2 text-soft">{least ? `${strandNames[least].name} has had little time.` : "Each of the four is worth about a quarter of your time."}</p>
          <Balance spent={balance(spent, now)} />
          {least && (
            <Link href={strandNames[least].to} className="link mt-4 inline-block py-2">
              {strandNames[least].do}
            </Link>
          )}
        </section>
      </div>
    </>
  );
}

function Balance({ spent: { seconds, all } }: { spent: ReturnType<typeof balance> }) {
  return (
    <dl className="mt-5">
      {STRANDS.map((s) => (
        <div key={s} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 border-t py-3">
          <dt>
            {strandNames[s].name} <span className="text-[13px] text-faint">{strandNames[s].how}</span>
          </dt>
          <dd className="font-mono text-[13px] tabular-nums">{minutes(seconds[s])}</dd>
          <div aria-hidden className="relative col-span-2 mt-2 h-1.5 bg-wash">
            <div className="h-full bg-ink" style={{ width: (all ? (seconds[s] / all) * 100 : 0) + "%" }} />
            {/* A quarter. */}
            <i className="absolute -inset-y-1 left-1/4 w-px bg-red" />
          </div>
        </div>
      ))}
    </dl>
  );
}

/** How many words come back on each of the next days, if no new ones are met. */
function Ahead({ due, now }: { due: number[]; now: number }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = i ? dayOf(now + i * DAY) : -Infinity;
    const to = dayOf(now + (i + 1) * DAY);
    return { name: i ? new Date(now + i * DAY).toLocaleDateString("en", { weekday: "short" }) : "Today", n: due.filter((d) => d >= from && d < to).length };
  });
  const most = Math.max(4, ...days.map((d) => d.n));
  return (
    <section>
      <h2 className="text-[24px]">The week ahead</h2>
      <p className="mt-2 text-soft">Words that come back, each when you’d remember about nine in ten.</p>
      <ol className="mt-5 grid h-[190px] grid-cols-7 gap-2">
        {days.map((d) => (
          <li key={d.name} className="flex flex-col justify-end text-center" aria-label={`${d.name}: ${d.n}`}>
            <span className="font-mono text-[13px] tabular-nums">{d.n || ""}</span>
            <span className="mt-1 w-full border-b border-ink bg-ink" style={{ height: (d.n / most) * 128 }} />
            <span className="mt-2 text-[12px] text-faint">{d.name}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
