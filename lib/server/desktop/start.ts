// Starts the server of the desktop app: the local site (dev.ts) with the models
// connected in Settings, Models (desk.ts), and only for the app's own window. It
// may be signed in to an account on Learnbetter's site (link.ts).
import type { OnComputer } from "@/lib/schema/desktop";
import { everything, HERE, startDev } from "../dev";
import { services } from "../services";
import { createDesk, type Desk } from "./desk";
import { createKeyring } from "./keys";
import { createLink, type Link } from "./link";

const held = globalThis as { learnbetterDesk?: Desk; learnbetterLink?: Link; learnbetterClose?: () => Promise<void> };
/** The models connected here. Kept on globalThis, so that every route has the same. */
export const desk = (): Desk => held.learnbetterDesk!;
export const link = (): Link => held.learnbetterLink!;

export async function startDesktop() {
  if (held.learnbetterDesk) return;
  const keys = createKeyring();
  const made = createDesk(undefined, keys);
  // On one's own computer only money needs a limit.
  process.env.AI_DAILY_TURNS = "100000";
  process.env.AI_MONTHLY_USD = String(made.budgetUsd);
  // What judges speech is Python (cloud/sounds), which isn't brought along: that comes with an account (link.ts).
  const here = (await startDev({ ai: made.work, chat: made.chat, unpaid: made.unpaid, searches: made.searches, sounds: null }))!;
  const linked = (held.learnbetterLink = createLink({ keys, desk: made, here }));
  linked.begin();
  // desktop/server.mjs takes this for the sign that everything is there.
  held.learnbetterDesk = made;
  // desktop/server.mjs calls this before the process ends.
  held.learnbetterClose = async () => {
    await Promise.race([Promise.all([made.close(), linked.close()]), new Promise((r) => setTimeout(r, 3500))]);
    everything().save();
  };
}
/** What the page has to know at once: the models, and how it is with the account. */
export async function onComputer(): Promise<OnComputer> {
  // First, because the site says then what else there is.
  const linked = await link().state();
  return { ...desk().menu(), link: linked };
}
/** What the connected models cost this month, by our own count (USD), with an account and without. */
export const spent = async () => (await link().here.usage.summary(HERE, { manifest: { files: {} }, agents: 0 })).ai.usd;
/** The limit holds from the next request on, with an account or without. */
export function setBudget(usd: number) {
  process.env.AI_MONTHLY_USD = String(usd);
  for (const its of [link().here, services()]) its.usage.limits.aiMonthlyUsd = usd;
}
