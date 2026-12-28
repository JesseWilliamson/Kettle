"use client";

// Says under a reply what became of a language in it: the teacher saved it, with
// what lessons go by, or won't bring it up again. Only as long as it is true, so
// that an old chat doesn't say something else than Settings.
import { Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { voiceHost } from "@/lib/account";
import type { LearningNews } from "@/lib/schema/speech";
import { languageName } from "@/lib/speech/languages";
import { useLearningOf } from "@/lib/speech/learning";

const SAYS: Record<LearningNews["did"], (name: string) => string> = {
  saved: (name) => `${name} is in your languages now.`,
  changed: (name) => `Your ${name} settings were changed.`,
  stopped: (name) => `${name} isn’t in your languages any more. Your words are kept.`,
  declined: (name) => `You won’t be offered ${name} lessons again.`,
};

export const LanguageNews = ({ news }: { news: LearningNews[] }) => (
  <ul className="grid gap-1 text-[13px] text-muted-foreground empty:hidden" aria-label="Your languages">
    {news.map((one) => (
      <News key={one.lang} {...one} />
    ))}
  </ul>
);
function News({ lang, did, accent }: LearningNews) {
  const now = useLearningOf(lang);
  const learns = did === "saved" || did === "changed";
  if (now !== undefined && !!now !== learns) return null;
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Languages className="size-[15px] flex-none text-brand" aria-hidden="true" />
      <span className="min-w-0 text-pretty">{SAYS[did](languageName(lang) + (did === "saved" && accent ? ` (${accent})` : ""))}</span>
      <Button asChild variant="link" size="text" className="text-[13px] pointer-coarse:min-h-10">
        <ViewLink to={{ view: "settings", section: "languages" }}>{learns && voiceHost && now && !now.voice ? "Choose a voice" : did === "saved" ? "See its settings" : did === "changed" ? "See them" : "Your languages"}</ViewLink>
      </Button>
    </li>
  );
}
