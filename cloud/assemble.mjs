// Completes .next/standalone after `next build`: the server doesn't include
// its static files, because a CDN could serve them. Ours serves them itself.
import { cpSync } from "node:fs";
import { refuseLocal } from "./local-only.mjs";

cpSync("public", ".next/standalone/public", { recursive: true });
cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
refuseLocal(".next/standalone");
