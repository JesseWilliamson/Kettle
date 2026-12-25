import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
export default defineConfig({
  resolve: { alias: { "@": new URL(".", import.meta.url).pathname } },
  plugins: [
    tailwindcss(),
    viteSingleFile(),
    {
      // Every supported browser reads WOFF2, so KaTeX's WOFF and TTF copies
      // only add a megabyte to the single-file page.
      name: "katex-woff2-only",
      enforce: "pre",
      transform(code, id) {
        if (!/katex\/dist\/katex(\.min)?\.css$/.test(id.split("?")[0])) return;
        return code.replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/g, "");
      },
    },
    {
      name: "offline-content-policy",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler(html) {
          const notice = readFileSync(
            new URL("./ai/Unslop-LICENSE.txt", import.meta.url),
            "utf8",
          );
          return html
            .replace("</head>", `<!-- ${readFileSync(new URL("./FSRS-LICENSE.txt",import.meta.url),"utf8")} Unslop\n${notice}-->\n</head>`)
            .replace(
              "<head>",
              `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; connect-src blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat; worker-src blob:">`,
            );
        },
      },
    },
  ],
  base: "./",
  build: {
    rollupOptions: {
      onwarn(w, handler) {
        if (w.code !== "MODULE_LEVEL_DIRECTIVE") handler(w);
      },
    },
  },
});
