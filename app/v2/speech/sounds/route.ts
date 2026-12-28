import { z } from "zod";
import { Learning, Phrase } from "@/lib/schema/speech";
import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

const Asked = z.object({ lang: Phrase.shape.lang, text: Phrase.shape.text, accent: Learning.shape.accent });

/** The sounds a phrase should have, for the judge in the browser. The recording
    never comes here. */
export const POST = signedIn(async ({ account, input }) => {
  const { data } = Asked.safeParse(input);
  if (!data) return message(400, "Send a phrase of at most 200 characters and its language.");
  await services().usage.countSounds(account);
  return { target: await services().sounds(account, data.lang, data.accent ?? "", data.text) };
});
