import { useEffect, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { playSample, stopSample } from "@/lib/voice/sample";

/** Plays a few seconds of a voice. Starting another one ends it. */
export function SampleButton({ name, load }: { name: string; load: () => Promise<ArrayBuffer> }) {
  const [playing, setPlaying] = useState(false);
  const mine = useRef(false);
  useEffect(() => () => void (mine.current && stopSample()), []);
  async function play() {
    if (playing) return stopSample();
    setPlaying((mine.current = true));
    try {
      await playSample(load);
    } catch {
      toast("Couldn’t play that voice. Try again.", { tone: "error" });
    }
    setPlaying((mine.current = false));
  }
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-9 flex-none text-muted-foreground hover:text-foreground pointer-coarse:size-11"
      aria-label={(playing ? "Stop the sample of " : "Play a sample of ") + name}
      onClick={() => void play()}
    >
      {playing ? <Square className="size-3.5 fill-current" /> : <Play className="size-4" />}
    </Button>
  );
}
