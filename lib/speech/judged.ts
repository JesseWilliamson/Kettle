/** The languages Pronunciada judges. */
export const JUDGED = ["ar", "bg", "ca", "cs", "da", "de", "el", "en", "es", "fi", "fil", "fr", "he", "hi", "hr", "hu", "id", "it", "ja", "ko", "ms", "nb", "nl", "pl", "pt", "ro", "ru", "sk", "sv", "sw", "th", "tr", "uk", "vi", "zh"];
/** What judges in the browser and what turns text into sounds on the server are
    of one version, or they don't understand each other (cloud/SPEECH.md). */
export const PRONUNCIADA = "1.6.0";
/** Where a browser gets what judges a language. `judge` names it all, such as
    "pronunciada 1.6.0 · vi". */
export type SpeechFiles = { model: string; language: string; judge: string };
/** The sounds a phrase should have, as Pronunciada writes them. */
export type Target = { words: { text: string; [more: string]: unknown }[]; warnings?: string[]; [more: string]: unknown };
