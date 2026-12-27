import { z } from "zod";
import { claudeReady } from "@/lib/server/claude";
import { answering } from "@/lib/server/http";
import { hasVoice } from "@/lib/server/voice";
import { Lang } from "@/lib/types";

/** What this computer has: Claude, and a voice for the language. */
export const POST = answering(z.object({ lang: Lang }), async ({ lang }) => ({ claude: await claudeReady(), voice: hasVoice(lang) }));
