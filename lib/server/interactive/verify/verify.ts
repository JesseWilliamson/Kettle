// Runs a sealed page the way the app will, in a browser that can reach
// nothing, and reports what is wrong with it.
//
// The page is untrusted. The browser gets no network, no environment and an
// empty home folder that is deleted afterwards; it is killed when it runs too
// long or uses too much memory, and always at the end. In production the
// function around it has no access to anything either (cloud/INTERACTIVE-PRODUCTION.md).
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserServer, type Frame, type Page } from "playwright-core";
import { LOADER_HTML, loaderHeaders } from "../loader";
import { cleanState, plainText } from "@/lib/interactive/dress";
import type { PageState, Value } from "@/lib/schema/interactive";
import type { Check, Problem, Report, Shot, Verified } from "../types";
import { drawn } from "./png";

export type VerifyOptions = {
  executablePath: string;
  /** Chromium's own sandbox. Lambda can't run it; its micro-VM stands in. */
  sandbox?: boolean;
  timeoutMs?: number;
  memoryBytes?: number;
  signal?: AbortSignal;
};
type Info = { key: string; type: string; min?: number; max?: number; options?: string[]; label?: string };
type Kit = { set(v: PageState): void; state(): PageState; describe(): { ready: boolean; controls: Info[]; buttons: number }; press(i: number): void };

const APP = "https://app.invalid";
const PAGE = "https://page.invalid";
const WIDTHS = [360, 760] as const;
const HOST = `<!doctype html><style>body{margin:0}iframe{display:block;width:100%;height:400px;border:0}</style><script>
window.log=[];
addEventListener("message",e=>{const f=document.querySelector("iframe");if(!f||e.source!==f.contentWindow||typeof e.data!=="string"||log.length>200)return;
let m;try{m=JSON.parse(e.data)}catch{return}
if(m.k==="waiting"&&window.html){const html=window.html;window.html=null;f.contentWindow.postMessage({html},"*")}else log.push(m);
if(m.k==="height")f.style.height=Math.max(120,Math.min(900,+m.height||0))+"px"});
</script>`;

class Late extends Error {}
const within = <T>(ms: number, work: Promise<T>): Promise<T> => {
  let timer: NodeJS.Timeout;
  work.catch(() => {});
  return Promise.race([work, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Late()), ms)))]).finally(() => clearTimeout(timer));
};

/** Bytes held by a process and everything it started. Linux only; 0 elsewhere. */
function memoryOf(root: number): number {
  const parents = new Map<number, number>();
  const pages = new Map<number, number>();
  try {
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      try {
        const stat = readFileSync(`/proc/${name}/stat`, "latin1");
        parents.set(+name, +stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
        const [, resident, shared] = readFileSync(`/proc/${name}/statm`, "latin1").split(" ");
        pages.set(+name, +resident - +shared);
      } catch {
        // It has ended.
      }
    }
  } catch {
    return 0;
  }
  let total = 0;
  for (const [pid, n] of pages) {
    let at: number | undefined = pid;
    while (at && at !== root) at = parents.get(at);
    if (at === root) total += n;
  }
  return total * 4096;
}

export async function verify(html: string, checks: Check[], options: VerifyOptions): Promise<Verified> {
  const { executablePath, sandbox = false, timeoutMs = 45_000, memoryBytes = 1.2e9, signal } = options;
  const began = Date.now();
  const problems: Problem[] = [];
  const results: Report["checks"] = [];
  const shots: Shot[] = [];
  const controls: Record<string, string> = {};
  const add = (kind: Problem["kind"], message: string) => {
    if (problems.length < 20 && !problems.some((p) => p.message === message)) problems.push({ kind, message });
  };
  const home = mkdtempSync(join(tmpdir(), "interactive-"));
  let server: BrowserServer | undefined;
  let browser: Browser | undefined;
  let ended: Problem | undefined;
  // A hung or swollen browser can't be asked to stop, so it is killed.
  const end = (kind: Problem["kind"], message: string) => {
    ended ??= { kind, message };
    server?.process().kill("SIGKILL");
  };
  const abort = () => end("slow", "Checking was cancelled.");
  signal?.addEventListener("abort", abort);
  const deadline = setTimeout(() => end("slow", "The page took too long to check."), timeoutMs);
  let watch: NodeJS.Timeout | undefined;
  try {
    signal?.throwIfAborted();
    server = await chromium.launchServer({
      executablePath,
      headless: true,
      chromiumSandbox: sandbox,
      host: "127.0.0.1",
      timeout: 20_000,
      env: { HOME: home, TMPDIR: home, PATH: "/usr/bin:/bin", ...(process.env.LD_LIBRARY_PATH ? { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH } : {}) },
      args: [
        // Requests are answered below, so nothing real is ever looked up or
        // connected to. These also stop what request routing can't see.
        "--host-resolver-rules=MAP * ~NOTFOUND",
        "--proxy-server=socks5://127.0.0.1:1",
        "--proxy-bypass-list=<-loopback>",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--js-flags=--max-old-space-size=256",
        "--disable-gpu",
        "--disable-dev-shm-usage",
      ],
    });
    if (ended) server.process().kill("SIGKILL");
    const { pid } = server.process();
    watch = setInterval(() => pid && memoryOf(pid) > memoryBytes && end("slow", "The page used too much memory."), 100);
    browser = await within(10_000, chromium.connect(server.wsEndpoint()));

    // Every look at the page starts from a fresh copy in a fresh context. One
    // that didn't start isn't looked at again.
    let started = true;
    const visit = async <T>(view: { width: number; theme: "dark" | "light" }, look: (at: { frame: Frame; page: Page; log: () => Promise<any[]> }) => Promise<T>) => {
      if (!started) return;
      const context = await browser!.newContext({ viewport: { width: view.width, height: 900 }, serviceWorkers: "block", acceptDownloads: false, colorScheme: view.theme });
      try {
        await context.route("**/*", (route) => {
          const url = route.request().url();
          if (url === APP + "/") return route.fulfill({ contentType: "text/html", body: HOST });
          if (url === PAGE + "/") return route.fulfill({ headers: loaderHeaders(APP), body: LOADER_HTML });
          return route.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        page.on("crash", () => end("crash", "The page crashed the browser. It probably used too much memory."));
        await page.goto(APP + "/");
        await page.evaluate(([html, src]) => {
          Object.assign(window, { html });
          const frame = document.createElement("iframe");
          frame.setAttribute("sandbox", "allow-scripts");
          frame.src = src;
          document.body.append(frame);
        }, [html.replace('data-theme="dark"', `data-theme="${view.theme}"`), PAGE + "/"] as const);
        const log = () => within(3000, page.evaluate(() => (window as unknown as { log: any[] }).log.splice(0)));
        let until = Date.now() + 5000;
        const said: any[] = [];
        while (!said.some((m) => m.k === "ready" || m.stopped)) {
          if (said.some((m) => m.k === "error")) until = Math.min(until, Date.now() + 500);
          if (Date.now() >= until) break;
          await new Promise((r) => setTimeout(r, 40));
          said.push(...(await log()));
        }
        errors(said, "while loading");
        if (!said.some((m) => m.k === "ready") || said.some((m) => m.stopped)) {
          started = false;
          if (!said.some((m) => m.k === "error" || m.k === "ready")) add("ready", "kit.ready() wasn't called within 5 seconds.");
          return;
        }
        const frame = page.frames().find((f) => f !== page.mainFrame())!;
        return await look({ frame, page, log });
      } finally {
        await within(2000, context.close()).catch(() => {});
      }
    };
    const errors = (said: any[], when: string) => {
      for (const m of said) if (m?.k === "error") add("error", `Error ${when}: ${plainText(String(m.message), 200)}`);
    };
    const ask = <T, A>(frame: Frame, fn: (arg: A) => T, arg: A) => within(4000, frame.evaluate(fn as any, arg as any) as Promise<T>);
    const settle = (frame: Frame) => ask(frame, () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))), null);
    const set = async (frame: Frame, values: PageState, when: string) => {
      const failed = await ask(frame, (v) => {
        try {
          (window as unknown as { kit: Kit }).kit.set(v);
        } catch (e) {
          return String((e as Error)?.message ?? e);
        }
      }, values);
      if (failed) errors([{ k: "error", message: failed }], when);
      await settle(frame);
    };

    for (const width of WIDTHS)
      for (const theme of ["dark", "light"] as const)
        await visit({ width, theme }, async ({ frame, page, log }) => {
          await settle(frame);
          // The app gives a page its height a moment after it is ready.
          await new Promise((r) => setTimeout(r, 120));
          const wide = await ask(frame, () => {
            const limit = document.documentElement.clientWidth;
            if (document.documentElement.scrollWidth > limit + 1 || document.body.scrollWidth > limit + 1) return Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
            // Text pushed off the side is lost even where nothing scrolls.
            for (const node of document.querySelectorAll("p,h1,h2,h3,label,button,output,span,td,svg,canvas"))
              if (node.getBoundingClientRect().right > limit + 1) return Math.round(node.getBoundingClientRect().right);
            return 0;
          }, null);
          if (wide) add("overflow", `At ${width} px wide the page needs ${wide} px. Make it fit without scrolling sideways.`);
          const element = page.locator("iframe");
          const shoot = () => within(8000, element.screenshot({ type: "png" }));
          shots.push({ width, theme, at: "start", png: await shoot() });
          // Without its controls, is there still something to look at?
          await ask(frame, () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".kit-controls{visibility:hidden!important}*{outline:0!important}" })), null);
          if (drawn(await shoot()) < 0.002) add("blank", `At ${width} px in the ${theme} theme nothing is drawn apart from the controls.`);
          errors(await log(), `at ${width} px`);
        });

    // Every control at its ends and middle.
    await visit({ width: 760, theme: "dark" }, async ({ frame, page, log }) => {
      const found = await ask(frame, () => (window as unknown as { kit: Kit }).kit.describe(), null);
      const list = (Array.isArray(found?.controls) ? found.controls : []).slice(0, 30).map((c) => ({ ...c, key: String(c?.key).slice(0, 40), type: String(c?.type) }));
      for (const c of list) controls[c.key] = c.type;
      const range = (c: Info): Value[] => {
        if (c.type === "toggle") return c.key === "playing" ? [] : [true, false];
        if (c.type === "choice") return (c.options ?? []).slice(0, 12);
        if (c.type === "steps") return [1, 50];
        const [min, max] = [Number.isFinite(c.min) ? c.min! : 0, Number.isFinite(c.max) ? c.max! : 100];
        return [min, (min + max) / 2, max];
      };
      for (const c of list)
        for (const value of range(c)) {
          await set(frame, { [c.key]: value }, `with ${c.key} set to ${value}`);
          errors(await log(), `with ${c.key} set to ${value}`);
        }
      for (let i = 0; i < Math.min(found.buttons, 12); i++) {
        await ask(frame, (i) => (window as unknown as { kit: Kit }).kit.press(i), i);
        await settle(frame);
        errors(await log(), "after pressing a button");
      }
      if (list.some((c) => c.key === "playing")) {
        await set(frame, { playing: true }, "while playing");
        await new Promise((r) => setTimeout(r, 500));
        await set(frame, { playing: false }, "while playing");
        errors(await log(), "while playing");
      }
      const maximum = Object.fromEntries(list.filter((c) => c.type === "slider").map((c) => [c.key, c.max ?? 100]));
      await set(frame, maximum, "with every slider at its maximum");
      shots.push({ width: 760, theme: "dark", at: "maximum", png: await within(8000, page.locator("iframe").screenshot({ type: "png" })) });
    });

    for (const check of problems.length ? [] : checks) {
      let got: Value | undefined;
      let pass = false;
      await visit({ width: 760, theme: "dark" }, async ({ frame, log }) => {
        const missing = Object.keys(check.set).filter((key) => !(key in controls));
        if (missing.length) return add("check", `A check sets ${missing.join(", ")}, but the controls are ${Object.keys(controls).join(", ") || "none"}.`);
        await set(frame, check.set, "during a check");
        if (check.waitMs) await new Promise((r) => setTimeout(r, Math.min(3000, check.waitMs!)));
        const state = cleanState(await ask(frame, () => (window as unknown as { kit: Kit }).kit.state(), null));
        got = state[check.read];
        if (got === undefined) return add("check", `A check reads ${check.read}, but the state has ${Object.keys(state).join(", ") || "nothing"}.`);
        pass = compare(got, check);
        if (!pass) add("check", `Fact ${check.fact} fails: with ${JSON.stringify(check.set)}, ${check.read} is ${JSON.stringify(got)} but should be ${check.op} ${JSON.stringify(check.value)}${check.tolerance ? " ± " + check.tolerance : ""}.`);
        errors(await log(), "during a check");
      });
      results.push({ fact: check.fact, pass, ...(got === undefined ? {} : { got }) });
    }
  } catch (e) {
    if (!ended) {
      if (e instanceof Late) add("slow", "The page stopped responding.");
      else {
        console.error("verify", (e as Error)?.name, String((e as Error)?.message).slice(0, 300));
        add("crash", "The page couldn't be checked.");
      }
    }
  } finally {
    clearTimeout(deadline);
    clearInterval(watch);
    signal?.removeEventListener("abort", abort);
    // Killed rather than closed: a hung page would hold up closing.
    await within(3000, server?.kill() ?? Promise.resolve()).catch(() => server?.process().kill("SIGKILL"));
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  if (ended) add(ended.kind, ended.message);
  return { ok: !problems.length, problems, checks: results, controls, ms: Date.now() - began, shots };
}

export function compare(got: Value, { op, value, tolerance = 0 }: Pick<Check, "op" | "value" | "tolerance">): boolean {
  if (op === "==") return typeof got === "number" && typeof value === "number" ? Math.abs(got - value) <= Math.max(tolerance, 1e-9) : got === value;
  if (typeof got !== "number" || typeof value !== "number") return false;
  return op === "<" ? got < value : op === "<=" ? got <= value : op === ">=" ? got >= value : got > value;
}
