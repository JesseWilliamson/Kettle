# Review

The app asks people about what they are least sure to know. A ring in the sidebar
shows how much of today's is done, and pressing it opens a chat with a learning
plan made for it. The start page, where a new chat begins, shows the same ring large
over the heatmap of the days on which questions were answered. Code decides what is asked about and what an answer proves. The
teacher asks, judges and explains, as in every chat.

This page gives the rules, what each rests on and how far that can be trusted.
Numbers in square brackets are the [sources](#sources).

How sure: **firm** means many studies or a large meta-analysis agree and it fits
what we do. **Fair** means good evidence from somewhat different conditions.
**Thin** means we had to choose, and chose modestly.

## The rules

### 1. Ask, don't show (firm)

Nothing about a piece is shown before the person has answered. Retrieving
something makes it last longer than reading it again [1, 2], also in real
classrooms [3]. People don't notice this while they learn: what they predict
says little about what they will remember [2].

It works with feedback. With it the effect is about twice as large, and without
it, when half or more of the answers fail, there is hardly any [4]. So every
answer gets feedback, and "I don't know" is a proper answer: a failed attempt
helps, as long as the right answer follows [5].

*What it doesn't show.* Answering one question carries over to others, but less,
and often not at all when the new question needs a different kind of answer [6].
Whether testing beats restudying for truly complex material is disputed [7, 8].
That is a reason to climb to real problems (rule 5), not to stay with recall.

### 2. Wait before asking again (firm that; fair how long)

A proposition rests for at least 12 hours after any question about it, and one that
went well until its memory falls below 90 %, as FSRS-7 works it out. Spread
practice beats massed practice in hundreds of experiments [9, 10], and the gap
that works best grows with how long something has to last: a fifth to two fifths
of a week, a twentieth to a tenth of a year [11]. Growing gaps are no better than
even ones [10], so we don't claim they are: they grow because the memory does.

*How far to trust it.* FSRS was fitted to flashcards. On 10,000 people's cards
its chances are off by about 9 points, and it is only fairly good at telling
which card will fail (AUC 0.70) [12]. Our pieces are ideas, not cards. The
percentages are estimates, good for an order. The 12 hours are our choice.

### 3. A miss comes back soon, then on another day (fair)

The teacher is told to bring back what was missed a few questions later, asked in
another way, and it is due again on another day. Learning until it is right and
then relearning on later days ("successive relearning") did far better than a
single session [13, 14], and a retrieval that is harder because more lies in
between helps more, as long as it succeeds [15]. Nearly all of this was word pairs
and definitions with students. People drop things too early when they decide
themselves [16], so code decides what is due. Within the chat it is the teacher's
judgement, and nothing enforces it.

### 4. Weakest first, foundations before that (thin)

The least likely to be recalled comes first, and every third may be something
never asked. What rests on each other or came from the same place makes one step
of the plan, foundations before what rests on them. No study tested this order. It
is ordinary reason: a question about the whole says little when a part is missing.

Mixing topics helps where things are easily confused, as in kinds of maths
problems or painters' styles (g = 0.42 overall), and not for words or texts
[17, 18]. A plan mixes them from step to step, not from question to question.

### 5. Hard, but not hopeless (fair that; thin how hard)

Difficulty that makes people work for the answer helps; difficulty they can't
overcome doesn't [19, 20]. Beginners learn more from worked examples than from
problems, and the advantage turns around as they get better [21, 22]. So the
teacher asks harder once something holds and teaches what was lost.

*The popular version is wrong.* "85 % right is ideal" comes from a calculation
about machines that learn to sort things into two classes [23], not from people
taking quizzes. We found no best rate measured for people, so we aim at none. And ten thousand hours: deliberate practice [24] explained 26 % of the
differences in games, 4 % in education and under 1 % in professions [25].

### 6. Say what was right, what was missing and why, at once (firm; timing fair)

Feedback that explains is worth much more than "right" or "wrong", which hardly
helps at all (0.49 against 0.05) [26, 27]. What an explanation adds to the bare
answer shows in new questions, not in the same one again [28]. In classrooms feedback at once did better,
in laboratories later was sometimes better [29]. We give it at once.

**How sure are you?** is asked where a guess could look like knowledge. Feedback
doubled how many doubtful right answers were kept [31], sure mistakes are
corrected best [32], and people who are too sure stop too early [33]. Judging
one's own memory hardly improves it by itself [34].

### 7. What an answer proves (the idea firm, the figures judgement)

See [the next section](#what-an-answer-proves).

### 8. A day has an end (thin)

A day asks for at most ten. There is no good evidence for a best length. The claim
that attention collapses after 10 to 15 minutes has little behind it [41]. In a
large study of school tests, results fell by 0.9 % of a standard deviation an
hour, and a break more than undid it [42]. Going on after that is always possible.

### 9. Show the day and the days, without scolding (fair)

Seeing one's own progress helps to reach goals (d = 0.40) [43], hence the ring and
the heatmap. Both count every answer that tested something, wherever it was given.
There are no points or reminders. A broken streak makes people do less afterwards
[44], so days in a row are only mentioned in the rings' hover text, a day with
nothing due doesn't break them, and a missed one isn't mentioned at all. Rewards
that are expected undermine interest [45], and a missed day doesn't hurt a habit
[46]. Habits took 18 to 254 days to form, not 21.

### 10. The model must not do the work (fair)

In a school trial, plain access to GPT-4 raised practice results by 48 % and
lowered the exam without it by 17 %; a tutor with safeguards mostly removed the
harm [47]. So the teacher asks before it explains, and the plan's titles name ideas
without stating them. Models mark
short answers about as well as people do (kappa 0.70 against 0.75) [48], which is
good and not perfect: hence the slips below.

## What an answer proves

**Answers in chats, reviews included**, count in full: right means the chance is
back at the top and FSRS-7 takes its full step, wrong halves the chance.

**The practice sessions there used to be**, until December 2026, asked every
question in a known form, and an answer counted for as much as its form proves.
Their answers are in the log and are still read so. The rest of this section is
about them.

The percentage of a piece is the chance that the person could **do it in full**
now. A question is a test of that, and like any test it can be wrong in two ways:

- **guess**, how often somebody who couldn't do it in full gets it right anyway
- **slip**, how often somebody who could gets it wrong anyway

This is how knowledge tracing has read answers since 1995 [49], also for
questions that need several skills at once [50, 51].

| Form | What it asks for | Guess | Slip | Ceiling |
| --- | --- | --- | --- | --- |
| choose | the right one of tempting options | 0.5 | 0.05 | 67 % |
| recall | the idea itself, from memory | 0.4 | 0.05 | 71 % |
| order | the steps in order | 0.4 | 0.1 | 71 % |
| spot | what goes wrong, or the line that decides | 0.3 | 0.1 | 77 % |
| next | what comes next, or what it gives | 0.3 | 0.1 | 77 % |
| plan | the technique, why it fits, what it costs | 0.3 | 0.15 | 77 % |
| explain | why, in their own words | 0.1 | 0.15 | 91 % |
| draw | a drawing | 0.1 | 0.2 | 91 % |
| use | a new case, worked out | 0.05 | 0.2 | 95 % |
| solve | the whole thing: derive, prove, write the code | 0 | 0.4 | 100 % |

The order rests on research [6, 37–40]. **The figures are our judgement.** The log
keeps the form of every question, so they can be fitted to real answers later.

**What it does to the chance.** With `p` the chance just before the answer, Bayes'
rule gives the chance `q` just after it:

    right:  q = p(1 − slip) / (p(1 − slip) + (1 − p) guess)
    wrong:  q = p slip / (p slip + (1 − p)(1 − guess))

- *A ceiling.* Short questions share a blind spot: who knows the words but can't
  do the thing passes every one of them. So a hundred right answers prove no more
  than one faultless one would about a stranger (even odds): 1 / (1 + guess). A
  right answer never lowers a chance that was higher already.
- *An easy question missed says a lot*, because its slip is small. *A whole
  problem missed says little about each part*, because its slip is large. If the
  judge sees that a piece was the reason, its slip is 0.1. If a piece was used
  rightly in a problem that failed elsewhere, that counts as right in a new case.
- *Half right* is the middle of the two. *"I don't know"* is the same as wrong,
  never worse, so honesty costs nothing.
- Before a right answer `p` is at least 30 %: whoever missed it was told since.

**What it does to the memory.** FSRS-7 stays the model of forgetting. After an
answer the chance falls from `q` along FSRS's curve. How slowly it falls is
FSRS's state after the answer, taken as far as the answer is believed: the
stability is the geometric mean of "it was recalled" and "it wasn't", weighted
with `q` and `1 − q`. Geometric, because FSRS multiplies stability with each
answer. At weight 1 this is FSRS unchanged. Doubt so counts twice, in the chance
and in how long it lasts. That is cautious on purpose: the price is a question
too many, not a false "you know this".

### Examples

1. *Explained once, never asked: 30 %.* Recalled rightly on a phone: 50 %, and
   40 % the next day. Recalled rightly five times in three weeks: 71 %, and no
   more, however often. Solved in full at a computer: 99 %.
2. *Three right answers in chats, 95 %.* Can't even recall it: 59 %. A whole
   problem goes wrong and nothing points to this piece: 87 %. It was the reason:
   64 %.
3. *50 %.* Explained well: 89 %. Half: 52 %. Not at all: 14 %.

## How it is built

| Where | What |
| --- | --- |
| `lib/review/choose.ts` | What a day asks for, and how it becomes the steps of a plan. Pure |
| `lib/review/days.ts` | The days of the heatmap |
| `lib/server/review.ts` | The ring, starting a review, and what the teacher is told about it |
| `lib/practice/`, `lib/server/memory.ts` | What an answer proves, and the memory it leaves |
| `components/review/` | The ring, in the sidebar and large on the start page, and the year |

**The ring.** The first look of a day fixes its goal: up to ten propositions that
are due before the day ends, by the person's own clock. While nothing is due, each
look tries again. Every answer in the log since the day began fills it, right or
wrong, whatever chat it was given in. `review/index.json` keeps the goal, today's
chat, and the days that were closed or had nothing due. No model is asked. It
comes with `/v2/graph`, which the sidebar loads anyway, and from `/v2/review` after
an assessed answer. A wrong choice or "I don't know" counts at once. Any other
answer counts when it has been read into the graph, which takes a model call after
the reply (`cloud/GRAPH.md`), so the ring fills some seconds later.

**The chat.** `/v2/review/start` goes on with today's review until its plan is done,
then makes a new one from what is left, or from the weakest when nothing is. It is
an ordinary chat with a pathway (`cloud/PATHWAYS.md`) that only the teacher sees: to
the person it looks like any other chat (`lib/server/public.ts`). A step is named after its
propositions, unless a name says what the proposition states: then after the note
or chat it came from. What the plan was made of is in the chat's `review`, which
never leaves the server. The browser then sends a turn with `opens` and no text,
and the teacher asks the first question. The statements, how sure the person is of
each and why it was chosen go into that message's context, so the system prompt
is the same as in every chat and stays cached.

## Sources

Read as abstracts unless marked (p), where the paper or its tables were read.
[12] is a benchmark by FSRS's authors, not peer reviewed.

1. Roediger & Karpicke 2006, doi 10.1111/j.1467-9280.2006.01693.x
2. Karpicke & Roediger 2008, doi 10.1126/science.1152408
3. Agarwal, Nunes & Blunt 2021, ERIC EJ1319572: 50 classroom experiments, 5,374 people, 57 % with medium or large effects; 6 % outside rich Western countries
4. Rowland 2014, doi 10.1037/a0037559 (p): with feedback g = 0.73, without 0.39; without feedback and at most half right 0.03
5. Kornell, Hays & Bjork 2009, doi 10.1037/a0015729
6. Pan & Rickard 2018, doi 10.1037/bul0000151 (p): transfer d = 0.40 over 192 effects
7. van Gog & Sweller 2015, ERIC EJ1062030
8. Karpicke & Aue 2015, ERIC EJ1062040
9. Cepeda et al. 2006, doi 10.1037/0033-2909.132.3.354: 317 experiments
10. Latimier, Peyre & Ramus 2021, doi 10.1007/s10648-020-09572-8: spaced against massed g = 0.74; growing against even gaps 0.03
11. Cepeda et al. 2008, doi 10.1111/j.1467-9280.2008.02209.x: 1,350 people, facts
12. github.com/open-spaced-repetition/srs-benchmark (p): 350 million reviews; FSRS-7 with default parameters: error by bins 0.091, AUC 0.70
13. Rawson & Dunlosky 2011, doi 10.1037/a0023956
14. Rawson, Vaughn, Walsh & Dunlosky 2018, doi 10.1037/xap0000146
15. Pyc & Rawson 2009, doi 10.1016/j.jml.2009.01.004
16. Kornell & Bjork 2008, doi 10.1080/09658210701763899: small effects
17. Brunmair & Richter 2019, doi 10.1037/bul0000209: maths 0.34, paintings 0.67, words −0.39
18. Rohrer et al. 2020, ERIC EJ1237752: 54 maths classes, 61 % against 38 %
19. Bjork & Bjork 2020, doi 10.1016/j.jarmac.2020.09.003
20. Chen et al. 2018, doi 10.3389/fpsyg.2018.01483
21. Kalyuga et al. 2001, doi 10.1037/0022-0663.93.3.579
22. Barbieri et al. 2023, ERIC EJ1364058: worked examples in maths g = 0.48
23. Wilson et al. 2019, doi 10.1038/s41467-019-12552-4
24. Ericsson, Krampe & Tesch-Römer 1993, doi 10.1037/0033-295x.100.3.363; not repeated in Macnamara & Maitra 2019, doi 10.1098/rsos.190327
25. Macnamara, Hambrick & Oswald 2014, doi 10.1177/0956797614535810
26. Van der Kleij, Feskens & Eggen 2015, doi 10.3102/0034654314564881: explained 0.49, the right answer 0.32, right or wrong only 0.05
27. Wisniewski, Zierer & Hattie 2020, doi 10.3389/fpsyg.2019.03087: 435 studies, 0.48, more the more it says
28. Butler, Godbole & Marsh 2013, ERIC EJ1007933
29. Kulik & Kulik 1988, ERIC EJ375720
30. Bertsch et al. 2007, doi 10.3758/bf03193441
31. Butler, Karpicke & Roediger 2008, doi 10.1037/0278-7393.34.4.918
32. Butterfield & Metcalfe 2001, doi 10.1037/0278-7393.27.6.1491
33. Dunlosky & Rawson 2012, ERIC EJ964388
34. Rhodes & Tauber 2011, doi 10.1037/a0021705: on memory 0.08
35. Palin et al. 2019, doi 10.1145/3338286.3340120
36. Ruan et al. 2018, doi 10.1145/3161187
37. Rodriguez 2003, doi 10.1111/j.1745-3984.2003.tb01102.x: less so for essays
38. Ericson, Margulieux & Rick 2017, doi 10.1145/3141880.3141895
39. Lopez et al. 2008, doi 10.1145/1404520.1404531; Venables, Tan & Lister 2009, doi 10.1145/1584322.1584336
40. Denny, Luxton-Reilly & Simon 2008, doi 10.1145/1404520.1404532: ordering goes with writing, tracing hardly
41. Wilson & Korn 2007, doi 10.1177/009862830703400202
42. Sievertsen, Gino & Piovesan 2016, doi 10.1073/pnas.1516947113
43. Harkin et al. 2016, doi 10.1037/bul0000025: 138 studies
44. Silverman & Barasch 2022, doi 10.1093/jcr/ucac029
45. Deci, Koestner & Ryan 1999, doi 10.1037/0033-2909.125.6.627
46. Lally et al. 2010, doi 10.1002/ejsp.674
47. Bastani et al. 2025, doi 10.1073/pnas.2422633122
48. Henkel et al. 2024, doi 10.1145/3657604.3664693
49. Corbett & Anderson 1995, doi 10.1007/bf01099821
50. Junker & Sijtsma 2001, ERIC EJ638473
51. Choffin et al. 2019, ERIC ED599174: several skills, with forgetting
