import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { securityHeaders, voiceHost } from "@/lib/server/site";
import { heardIn } from "@/lib/server/writing";

/** A phrase in the voice of its language (MP3), or what a question has them listen to, whose words the page doesn't know. */
export const POST = signedIn(async ({ account, input }) => {
  if (!voiceHost()) return message(404, "Voice isn’t set up here.");
  const { chats, spoken } = services();
  const phrase = input.questionId === undefined ? { lang: input.lang, text: input.text } : heardIn((await chats.get(account, input.chatId))?.messages ?? [], input.questionId);
  if (!phrase) return message(404, "There is nothing to listen to.");
  const sound = await spoken(account, phrase);
  return new Response(new Uint8Array(sound), { headers: { ...securityHeaders, "content-type": "audio/mpeg" } });
});
