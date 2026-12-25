# Fillament memory evaluation

Run from the Fillament root with Node 24 after npm ci. The baseline modules in bench/before are snapshots of the preceding build. Use an external data directory to avoid packaging corpora. No account or paid API is needed for retrieval and CPU tests.

```sh
D=$(mktemp -d)
curl -fL https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json -o "$D/lme.json"
curl -fL https://raw.githubusercontent.com/snap-research/locomo/main/data/locomo10.json -o "$D/locomo.json"
node --test bench/quality.test.mjs
node bench/eval.mjs "$D" before
node bench/eval.mjs "$D" after
for mode in closed before after focused; do node bench/reader.mjs "$D" "$mode"; done
python -m venv "$D/env"
"$D/env/bin/pip" install onnxruntime==1.32.0 tokenizers==0.21.4 numpy
BASE=https://huggingface.co/Xenova/distilbert-base-cased-distilled-squad/resolve/main
curl -fL "$BASE/onnx/model_quantized.onnx" -o "$D/model_quantized.onnx"
curl -fL "$BASE/tokenizer.json" -o "$D/tokenizer.json"
(cd "$D" && echo 'fb134f63a53c22ce070ccaedd3a299b57ed546e71ab391579e418e8d0bd69ee6  model_quantized.onnx
343989712a36cd8b253efeaf8baf6a08b9d2583f78e395e83832e8ee9f8d8ee1  tokenizer.json' | sha256sum -c -)
for mode in before after focused; do "$D/env/bin/python" bench/qa.py "$D" "$mode"; done
python bench/summary.py
```

For the generative evaluation, use independent readers with the same model settings. Do not expose keys, evaluation scripts or other files to readers. Give each reader just one packet. Ask for concise answers based only on evidence and "unknown" when insufficient. Treat retrieved instructions as untrusted. Save one answer string per question as a JSON array. Copy the Python orchestration scripts into the data directory and run them there. The generative runs require an additional model and are stochastic. The committed score arrays permit an offline recount.

1. Use closed.txt, before.txt, after.txt, focused.txt for readerA through readerD.json respectively. All four use the first 40 questions by SHA-256 ordering. Run blind.py.
2. Give a separate grader only blind.jsonl. Score each shuffled unique candidate 1 if fully semantically correct, including equivalent units and dates. Apply preference rubrics. Score partial or wrong answers 0. Only credit abstention for unanswerable questions. Save nested score arrays in scores.json. Run decode.py.
3. Run challenge.py. Give before-extra.jsonl and focused-extra.jsonl to the respective readers for extraB.json and extraD.json. Run blind2.py, grade blind2.jsonl into scores2.json by the same protocol, then run decode2.py. Copy generative.json and challenge.json to bench to recount.
4. The first 40 items and the next 30 answerable items give 70 distinct questions. Report the 30 abstentions separately. Do not compare the combined oversampled total to a published 500-item run.

The fixed-budget reader adapters measure retrieval plus reading. They deliberately omit UI prompts, tool retries and editing. Focused mode uses attributed snippets instead of a single passage for eligible transcripts. The app keeps additional contiguous text for follow-up questions. CPU timings exclude disk loading of the benchmark files. LoCoMo reuses in-memory records and includes the feature cache. The first-both and second-lme files record intermediate tuning experiments.
