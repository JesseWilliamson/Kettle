// Completes .next/standalone after `next build`: the server doesn't include
// its static files, because a CDN could serve them. Ours serves them itself.
import { cpSync } from "node:fs";

cpSync("public", ".next/standalone/public", { recursive: true });
cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
