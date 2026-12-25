/** This month's use of the account's limits. */
export type Usage = {
  month: string;
  ai: {
    usd: number;
    budgetUsd: number;
    today: number;
    dailyTurns: number;
    turns: number;
    tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  };
  mcp: { today: number; daily: number; month: number };
  storage: { bytes: number; limitBytes: number; files: number; fileLimit: number };
  agents: { count: number; limit: number };
};
