// What the app on one's own computer (desktop/) knows of the models connected to
// it. Both the page and the server use it; no key is ever part of it.
import type { Effort, ModelId, OwnModel } from "./models";

export type AgentKind = "claude" | "codex" | "gemini" | "opencode" | "custom";
/** A model of a connection, by the name its service has for it. */
export type ConnectedModel = { id: string; name: string; efforts?: Effort[] };
export type Connection = {
  id: string;
  name: string;
  /** Where its key is: with the system's keychain, only in memory until the app ends, or there is none. */
  key: "kept" | "session" | "none";
} & (
  | { kind: "anthropic" | "openrouter" }
  | { kind: "openai"; url: string; models: ConnectedModel[]; sees: boolean }
  | { kind: "agent"; agent: AgentKind; command?: string; models: ConnectedModel[]; sees: boolean }
);

/** An agent that can be connected, and what stands in the way of it here. */
export type AgentOffer = {
  agent: Exclude<AgentKind, "custom">;
  name: string;
  /** Its own program is on this computer. */
  installed: boolean;
  /** It speaks ACP through a program of its own, which can be fetched: how large that is. */
  adapter?: { ready: boolean; size: string; package: string };
  /** What this app can't rule out, in a sentence or two. */
  reach: string;
  /** What its maker says about using a plan through other programs. */
  plan: { says: string; url: string };
};

export type Desktop = {
  connections: Connection[];
  agents: AgentOffer[];
  /** What the model menu shows, in this order: with an account, its models come first. */
  offered: ModelId[];
  /** Those of them that are connected here. */
  here: ModelId[];
  own: OwnModel[];
  /** Who does the work in the background: chosen, or found by itself. `costs`: each request is billed, or may be. */
  background: { choice: ModelId | "auto"; now: string; costs: boolean };
  /** Whether what is connected can look things up on the web. */
  searches: boolean;
  /** The most that the keys may cost in a month (USD), by our own count. */
  budgetUsd: number;
  /** What they have cost this month, counted here and nowhere else. */
  spentUsd: number;
  /** Whether the system has a keychain for keys, and what it is called. */
  keychain: { secure: boolean; name: string };
  /** Where everything is. */
  folder: string;
  version: string;
};

/** The account the app is signed in to. "unreachable": its site can't be asked now. "ended": it has to be signed in to again. */
export type Linked = { state: "in" | "unreachable" | "ended"; name: string; email: string; site: string };
/** What the page knows from its first moment. */
export type OnComputer = Pick<Desktop, "offered" | "own"> & { link?: Linked };
/** How far signing in is. */
export type SigningIn = { state: "none" | "waiting" | "connected" } | { state: "failed"; error: string };

/** Said when a key can't be stored safely, so that the page can ask. */
export const NO_KEYCHAIN = "no-keychain";
