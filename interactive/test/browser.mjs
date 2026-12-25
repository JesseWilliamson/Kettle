import { createRequire } from "node:module";
const m = createRequire(import.meta.url)("@sparticuz/chromium");
export const executablePath = await (m.default ?? m).executablePath();
