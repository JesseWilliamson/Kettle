import { askClaude } from "@/lib/server/claude";
import { answering } from "@/lib/server/http";
import { talk } from "@/lib/server/tutor";
import { TalkRequest } from "@/lib/types";

export const POST = answering(TalkRequest, (input, { signal }) => talk(askClaude, input, signal));
