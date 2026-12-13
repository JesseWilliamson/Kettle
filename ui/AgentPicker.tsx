import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Command,
  FolderOpen,
  RefreshCw,
  Terminal,
  Unplug,
} from "lucide-react";
import type { Recipe, useAgent } from "./acp";
import { Button } from "./button";
import "./agents.css";

export function AgentPicker({
  agent,
  thinking,
}: {
  agent: ReturnType<typeof useAgent>;
  thinking: boolean;
}) {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [revision, refresh] = useState(0);
  const [busy, scan] = useState(false);
  const [failed, fail] = useState(false);
  const [extra, expand] = useState(false);
  const [draft, set] = useState("");
  const [showMissing, show] = useState(false);
  const discover = agent.discover;
  useEffect(() => {
    if (!discover) return;
    let live = true;
    scan(true);
    fail(false);
    discover()
      .then(
        (list) => {
          if (live) setRecipes(list);
        },
        () => {
          if (live) {
            setRecipes([]);
            fail(true);
          }
        },
      )
      .finally(() => {
        if (live) scan(false);
      });
    return () => {
      live = false;
    };
  }, [discover, revision]);
  useEffect(() => {
    if (agent.agent) {
      set("");
      expand(false);
    }
  }, [agent.agent]);
  const available = recipes.filter((r) => r.installed),
    missing = recipes.filter((r) => !r.installed);
  const disabled = thinking || !!agent.operation;
  const args = draft.split(/\r?\n/).filter(Boolean);
  return (
    <div className="ka-picker">
      <div className="ka-heading">
        <strong>Local agents</strong>
        {discover && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh agents"
            title="Search PATH again"
            disabled={busy || disabled}
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw size={15} />
          </Button>
        )}
      </div>
      <div className="ka-list">
        {agent.agent && (
          <div className="ka-agent ka-selection">
            <Check size={17} />
            <span>
              <b>{agent.agent.name}</b>
              <small>Selected for ACP chats</small>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Disconnect"
              aria-label="Disconnect"
              onClick={agent.disconnect}
              disabled={disabled}
            >
              <Unplug size={15} />
            </Button>
          </div>
        )}
        {!agent.agent && (
          <div className="ka-status" role="status">
            {busy ? "Looking for agents…" : "No agent selected"}
          </div>
        )}
        {available
          .filter((r) => r.name !== agent.agent?.name)
          .map((r) => (
            <button
              type="button"
              key={r.id}
              className="ka-agent"
              aria-label={"Connect " + r.name}
              disabled={disabled || busy}
              onClick={() => agent.choose({ id: r.id })}
            >
              <Command size={16} />
              <span>
                <b>{r.name}</b>
                <small>{r.command}</small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
        {missing.length > 0 && (
          <>
            <button
              type="button"
              className="ka-line"
              aria-expanded={showMissing}
              onClick={() => show(!showMissing)}
            >
              {showMissing ? <ChevronDown /> : <ChevronRight />}Not found on
              PATH ({missing.length})
            </button>
            {showMissing && (
              <div className="ka-missing">
                {missing.map((r) => (
                  <div key={r.id}>
                    <span>{r.name}</span>
                    <code>{r.command}</code>
                  </div>
                ))}
                <p>
                  Install the agent or adapter separately, then refresh. You can
                  also browse to it below.
                </p>
              </div>
            )}
          </>
        )}
        {failed && (
          <div className="ka-status" role="alert">
            Couldn’t scan PATH. Choose a file below.
          </div>
        )}
      </div>
      <div className="ka-custom">
        <button
          type="button"
          className="ka-line"
          aria-expanded={extra}
          onClick={() => expand(!extra)}
          disabled={disabled}
        >
          <Terminal />
          Custom arguments{extra ? <ChevronDown /> : <ChevronRight />}
        </button>
        {extra && (
          <label>
            One argument per line. Omit shell quotes and secrets.
            <textarea
              aria-label="Agent arguments"
              rows={3}
              autoComplete="off"
              spellCheck={false}
              maxLength={4096}
              placeholder="--acp"
              value={draft}
              onChange={(e) => set(e.target.value)}
              disabled={disabled}
            />
          </label>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label={agent.agent ? "Change agent" : "Choose agent"}
          onClick={() =>
            agent.choose(extra && args.length ? { args } : undefined)
          }
        >
          <FolderOpen size={15} />
          {agent.operation === "choose"
            ? "Waiting for confirmation…"
            : "Browse for executable…"}
        </Button>
      </div>
      {agent.error && (
        <p role="alert">
          {agent.error.replace(
            /^Error invoking remote method '[^']+': (?:Error: )?/,
            "",
          )}
        </p>
      )}
    </div>
  );
}
