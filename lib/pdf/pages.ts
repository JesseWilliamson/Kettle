// Where the pages of a PDF are in its text. A page begins with a line of its
// own, <!-- page 12 -->, so that what is quoted from the text can say "p. 12"
// and lead there. The browser, the server and the editor share this file:
// nothing from either belongs in it.

/** A page in a text: `start` and `end` hold what stands between its line and the next. */
export type Page = {
  page: number;
  /** Written down from the page's picture, because it has formulas or no text of its own. */
  fromPicture: boolean;
  start: number;
  end: number;
};

const MARK = /^<!-- page (\d{1,6})(, from the picture)? -->[ \t]*$/gm;

export const pageMark = (page: number, fromPicture = false) => `<!-- page ${page}${fromPicture ? ", from the picture" : ""} -->`;

/** The pages of a text in their order; none when it doesn't come from a PDF. */
export function pagesOf(text: string): Page[] {
  const marks = [...text.matchAll(MARK)];
  return marks.map((m, i) => ({
    page: Number(m[1]),
    fromPicture: Boolean(m[2]),
    start: m.index + m[0].length,
    end: marks[i + 1]?.index ?? text.length,
  }));
}

/** The page that holds the place `index` of a text. */
export function pageAt(text: string, index: number): number | undefined {
  let page: number | undefined;
  for (const m of text.matchAll(MARK)) {
    if (m.index > index) break;
    page = Number(m[1]);
  }
  return page;
}

/** The text without the lines that begin its pages. */
export const withoutMarks = (text: string) => text.replace(MARK, "").replace(/\n{3,}/g, "\n\n").trim();

/** What a page says itself can't begin a page, nor hide in a comment. */
export const ownWords = (text: string) => text.replace(/<!--/g, "<\\!--");

export function joinPages(pages: { page: number; text: string; fromPicture?: boolean }[]) {
  return [...pages]
    .sort((a, b) => a.page - b.page)
    .map((p) => [pageMark(p.page, p.fromPicture), ownWords(p.text).trim()].filter(Boolean).join("\n\n") + "\n")
    .join("\n");
}
