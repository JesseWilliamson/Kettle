import { message, signedIn } from "@/lib/server/http";
import { securityHeaders } from "@/lib/server/site";
import { speechFile, speechFiles } from "@/lib/server/speech-files";
import { JUDGED } from "@/lib/speech/judged";

/** Where the browser gets what judges a language. */
export const POST = signedIn(async ({ input }) => (JUDGED.includes(input.lang) ? speechFiles(input.lang) : message(400, "How that language is said can’t be judged.")));

/** A file of one's own, in local development. */
export const GET = signedIn(async ({ request }) => {
  const file = speechFile(new URL(request.url).searchParams.get("name") ?? "");
  if (!file) return message(404, "There’s no such file.");
  for (const [name, value] of Object.entries(securityHeaders)) file.headers.set(name, value);
  return file;
});
