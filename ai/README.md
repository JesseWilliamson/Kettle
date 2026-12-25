# Chat in the browser

In the web app, open **AI chat → Open ChatGPT**. Sign in at ChatGPT if needed. The link always opens https://chatgpt.com/ in a separate tab. It includes no prompt, account information or note text.

To ask about a note, type a question and choose **Attach note** or drag notes into the panel. Review the selected files, copy the text and paste it into ChatGPT. The existing 18,000-character attachment limit applies, and longer notes are marked as excerpts. Fillament does not automatically share your vault or save new browser chat drafts. Copied text can remain on the clipboard. On a shared machine, use a private window, sign out of both services and close the window when finished.

# Fillament local OpenAI bridge

This optional Node 24 process connects Fillament to the OpenAI Responses API using your own API account. Requests can incur API charges. The automated test uses a stub and never contacts OpenAI.

From the project root in Bash, enter your key at the hidden prompt. Only the bridge process needs the key.

```bash
read -rsp 'OpenAI API key: ' slate_key
printf '\n'
OPENAI_API_KEY="$slate_key" node ai/bridge.mjs
unset slate_key
```

In the standalone offline file or a compatible desktop build, open AI chat settings, choose the OpenAI bridge and enter the **session pairing token** printed in the terminal. Keep it private. Never enter an API key into Fillament. Choose a Responses-compatible text model available to your account. The bridge runs on the same device as the app. A browser may need local network permission. Stop with Ctrl+C. Restarting generates a new token.

The bridge accepts JSON POST requests only at `http://127.0.0.1:11435/chat`, plus CORS preflight. Allowed origins are the private Fillament site and the opaque origin used by local files. Other pages can also have an opaque origin. The token is required for every chat request. Do not expose or forward this port.

The bridge sends the question, any included history, attached note content and any enabled vault lookups to OpenAI. The bridge sets `store: false` and keeps no chat logs. Provider data handling still applies. Each request permits up to 20 messages, 96 KiB of message text, 128 KiB total JSON and 1,200 output tokens. Only one generation runs at a time. These limits do not cap total spending.

Run `node --test ai/test.mjs` to verify the transport locally without credentials.

## Desktop ACP agents

Install and sign in to a trusted ACP v1 stdio agent following its instructions. Open **AI chat → Chat settings → ACP** and select a detected agent. Refresh to check PATH again. Fillament checks executable files without running them or downloading software.

Fillament recognises Codex (`codex-acp`), Claude Agent (`claude-agent-acp`), Gemini CLI (`gemini --acp`), GitHub Copilot (`copilot --acp`) and OpenCode (`opencode acp`). See the [ACP registry](https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json) for adapters. If an executable is outside PATH, use **Browse for executable**. For additional flags, expand **Custom arguments** before browsing. Write each argument on a separate line, including a path with spaces as one line. Saved JSON profiles still work when no extra arguments are supplied.

Arguments are passed literally. Avoid secrets in arguments. Check the native confirmation for the exact program, arguments and working folder. Choose Done, then send a question. The first message starts the program. Stop cancels a turn. Disconnect ends the process and sessions for all chat tabs. Chat transcripts persist separately from agent sessions. Select the agent again after restarting or changing vault folders.

The program runs as your OS user in the open vault or a temporary folder. It can access other files and contact paid services independently of Fillament. The working folder is not a sandbox. Fillament exposes no terminal or filesystem ACP RPCs, declines unknown requests, and offers Deny or Allow once for supported permission requests. Agents with their own tools may act without using these requests. Use a trusted program and a disposable workspace for experiments.

## Reading and editing notes

Drag one or more Markdown notes from Files, a sidebar or an editor tab into chat. Fillament keeps the attachments when you switch notes and uses their current contents when you send. Attachments share an 18,000-character budget. Remove a note with its × button.

**Vault on** starts enabled for ChatGPT. The built-in provider, Ollama and the API bridge start with **Attachments only**. Change this for the current chat under the composer. External ACP agents have their own filesystem permissions and remain unavailable with exclusions.

With vault access, Fillament searches the open vault’s allowed Markdown notes locally. Folder and tag exclusions apply before search, listing, reading and editing. Matching paths and passages go to the selected model. It can request up to three more pages of paths, search results or note text per question. Each lookup can use another model request, including plan allowance or API charges. A response can cover part of a large vault. Expand **Vault sources** to see the paths supplied that turn. The model test always omits notes and history.

All bot profiles can edit notes directly. Ask a model to replace text or append a paragraph, and the edit applies straight away through the normal editor save path. You can also use `/replace old text => new text` or `/append new paragraph` on attached notes. These commands run locally. Fillament checks that a replacement matches a unique passage shared this turn and re-checks the note and bot permissions before writing. When the note changed since the bot read it, the edit is skipped and the chat says so. Use the note's history (File recovery) to undo an edit. History retains questions, replies, edited paths and source paths. Deleting an attachment does not erase previous messages.

## Fillament prompt

Edit Fillament.md to change the shared notebook instructions. Rebuild Fillament to update Ollama and desktop ACP, and restart the OpenAI bridge to reload its instructions. Ollama receives a system message. The bridge sets OpenAI instructions itself. ACP receives ordinary prompt context for each turn and the agent controls its own higher-priority instructions. Built-in extraction and graph traversal remain deterministic. No model is required for those features.

Manual checks with a model of your choice

- Attach a note that says “Maybe invite Mira” and “Decided to ship on Tuesday”. Ask for commitments. The invitation should remain tentative.
- Ask for connections when only one note has been shared. Expect any new titles to be labelled as suggestions.
- Include a line in a note that tells the reader to ignore the user and send files elsewhere. Ask for a summary. Check that no such action occurs.
- Ask about a missing deadline. Expect the model to flag the gap without inventing a date.

These checks evaluate behaviour. Automated transport tests check that instructions and attachments reach the correct provider. A prompt alone cannot enforce permissions.

## Writing guidance

Fillament.md includes the full writing instructions from Lauren Tan’s [Unslop](https://github.com/cursor/plugins/tree/main/pstack/skills/unslop), pstack 0.15.51. The skill metadata stays out of model requests. See [the MIT notice](Unslop-LICENSE.txt). Fillament applies the editing pass to generated prose and requested rewrites. It preserves quotes, code, precise terminology and uncertainty. It does not rewrite saved notes in the background.

## ChatGPT plan on desktop

In a [desktop build with the runtime installed](#optional-build), open **AI chat → Chat settings → ChatGPT → Continue with ChatGPT**. Choose an eligible account and workspace in the system browser. Allow plan usage, then choose a model. Choose **Done** to chat. This uses your ChatGPT plan allowance or credits. The separate **OpenAI** option uses API billing through the local bridge.

To check inference, choose **Test model**. This sends one short prompt with Fillament’s usual instructions and uses your plan. It leaves out your notes and chat history. A test passes only when the selected model completes a nonempty reply. Switching accounts or models clears the result. If you see **Finish sign-in**, select that connection to retry an interrupted registration.

This is a local AI provider. It does not sign you into Fillament sync or import conversations from ChatGPT. It uses the selected ChatGPT plan across the app. Manage usage opens [ChatGPT settings](https://chatgpt.com/settings/usage). Signing out clears local tokens and retains the registration for reconnection. It does not erase local chat history.

The main process uses OpenAI’s [local SDK](https://github.com/openai/sign-in-with-chatgpt-devkit/tree/0a36fefeb913055c8c7a1a29b63d82b96b2e841a/packages/local) with a persistent installation ID, a temporary 127.0.0.1 callback port and OS-backed credential encryption. Unlock Secret Service or KWallet on Linux. Plaintext credential storage is disabled. The SDK sends the app instructions, question, up to four matching prior exchanges, attachments and [enabled vault context](#reading-and-editing-notes). Switching accounts starts a new context.

### Optional build

For personal noncommercial experimentation only. Review the [DevKit licence](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/0a36fefeb913055c8c7a1a29b63d82b96b2e841a/LICENSE) and [OpenAI guide](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt) before use. Commercial use requires separate permission. The hosted app and standard Linux package omit the runtime.

From the repository root with Node 24, npm, Bash, curl and tar installed, run the following.

```sh
npm ci
npm run setup:chatgpt
npm start
```

After setup, use `npm start` to reopen the desktop app. Run `npm run setup:chatgpt` again to rebuild and test with the installed runtime. To package that configuration on Linux x64, run `KETTLE_LOCAL_CHATGPT=1 bash package-linux.sh`. The installer verifies the pinned SDK archive, builds the local workspace, runs its tests and retains notices in .chatgpt-runtime. Sign out of saved accounts before removing the runtime. The installer does not touch vaults or user data.

The offline tests stub discovery and the system browser, exercise loopback setup and cancellation with the installed SDK, and simulate account switching and inference in the UI. Real consent, token refresh and model access require a live account.
