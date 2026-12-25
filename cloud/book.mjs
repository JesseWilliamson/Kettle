// Draw the page edges at build time so the sign-in page needs no graphics runtime.
const leaves = Array.from({ length: 29 }, (_, index) => {
  const t = index / 28;
  const d = (from, to) => Math.round(from + (to - from) * t);
  return `<path d="M ${d(18, 93)} ${d(283, 129)}
    C ${d(111, 187)} ${d(309, 118)} ${d(182, 270)} ${d(248, 146)} 320 ${d(345, 327)}
    C ${d(433, 391)} ${d(257, 166)} ${d(505, 487)} ${d(314, 151)} ${d(622, 567)} ${d(280, 154)}"
    stroke="url(#paper)" stroke-opacity="${(0.45 + 0.55 * t).toFixed(2)}"/>`;
}).join("");
export const book = `<svg class="book" aria-hidden="true" viewBox="0 0 640 398" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="paper">
      <stop stop-color="#ff5829"/><stop offset=".23" stop-color="#ffa36d"/>
      <stop offset=".49" stop-color="#f53b14"/><stop offset=".68" stop-color="#ff784b"/>
      <stop offset=".86" stop-color="#ffbc89"/><stop offset="1" stop-color="#ff5322"/>
    </linearGradient>
    <path id="spark" d="M0 -10 Q1 -1 9 0 Q1 1 0 10 Q-1 1 -9 0 Q-1 -1 0 -10Z" fill="#ffcd9f"/>
  </defs>
  <g stroke="#ef5c35" stroke-width="1.2">
    <path d="M5 301C108 329 195 275 302 357Q320 378 338 357C453 282 528 337 635 297" stroke-width="3"/>
    <path d="M5 295C108 323 199 267 302 351Q320 372 338 351C453 276 528 331 635 291"/>
    ${leaves}
  </g>
  <g stroke="#ff7549" stroke-width="1.4" stroke-linecap="round">
    <path d="M320 324Q299 153 165 78Q288 102 320 280Q344 144 489 90Q370 178 320 324"/>
    <path d="M320 272Q275 108 382 20M320 283Q348 96 252 36" stroke-dasharray="2 6" />
    <path d="M165 78L252 36 382 20 489 90 536 45M252 36L345 111 382 20M345 111L489 90M165 78L96 54" stroke-opacity=".4"/>
    <g fill="#22201f">
      <circle cx="165" cy="78" r="6"/><circle cx="382" cy="20" r="7"/>
      <circle cx="489" cy="90" r="6"/><circle cx="345" cy="111" r="4"/>
    </g>
  </g>
  <g fill="#ff7850">
    <circle cx="252" cy="36" r="4"/><circle cx="96" cy="54" r="3"/>
    <circle cx="536" cy="45" r="3"/><circle cx="446" cy="36" r="1.8"/>
    <circle cx="200" cy="17" r="2"/><circle cx="302" cy="76" r="2"/>
  </g>
  <use href="#spark" x="408" y="72"/><use href="#spark" x="247" y="92"/>
</svg>`;
