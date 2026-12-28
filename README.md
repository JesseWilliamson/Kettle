# Learnbetter

Learnbetter is a chat-first knowledge assistant. You learn with Claude and import files. Claude asks you questions and interprets your answer, confidence and thinking, spoken, typed or drawn. What you show you understand, what you turn out to be missing or ask to keep, and what your files say, becomes a graph of propositions and the reasoning chains that connect them. When you learn a language, you can hear and practise its phrases, and your browser judges how you said them.

- **How it works:** [the graph, chats and API](cloud/GRAPH.md), [the teacher harness](cloud/TEACHER.md), [voice](cloud/VOICE.md) and [speaking practice](cloud/SPEECH.md)
- **Web app:** `ui/app/`, built with React and Vite into one file, `dist/index.html`
- **Server:** [`cloud/`](cloud/README.md), on AWS Lambda, S3 and S3 Vectors, deployed with [Terraform](cloud/terraform/README.md)

## Develop

Use Node 24.

```sh
npm ci --ignore-scripts
(cd cloud && npm ci --ignore-scripts)
npm run local              # http://localhost:8787, with local data
npm run dev:account        # the same, slower, for working on it: changes show when you save
```

Local chat uses canned replies until Claude is connected: run `ant auth login` and send a message again, or set `ANTHROPIC_API_KEY` and restart. Without either, a message containing "quiz" shows a sample question.

Kimi and the OpenAI models answer through OpenRouter: put `OPENROUTER_API_KEY=…` in `.env.local`. Without it only Claude is offered. `npm run dev:claude` never uses it.

Practising the phrases of a language needs [uv](https://docs.astral.sh/uv/) ([SPEECH.md](cloud/SPEECH.md)). With `ELEVENLABS_API_KEY=…` in `.env.local` a voice you choose says them, otherwise your browser's own.

## Test

```sh
npm test                                   # web app
(cd cloud && node build.mjs && npm test)   # server
```

## Also in this repository

The Markdown editor was removed on 26 December 2026; it is in Git history before that date. These parts were built around it and have not been moved to the new app:

- the Electron desktop shell (`electron.cjs`) and [iOS project](START-HERE.md), which load the web app but have no local account to sign in to
- [Learnbetterbot](kettlebot/README.md), [Factory](factory/README.md), [Pilot](pilot/README.md), [bot computers](computer/README.md), [desktop agents](ai/README.md), the [memory bridge](memory-bridge/README.md) and [retrieval benchmarks](bench/README.md)
- the server's notes storage routes, kept until existing notes have been exported
