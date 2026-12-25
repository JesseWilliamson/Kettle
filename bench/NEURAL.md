# Local sentence retrieval and answer evaluation

This build adds a compressed sentence encoder and a trained pairwise passage reranker. They run locally in the browser, iOS web view and Node bridge. The model does not require an API key or make network calls. Provider sharing still depends on chat settings.

## Implementation and trade-offs

The encoder uses a 96-coordinate, three-bit approximation of MinishLab potion-base-8M. It pools static WordPiece vectors and normalises the result. It does not run a contextual transformer. A logistic ranker trained on 71,799 paragraph pairs scores cosine similarity, query coverage, term counts, length and a coverage–similarity interaction. Training data came from the SQuAD v1.1 training split. A fifth of articles was reserved for validation. The ranker chose the labelled paragraph in 96.7% of 18,254 validation pairs. This measures candidate ordering on SQuAD, not Fillament answer accuracy.

Ranking happens after the vault and bot access checks. Exact paths and resolved identities keep their existing priority. For multi-term searches, a vault of up to 1,200 eligible notes and 600,000 characters can introduce new candidates via sentence similarity. Larger vaults rerank up to 28 initial matches. A long note contributes a window of at most 18,000 characters around the lexical match. For more than 1,000 eligible memory records, the ranker examines the top 100. The cache is in memory, scoped by vault or record, and checks source text before reuse. There is no persistent external vector index.

## Reproduction

Use the data setup in README.md. Run from the Fillament project root. The previous local build is frozen under bench/v3. The committed compressed model and learned coefficients are ready to run.

```sh
node --test bench/*.test.mjs
for version in final release; do
  node bench/eval.mjs "$D" "$version"
  node bench/reader.mjs "$D" "$version"
  "$D/env/bin/python" bench/qa.py "$D" "$version"
done
```

To rebuild the models use Python with NumPy and scikit-learn. Put tokenizer.json and model.safetensors from [MinishLab potion-base-8M](https://huggingface.co/minishlab/potion-base-8M/tree/bf8b056651a2c21b8d2565580b8569da283cab23) into the data directory. Use [SQuAD train v1.1](https://rajpurkar.github.io/SQuAD-explorer/dataset/train-v1.1.json) as train.json. The scripts verify SHA-256 hashes. The training script loads the existing ranker module for feature extraction but trains fresh coefficients without using previous scores.

```sh
python bench/quantize.py "$D"
node bench/pairs.mjs "$D/train.json" > "$D/pairs.csv"
python bench/train.py "$D/pairs.csv"
```

For the paired generative test, generate ids.json using challenge.py and use scores-final.json from bench. Run paired.py in the data directory to create two independently shuffled packets. Readers see only their own packet. Generate answers0.json and answers1.json as arrays in packet order. Run paired.py grade to generate grade.jsonl. Use the rubric in README.md for grades.json. Run paired.py grade decode to create paired-results.json. The readers and grader are stochastic. Scores depend on their behaviour as well as retrieval. This is a development set, not an independent leaderboard result.
