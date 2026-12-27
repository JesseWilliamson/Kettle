// The routes of attached files, with everything wired as in the app.
import { beforeEach, expect, test, vi } from "vitest";
import { MAX_UPLOAD } from "../../lib/server/attachments";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { services, useClients } from "../../lib/server/services";
import { jpeg } from "../support/jpeg";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
beforeEach(() => {
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any });
});
const post = (path: string, input: unknown, who = account) => notesRequest(path, who, input);

test("A file goes up, is served only as what it is, counts as storage and goes with its chat", async () => {
  const picture = jpeg().toString("base64");
  const up = await post("/v2/chats/attach", { kind: "picture", name: "x.html", picture });
  const file = JSON.parse(up.body);
  const page = JSON.parse((await post("/v2/chats/attach", { kind: "text", name: "page.html", text: "<script>alert(1)</script>" })).body);
  const { chats, attachments, ai } = services();
  const chat = await chats.create(account, "Files");
  for (const { id } of [file, page]) await attachments.take(account, chat.id, id);
  const shown = await post("/v2/chats/attachment", { id: chat.id, file: file.id, part: "picture" });
  expect(shown.headers).toMatchObject({ "content-type": "image/jpeg", "x-content-type-options": "nosniff" });
  const text = await post("/v2/chats/attachment", { id: chat.id, file: page.id, part: "text" });
  expect(text.headers).toMatchObject({ "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" });
  expect(text.body).toBe("<script>alert(1)</script>");
  for (const part of ["meta", "start", 1, null]) expect((await post("/v2/chats/attachment", { id: chat.id, file: file.id, part })).statusCode).toBe(404);
  expect((await post("/v2/chats/attachment", { id: chat.id, file: file.id, part: "picture" }, "cd".repeat(32))).statusCode).toBe(404);
  expect(JSON.parse((await post("/v2/usage", {})).body).storage.bytes).toBeGreaterThan(jpeg().length);
  await post("/v2/chats/delete", { id: chat.id });
  expect(JSON.parse((await post("/v2/usage", {})).body).storage.bytes).toBe(0);
  // One name, no field that may be left out, and not among the strict tools.
  const tool = ai.given.tools.find((t: any) => t.name === "open_attachment") as any;
  expect(tool.strict).toBeUndefined();
  expect(tool.input_schema.required).toEqual(Object.keys(tool.input_schema.properties));
});

test("An upload can be taken back, and bad ones are refused", async () => {
  const file = JSON.parse((await post("/v2/chats/attach", { kind: "text", name: "a.md", text: "# A" })).body);
  expect(JSON.parse((await post("/v2/chats/attach", { drop: file.id })).body)).toEqual({ ok: true });
  expect((await post("/v2/chats/attach", { drop: "../" })).statusCode).toBe(400);
  expect((await post("/v2/chats/attach", { kind: "picture", picture: "AAAA" })).statusCode).toBe(400);
  expect((await post("/v2/chats/attach", { kind: "text", text: "x".repeat(MAX_UPLOAD) })).statusCode).toBe(413);
});
