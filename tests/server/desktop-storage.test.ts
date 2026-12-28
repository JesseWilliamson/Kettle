// What the desktop app gets to reach on AWS: the policy that is made for one
// account, together with the role in cloud/stack.yaml, and the stores on S3 as it
// answers someone with both.
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { accountPolicy } from "../../lib/server/desktop-access-aws";
import { accountStorage } from "../../lib/server/desktop-access-storage";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { useClients } from "../../lib/server/services";
import { guarded, may, type May, type Policy, stack } from "../support/iam";
import { readingList, rowId } from "../support/databases";

const [account, other] = ["ab".repeat(32), "cd".repeat(32)];
const region = "ap-southeast-2";
const [bucket, vectorBucket] = ["kettle-test-only", "kettle-test-vectors"];
const values = { "AWS::Partition": "aws", "AWS::Region": region, "AWS::AccountId": "123456789012", "AWS::StackName": "kettle-test", Vaults: bucket, "Vaults.Arn": "arn:aws:s3:::" + bucket, "NotesKey.Arn": `arn:aws:kms:${region}:123456789012:key/notes` };
const place = { role: "arn:aws:iam::123456789012:role/kettle-test-DesktopRole-1", region, bucket, vectorBucket: "kettle-test-vectors-123456789012" };
const role: Policy = stack(values).DesktopRole.Properties.Policies[0].PolicyDocument;
const byRole = may(role);
const bySession = may(accountPolicy(account, place) as Policy);
/** What AWS allows: both have to. */
const both: May = (...ask) => byRole(...ask) && bySession(...ask);

const object = (key: string) => `${values["Vaults.Arn"]}/${key}`;
const index = (name: string) => `arn:aws:s3vectors:${region}:123456789012:bucket/${place.vectorBucket}/index/${name}`;
const [read, write, remove] = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"];

describe("the policy", () => {
  test("opens what the account keeps", () => {
    for (const key of ["graph/graph.json", "notes/index.json", "notes/note_a/3.json", "chats/c_1.json", "manifest.json", "index.json", "pictures/a", "review/index.json", "voice.json", "words/vi.json", "moments.json"])
      for (const action of [read, write, remove]) expect(both(action, object(`v2/${account}/${key}`)), action + key).toBe(true);
    for (const prefix of ["", "chats/", "notes/note_a.json"]) expect(both("s3:ListBucket", values["Vaults.Arn"], { "s3:prefix": `v2/${account}/${prefix}` }), prefix).toBe(true);
  });
  test("closes what limits it, and who else has access", () => {
    for (const key of ["usage/2026-12.json", "usage/2027-01.json", "agents.json", "desktops.json"])
      for (const action of [read, write, remove, "s3:DeleteObjectVersion", "s3:PutObjectAcl"]) {
        expect(both(action, object(`v2/${account}/${key}`)), action + key).toBe(false);
        // The role too, whatever the policy that comes with it.
        expect(byRole(action, object(`v2/${account}/${key}`)), action + key).toBe(false);
      }
  });
  test("closes every other account, and what belongs to none", () => {
    const outside = [`v2/${other}/graph/graph.json`, `v2/${account}x/a`, `v2/${account}`, `v2/agent-tokens/${account}`, `v2/desktop-tokens/${account}`, `v2/desktop-codes/${account}`, "v2/sounds/a.mp3", `v2/speech/${account}/a.mp3`, `v1/${account}/a`, `v1/account-keys/${account}`, "a"];
    for (const key of outside) for (const action of [read, write, remove]) expect(both(action, object(key)), action + key).toBe(false);
    for (const key of outside.slice(2)) expect(byRole(read, object(key)), key).toBe(false);
    expect(both(read, `arn:aws:s3:::another/v2/${account}/a`)).toBe(false);
    for (const prefix of ["", "v2/", `v2/${other}/`, `v2/${account.slice(0, 63)}`, "v2/desktop-codes/"]) expect(both("s3:ListBucket", values["Vaults.Arn"], { "s3:prefix": prefix }), prefix).toBe(false);
    // Without a prefix, a list is of everything.
    expect(both("s3:ListBucket", values["Vaults.Arn"])).toBe(false);
    expect(byRole("s3:ListBucket", values["Vaults.Arn"])).toBe(false);
  });
  test("opens the account's two indexes, to use and not to delete", () => {
    for (const action of ["GetIndex", "CreateIndex", "PutVectors", "GetVectors", "DeleteVectors", "QueryVectors"]) {
      for (const kind of ["n-", "p-"]) {
        expect(both("s3vectors:" + action, index(kind + account.slice(0, 60))), action).toBe(true);
        expect(both("s3vectors:" + action, index(kind + other.slice(0, 60))), action).toBe(false);
      }
      expect(both("s3vectors:" + action, index("x-" + account.slice(0, 60))), action).toBe(false);
    }
    for (const action of ["DeleteIndex", "ListVectors", "PutVectorBucketPolicy"]) expect(both("s3vectors:" + action, index("n-" + account.slice(0, 60))), action).toBe(false);
  });
  test("opens the key through S3 alone, and nothing else in AWS", () => {
    const key = values["NotesKey.Arn"];
    for (const action of ["kms:Decrypt", "kms:GenerateDataKey"]) {
      for (const service of ["s3", "s3vectors"]) expect(both(action, key, { "kms:ViaService": `${service}.${region}.amazonaws.com` })).toBe(true);
      expect(both(action, key)).toBe(false);
      expect(both(action, key, { "kms:ViaService": `secretsmanager.${region}.amazonaws.com` })).toBe(false);
      expect(both(action, key + "2", { "kms:ViaService": `s3.${region}.amazonaws.com` })).toBe(false);
    }
    for (const action of ["s3:DeleteObjectVersion", "s3:GetObjectVersion", "s3:PutBucketPolicy", "sts:AssumeRole", "sts:GetWebIdentityToken", "secretsmanager:GetSecretValue", "lambda:InvokeFunction", "iam:PassRole"])
      for (const resource of ["*", object(`v2/${account}/a`), values["Vaults.Arn"]]) expect(both(action, resource), action).toBe(false);
  });
  test("is short enough for AWS, however long the names are", () => {
    const longest = { ...place, bucket: "b".repeat(63), vectorBucket: "v".repeat(63), region: "ap-southeast-2" };
    expect(JSON.stringify(accountPolicy(account, longest)).length).toBeLessThan(2048);
    for (const bad of ["", "*", account + "/../" + other, account.toUpperCase()]) expect(() => accountPolicy(bad, place)).toThrow("Invalid account");
  });
  test("only the site's own functions may take the role, for an hour at most", () => {
    const { AssumeRolePolicyDocument, MaxSessionDuration } = stack({ "WebRole.Arn": "the web role" }).DesktopRole.Properties;
    expect(MaxSessionDuration).toBe(3600);
    expect(AssumeRolePolicyDocument.Statement).toEqual([{ Effect: "Allow", Principal: { AWS: "the web role" }, Action: "sts:AssumeRole" }]);
    const { Web, Chat, Worker } = stack({ "DesktopRole.Arn": "the role" });
    expect([Web, Chat, Worker].map((f) => f.Properties.Environment.Variables.DESKTOP_ROLE_ARN)).toEqual(["the role", undefined, undefined]);
  });
});

describe("an object that isn't there", () => {
  const [Bucket, Key] = [bucket, `v2/${account}/graph/graph.json`];
  const refused = (name = "AccessDenied") => Object.assign(Error(name), { name, $metadata: { httpStatusCode: 403 } });
  /** S3 that refuses objects, and answers a list as given. */
  const s3 = (list: () => unknown) => {
    const send = vi.fn(async (command: any) => {
      if (command instanceof ListObjectsV2Command) return list();
      throw refused();
    });
    return { send, storage: accountStorage({ send } as any) };
  };
  const get = new GetObjectCommand({ Bucket, Key });

  test("is said not to exist once a list shows that", async () => {
    const { send, storage } = s3(() => ({ Contents: [], IsTruncated: false }));
    await expect(storage.send(get)).rejects.toMatchObject({ name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
    await expect(storage.send(new HeadObjectCommand({ Bucket, Key }))).rejects.toMatchObject({ name: "NotFound", $metadata: { httpStatusCode: 404 } });
    expect(send.mock.calls[1][0].input).toEqual({ Bucket, Prefix: Key, MaxKeys: 1 });
    // As S3 answers for nothing.
    await expect(s3(() => ({ KeyCount: 0 })).storage.send(get)).rejects.toMatchObject({ name: "NoSuchKey" });
    // Another key that begins with the whole of this one isn't it.
    await expect(s3(() => ({ Contents: [{ Key: Key + ".old" }], IsTruncated: true })).storage.send(get)).rejects.toMatchObject({ name: "NoSuchKey" });
  });
  test("stays refused when the list shows it, is refused itself, fails or isn't whole", async () => {
    const lists = [
      () => ({ Contents: [{ Key }] }),
      () => ({ Contents: [], IsTruncated: true }),
      () => Promise.reject(refused()),
      () => Promise.reject(refused("ExpiredToken")),
      () => Promise.reject(Error("socket hang up")),
    ];
    for (const list of lists) for (const command of [get, new HeadObjectCommand({ Bucket, Key })]) await expect(s3(list).storage.send(command as any)).rejects.toMatchObject({ name: "AccessDenied", $metadata: { httpStatusCode: 403 } });
  });
  test("is asked about only after a 403 to reading", async () => {
    const list = vi.fn(() => ({ Contents: [] }));
    await expect(s3(list).storage.send(new PutObjectCommand({ Bucket, Key, Body: "a" }))).rejects.toMatchObject({ name: "AccessDenied" });
    // The answers to conditional writes arrive as they are.
    for (const command of [get, new PutObjectCommand({ Bucket, Key, Body: "a", IfNoneMatch: "*" }), new PutObjectCommand({ Bucket, Key, Body: "a", IfMatch: '"1"' })])
      for (const status of [400, 404, 409, 412, 500, 503]) {
        const error = Object.assign(Error("no"), { $metadata: { httpStatusCode: status } });
        const send = vi.fn().mockRejectedValue(error);
        await expect(accountStorage({ send } as any).send(command as any)).rejects.toBe(error);
        expect(send).toHaveBeenCalledTimes(1);
      }
    expect(list).not.toHaveBeenCalled();
  });
  test("the client's settings are still there, for signed addresses", () => {
    const client = { config: { region }, send: vi.fn() };
    expect(accountStorage(client as any)).toHaveProperty("config", client.config);
  });
});

describe("the stores with it", () => {
  let real: ReturnType<typeof fakeS3>;
  let vectors: ReturnType<typeof fakeVectors>;
  const rest = { sign: fakeSign("https://storage.test"), ai: {} as any, enqueue: vi.fn() };
  /** The server as it runs on the site, and in the app on somebody's computer. */
  const site = () => useClients({ s3: real as any, vectors: vectors as any, ...rest });
  const computer = (allowed = both) => {
    const guard = guarded({ s3: real, vectors: vectors as any, objects: real.objects, place: { bucket: values["Vaults.Arn"], index: index(""), key: values["NotesKey.Arn"], region } }, allowed);
    return { guard, ...useClients({ s3: accountStorage(guard.s3 as any), vectors: guard.vectors as any, ...rest }) };
  };
  const findings = { origin: { source: "chat:c_one" }, propositions: [{ id: "p1", name: "Euclid", statement: "There are infinitely many primes." }] };
  const batch = (id: string, changes: unknown[], rev: number) => ({ database: "db_ReadingList1", id, at: "2026-07-20T10:00:00.000Z", rev, changes });

  beforeEach(() => {
    vi.stubEnv("VAULT_BUCKET", bucket);
    vi.stubEnv("VECTOR_BUCKET", vectorBucket);
    [real, vectors] = [fakeS3(), fakeVectors()];
  });

  test("everything can begin on the computer, and is there on the site", async () => {
    const here = computer();
    await here.notes.save(account, { id: "note_FromDesk0001", title: "Primes", text: "Two is prime.", rev: 0 });
    const chat = await here.chats.create(account, "Primes");
    await here.chats.append(account, chat.id, { role: "user", text: "Hello" } as any);
    await here.graph.merge(account, findings as any);
    const { name, label, properties, views, rows } = readingList();
    await here.changeDatabase(account, batch("DeskDesk0001", [{ do: "create", name, label, properties, views, rows: rows.map(({ id, title, values }) => ({ id, title, values })) }], 0));
    await here.attachments.add(account, { kind: "text", name: "a.txt", text: "words" });
    await here.graph.jobs.add(account, { kind: "chat", target: chat.id });
    await here.overview(account, { day: "2026-12-29", since: Date.now() });
    expect(await here.graph.find(account, "primes")).toHaveLength(1);

    const there = site();
    expect((await there.notes.get(account, "note_FromDesk0001"))?.text).toBe("Two is prime.");
    expect((await there.chats.get(account, chat.id))?.messages).toMatchObject([{ text: "Hello" }]);
    expect(Object.values((await there.graph.read(account)).nodes)).toMatchObject([{ name: "Euclid" }]);
    expect((await there.databases.read(account, "db_ReadingList1"))?.rows).toHaveLength(rows.length);
    // And away again.
    await here.deleteNote(account, "note_FromDesk0001");
    expect(await here.chats.remove(account, chat.id)).toBe(true);
    expect(await there.notes.get(account, "note_FromDesk0001")).toBeNull();
    expect(await there.chats.get(account, chat.id)).toBeNull();
    // Nothing was refused except for what isn't there.
    expect(here.guard.asked.filter((what) => !/^(Get|Head)Object /.test(what))).toEqual([]);
    expect(here.guard.asked.filter((what) => /usage|agents|desktops/.test(what))).toEqual([]);
  });

  test("two computers and the site that write at once lose nothing", async () => {
    const [one, two, web] = [computer(), computer(), site()];
    const chat = await web.chats.create(account, "Primes");
    const said = ["one", "two", "web"];
    await Promise.all([one, two, web].map((s, i) => s.chats.append(account, chat.id, { role: "user", text: said[i] } as any)));
    expect((await web.chats.get(account, chat.id))!.messages.map((m: any) => m.text).sort()).toEqual(said);
    // The first document of a kind, which all three find missing.
    await Promise.all([one, two, web].map((s, i) => s.graph.merge(account, { origin: { source: "chat:c_one" }, propositions: [{ id: "p", name: said[i], statement: `Statement ${said[i]} is true.` }] } as any)));
    expect(Object.values((await web.graph.read(account)).nodes).map((n) => n.name).sort()).toEqual(said);
    // Of an older version of a note, S3's refusal is still a conflict.
    await one.notes.save(account, { id: "note_Shared000001", title: "A", text: "first", rev: 0 });
    await two.notes.save(account, { id: "note_Shared000001", title: "A", text: "second", rev: 1 });
    expect(await one.notes.save(account, { id: "note_Shared000001", title: "A", text: "late", rev: 1 })).toMatchObject({ conflict: { rev: 2, text: "second" } });
    expect((await web.notes.get(account, "note_Shared000001"))?.text).toBe("second");
  });

  test("another account, the limits and the lists of access stay closed, whether they are there or not", async () => {
    const web = site();
    await web.usage.startTurn(account);
    await web.agents.create(account, "Claude Code", "read");
    await web.graph.merge(other, findings as any);
    const before = new Map(real.objects);
    const here = computer();
    for (const attempt of [() => here.usage.startTurn(account), () => here.usage.load(account), () => here.agents.list(account), () => here.agents.create(account, "Mine", "write"), () => here.graph.read(other), () => here.graph.merge(other, findings as any), () => here.chats.list(other)])
      await expect(attempt()).rejects.toMatchObject({ $metadata: { httpStatusCode: 403 } });
    // The next month's limits can't be begun either.
    real.objects.delete([...real.objects.keys()].find((k) => k.includes("/usage/"))!);
    await expect(here.usage.startTurn(account)).rejects.toMatchObject({ $metadata: { httpStatusCode: 403 } });
    for (const [key, { etag }] of real.objects) expect(before.get(key)?.etag, key).toBe(etag);
  });

  test("credentials that ran out never make an account look empty", async () => {
    await site().graph.merge(account, findings as any);
    const before = new Map(real.objects);
    const here = computer(() => false);
    for (const attempt of [() => here.graph.read(account), () => here.graph.merge(account, findings as any), () => here.notes.index(account), () => here.changeDatabase(account, batch("DeskDesk0002", [{ do: "set", row: rowId(1), title: "A" }], 1))])
      await expect(attempt()).rejects.toMatchObject({ $metadata: { httpStatusCode: 403 } });
    expect(real.objects).toEqual(before);
  });
});
