import { extraNotes } from "./sample-content.mjs";
import { projectNotes } from "./sample-projects.mjs";

// A repeatable fictional year. Dates and measurements do not depend on the system clock.
export function harbour() {
  const v = { ...extraNotes(), ...projectNotes() };
  let seed = 20261212;
  const random = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((n * seed) / 4294967296);
  };
  const pick = (a) => a[random(a.length)];
  const link = (x) => "[[" + x + "]]";
  const group = (folder) =>
    Object.keys(v)
      .filter((p) => p.startsWith(folder + "/") && p.endsWith(".md"))
      .map((p) => p.split("/").at(-1).slice(0, -3));
  const work = group("Engineering").concat(group("Projects")),
    life = ["Personal", "Kitchen", "Climbing", "Learning"].flatMap(group);
  const areas = [
    ["Waratah", "station footbridge", "brick retaining wall", "rail cutting"],
    ["Mayfield", "shop awnings", "painted shutters", "industrial skyline"],
    ["Islington", "creek bend", "timber cottages", "cycleway"],
    ["Tighes Hill", "footbridge", "mangroves", "warehouse roofs"],
    ["Maryville", "canal path", "boat ramps", "weatherboard row"],
    ["Wickham", "rail interchange", "old sheds", "marina"],
    ["Carrington", "swing bridge", "grain terminal", "workers’ terraces"],
    ["Newcastle West", "tram stop", "old stores", "rail corridor"],
    ["Honeysuckle", "wharf edge", "cranes", "waterside path"],
    ["Civic", "theatre frontage", "fountain", "library steps"],
    ["The Hill", "steep lanes", "terrace roofs", "lookout"],
    ["Newcastle East", "ocean baths", "breakwall", "old brickwork"],
    ["Stockton", "ferry landing", "dunes", "river wall"],
    ["Bar Beach", "cliff face", "bowling green", "beach steps"],
    ["Merewether", "rock pools", "headland", "surf club"],
    ["The Junction", "lane entrances", "shopfronts", "bus stops"],
    ["Cooks Hill", "fig trees", "galleries", "verandahs"],
    ["Hamilton", "level crossing", "café strip", "rear lanes"],
    ["Broadmeadow", "stadium lights", "rail yards", "showground"],
    ["Adamstown", "velodrome", "rail trail", "shopping strip"],
    ["Kotara", "footpaths", "creek crossing", "sandstone edge"],
    ["New Lambton", "village centre", "playing fields", "ridge"],
    ["Lambton", "park gates", "rotunda", "old pool"],
    ["Jesmond", "shared path", "bush edge", "footbridge"],
    ["Callaghan", "wetlands", "campus paths", "courtyards"],
    ["Shortland", "reed beds", "boardwalk", "paperbarks"],
    ["Wallsend", "brick shops", "creek channel", "old tram route"],
    ["Birmingham Gardens", "back fences", "drainage reserve", "garden sheds"],
    ["Georgetown", "corner shops", "park boundaries", "lane network"],
    ["Hamilton North", "goods sheds", "loading bays", "rail embankment"],
    ["Fern Bay", "coastal scrub", "dune tracks", "sandy verge"],
    ["Redhead", "bluff", "lagoon", "beach access"],
    ["Dudley", "coastal trail", "clifftop", "gully"],
    ["Glenrock", "lagoon", "rainforest", "trail junction"],
    ["Whitebridge", "rail tunnel", "cutting", "gravel track"],
    ["Charlestown", "pedestrian deck", "bus interchange", "ridgeline"],
  ];
  const lenses = [
    [
      "Wayfinding",
      "Which landmark survives when the street names disappear?",
      "Keep one silhouette in the overview and let the minor signs appear later.",
      "Try a route from the other direction.",
    ],
    [
      "Shade",
      "Where would I stop to sketch on a hot afternoon?",
      "Mark the tree cover separately from roof shadows.",
      "Compare a winter pass with a summer pass.",
    ],
    [
      "Materials",
      "Where does the texture change?",
      "Start the hatch at the change of surface. Keep the colour constant.",
      "Make a two-colour print.",
    ],
    [
      "Access",
      "Where does the line on the map stop making sense on foot?",
      "The aerial outline alone is ambiguous here. Record the ground connection separately.",
      "Check the join in the walking layer.",
    ],
    [
      "Sound",
      "What can I hear before it comes into view?",
      "A sound carries further than the visible edge. A hard boundary feels misleading.",
      "Listen again away from peak hour.",
    ],
    [
      "Lettering",
      "Which place name should get priority?",
      "The shorter label works better on a small screen. Keep the long form for search.",
      "Compare at two type sizes.",
    ],
    [
      "Night light",
      "Which details remain visible after dark?",
      "Use a dark background and draw only the edges that catch the light.",
      "Try the dim screen preset.",
    ],
    [
      "Drainage",
      "Where would water collect after rain?",
      "Breaks in the kerb make more sense in section than in plan.",
      "Trace the low points in pencil.",
    ],
    [
      "Colour",
      "Which two colours identify this block?",
      "Sample a midtone as well as the most obvious highlight.",
      "Print the swatches in greyscale.",
    ],
    [
      "Movement",
      "What crosses the frame in five minutes?",
      "One busy crossing can hide the quieter path behind it.",
      "Repeat the count on a Sunday.",
    ],
    [
      "Edges",
      "What separates public space from the next block?",
      "Use a broken line where the boundary can only be inferred.",
      "Compare both sides of the street.",
    ],
    [
      "Scale study",
      "How much detail belongs at neighbourhood scale?",
      "Replace the small outlines with one shape and keep the gaps that help orientation.",
      "Review at phone width.",
    ],
  ];
  const day = (i) =>
    new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const list = (a) => a.map((x) => "- " + link(x)).join("\n");
  const byDate = {},
    observations = [];
  const skies = [
    "overcast",
    "thin cloud",
    "flat light",
    "clear",
    "sea mist",
    "light rain",
    "bright sun",
  ];
  const media = [
    "soft pencil",
    "blue wash",
    "ink pen",
    "phone photo",
    "voice memo",
    "contour drawing",
    "two-minute thumbnail",
  ];
  const colours = [
    "oxide red",
    "sand",
    "bottle green",
    "blue grey",
    "deep teal",
    "chalk",
    "rust",
    "slate",
    "warm grey",
  ];
  const sounds = [
    "a reversing truck",
    "lorikeets",
    "traffic behind the buildings",
    "a passing train",
    "footsteps",
    "wind through the trees",
    "a dog barking",
  ];
  const entry = (name, j) => name + " — " + lenses[j][0].toLowerCase();
  for (const [i, [name, ...features]] of areas.entries()) {
    const studies = [];
    for (const [j, [lens, question, idea, next]] of lenses.entries()) {
      const n = (i * 17 + j * 29) % 343,
        date = day(n),
        feature = features[(i + j) % 3],
        key = entry(name, j);
      const status = pick([
        "indexed",
        "indexed",
        "sketched",
        "revisit",
        "ready",
      ]);
      (byDate[date] ??= []).push(key);
      studies.push(key);
      observations.push(key);
      const palette =
        pick(colours.slice(0, 4)) + " and " + pick(colours.slice(4));
      const detail = [
        "I could still pick out the " +
          feature +
          " from " +
          (40 + random(25) * 10) +
          " m away. The rest merged into the background.",
        "The most useful patch of shade was " +
          (2 + random(8)) +
          " paces across. Drew the outline beside the " +
          feature +
          ".",
        "Three small studies of the " +
          feature +
          " in " +
          palette +
          ". The middle one reads best.",
        "Counted " +
          (1 + random(5)) +
          " changes of direction near the " +
          feature +
          ". I missed the second on my first sketch.",
        "The strongest sound near the " +
          feature +
          " was " +
          pick(sounds) +
          ". Recorded " +
          (20 + random(65)) +
          " seconds.",
        "Tried placing “" +
          name +
          "” over the " +
          feature +
          ". A " +
          (10 + random(5)) +
          " px label was the first size that held up.",
        "Kept " +
          (2 + random(6)) +
          " pools of light around the " +
          feature +
          " and left the rest as negative space.",
        "Followed the fall of the ground for about " +
          (12 + random(60)) +
          " m beside the " +
          feature +
          ". The last stretch is a guess.",
        "Palette beside the " +
          feature +
          ": " +
          palette +
          ". The shadows cooled as I drew.",
        "Five minutes by the " +
          feature +
          " — " +
          random(26) +
          " people walking, " +
          random(10) +
          " bikes. Too short for a typical count.",
        "I drew the " +
          feature +
          " as " +
          (2 + random(5)) +
          " separate segments. The joins are easier to see from an angle.",
        "Reduced the " +
          feature +
          " to " +
          (3 + random(7)) +
          " shapes at 1:" +
          (1 + random(6)) +
          "000. One fewer and I lose the outline.",
      ][j];
      v["Fieldwork/" + name + "/" + key + ".md"] =
        "---\ntype: observation\nplace: " +
        name +
        "\nlens: " +
        lens +
        "\ndate: " +
        date +
        "\nstatus: " +
        status +
        "\ntags: [fieldwork, atlas/" +
        lens.toLowerCase().replaceAll(" ", "-") +
        "]\n---\n" +
        link(name) +
        " · " +
        link(date) +
        " · " +
        link(lens + " studies") +
        "\n\n" +
        pick(media) +
        " / " +
        pick(skies) +
        " / " +
        (j === 6 ? 20 : 7 + random(10)) +
        ":" +
        String(random(60)).padStart(2, "0") +
        "\n\n" +
        detail +
        "\n\n" +
        pick([
          idea,
          "Compare with " +
            link(entry(areas[(i + 1) % areas.length][0], j)) +
            ".",
          question,
        ]) +
        "\n\n- [" +
        (status === "indexed" ? "x" : " ") +
        "] " +
        next +
        "\n";
    }
    v["Places/" + name + ".md"] =
      "---\ntype: place\nregion: Hunter\n---\n[[Newcastle]] / [[Field journal]]\n\nSketch anchors for this sheet are the " +
      features.join(", ") +
      ". Pair with " +
      link(areas[(i + 1) % areas.length][0]) +
      " for the next spread.\n\n## Field cards\n" +
      list(studies);
  }
  for (const [j, [lens, q]] of lenses.entries())
    v["Fieldwork/Methods/" + lens + " studies.md"] =
      q +
      "\n\n[[Field journal]] · [[Harbour Atlas]]\n\n" +
      list(areas.map(([name]) => entry(name, j)));
  const weeks = [];
  const tasks = [
    "revisit the notes on",
    "check the links from",
    "write up the loose ends in",
    "make a small diagram for",
    "pull one example out of",
    "finish the draft of",
    "send Mae a question about",
    "test the assumptions in",
  ];
  const actions = [
    "I went back to",
    "I finally untangled",
    "The walk gave me an idea for",
    "Shared a rough version of",
    "Spent the first hour on",
    "Made a pencil diagram for",
    "Moved the open questions into",
    "Got distracted by",
    "Left a short voice note about",
    "Made a second pass over",
  ];
  const endings = [
    "One more pass in daylight before I commit to this.",
    "I want to see how this reads on a small screen.",
    "I was trying to answer two different questions at once.",
    "The useful bit was the example at the end.",
    "I think this can wait until the weekend.",
    "Worth keeping the failed attempt around too.",
    "I need a better name for this.",
    "A quiet hour after dinner was enough.",
    "The next step is smaller than I thought.",
    "I should bring this up on Friday.",
  ];
  for (let w = 0; w < 49; w++) {
    const key = "Week of " + day(w * 7),
      focus = pick(work),
      off = pick(life),
      dates = [];
    weeks.push(key);
    for (let j = 0; j < 7; j++) {
      const n = w * 7 + j,
        date = day(n),
        walk = byDate[date] || [],
        a = pick(work),
        b = pick(life);
      dates.push(date);
      const bits = [
        pick(actions) + " " + link(j % 3 ? a : b) + ". " + pick(endings),
      ];
      if (walk.length) bits.push("## Out with the notebook\n" + list(walk));
      if (random(4))
        bits.push(
          "## Later\n- [" +
            (random(3) ? "x" : " ") +
            "] " +
            pick(tasks) +
            " " +
            link(j % 3 ? b : focus) +
            "\n- [" +
            (random(2) ? "x" : " ") +
            "] " +
            pick([
              "Back up the field cards",
              "Sort the photos",
              "Wash the lunch containers",
              "Charge the lights",
              "Water the herbs",
              "Clean the coffee grinder",
              "Return the library books",
              "Fix the squeak in the chair",
              "Scan the pencil pages",
            ]),
        );
      if (!random(3))
        bits.push(
          "Evening ride · " +
            (4 + random(22)) +
            "." +
            random(10) +
            " km · " +
            pick(skies) +
            ". Stopped in " +
            link(pick(areas)[0]) +
            ".",
        );
      v["Daily/" + date.slice(0, 7) + "/" + date + ".md"] =
        "---\ndate: " +
        date +
        "\ntype: journal\n---\n" +
        link(key) +
        " · " +
        (n ? link(day(n - 1)) + " ← " : "") +
        new Date(date).toLocaleDateString("en-AU", {
          weekday: "long",
          timeZone: "UTC",
        }) +
        (n < 342 ? " → " + link(day(n + 1)) : "") +
        "\n\n" +
        bits.join("\n\n");
    }
    v["Reviews/" + key + ".md"] =
      "---\ntype: review\nweek: " +
      (w + 1) +
      "\n---\n[[Weekly review]]\n\n## Keep moving\n" +
      link(focus) +
      " — " +
      pick(endings) +
      "\n\n## Away from the screen\n" +
      link(off) +
      "\n\n## Pages\n" +
      list(dates) +
      "\n\n- [ ] " +
      pick(tasks) +
      " " +
      link(pick(work));
  }
  v["Home.md"] =
    "---\ntags: [index]\n---\n# Harbour notebook\n\nA year of mapping Newcastle on foot, building [[Harbour Atlas]] and keeping track of life between walks.\n\n## On the desk\n- [[Field journal]] · sketchbooks, observations and a [[Field index.base|sortable catalogue]]\n- [[Newcastle]] · the neighbourhood sheets\n- [[Atlas desk.canvas|Atlas desk]] · a visual plan for the next edition\n- [[Weekly review]] · the working diary\n- [[Reading list]] · books and loose threads\n\n## Pick up where I left off\n" +
    list(weeks.slice(-3).reverse()) +
    "\n\n> [!info] Sample vault\n> This is a fictional notebook. Field records and measurements are simulated. Edits stay in this sample until you export them.";
  v["Newcastle.md"] =
    "[[Home]] · [[Harbour Atlas]]\n\n## Neighbourhood sheets\n" +
    list(areas.map((a) => a[0]));
  v["Field journal.md"] =
    "[[Home]] / [[Newcastle]]\n\nBrowse the [[Field index.base|catalogue]] by place and status, or follow a single question across all 36 sheets.\n\n" +
    list(lenses.map((l) => l[0] + " studies"));
  v["Weekly review.md"] =
    "[[Home]]\n\nSunday ritual — check the loose tasks, file the drawings, and choose one thing to leave out next week.\n\n" +
    list(weeks.reverse());
  v["Reading list.md"] =
    "[[Home]]\n\n## Return to these\n" +
    list([...new Set([...life, ...work].filter((x, i) => i % 4 === 0))]);
  v["Field index.base"] =
    "filters:\n  and:\n    - 'type == \"observation\"'\nviews:\n  - type: table\n    name: Field cards\n    order: [file.name, place, lens, date, status]\n  - type: cards\n    name: Sketchbook\n    order: [file.name, place, date, status]\n";
  const paths = [
    "Home.md",
    "Field journal.md",
    "Newcastle.md",
    "Places/Waratah.md",
    "Field index.base",
    Object.keys(v).find((k) => k.endsWith("Harbour Atlas.md")),
  ];
  const nodes = paths.map((file, i) => ({
    type: "file",
    file,
    id: "note" + i,
    x: (i % 3) * 450,
    y: Math.floor(i / 3) * 440,
    width: 390,
    height: 350,
  }));
  v["Atlas desk.canvas"] = JSON.stringify(
    {
      nodes,
      edges: [
        [0, 1],
        [1, 2],
        [1, 4],
        [2, 5],
        [0, 3],
      ].map(([a, b], i) => ({
        id: "edge" + i,
        fromNode: "note" + a,
        toNode: "note" + b,
        fromSide: b - a === 1 ? "right" : "bottom",
        toSide: b - a === 1 ? "left" : "top",
      })),
    },
    null,
    2,
  );
  return v;
}
