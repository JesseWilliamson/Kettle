// Words that somebody writes down or pastes: one a line, "cà phê = coffee".

export type Line = { word: string; meaning?: string };
/** The longest that is still a word or a phrase and not a text, in characters. */
const LONGEST = 80;
/** Between a word and what it means. In lists from elsewhere it is often a tab, a dash or a colon. */
const PARTS = /^(.*?)\s*(?:[=＝\t：]|:\s|\s[-–—]\s)\s*([^\t]*)/s;

/** What can be made of each line, and those that nothing can be made of, as they stand. */
export function readLines(text: string): { words: Line[]; unread: string[] } {
  const words = new Map<string, Line>();
  const unread: string[] = [];
  const add = (word: string, meaning = "") => {
    if (!/\p{L}/u.test(word) || word.length > LONGEST || meaning.length > 1000) return false;
    const key = word.normalize("NFC").toLowerCase();
    // Of two that are the same, the one that says what it means.
    if (!words.get(key)?.meaning) words.set(key, { word: word.normalize("NFC"), ...(meaning && { meaning }) });
    return true;
  };
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  // Of a table: each line has one comma, and what comes after it is the meaning.
  const table = lines.length > 1 && lines.every((line) => !PARTS.test(line) && line.split(/[,;]/).length === 2);
  for (const line of lines) {
    // Lists come with bullets and numbers.
    const plain = line.trim().replace(/^(?:[-*•–]|\d{1,4}[.)])\s+/, "");
    const pair = PARTS.exec(plain) ?? (table ? /^(.*?)\s*[,;]\s*(.*)$/ : /^([^(]+?)\s*\(([^()]+)\)$/).exec(plain);
    const read = pair ? add(pair[1].trim(), pair[2].trim()) : plain.split(/\s*[,;，、；]\s*/).filter(Boolean).every((word) => add(word));
    if (!read) unread.push(line.trim());
  }
  return { words: [...words.values()], unread };
}

const bare = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
/** Whether a search finds one of these texts: "sua" finds sữa and sửa, "sữa" only that. */
export function finds(search: string): (...texts: (string | undefined)[]) => boolean {
  const wanted = search.trim().toLowerCase().normalize("NFC");
  if (bare(wanted) !== wanted) return (...texts) => texts.some((text) => text?.toLowerCase().normalize("NFC").includes(wanted));
  return (...texts) => texts.some((text) => text && bare(text).includes(wanted));
}
