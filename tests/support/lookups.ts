// Something the teacher had looked up on the web.
import type { Source } from "../../lib/schema/lookup";

export const question = "What is the largest known prime number as of December 2026?";
export const sources: Source[] = [
  { id: "w_Source000001", title: "Largest known prime number", url: "https://en.wikipedia.org/wiki/Largest_known_prime_number", site: "en.wikipedia.org" },
  { id: "w_Source000002", title: "The Largest Known Primes: a summary of the records, kept since 1994", url: "https://t5k.org/largest.html", site: "t5k.org" },
];
export const cites =
  "The largest prime anyone has found is $2^{136{,}279{,}841} - 1$ [[w_Source000001]]. It has 41,024,320 digits [[w_Source000001]] [[w_Source000002]].\n\nThere are larger ones: the list of primes never ends, so this is only the largest we know by name.";
