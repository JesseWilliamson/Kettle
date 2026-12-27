import { askClaude } from "@/lib/server/claude";
import { answering } from "@/lib/server/http";
import { deck } from "@/lib/server/tutor";
import { DeckRequest } from "@/lib/types";

export const POST = answering(DeckRequest, (input, { signal }) => deck(askClaude, input, signal));
