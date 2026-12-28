import { useId, useState } from "react";
import { cn } from "cn";
import { Problem } from "@/components/settings/panel";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ApiError, failure } from "@/lib/api";
import { change, tryConnection } from "@/lib/desktop";
import { NO_KEYCHAIN, type AgentKind, type Connection, type Desktop } from "@/lib/schema/desktop";

type Service = "anthropic" | "openrouter" | "gpt" | "ollama" | "lmstudio" | "openai";
export type Kind = Service | AgentKind;
export const SERVICES: { id: Service; name: string; about: string; url?: string; near?: boolean; keys?: string }[] = [
  { id: "anthropic", name: "Anthropic", about: "Claude models. Works best with Learnbetter, and the only one that can look things up on the web.", keys: "platform.claude.com, under API keys" },
  { id: "openrouter", name: "OpenRouter", about: "GPT and Kimi models with one key.", keys: "openrouter.ai, under Keys" },
  { id: "gpt", name: "OpenAI", about: "GPT models, straight from their maker.", url: "https://api.openai.com/v1", keys: "platform.openai.com, under API keys" },
  { id: "ollama", name: "Ollama", about: "Models that run on this computer, free. What you write stays here, unless you choose one of its cloud models.", url: "http://localhost:11434/v1", near: true },
  { id: "lmstudio", name: "LM Studio", about: "Models that run on this computer, free. What you write stays here.", url: "http://localhost:1234/v1", near: true },
  { id: "openai", name: "Another service", about: "Any address that works like OpenAI’s.", url: "" },
];

const label = "mb-1.5 block text-[13px] font-[550]";
const hint = "mt-1.5 text-[12.5px] text-pretty text-muted-foreground";

/** Asks for what a connection needs, looks whether it works, and stores it. */
export function Connect({ kind, known, desktop, leave }: { kind: Kind; known?: Connection; desktop: Desktop; leave: () => void }) {
  const service = SERVICES.find((s) => s.id === kind);
  const agent = desktop.agents.find((a) => a.agent === kind);
  const old = known?.kind === "openai" ? known : undefined;
  const addressed = service?.url !== undefined;
  const id = useId();
  const [key, setKey] = useState("");
  const [url, setUrl] = useState(old?.url ?? service?.url ?? "");
  const [name, setName] = useState(known?.name ?? (kind === "openai" || kind === "custom" ? "" : (service?.name ?? "")));
  const [command, setCommand] = useState("");
  const [models, setModels] = useState((old?.models ?? []).map((m) => m.id).join(", "));
  const [sees, setSees] = useState(old?.sees ?? false);
  const [found, setFound] = useState<string[]>();
  const [said, setSaid] = useState<{ text: string; wrong?: boolean }>();
  const [busy, setBusy] = useState<"test" | "connect" | "adapter">();
  const [unsafe, setUnsafe] = useState(false);
  const adapter = agent?.adapter && !agent.adapter.ready ? agent.adapter : undefined;
  const wanted = models.split(",").map((m) => m.trim()).filter(Boolean);

  const input = {
    ...(known ? { id: known.id } : {}),
    ...(service ? { kind: addressed ? "openai" : kind } : { kind: "agent", agent: kind }),
    ...(key.trim() ? { key: key.trim() } : {}),
    ...(addressed ? { url, name, models: wanted, sees } : {}),
    ...(kind === "custom" ? { command, name } : {}),
  };
  async function run(what: "test" | "connect", store?: "weak" | "session") {
    setBusy(what);
    setSaid(undefined);
    try {
      if (what === "connect") {
        await change("connect", { ...input, ...(store ? { store } : {}) });
        toast((name || agent?.name || "It") + (known ? " is saved." : " is connected."));
        document.getElementById("page-title")?.scrollIntoView({ block: "center" });
        return leave();
      }
      const { note, found } = await tryConnection(input);
      setFound(found);
      setSaid({ text: note || (found?.length ? `It answers and has ${found.length === 1 ? "one model" : found.length + " models"}.` : "It answers, but has no models yet.") });
    } catch (e) {
      if (e instanceof ApiError && e.message === NO_KEYCHAIN) setUnsafe(true);
      else setSaid({ text: failure(e), wrong: true });
    }
    setBusy(undefined);
  }
  async function getAdapter() {
    setBusy("adapter");
    setSaid(undefined);
    await change("adapter", { agent: kind }).catch((e) => setSaid({ text: failure(e), wrong: true }));
    setBusy(undefined);
  }
  const ready = !busy && (addressed ? !!url.trim() && !!wanted.length : kind === "custom" ? !!command.trim() : service ? !!key.trim() || !!known : !adapter);
  const title = `${known ? "Change" : "Connect"} ${kind === "openai" ? (known?.name ?? "another service") : kind === "custom" ? "another agent" : (service?.name ?? agent?.name)}`;
  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-32px)] flex-col gap-0 rounded-2xl border-input bg-popover p-0 shadow-pop sm:max-w-[500px]" onInteractOutside={(e) => e.preventDefault()}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void run("connect");
          }}
        >
          <div className="grid min-h-0 gap-4 overflow-y-auto px-[22px] pt-[22px] text-sm">
            <div>
              <DialogTitle className="text-[17px] leading-[1.35]">{title}</DialogTitle>
              <DialogDescription className="mt-2 text-sm leading-[1.55] text-muted-foreground">
                {service ? service.about : agent ? `${agent.name} answers as your teacher, with what you are signed in to there.` : "Learnbetter starts the command and speaks the Agent Client Protocol (ACP) with it."}
              </DialogDescription>
            </div>
            {kind === "openai" && (
              <div>
                <label className={label} htmlFor={id + "n"}>Name</label>
                <Input id={id + "n"} placeholder="How it is called in the menus" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            )}
            {addressed && (
              <div>
                <label className={label} htmlFor={id + "u"}>Address</label>
                <Input id={id + "u"} placeholder="https://…/v1" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} />
              </div>
            )}
            {service && !service.near && (
              <div>
                <label className={label} htmlFor={id + "k"}>{kind === "openai" ? "Key, if it needs one" : "Key"}</label>
                <Input id={id + "k"} type="password" autoComplete="off" spellCheck={false} placeholder={known && known.key !== "none" ? "Stays as it is" : ""} value={key} onChange={(e) => setKey(e.target.value)} />
                {service.keys && <p className={hint}>You make one at {service.keys}. It is billed there, apart from any subscription.</p>}
              </div>
            )}
            {addressed && (
              <div>
                <label className={label} htmlFor={id + "m"}>Models</label>
                <Input id={id + "m"} spellCheck={false} placeholder="Test first to see what there is" value={models} onChange={(e) => setModels(e.target.value)} />
                {!!found?.length && (
                  <div className="mt-2 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto" role="group" aria-label="Models it has">
                    {found.map((m) => {
                      const on = wanted.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={on}
                          className={cn("rounded-full border px-2.5 py-1 text-[12.5px]", on ? "border-brand bg-brand-soft" : "border-input hover:bg-accent")}
                          onClick={() => setModels((on ? wanted.filter((w) => w !== m) : [...wanted, m]).join(", "))}
                        >
                          {m}
                        </button>
                      );
                    })}
                  </div>
                )}
                {kind !== "gpt" && !url.includes("//api.openai.com") && (
                  <label className="mt-3 flex items-center gap-2 text-[13px]">
                    <input type="checkbox" className="size-4 accent-(--brand)" checked={sees} onChange={(e) => setSees(e.target.checked)} />
                    These models can see pictures
                  </label>
                )}
                {service?.near && <p className={hint}>Choose one that can call tools and read long texts. Small ones often can’t follow a lesson.</p>}
              </div>
            )}
            {kind === "custom" && (
              <>
                <div>
                  <label className={label} htmlFor={id + "n"}>Name</label>
                  <Input id={id + "n"} placeholder="How it is called in the menus" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div>
                  <label className={label} htmlFor={id + "c"}>Command</label>
                  <Input id={id + "c"} className="font-mono text-[13px]" spellCheck={false} placeholder="goose acp" value={command} onChange={(e) => setCommand(e.target.value)} />
                </div>
              </>
            )}
            {!service && (
              <div className="grid gap-3 rounded-xl border bg-card px-4 py-3.5 text-[13px] leading-[1.55]">
                <p>
                  <strong className="font-[550]">What it can reach.</strong> {agent?.reach ?? "Learnbetter offers it no files and no terminal, starts it in an empty folder, and refuses what it asks to do. But a program you start has your rights on this computer, and Learnbetter can’t switch the tools of one it doesn’t know off."}{" "}
                  If it uses a tool of its own all the same, Learnbetter stops it, but only after the fact.
                </p>
                {agent && (
                  <p>
                    <strong className="font-[550]">Your plan.</strong> {agent.plan.says}{" "}
                    <a className="text-brand-ink underline underline-offset-2" href={agent.plan.url} target="_blank" rel="noreferrer">Read it</a>
                  </p>
                )}
              </div>
            )}
            {adapter && (
              <p className="text-[13px] leading-[1.55]">
                {agent!.name} speaks ACP through a program of the ACP project, <span className="font-mono text-[12.5px]">{adapter.package}</span>. It is fetched from npm once ({adapter.size}) and kept in Learnbetter’s folder, under its own licence.
              </p>
            )}
            {unsafe && (
              <div className="rounded-xl border border-warn/40 bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] px-4 py-3.5 text-[13px] leading-[1.55]" role="alert">
                <p className="mb-3">This computer has no keychain that Learnbetter can use, such as GNOME Keyring or KWallet. If you store the key all the same, any program you run could read it.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={!!busy} onClick={() => void run("connect", "session")}>Only until I close the app</Button>
                  <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => void run("connect", "weak")}>Store it all the same</Button>
                </div>
              </div>
            )}
            {said && (said.wrong ? <Problem>{said.text}</Problem> : <p role="status">{said.text}</p>)}
          </div>
          <div className="flex justify-end gap-2 px-[22px] pt-4 pb-[18px]">
            <Button type="button" variant="outline" onClick={leave}>Cancel</Button>
            {adapter ? (
              <Button type="button" disabled={!!busy} onClick={() => void getAdapter()}>{busy ? "Fetching…" : "Get it"}</Button>
            ) : (
              <>
                <Button type="button" variant="outline" disabled={!!busy || (addressed ? !url.trim() : kind === "custom" ? !command.trim() : !!service && !key.trim() && !known)} onClick={() => void run("test")}>
                  {busy === "test" ? "Testing…" : "Test"}
                </Button>
                <Button type="submit" disabled={!ready || unsafe}>{busy === "connect" ? "Connecting…" : known ? "Save" : "Connect"}</Button>
              </>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
