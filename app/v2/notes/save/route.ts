import { json, message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(
  async ({ account, input }) => {
    const saved = await services().notes.save(account, input);
    if ("gone" in saved) return message(404, "This note was deleted.");
    // With the note as it is now, so the page can offer both versions.
    if ("conflict" in saved) return json(409, { error: "This note was changed somewhere else.", note: saved.conflict });
    return saved.note;
  },
  // The longest note, with room for JSON escaping.
  { limit: 3 * 1024 * 1024 },
);
