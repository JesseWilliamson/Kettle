// All frequencies are computed after access filtering. No cross-vault index.
const stop = new Set(
  "a an and are as at be been by can could did do does for from had has have how i if in into is it its me my of on or our that the their them they this to was we what when where which who why will with would you your please find show tell read note notes related about give search graph connected links linked through explain using summarise summarize recall remember list there".split(
    " ",
  ),
);
export function termsOf(q) {
  const words = [...new Set(q.match(/[\p{L}\p{M}\d_]+/gu) || [])];
  const terms = words.filter((w) => !stop.has(w));
  return (terms.length ? terms : words).slice(0, 24);
}
export function root(w) {
  if (!/^[a-z]{5,}$/.test(w)) return w;
  return w
    .replace(/ies$/, "y")
    .replace(/(ing|ed|es|s)$/, "")
    .replace(/e$/, "")
    .replace(/(.)\1$/, "$1");
}
export const weight = (n, df) => 0.25 + Math.log((n + 1) / (df + 0.5));
// Locate a dense window of distinct terms. Repeated matches have diminishing returns.
export function passage(text, terms) {
  const hits = [],
    freq = [];
  const roles = [];
  if (text.includes("user:") && text.includes("assistant:")) {
    for (const m of text.matchAll(/^(user|assistant):/gm))
      roles.push([m.index, m[1] === "user"]);
  }
  for (const [i, word] of terms.entries()) {
    let term = word,
      at = text.indexOf(term),
      power = 1;
    if (at < 0) {
      const r = root(word);
      if (r.length < 4 || r === word) continue;
      at = text.indexOf(r);
      term = r;
      power = 0.77;
    }
    if (at < 0) continue;
    let count = 0,
      role = 0;
    for (; at >= 0 && count < 96; at = text.indexOf(term, at + term.length)) {
      const whole =
        !/[a-z0-9]/.test(text[at - 1] || "") &&
        !/[a-z0-9]/.test(text[at + term.length] || "");
      while (role + 1 < roles.length && roles[role + 1][0] <= at) role++;
      const speaker = roles[role]?.[1] ? 1.65 : 1;
      hits.push({ i, at, value: speaker * power * (whole ? 1 : 0.7) });
      count++;
    }
    freq[i] = count;
  }
  hits.sort((a, b) => a.at - b.at);
  return { hits, freq };
}
export function rank({ hits, freq }, weights) {
  let score = 0,
    best = 0,
    start = 0;
  const counts = new Map();
  for (const h of hits)
    counts.set(h.i, Math.max(counts.get(h.i) || 0, h.value));
  for (const [i, v] of counts)
    score += weights[i] * v * (1 + 0.22 * Math.log(Math.min(10, freq[i])));
  for (let j = 0; j < hits.length; j++) {
    const h = hits[j];
    let mask = 0,
      total = 0,
      previous = -2;
    for (
      let k = j;
      k < j + 96 && k < hits.length && hits[k].at - h.at < 290;
      k++
    ) {
      const t = hits[k];
      if (mask & (1 << t.i)) continue;
      mask |= 1 << t.i;
      total +=
        weights[t.i] *
        t.value *
        (1 - (t.at - h.at) / 600) *
        (previous === t.i - 1 ? 1.25 : 1);
      previous = t.i;
    }
    if (total > best) {
      best = total;
      start = h.at;
    }
  }
  return { score: score + best * 1.6, start };
}
