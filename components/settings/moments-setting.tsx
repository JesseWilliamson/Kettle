import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/page";
import { toast } from "@/components/toaster";
import { api, failure } from "@/lib/api";
import { LEVELS, type Fidelity } from "@/lib/schema/moments";
import { setFidelity } from "@/lib/timeline/shoot";
import { Segments } from "./panel";

const levels: [Fidelity, string][] = [
  ["off", "Off"],
  ["few", "A few"],
  ["usual", "Normal"],
  ["detailed", "Detailed"],
];
/** Measured with simulated handwriting: a minute of work, and a board that was filled in three. lib/timeline/moments.test.ts holds them to it. */
const costs = (minute: string, full: string) => `A minute of work adds about ${minute} tokens, a full whiteboard about ${full}.`;
const means: Record<Fidelity, string> = {
  off: "No pictures. A short list of what you changed, and when, still goes to the teacher.",
  few: `Up to ${LEVELS.few.most} small pictures with a message, first of what you erased or changed. ${costs("500", "1,200")}`,
  usual: `Up to ${LEVELS.usual.most} small pictures with a message: what you erased or changed, your steps, and what was there when you began a sentence. ${costs("1,100", "3,100")}`,
  detailed: `Up to ${LEVELS.detailed.most} pictures with a message, one every few seconds while you work. Those of the calculator and of a full whiteboard are sharper. ${costs("1,900", "11,000")}`,
};

/** How much the teacher sees of what stood on the whiteboard and the calculator before something was said. */
export function MomentsSetting() {
  const [level, setLevel] = useState<Fidelity>();
  /** What the server has, what is chosen, and the save that is under way. */
  const { current: is } = useRef<{ saved?: Fidelity; chosen?: Fidelity; saving: Promise<void> }>({ saving: Promise.resolve() });
  useEffect(() => void api.moments().then((s) => setLevel((is.saved = s.level)), () => {}), [is]);
  async function save(next: Fidelity) {
    // The arrow keys pass over some.
    if (is.chosen !== next) return;
    try {
      setFidelity((is.saved = (await api.moments(next)).level));
    } catch (e) {
      if (is.chosen === next) setLevel(is.saved);
      toast("Couldn’t save the setting. " + failure(e), { tone: "error" });
    }
  }
  function change(next: Fidelity) {
    setLevel((is.chosen = next));
    // One after the other, so that the last one counts.
    is.saving = is.saving.then(() => save(next));
  }
  return (
    <Card className="mt-3 px-[18px] py-4 max-sm:p-3.5">
      <div className="flex items-center justify-between gap-x-5 gap-y-3 max-sm:flex-col max-sm:items-stretch">
        <div className="min-w-0 flex-1">
          <span id="moments-label" className="text-sm font-[550]">
            Pictures while you talk
          </span>
          <p id="about-moments" className="mt-0.5 text-[13px] text-pretty text-muted-foreground">
            When you talk or dictate, the teacher also sees what was on the whiteboard and the calculator while you worked, even if you have erased it since. More pictures use more of your AI budget.
          </p>
        </div>
        <Segments wide aria-labelledby="moments-label" aria-describedby="about-moments" options={levels} value={level ?? ""} disabled={!level} onValueChange={change} />
      </div>
      <p className="mt-3 min-h-5 border-t pt-3 text-[13px] text-pretty" aria-live="polite">
        {level && means[level]}
      </p>
    </Card>
  );
}
