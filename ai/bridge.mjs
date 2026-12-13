import { readFileSync } from "node:fs";
const filamentPrompt = readFileSync(
  new URL("./Kettle.md", import.meta.url),
  "utf8",
);
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";

const trusted = new Set([
  "null",
  "https://slate-notebook-jw.jesse-williamson-mai.chatgpt.site",
]);
const limit = 128 * 1024;
const exact = (x, keys) =>
  x &&
  typeof x === "object" &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));

function valid(x) {
  if (
    !exact(x, ["model", "messages"]) ||
    typeof x.model !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(x.model)
  )
    return false;
  const m = x.messages;
  if (
    !Array.isArray(m) ||
    !m.length ||
    m.length > 20 ||
    m.at(-1)?.role !== "user"
  )
    return false;
  let bytes = 0;
  return m.every(
    (t) =>
      exact(t, ["role", "content"]) &&
      ["user", "assistant"].includes(t.role) &&
      typeof t.content === "string" &&
      t.content.trim() &&
      (bytes += Buffer.byteLength(t.content)) <= 96 * 1024,
  );
}

export function bridge({ key, request = globalThis.fetch } = {}) {
  if (typeof key !== "string" || !key.trim() || /\s/.test(key))
    throw new Error("Set OPENAI_API_KEY in the bridge environment.");
  // The client blocks pasted API keys. Avoid that prefix on pairing tokens.
  let token;
  do {
    token = randomBytes(32).toString("base64url");
  } while (/^sk-/i.test(token));
  const bearer = Buffer.from("Bearer " + token);
  let busy = false;
  const server = createServer(
    { maxHeaderSize: 8192, requestTimeout: 15000, headersTimeout: 10000 },
    async (req, res) => {
      const send = (status, body = { error: "Request rejected" }) => {
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          Connection: "close",
        });
        res.end(status === 204 ? undefined : JSON.stringify(body));
      };
      const h = req.headers;
      if (
        req.socket.localAddress !== "127.0.0.1" ||
        h.host !== "127.0.0.1:" + req.socket.localPort ||
        !trusted.has(h.origin)
      )
        return send(403);
      if (req.url !== "/chat") return send(404);
      res.setHeader("Access-Control-Allow-Origin", h.origin);
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        const headers = (h["access-control-request-headers"] || "")
          .toLowerCase()
          .split(",")
          .map((k) => k.trim());
        if (
          h["access-control-request-method"] !== "POST" ||
          headers.some((k) => !["authorization", "content-type"].includes(k))
        )
          return send(403);
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type",
        );
        if (h["access-control-request-private-network"] === "true")
          res.setHeader("Access-Control-Allow-Private-Network", "true");
        return send(204);
      }
      if (req.method !== "POST") return send(405);
      const auth = Buffer.from(h.authorization || "");
      if (auth.length !== bearer.length || !timingSafeEqual(auth, bearer))
        return send(401);
      if (
        !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
          h["content-type"] || "",
        ) ||
        h["content-encoding"]
      )
        return send(415);
      if (Number(h["content-length"]) > limit) return send(413);
      let payload;
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > limit) return send(413);
          chunks.push(chunk);
        }
        payload = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            Buffer.concat(chunks),
          ),
        );
        if (!valid(payload)) return send(400);
      } catch {
        return send(400);
      }
      if (busy) return send(429);
      busy = true;
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      try {
        const response = await request("https://api.openai.com/v1/responses", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(90000),
          ]),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
          },
          body: JSON.stringify({
            model: payload.model,
            input: payload.messages,
            store: false,
            max_output_tokens: 1200,
            instructions:
              filamentPrompt +
              "\nYou have no tools. You can only see supplied messages and explicitly attached excerpts. Do not claim to have searched, modified or linked the vault.",
          }),
        });
        if (!response.ok || response.redirected) {
          await response.body?.cancel();
          return send(502);
        }
        const reader = response.body.getReader();
        const chunks = [];
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if ((size += value.length) > 1024 * 1024) {
            await reader.cancel();
            return send(502);
          }
          chunks.push(value);
        }
        const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const content = data.output
          .filter((o) => o.type === "message" && o.role === "assistant")
          .flatMap((o) => o.content)
          .filter((o) => o.type === "output_text" && typeof o.text === "string")
          .map((o) => o.text)
          .join("\n")
          .trim();
        if (!content || content.includes(key) || content.includes(token))
          return send(502);
        send(200, { message: { content } });
      } catch {
        send(502);
      } finally {
        busy = false;
      }
    },
  );
  return { server, token };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const { server, token } = bridge({ key: process.env.OPENAI_API_KEY });
    server.on("error", () => {
      console.error("Cannot start the local bridge. Check port 11435.");
      process.exitCode = 1;
    });
    server.listen(11435, "127.0.0.1", () =>
      console.log(
        "Kettle bridge listening at http://127.0.0.1:11435/chat\nSession pairing token: " +
          token +
          "\nKeep this token private. Press Ctrl+C to stop.",
      ),
    );
  } catch {
    console.error("Set OPENAI_API_KEY in the bridge environment.");
    process.exitCode = 1;
  }
}
