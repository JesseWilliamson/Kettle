import { useEffect, useId, useState } from "react";
import { Cpu, KeyRound, SquareTerminal } from "lucide-react";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Problem } from "@/components/settings/panel";
import { isLocal } from "@/lib/account";
import { failure } from "@/lib/api";
import { about, change, costs, loadDesktop, tryConnection, useDesktop } from "@/lib/desktop";
import type { AgentOffer, Connection, Desktop } from "@/lib/schema/desktop";
import { modelName } from "@/lib/schema/models";
import { money } from "@/lib/usage";
import { Connect, SERVICES, type Kind } from "./connect";

const hint = "text-[13px] text-pretty text-muted-foreground";
const heading = "mt-8 mb-2.5 text-[15px] font-[650]";
const say = (e: unknown, what: string) => toast(what + " " + failure(e), { tone: "error" });

/** Settings, Models: what is connected, what can be, and who works in the background. */
export default function Models() {
  const desktop = useDesktop((s) => s.desktop);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState<{ kind: Kind; known?: Connection }>();
  const load = () => loadDesktop().then(() => setError(""), (e) => setError(failure(e, "Couldn’t load your models.")));
  useEffect(() => void load(), []);
  if (!desktop)
    return error ? (
      <>
        <Problem>{error}</Problem>
        <Button variant="link" size="text" onClick={() => void load()}>
          Try again
        </Button>
      </>
    ) : (
      <p className="flex items-center gap-2.5 text-muted-foreground" role="status">
        <Spinner /> Looking for what is on this computer…
      </p>
    );
  const { connections, agents, keychain } = desktop;
  const free = SERVICES.filter((s) => !connections.some((c) => (s.url === undefined ? c.kind === s.id : c.kind === "openai" && c.url === s.url)));
  return (
    <>
      <p className={hint + " mb-3.5 max-w-[64ch]"}>
        {isLocal ? "Connect the models that teach you. You can have several and choose between them in the message box." : "Your account’s models are in the message box already. Those you connect here are there too, work in the chats of your account, and stay on this computer."}{" "}
        {keychain.secure ? `Keys are locked in this computer’s keychain (${keychain.name}) and never shown again.` : "This computer has no keychain that Learnbetter can use, so you are asked before a key is stored."}
      </p>
      {connections.length ? (
        <Card className="divide-y">
          {connections.map((c) => (
            <Connected key={c.id} c={c} own={desktop.own} edit={() => setAsked({ kind: c.kind === "agent" ? c.agent : c.kind, known: c })} />
          ))}
        </Card>
      ) : (
        <Card className="px-[18px] py-4 text-sm">Nothing is connected yet. Choose one below to begin.</Card>
      )}

      <h3 className={heading}>With your own key</h3>
      <Card className="divide-y">
        {free.map((s) => (
          <Choice key={s.id} Icon={s.near ? Cpu : KeyRound} name={s.name} about={s.about} action="Connect" run={() => setAsked({ kind: s.id })} />
        ))}
      </Card>

      <h3 className={heading}>With an agent on this computer</h3>
      <p className={hint + " mb-3 max-w-[64ch]"}>An agent you already use answers as your teacher, with what you signed in to there. Learnbetter gives it its own tools, an empty folder and nothing else.</p>
      <Card className="divide-y">
        {agents
          .filter((a) => !connections.some((c) => c.kind === "agent" && c.agent === a.agent))
          .map((a) => (
            <Choice key={a.agent} Icon={SquareTerminal} name={a.name} about={standing(a)} action={a.installed ? "Connect" : undefined} run={() => setAsked({ kind: a.agent })} />
          ))}
        <Choice Icon={SquareTerminal} name="Another agent" about="Any program that speaks the Agent Client Protocol (ACP), started by a command you give." action="Connect" run={() => setAsked({ kind: "custom" })} />
      </Card>

      {!!connections.length && <Work desktop={desktop} />}
      <h3 className={heading}>What only some models can do</h3>
      <Card className="px-[18px] py-4 text-sm">
        <ul className="grid gap-2">
          <li>
            <strong className="font-[550]">Looking things up on the web:</strong> {desktop.searches ? "on, with your Anthropic key." : "off. It needs an Anthropic key, also for checking facts against the web."}
          </li>
          <li>
            <strong className="font-[550]">Seeing pictures, drawings and scanned pages:</strong> {sight(desktop)}
          </li>
          <li>
            <strong className="font-[550]">PDFs with text in them:</strong> every model can read them.
          </li>
        </ul>
      </Card>
      {asked && <Connect {...asked} desktop={desktop} leave={() => setAsked(undefined)} />}
    </>
  );
}

const standing = (a: AgentOffer) => (!a.installed ? "Not found on this computer. Install it and sign in there first." : a.adapter && !a.adapter.ready ? `On this computer. It needs a small program between the two (${a.adapter.size}).` : "On this computer.");
function sight({ own, here }: Desktop) {
  const blind = own.filter((m) => m.sees === false).map((m) => m.name);
  if (!here.length) return "depends on the model.";
  if (!blind.length) return "all your models can.";
  return blind.length === here.length ? "none of your models can. They are told that there is a picture." : `not ${blind.join(", ")}, which are told that there is a picture. Your others can.`;
}

function Choice({ Icon, name, about, action, run }: { Icon: typeof Cpu; name: string; about: string; action?: string; run: () => void }) {
  return (
    <div className="flex items-center gap-3.5 px-[18px] py-3.5 max-sm:px-3.5">
      <Icon className="size-[18px] flex-none text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-[550]">{name}</p>
        <p className={hint}>{about}</p>
      </div>
      {action && (
        <Button variant="outline" size="sm" aria-label={`${action} ${name}`} onClick={run}>
          {action}
        </Button>
      )}
    </div>
  );
}

function Connected({ c, own, edit }: { c: Connection; own: Desktop["own"]; edit: () => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; wrong?: boolean }>();
  const [removing, setRemoving] = useState(false);
  async function test() {
    setBusy(true);
    setSaid(undefined);
    await tryConnection({ id: c.id }).then(
      ({ note, found }) => setSaid({ text: note || `It answers and has ${found?.length ?? 0} models.` }),
      (e) => setSaid({ text: failure(e), wrong: true }),
    );
    setBusy(false);
  }
  return (
    <div className="px-[18px] py-3.5 max-sm:px-3.5" role="group" aria-label={c.name}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
        <div className="min-w-[200px] flex-1">
          <p className="text-sm font-[550]">{c.name}</p>
          <p className={hint}>{about(c)}</p>
          <p className={hint}>
            {costs(c, own)}.{c.key === "session" && " The key is only kept until you close the app."}
          </p>
        </div>
        {removing ? (
          <div className="flex items-center gap-2">
            <span className="text-[13px]">Remove it{c.key === "none" ? "" : " and its key"}?</span>
            <Button variant="outline" size="sm" autoFocus onClick={() => setRemoving(false)}>
              Keep
            </Button>
            <Button variant="destructive" size="sm" onClick={() => void change("remove", { id: c.id }).catch((e) => say(e, "Couldn’t remove it."))}>
              Remove
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void test()}>
              {busy ? "Testing…" : "Test"}
            </Button>
            {c.kind !== "agent" && (
              <Button variant="outline" size="sm" onClick={edit}>
                Change
              </Button>
            )}
            <Button variant="ghost-destructive" size="sm" onClick={() => setRemoving(true)}>
              Remove
            </Button>
          </div>
        )}
      </div>
      {said && (
        <p className={`mt-2 text-[13px] ${said.wrong ? "text-danger" : "text-muted-foreground"}`} role={said.wrong ? "alert" : "status"}>
          {said.text}
        </p>
      )}
    </div>
  );
}

/** The work in the background, and the limit of the keys. */
function Work({ desktop }: { desktop: Desktop }) {
  const { background, here, own, budgetUsd, spentUsd } = desktop;
  const [budget, setBudget] = useState(String(budgetUsd));
  const id = useId();
  const amount = budget.trim() === "" ? NaN : Number(budget);
  return (
    <>
      <h3 className={heading}>Work in the background</h3>
      <Card className="divide-y text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-[18px] py-4">
          <label htmlFor={id + "w"} className="min-w-[220px] flex-1">
            <span className="font-[550]">Who does it</span>
            <span className={hint + " mt-0.5 block"}>{isLocal ? "Reading your notes, keeping the graph and checking facts." : "What follows from chats with models connected here, such as keeping the graph. The rest your account does itself."} Now: {background.now}, {background.costs ? "which costs money each time" : "at no extra cost"}. Chosen for you, it is the model you last chatted with, or another that costs nothing extra; a key only when there is nothing else.</span>
          </label>
          <select
            id={id + "w"}
            className="h-9 max-w-[260px] rounded-md border border-input bg-secondary px-2.5 text-sm"
            value={background.choice}
            onChange={(e) => void change("set", { background: e.target.value }).catch((e) => say(e, "Couldn’t save that."))}
          >
            <option value="auto">Choose for me</option>
            {here.map((m) => (
              <option key={m} value={m}>
                {modelName(m)} · {["plan", "free"].includes(own.find((o) => o.id === m)?.price ?? "") ? "no extra cost" : "costs money"}
              </option>
            ))}
          </select>
        </div>
        <form
          className="flex flex-wrap items-center justify-between gap-3 px-[18px] py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void change("set", { budgetUsd: amount }).then(
              () => toast("The limit is saved."),
              (e) => say(e, "Couldn’t save the limit."),
            );
          }}
        >
          <label htmlFor={id + "b"} className="min-w-[220px] flex-1">
            <span className="font-[550]">Monthly limit for your keys, in dollars</span>
            <span className={hint + " mt-0.5 block"}>{money(spentUsd)} this month, by Learnbetter’s own count. Services whose prices it doesn’t know, agents and models on this computer aren’t in it. Set a limit with the service too.</span>
          </label>
          <span className="flex gap-2">
            <Input id={id + "b"} className="w-24" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} />
            <Button type="submit" variant="outline" disabled={!(amount >= 0 && amount <= 10_000) || amount === budgetUsd}>
              Save
            </Button>
          </span>
        </form>
      </Card>
    </>
  );
}
