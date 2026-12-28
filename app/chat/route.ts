import { chatResponse } from "@/lib/server/chat-stream";

/** The desktop app may be signed in to an account, whose site answers with its own models. */
export const POST = process.env.DESKTOP_SITE === "1" ? async (request: Request) => (await import("@/lib/server/desktop/pass")).turn(request) : chatResponse;
