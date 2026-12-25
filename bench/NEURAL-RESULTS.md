# Fillament · Sentence retrieval results

The new build got **73 of 95 answerable questions correct**, compared with 71 previously. Five answers improved and three regressed. The net gain is too small to establish that the new build will reliably outperform the previous one on unseen histories.

| Measure | Previous | New |
|---|---:|---:|
| Original 70 answerable questions | 55/70 | 56/70 |
| Preference questions, including five of the original 70 | 18/30 | 20/30 |
| All distinct answerable questions | 71/95 | 73/95 |
| Correct abstentions | 30/30 | 30/30 |
| CPU span extraction, exact answers | 86/500 | 87/500 |
| All LongMemEval-S evidence sessions in top five | 409/470 | 416/470 |
| All LoCoMo evidence turns in top five | 741/1,527 | 753/1,527 |
| LongMemEval-S search median | 5.4 ms | 17.7 ms |
| LongMemEval-S search p95 | 9.7 ms | 65.8 ms |
| LoCoMo recall median | 1.3 ms | 1.6 ms |

## What changed

Fillament now compares sentence embeddings and ranks passages with a trained model. It also uses the model to select attributable user statements when a conversation exceeds the evidence budget. Both models are packaged locally. The web application grew by about 1.7 MB before transport compression. For large vaults Fillament reranks a limited candidate list to bound work. New candidates based solely on sentence similarity require a smaller corpus.

## How answers were measured

Four independent readers used the same instructions and evidence budget. They read shuffled packets containing up to five passages of up to 720 characters each, plus dates. The evidence changed for 118 of 125 questions. Both versions of those questions were answered again. For seven identical packets, both builds reused the same prior score. A separate grader assessed shuffled, deduplicated answers against reference answers and preference rubrics. Readers never saw the references. The 30 deliberately unanswerable questions are counted separately. The expanded sample intentionally includes all 30 preference questions.

These are development runs on public data with one blind judge. They do not measure interactive follow-up tool use, model-provider differences, or official leaderboard performance. A separate deterministic CPU reader ran all 500 LongMemEval-S prompts. LoCoMo scores cover a custom retrieval diagnostic on answerable turns with resolvable evidence. Timings are single-run in-process CPU measurements and exclude transport and model generation.

The source archive includes the baseline modules, trained weights, per-item scores and reproduction steps under bench/NEURAL.md. Training used SQuAD v1.1, separate from both memory benchmarks.
