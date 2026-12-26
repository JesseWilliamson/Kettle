// Puts a drawing that was already sent back on the chat's pad.
import { dismiss, toast } from "@/components/toaster";
import { api, failure, type Drawing } from "@/lib/api";
import { chatPad, latestDraft, replaceDraft, type PadDraft } from "./pads";
import { openPad } from "./panel";

export async function continueDrawing(chatId: string | undefined, drawing: Drawing, sent?: PadDraft) {
  const key = chatPad(chatId);
  try {
    let draft = sent;
    if (!draft) {
      if (!chatId) return;
      const [scene, { open }] = await Promise.all([api.drawing(chatId, drawing.id, "scene"), import("./render")]);
      draft = await open(scene);
    }
    const before = await latestDraft(key);
    replaceDraft(key, draft);
    openPad();
    if (!before) return;
    const run = () => {
      dismiss(id);
      replaceDraft(key, before);
    };
    const id = toast("This replaced the drawing you had started.", { action: { label: "Undo", run } });
  } catch (e) {
    toast("Couldn’t open the drawing. " + failure(e), { tone: "error" });
  }
}
