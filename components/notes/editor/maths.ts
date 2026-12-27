// Formulas. Each is set once; those far below the window wait until they are near.
import katex from "katex";
import "katex/dist/katex.min.css";

const kept = new Map<string, { html: string; error?: string }>();
export function setMaths(tex: string, big: boolean): { html: string; error?: string } {
  const key = (big ? "$$" : "$") + tex;
  let made = kept.get(key);
  if (!made) {
    const options = { displayMode: big, trust: false, maxSize: 20, maxExpand: 300, strict: false as const, output: "htmlAndMathml" as const };
    try {
      made = { html: katex.renderToString(tex, { ...options, throwOnError: true }) };
    } catch (e) {
      const message = e instanceof Error ? e.message.replace(/^KaTeX parse error:\s*/, "").replace(/ at position \d+:.*/s, "") : "";
      let html = "";
      try {
        html = katex.renderToString(tex, { ...options, throwOnError: false, errorColor: "var(--danger)" });
      } catch {}
      made = { html, error: message || "This can’t be shown." };
    }
    if (kept.size > 3000) kept.clear();
    kept.set(key, made);
  }
  return made;
}
const waiting = new WeakMap<Element, () => void>();
let seen: IntersectionObserver | undefined;
let budget = 0;
/** Now, or when it comes near the window if a lot has been set just now. */
export function soon(dom: Element, run: () => void) {
  const start = performance.now();
  if (budget < 25) {
    if (!budget) setTimeout(() => (budget = 0));
    run();
    budget += performance.now() - start + 0.01;
    return;
  }
  seen ??= new IntersectionObserver(
    (all) => {
      for (const { isIntersecting, target } of all)
        if (isIntersecting) {
          seen!.unobserve(target);
          waiting.get(target)?.();
        }
    },
    { rootMargin: "1500px" },
  );
  waiting.set(dom, run);
  seen.observe(dom);
}
