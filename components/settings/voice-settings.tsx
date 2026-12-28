import { useEffect, useState } from "react";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { isLocal, voiceHost } from "@/lib/account";
import { api, failure, type VoiceSettings as Settings } from "@/lib/api";
import { voice } from "@/lib/voice";
import { stopSample } from "@/lib/voice/sample";
import { HandwritingSetting } from "./handwriting-setting";
import { MomentsSetting } from "./moments-setting";
import { Panel, Problem } from "./panel";
import { VoicePicker } from "./voice-picker";
import { VoiceRow } from "./voice-row";

/** Which voice reads the replies. */
export function VoiceSettings() {
  return (
    <>
      {voiceHost ? (
        <Voices />
      ) : (
        <Panel>
          {isLocal
            ? "When you press “Read aloud”, this computer’s own voice reads the reply, if it has one. Dictation, talking and other voices come with a Learnbetter account: sign in under Account. Everything else works without one."
            : "In a conversation, and when you press “Read aloud”, your browser’s own voice reads the replies. Which one that is depends on your device."}
        </Panel>
      )}
      {/* Both are about what is said while somebody works. */}
      {!isLocal && (
        <>
          <HandwritingSetting />
          <MomentsSetting />
        </>
      )}
      <p className="mx-1 mt-6 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
        Learning a language? Its accent {voiceHost ? "and the voice for its phrases are" : "is"} under{" "}
        <ViewLink to={{ view: "settings", section: "languages" }} className="font-[550] text-brand-ink hover:underline">
          Languages
        </ViewLink>
        .
      </p>
      {voiceHost && (
        <p className="mx-1 mt-2 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
          ElevenLabs gets the sound while you talk, the replies it reads aloud, and the technical terms of the chat, to hear them right.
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
  useEffect(() => (void load(), stopSample), []);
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
  const { voice: chosen, voices } = settings;
  const current = voices.find((v) => v.id === chosen);
  return (
    <>
      <p className="mb-3.5 text-[13px] text-pretty text-muted-foreground">This voice reads the replies when you talk with Learnbetter or press “Read aloud”, on all your devices.</p>
      {current && (
        <Card className="overflow-hidden" aria-label="Your voice">
          <VoiceRow voice={current} large />
        </Card>
      )}
      <div className="mt-6">
        <VoicePicker
          settings={settings}
          chosen={chosen}
          onSettings={setSettings}
          onUse={async ({ id, name }) => {
            setSettings(await api.voiceSettings(id));
            voice.chosen();
            toast(name + " reads your replies now.");
          }}
        />
      </div>
    </>
  );
}
