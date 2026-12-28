// What the built server answers at addresses that look like files, and what the
// tab says at the app's own.
import { account } from "../support/account";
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

test("the drawing lab isn't in a build", async ({ request, site }) => {
  const cookie = "__Secure-neon-auth.session_token=test";
  for (const path of ["/lab", "/lab/sketch/triangle"]) {
    const response = await request.get(site.origin + path, { headers: { cookie } });
    expect(response.status(), path).toBe(404);
    expect(await response.text(), path).not.toMatch(/drawing lab/i);
  }
  // As a page that is signed in sends them: proxy.ts lets nothing else through. The route itself says no, without a word.
  for (const what of ["contents", "draw", "given", "keep", "note"]) {
    const response = await request.post(`${site.origin}/v2/lab/${what}`, { data: {}, headers: { cookie, origin: site.origin, "x-slate-account": account } });
    expect(response.status(), what).toBe(404);
    expect(await response.text(), what).toBe("");
  }
});

test("the tab says which view it shows, however often it is loaded", async ({ open }) => {
  for (const [at, title] of [["/graph", "Graph · Learnbetter"], ["/", "New chat · Learnbetter"]]) {
    const { page } = await open({ at });
    // The first load is the slowest, and what comes too late to undo the app's title shows on the next ones.
    for (let i = 0; i < 4; i++) {
      await page.reload();
      await page.getByRole("main").first().waitFor();
      // Time for anything else to write over it.
      await page.waitForTimeout(300);
      expect(await page.title(), at + ", loaded again " + (i + 1)).toBe(title);
    }
  }
});
