import { useRef, useState, type ReactNode } from "react";
import { Confirm } from "@/components/confirm";
import { Card } from "@/components/page";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, failure, type OwnVoice, type VoiceChoice, type VoiceSettings } from "@/lib/api";
import { languageName } from "@/lib/speech/languages";
import { VoiceLibrary, type LibraryStart } from "./voice-library";
import { VoiceList, type RowActions } from "./voice-list";

/** The voices to choose one from: ElevenLabs' whole library, and those in the
    account there. For the one that reads replies, and for a language's phrases. */
export function VoicePicker({ settings, chosen, onSettings, onUse, ...start }: LibraryStart & {
  settings: VoiceSettings;
  /** The one in use here. */
  chosen?: string;
  /** Called when one was taken out of the account. */
  onSettings: (settings: VoiceSettings) => void;
  /** Rejects with the reason when it can't be used. */
  onUse: (voice: VoiceChoice) => Promise<void>;
}) {
  const { voice: reading, voices } = settings;
  const [busy, setBusy] = useState<RowActions["busy"]>();
  const [refused, setRefused] = useState<RowActions["refused"]>();
  const [removing, setRemoving] = useState<VoiceChoice>();
  const [asking, setAsking] = useState(false);
  const yours = useRef<HTMLButtonElement>(null);
  async function use(voice: VoiceChoice) {
    setBusy({ voice: voice.id, adding: !voices.some((v) => v.id === voice.id) });
    setRefused(undefined);
    try {
      await onUse(voice);
    } catch (e) {
      setRefused({ voice: voice.id, why: failure(e, "Couldn’t save the voice.") });
    }
    setBusy(undefined);
  }
  /** What else it is needed for, and so why it can't be removed. */
  const task = ({ id, languages = [] }: OwnVoice) =>
    [id === reading && id !== chosen && "Reads your replies", languages.length && `Says your ${new Intl.ListFormat("en").format(languages.map(languageName))} phrases`].filter(Boolean).join(" · ");
  const actions: RowActions = { chosen, busy, refused, onUse: (voice) => void use(voice) };
  return (
    <>
      <Tabs defaultValue="all" className="gap-3" onValueChange={() => setRefused(undefined)}>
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
            <VoiceLibrary {...start} {...actions} />
          </TabsContent>
          <TabsContent value="yours">
            <p className="border-b px-[18px] py-3 text-[13px] text-pretty text-muted-foreground max-sm:px-3.5">The voices in the ElevenLabs account. Its plan has room for a number of them; removing one makes room for another.</p>
            <VoiceList
              label="Your voices"
              voices={voices.map((v) => ({ ...v, about: [v.about, task(v)].filter(Boolean).join(" · ") }))}
              onRemove={(voice) => (voice.id !== reading && voices.find((v) => v.id === voice.id)?.removable ? () => (setRemoving(voice), setAsking(true)) : undefined)}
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
          onSettings(await api.removeVoice(removing!.id));
          // Its row is gone, and the focus with it. A tab that gets it opens, so not if they went somewhere else already.
          setTimeout(() => {
            const at = document.activeElement;
            if (!at || at === document.body || at.closest("[role=alertdialog]")) yours.current?.focus();
          }, 50);
        }}
      >
        The voice leaves the ElevenLabs account, for everything that uses it. While it’s in the library, you can choose it again.
      </Confirm>
    </>
  );
}
const Key = ({ children }: { children: ReactNode }) => <kbd className="rounded-[5px] border border-input px-1.5 py-px font-sans text-[11px]">{children}</kbd>;
