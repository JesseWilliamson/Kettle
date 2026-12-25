// Serves the lazily loaded libraries that lazy/build.mjs builds, under /lazy/.
// Their names carry a content hash, so browsers keep them for good; only the
// manifest that names the current files is asked for each time.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync, constants, gzipSync } from "node:zlib";

const PREFIX = "/lazy/";
const MANIFEST = "manifest.json";
const types = {
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  woff2: "font/woff2",
  svg: "image/svg+xml",
  png: "image/png",
  wasm: "application/wasm",
};
const typeOf = (name) => types[name.split(".").pop()];
const isText = (name) => /\.(?:js|css|svg)$/.test(name);
// A Lambda response is at most 6 MB, as base64.
export const MAX_FILE = 4 * 1024 * 1024;

function filesIn(dir, prefix = "") {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? filesIn(join(dir, d.name), prefix + d.name + "/") : [prefix + d.name],
  );
}

// The files as they go into lambda.zip: text is compressed here, once.
export function packLibraries(dir) {
  return filesIn(dir).map((name) => {
    if (!typeOf(name)) throw Error("No content type for lazy/" + name + ". Add it to cloud/lazy.mjs.");
    const raw = readFileSync(join(dir, name));
    const body = isText(name) ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : raw;
    if ((isText(name) ? gzipSync(raw) : raw).length > MAX_FILE) throw Error("lazy/" + name + " is too large for one response.");
    return { name: isText(name) ? name + ".br" : name, body };
  });
}

// serve(path, headers) answers a GET under /lazy/ with { statusCode, headers,
// body }, or null when there is no such file. `dir` holds either a build
// (dev, reread on each request) or packed files (Lambda).
export function lazyFiles(dir) {
  return function serve(path, requestHeaders = {}) {
    if (!path.startsWith(PREFIX)) return null;
    const name = path.slice(PREFIX.length);
    if (!/^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name) || !typeOf(name)) return null;
    const file = join(dir, name);
    const packed = existsSync(file + ".br");
    if (!packed && !existsSync(file)) return null;
    let body = readFileSync(packed ? file + ".br" : file);
    const headers = {
      "content-type": typeOf(name),
      "cache-control": name === MANIFEST ? "no-store" : "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    };
    if (packed) {
      headers.vary = "accept-encoding";
      if (/\bbr\b/.test(requestHeaders["accept-encoding"] || "")) headers["content-encoding"] = "br";
      else {
        body = gzipSync(brotliDecompressSync(body));
        headers["content-encoding"] = "gzip";
      }
    }
    return { statusCode: 200, headers, body };
  };
}

// The page's content policy with scripts, styles and fonts allowed from
// /lazy/ on this origin and from nowhere else.
export function allowLibraries(page, origin) {
  const from = origin + PREFIX;
  return page
    .replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' " + from)
    .replace("style-src 'unsafe-inline'", "style-src 'unsafe-inline' " + from)
    .replace("font-src data:", "font-src " + from + " data:");
}
