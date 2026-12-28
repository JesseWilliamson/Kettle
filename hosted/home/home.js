if (
  location.pathname === "/" &&
  (location.hash === "#harbour" ||
    ((window.matchMedia("(display-mode: standalone)").matches ||
      navigator.standalone) &&
      !location.hash))
)
  location.replace("/app" + location.search + location.hash);
const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];
const icon = (name) =>
  `<svg aria-hidden="true" class="ic"><use href="#i-${name}"></use></svg>`;
const menu = $("#menu"),
  nav = $("#links");
function closeMenu() {
  nav.classList.remove("open");
  menu.setAttribute("aria-expanded", "false");
  menu.setAttribute("aria-label", "Open navigation");
}
menu.addEventListener("click", () => {
  if (nav.classList.contains("open")) return closeMenu();
  nav.classList.add("open");
  menu.setAttribute("aria-expanded", "true");
  menu.setAttribute("aria-label", "Close navigation");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && nav.classList.contains("open")) {
    closeMenu();
    menu.focus();
  }
});
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target)) closeMenu();
});
if ($("#pane")) setupPreview();

function setupPreview() {
  const notes = [
    {
      title: "Coastal field guide",
      symbol: "Waves",
      summary:
        "I’m keeping a record of the places I return to along the Newcastle coast.",
      links: [1, 2, 3, 4],
      question: "Which two places are on my next walk?",
      answer: "Nobbys Head and the rock pools.",
      ask: "What should I look for on my next walk?",
      reply:
        "Start at Nobbys Head for the lighthouse sketch. Check the tide notes before heading to the rock pools. You also wanted to listen for terns.",
    },
    {
      title: "Nobbys Head",
      symbol: "Mountain",
      summary:
        "A white lighthouse sits above the harbour entrance. From the breakwall I could see the curve of the beach all the way back to town.",
      links: [0, 4],
      question: "Where did I sketch the lighthouse?",
      answer: "At Nobbys Head, looking back from the breakwall.",
      ask: "Where should I finish my sketch?",
      reply:
        "Your notes put the best view on the breakwall. Look back towards the beach to get the curve of the shore in the same frame.",
    },
    {
      title: "Rock pools",
      symbol: "Shell",
      summary:
        "The water cleared as soon as the wind dropped. In one small pool I counted three hermit crabs, each carrying a different shell.",
      links: [0, 3],
      question: "Which animals did I count in the pool?",
      answer: "Three hermit crabs in different shells.",
      ask: "What did I see after the wind dropped?",
      reply:
        "The water cleared and you counted three hermit crabs. Your note calls out the different shells they were carrying.",
    },
    {
      title: "Tide notes",
      symbol: "Moon",
      summary:
        "I’ve started comparing the height of the water with the photos in my field notebook. The same rocks look completely different a few hours apart.",
      links: [2, 0],
      question: "What am I comparing in the tide journal?",
      answer: "Water levels and photographs of the same rocks.",
      ask: "How could I improve the photo series?",
      reply:
        "Use the same framing for each photo and add the time and water height to its caption. That would make the comparison in your journal easier.",
    },
    {
      title: "Shorebirds",
      symbol: "Bird",
      summary:
        "The terns skimmed close to the water, then hovered before diving. The gulls stayed on the sand near the harbour entrance.",
      links: [1, 0],
      question: "Which birds hovered before diving?",
      answer: "The terns.",
      ask: "What distinguished the two groups?",
      reply:
        "The terns hovered and dived, while the gulls stayed on the sand. Your entry places both near the harbour entrance.",
    },
  ];
  const captions = {
    notes: "Select a linked title to follow it into another note.",
    graph: "Select a node to open the note behind it.",
    chat: "This example uses a prepared reply. No request is sent to an AI provider.",
    study:
      "Reveal an answer, then try the next flashcard. Your progress here is temporary.",
  };
  const pane = $("#pane");
  let current = 0,
    mode = "notes",
    flipped = false;
  const link = (i) =>
    `<button class="note-link" data-note="${i}">${notes[i].title}</button>`;
  const coords = [
    [50, 49],
    [23, 26],
    [76, 31],
    [74, 73],
    [28, 76],
  ];
  function graph() {
    const edges = [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
      [1, 4],
      [2, 3],
    ];
    return `<div class="map"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${edges.map(([i, j]) => `<line x1="${coords[i][0]}" y1="${coords[i][1]}" x2="${coords[j][0]}" y2="${coords[j][1]}" />`).join("")}</svg>${coords.map(([x, y], i) => `<button class="node ${i === current ? "selected" : ""}" data-note="${i}" style="left:${x}%;top:${y}%"><i></i><span>${notes[i].title}</span></button>`).join("")}</div>`;
  }
  function draw(focus) {
    const note = notes[current];
    $$("[data-mode]").forEach((btn) =>
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode)),
    );
    $("#files").innerHTML = notes
      .map(
        (n, i) =>
          `<button data-note="${i}" aria-pressed="${i === current}">${icon(n.symbol)} ${n.title}</button>`,
      )
      .join("");
    $("#crumb").textContent = note.title;
    $("#caption").textContent = captions[mode];
    if (mode === "notes") {
      pane.innerHTML = `<div class="note-view"><article><img class="cover" src="/home/coast.webp" alt="Painted coastal headland and lighthouse" width="2172" height="724"><div class="paper"><h3>${note.title}</h3><p>${note.summary}</p>
        ${current === 0 ? `<h4>Next walk</h4><ul><li>Sketch the lighthouse at ${link(1)}.</li><li>Compare the ${link(2)} with my ${link(3)}.</li><li>Listen for terns and add to ${link(4)}.</li></ul>` : `<h4>Related notes</h4><div class="refs">${note.links.map(link).join("")}</div>`}</div></article>
        <aside><button class="mini-title" data-mode="graph">${icon("Network")} Local graph</button>${graph()}<h4>Linked notes</h4>${note.links.map((i) => `<button data-note="${i}">${icon("FileText")} ${notes[i].title}</button>`).join("")}</aside></div>`;
    } else if (mode === "graph") {
      pane.innerHTML = `<div class="big-map">${graph()}</div>`;
    } else if (mode === "chat") {
      pane.innerHTML = `<div class="conversation"><div class="ask">${note.ask}</div><div class="from"><i class="orb"></i> Scout <span>Example reply</span></div><p>${note.reply}</p><div class="source">${icon("FileText")} ${link(current)}</div><button class="button tint" data-next>Next example</button></div>`;
    } else {
      pane.innerHTML = `<div class="cards"><div class="card"><div class="card-count">${icon("GraduationCap")} Card ${current + 1} of ${notes.length}</div><h3>${note.question}</h3>${flipped ? `<p>${note.answer}</p><button class="button primary" data-next>Next card</button>` : '<button class="button primary" data-show>Show answer</button>'}</div></div>`;
    }
    if (focus) {
      const target = pane.querySelector(
        "[data-next], [data-show], h3, .node.selected",
      );
      if (target) {
        if (target.tagName === "H3") target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }
  }
  function setMode(m, bringIntoView = false) {
    mode = m;
    flipped = false;
    draw(false);
    if (bringIntoView) $("#tour").scrollIntoView({ block: "start" });
  }
  $("#tour").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.mode) {
      const inPane = pane.contains(b);
      setMode(b.dataset.mode);
      if (inPane)
        $('#modes [aria-pressed="true"]').focus({ preventScroll: true });
    } else if (b.dataset.note !== undefined) {
      current = Number(b.dataset.note);
      mode = "notes";
      flipped = false;
      draw(true);
    } else if (b.hasAttribute("data-show")) {
      flipped = true;
      draw(true);
    } else if (b.hasAttribute("data-next")) {
      current = (current + 1) % notes.length;
      flipped = false;
      draw(true);
    }
  });
  function fromUrl() {
    const m = location.hash.slice(1);
    if (Object.hasOwn(captions, m)) setMode(m, true);
  }
  draw(false);
  fromUrl();
  window.addEventListener("hashchange", fromUrl);
  const rules = $$("[data-rule]");
  function feedback() {
    let count = 0;
    for (const button of rules) {
      const on = button.getAttribute("aria-pressed") === "true";
      button.querySelector("span")?.remove();
      button.insertAdjacentHTML(
        "beforeend",
        `<span>${icon(on ? "Eye" : "EyeOff")} ${on ? "Allowed" : "Excluded"}</span>`,
      );
      if (on) count++;
    }
    $("#feedback").textContent =
      count === 0
        ? "Scout can’t read any of these groups."
        : count === 3
          ? "Scout can read all three groups."
          : "Scout can read " + count + " of 3 groups.";
  }
  for (const button of rules)
    button.addEventListener("click", () => {
      button.setAttribute(
        "aria-pressed",
        String(button.getAttribute("aria-pressed") !== "true"),
      );
      feedback();
    });
  feedback();
}
