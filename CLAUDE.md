# Fillament agent rules

- Commit after every change the user asks for, as soon as it works and its tests pass: one commit per request, with a message that says what changed and why. Don't leave finished work uncommitted. Committing doesn't mean pushing: push only when asked.
- Try changes on the local dev server (`npm run dev:account`, http://localhost:8787) before deploying. Deploy to fillament.xyz only when the user asks.
