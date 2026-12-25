import { Mark } from "@/lib/schema/pathway";
import { chatId } from "@/lib/server/chat-routes";
import { Invalid } from "@/lib/server/errors";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  const mark = Mark.nullable().safeParse(input.mark);
  if (!mark.success) throw new Invalid("mark must be known, skipped or null.");
  return { pathway: await services().pathways.mark(account, chatId(input, "chatId"), String(input.piece), mark.data) };
});
