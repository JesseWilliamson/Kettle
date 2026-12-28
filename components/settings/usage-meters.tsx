import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, failure, type Usage } from "@/lib/api";
import { setApp, useApp } from "@/lib/store";
import { isLocal, onComputer, otherModels } from "@/lib/account";
import { money, resetDay } from "@/lib/usage";
import "./meter.css";
import { Panel, Problem } from "./panel";

const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? (bytes / 1024 ** 3).toFixed(2) + " GB"
    : bytes >= 1024 ** 2
      ? (bytes / 1024 ** 2).toFixed(1) + " MB"
      : Math.ceil(bytes / 1024) + " KB";
const count = (n: number) => n.toLocaleString();

/** "$0.42 · 12 minutes heard · 8,400 characters read aloud" */
const voiceUse = ({ usd, seconds, characters }: Usage["voice"]) =>
  [
    money(usd),
    seconds > 0 &&
      (seconds < 60
        ? "less than a minute"
        : Math.round(seconds / 60) === 1
          ? "1 minute"
          : count(Math.round(seconds / 60)) + " minutes") + " heard",
    characters > 0 && count(characters) + " characters read aloud",
  ]
    .filter(Boolean)
    .join(" · ");

type MeterProps = { name: string; used: number; limit: number; text: string; detail?: string; part?: string | false };
function Meter({ name, used, limit, text, detail, part }: MeterProps) {
  const ratio = limit > 0 ? Math.min(1, used / limit) : 1;
  return (
    <div className="usage-meter" data-level={ratio >= 1 ? "full" : ratio >= 0.8 ? "high" : "ok"}>
      <div className="mb-1 flex justify-between gap-3">
        <span className="font-[550]">{name}</span>
        <span className="tabular-nums opacity-80">{text}</span>
      </div>
      <meter min={0} max={1} low={0.8} high={0.99} optimum={0} value={ratio} aria-label={name + ": " + text} />
      {detail && <small className="mt-1 block text-[12.5px] text-muted-foreground">{detail}</small>}
      {part && <small className="mt-0.5 block text-[12.5px] text-muted-foreground">{part}</small>}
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
              text={money(usage.ai.usd) + " of " + money(usage.ai.budgetUsd)}
              detail={
                count(usage.ai.turns) +
                (usage.ai.turns === 1 ? " request · " : " requests · ") +
                count(Object.values(usage.ai.tokens).reduce((a, b) => a + b, 0)) +
                " tokens · resets " +
                resetDay(usage.month)
              }
              part={usage.voice.usd > 0 && "Of this, voice: " + voiceUse(usage.voice)}
            />
            {!isLocal && (
              <>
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
              </>
            )}
            <Meter
              name="Storage"
              used={usage.storage.bytes}
              limit={usage.storage.limitBytes}
              text={size(usage.storage.bytes) + " of " + size(usage.storage.limitBytes)}
            />
            {!isLocal && (
              <>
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
              </>
            )}
            <div className="mt-1 flex items-start gap-2 text-[13px] text-muted-foreground">
              <p>
                {isLocal ? "Agents and models on this computer aren’t counted in money. " : ""}AI spend is estimated
                at list prices, from token counts and from how much voice was used. It includes reading your files and
                answers for your graph. When the budget is used up, chat stops and your browser takes over voice until
                it resets.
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
        {onComputer && !isLocal && "This is what your account uses. What the models you connected on this computer cost is counted apart, in Models, and what they are sent goes to them. "}
        {isLocal
          ? "This limit is for your own keys, and you set it in Models. What you write, the chat so far and what a reply draws on go to the model that answers: to the service whose key you gave, to the agent you connected and the company behind it, or nowhere if the model runs on this computer."
          : otherModels
            ? "Replies come from the AI model chosen in the message box. Your messages and drawings, the chat so far, and any propositions or notes a reply draws on are sent to Anthropic for a Claude model. For the others they go through OpenRouter to a company that runs the model and doesn’t train on them. Your graph, notes, interactive pages and imported files are always handled by Claude, at Anthropic."
            : "Replies come from Claude, an AI model made by Anthropic. Your messages and drawings, the chat so far, and any propositions or notes a reply draws on are sent to Anthropic to write them. Files you import are sent there too, to be read."}
      </p>
    </>
  );
}
