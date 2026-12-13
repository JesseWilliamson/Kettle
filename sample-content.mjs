// Fictional personal notebooks for the large sample vault.
export function extraNotes() {
  const files = {};
  function note(folder, title, body) {
    files[folder + "/" + title + ".md"] =
      "# " + title + "\n\n" + body.trim() + "\n";
  }
  const personal = (title, body) => note("Personal", title, body);
  const kitchen = (title, body) => note("Kitchen", title, body);
  const climb = (title, body) => note("Climbing", title, body);
  const learn = (title, body) => note("Learning", title, body);

  personal(
    "Days off",
    `The best thing about living in [[Newcastle]] is how much fits between the end of breakfast and the wind picking up.

- **An hour** · [[The creek loop]] or half a roll of film around the station
- **A morning** · Take the ferry and do [[Stockton in winter]]
- **A wet afternoon** · [[Gym notebook]], then make [[Dumplings for the freezer]]

See [[Home]] for the work list. This page is allowed to stay short. #weekend`,
  );
  personal(
    "The creek loop",
    `From Waratah I cut down towards the cycleway and follow the creek as far as the footbridge. On the return leg the old fences make a surprisingly good strip of shade.

Someone painted a tiny blue fish on the back of the sign. Worth revisiting with the 50 mm lens. Add a photo to [[Field journal]] if the paint survives the rain.

**Last lap** · 43 minutes including coffee.`,
  );
  personal(
    "Stockton in winter",
    `We missed the ferry by a minute and spent the wait drawing the cranes. From the other side of the harbour the city seems smaller than it does on my screen.

## Things to take back to the map

The line of trees hides the road in several places. Try a thinner casing on the footpaths in [[Harbour Atlas]]. The ship silhouettes would make a nice cover for [[Small print run]]. #fieldwork`,
  );
  personal(
    "Small print run",
    `Eight pages, one folded sheet. Working title *Across the water*. I have enough pictures from [[Stockton in winter]] and [[The creek loop]] to make a dummy.

- [x] Test the fold on scrap paper
- [ ] Print at actual size with no scaling
- [ ] Check the gutter in the spread with the tugboat
- [ ] Ask at the print shop about recycled stock

Use the blue from [[Ink tests]].`,
  );
  personal(
    "Ink tests",
    `The first proof of [[Small print run]] came out nearly black. The paper drinks up the dark blues.

| Swatch | Result on uncoated paper |
| --- | --- |
| #20354C | Lost the windows |
| #395A73 | Good separation in the trees |
| #56778A | Too pale for small type |

Keep the middle one for the illustrations. Try plain black for captions. See [[Type at small sizes]].`,
  );
  personal(
    "A better Sunday",
    `Write down the three things I keep remembering while doing the dishes. Check the calendar before agreeing to an extra session. Leave a gap after lunch.

The [[Weekly review]] can happen at the kitchen table in the time it takes the onions to brown for [[Red lentils and cumin]]. Last week I spent longer adjusting the template than writing in it.`,
  );
  personal(
    "Repair basket",
    `- [x] Replace the cord on the chalk bag
- [ ] Patch the left pocket on the green shorts
- [ ] Glue the loose endpaper of the [[Gym notebook]]
- [ ] Take the old lamp to the repair café

A little spool of heavy navy thread is in the biscuit tin. The needle that fits it is taped inside the lid. #errands`,
  );
  personal(
    "Listening walk",
    `I walked from the library to the harbour without headphones. The pedestrian crossing, a bus kneeling at the kerb, and a gull all landed on roughly the same note.

> Try a map with only sounds on it.

Start with thirty seconds in each place. Record the time and the wind in [[Field journal]]. Compare with the long quiet stretch on [[The creek loop]].`,
  );
  personal(
    "Dinner on the balcony",
    `Six people if we borrow two chairs. Plan for Saturday after [[Market basket]].

## Menu

[[Charred corn and lime]], a big bowl of [[Cold sesame noodles]], and sliced peaches. Keep a jar of dressing separate for the late arrivals.

The little table wobbles. A folded piece of card fixed it last time. #friends`,
  );
  personal(
    "A shelf by the door",
    `Available width 810 mm. The skirting board sticks out 16 mm and the door handle sweeps through the top left corner.

I want a place for keys, the camera and the yellow notebook. Cut a cardboard outline before buying timber. The bottom shelf could take the [[Repair basket]] if I turn it sideways.`,
  );

  kitchen(
    "Market basket",
    `Saturday mornings, before the gym. Take the blue bag and the small change in the bowl.

- [ ] Limes and coriander for [[Charred corn and lime]]
- [ ] Cabbage for [[Dumplings for the freezer]]
- [ ] Spring onions and cucumbers
- [x] Restock toasted sesame oil

If the peaches smell good from a metre away, get a bag for [[Dinner on the balcony]]. #shopping`,
  );
  kitchen(
    "Charred corn and lime",
    `For four as a side, I use three cobs, a lime, a handful of coriander and a spoonful of butter.

Cut the kernels off over a tea towel so they stay put. Get the pan hot and leave the corn alone until it starts to pop. Toss with the butter and finish with lime zest and juice.

**Next time** · Try the chilli oil from [[Pantry shelf]]. #recipe`,
  );
  kitchen(
    "Cold sesame noodles",
    `## Two bowls

Whisk together two spoons of tahini, one of soy, one of rice vinegar and a little sesame oil. It goes stiff at first. Add cold water a spoonful at a time until it runs off the whisk.

Rinse the cooked noodles, shake them dry and toss with cucumber ribbons and the sauce. Top with [[Crisp shallots]]. A good late dinner after [[Thursday circuits]]. #recipe`,
  );
  kitchen(
    "Crisp shallots",
    `My first batch was perfect for about ten seconds, then went bitter in the pan. Have the sieve and a plate ready before starting. Pull the slices while they're still pale gold.

The leftover shallot oil is excellent on [[Red lentils and cumin]]. Save a spoonful for [[Dumplings for the freezer]].`,
  );
  kitchen(
    "Red lentils and cumin",
    `Brown a sliced onion in oil. Add a teaspoon of cumin and a little grated ginger. Stir in one mug of rinsed red lentils and three mugs of water. Simmer until the lentils collapse, stirring towards the end.

Finish with lemon, salt and [[Crisp shallots]]. Makes three lunches if I remember to pack the third one before sitting down. #recipe #lunch`,
  );
  kitchen(
    "Dumplings for the freezer",
    `The cabbage is the trick. Shred, salt lightly and squeeze it out before mixing with crumbled firm tofu, mushrooms, ginger and spring onions. Cook the filling and let it cool before wrapping.

Last batch made 36. Freeze on a lined tray before bagging or they become one enormous dumpling. Dipping sauce is the same mix as [[Pantry shelf#Black vinegar dip]]. #recipe`,
  );
  kitchen(
    "Pantry shelf",
    `Top shelf is for refills. The little bottles in the front row are the ones I reach for when making [[Cold sesame noodles]].

## Black vinegar dip

Two parts black vinegar, one part light soy, a few drops of chilli oil. Add thin ginger strips if there's a knob left in the drawer.

## Running low

Rice vinegar, white pepper, dried shiitake. Add to [[Market basket]].`,
  );
  kitchen(
    "An empty fridge dinner",
    `The last two eggs, half an onion, frozen peas and a handful of rice made a respectable dinner. Let the onion catch a little at the edges before adding the peas.

The good part was the spoonful of [[Pantry shelf#Black vinegar dip]] over the eggs. Save this for the night before the market. #quick`,
  );
  kitchen(
    "Coffee notebook",
    `Same beans, different mornings. Measuring the water fixed more than changing the grinder.

| Grind | Coffee | Water | Notes |
| --- | ---: | ---: | --- |
| 18 | 15 g | 240 g | Sharp while hot |
| 16 | 15 g | 240 g | Apricot as it cooled |
| 15 | 15 g | 240 g | Dry finish |

Stick with 16. Pack the little hand grinder for [[Stockton in winter]].`,
  );
  kitchen(
    "Lunch rotation",
    `I kept bringing the same sandwich and buying lunch anyway. Three meals I actually look forward to at my desk.

1. [[Cold sesame noodles]] with extra cucumber
2. [[Red lentils and cumin]] with flatbread
3. [[Charred corn and lime]] folded into a black bean salad

Check the calendar during [[A better Sunday]]. Two office days means two lunches.`,
  );

  climb(
    "Gym notebook",
    `Most useful pages this month are [[Quiet feet]], [[Reading a problem]] and [[Video review]]. The grade tells me very little about why I came off.

## Sessions

- [[Thursday circuits]] — a busy evening on the slab
- [[The yellow corner]] — finally found the left foot
- [[Blue volumes]] — one move still missing

I keep a pencil in the spiral binding. #climbing`,
  );
  climb(
    "Quiet feet",
    `At the start of [[Thursday circuits]] I tried to hear each shoe touch the wall. The right one landed softly. The left one scraped twice before I trusted it.

Looking at the foothold until the shoe was settled helped. I had already been looking up at the next handhold in every clip from [[Video review]].`,
  );
  climb(
    "Reading a problem",
    `Before the first go I try to draw a line through the hips. Where does the line turn a corner? Which foot will need to move first?

On [[The yellow corner]] I guessed the high right foot was the key. The video showed I had missed a small left chip entirely. Sketch both feet next time. #technique`,
  );
  climb(
    "Video review",
    `The phone was low enough to show the feet this time. I watched each clip once without pausing, then again with my thumb covering the top half of the screen.

| Clip | What changed |
| --- | --- |
| 04 | Left heel lifted early |
| 07 | Paused on the good foot |
| 08 | Finished [[The yellow corner]] |

Delete the duplicates before the next [[Weekly review]].`,
  );
  climb(
    "The yellow corner",
    `The hold around the corner feels huge once my left knee is pointing out. Getting there was the whole problem.

I borrowed the start from someone a head shorter than me. Their version left both arms relaxed for the reach. First proper finish after three evenings. See [[Reading a problem]] and [[Quiet feet]]. #sent`,
  );
  climb(
    "Thursday circuits",
    `Rain on the roof was loud enough to drown out the music. The steep wall was busy so we stayed on the slabs.

Four easy laps, then the yellow corner twice. Finished with a game of taking turns to remove one foothold from a familiar climb. The last round was ridiculous.

Dinner afterwards was [[Cold sesame noodles]].`,
  );
  climb(
    "Blue volumes",
    `Still stuck between the two big blue boxes. From the floor it looks like a jump. Watching the next person, their hips were almost touching the upper box before their hand moved.

- [ ] Find a side angle for [[Video review]]
- [ ] Try the lower start again before the reset

The hold texture reminds me of the concrete steps in [[Stockton in winter]]. #project`,
  );
  climb(
    "Shoe notes",
    `The old pair is much better for long sessions on the slab. The newer pair feels precise on the little yellow chips but I keep taking them off between goes.

There is a shiny patch on the right toe. Ask about a resole when I collect the chalk bag from the [[Repair basket]].`,
  );
  climb(
    "Reset calendar",
    `The gym moved the reset board to the front desk. Copy the dates into [[Weekly review]] next time.

| Section | Last thing to try |
| --- | --- |
| Corner | Repeat [[The yellow corner]] without the foot shuffle |
| Overhang | Get a side view of [[Blue volumes]] |
| Slab | Another round of [[Quiet feet]] |`,
  );
  climb(
    "A useful failed attempt",
    `The best go on [[Blue volumes]] ended halfway up. I finally saw why the right foot was cutting loose. The next go was worse, but I went home with a very specific question.

This feels like debugging. Save the smallest example that still goes wrong. See [[Minimal reproductions]].`,
  );

  learn(
    "Study bench",
    `A place to pick up a thread after a week away.

- **Graphics** · [[Distance fields]], [[Type at small sizes]], [[A tiny rasteriser]]
- **Maps** · [[Tile boundaries]], [[Labelling a bend]]
- **Practice** · [[Minimal reproductions]], [[Recall questions]]

The longer queue lives in [[Reading list]]. On a tired evening I can usually manage one sketch. #study`,
  );
  learn(
    "Distance fields",
    `For each sample, store the distance to the nearest boundary. In my sketch negative means inside. The zero contour gives me the original shape.

A circle is a friendly first example. Subtract the radius from the distance between the point and the centre. Then move the centre and watch the contour follow.

Next experiment for [[A tiny rasteriser]] — draw the same circle at four sizes. #graphics`,
  );
  learn(
    "Type at small sizes",
    `At 11 pixels the counters in the street names almost close up. The difference is most obvious in the two e's in Newcastle.

I printed a strip at actual size and taped it to the monitor. The paper proof in [[Ink tests]] has the same problem for a different reason.

Try a slightly wider face for [[Harbour Atlas]] before touching the shader. See [[Distance fields]].`,
  );
  learn(
    "A tiny rasteriser",
    `The first milestone was getting one triangle into a buffer I could inspect by eye. A 9 × 9 grid was plenty.

- [x] Colour pixels by the sign of the three edge functions
- [x] Mark the pixel centres on paper
- [ ] Draw two triangles sharing an edge and look for a seam
- [ ] Try the circle from [[Distance fields]]

Keep the failing example in [[Minimal reproductions]].`,
  );
  learn(
    "Tile boundaries",
    `A line that crosses the edge of a tile needs room for its stroke. Clipping the centreline at the boundary left a notch on the outside of the bend.

Repro for [[Harbour Atlas]] · draw a single thick road across two tiles at a shallow angle. Compare with the same road on one canvas. Keep the coordinates fixed while changing the buffer.

Related to [[Labelling a bend]]. #maps`,
  );
  learn(
    "Labelling a bend",
    `The first version turned each letter to face the segment underneath it. On a tight corner the word looked like a pile of loose type.

Measure the change in angle across the whole name. If the turn is too sharp, try a different stretch of road. Keep a screenshot of the same street at each zoom in [[Harbour Atlas]].

Also check [[Type at small sizes]].`,
  );
  learn(
    "Minimal reproductions",
    `Keep deleting things until one more deletion makes the bug disappear. Put that last thing back. Save the input next to the test.

The disappearing road in [[Tile boundaries]] took a whole suburb down to two points and a width. That made the missing margin obvious. I want the same habit for [[A tiny rasteriser]]. #debugging`,
  );
  learn(
    "Recall questions",
    `Close the notes before answering. Draw an example if the words get slippery.

1. What does the sign mean in [[Distance fields]]?
2. Where would a seam appear in [[Tile boundaries]]?
3. Why does the letter spacing change in [[Labelling a bend]]?

I got the second one backwards twice. Bring it back during [[Weekly review]].`,
  );
  learn(
    "A notebook for experiments",
    `One page per question. Put the expected result at the top before running anything. Leave room for a screenshot and a sentence about the next experiment.

I tried this with [[Coffee notebook]] and immediately noticed I was changing two variables at once. The same mistake was hiding in the font tests for [[Harbour Atlas]].`,
  );
  learn(
    "A short talk about maps",
    `Open with the hand-drawn cranes from [[Stockton in winter]]. Show the same patch of harbour in [[Harbour Atlas]], then zoom until the street names appear.

## Five minutes

1. Why a name needs space
2. The ugly first attempt at [[Labelling a bend]]
3. One clean before-and-after

End with the question from [[Listening walk]]. What would this map sound like? #talk`,
  );
  return files;
}
