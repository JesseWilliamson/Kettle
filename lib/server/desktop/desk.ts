// The models connected on this computer: kept in connections.json in the app's
// folder, without the keys, which the keychain has (host.ts). It decides who
// answers what, and is all that Settings, Models talks to.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { AgentKind, Connection, ConnectedModel, Desktop } from "@/lib/schema/desktop";
import { EFFORTS, effortsOf, isClaude, isModel, modelName, MODELS, ownModel, setOwnModels, type Effort, type ModelId, type OwnModel } from "@/lib/schema/models";
import { fallback } from "../agent-loop";
import type { Clients } from "../clients";
import { Invalid } from "../errors";
import { openRouter, withOtherModels } from "../openrouter";
import { cost, type ModelUsage } from "../usage";
import { agentName, fetchAdapter, KINDS, launchOf, offers } from "./agents";
import { createAgent, type AgentClient } from "./agent";
import { answering, NotReady, type Params } from "./answer";
import { host } from "./host";
import { createKeyring, type Keyring } from "./keys";
import { addressOf, isNear, isOpenAI, modelsAt, openAi, priceOf, type Service } from "./openai";
import { createToolServer } from "./tool-server";

const Id = z.string().regex(/^k_[a-z0-9]{8}$/);
const effort = z.enum(EFFORTS.map((e) => e.id) as [Effort, ...Effort[]]);
const Model = z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(200), efforts: z.array(effort).optional() });
const Kept = z.discriminatedUnion("kind", [
  z.object({ id: Id, kind: z.literal("anthropic"), name: z.string() }),
  z.object({ id: Id, kind: z.literal("openrouter"), name: z.string() }),
  z.object({ id: Id, kind: z.literal("openai"), name: z.string(), url: z.string(), models: z.array(Model), sees: z.boolean() }),
  z.object({ id: Id, kind: z.literal("agent"), name: z.string(), agent: z.enum(["claude", "codex", "gemini", "opencode", "custom"]), command: z.string().optional(), models: z.array(Model), sees: z.boolean() }),
]);
type Kept = z.infer<typeof Kept>;
const Doc = z.object({ version: z.literal(1), connections: z.array(Kept), background: z.string().default("auto"), last: z.string().optional(), budgetUsd: z.number().min(0).max(10_000).default(20) });
type Doc = z.infer<typeof Doc>;

/** Where the companies are; tests put their own there. */
export const PLACES = { anthropic: "https://api.anthropic.com", openrouter: "https://openrouter.ai/api" };
type Tested = { connection: Omit<Kept, "id">; key?: string; note?: string };

const words = (value: unknown, most: number) => (typeof value === "string" ? value.trim().slice(0, most) : "");
const ownId = (connection: string, model: string): OwnModel["id"] => `own:${connection}/${model}`;

export function createDesk(places = PLACES, keys: Keyring = createKeyring()) {
  const at = host();
  const file = join(at.folder, "connections.json");
  let doc: Doc = { version: 1, connections: [], background: "auto", budgetUsd: 20 };
  try {
    doc = Doc.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch (e: any) {
    // One that can't be read is left as it is, under another name, and not written over.
    if (e?.code !== "ENOENT") {
      console.error("connections", e?.name);
      renameSync(file, file + ".unreadable");
    }
  }
  /** Signed in to an account: which models its site has. */
  let site: { models: boolean } | undefined;
  const tools = createToolServer();
  const agents = new Map<string, AgentClient>();

  function save() {
    mkdirSync(at.folder, { recursive: true });
    writeFileSync(file + ".new", JSON.stringify(doc, null, 2), { mode: 0o600 });
    renameSync(file + ".new", file);
    setOwnModels(own());
  }
  const of = (id: string) => doc.connections.find((c) => c.id === id);
  const has = (kind: Kept["kind"]) => doc.connections.find((c) => c.kind === kind);

  /** The models that a key for Anthropic or OpenRouter reaches. */
  const reached = (kind: "anthropic" | "openrouter") => MODELS.filter((m) => isClaude(m.id) === (kind === "anthropic"));
  function own(): OwnModel[] {
    return doc.connections.flatMap((c): OwnModel[] => {
      // The account has models of the same names, so these are told apart by whose they are.
      if (c.kind === "anthropic" || c.kind === "openrouter")
        return site ? reached(c.kind).map((m) => ({ id: ownId(c.id, m.id), name: m.name, maker: `Your ${c.name} key`, efforts: effortsOf(m.id).map((e) => e.id), sees: true, price: "known" })) : [];
      return c.models.map((m) => ({
        id: ownId(c.id, m.id),
        name: m.name,
        maker: c.name,
        efforts: c.kind === "openai" ? (isOpenAI(c.url) ? EFFORTS.map((e) => e.id) : []) : (m.efforts ?? []),
        sees: c.sees,
        price: c.kind === "agent" ? "plan" : priceOf(c, m.id) ? "known" : isNear(c.url) && !/[-:]cloud$/.test(m.id) ? "free" : "unknown",
      }));
    });
  }
  /** What is connected here, by the names everything in here goes by. */
  const offered = (): ModelId[] => [
    ...own().map((m) => m.id).filter((id) => plain(id) === id),
    ...(["openrouter", "anthropic"] as const).flatMap((kind) => (has(kind) ? reached(kind).map((m) => m.id) : [])),
  ];
  /** A model that a key reaches goes by its maker's name in here, and in an account by whose key it is. */
  function plain(id: string): string {
    const [, connection, model] = /^own:([^/]+)\/(.+)$/s.exec(id) ?? [];
    const kind = connection && of(connection)?.kind;
    return kind === "anthropic" || kind === "openrouter" ? model : id;
  }
  const shown = (id: ModelId): ModelId => (site && !id.startsWith("own:") ? ownId(has(isClaude(id) ? "anthropic" : "openrouter")!.id, id) : id);
  /** What the model menu shows: the account's models, then those connected here. */
  const menu = () => ({ offered: [...(site ? MODELS.filter((m) => site!.models || isClaude(m.id)).map((m) => m.id) : []), ...offered().map(shown)], own: own() });
  setOwnModels(own());

  // Clients, made when first needed. A key is looked up for each request.
  const keyOf = (id: string) => {
    const key = keys.get(id);
    if (!key) throw new NotReady(`The key for ${of(id)?.name ?? "this model"} isn’t here any more. Add it again in Settings, under Models.`);
    return key;
  };
  const anthropic = (id: string) => new Anthropic({ apiKey: keyOf(id), authToken: null, baseURL: places.anthropic });
  const router = (id: string) => openRouter({ baseURL: places.openrouter, fetch: (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("authorization", "Bearer " + keyOf(id));
    return fetch(url, { ...init, headers });
  } });
  const service = (c: Extract<Kept, { kind: "openai" }>): Service => ({ name: c.name, url: c.url, key: keys.get(c.id), sees: c.sees });
  function agent(id: string): AgentClient {
    let made = agents.get(id);
    if (!made) {
      const c = of(id) as Extract<Kept, { kind: "agent" }>;
      agents.set(id, (made = start(c.name, c.agent, c.command)));
    }
    return made;
  }
  const start = (name: string, kind: AgentKind, command?: string) =>
    createAgent({ name, folder: join(at.folder, "agents"), tools, launch: () => launchOf(at.folder, kind, command).catch((e) => { throw new NotReady(e.message); }) });

  /** Turns what a service said into what the person can do. */
  const plainly = (ai: Clients["ai"], name: string): Clients["ai"] => {
    const stream = (params: any, options: any) => {
      const answer = ai.beta.messages.stream(params, options);
      const final = answer.finalMessage.bind(answer);
      answer.finalMessage = () =>
        final().catch((e: any) => {
          const said = e?.status === 401 || e?.status === 403 ? `${name} didn’t accept the key. Check it in Settings, under Models.` : e?.status === 402 || /credit balance is too low/i.test(e?.message ?? "") ? `Your ${name} account has no credit left. Add some there, or choose another model.` : "";
          throw said ? new NotReady(said) : e;
        });
      return answer;
    };
    return { beta: { messages: { stream } } } as Clients["ai"];
  };

  /** Who answers for a model, and what the request is then. */
  function reach(model: string): { ai: Clients["ai"]; model: string } {
    const mine = /^own:([^/]+)\/(.+)$/s.exec(model);
    if (mine) {
      const c = of(mine[1]);
      if (c?.kind === "openai") return { ai: openAi(() => service(c), mine[2]), model };
      if (c?.kind === "agent") return { ai: agent(c.id).ai(mine[2]), model };
      throw new NotReady("The model you chose isn’t connected any more. Choose another below.");
    }
    const c = has(isClaude(model) ? "anthropic" : "openrouter");
    if (!c) throw new NotReady(doc.connections.length ? `${modelName(model) ?? "This model"} isn’t connected. Choose another model below.` : "No model is connected yet. Connect one in Settings, under Models.");
    if (c.kind === "anthropic") return { ai: plainly(anthropic(c.id) as unknown as Clients["ai"], "Anthropic"), model };
    return { ai: plainly(withOtherModels({} as Clients["ai"], () => router(c.id), () => true), "OpenRouter"), model };
  }

  /** Whether using it costs nothing beyond what the person pays anyway. */
  const covered = (id: string) => ["plan", "free"].includes(ownModel(id)?.price ?? "");
  /**
   * Who works in the background, for a job made for one of Claude's models.
   * By itself never somebody who is billed by the request while anybody else is
   * there: the model of the last chat, or another that costs nothing extra.
   */
  function worker(asked: string): string {
    if (doc.background !== "auto" && isModel(doc.background) && offered().includes(doc.background)) return doc.background;
    if (doc.last && covered(doc.last)) return doc.last;
    const small = asked.startsWith("claude-haiku");
    const first = (list: OwnModel[]) => {
      const named = small ? [/haiku/i, /luna|flash|mini|lite/i] : [/sonnet/i, /terra|sol\b/i, /default/i];
      for (const name of named) {
        const version = (m: OwnModel) => Number(/\d+(\.\d+)?/.exec(m.name)?.[0] ?? 0);
        const [found] = list.filter((m) => name.test(m.name) || name.test(m.id)).sort((a, b) => version(b) - version(a));
        if (found) return found.id;
      }
      return list[0]?.id;
    };
    const models = own();
    return first(models.filter((m) => covered(m.id))) ?? (has("anthropic") ? asked : has("openrouter") ? (small ? "openai/gpt-6-luna" : "openai/gpt-6.1-terra") : (first(models) ?? asked));
  }
  const unpaid = (model?: string) => {
    // What isn't offered was asked for by the work in the background.
    const chosen = model !== undefined && offered().some((id) => id === plain(model));
    const price = ownModel(chosen ? plain(model) : worker(model ?? "claude-sonnet-5-6"))?.price;
    return price !== undefined && price !== "known";
  };

  const pass = (choose: (model: string) => string): Clients["ai"] => {
    const stream = (params: any, options: any) => {
      const model = plain(choose(params.model));
      let to;
      try {
        to = reach(model);
      } catch (e) {
        return answering(async () => { throw e; }).beta.messages.stream(params, options);
      }
      if (model === params.model) return to.ai.beta.messages.stream(params, options);
      // What only Claude's own service has is left out for others.
      const { fallbacks, betas, session_id, ...rest } = params;
      const asked = { ...(fallbacks && { fallbacks }), ...(betas && { betas }) };
      const only = !isClaude(model) ? { ...(session_id && { session_id }) } : isClaude(params.model) ? asked : fallback(model);
      const answer = to.ai.beta.messages.stream({ ...rest, ...only, model } as Params, options);
      // It is written down under the name of the model that was asked for, so what it cost goes with it.
      const final = answer.finalMessage.bind(answer);
      answer.finalMessage = async () => {
        const message = await final();
        if (typeof (message.usage as { cost?: number }).cost !== "number") Object.assign(message.usage, { cost: cost(message.usage as ModelUsage, model) });
        return message;
      };
      return answer;
    };
    return { beta: { messages: { stream } } } as Clients["ai"];
  };

  // ---- What Settings asks for ----

  /** Looks whether something can be connected, at no cost: it asks for the list of models, or opens a session. */
  async function look(input: Record<string, unknown>, known?: Kept): Promise<Tested> {
    const kind = known?.kind ?? input.kind;
    const typed = words(input.key, 1000) || undefined;
    if (typed && !/^[!-~]+$/.test(typed)) throw new Invalid("A key has no spaces or special characters. Copy it again.");
    const key = typed ?? (known ? keys.get(known.id) : undefined);
    if (kind === "anthropic") {
      if (!key) throw new Invalid("Paste your key first.");
      await new Anthropic({ apiKey: key, authToken: null, baseURL: places.anthropic }).models.list({ limit: 1 }, { maxRetries: 0, timeout: 15_000 }).catch((e) => {
        throw new Invalid(e?.status === 401 || e?.status === 403 ? "Anthropic didn’t accept this key." : e?.status ? "Anthropic had a problem. Try again in a moment." : "Couldn’t reach Anthropic. Check your connection.");
      });
      return { connection: { kind, name: "Anthropic" }, key, note: "The key works. Whether there is credit shows with the first reply." };
    }
    if (kind === "openrouter") {
      if (!key) throw new Invalid("Paste your key first.");
      const r = await fetch(places.openrouter + "/v1/key", { headers: { authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => {
        throw new Invalid("Couldn’t reach OpenRouter. Check your connection.");
      });
      if (!r.ok) throw new Invalid(r.status === 401 || r.status === 403 ? "OpenRouter didn’t accept this key." : "OpenRouter had a problem. Try again in a moment.");
      const left = ((await r.json().catch(() => null)) as any)?.data?.limit_remaining;
      if (typeof left === "number" && left <= 0) throw new Invalid("The key works, but it has no credit left. Add some at OpenRouter.");
      return { connection: { kind, name: "OpenRouter" }, key, note: typeof left === "number" ? `The key works and may still spend $${left.toFixed(2)}.` : "The key works." };
    }
    if (kind === "openai") {
      let url: string;
      try {
        url = addressOf(input.url ?? (known as { url?: string } | undefined)?.url);
      } catch (e: any) {
        throw new Invalid(e.message);
      }
      // A key goes nowhere but where it was given for.
      if (known?.kind === "openai" && !typed && key && url !== known.url) throw new Invalid("The address changed, so give the key again.");
      const name = words(input.name, 40) || (isOpenAI(url) ? "OpenAI" : new URL(url).host);
      const found = await modelsAt({ name, url, key, sees: false }).catch((e) => {
        throw new Invalid(e.message);
      });
      const wanted = [...new Set((Array.isArray(input.models) ? input.models : []).flatMap((m) => words(m, 200) || []))];
      const unknown = wanted.filter((m) => !found.includes(m));
      if (unknown.length) throw new Invalid(`${name} has no model called “${unknown[0]}”.` + (found.length ? ` It has ${found.slice(0, 6).join(", ")}${found.length > 6 ? " and others" : ""}.` : ""));
      const models: ConnectedModel[] = wanted.map((id) => ({ id, name: MODELS.find((m) => isOpenAI(url) && m.id === "openai/" + id)?.name ?? id }));
      return { connection: { kind, name, url, models, sees: isOpenAI(url) || input.sees === true } as Tested["connection"], key, note: found.join("\n") };
    }
    if (kind === "agent") {
      const which = (known?.kind === "agent" ? known.agent : input.agent) as AgentKind;
      if (which !== "custom" && !KINDS.includes(which)) throw new Invalid("There is no such agent.");
      const command = which === "custom" ? words(input.command ?? (known as { command?: string } | undefined)?.command, 1000) : undefined;
      const name = which === "custom" ? words(input.name, 40) || known?.name || agentName(which) : agentName(which);
      const trial = start(name, which, command);
      try {
        const { models, sees, version } = await trial.test();
        return { connection: { kind, name, agent: which, ...(command ? { command } : {}), models: models.length ? models : [{ id: "default", name }], sees } as Tested["connection"], note: version ? `${name} answered (${version}).` : `${name} answered.` };
      } catch (e: any) {
        throw new Invalid(e instanceof NotReady ? e.message : `${name} couldn’t be connected. ${String(e?.message ?? "").slice(0, 200)}`);
      } finally {
        await trial.close();
      }
    }
    throw new Invalid("There is nothing like that to connect.");
  }

  return {
    /** Answers chats with the model that was chosen. */
    chat: pass((asked) => {
      const model = plain(asked);
      // Remembered for the work in the background, once it is one that is there.
      if (model !== doc.last && offered().some((id) => id === model)) {
        doc = { ...doc, last: model };
        save();
      }
      return model;
    }),
    /** Answers everything else. */
    work: pass(worker),
    unpaid,
    searches: () => !!has("anthropic"),
    get budgetUsd() {
      return doc.budgetUsd;
    },
    connected: () => doc.connections.length > 0,
    /** What the page has to know from its first moment. */
    menu,
    /** An account's models join those connected here, or leave again. */
    signedIn(models: { models: boolean } | undefined) {
      site = models;
      setOwnModels(own());
    },
    async state(): Promise<Omit<Desktop, "spentUsd">> {
      const now = worker("claude-sonnet-5-6");
      return {
        connections: doc.connections.map((c) => ({ ...c, key: !keys.get(c.id) ? "none" : keys.passes(c.id) ? "session" : "kept" }) as Connection),
        agents: await offers(at.folder),
        ...menu(),
        here: offered().map(shown),
        background: {
          choice: doc.background === "auto" || !isModel(doc.background) ? "auto" : offered().includes(doc.background) ? shown(doc.background) : doc.background,
          now: !doc.connections.length ? "nothing yet" : now === "claude-sonnet-5-6" && doc.background === "auto" ? "Claude Haiku and Sonnet" : (modelName(now) ?? "nothing yet") + (ownModel(now) ? ` (${ownModel(now)!.maker})` : ""),
          costs: !!doc.connections.length && !covered(now),
        },
        searches: !!has("anthropic"),
        budgetUsd: doc.budgetUsd,
        keychain: at.keychain,
        folder: at.folder,
        version: at.version,
      };
    },
    async test(input: Record<string, unknown>) {
      const known = typeof input.id === "string" ? of(input.id) : undefined;
      const { note, connection } = await look({ ...(known as object), ...input }, known);
      return { note: connection.kind === "openai" ? "" : note, found: connection.kind === "openai" ? note!.split("\n").filter(Boolean) : undefined };
    },
    async connect(input: Record<string, unknown>) {
      const known = typeof input.id === "string" ? of(input.id) : has(input.kind as Kept["kind"]) && ["anthropic", "openrouter"].includes(input.kind as string) ? has(input.kind as Kept["kind"]) : undefined;
      if (doc.connections.length >= 20 && !known) throw new Invalid("That’s as many as there can be. Remove one first.");
      const { connection, key } = await look(input, known);
      if (connection.kind === "openai" && !(connection as Extract<Kept, { kind: "openai" }>).models.length) throw new Invalid("Choose at least one model.");
      const id = known?.id ?? "k_" + randomBytes(4).toString("hex");
      if (key && key !== keys.get(id)) await keys.keep(id, key, input.store);
      const made = { ...connection, id } as Kept;
      doc = { ...doc, connections: known ? doc.connections.map((c) => (c.id === id ? made : c)) : [...doc.connections, made] };
      await agents.get(id)?.close();
      agents.delete(id);
      save();
    },
    async remove(id: unknown) {
      const gone = of(String(id));
      if (!gone) return;
      doc = { ...doc, connections: doc.connections.filter((c) => c !== gone) };
      save();
      await agents.get(gone.id)?.close();
      agents.delete(gone.id);
      await keys.forget(gone.id);
    },
    adapter: async (agent: unknown) => {
      if (!KINDS.includes(agent as (typeof KINDS)[number])) throw new Invalid("There is no such agent.");
      await fetchAdapter(at.folder, agent as AgentKind).catch((e) => {
        throw new Invalid(e.message);
      });
    },
    set({ background, budgetUsd }: Record<string, unknown>) {
      const chosen = typeof background === "string" ? plain(background) : background;
      if (chosen !== undefined && chosen !== "auto" && !(isModel(chosen) && offered().includes(chosen))) throw new Invalid("That model isn’t connected.");
      if (budgetUsd !== undefined && !(typeof budgetUsd === "number" && budgetUsd >= 0 && budgetUsd <= 10_000)) throw new Invalid("Give an amount in dollars, up to 10,000.");
      doc = { ...doc, ...(chosen !== undefined ? { background: chosen as string } : {}), ...(budgetUsd !== undefined ? { budgetUsd: budgetUsd as number } : {}) };
      save();
    },
    /** Ends every agent. */
    async close() {
      await Promise.all([...agents.values()].map((a) => a.close()));
      await tools.close();
    },
  };
}
export type Desk = ReturnType<typeof createDesk>;
