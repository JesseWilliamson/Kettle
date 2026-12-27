import { useEffect, useState } from "react";
import { RadioGroup } from "radix-ui";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { voiceHost } from "@/lib/account";
import { api, failure, type VoiceSettings as Settings } from "@/lib/api";
import { onLearning } from "@/lib/speech/learning";
import { HandwritingSetting } from "./handwriting-setting";
import { LanguageVoices } from "./language-voices";
import { Panel, Problem } from "./panel";
import { SampleButton } from "./sample-button";

/** Which voice reads in a conversation, and which say the phrases of a language. */
export function VoiceSettings() {
  return (
    <>
      {voiceHost ? <Voices /> : <Panel>In a conversation, your browser’s own voice reads the replies. Which one that is depends on your device.</Panel>}
      <HandwritingSetting />
      <LanguageVoices />
      {voiceHost && (
        <p className="mx-1 mt-6 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
          ElevenLabs gets the sound while you talk, the replies and phrases it reads aloud, and the technical terms of the chat, to hear them right. When you practise saying a phrase, your recording stays on this device.
        </p>
      )}
    </>
  );
}

function Voices() {
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState("");
  const load = () =>
    api.voiceSettings().then(
      (s) => (setSettings(s), setError("")),
      (e) => setError(failure(e, "Couldn’t load the voices.")),
    );
  useEffect(() => {
    void load();
    // Voices of a language being learnt are chosen below, not here.
    return onLearning(() => void load());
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
              {sample && <SampleButton name={name} load={() => api.voiceSample(id)} />}
            </div>
          ))}
        </Card>
      </RadioGroup.Root>
    </>
  );
}
