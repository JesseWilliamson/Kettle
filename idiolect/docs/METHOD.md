# Why it teaches this way

Each rule, the research behind it, and where it lives. The Method page shows the
same to learners. Most of the studies were read as abstracts and summaries, not in
full: read one before you build more on it.

## Remembering

| Rule | Evidence | Code |
| --- | --- | --- |
| Reviews are spread out, each gap longer | [Kim & Webb 2022](https://ir.lib.uwo.ca/etd/8600/): 48 experiments, 3,411 learners, medium to large effect; longer gaps better on delayed tests | `memory.ts` |
| When a word is due comes from a model of memory (FSRS-7), at 90 % expected recall | [Benchmark](https://expertium.github.io/Benchmark.html): FSRS-6 beat SM-2 in 99.6 % of 9,999 collections. That is version 6 and mostly other subjects; we use 7 with its default weights | `memory.ts` |
| A word leaves a round after one right answer, then rests until the next day | [Successive relearning](https://link.springer.com/article/10.1007/s10648-023-09809-2): the gain from more correct answers on the first day fades after a few spaced sessions | `session.ts` |
| Recognising and recalling have a memory each. A right recall counts for both, never the other way round | [Webb, Yanagisawa & Uchihara 2020](https://doi.org/10.1111/modl.12671): the direction of learning changes the gains. Two memories is our conclusion from that | `memory.ts` |
| Words of one type and theme, or that differ only in marks, aren't new together | [Nakata & Suzuki 2019](https://eric.ed.gov/?id=EJ1221509): same totals, more mix-ups among related words. The rule for marks is ours | `clash` in `pace.ts` |

The word cloud groups by type all the same. That is for looking things up and seeing
how they sort, once they are known; the evidence is about *learning* them together.

## Using

| Rule | Evidence | Code |
| --- | --- | --- |
| About 95 % of the words in a turn have been met, or all but one while few are known | [van Zeeland & Schmitt 2013](https://www.cambridge.org/core/product/1D217A56A2E0056E67802A6A8360FDDE/core-reader): 95 % for listening. For reading, 95 % at least and 98 % at best | `coverage.ts` |
| Words met in talk or stories go to the cards | [Webb, Uchihara & Yanagisawa 2023](https://www.cambridge.org/core/product/E38E3468FD2090B1FA3051051DE8E70C): 24 studies, 9–18 % of target words picked up | `store.ts` |
| A hint first, the right form after | [Lyster & Saito 2010](https://www.cambridge.org/core/product/4999EE1C8379B2BF026B148EAF373CA1): 15 classroom studies, prompts did more than recasts | `tutor.ts`, `components/cards.tsx` |
| Conversation with an AI | [Hou & Min 2025](https://www.cambridge.org/core/product/31847710516602398819C5E594038E7B/core-reader): g = .61 on speaking, 16 studies. We found nothing on vocabulary | `tutor.ts` |
| Time is split evenly over input, output, study and fluency | [Nation 2007](https://core.ac.uk/download/357330216.pdf): a principle for designing courses, not a measured optimum | `strands.ts` |

## Our own numbers

No study gives these. Change them freely, and look at the Method page's forecast afterwards.

- Eight new words a day; half as many at 4 days' worth of waiting reviews, none at 8 (`pace.ts`).
- 30 reviews a round, about three cards between two showings of a word (`session.ts`).
- Another new word in conversation only after the last has come up twice, or was used (`settled`).
- Stories from 20 words met, fluency rounds from 30 known.

## What isn't proof of knowing a word

- A good pronunciation score.
- Repeating a word the tutor used in its last two turns.
- Reading past a word without looking it up. Looking it up, though, counts as not knowing it.
