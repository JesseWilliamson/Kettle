import { useEffect, useState } from "react";
import { Play, Square } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { voiceHost } from "@/lib/account";
import { api, failure, type VoiceSettings as Settings } from "@/lib/api";
import { playSample, stopSample } from "@/lib/voice/sample";
import { Panel, Problem } from "./panel";

/** Which voice reads in a conversation. */
export function VoiceSettings() {
  return voiceHost ? <Voices /> : <Panel>In a conversation, your browser’s own voice reads the replies. Which one that is depends on your device.</Panel>;
}

function Voices() {
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState<string>();
  const load = () =>
    api.voiceSettings().then(
      (s) => (setSettings(s), setError("")),
      (e) => setError(failure(e, "Couldn’t load the voices.")),
    );
  useEffect(() => {
    void load();
    return stopSample;
  }, []);
  async function choose(voice: string) {
    const before = settings;
    setSettings({ ...settings!, voice });
    try {
      setSettings(await api.voiceSettings(voice));
    } catch (e) {
      setSettings(before);
      toast("Couldn’t save the voice. " + failure(e), { tone: "error" });
    }
  }
  async function play(voice: string) {
    if (playing === voice) return stopSample();
    setPlaying(voice);
    try {
      await playSample(() => api.voiceSample(voice));
    } catch {
      toast("Couldn’t play that voice. Try again.", { tone: "error" });
    }
    setPlaying((now) => (now === voice ? undefined : now));
  }
  if (!settings)
    return error ? (
      <>
        <Problem>{error}</Problem>
        <Button variant="link" size="text" onClick={() => void load()}>
          Try again
        </Button>
      </>
    ) : (
      <p className="flex items-center gap-2.5 text-muted-foreground" role="status">
        <Spinner /> Loading…
      </p>
    );
  return (
    <>
      <p id="voice-about" className="mb-3.5 text-[13px] text-pretty text-muted-foreground">
        This voice reads the replies when you talk with Fillament, on all your devices.
      </p>
      <RadioGroup.Root asChild aria-label="Voice" aria-describedby="voice-about" value={settings.voice} onValueChange={(voice) => void choose(voice)}>
        <Card className="divide-y overflow-hidden">
          {settings.voices.map(({ id, name, about, sample }) => (
            <div key={id} className="flex items-center gap-2 pr-3 hover:bg-accent/50">
              <RadioGroup.Item value={id} aria-label={name} aria-describedby={"about-" + id} className="group flex min-w-0 flex-1 items-center gap-3.5 py-3.5 pl-[18px] text-left max-sm:pl-3.5">
                <span className="grid size-[18px] flex-none place-items-center rounded-full border-[1.5px] border-muted-foreground/60 group-data-[state=checked]:border-brand" aria-hidden="true">
                  <RadioGroup.Indicator className="size-[9px] rounded-full bg-brand" />
                </span>
                <span className="min-w-0">
                  <span className="text-sm font-[550]">{name}</span>
                  <span id={"about-" + id} className="mt-0.5 block text-[13px] text-pretty text-muted-foreground">
                    {about}
                  </span>
                </span>
              </RadioGroup.Item>
              {sample && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9 flex-none text-muted-foreground hover:text-foreground pointer-coarse:size-11"
                  aria-label={(playing === id ? "Stop the sample of " : "Play a sample of ") + name}
                  onClick={() => void play(id)}
                >
                  {playing === id ? <Square className="size-3.5 fill-current" /> : <Play className="size-4" />}
                </Button>
              )}
            </div>
          ))}
        </Card>
      </RadioGroup.Root>
      <p className="mx-1 mt-3.5 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
        ElevenLabs gets the sound while you talk, the replies it reads aloud, and the technical terms of the chat, to hear them right.
      </p>
    </>
  );
}
