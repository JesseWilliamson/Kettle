# Fillament memory benchmark
18 December 2026

## Final answers

On 70 answerable LongMemEval-S questions, a generative reader answered **55 correctly with the revised pipeline and 8 with the previous pipeline**. Across the paired questions, 47 improved and none regressed. Both readers correctly abstained on all 30 additional unanswerable questions. This is a development evaluation using fixed evidence packets, with no model tool retries. It does not certify the accuracy of every Fillament chat provider.

| Question type | Original correct | Revised correct |
|---|---:|---:|
| User facts | 0/12 | 11/12 |
| Assistant statements | 3/12 | 9/12 |
| Multi-session | 1/16 | 12/16 |
| Time and dates | 1/17 | 14/17 |
| Changed facts | 1/8 | 7/8 |
| Preferences | 2/5 | 2/5 |
| **Answerable** | **8/70** | **55/70** |
| Correct abstentions | 30/30 | 30/30 |

Independent agents using the same model and instructions read at most five passages, each limited to 720 characters plus its date. The reader saw only the question, date and supplied evidence. A third agent graded shuffled, deduplicated candidate answers against the reference without system identities. Partial answers failed. The grader accepted semantically equivalent wording and reasonable rounding. There was one grader, one run per condition and no official model judge.

The first 40 questions were chosen by sorting a fixed hash of each question ID, before tuning. They were all answerable. The reader without retrieval abstained on all 40. The old search got 6 right, reranking got 25 and the new ranking plus prioritised user statements got 29. A second batch interleaved the next 30 answerable questions with all 30 abstentions. The challenge oversamples abstentions, so its raw combined accuracy should not be compared with the official benchmark. The recommendation misses involved choosing the wrong interest or giving generic advice. Five questions are too few for a dependable estimate of personalisation.

## A second reader across all 500 questions

The quantised DistilBERT SQuAD reader went from **19 to 76 to 86 exact answers out of 500** under those three retrieval configurations. Normalised word-overlap F1 rose from 8.0% to 21.1% to 23.9%. This small CPU reader extracts a single span. It cannot reliably combine facts, calculate, paraphrase or abstain. Exact match also penalises correct alternative wording. These are separate diagnostics from the blind generative test. No external inference service was used.

## Retrieval and speed

The same Fillament search and recall functions used in the application scored public histories with labels stripped. Session filenames contain only chronological indices. Only the scorer sees answer-session IDs. Success requires all labelled evidence within the result budget.

| Retrieval test | Original | Revised | Paired gains / losses |
|---|---:|---:|---:|
| LongMemEval-S all sessions in top 5 | 347/470 (73.8%) | 408/470 (86.8%) | 63 / 2 |
| LongMemEval-S all sessions in top 10 | 397/470 | 437/470 | 43 / 3 |
| LoCoMo all turns in top 5 | 615/1,527 (40.3%) | 740/1,527 (48.5%) | 151 / 26 |
| LoCoMo all turns in top 10 | 685/1,527 | 840/1,527 | 174 / 19 |

LongMemEval-S has 30 abstentions excluded from retrieval. LoCoMo uses one memory per dialogue turn with speaker and text. This custom diagnostic excludes adversarial questions and those without fully resolvable evidence. It does not measure LoCoMo answer accuracy. The evaluation used the same public data for development and measurement. The results need an unseen replication.

On this CPU, in-process median / p95 latency for session indexing and search rose from 2.14 / 4.66 ms to 3.98 / 8.64 ms. For recurring turn recall it fell from 2.83 / 4.42 ms to 0.96 / 1.67 ms. These single-run timings exclude transport, file I/O and model inference. They vary with machine load.

The implementation weights rare terms after filtering, prioritises clustered matches and ranks attributed user statements above assistant speculation. Cached token sets are invalidated on content changes. The app keeps surrounding evidence and can request more context. The fixed reader test used a smaller, standardised budget than interactive chat.

## External reference points

[GBrain](https://github.com/garrytan/gbrain-evals/blob/main/docs/benchmarks/2026-12-05-readme-refresh-v060806-longmemeval.md) reports 446/470 on strict top-five retrieval with embeddings and a reranker. Fillament trails by 38 questions, or 8.1 percentage points. This compares published results with a local run, not a controlled head-to-head. [Memgraph](https://memgraph.com/blog/ai-memory-coding-agents-demo) reports 87.4% final answers on LongMemEval-S with an official judge. Neither Fillament answer test uses that judge or reader. No relative claim about final accuracy follows from these scores.

Reproduction scripts, question IDs, ranks, per-item scores and baseline modules are in the source archive under bench. The datasets and model weights are fetched separately. See [LongMemEval](https://github.com/xiaowu0162/LongMemEval), [LoCoMo](https://github.com/snap-research/locomo) and [the CPU reader](https://huggingface.co/Xenova/distilbert-base-cased-distilled-squad).
