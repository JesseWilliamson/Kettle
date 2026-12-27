// Starting a review, or going on with today's, from anywhere.
import { toast } from "@/components/toaster";
import { chatAvailable } from "@/lib/account";
import { api, failure } from "@/lib/api";
import { openReview } from "@/lib/sessions";
import { getApp, setApp } from "@/lib/store";
import { startOfDay } from "./days";

/** `node`: a review of that proposition and what it rests on. */
export async function startReview(node?: string) {
  if (getApp().startingReview) return;
  if (!chatAvailable) return void toast("Reviews need the teacher, which isn’t available here.", { tone: "error" });
  setApp({ startingReview: true });
  try {
    openReview(await api.startReview({ ...startOfDay(), ...(node ? { node } : {}) }));
  } catch (e) {
    toast(failure(e, "Couldn’t start the review. Try again."), { tone: "error" });
  } finally {
    setApp({ startingReview: false });
  }
}
