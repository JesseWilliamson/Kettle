// The colours of code. The languages are loaded when a note uses them.
import hljs from "highlight.js/lib/core";
import type { HLJSApi, LanguageFn } from "highlight.js";
import type { Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { Decoration } from "prosemirror-view";
import { perBlock } from "@/lib/editor/marks";
import { languageOf } from "@/lib/editor/rules";
import { schema } from "@/lib/editor/schema";

/** WebGPU's language, which highlight.js hasn't got. */
const wgsl: LanguageFn = (hljs: HLJSApi) => ({
  name: "WGSL",
  keywords: {
    keyword: "alias break case const const_assert continue continuing default diagnostic discard else enable fn for if let loop override requires return struct switch var while",
    type: "bool f16 f32 i32 u32 vec2 vec3 vec4 vec2f vec3f vec4f vec2i vec3i vec4i vec2u vec3u vec4u mat2x2 mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4 mat3x3f mat4x4f array atomic ptr sampler sampler_comparison texture_1d texture_2d texture_2d_array texture_3d texture_cube texture_depth_2d texture_storage_2d function private workgroup uniform storage read write read_write",
    literal: "true false",
    built_in: "abs acos asin atan atan2 ceil clamp cos cross degrees determinant distance dot exp exp2 floor fract inverseSqrt length log log2 max min mix modf normalize pow radians reflect refract round saturate select sign sin smoothstep sqrt step tan tanh transpose dpdx dpdy fwidth textureLoad textureSample textureSampleLevel textureStore textureDimensions arrayLength atomicAdd atomicLoad atomicStore workgroupBarrier storageBarrier",
  },
  contains: [
    hljs.C_LINE_COMMENT_MODE,
    hljs.C_BLOCK_COMMENT_MODE,
    { scope: "meta", match: /@[a-z_]+/ },
    { scope: "number", match: /\b(?:0[xX][\da-fA-F]+[iu]?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fhiu]?)\b/ },
    { match: [/fn/, /\s+/, /\w+/], scope: { 1: "keyword", 3: "title.function" } },
  ],
});
const load: Record<string, () => Promise<{ default: LanguageFn }>> = {
  bash: () => import("highlight.js/lib/languages/bash"), c: () => import("highlight.js/lib/languages/c"), cpp: () => import("highlight.js/lib/languages/cpp"), csharp: () => import("highlight.js/lib/languages/csharp"), css: () => import("highlight.js/lib/languages/css"), diff: () => import("highlight.js/lib/languages/diff"), glsl: () => import("highlight.js/lib/languages/glsl"), go: () => import("highlight.js/lib/languages/go"), graphql: () => import("highlight.js/lib/languages/graphql"), haskell: () => import("highlight.js/lib/languages/haskell"), html: () => import("highlight.js/lib/languages/xml"), java: () => import("highlight.js/lib/languages/java"), javascript: () => import("highlight.js/lib/languages/javascript"), json: () => import("highlight.js/lib/languages/json"), julia: () => import("highlight.js/lib/languages/julia"), kotlin: () => import("highlight.js/lib/languages/kotlin"), latex: () => import("highlight.js/lib/languages/latex"), lua: () => import("highlight.js/lib/languages/lua"), markdown: () => import("highlight.js/lib/languages/markdown"), matlab: () => import("highlight.js/lib/languages/matlab"), php: () => import("highlight.js/lib/languages/php"), python: () => import("highlight.js/lib/languages/python"), r: () => import("highlight.js/lib/languages/r"), ruby: () => import("highlight.js/lib/languages/ruby"), rust: () => import("highlight.js/lib/languages/rust"), scala: () => import("highlight.js/lib/languages/scala"), sql: () => import("highlight.js/lib/languages/sql"), swift: () => import("highlight.js/lib/languages/swift"), typescript: () => import("highlight.js/lib/languages/typescript"), wgsl: async () => ({ default: wgsl }), yaml: () => import("highlight.js/lib/languages/yaml"),
};
const loading = new Map<string, Promise<void>>();
let changed = () => {};
function ready(language: string) {
  if (hljs.getLanguage(language)) return true;
  if (load[language] && !loading.has(language))
    loading.set(language, load[language]().then(({ default: make }) => (hljs.registerLanguage(language, make), changed()), () => void loading.delete(language)));
  return false;
}
const ENTITY = /^&(?:amp|lt|gt|quot|#x27);/;
const kept = new Map<string, [from: number, to: number, scope: string][]>();
/** Where which colour goes, from the HTML that highlight.js makes. */
function spans(text: string, language: string) {
  const key = language + "\n" + text;
  const old = kept.get(key);
  if (old) return old;
  const html = hljs.highlight(text, { language, ignoreIllegals: true }).value;
  const out: [number, number, string][] = [];
  const open: [number, string][] = [];
  let at = 0;
  for (let i = 0; i < html.length; ) {
    if (html[i] === "<") {
      const end = html.indexOf(">", i);
      if (html[i + 1] === "/") {
        const [from, scope] = open.pop()!;
        if (at > from) out.push([from, at, scope]);
      } else open.push([at, html.slice(html.indexOf('"', i) + 1, end - 1)]);
      i = end + 1;
      continue;
    }
    i += html[i] === "&" ? (ENTITY.exec(html.slice(i, i + 7))?.[0].length ?? 1) : 1;
    at++;
  }
  if (kept.size > 200) kept.clear();
  kept.set(key, out);
  return out;
}
export function colours() {
  const plugin = perBlock(
    "colours",
    (node, pos) => {
      if (node.type !== schema.nodes.code || node.content.size > 40_000) return [];
      const language = languageOf(node.attrs.lang);
      if (!language || !ready(language)) return [];
      return spans(node.textContent, language).map(([from, to, scope]) => Decoration.inline(pos + 1 + from, pos + 1 + to, { class: scope }));
    },
    (tr: Transaction) => !!tr.getMeta("colours"),
  );
  // Again once a language has arrived.
  plugin.spec.view = (view: EditorView) => {
    changed = () => view.isDestroyed || view.dispatch(view.state.tr.setMeta("colours", true).setMeta("addToHistory", false));
    return {};
  };
  return plugin;
}
