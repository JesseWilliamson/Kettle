// Enough of IAM to say what a policy lets through, and S3 as it treats someone
// with that policy. Anything it doesn't know is an error, not a guess.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

type Statement = { Effect: "Allow" | "Deny"; Action: string | string[]; Resource: string | string[]; Condition?: Record<string, Record<string, string | string[]>> };
export type Policy = { Version: string; Statement: Statement[] };
type Context = Record<string, string>;
export type May = (action: string, resource: string, context?: Context) => boolean;

const all = <T>(value: T | T[]) => (Array.isArray(value) ? value : [value]);
const like = (pattern: string, value: string, flags = "s") =>
  new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", flags).test(value);
const tests: Record<string, (wanted: string, value: string) => boolean> = { StringEquals: (a, b) => a === b, StringLike: like };
/** A condition on something the request doesn't say isn't met. */
const holds = ({ Condition = {} }: Statement, context: Context) =>
  Object.entries(Condition).every(([operator, keys]) => {
    if (!tests[operator]) throw Error("Unknown condition " + operator);
    return Object.entries(keys).every(([key, wanted]) => context[key] !== undefined && all(wanted).some((w) => tests[operator](w, context[key])));
  });

export const may =
  (policy: Policy): May =>
  (action, resource, context = {}) => {
    const met = policy.Statement.filter((s) => all(s.Action).some((a) => like(a, action, "is")) && all(s.Resource).some((r) => like(r, resource)) && holds(s, context));
    return met.some((s) => s.Effect === "Allow") && !met.some((s) => s.Effect === "Deny");
  };

/** The resources of cloud/stack.yaml, with `values` for what it refers to. */
export function stack(values: Record<string, string>) {
  const value = (name: string) => values[name] ?? "(" + name + ")";
  const tag = (name: string, resolve: (text: string) => unknown) => ({ tag: "!" + name, resolve });
  const list = (name: string) => ({ tag: "!" + name, collection: "seq" as const });
  const text = readFileSync(join(import.meta.dirname, "../../cloud/stack.yaml"), "utf8");
  return parse(text, { customTags: [tag("Ref", value), tag("GetAtt", value), tag("Sub", (s) => s.replace(/\$\{([^}]+)\}/g, (_, name) => value(name))), ...["If", "Not", "Equals"].map(list)] as any }).Resources;
}

const refusal = () => Object.assign(Error("Access Denied"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } });
type Client = { send(command: any): Promise<any> };
/**
 * S3 and S3 Vectors for someone who may do only that. As in AWS, whoever may not
 * list the bucket isn't told that an object doesn't exist.
 */
export function guarded({ s3, vectors, objects, place }: { s3: Client; vectors: Client; objects: { has(key: string): boolean }; place: { bucket: string; index: string; key: string; region: string } }, may: May) {
  const need = (ok: boolean) => {
    if (!ok) throw refusal();
  };
  const cipher = (service: string, action: string) => need(may("kms:" + action, place.key, { "kms:ViaService": `${service}.${place.region}.amazonaws.com` }));
  const asked: string[] = [];
  return {
    /** What was refused, as "GetObject v2/…". */
    asked,
    s3: {
      async send(command: any) {
        const { Key, Prefix, IfMatch, Delete } = command.input;
        const name = command.constructor.name.replace(/Command$/, "");
        const object = (action: string, key = Key) => may("s3:" + action, `${place.bucket}/${key}`);
        try {
          if (name === "GetObject" || name === "HeadObject") {
            need(object("GetObject"));
            if (!objects.has(Key)) need(may("s3:ListBucket", place.bucket));
            cipher("s3", "Decrypt");
          } else if (name === "PutObject") {
            need(object("PutObject") && (!IfMatch || object("GetObject")));
            cipher("s3", "GenerateDataKey");
          } else if (name === "DeleteObject") need(object("DeleteObject"));
          else if (name === "DeleteObjects") for (const o of Delete.Objects) need(object("DeleteObject", o.Key));
          else if (name === "ListObjectsV2") need(may("s3:ListBucket", place.bucket, Prefix === undefined ? {} : { "s3:prefix": Prefix }));
          else throw Error("Unexpected S3 command " + name);
        } catch (e) {
          asked.push(`${name} ${Key ?? Prefix}`);
          throw e;
        }
        return s3.send(command);
      },
    },
    vectors: {
      async send(command: any) {
        const name = command.constructor.name.replace(/Command$/, "");
        const index = place.index + command.input.indexName;
        need(may("s3vectors:" + name, index) && (!command.input.returnMetadata || may("s3vectors:GetVectors", index)));
        cipher("s3vectors", "Decrypt");
        return vectors.send(command);
      },
    },
  };
}
