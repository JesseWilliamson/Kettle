// The stand-in app to try by hand: npm run dev, then write "teach me herd
// immunity", "teach me it broken first" or "make it slower". No real calls.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parts, serve } from "./app.mjs";
import { buildPage } from "./build.mjs";
import { clientFor } from "./script.mjs";

const dir = mkdtempSync(join(tmpdir(), "interactive-page-"));
await buildPage(dir);
const { origin, loaderUrl } = await serve({ dir, app: parts({ client: clientFor({ delay: 25, wait: 1500 }) }), ports: [8797, 8798] });
console.log(`${origin}/?loader=${encodeURIComponent(loaderUrl)}`);
