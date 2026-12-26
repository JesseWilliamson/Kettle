/** This month's use of the account's limits. */
export type Usage = {
  month: string;
  ai: {
    /** Everything that counts towards the budget, the voice too. */
    usd: number;
    budgetUsd: number;
    today: number;
    dailyTurns: number;
    turns: number;
    tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  };
  /** The part of `ai.usd` that the speech service cost: sound heard, characters read. */
  voice: { usd: number; seconds: number; characters: number };
  mcp: { today: number; daily: number; month: number };
  storage: { bytes: number; limitBytes: number; files: number; fileLimit: number };
  agents: { count: number; limit: number };
};
