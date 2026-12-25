// What the built server answers at addresses that look like files.
import { test, expect } from "../support/app";

test.skip(process.env.TEST_APP === "old", "The old app had one address.");

test("unknown addresses are 404 and every page carries the policy", async ({ request, site }) => {
  const get = async (path: string) => {
    const response = await request.get(site.origin + path);
    return { status: response.status(), policy: response.headers()["content-security-policy"] ?? "" };
  };
  for (const path of ["/anything.html", "/x/y.js", "/images/no.png", "/v2/nothing", "/_next/x.html"]) {
    const { status, policy } = await get(path);
    expect(status, path).toBe(404);
    expect(policy, path).toContain("default-src 'none'");
  }
  const missing = await get("/_next/static/x.html");
  expect(missing.status).toBe(404);
  expect(missing.policy).toContain("frame-ancestors 'none'");
  // A chat may have any id, so this is the app.
  const chat = await get("/c/x.js");
  expect(chat.status).toBe(200);
  expect(chat.policy).toContain("default-src 'none'");
  expect((await get("/images/google.png")).status).toBe(200);
});
