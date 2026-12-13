// Fictional project notebook. Keep titles unique so short wikilinks resolve.
export function projectNotes() {
  const out = {};
  const project = "Projects/Harbour Atlas/";
  function put(folder, title, day, body, tags = "atlas") {
    const path =
      (folder === "Engineering"
        ? "Engineering/"
        : project + (folder ? folder + "/" : "")) +
      title +
      ".md";
    if (path in out) throw new Error("Duplicate project note " + path);
    out[path] = `---
created: 2026-${day}
project: Harbour Atlas
tags: [${tags}]
---

${body.trim()}
`;
  }
  const plan = (name, day, body) => put("", name, day, body);
  const meet = (name, day, body) =>
    put("Meetings", name, day, body, "atlas, meeting");
  const decision = (name, day, body) =>
    put("Decisions", name, day, body, "atlas, decision");
  const test = (name, day, body) =>
    put("Trials", name, day, body, "atlas, fieldwork");
  const tech = (name, day, body) =>
    put("Engineering", name, day, body, "atlas, engineering");
  const issue = (name, day, body) =>
    put("Issues", name, day, body, "atlas, bug");
  plan(
    "Harbour Atlas",
    "01-11",
    `[[Home]] / [[Newcastle]]

A pocket map for walking around the harbour without a signal. Open it at home, put the phone in flight mode, then go out and see what breaks.

## December
The first neighbourhood pack is out with twelve testers. Start at [[December pilot]] or read [[What the pilot taught us]].

- [[Atlas roadmap]] and [[Open questions for January]]
- [[Field map checklist]] · [[Field journal]]
- [[Atlas technical index]] · [[Atlas decision log]]
- [[Map credits]] · [[Pack release checklist]]

Mina has the little red Android phone. I have the cracked iPhone.`,
  );
  plan(
    "Atlas roadmap",
    "01-12",
    `- [x] Draw the waterfront from a local file
- [x] Get a first usable pack onto Mina’s phone
- [x] Run the [[Foreshore walk test]]
- [x] Try the [[November dress rehearsal]]
- [ ] Decide whether to expand beyond the inner city

I keep adding a ferry timetable to this list and crossing it off. The map ought to be useful a year after the last update. See [[Atlas scope]].`,
  );
  plan(
    "Atlas scope",
    "01-19",
    `The first walk starts at the interchange and ends at the baths. Somewhere along the way you should be able to find shade, a toilet, a drinking fountain and the way back to a tram stop.

No timetables. No logins. No promises about whether a gate is open today.

Related work in [[Public amenities layer]] and [[Boundary workshop]].`,
  );
  plan(
    "Atlas technical index",
    "02-02",
    `## From source to screen

1. [[Source snapshot]] → [[Clipping a neighbourhood]] → [[Tile build ledger]]
2. [[Archive directory]] → [[Range reads]] → [[Tile lifetime]]
3. [[Street label collisions]] → [[Ink and paper palette]] → [[Map credits]]

For common failures start with [[Map failure notebook]]. For a design rationale see [[Atlas decision log]].`,
  );
  plan(
    "Atlas decision log",
    "02-10",
    `| Decision | State |
| --- | --- |
| [[ADR 01 Single archive]] | Accepted |
| [[ADR 02 Local search index]] | Accepted |
| [[ADR 03 Manual location]] | Revisit after pilot |
| [[ADR 04 Pack replacement]] | Accepted |
| [[ADR 05 Quiet diagnostics]] | Accepted |

Put changes in a new note. Keep the original reasoning, even when it turns out to be wrong.`,
  );
  plan(
    "Field map checklist",
    "03-14",
    `Before leaving, put the phone in flight mode and close the tab. Reopen it from the home screen. A map that survives a refresh can still fail this test.

- [ ] Pan two streets beyond the starting point
- [ ] Search for a place with an apostrophe
- [ ] Check a small label in full sun
- [ ] Find the edge of the download

Record device, pack date and one screenshot in [[Field journal]]. See [[Cold launch matrix]].`,
  );
  plan(
    "Map credits",
    "03-21",
    `Base map data © OpenStreetMap contributors. [Copyright and licence](https://www.openstreetmap.org/copyright).

Keep the credit on the map even offline. Bundle the date of the [[Source snapshot]] with the pack. Manual observations go into a separate table so we can trace them back to the original walk.

- [ ] Check the credits in landscape on the little phone`,
  );
  plan(
    "December pilot",
    "12-01",
    `Twelve volunteers, two weeks, one map. Each person gets the same pack and a folded card with [[First walk instructions]]. Ask them to write down the first time they reach for another app.

We’ll compare the answers in [[Pilot debrief]]. Device issues go to [[Map failure notebook]].`,
  );
  plan(
    "First walk instructions",
    "11-19",
    `Pick a place you know well. Open the map there, tap **Save area**, and wait until the date shows up under the area name.

Later, try to find a place to sit near the water. If the map gets in the way, make a note of the nearest street and what you expected to see.

Drafted during [[Kitchen table copy review]] for the [[December pilot]].`,
  );
  plan(
    "What the pilot taught us",
    "12-12",
    `Nine people kept the map installed. Four used the public toilet icons. Two thought the pale water outside the download meant the tide was out.

The most useful part of [[Pilot debrief]] was watching people point at the screen. Everyone could describe the problem once the phone was in front of them.

Next up is [[Download edge treatment]]. Add this to [[Weekly review]].`,
  );
  plan(
    "Open questions for January",
    "12-13",
    `1. Do we need another neighbourhood or a better way to see the current boundary?
2. Who will check the [[Public amenities layer]] after the holidays?
3. Can we borrow an older tablet for [[Cold launch matrix]]?

See [[What the pilot taught us]]. Leave the next release date blank for now.`,
  );
  meet(
    "First map sketch",
    "01-11",
    `Mina brought tracing paper. We drew the walk twice, once with every street and once with only the places where a stranger might turn. The second version took a minute and made far more sense.

I took the street network. Mina took the symbols. Our first shared page is [[Harbour Atlas]].`,
  );
  meet(
    "Boundary workshop",
    "01-25",
    `We laid the print on the floor and marked every place where a walk could plausibly start. Our first rectangle cut off the interchange by half a block.

**Agreed** Include the approaches to major stops. Leave enough space for street names to finish. Capture the exact margin in [[Clipping a neighbourhood]].

See [[First map sketch]].`,
  );
  meet(
    "February pairing session",
    "02-17",
    `The old prototype makes hundreds of tiny requests on first open. Mina’s phone spent longer showing the spinner than drawing the streets.

We tried a single file with an index at the front. First result in [[Range reads]]. I wrote up [[ADR 01 Single archive]] on the train home.`,
  );
  meet(
    "Bench review at Civic",
    "04-12",
    `Two coffees, one flat battery. Mina read out the place names while I tapped each one. The labels shifted enough between zoom levels that I kept touching the wrong café.

- [x] File [[Jumping street names]]
- [ ] Try the same test with larger system text

The diagonal hatching in [[Ink and paper palette]] worked well outside.`,
  );
  meet(
    "Search planning",
    "05-02",
    `People said “the baths”, “ocean baths” and “Newcastle baths” for the same place. Searching more fields won’t fix names absent from the data.

We’ll curate a short alias list under [[Place name folding]]. Keep it in the pack per [[ADR 02 Local search index]].`,
  );
  meet(
    "Winter map review",
    "06-27",
    `We kept the ferry landing symbol and removed the animated boat. The moving icon made it look like live tracking. This matches [[Atlas scope]].

The next test should start on the other side of the harbour. See [[Stockton ferry notebook]].`,
  );
  meet(
    "Storage triage",
    "08-09",
    `Reproduced [[Half-installed pack]] by closing the lid just after the progress bar reached 100%. The byte count was correct and the directory was still missing.

Sam suggested naming the pack by digest. I’ll test that idea against [[Pack integrity checks]] before we change the installer.`,
  );
  meet(
    "Kitchen table copy review",
    "10-18",
    `We read the install screen aloud. “Pre-fetch tiles” sounded like a dog trick. “Save area” won easily.

Mina will rewrite [[First walk instructions]]. I’ll add a date to the saved area under [[Pack replacement states]].`,
  );
  meet(
    "Pilot debrief",
    "12-11",
    `Collected ten cards and two voice notes from [[December pilot]]. Most questions were about places outside the saved area. The small phone had one failed launch after a week away.

- [x] Summarise in [[What the pilot taught us]]
- [ ] Follow up on [[Missing pack after a week]]
- [ ] Sketch a gentler [[Download edge treatment]]`,
  );
  decision(
    "ADR 01 Single archive",
    "02-18",
    `**Accepted** · [[February pairing session]]

Ship a directory and compressed tiles together. One file gives us a single download to resume, verify and remove. A small edit will require a complete replacement, which is acceptable while the region fits in [[Pack size budget]].

Prototype notes in [[Archive directory]].`,
  );
  decision(
    "ADR 02 Local search index",
    "05-04",
    `**Accepted**

Search saved place names on the device. A remote suggestion endpoint would leave a conspicuous hole in the flight-mode test.

Build the index at pack creation. This limits results to the pack boundary and means spelling corrections wait for the next edition. See [[Search planning]] and [[Prefix ranking]].`,
  );
  decision(
    "ADR 03 Manual location",
    "06-11",
    `**Provisional**

Open at the last centre. Offer a dedicated button to locate the walker once. Stop following as soon as they pan. We can test continuous tracking later if people miss it.

The worst failure is the map snapping back while someone is trying to show a friend a distant street. Reproduction in [[Pan versus location]].`,
  );
  decision(
    "ADR 04 Pack replacement",
    "08-12",
    `**Accepted** after [[Storage triage]]

Write the incoming pack under a new name. Verify it, open its directory and read one known tile. Switch the active pointer in a transaction. Only then remove the older file.

Costs roughly twice the free space during an update. See [[Pack replacement states]].`,
  );
  decision(
    "ADR 05 Quiet diagnostics",
    "09-06",
    `**Accepted**

Keep the last thirty events in memory. Let a tester copy them from the help screen. Exclude coordinates, search terms and device names.

This makes intermittent failures harder to investigate. The alternative would collect a detailed trail during a simple walk. Example fields in [[Diagnostic events]].`,
  );
  tech(
    "Source snapshot",
    "01-30",
    `Save the extract date, extent, checksum and transformation revision together. The source filename alone isn’t enough. I once rebuilt two “newcastle” files a fortnight apart and wondered why the same path existed in only one.

Next step is [[Clipping a neighbourhood]]. Remember [[Map credits]].`,
  );
  tech(
    "Clipping a neighbourhood",
    "02-01",
    `Cut features to a buffered boundary and draw the visible outline separately. A polygon clipped too early loses the neighbouring geometry needed to join the pavement at a tile edge.

Try a two-street margin around the area from [[Boundary workshop]]. The edge cases are in [[Tile seam fixture]].`,
  );
  tech(
    "Archive directory",
    "02-17",
    `Header fields in reading order

| Field | Purpose |
| --- | --- |
| Magic | Reject a non-map file immediately |
| Version | Pick the decoder |
| Directory length | Bound the first read |
| Digest | Identify the source edition |

Each entry stores a tile key, byte offset and compressed length. Exercise empty tiles in [[Range reads]]. Related decision in [[ADR 01 Single archive]].`,
  );
  tech(
    "Range reads",
    "02-17",
    `The archive stores a starting offset and length. A byte range ends at offset + length − 1. For offset 120 and length 8, the last byte is 127.

We caught the off-by-one by placing two small tiles back to back in [[Tile seam fixture]]. Skip the read entirely for length zero.`,
  );
  tech(
    "Tile build ledger",
    "02-25",
    `| Build | Change | MiB |
| --- | --- | ---: |
| 04 | Raw names and paths | 37.4 |
| 05 | Removed unused addresses | 26.8 |
| 06 | Added amenity names | 27.1 |

Keep the last two successful builds so a regression has a known starting point. Compare [[Pack size budget]] with [[Source snapshot]].`,
  );
  tech(
    "Pack size budget",
    "03-03",
    `Target 32 MiB for the first district. Reserve 3 MiB for the search index and 1 MiB for fonts and symbols. That leaves 28 MiB for geometry.

At 27.1 MiB the latest entry in [[Tile build ledger]] has very little room left. Check peak usage against [[ADR 04 Pack replacement]].`,
  );
  tech(
    "Tile lifetime",
    "03-05",
    `A tile can be queued, decoding, visible or cold. Scrolling drops queued work first. A decoded tile moves to the cold list when its last visible neighbour leaves the screen.

A late result needs both a tile key and the current pack digest. Otherwise an old street can appear in a new map. See [[Stale tile after update]].`,
  );
  tech(
    "Street label collisions",
    "04-14",
    `Score candidate labels by road class, length of visible path and whether the label was present in the previous frame. Keep a small bonus for incumbents.

Tie-break on stable feature ID. Iterating in download order caused [[Jumping street names]]. Add a slow diagonal pan to [[Tile seam fixture]].`,
  );
  tech(
    "Ink and paper palette",
    "03-25",
    `| Layer | Day | Night |
| --- | --- | --- |
| Paper | #f3f0e8 | #202527 |
| Water | #c3dde3 | #193b45 |
| Ink | #293633 | #d7e1dd |

The path dashes survived the [[Bench review at Civic]]. The pale boundary still disappears against the sea. Revisit with [[Download edge treatment]].`,
  );
  tech(
    "Place name folding",
    "05-07",
    `Keep the display spelling intact. Build a separate key with case folding, collapsed spaces and consistent apostrophes. Add aliases for names people actually used during [[Search planning]].

Test both “King’s” and “Kings”. Searching for just “the” should stay cheap. See [[Prefix ranking]].`,
  );
  tech(
    "Prefix ranking",
    "05-16",
    `Sort exact names before word prefixes, then aliases. Use distance to the centre of the current viewport only to break ties. A person browsing Stockton should get Stockton results even if they’re sitting in the city.

- [ ] Add a case for repeated street names across suburbs

Background in [[ADR 02 Local search index]].`,
  );
  tech(
    "Public amenities layer",
    "06-01",
    `Each observation needs a label, a category, a source and a date. Draw fountains and toilets first. Put benches behind the next zoom step because the waterfront has dozens.

A blank opening-hours field means unknown. See [[Atlas scope]] and [[Foreshore walk test]].`,
  );
  tech(
    "Pack integrity checks",
    "08-10",
    `Read the full digest before opening the archive. Validate every directory length against the remaining bytes. Reject an entry that begins inside the header.

Test a file cut short by one byte, then one truncated halfway through the index. Both should leave the last good map visible under [[ADR 04 Pack replacement]].`,
  );
  tech(
    "Pack replacement states",
    "08-15",
    `**Downloading → Checking → Ready**

Only Ready changes the date displayed under the map title. During a retry, keep the old edition available and show how much space the incoming file needs.

A failed check returns to the previous edition. Regression case in [[Half-installed pack]].`,
  );
  tech(
    "Diagnostic events",
    "09-07",
    `A useful report from the test phone

~~~text
+000ms  launch      revision=18
+042ms  pack-open   edition=06
+087ms  index-read  result=ok
+132ms  tile-draw   count=9
~~~

All offsets are relative to opening the map. Keep the export short enough to paste into one message. See [[ADR 05 Quiet diagnostics]].`,
  );
  tech(
    "Download edge treatment",
    "12-12",
    `Try a paper-coloured wash over the unsaved region, then a thin dashed boundary and a small “Outside saved area” caption. Keep the shoreline visible enough to orient the walker.

Compare against [[Ink and paper palette]] on a sunny day. This came directly from [[Pilot debrief]].`,
  );
  test(
    "Tile seam fixture",
    "02-23",
    `The tiny fixture contains two adjacent tiles, one long street, a path that doubles back and a building spanning the join. Move the boundary through the centre of the screen in ten slow steps.

Watch for a gap in the path and duplicate labels. Notes in [[Range reads]] and [[Street label collisions]].`,
  );
  test(
    "Foreshore walk test",
    "03-28",
    `Started in shade with a warm cache. The map looked fine until I came out onto the path and lost every pale grey label. I could still read the street names.

Next time start in full sun. Try the new [[Public amenities layer]] against the same stretch. Copied a sketch to [[Field journal]].`,
  );
  test(
    "Stockton ferry notebook",
    "07-05",
    `The boat made a good moving bench. With location turned off I could explore both shores while the map stayed still. With it on, a late position fix pulled the view back across the harbour.

Logged [[Pan versus location]]. Bring a second phone for the return trip.`,
  );
  test(
    "Cold launch matrix",
    "09-26",
    `| Device | Saved tab | Home screen | Fresh start offline |
| --- | --- | --- | --- |
| Red Android | pass | pass | pass |
| Cracked iPhone | pass | pass | retry |
| Old tablet | pending | pending | pending |

Run the [[Field map checklist]] again after seven days. Include [[Diagnostic events]] with any failure.`,
  );
  test(
    "November dress rehearsal",
    "11-22",
    `Four of us tried the instructions without talking. Two people waited for a confirmation sound. One had the phone muted. The date under the saved area was the only cue everybody noticed.

- [x] Add a short completion message
- [x] Print the [[First walk instructions]]
- [ ] Repeat [[Cold launch matrix]] after a week`,
  );
  test(
    "Pack release checklist",
    "11-30",
    `- [x] Record the [[Source snapshot]] and digest
- [x] Confirm geometry still fits [[Pack size budget]]
- [x] Inspect labels along the tile seam
- [x] Verify [[Map credits]] offline
- [x] Interrupt a replacement before commit
- [x] Copy the final edition to both test devices

Released edition 06 for the [[December pilot]].`,
  );
  issue(
    "Map failure notebook",
    "04-13",
    `## Open
- [[Missing pack after a week]]

## Fixed and worth retesting
- [[Jumping street names]]
- [[Pan versus location]]
- [[Half-installed pack]]
- [[Stale tile after update]]

Include the pack edition and whether the device was in flight mode. See [[Diagnostic events]].`,
  );
  issue(
    "Jumping street names",
    "04-12",
    `**Fixed in build 08.** Two street labels had equal priority. The first tile to finish decoding won, which changed on every pan.

The fix in [[Street label collisions]] holds the earlier label until its anchor leaves the viewport. Original observation in [[Bench review at Civic]].`,
  );
  issue(
    "Pan versus location",
    "07-05",
    `Tap locate, immediately pan away, then wait for the position response. The old handler centred the map regardless of the gesture.

Fixed by recording the camera revision with the request and ignoring a stale response. Recheck on the next [[Stockton ferry notebook]] outing. Decision in [[ADR 03 Manual location]].`,
  );
  issue(
    "Half-installed pack",
    "08-08",
    `A full progress bar and a blank map after restart. The directory write was still queued when the app closed.

Resolved with [[Pack replacement states]]. To reproduce on the previous build, close it during Checking, then reopen offline. Keep a copy of the old pack for [[Storage triage]].`,
  );
  issue(
    "Stale tile after update",
    "08-24",
    `One old block appeared between two corrected streets after installing edition 05. The decoder finished a job queued against edition 04.

The queue now checks the active digest before displaying a result. See [[Tile lifetime]] and [[Pack integrity checks]].`,
  );
  issue(
    "Missing pack after a week",
    "12-10",
    `**Open.** A tester saw Save area again after leaving the app untouched for eight days. We don’t know whether the browser reclaimed storage or they opened a different copy.

- [ ] Check the launch shortcut
- [ ] Compare the pack identifier with [[Diagnostic events]]
- [ ] Repeat the idle period on the spare phone

Raised during the [[December pilot]].`,
  );
  return out;
}
