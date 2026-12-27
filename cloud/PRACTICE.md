# Practice

A section that asks people about what they are least sure to know, one question
at a time, and shows on which days they practised. Code decides which piece
comes next, how demanding the question is and what an answer proves. The model
writes the question, judges the answer and explains.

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

A piece rests for at least 12 hours after any question about it, and one that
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

A missed piece returns in the same session after two or three others, with a
lighter question, and again on another day. Learning until it is right and then
relearning on later days ("successive relearning") did far better than a single
session [13, 14], and a retrieval that is harder because more lies in between
helps more, as long as it succeeds [15]. Nearly all of this was word pairs and
definitions with students. People drop things too early when they decide
themselves [16], so the code decides. No piece is asked more than three times in
a session, also when the session is about that one piece: then what it is
connected with comes in between, and the session ends when nothing is left.

### 4. Weakest first, foundations before that, topics mixed (thin to fair)

The least likely to be recalled comes first. If it rests on something that is
itself more likely lost than not (below 50 %), that is asked first, and what
rests on a piece just missed waits. No study tested this order. It is ordinary
reason: a question about the whole says little when a part is missing (rule 7).

Two questions in a row come from different topics where possible, and never from
the same piece. Mixing helps where things are easily confused, as in kinds of
maths problems or painters' styles (g = 0.42 overall), and not for words or
texts [17, 18]. So it is a preference here and no more, and a session about one
topic is fine.

### 5. Hard, but not hopeless (fair that; thin how hard)

Six demands: **recall** it, **explain** it, **use** it in a new case, **tell it
apart** from something similar, **combine** it with others, **solve** a whole
problem. A right answer moves the piece one step up, a miss one down, and two
misses in a row make the next question lighter whatever it is about. On a
computer the whole problem comes right after the first use in a new case.

Difficulty that makes people work for the answer helps; difficulty they can't
overcome doesn't [19, 20]. Beginners learn more from worked examples than from
problems, and the advantage turns around as they get better [21, 22]. So after
two misses of the same piece the feedback works one example through.

*The popular version is wrong.* "85 % right is ideal" comes from a calculation
about machines that learn to sort things into two classes [23], not from people
taking quizzes. We found no best rate measured for people, so we aim at none. And ten thousand hours: deliberate practice [24] explained 26 % of the
differences in games, 4 % in education and under 1 % in professions [25].

### 6. Say what was right, what was missing and why, at once (firm; timing fair)

Feedback that explains is worth much more than "right" or "wrong", which hardly
helps at all (0.49 against 0.05) [26, 27]. What an explanation adds to the bare
answer shows in new questions, not in the same one again [28]. In classrooms feedback at once did better,
in laboratories later was sometimes better [29]. We give it at once.

Then the person does it again rather than only reading it: producing something
beats reading it (0.40) [30]. Doing it again straight away proves nothing about
memory, so it doesn't count.

**How sure are you?** is asked where a guess could look like knowledge: in short
questions. Feedback doubled how many doubtful right answers were kept [31], sure
mistakes are corrected best [32], and people who are too sure stop too early [33].
Judging one's own memory hardly improves it by itself [34], so whole problems go
without.

### 7. What an answer proves (the idea firm, the figures judgement)

See [the next section](#what-an-answer-proves).

### 8. Phone and computer: other questions, not easier ones (fair)

People type about 36 words a minute on a phone [35] and speak about three times
as fast [36]. Code or a derivation is misery there, a sentence is not. So on a
phone the questions ask for the technique and why it fits, the running time, the
invariant, the deciding line, what goes wrong, what comes next, the order of the
steps, a drawing, or an explanation said aloud. Choice and written answers to the
same question measure nearly the same [37], and putting code in order teaches
about as much as writing it, in less time [38]. But they don't prove the same:
who can trace or explain code can't always write it [39, 40]. Hence rule 7.

On a computer the idea has to be written: nothing is picked from a list only to
recall it.

What counts is what the device can do: a mouse or trackpad and enough width mean
that there is a keyboard. The person can say otherwise.

### 9. A session is as long as you like (thin)

5, 10 or 20 questions, and stopping early loses nothing. There is no good
evidence for a best length. The claim that attention collapses after 10 to 15
minutes has little behind it [41]. In a large study of school tests, results fell
by 0.9 % of a standard deviation an hour, and a break more than undid it [42].

### 10. Show the days, and leave it at that (fair)

Seeing one's own progress helps to reach goals (d = 0.40) [43], hence the
heatmap. It counts every answer that tested something, wherever it was given.
There are no streaks, points or reminders. A broken streak makes people do less
afterwards [44], rewards that are expected undermine interest [45], and a missed
day doesn't hurt a habit [46]. Habits took 18 to 254 days to form, not 21.

### 11. The model must not do the work (fair)

In a school trial, plain access to GPT-4 raised practice results by 48 % and
lowered the exam without it by 17 %; a tutor with safeguards mostly removed the
harm [47]. So there are no hints before an answer, and "I don't know" leads
to an explanation and to doing it again, not to the solution alone. Models mark
short answers about as well as people do (kappa 0.70 against 0.75) [48], which is
good and not perfect: hence the slips below.

## What an answer proves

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

**Answers in chats** have no form and count as they always did: right means the
chance is back at the top and FSRS takes its full step, wrong halves the chance.
Old logs give the same numbers as before, to the last digit; a test holds that.

### Examples

1. *Explained once, never asked: 30 %.* Recalled rightly on a phone: 50 %, and
   40 % the next day. Recalled rightly five times in three weeks: 71 %, and no
   more, however often. Solved in full at a computer: 99 %.
2. *Three right answers in chats, 95 %.* Can't even recall it: 59 %. A whole
   problem goes wrong and nothing points to this piece: 87 %. It was the reason:
   64 %.
3. *50 %.* Explained well: 89 %. Half: 52 %. Not at all: 14 %.

A piece known only from forms with a ceiling below 80 % is asked in full the next
time the person is at a computer, and its card says that it rests on short
questions only.

## How it is built

| Where | What |
| --- | --- |
| `lib/practice/forms.ts` | The one list of forms: when and where each may be asked, guess and slip |
| `lib/practice/evidence.ts`, `lib/server/memory.ts` | What an answer proves, and the memory it leaves |
| `lib/practice/choose.ts` | Which piece comes next, and how demanding |
| `lib/server/practice*.ts` | Sessions, the prompt, and reading what the model answers |
| `components/practice/` | The page: the year, a session, its end |

A session is a document of its own and not a chat. It can be continued for 24
hours. One call judges an answer and writes the next question. Code has picked
two pieces before it: one in case the answer was right, one in case it was wrong.
What code can compare (a choice, an order, "I don't know") it compares itself.
Then the model can only say that the question was at fault, or that a right
choice had a wrong reason. A result is kept even if the next question fails. A second
try never counts. The key never leaves the server, and the piece's name and the
right option only do once the answer is judged.

**What it costs**, from tokens measured in trials and the rates in
`lib/server/usage.ts`, not from bills. A question takes about 1,300 tokens in and
500 to 1,250 out, besides a prompt of about 4,500 that is cached for an hour on a
computer and five minutes on a phone.

| Model | A question | A session of 10 |
| --- | --- | --- |
| Opus, medium | 3 cents | about 35 cents |
| Sonnet or Kimi, low | 0.8 cents | about 10 cents |
| Haiku | below 0.1 cents | below 1 cent |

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
