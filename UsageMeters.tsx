import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { loadUsage, type Usage } from "./ui/cloudAi";
import "./usage-meters.css";

const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? (bytes / 1024 ** 3).toFixed(2) + " GB"
    : bytes >= 1024 ** 2
      ? (bytes / 1024 ** 2).toFixed(1) + " MB"
      : Math.ceil(bytes / 1024) + " KB";
const count = (n: number) => n.toLocaleString();
const resetDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
};

function Meter({ name, used, limit, text, detail }: { name: string; used: number; limit: number; text: string; detail?: string }) {
  const ratio = limit > 0 ? Math.min(1, used / limit) : 1;
  return (
    <div className="usage-meter" data-level={ratio >= 1 ? "full" : ratio >= 0.8 ? "high" : "ok"}>
      <div>
        <span>{name}</span>
        <span>{text}</span>
      </div>
      <meter min={0} max={1} low={0.8} high={0.99} optimum={0} value={ratio} aria-label={name + ": " + text} />
      {detail && <small>{detail}</small>}
    </div>
  );
}

// Live usage against the account's limits. Counters reset monthly and daily (UTC).
export function UsageMeters() {
  const [usage, setUsage] = useState<Usage>();
  const [error, fail] = useState("");
  const [loading, load] = useState(true);
  function refresh() {
    load(true);
    fail("");
    loadUsage()
      .then(setUsage, (e) => fail(e.message))
      .finally(() => load(false));
  }
  useEffect(refresh, []);
  if (!usage)
    return <p role={error ? "alert" : "status"}>{error || "Loading usage…"}</p>;
  const { ai, mcp, storage, agents } = usage;
  const tokens = ai.tokens.input + ai.tokens.output + ai.tokens.cacheRead + ai.tokens.cacheWrite;
  return (
    <div className="usage-meters">
      <Meter
        name="AI budget this month"
        used={ai.usd}
        limit={ai.budgetUsd}
        text={"$" + ai.usd.toFixed(2) + " of $" + ai.budgetUsd.toFixed(2)}
        detail={
          count(ai.turns) + (ai.turns === 1 ? " request · " : " requests · ") + count(tokens) + " tokens · resets " + resetDay(usage.month)
        }
      />
      <Meter
        name="AI requests today"
        used={ai.today}
        limit={ai.dailyTurns}
        text={count(ai.today) + " of " + count(ai.dailyTurns)}
      />
      <Meter
        name="Agent tool calls today"
        used={mcp.today}
        limit={mcp.daily}
        text={count(mcp.today) + " of " + count(mcp.daily)}
        detail={count(mcp.month) + " this month over MCP"}
      />
      <Meter
        name="Storage"
        used={storage.bytes}
        limit={storage.limitBytes}
        text={size(storage.bytes) + " of " + size(storage.limitBytes)}
      />
      <Meter
        name="Files"
        used={storage.files}
        limit={storage.fileLimit}
        text={count(storage.files) + " of " + count(storage.fileLimit)}
      />
      <Meter name="Agents" used={agents.count} limit={agents.limit} text={agents.count + " of " + agents.limit} />
      <p className="usage-note">
        AI spend is estimated from token counts at Claude API prices. It includes Claude reading your sources and
        chats into your graph. Chat stops when a limit is reached and resumes when it resets.
        <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh usage" title="Refresh usage">
          <RefreshCw />
        </button>
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
