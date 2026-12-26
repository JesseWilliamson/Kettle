// How wide the letters of Excalifont are, so that the server can lay text out.
// Made from the files in public/excalidraw/fonts with the reader in
// node_modules/mermaid/dist/font-table: two base-36 digits for each letter, in
// thousandths of its size. The form is Mermaid’s, which measures with it too.
export const HAND = {
  format: 2 as const,
  family: "excalifont",
  ascent: 886,
  descent: 374,
  lineGap: 0,
  regular:
    "b48qablrk1psjy62c9b6elfa75bf7mfligbvjggwg9h6hsfihohh7c8afafafacyn1isl5hhlojnidlofxf5fth1f3lahklbjelckghantkaggluhgfon4d4gddte6imgog0ffe0gtexdtfffr6s94et69ifemgoexezbgf3fdf8elj9gfeqfwe08bf4ilb482dljqgoi88bgogonubqi1go00i2gobgfagogogogohv5kgogobqikl6l6o4cnisisisisisisskhhjnjnjnjnf5f5f5f5mnhklblblblblbfalgkakakakafoiufxf2f2f2f2f2f2p9e0fbfbfbfb6s6s6s6seaemflflflflflfah5e4e4e4e4eifsei",
  ranges: [
    { from: 0x100, to: 0x17f, regular: "isf2isf2isf2hhe0hhe0hhe0hhe0logtmnh3jnfbjnfbjnfbjnfbjnfblofflofflofflofffxfrigh9f56sf56sf56sf56sf56sp5fwft94h1etgof369f369f369f397hibchkemhkemhkemfxgogolbfllbfllbflxmpkkgbgkgbgkgbghaf3haf3haf3haf3ntfdntfdntgwkae4kae4kae4kae4kae4kaf8luj9foeifon4fwn4fwn4fwgo" },
    { from: 0x370, to: 0x3ff, regular: "gogogogogogogogogogogogogogo8agogogogogo7ailin5kmvieiggonigooslt8disl5figojnn4fxksf5h1hxlahkgslbgajegok3ntjmj9hgi1gof5jmfzdacw8deafzg2dafcdabzcwg98dendfeod9d2ewgnegbfecdbeahvdigtj88deaeweaj8h1gogogogogogogofqgogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogogo" },
    { from: 0x400, to: 0x45f, regular: "jnjnkafii9haf5f5ftslonkoh1h8g6gvishpl5fikpjnn5hkh8h8h1iilafxlbgajehhntg6j9hggvgflpm0j3lxhpi2ochsg0fxe9bnfdexi0e5eqeqepf8gjf1gofbexe0dleqgqgfe2e4i5iogmjfe5ezknfefbfbgsbnf3f36s6s94mekjh9epeqeie9" },
    { from: 0x2010, to: 0x203a, regular: "gogogojipzgogogo7f8g6ngobgbwbwgof9goeigo7mf8jpgogogogogogogogogozzgogogogogogogogoe3ak" },
  ],
};

const advances = new Map<number, number>();
const learn = (from: number, packed: string) => {
  for (let i = 0; i * 2 < packed.length; i++) advances.set(from + i, parseInt(packed.slice(i * 2, i * 2 + 2), 36) / 1000);
};
learn(0x20, HAND.regular.slice(0, 190));
learn(0xa0, HAND.regular.slice(190));
for (const { from, regular } of HAND.ranges) learn(from, regular);
/** Signs that aren't in it come from another font, and are wider. */
const OTHER = /[←-⋿△µΔΩ]/u;
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/u;
export function widthOf(text: string, size: number) {
  let total = 0;
  for (const c of text) total += c === "−" || c === "·" ? 0.55 : /\p{M}/u.test(c) ? 0 : OTHER.test(c) ? 0.85 : WIDE.test(c) ? 1.05 : (advances.get(c.codePointAt(0)!) ?? 0.62);
  return total * size;
}
