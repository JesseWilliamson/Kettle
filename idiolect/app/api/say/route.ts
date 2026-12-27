import { z } from "zod";
import { answering } from "@/lib/server/http";
import { spoken } from "@/lib/server/voice";

/** A phrase as MP3. */
export const POST = answering(z.unknown(), async (input) => new Response(new Uint8Array(await spoken(input)), { headers: { "content-type": "audio/mpeg" } }));
