import { speechFile } from "@/lib/server/speech-files";

/** A file of one's own (SPEECH.md). */
export const GET = (request: Request) => speechFile(new URL(request.url).searchParams.get("name") ?? "") ?? Response.json({ message: "There’s no such file." }, { status: 404 });
