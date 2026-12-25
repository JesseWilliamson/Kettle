// Personal access tokens for MCP agents. Only SHA-256 digests of tokens are
// stored. A token resolves to one account and is checked against that
// account's agent list on every request, so revocation takes effect at once.
import { createHash, randomBytes } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Conflict, Invalid } from "./store.mjs";

const MAX_AGENTS = 20;
export const SCOPES = ["read", "write"];
const digest = (token) => createHash("sha256").update(token).digest("hex");
const status = (e) => e?.$metadata?.httpStatusCode;
const missing = (e) => e?.name === "NoSuchKey" || status(e) === 404;

export function createAgents({ s3, bucket, now = Date.now }) {
  const listKey = (account) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/agents.json";
  };
  const tokenKey = (hash) => "v2/agent-tokens/" + hash;

  async function load(account) {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: listKey(account) }));
      return { agents: JSON.parse(await r.Body.transformToString()).agents || [], etag: r.ETag };
    } catch (e) {
      if (missing(e)) return { agents: [], etag: undefined };
      throw e;
    }
  }
  async function save(account, agents, etag) {
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: listKey(account),
          Body: JSON.stringify({ agents }),
          ContentType: "application/json",
          ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
        }),
      );
    } catch (e) {
      if ([409, 412].includes(status(e))) throw new Conflict("Agents changed");
      throw e;
    }
  }
  async function update(account, change) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { agents, etag } = await load(account);
      const next = change(agents);
      try {
        await save(account, next, etag);
        return next;
      } catch (e) {
        if (!(e instanceof Conflict)) throw e;
      }
    }
    throw new Conflict("Agents are busy. Retry.");
  }
  const visible = ({ id, name, scope, created }) => ({ id, name, scope, created });

  async function list(account) {
    return (await load(account)).agents.map(visible);
  }
  async function create(account, name, scope) {
    name = typeof name === "string" ? name.trim() : "";
    if (!name || name.length > 64 || /[\x00-\x1f\x7f]/.test(name)) throw new Invalid("Name the agent in 1–64 characters");
    if (!SCOPES.includes(scope)) throw new Invalid("Choose read or write access");
    const token = "fil_" + randomBytes(32).toString("base64url");
    const agent = { id: randomBytes(9).toString("base64url"), name, scope, created: new Date(now()).toISOString(), hash: digest(token) };
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: tokenKey(agent.hash),
        Body: JSON.stringify({ account, id: agent.id }),
        ContentType: "application/json",
        IfNoneMatch: "*",
      }),
    );
    try {
      await update(account, (agents) => {
        if (agents.length >= MAX_AGENTS) throw new Invalid("Revoke an agent before adding another");
        return [...agents, agent];
      });
    } catch (e) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: tokenKey(agent.hash) }));
      throw e;
    }
    return { agent: visible(agent), token };
  }
  async function revoke(account, id) {
    let removed;
    await update(account, (agents) => {
      removed = agents.find((a) => a.id === id);
      return agents.filter((a) => a.id !== id);
    });
    if (removed) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: tokenKey(removed.hash) }));
    return !!removed;
  }
  async function authenticate(token) {
    if (typeof token !== "string" || !/^fil_[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const hash = digest(token);
    let link;
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: tokenKey(hash) }));
      link = JSON.parse(await r.Body.transformToString());
    } catch (e) {
      if (missing(e)) return null;
      throw e;
    }
    if (!/^[a-f0-9]{64}$/.test(link?.account || "")) return null;
    const agent = (await load(link.account)).agents.find((a) => a.id === link.id && a.hash === hash);
    return agent ? { account: link.account, agent: visible(agent) } : null;
  }
  return { list, create, revoke, authenticate };
}
