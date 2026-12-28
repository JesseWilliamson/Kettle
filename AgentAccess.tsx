import { useEffect, useState } from "react";
import { Bot, Copy, KeyRound, Trash2 } from "lucide-react";
import { accountFetch } from "./account";
import "./agent-access.css";

type Agent = { id: string; name: string; scope: "read" | "write"; created: string };

async function agents(body: object) {
  const r = await accountFetch("/v2/agents", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(data.error || "Could not update agent access.");
  return data;
}

// Remote MCP access for agents such as Claude Code, Codex and Copilot.
// Each token is shown once; the server keeps only its digest.
export function AgentAccess() {
  const [list, setList] = useState<Agent[]>([]);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "write">("read");
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const url = location.origin + "/mcp";
  useEffect(() => {
    agents({ action: "list" })
      .then((d) => setList(d.agents))
      .catch((e) => fail(e.message));
  }, []);
  async function run(task: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await task();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not update agent access.");
    } finally {
      wait(false);
    }
  }
  const create = () =>
    run(async () => {
      const d = await agents({ action: "create", name, scope });
      setList((l) => [...l, d.agent]);
      setCreated({ name: d.agent.name, token: d.token });
      setName("");
    });
  const revoke = (agent: Agent) =>
    run(async () => {
      if (!confirm("Revoke " + agent.name + "? It loses access immediately.")) return;
      await agents({ action: "revoke", id: agent.id });
      setList((l) => l.filter((a) => a.id !== agent.id));
      if (created?.name === agent.name) setCreated(null);
    });
  const claude = created &&
    `claude mcp add --transport http learnbetter ${url} --header "Authorization: Bearer ${created.token}"`;
  const json = created &&
    JSON.stringify(
      { servers: { learnbetter: { type: "http", url, headers: { Authorization: "Bearer " + created.token } } } },
      null,
      2,
    );
  return (
    <div className="agent-access">
      <h3><Bot /> Agent access</h3>
      <p>
        Agents such as Claude Code connect over MCP at <code>{url}</code>. They can search your graph and read
        your sources. Agents with write access can also import new sources. What they read goes to their model
        provider.
      </p>
      {list.length > 0 && (
        <ul>
          {list.map((a) => (
            <li key={a.id}>
              <span>{a.name}</span>
              <small>{a.scope === "write" ? "Read and write" : "Read only"} · added {new Date(a.created).toLocaleDateString()}</small>
              <button aria-label={"Revoke " + a.name} disabled={busy} onClick={() => revoke(a)}><Trash2 /></button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <input
          aria-label="Agent name"
          placeholder="Agent name, e.g. Claude Code"
          maxLength={64}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select aria-label="Access" value={scope} onChange={(e) => setScope(e.target.value as "read" | "write")}>
          <option value="read">Read only</option>
          <option value="write">Read and write</option>
        </select>
        <button type="submit" disabled={busy || !name.trim()}><KeyRound /> Create token</button>
      </form>
      {created && (
        <div className="agent-token" role="status">
          <p>Copy the token for {created.name} now. It is not shown again.</p>
          <Snippet label="Token" text={created.token} />
          <Snippet label="Claude Code" text={claude!} />
          <Snippet label="VS Code, Copilot and other MCP clients" text={json!} />
          <button onClick={() => setCreated(null)}>Done</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function Snippet({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <figure>
      <figcaption>{label}</figcaption>
      <pre>{text}</pre>
      <button
        aria-label={"Copy " + label}
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
      >
        <Copy /> {copied ? "Copied" : "Copy"}
      </button>
    </figure>
  );
}
