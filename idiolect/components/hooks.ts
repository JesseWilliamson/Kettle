"use client";

import { useEffect, useMemo, useState } from "react";
import { useSettings } from "@/lib/settings";
import { spend, today, useStore } from "@/lib/store";
import type { Strand } from "@/lib/types";

/** The time, renewed each minute: words become due while the page is open. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
export function useToday() {
  const words = useStore((s) => s.words);
  const logs = useStore((s) => s.logs);
  const { lang, pace } = useSettings();
  const now = useNow();
  return useMemo(() => ({ ...today({ words, logs }, { lang, pace }, now), now, lang }), [words, logs, lang, pace, now]);
}

/** Without a key or a tap for this long, nobody is counted as learning. */
const AWAY_MS = 60_000;
/** Counts the time spent on a strand while this is shown and used. */
export function useStrand(strand: Strand, on = true) {
  const lang = useSettings((s) => s.lang);
  useEffect(() => {
    if (!on || !lang) return;
    let active = Date.now();
    let seconds = 0;
    const touched = () => void (active = Date.now());
    const timer = setInterval(() => {
      if (!document.hidden && Date.now() - active < AWAY_MS) seconds += 5;
    }, 5_000);
    const keep = () => {
      if (seconds >= 5) void spend({ lang, strand, at: Date.now(), seconds });
      seconds = 0;
    };
    const hidden = () => document.hidden && keep();
    for (const event of ["keydown", "pointerdown", "scroll"]) addEventListener(event, touched, { passive: true });
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearInterval(timer);
      for (const event of ["keydown", "pointerdown", "scroll"]) removeEventListener(event, touched);
      document.removeEventListener("visibilitychange", hidden);
      keep();
    };
  }, [strand, on, lang]);
}
