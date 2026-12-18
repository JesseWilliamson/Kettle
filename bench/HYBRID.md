# Kettle Notes · Local search update

## What changed

- **Semantic search** expands words using a compact table derived from the nearest neighbours of 32,000 English words in Stanford GloVe 6B, supplemented with common equivalents. A related term can surface evidence with no exact word overlap. This is word-level similarity. It cannot reliably distinguish all senses of a word or understand a whole sentence.
- **Entity resolution** uses unique names, Markdown paths and frontmatter aliases. A query for a nickname can surface references to the full name. Duplicate names remain separate. No notes are merged or edited.
- **Time** supports ISO cutoffs, relative weeks and months, earlier versions of a memory and chronological results. Relative ranges use UTC and Monday week starts. Document dates provide evidence, not proof of when a described event happened. Unknown dates can still be returned.
- **Reranking** combines lexical relevance, semantic evidence, identity, dates and explicit preferences. The model receives attributed user statements for recommendation questions. The ranker uses local rules and word vectors without a hosted model or embedding API. Connected chat providers still receive context when enabled.

Try `/search timeline harbour`, `/search harbour before 2026-12-01`, or `/recall harbour as of 2026-12-01`. The latter reconstructs the end of that UTC day locally. Agent clients should pass an explicit ISO timestamp in the MCP recall tool's asOf field. Historical memory can contain text later retired from current recall.

## Paired results

| Measure | Previous build | This build |
|---|---:|---:|
| Generative answer accuracy on original 70 answerable questions | 55/70 | 55/70 |
| Correct abstentions | 30/30 | 30/30 |
| Preference answers, expanded sample including five of the 70 | 17/30 | 18/30 |
| CPU span reader, exact match | 86/500 | 86/500 |
| LongMemEval-S, all evidence in top 5 | 408/470 | 409/470 |
| LongMemEval-S, all evidence in top 10 | 437/470 | 436/470 |
| LoCoMo, all evidence in top 5 | 740/1,527 | 741/1,527 |
| LoCoMo, at least one relevant turn in top 5 | 906/1,527 | 917/1,527 |

The results are approximately flat. A one-question difference is too small to establish a consistent improvement. Recommendation failures included preferring a related but irrelevant conversation and missing the specific constraint that mattered. The added ranking work increased median in-process retrieval from 3.98 to 5.42 ms on LongMemEval-S and from 0.96 to 1.30 ms on LoCoMo. These are single CPU runs, excluding disk, network and model inference. No external inference API was used.

The comparison keeps the same reader budget of five passages of up to 720 characters plus dates. Of the original 100 packets, 14 changed. We reused answers for identical packets, generated answers for the changed packets and expanded the preference subset by 25 questions. Candidate answers were deduplicated, shuffled and graded blind against references. These are development benchmarks on public data. They do not emulate the complete interactive agent loop. The model can vary across runs. The CPU span reader separately ran all 500 prompts. The earlier benchmark remains in RESULTS.md.

## Reproduction

Follow README.md for the data and environment. Run `node bench/eval.mjs "$D" previous` and `node bench/eval.mjs "$D" final`, then `node bench/reader.mjs "$D" final` and `"$D/env/bin/python" bench/qa.py "$D" final`. The previous code is in bench/v2. The question date is the clock for relative-date replay. For generative re-evaluation, run packets.py after the original four reader runs and challenge batch in the data directory. Have a reader answer compare.jsonl as newanswers.json. Run rescore.py and blind-grade judge3.jsonl as scores3.json. Run decode3.py. Scored rows are in scores-final.json. Intermediate experiments use separate labels.

The bundled word data can be rebuilt using bench/neighbours.py with the [Gensim GloVe download](https://github.com/RaRe-Technologies/gensim-data/releases/download/glove-wiki-gigaword-50/glove-wiki-gigaword-50.gz). No download is required at runtime. Attribution and licence details are in THIRD-PARTY.txt.
