import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(({ account, input }) => services().importSource(account, input.path, input.text, { pdf: input.pdf, replace: input.replace }), {
  // 2 MB of text, with room for JSON escaping.
  limit: 5 * 1024 * 1024,
});
