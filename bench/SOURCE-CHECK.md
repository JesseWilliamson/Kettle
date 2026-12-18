# Kettle Notes · Check sources

In AI chat, connect a model, enable Vault and select **Check sources**. Open Matched quotes under the answer to compare its claims with the passages. The request chain shows follow-up searches, review and citation corrections. This mode permits up to six lookups and eight model requests per question. Use it for questions where the extra time and model usage are worthwhile.

## Final answer accuracy

| LongMemEval-S sample | Single pass | Check sources | Checked model calls |
|---|---:|---:|---:|
| Across sessions | 1/3 | 2/3 | 14 |
| Temporal reasoning | 7/7 | 7/7 | 20 |
| Knowledge updates | 2/2 | 2/2 | 6 |
| Total | 10/12 | 11/12 | 40 |

One additional answer was correct, at 28 additional calls across the sample. One multi-session answer still failed. Call counts measure usage frequency, not token cost.

## How to interpret this pilot

We selected questions by deterministic hash from three categories, excluding the 125 questions previously used for answer grading. Earlier retrieval work used the broader corpus. Each session became a dated note. Both conditions started with the same eight passages capped at 1,500 characters each. Separate reader agents answered once or used Kettle's lookup and review functions. An independent grader received shuffled answers with citation numbers removed and graded against reference answers. Reader variation and the small sample limit conclusions. This is an internal pilot, not an official leaderboard result.

The checked readers supplied 23 matching quotes. Matching confirms text appeared in a supplied passage. A quote can still be irrelevant or misinterpreted. The mobile integration test used a simulated provider and exercised graph traversal, reading a note, searching memory, draft review, rejecting an invented quote and accepting a correction.

The source archive includes bench/loop-results.json for paired results, loop-data.py for sampling, loop.ts for stepping through model replies and loop-grade.py for grading preparation. The dataset and live model responses are excluded.
