// The words a language begins with. Only Vietnamese has a deck in the app; for
// the others Claude writes one (lib/server/tutor.ts).
import { wordId } from "../engine/text";
import { NewWord, type Word } from "../types";
import { vi } from "./vi";

const DECKS: Record<string, string> = { vi };
export const hasDeck = (lang: string) => Object.hasOwn(DECKS, lang);

export function deckOf(lang: string): Word[] {
  return (DECKS[lang] ?? "")
    .split("\n")
    .filter((line) => line.trim())
    .map((line, rank) => {
      const [text, meaning, type, theme, example, exampleMeaning] = line.split("|").map((s) => s.trim().normalize("NFC"));
      return asWord(lang, NewWord.parse({ text, meaning, type, theme, example, exampleMeaning }), rank, "deck");
    });
}
export const asWord = (lang: string, word: NewWord, rank: number, from: Word["from"]): Word => ({ ...word, id: wordId(lang, word.text), lang, rank, from });
