# Study in Kettle Notes

Open Study in the sidebar, or More → Study flashcards on a phone. Create a Markdown note first. A line with spaces around the two colons makes one card.

    What invariant makes binary search work? :: The remaining range contains every possible match.

A note can instead have text properties called question and answer. A tag rule also turns a note without explicit cards into a title prompt with the note body as its reference. Disable this in Tag rules for a particular tag. Set the YAML checkbox study to false to exclude an entire note. Use unique prompts per note.

## Scheduling

The first matching tag rule wins. For example, #leetcode covers #leetcode/arrays. Inline and YAML tags are case-insensitive. Use the up arrow to give a rule higher priority. With no matching tag, explicit cards use Other explicit cards.

- #leetcode uses a 90% target, a 60-day cap and a 10-minute retry. Explain the approach, edge cases, time and space.
- #vocab uses a 95% target, a 90-day cap and a 5-minute retry. The two directions have independent schedules.

FSRS updates the next interval from your final rating. Again indicates a miss. Hard means successful but effortful recall. Good and Easy indicate success. The recall statistic counts successful repeat attempts divided by all repeat attempts, including short retries. First attempts are excluded. A target is a scheduling goal, not a guarantee. Save a changed rule to update due dates from the most recent rating.

## AI tutor

Open AI chat → Chat settings. With ChatGPT on supported desktop builds, a paired OpenAI bridge or a configured Ollama model, choose Study with this bot. Choose Quiz me for a new version of a question or answer the existing one. Evaluate asks the selected model to check your response. Compare its suggestion with the reference before rating. No code is executed. An offline wording comparison works without an AI connection.

A model request contains the question, reference, review style and any submitted answer. This can include the entire note for automatic cards. Bot exclusions apply. AI provider limits or charges can apply. Closing a session clears the typed attempt. Rules and progress are stored locally per account and vault. Markdown card content travels with notes. Scheduling history is separate and is not included in encrypted sync or a notes ZIP. Moving a note within Kettle preserves its schedule. Changing a prompt creates a new card identity.

## Databases

In a Base open Properties → Column settings → Property type. Use Text for question and answer, Checkbox for study, and Multi-select for tags. Status, Select, Relation, Number, Date and URL support other workflows. Types are shared between views in that Base. The database stores values in Markdown frontmatter. A relation links notes, without automatically creating a reciprocal column.
