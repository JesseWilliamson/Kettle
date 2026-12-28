// Starts the server of the desktop app: the local site (dev.ts) with the models
// connected in Settings, Models (desk.ts), and only for the app's own window.
import { startDev } from "../dev";
import { services } from "../services";
import { createDesk, type Desk } from "./desk";

const held = globalThis as { learnbetterDesk?: Desk; learnbetterClose?: () => Promise<void> };
/** The models connected here. Kept on globalThis, so that every route has the same. */
export const desk = (): Desk => held.learnbetterDesk!;

export async function startDesktop() {
  if (held.learnbetterDesk) return;
  const made = (held.learnbetterDesk = createDesk());
  // On one's own computer only money needs a limit.
  process.env.AI_DAILY_TURNS = "100000";
  process.env.AI_MONTHLY_USD = String(made.budgetUsd);
  await startDev({ ai: made.work, chat: made.chat, unpaid: made.unpaid, searches: made.searches });
  // desktop/server.mjs calls this before the process ends.
  held.learnbetterClose = async () => {
    await made.close();
    const { everything } = await import("../dev");
    everything().save();
  };
}
/** The limit holds from the next request on. */
export function setBudget(usd: number) {
  services().usage.limits.aiMonthlyUsd = usd;
}
