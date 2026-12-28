// S3, S3 Vectors and STS over HTTP, for programs that bring their own AWS client:
// the desktop app, and the site as it is built. What is stored is in fakeS3 and
// fakeVectors. The site itself may do everything. Whoever has credentials from
// STS may do what DesktopRole in cloud/stack.yaml and the policy that the site
// asked for allow together (iam.ts), for as long as they hold. As in AWS, whoever
// may not list the bucket isn't told that an object doesn't exist.
import { randomBytes } from "node:crypto";
import http from "node:http";
import type { fakeS3, fakeVectors } from "../../lib/server/fakes";
import { may, stack, type May } from "./iam";

const [REGION, OWNER, KEY] = ["us-east-1", "123456789012", "arn:aws:kms:us-east-1:123456789012:key/notes"];
export const BUCKET = "stand-in-vault";
export const VECTOR_BUCKET = "stand-in-vectors-" + OWNER;
/** What the site's server knows AWS by. Every request goes to `at`. */
export const awsEnv = (at: string) => ({
  ...{ VAULT_BUCKET: BUCKET, VECTOR_BUCKET, DESKTOP_ROLE_ARN: `arn:aws:iam::${OWNER}:role/desktop` },
  ...{ AWS_REGION: REGION, AWS_ACCESS_KEY_ID: "AKIASITE", AWS_SECRET_ACCESS_KEY: "site", AWS_EC2_METADATA_DISABLED: "true", AWS_CONFIG_FILE: "/dev/null", AWS_SHARED_CREDENTIALS_FILE: "/dev/null" },
  AWS_ENDPOINT_URL: at,
});
const role = may(stack({ "AWS::Partition": "aws", "AWS::Region": REGION, "AWS::AccountId": OWNER, "AWS::StackName": "stand-in", Vaults: BUCKET, "Vaults.Arn": "arn:aws:s3:::" + BUCKET, "NotesKey.Arn": KEY }).DesktopRole.Properties.Policies[0].PolicyDocument);
type Given = { may: May; session?: string; until: number };
type Asked = { what: string; key: string; status: number };

export function standInAws(s3: ReturnType<typeof fakeS3>, vectors: ReturnType<typeof fakeVectors>) {
  const given = new Map<string, Given>([["AKIASITE", { may: () => true, until: Infinity }]]);
  /** How long the next credentials hold (seconds). */
  let lasts = 900;
  const asked: Asked[] = [];
  function assumeRole(policy: string) {
    const [id, session] = ["ASIA" + randomBytes(8).toString("hex").toUpperCase(), randomBytes(60).toString("base64url")];
    const until = Date.now() + lasts * 1000;
    const own = may(JSON.parse(policy));
    given.set(id, { may: (...asked) => role(...asked) && own(...asked), session, until });
    return `<AssumeRoleResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/"><AssumeRoleResult><Credentials><AccessKeyId>${id}</AccessKeyId><SecretAccessKey>${randomBytes(30).toString("base64url")}</SecretAccessKey><SessionToken>${session}</SessionToken><Expiration>${new Date(until).toISOString()}</Expiration></Credentials></AssumeRoleResult></AssumeRoleResponse>`;
  }
  const refuse = (status: number, code: string) => Object.assign(Error(code), { status, code });
  function who(headers: http.IncomingHttpHeaders): Given {
    const id = /Credential=([A-Z0-9]+)\//.exec(headers.authorization ?? "")?.[1];
    const it = id && given.get(id);
    if (!it || (it.session && headers["x-amz-security-token"] !== it.session)) throw refuse(403, "InvalidAccessKeyId");
    if (it.until < Date.now()) throw refuse(400, "ExpiredToken");
    return it;
  }
  const denied = () => refuse(403, "AccessDenied");
  const need = (it: Given, action: string, resource: string, context = {}) => {
    if (!it.may(action, resource, context)) throw denied();
  };
  const cipher = (it: Given, service: string, action: string) => need(it, "kms:" + action, KEY, { "kms:ViaService": `${service}.${REGION}.amazonaws.com` });
  const run = (client: { send: (command: any) => Promise<any> }, name: string, input: object) =>
    client.send({ constructor: { name: name + "Command" }, input }).catch((e) => {
      throw e?.$metadata?.httpStatusCode === 412 ? refuse(412, "PreconditionFailed") : e?.$metadata?.httpStatusCode === 404 ? refuse(404, "NoSuchKey") : e?.name === "NotFoundException" ? refuse(404, e.name) : e?.name === "ConflictException" ? refuse(409, e.name) : e;
    });
  const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

  async function s3Request(method: string, url: URL, headers: http.IncomingHttpHeaders, body: Buffer, response: http.ServerResponse) {
    const [, bucket, ...rest] = url.pathname.split("/");
    const key = decodeURIComponent(rest.join("/"));
    const it = who(headers);
    const vault = "arn:aws:s3:::" + bucket;
    const object = (action: string, of = key) => need(it, "s3:" + action, `${vault}/${of}`);
    if (bucket !== BUCKET) throw denied();
    if (method === "GET" && url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") ?? "";
      need(it, "s3:ListBucket", vault, { "s3:prefix": prefix });
      const { Contents } = await run(s3, "ListObjectsV2", { Prefix: prefix });
      const most = Number(url.searchParams.get("max-keys") ?? 1000);
      const some = Contents.slice(0, most) as { Key: string; Size: number; LastModified?: Date }[];
      return response.writeHead(200, { "content-type": "application/xml" }).end(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>${Contents.length > most}</IsTruncated><KeyCount>${some.length}</KeyCount>${some.map((o) => `<Contents><Key>${xml(o.Key)}</Key><Size>${o.Size}</Size><LastModified>${(o.LastModified ?? new Date()).toISOString()}</LastModified></Contents>`).join("")}</ListBucketResult>`);
    }
    if (method === "POST" && url.searchParams.has("delete")) {
      const keys = [...body.toString().matchAll(/<Key>(.*?)<\/Key>/g)].map((m) => m[1]);
      for (const k of keys) object("DeleteObject", k);
      await run(s3, "DeleteObjects", { Delete: { Objects: keys.map((Key) => ({ Key })) } });
      return response.writeHead(200, { "content-type": "application/xml" }).end("<DeleteResult></DeleteResult>");
    }
    if (method === "GET" || method === "HEAD") {
      object("GetObject");
      if (!s3.objects.has(key)) need(it, "s3:ListBucket", vault);
      cipher(it, "s3", "Decrypt");
    } else if (method === "PUT") {
      object("PutObject");
      if (headers["if-match"]) object("GetObject");
      cipher(it, "s3", "GenerateDataKey");
    } else if (method === "DELETE") object("DeleteObject");
    if (method === "GET") {
      const { ETag, Body } = await run(s3, "GetObject", { Key: key });
      return response.writeHead(200, { etag: ETag }).end(Buffer.from(await Body.transformToByteArray()));
    }
    if (method === "HEAD") {
      const { ETag, ContentLength, Metadata } = await run(s3, "HeadObject", { Key: key });
      return response.writeHead(200, { etag: ETag, "content-length": ContentLength, ...Object.fromEntries(Object.entries(Metadata).map(([k, v]) => ["x-amz-meta-" + k, v as string])) }).end();
    }
    if (method === "PUT") {
      const metadata = Object.fromEntries(Object.entries(headers).flatMap(([k, v]) => (k.startsWith("x-amz-meta-") ? [[k.slice(11), String(v)]] : [])));
      const { ETag } = await run(s3, "PutObject", { Key: key, Body: body, IfMatch: headers["if-match"], IfNoneMatch: headers["if-none-match"], Metadata: metadata });
      return response.writeHead(200, { etag: ETag }).end();
    }
    if (method === "DELETE") return await run(s3, "DeleteObject", { Key: key }), response.writeHead(204).end();
    throw denied();
  }
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url!, "http://stand-in");
    const vectorsAsk = request.method === "POST" && /^\/(GetIndex|CreateIndex|PutVectors|GetVectors|DeleteVectors|QueryVectors)$/.exec(url.pathname)?.[1];
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const body = Buffer.concat(parts);
    // STS takes a form, at "/".
    if (request.method === "POST" && url.pathname === "/" && !url.search) return void response.writeHead(200, { "content-type": "text/xml" }).end(assumeRole(new URLSearchParams(body.toString()).get("Policy")!));
    const entry = { what: vectorsAsk || request.method!, key: vectorsAsk ? "" : decodeURIComponent(url.pathname) + (url.searchParams.get("prefix") ?? ""), status: 200 };
    asked.push(entry);
    try {
      if (!vectorsAsk) await s3Request(request.method!, url, request.headers, body, response);
      else {
        const input = JSON.parse(body.toString());
        entry.key = input.indexName;
        const it = who(request.headers);
        const index = `arn:aws:s3vectors:${REGION}:${OWNER}:bucket/${input.vectorBucketName}/index/${input.indexName}`;
        need(it, "s3vectors:" + vectorsAsk, index);
        if (input.returnMetadata) need(it, "s3vectors:GetVectors", index);
        cipher(it, "s3vectors", "Decrypt");
        const answer = await run(vectors, vectorsAsk, input);
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
      }
      entry.status = response.statusCode;
    } catch (e: any) {
      entry.status = e.status ?? 500;
      if (!e.status) console.error("stand-in storage", e);
      const code = e.code ?? "InternalError";
      response.writeHead(entry.status, vectorsAsk ? { "content-type": "application/json", "x-amzn-errortype": code } : { "content-type": "application/xml" });
      response.end(request.method === "HEAD" ? undefined : vectorsAsk ? JSON.stringify({ message: code }) : `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`);
    }
  });
  return { server, asked, lasts: (seconds: number) => void (lasts = seconds), end: () => given.forEach((it) => it.session && (it.until = 0)) };
}
