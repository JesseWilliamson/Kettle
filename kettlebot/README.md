# Fillamentbot: local handoff preview

Fillamentbot is a separate app within this checkout. It does not use the Notes origin,
vault storage, chat histories, credentials or AI plan. This preview has no running
agents. It proves that the apps can hand off a bounded task without sharing a
filesystem, an account or a provider token.

1. Run `npm run build` and `npm run build:kettlebot`.
2. Open Notes (`dist/index.html`), then AI chat → **Export task to Fillamentbot**.
   Enter a title, one acceptance criterion per line and explicit repo source
   paths. No note or chat is attached. The file contains the exact fields entered.
3. Open Fillamentbot (`dist-kettlebot/index.html`) and import the task JSON.
   Review it, tick the confirmation and download a Factory issue.
4. The generated JSON is accepted by [the Factory issue pilot](../pilot/README.md).
   It does not start that pilot. Git and worker credentials remain on the
   separately configured, trusted Factory runner. Use synthetic data in previews.

Files are plaintext. The inbox is browser-local, capped at 50 tasks and has no
sync. A duplicate id and identical payload is a no-op; changing an existing id
is rejected. Factory still needs its own scope, worker and candidate review.

## Product direction

| Grok Bot reference | What Notes has today | Where Fillament should build it |
| --- | --- | --- |
| Recognisable animated roster, work states | Named per-vault bots, 18 shapes, motion toggle, response animation | Fillamentbot owns roster and actual queued, running, approval, blocked and done states. Notes shows a small presence view and highlights actual graph actions. |
| Persistent bot identity, memory and separate context | Device-local chat history; per-bot folder/tag exclusions; not cross-device bot memory | Fillamentbot owns explicit, editable per-bot memory. Share only the minimum task context with other bots. |
| Skills, teachable workflows, scheduled and event-driven routines | Chat and graph actions; local on-demand Factory developer tools | Start with manual, replayable task definitions. Add opt-in schedules with budget, stop condition, deduplication and a run ledger before event triggers. Only record named actions, never passwords or arbitrary keystrokes. |
| Coordinators and parallel specialist bots | Multiple local profiles and chat tabs, no general delegation | Fillamentbot owns assignments, bounded parallelism, cancellation and human escalation. Factory runs authorised software work using its own worker/reviewer contract. |
| Scoped tools, progress, artifacts and approvals | Review-before-apply note patches; separate Factory verification evidence | Typed, expiring, revocable capability grants. Show draft notes and changes, run artifacts and exact approval requests. Invalidate approvals when the underlying payload or patch changes. |
| Dedicated computer, connector access, mobile continuity | App-local bridges; ACP is a trusted local executable, not a sandbox; no remote takeover | Connectors first. Add opt-in isolated workers only where justified. Keep default Notes local: no unattended full-vault or OS access. Cross-device task sync and phone approval precede live workspace takeover. |

References: [Grok Bot design](https://grok.com/news/designing-grok-bot) and [launch](https://forum.cursor.com/t/introducing-grok-bot/168053). These are work-agent features, not Grok's older character companion product.

Protect the product boundaries: Notes owns files, access rules and note-edit approval.
Fillamentbot owns bots, runs, routines and inter-app coordination. Factory owns software
changes, verification and approval gates. A bot ID is not permission. The pilot
does not grant compute access, copy tokens, expose a network endpoint or auto-run.
