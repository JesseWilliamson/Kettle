import { useEffect, useState } from "react";
import { Card } from "@/components/page";
import { toast } from "@/components/toaster";
import { Switch } from "@/components/ui/switch";
import { api, failure } from "@/lib/api";

/** Whether a small model reads handwriting on the whiteboard in a conversation. */
export function HandwritingSetting() {
  const [on, setOn] = useState<boolean>();
  useEffect(() => void api.handwritingSettings().then((s) => setOn(s.on), () => {}), []);
  async function change(next: boolean) {
    setOn(next);
    try {
      setOn((await api.handwritingSettings(next)).on);
    } catch (e) {
      setOn(!next);
      toast("Couldn’t save the setting. " + failure(e), { tone: "error" });
    }
  }
  return (
    <Card className="mt-6 flex items-center justify-between gap-5 px-[18px] py-4 max-sm:p-3.5">
      <label htmlFor="read-handwriting" className="min-w-0 flex-1">
        <span className="text-sm font-[550]">Read handwriting while you talk</span>
        <span id="about-read-handwriting" className="mt-0.5 block text-[13px] text-pretty text-muted-foreground">
          When you write on the whiteboard during a conversation, a small Claude model reads what changed, so the teacher knows what was there when you spoke. An hour of writing costs a few cents.
        </span>
      </label>
      <Switch id="read-handwriting" aria-label="Read handwriting while you talk" aria-describedby="about-read-handwriting" checked={!!on} disabled={on === undefined} onCheckedChange={(next) => void change(next)} />
    </Card>
  );
}
