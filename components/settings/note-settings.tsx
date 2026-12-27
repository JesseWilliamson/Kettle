import { useEffect, useState } from "react";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api, failure, type CheckSettings } from "@/lib/api";
import { Problem } from "./panel";

const rows = [
  {
    key: "facts",
    label: "Check facts in notes",
    about: "When you write, change or import a note, its claims are checked. Your words are never changed for you.",
  },
  {
    key: "web",
    label: "Look claims up on the web",
    about: "If a claim can’t be judged from general knowledge, words from it may be sent to a web search.",
  },
  {
    key: "lookups",
    label: "Look things up during chats",
    about: "The teacher may send a question about the subject to a web search, never your name or your notes. Each costs a few cents.",
  },
] as const;

export function NoteSettings() {
  const [settings, setSettings] = useState<CheckSettings>();
  const [error, setError] = useState("");
  const load = () =>
    api.noteSettings().then(
      (s) => (setSettings(s), setError("")),
      (e) => setError(failure(e, "Couldn’t load these settings.")),
    );
  useEffect(() => void load(), []);
  async function change(change: Partial<CheckSettings>) {
    const before = settings;
    setSettings({ ...settings!, ...change });
    try {
      setSettings(await api.noteSettings(change));
    } catch (e) {
      setSettings(before);
      toast("Couldn’t save the setting. " + failure(e), { tone: "error" });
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
    <Card className="divide-y">
      {rows.map(({ key, label, about }) => (
        <div key={key} className="flex items-center justify-between gap-5 px-[18px] py-4 max-sm:p-3.5">
          <label htmlFor={"note-" + key} className="min-w-0 flex-1">
            <span className="text-sm font-[550]">{label}</span>
            <span id={"about-" + key} className="mt-0.5 block text-[13px] text-pretty text-muted-foreground">
              {about}
            </span>
          </label>
          <Switch
            id={"note-" + key}
            aria-label={label}
            aria-describedby={"about-" + key}
            checked={settings[key] && (key !== "web" || settings.facts)}
            disabled={key === "web" && !settings.facts}
            onCheckedChange={(on) => void change({ [key]: on })}
          />
        </div>
      ))}
    </Card>
  );
}
