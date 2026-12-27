import { askClaude } from "@/lib/server/claude";
import { answering } from "@/lib/server/http";
import { story } from "@/lib/server/tutor";
import { StoryRequest } from "@/lib/types";

export const POST = answering(StoryRequest, (input, { signal }) => story(askClaude, input, signal));
