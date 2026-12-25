// Reads `terraform show -json <plan>` on stdin and refuses anything but the
// staging resources. Prints addresses and actions only: plans hold private values.
import { readFileSync } from "node:fs";

const releases = /^kettle-notes-staging-releases-/;
// The name each resource must carry, before and after the change.
const allowed = {
  "aws_s3_bucket.release": (v) => releases.test(v.bucket ?? v.bucket_prefix),
  "aws_s3_bucket_public_access_block.release": (v) => v.bucket === undefined || releases.test(v.bucket),
  "aws_s3_object.code": (v) => v.bucket === undefined || releases.test(v.bucket),
  "aws_cloudformation_stack.staging": (v) => v.name === "kettle-notes-staging",
};
const plan = JSON.parse(readFileSync(0, "utf8"));
const problems = [];
if (plan.errored || !Array.isArray(plan.resource_changes)) problems.push("incomplete plan");
for (const r of [...(plan.resource_changes ?? []), ...(plan.resource_drift ?? [])]) {
  const { before, after } = r.change;
  const named = allowed[r.address];
  if (r.mode === "data") continue;
  if (!named) problems.push(`${r.address}: not a staging resource`);
  else if (![before, after].filter(Boolean).every(named)) problems.push(`${r.address}: not named kettle-notes-staging`);
}
for (const r of plan.resource_changes ?? []) {
  const { actions } = r.change;
  // A release uploads a new ZIP and removes the previous object. Nothing else is ever deleted.
  if (actions.includes("delete") && r.address !== "aws_s3_object.code") problems.push(`${r.address}: would be deleted`);
  console.log(`${actions.join("+")} ${r.address}`);
}
if (problems.length) {
  console.error("Refusing to apply:\n" + problems.join("\n"));
  process.exit(1);
}
