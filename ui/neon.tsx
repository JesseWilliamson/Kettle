import { useEffect, useState } from "react";
import { accountFetch, accountId } from "../account";
import type { Turn } from "./Chat";

export const hasHostedAI =
  !!accountId &&
  !!document.querySelector('meta[name="kettle-ai"][content="neon"]');

type Allowance = {
  perMinute: number;
  perDay: number;
  usedToday: number;
  monthMicros: number;
  usedMicros: number;
  dayReset: string;
  monthReset: string;
};

const dollars = (micros: number) => "US$" + (micros / 1_000_000).toFixed(2);
const reset = (s: string) =>
  new Date(s).toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export function NeonSettings() {
  const [usage, setUsage] = useState<Allowance | null>();
  useEffect(() => {
    const controller = new AbortController();
    accountFetch("/v1/ai/usage", {
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        setUsage(await r.json());
      })
      .catch(() => {
        if (!controller.signal.aborted) setUsage(null);
      });
    return () => controller.abort();
  }, []);
  return (
    <>
      <p>
        Kettle sends your question, up to four earlier exchanges and any shared
        notes or memories to GPT-5.4 nano via Neon. This uses Kettle credits,
        separate from ChatGPT. One question can use several calls.
      </p>
      <div className="sc-allowance" role="status">
        {usage ? (
          <>
            <strong>
              {usage.perDay - usage.usedToday} of {usage.perDay} calls left
              today
            </strong>
            <span>
              {usage.perMinute} per minute · Resets {reset(usage.dayReset)}
            </span>
            <progress
              aria-label="Daily calls used"
              value={usage.usedToday}
              max={usage.perDay}
            />
            <span>
              Monthly estimate · {dollars(usage.usedMicros)} of{" "}
              {dollars(usage.monthMicros)}
            </span>
            <span>
              Resets {reset(usage.monthReset)} · Shared across your bots
            </span>
          </>
        ) : usage === null ? (
          "Couldn’t load your allowance. Check your sign-in."
        ) : (
          "Checking your allowance…"
        )}
      </div>
    </>
  );
}

export async function askNeon(
  input: string,
  history: Turn[],
  signal: AbortSignal,
) {
  if (!hasHostedAI) throw Error("Hosted AI is unavailable.");
  const r = await accountFetch("/v1/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "error",
    signal,
    body: JSON.stringify({
      messages: [
        ...history.slice(-4).flatMap((turn) => [
          { role: "user", content: turn.q },
          { role: "assistant", content: turn.answer?.slice(0, 2500) },
        ]),
        { role: "user", content: input },
      ],
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403)
    throw Error("Your Kettle session changed. Sign in again.");
  if (r.status === 413)
    throw Error("Shorten your message or send fewer notes.");
  if (r.status === 429) {
    if (data.error === "account_minute")
      throw Error(
        "Too many model calls. Try again in " +
          (r.headers.get("retry-after") || 60) +
          " seconds.",
      );
    const scope = data.error?.startsWith("project_")
      ? "Kettle’s shared"
      : "Your";
    const period = data.error?.endsWith("_day") ? "daily" : "monthly";
    const until =
      period === "daily" ? data.usage?.dayReset : data.usage?.monthReset;
    throw Error(
      scope +
        " " +
        period +
        " AI limit was reached." +
        (until ? " Resets " + reset(until) + "." : ""),
    );
  }
  if (data.error === "reply_limit")
    throw Error(
      "The reply reached its length limit. Ask for a shorter answer.",
    );
  if (!r.ok || typeof data.message?.content !== "string")
    throw Error(
      "Neon AI couldn’t finish this request. Check your allowance before retrying.",
    );
  return data.message.content as string;
}
