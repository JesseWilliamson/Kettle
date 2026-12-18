import { features, embed, predict } from "./dense.mjs";
// Preserve the order and attribution of separate first-person statements.
// Never join non-contiguous excerpts into a single verbatim quote.
import { termsOf, root } from "./ranking.mjs";
export function statements(body, question, budget = 720) {
  const personal =
    !/\b(did you|you previously|you earlier)\b/i.test(question) &&
    /\b(recommend|suggest|advice|should i|recommendations|prefer|suggestions)\b/i.test(
      question,
    );
  if (
    !/^user:/im.test(body) ||
    !/^assistant:/im.test(body) ||
    (!personal &&
      /\b(you|your|assistant|suggested|recommended|response|reply)\b/i.test(
        question,
      ))
  )
    return [];
  const terms = new Set(termsOf(question.toLowerCase()).map(root));
  const parts = [];
  for (const m of body.matchAll(/^user:[^\n]+/gim)) {
    const words = new Set(
      (m[0].toLowerCase().match(/[\p{L}\p{M}\d_]+/gu) || []).map(root),
    );
    const score =
      [...terms].filter((t) => words.has(t)).length +
      (personal &&
      /\b(prefer|love|hate|enjoy|favou?rite|like|allergic|avoid)\b/i.test(m[0])
        ? 2
        : 0);
    parts.push({ start: m.index, text: m[0], score });
  }
  // Keep the order when all quotes fit. For crowded conversations
  // score individual turns with the same model that ranks the notes.
  if (parts.reduce((n, p) => n + p.text.length + 1, 0) > budget) {
    const q = embed(question),
      words = termsOf(question.toLowerCase());
    for (const part of parts)
      part.score +=
        0.35 * predict(features(words, q, { text: part.text.slice(0, 720) }));
  }
  const selected = [];
  for (const p of parts.sort(
    (a, b) => b.score - a.score || a.start - b.start,
  )) {
    if (budget < 40) break;
    if (p.text.length > budget && selected.length) continue;
    const text = p.text.slice(0, budget);
    selected.push({ start: p.start, text });
    budget -= text.length + 1;
  }
  return selected.sort((a, b) => a.start - b.start);
}
