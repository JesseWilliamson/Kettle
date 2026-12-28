import { expect, it } from "vitest";
import { withOrWithout } from "./pronouns";

const table: [string, string, string, string, string[]][] = [
  // One more.
  ["es", "Soy de México.", "yo soy de mexico", "I am from Mexico.", ["Yo soy de México."]],
  ["es", "No quiero café.", "Yo no quiero café", "I don’t want coffee.", ["Yo no quiero café."]],
  ["es", "Me llamo Ana.", "Yo me llamo Ana", "My name is Ana.", ["Yo me llamo Ana."]],
  ["es", "Te quiero.", "Yo te quiero", "I love you.", ["Yo te quiero."]],
  ["es", "Vamos a casa.", "Nosotras vamos a casa", "We’re going home.", ["Nosotras vamos a casa."]],
  ["es", "Come pan.", "El come pan", "He eats bread.", ["Él come pan."]],
  ["it", "Mi chiamo Ana.", "Io mi chiamo Ana", "My name’s Ana.", ["Io mi chiamo Ana."]],
  ["it", "Sono di Roma.", "io sono di Roma", "I’m from Rome.", ["Io sono di Roma."]],
  ["pt", "Chamo-me Ana.", "Eu chamo-me Ana", "My name is Ana.", ["Eu chamo-me Ana."]],
  ["pt", "Falo português.", "Eu falo português", "I speak Portuguese.", ["Eu falo português."]],
  // One less.
  ["es", "Yo me llamo Ana.", "Me llamo Ana", "My name is Ana.", ["Me llamo Ana."]],
  ["es", "Hola, yo soy Ana.", "Hola, soy Ana", "Hello, I am Ana.", ["Hola, soy Ana."]],
  ["es", "¿Tú eres Ana?", "¿Eres Ana?", "Are you Ana?", ["¿Eres Ana?"]],
  ["pt", "Eu falo português.", "Falo português", "I speak Portuguese.", ["Falo português."]],
  ["tr", "Ben içiyorum su.", "İçiyorum su", "I am drinking water.", ["İçiyorum su."]],
  ["el", "Εγώ είμαι η Άννα.", "Είμαι η Άννα", "I am Anna.", ["Είμαι η Άννα."]],
  // Not where it is somebody else, or could be.
  ["es", "Soy de México.", "Tú soy de México", "I am from Mexico.", []],
  ["es", "Come pan.", "Ella come pan", "He eats bread.", []],
  ["es", "¿Cómo está?", "¿Tú cómo está?", "How are you?", []],
  ["es", "Dice que come pan.", "Ella dice que come pan", "He says that she eats bread.", []],
  // Whom a meaning in another language is about nobody knows here.
  ["es", "No sé.", "Yo no sé", "Ich weiß es nicht.", []],
  // "It pleases me": I can’t stand there.
  ["es", "Me gusta el vino.", "Yo me gusta el vino", "I like wine.", []],
  ["es", "También me duele la mano.", "Yo también me duele la mano", "My hand hurts too, I think.", []],
  ["es", "Le gusta el café.", "Ella le gusta el café", "She likes coffee.", []],
  ["it", "Mi piacciono i gatti.", "Io mi piacciono i gatti", "I like cats.", []],
  ["pt", "Dói-me a mão.", "Eu dói-me a mão", "I have a sore hand.", []],
  // Not where nothing would be left of it.
  ["es", "Yo también.", "También", "Me too.", []],
  ["es", "Soy yo.", "Soy", "It’s me.", []],
  ["es", "Tu casa es grande.", "Casa es grande", "Your house is big.", []],
  // In Vietnamese the word says how the two stand to each other. In Czech another word has to move.
  ["vi", "Tôi uống nước.", "Uống nước", "I drink water.", []],
  ["cs", "Já se jmenuju Tom.", "Se jmenuju Tom", "My name is Tom.", []],
  ["en", "I drink water.", "Drink water", "I drink water.", []],
  // As it should be, and something else altogether.
  ["es", "Yo soy Ana.", "Yo soy Ana", "I am Ana.", []],
  ["es", "Soy Ana.", "…", "I am Ana.", []],
];
it.each(table)("%s: %s · %s", (lang, right, wrote, meaning, others) => expect(withOrWithout(lang, right, wrote, meaning)).toEqual(others));
