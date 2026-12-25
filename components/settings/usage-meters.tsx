import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, failure } from "@/lib/api";
import { setApp, useApp } from "@/lib/store";
import "./meter.css";
import { Panel, Problem } from "./panel";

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

type MeterProps = { name: string; used: number; limit: number; text: string; detail?: string };
function Meter({ name, used, limit, text, detail }: MeterProps) {
  const ratio = limit > 0 ? Math.min(1, used / limit) : 1;
  return (
    <div className="usage-meter" data-level={ratio >= 1 ? "full" : ratio >= 0.8 ? "high" : "ok"}>
      <div className="mb-1 flex justify-between gap-3">
        <span className="font-[550]">{name}</span>
        <span className="tabular-nums opacity-80">{text}</span>
      </div>
      <meter
        min={0}
        max={1}
        low={0.8}
        high={0.99}
        optimum={0}
        value={ratio}
        aria-label={name + ": " + text}
      />
      {detail && <small className="mt-1 block text-[12.5px] text-muted-foreground">{detail}</small>}
    </div>
  );
}

/** Live use of the account's limits. Counters reset monthly and daily (UTC). */
export function UsageMeters() {
  const usage = useApp((s) => s.usage);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  function refresh() {
    setLoading(true);
    setError("");
    api
      .usage()
      .then(
        (usage) => setApp({ usage }),
        (e) => setError(failure(e)),
      )
      .finally(() => setLoading(false));
  }
  useEffect(refresh, []);
  return (
    <>
      <Panel>
        {usage ? (
          <div className="grid gap-4">
            <Meter
              name="AI budget this month"
              used={usage.ai.usd}
              limit={usage.ai.budgetUsd}
              text={"$" + usage.ai.usd.toFixed(2) + " of $" + usage.ai.budgetUsd.toFixed(2)}
              detail={
                count(usage.ai.turns) +
                (usage.ai.turns === 1 ? " request · " : " requests · ") +
                count(Object.values(usage.ai.tokens).reduce((a, b) => a + b, 0)) +
                " tokens · resets " +
                resetDay(usage.month)
              }
            />
            <Meter
              name="AI requests today"
              used={usage.ai.today}
              limit={usage.ai.dailyTurns}
              text={count(usage.ai.today) + " of " + count(usage.ai.dailyTurns)}
            />
            <Meter
              name="Agent tool calls today"
              used={usage.mcp.today}
              limit={usage.mcp.daily}
              text={count(usage.mcp.today) + " of " + count(usage.mcp.daily)}
              detail={count(usage.mcp.month) + " this month over MCP"}
            />
            <Meter
              name="Storage"
              used={usage.storage.bytes}
              limit={usage.storage.limitBytes}
              text={size(usage.storage.bytes) + " of " + size(usage.storage.limitBytes)}
            />
            <Meter
              name="Files"
              used={usage.storage.files}
              limit={usage.storage.fileLimit}
              text={count(usage.storage.files) + " of " + count(usage.storage.fileLimit)}
            />
            <Meter
              name="Agents"
              used={usage.agents.count}
              limit={usage.agents.limit}
              text={usage.agents.count + " of " + usage.agents.limit}
            />
            <div className="mt-1 flex items-start gap-2 text-[13px] text-muted-foreground">
              <p>
                AI spend is estimated from token counts at list prices. It includes reading your files and answers for
                your graph. Chat stops when a limit is reached and resumes when it resets.
              </p>
              <button
                className="flex-none p-0.5 disabled:opacity-50"
                onClick={refresh}
                disabled={loading}
                aria-label="Refresh usage"
                title="Refresh usage"
              >
                <RefreshCw className="size-4" />
              </button>
            </div>
            {error && <Problem>{error}</Problem>}
          </div>
        ) : error ? (
          <Problem>{error}</Problem>
        ) : (
          <p className="mb-3 text-muted-foreground" role="status">
            Loading usage…
          </p>
        )}
      </Panel>
      <p className="mx-1 mt-3.5 max-w-[64ch] text-[13px] leading-[1.55] text-muted-foreground">
        Replies come from Claude, an AI model made by Anthropic. Your messages and drawings, the chat so far, and any propositions or
        sources a reply draws on are sent to Anthropic to write them. A drawing goes with a few earlier versions of it unless you turn them off on the thinkpad. Sources you import are sent there too, to be read.
      </p>
    </>
  );
}
