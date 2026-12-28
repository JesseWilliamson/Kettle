import { useEffect, useRef, useState } from "react";
import { Confirm } from "@/components/confirm";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { voiceHost } from "@/lib/account";
import { api, failure, type VoiceChoice, type VoiceSettings as Settings } from "@/lib/api";
import { stopSample } from "@/lib/voice/sample";
import { HandwritingSetting } from "./handwriting-setting";
import { Panel, Problem } from "./panel";
import { VoiceLibrary } from "./voice-library";
import { VoiceList, type RowActions } from "./voice-list";
import { VoiceRow } from "./voice-row";

/** Which voice reads in a conversation. */
export function VoiceSettings() {
  return (
    <>
      {voiceHost ? <Voices /> : <Panel>{process.env.DESKTOP_SITE === "1" ? "Dictation and talking come with a Learnbetter account: sign in under Account. Everything else works without one." : "In a conversation, your browser’s own voice reads the replies. Which one that is depends on your device."}</Panel>}
      <HandwritingSetting />
      {voiceHost && (
        <p className="mx-1 mt-6 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
          ElevenLabs gets the sound while you talk, the replies it reads aloud, and the technical terms of the chat, to hear them right.
        </p>
      )}
    </>
  );
}

function Voices() {
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<RowActions["busy"]>();
  const [refused, setRefused] = useState<RowActions["refused"]>();
  const [removing, setRemoving] = useState<VoiceChoice>();
  const [asking, setAsking] = useState(false);
  const yours = useRef<HTMLButtonElement>(null);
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
  async function use({ id, name }: VoiceChoice) {
    setBusy({ voice: id, adding: !voices.some((v) => v.id === id) });
    setRefused(undefined);
    try {
      setSettings(await api.voiceSettings(id));
      toast(name + " reads your replies now.");
    } catch (e) {
      setRefused({ voice: id, why: failure(e, "Couldn’t save the voice.") });
    }
    setBusy(undefined);
  }
  const actions: RowActions = { chosen, busy, refused, onUse: (voice) => void use(voice) };
  return (
    <>
      <p className="mb-3.5 text-[13px] text-pretty text-muted-foreground">This voice reads the replies when you talk with Learnbetter, on all your devices.</p>
      {current && (
        <Card className="overflow-hidden" aria-label="Your voice">
          <VoiceRow voice={current} large />
        </Card>
      )}
      <Tabs defaultValue="all" className="mt-6 gap-3" onValueChange={() => setRefused(undefined)}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <TabsList aria-label="Voices to choose from" className="pointer-coarse:h-11!">
            <TabsTrigger value="all">All voices</TabsTrigger>
            <TabsTrigger value="yours" ref={yours}>
              Yours
            </TabsTrigger>
          </TabsList>
          <p className="text-xs text-muted-foreground pointer-coarse:hidden">
            <Key>Space</Key> plays, <Key>↑</Key> <Key>↓</Key> move on
          </p>
        </div>
        <Card className="overflow-hidden">
          {/* Kept while the other is open, with its search. */}
          <TabsContent value="all" forceMount className="data-[state=inactive]:hidden">
            <VoiceLibrary {...actions} />
          </TabsContent>
          <TabsContent value="yours">
            <p className="border-b px-[18px] py-3 text-[13px] text-pretty text-muted-foreground max-sm:px-3.5">The voices in the ElevenLabs account. Its plan has room for a number of them; removing one makes room for another.</p>
            <VoiceList
              label="Your voices"
              voices={voices}
              onRemove={(voice) => (voice.id !== chosen && voices.find((v) => v.id === voice.id)?.removable ? () => (setRemoving(voice), setAsking(true)) : undefined)}
              {...actions}
            />
          </TabsContent>
        </Card>
      </Tabs>
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`Remove ${removing?.name}?`}
        action="Remove"
        run={async () => {
          setSettings(await api.removeVoice(removing!.id));
          // Its row is gone, and the focus with it.
          setTimeout(() => yours.current?.focus(), 50);
        }}
      >
        The voice leaves the ElevenLabs account, for everything that uses it. While it’s in the library, you can choose it again.
      </Confirm>
    </>
  );
}
const Key = ({ children }: { children: string }) => <kbd className="rounded-[5px] border border-input px-1.5 py-px font-sans text-[11px]">{children}</kbd>;
