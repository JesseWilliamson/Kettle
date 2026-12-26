// Checking that Claude quoted someone's words and didn't make them up.
const plain = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
/** The words in `text` that `quote` copies, whatever the spacing and quotation marks. */
export function locate(text: string, quote: string) {
  const words = plain(quote).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const found = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")).exec(plain(text));
  return found && text.slice(found.index, found.index + found[0].length);
}
