import { useEffect, useState } from "react";
import { Copy, KeyRound, Trash2 } from "lucide-react";
import { Confirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { onComputer } from "@/lib/account";
import { api, failure, type Agent } from "@/lib/api";
import { Panel, PanelButton, Problem } from "./panel";

const field = "h-[34px] rounded-[9px] border border-input px-[11px] text-[13.5px]";

/** MCP access for agents such as Claude Code, Codex and Copilot. Each token is
    shown once; the server keeps only its digest. */
export function AgentAccess() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Agent["scope"]>("read");
  const [created, setCreated] = useState<{ name: string; token: string }>();
  const [revoking, setRevoking] = useState<Agent>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const url = (onComputer?.link?.site ?? location.origin) + "/mcp";
  useEffect(() => {
    api.agents().then(setAgents, (e) => setError(failure(e)));
  }, []);
  async function create() {
    setBusy(true);
    setError("");
    try {
      const { agent, token } = await api.createAgent(name, scope);
      setAgents((list) => [...list, agent]);
      setCreated({ name: agent.name, token });
      setName("");
    } catch (e) {
      setError(failure(e, "Could not update agent access."));
    } finally {
      setBusy(false);
    }
  }
  async function revoke(agent: Agent) {
    await api.revokeAgent(agent.id);
    setAgents((list) => list.filter((a) => a.id !== agent.id));
    if (created?.name === agent.name) setCreated(undefined);
  }
  const headers = { Authorization: "Bearer " + created?.token };
  return (
    <Panel>
      <p className="mb-3 text-muted-foreground">
        Agents such as Claude Code connect over MCP at{" "}
        <code className="rounded-[5px] bg-secondary px-[0.35em] py-[0.1em] font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[0.85em]">{url}</code>. They
        can search your graph and read your notes. Agents with write access can also import files. What they
        read goes to their model provider.
      </p>
      {agents.length > 0 && (
        <ul className="my-2">
          {agents.map((agent) => (
            <li key={agent.id} className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5 border-t py-2">
              <span>{agent.name}</span>
              <small className="col-start-1 text-[0.8333em] opacity-70">
                {agent.scope === "write" ? "Read and write" : "Read only"} · added{" "}
                {new Date(agent.created).toLocaleDateString()}
              </small>
              <Button
                variant="ghost"
                size="icon"
                className="col-start-2 row-span-2 row-start-1"
                aria-label={"Revoke " + agent.name}
                disabled={busy}
                onClick={() => setRevoking(agent)}
              >
                <Trash2 className="size-[15px]" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3.5 mb-1.5 flex flex-wrap gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Input
          className={field + " w-auto flex-[1_1_160px] bg-background focus:border-brand focus:outline-none"}
          aria-label="Agent name"
          placeholder="Agent name, e.g. Claude Code"
          maxLength={64}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          className={field + " bg-secondary px-[13px] font-[550] hover:border-muted-foreground"}
          aria-label="Access"
          value={scope}
          onChange={(e) => setScope(e.target.value as Agent["scope"])}
        >
          <option value="read">Read only</option>
          <option value="write">Read and write</option>
        </select>
        <PanelButton type="submit" disabled={busy || !name.trim()}>
          <KeyRound /> Create token
        </PanelButton>
      </form>
      {created && (
        <div className="mt-3 rounded-xl border border-brand-line bg-brand-soft p-3.5" role="status">
          <p className="mb-3">Copy the token for {created.name} now. It is not shown again.</p>
          <Snippet label="Token" text={created.token} />
          <Snippet
            label="Claude Code"
            text={`claude mcp add --transport http learnbetter ${url} --header "Authorization: ${headers.Authorization}"`}
          />
          <Snippet
            label="VS Code, Copilot and other MCP clients"
            text={JSON.stringify({ servers: { learnbetter: { type: "http", url, headers } } }, null, 2)}
          />
          <PanelButton onClick={() => setCreated(undefined)}>Done</PanelButton>
        </div>
      )}
      {error && <Problem>{error}</Problem>}
      <Confirm
        open={!!revoking}
        onOpenChange={(open) => !open && setRevoking(undefined)}
        title={"Revoke " + (revoking?.name ?? "") + "?"}
        action="Revoke"
        run={() => revoke(revoking!)}
      >
        <p>It loses access immediately.</p>
      </Confirm>
    </Panel>
  );
}

function Snippet({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <figure className="my-2">
      <figcaption className="text-[0.85em] opacity-80">{label}</figcaption>
      <pre className="my-[1em] max-h-40 overflow-auto rounded-[9px] border bg-background px-3 py-2.5 font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[0.85em] break-all whitespace-pre-wrap select-all">
        {text}
      </pre>
      <PanelButton
        aria-label={"Copy " + label}
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
      >
        <Copy /> {copied ? "Copied" : "Copy"}
      </PanelButton>
    </figure>
  );
}
