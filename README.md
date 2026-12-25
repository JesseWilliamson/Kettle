# Fillament 1.6.12 preview

Fillament is an independent local Markdown workspace for Linux, desktop browsers and phones. It uses React, TypeScript, shadcn/ui, Tailwind CSS, Radix UI, Electron, CodeMirror 6, D3 Force, PDF.js, Marked, KaTeX and Vite. This is a preview with partial Obsidian compatibility. Start with a **copy of your vault**. See [PARITY.md](PARITY.md) for evidence and open issues.

## Repository map

Use Node 24. Run `npm ci --ignore-scripts`, then `npm run build` for the web client. For desktop, install Electron's binary with `node node_modules/electron/install.js` before `npm start`.

- [Study](STUDY.md) and [iOS](START-HERE.md) share the Notes client. Run `npm run ios:sync` before opening Xcode.
- [Fillamentbot](kettlebot/README.md) accepts scoped tasks. Build it with `npm run build:kettlebot`. [Factory](factory/README.md) and [Pilot](pilot/README.md) have separate execution and review controls.
- [Memory bridge](memory-bridge/README.md) and [retrieval benchmarks](bench/README.md) include local agent tools and evaluation scripts. Run `npm ci --ignore-scripts` inside memory-bridge before its tests.
- [Bot computers](computer/README.md) include [Modal](computer/MODAL.md), [remote development](computer/DEVELOPMENT.md) and [app builds](computer/BUILD-APPS.md). The optional personal ChatGPT desktop build uses plan sign-in for chat and computer prompts. Run `bash ai/install-chatgpt.sh` and rebuild, then use `KETTLE_LOCAL_CHATGPT=1 bash package-linux.sh` on Linux x64. Modal requires separate credentials and can incur compute charges.
- [AWS and Neon](cloud/README.md) includes [Terraform](cloud/terraform/README.md) for Sydney. Build the web client first, then run `cd cloud && npm ci --ignore-scripts && node build.mjs && npm test`. Configure Neon Auth separately. No deployment runs on push.

## Browser chat

Open **AI chat → Open ChatGPT** to use your OpenAI account in a separate tab. You can [copy a question and selected notes](ai/README.md#chat-in-the-browser) to paste there. Fillament never puts the question or note contents in the link. The hosted site needs no model installation, API key or pairing token.

## Desktop bots and local agents in 1.6.12

Open **AI chat → Chat settings → New bot**, give it a name and press **Create bot**. Pick a folder or tag from the suggestions, or type a value and press Enter. Use **Customise blob** to change this bot’s appearance. The header switches bots. Each chat remembers its bot. Switching with messages or a draft starts a separate chat. Profiles and restrictions are saved locally per vault and account.

Folders match vault-relative paths. Excluding `Work/Clients` covers subfolders and leaves `Work/Clients2` available. Tags match inline hashtags and YAML tags. Excluding `#private` also excludes `#private/family`. Both comparisons ignore case. Update rules when you rename paths or tags.

Drag Markdown notes from Files or an open tab into the chat to attach them. You can select several files and remove each chip separately. **Vault on** lets the bot search and read other allowed notes. It starts on for ChatGPT. Select **Attachments only** to limit context. Expand **Vault sources** below a reply to inspect which paths Fillament shared. [Read about context and plan usage](ai/README.md#reading-and-editing-notes).

Ask any bot to edit an existing note, then review the proposed text and choose **Apply edit** or **Dismiss** for each file. Without a model, attach notes and use `/append Check the forecast` or `/replace Friday => Saturday`. If the note changes, request a fresh edit.

Excluded notes cannot be attached or used as paths in **Find connections**. Changing exclusions starts a fresh model context. Previous chats remain readable until you delete them. Rules do not redact text you type, copies or links inside allowed notes, or anything already sent. External ACP agents can read files directly, so ACP is unavailable for bots with exclusions.

In the desktop app, choose **Chat settings → ACP** for a list of installed agents, or browse for a custom executable and enter arguments one per line. No JSON is required.

For personal, noncommercial desktop use, run `npm run setup:chatgpt` after `npm ci`, then `npm start`. Choose **AI chat → Chat settings → ChatGPT → Continue with ChatGPT** to use an eligible ChatGPT plan without an API key. Use **Test model** to verify a reply without sharing a note. See [ChatGPT setup and usage](ai/README.md#chatgpt-plan-on-desktop).

## New in 1.6.9

Desktop chat supports ACP v1 over stdio. See [agent setup and prompt configuration](ai/README.md). The web client has no local executable bridge.

The [verification runner](factory/README.md) and [issue pilot](pilot/README.md) are on-demand developer tools. For a downloaded source archive, initialise a local Git repository and commit the source before running the issue pilot. Never commit agent profiles, credentials or vaults. Run npm run test:factory and npm run test:pilot for the offline exercises. No scheduled jobs or cloud resources are created.

## New in 1.6.6

**AI chat** opens your conversation. Use + to start a separate chat in the same sidebar or open **New AI chat tab** from Commands or the move menu. Each tab keeps its draft. Use the history clock to search questions and replies, rename conversations, resume a closed chat or confirm deletion. Chats and drafts are stored in IndexedDB for this vault on this device. Replies can contain excerpts of private notes. History is outside encrypted sync. Pairing tokens stay in memory. Closing a tab is separate from deleting a conversation.

Settings → AI companion has 18 shapes. Randomise shuffles all 18 palette colours, chooses a different shape and keeps names. Undo restores the previous selection and colours. Reset all restores the defaults while keeping names. Turn off Motion to skip the reels. The workspace shortcuts highlight on hover and keyboard focus.

Choose Settings → AI companion to name each character and set its colour. Names are optional and appear in the chat header. The blue circle is the default for new profiles. The 18 3D companions use flat colours and react to chat activity. They occasionally glance towards a recent cursor position during idle time. Clicks, taps and drags have no effect. In Settings → AI companion, set Motion to Off for a static character. Choose one of 18 swatches or open Custom colour to mix a shade or paste a hex value.

Find connections uses your companion’s colour in both graphs. It highlights each route once, holds it steady and fades out. Replay path starts another pass on demand. The floating preview keeps the neighbourhood visible when you add a suggested link. See [COVERAGE.md](COVERAGE.md) for open work.

## New in 1.6.0
 
Closing the final main tab expands the adjacent group with its active tab and ordering intact. The global graph uses neutral note colours by default. The local root retains its highlight.

Search, AI chat, Graph view and Commands live in the sidebar. Change appearance at the bottom. Graph centre strength now defaults to 0.2, up from 0.1. Custom strengths are preserved.

### Floating graph and AI chat

Use the orbit icon in a note or search Commands for **Toggle floating local graph**. Drag the title bar to move the panel. Zoom, fit, collapse or close it. Select a node to open that note.

AI chat opens beside Backlinks. Drag the sparkle tab between panes to keep your conversation and draft. Under Settings → AI companion, choose from nine characters and adjust colour and motion.

Choose **Find connections** on a linked note to trace nearby paths locally in the preview and graph. Replay a path or confirm a suggested link to append it to your note. This works without a model.

In the standalone offline file and compatible desktop builds, built-in answers extract passages. For generation, choose Ollama or the [OpenAI bridge](ai/README.md) in Chat settings. The optional bridge uses Node 24 and your own API key on the same computer. API usage can cost money. Only enter the session pairing token in Fillament. Check attached content before sending it to a model. The optional noncommercial desktop build also supports [Continue with ChatGPT](ai/README.md#chatgpt-plan-on-desktop).

## From 1.3.0

This release introduced compact file tabs, note metadata, floating graph controls and a mobile dock. Use the sun or moon to switch appearance. Open Settings to change the accent or choose a vault theme. The title bar, note actions and graph toolbar are in ui/Workspace.tsx. Shared button styles use the shadcn/ui component in ui/button.tsx.

## From 1.2.5

Drag a folder onto a directory or press F2 to rename it. Hidden entries, attachments, unsupported entries, collisions and moves inside the folder itself are blocked. Always back up a real vault first. Split editors now map changes into the other pane while keeping separate undo histories. Bases adds object operations and ISO durations. Canvas adds group alignment, Shift-marquee selection and sized card creation with Ctrl or Cmd and a drag.

The source archive includes a separate account pilot in accounts/. Read accounts/README.md for the Cognito template, service configuration, validation steps and open launch requirements. The packaged desktop app and existing private web deployment retain the original sync service.

## Workspace changes

Open the command palette with Ctrl P. Settings → Command palette lets you pin and reorder commands above the recent list. Ctrl O searches files and aliases. You can filter attachments and unresolved links under Settings → Quick switcher. Press Ctrl Enter for a new tab, Ctrl Alt Enter for a split on desktop, or Shift Enter to create a note.

Middle-click a tab to close it. The graph pane menu contains the move and maximize actions. The global graph wand starts the timelapse. Local graph settings are separate. The Vim and Helix indicators stay at the bottom of their pane while the note scrolls.

## Run

- **Web app** · Sign in at [fillament.xyz](https://fillament.xyz). My notes opens an empty workspace on first use. Create a note, or use Import files to preview Markdown, text, Canvas, Base and supported media from files, folders or ZIP archives. Fillament numbers duplicate names. Check links to renamed files after importing. To make a backup, select Export notes and attachments as ZIP from the vault menu.
- **Offline use** · My notes saves to the current browser profile first. Open Account sync to check status, retry, or enable offline launch on a trusted device. Offline launch lets anyone using this browser profile open local notes without signing in. Sign-out disables offline launch and leaves local files and recovery history on disk. Clearing browser data can erase unsynced edits.
- **Linux x86-64** · Extract the Fillament Linux archive. Open the extracted Fillament folder and run `./fillament` (or the original `./slate`) in a graphical desktop session as a regular user. Keep the other extracted files beside the executable. The build is unsigned. Use your distribution’s supported Electron sandbox configuration.
- **Browser** · Download the standalone Fillament HTML file and open it in current desktop Chrome or Chromium. Local folder editing requires the File System Access API and write permission. Folder observers depend on browser support. Some shortcuts are reserved by the browser.
- **From source** · Use Node 24. Run `npm ci`, `npm run build`, then `npm start`. Electron downloads its runtime on first use. For browser development run `npm run dev`. The shipped offline HTML is also in dist/index.html. Run `bash package-linux.sh` after building to package Linux x86-64.
- **Verification** · Run `npm test` after building to check the renderer, browser filesystem and data models. Tests default to a Linux headless Chromium binary. Set CHROME to use an installed Chromium executable. Run `npm run test:desktop` on a Linux desktop for temporary-folder Electron tests. An external editing conflict is deliberately triggered. The HTTPS viewer test uses an intercepted local response.

## Encrypted sync

On the AWS site, My notes syncs automatically after saves, on reconnect and when you return to the app. Sign in with the same account on a second device. Fillament manages this encryption key and can decrypt the cloud copy. Concurrent edits are preserved as conflict copies. The 12 MiB limit includes encoded attachments and sync history.

Use Switch vault → On this device for previous browser files. If you edited a bundled notebook in an older version, Settings → Files & links offers a ZIP export of that earlier workspace. Files in that vault and external folders stay separate from My notes. To copy them into My notes, export a ZIP from the original vault, switch back and import it.

For manual recovery-key vaults, open On this device or a folder. In Settings → Sync → Encrypted sync, sign in if prompted. Choose Create new on the first device, save the generated recovery key separately, then confirm and create the encrypted vault. On the other device use Join existing and enter the same key. Sync now is manual. Use it on the sending device and then the receiving device.

Start with a small test vault. The 12 MiB encoded snapshot includes notes, canvases, bases, new supported attachments and metadata. Existing attachment edits and deletions require manual reconciliation. File names and contents are encrypted before upload. This does not encrypt the local folder, browser storage or local recovery records. The key lives in memory and must be re-entered after restart. There is no key reset. See [the sync guide](sync/README.md) for conflict, trust and recovery details. The service has not been independently audited.

## First session

To edit an existing folder in place, select Settings → Files & links → Open folder as vault. Choose a folder, including an empty one. Reopen external folders when you restart Fillament. The folder identity is used to restore tabs, bookmarks and named workspaces.

| Action | Controls |
| --- | --- |
| Create a note | Ctrl N, then enter Folder/Name |
| Switch file or create from a missing name | Ctrl O |
| Find commands, recovery, layouts and export | Ctrl P |
| Switch between reading and editing | Ctrl E |
| Live preview, source or reading | Three dots above the note or the status control |
| Link a note | Type two opening square brackets |
| Preview a link | Ctrl or Cmd hover in the editor, hover in reading view |
| Explore the graph | Ctrl G, scroll to zoom, drag a node or pan the background. Larger global graphs fit the desktop pane on first open. Small graphs and local graphs start at 1×. Right-click the background and choose Fit graph, or press 0 with the graph focused. Zoom is saved separately for global and local views. |
| Browse graph nodes by keyboard | Focus the graph and press Enter or / |
| Open a local graph | Ctrl P, then Open local graph. Use the pin in the floating window to hold the current note. The gear opens filters, groups, display and forces. These settings persist separately for each vault |
| Split right or down | Right-click a Markdown file. Ctrl-click the reading button for a paired view |
| New tab, reopen closed tab | Ctrl T, Ctrl Shift T |
| Select or reorder a focused tab | Arrow keys, Home or End. Hold Shift with left or right to move the tab |
| Split and merge | Drag an editor tab, file, graph or either sidebar’s tool to a highlighted edge. Drop in the centre to merge. Drag the divider to resize |
| Graph tab | Open the graph from the ribbon or double-click the split graph header |
| Pin or close related tabs | Right-click a tab. Drag to reorder |
| Rename or move | F2, or drag files onto a folder |
| Select files | Shift-click a range or Alt-click individual files |
| Search | Ctrl Shift F. Try tag:#design, path:Notes, task-todo: or a quoted phrase |
| Open settings, themes and hotkeys | Ctrl and comma |
| Bold or italic | Ctrl B or Ctrl I |
| Restore theme defaults | Ctrl Shift 0 |

### Notes and metadata

Set a daily folder, date format and template in Settings. The daily note format accepts common tokens such as YYYY/MM/YYYY-MM-DD. Templates support {{title}}, {{date}}, {{time}} and formats such as {{date:dddd, D MMMM YYYY}}. Use Ctrl P for unique notes, selection extraction, slides or printing. Separate slides with a line containing three hyphens.

Use the right sidebar for links, headings, footnotes and typed properties. Read-only complex YAML can be edited in source mode. Bases supports tables, cards, lists, Kanban, formulas, summaries, grouped views and nested filters. Shift-click in a table to extend the selection. Copy or paste spreadsheet ranges as tab-separated values. Only visible rows in a group can be selected and an edit is limited to 5,000 cells. Canvas supports text and file cards, groups, connecting cards, label and endpoint editing, object alignment, snapping, image groups, touch zoom, note conversion and PNG export. Double-click an edge to edit its label. Select it and press Delete to remove it. Complex documents can differ from Obsidian.

### Appearance

Use Settings → Appearance to choose Default, Dovetail, Folio, Mulberry or Alpine and switch between light and dark. To import a trusted local theme, use the upload button and select theme.css together with its optional manifest.json. Add CSS snippets separately and turn them on individually. The desktop and folder versions discover themes and snippets under .obsidian without rewriting their configuration. Only a subset of the Obsidian CSS variables and selectors is mapped. Remote stylesheets, network fonts, scripts and community plugins are unsupported. The themes folder includes all four CSS and manifest pairs. Core plugins controls which built-in tools appear.

### Local files and privacy

- Opening a folder enables direct autosaves. Close other writers first. Fillament checks the last known contents before writing. External change notices are advisory. Reload from disk only after saving or exporting any wanted edits.
- Recovery versions are kept in the device’s app profile and may outlive a folder. Ordinary snapshots are taken at most once per minute per edited file and kept for up to seven days, 30 per file. Use the recovery setting to disable ordinary snapshots. Conflict and trash records can include sensitive or deleted text. Clear them explicitly under File recovery. Restoration creates a copy.
- Multi-file moves check for conflicts and record intended changes before modifying disk files. The move is not atomic. If interrupted, export both sets of affected files and review them before clearing the pending move. Keep independent backups. Browser storage quotas, clearing profile data or storage eviction may remove recovery information.
- Linux requests system trash. The browser copies trashed files to .trash. Export notes as ZIP includes indexed .md, .canvas and .base files only. Use Export notes and attachments as ZIP for a combined backup of up to 150 MiB. Back up hidden configuration separately.
- In a folder vault, drop a supported file on a Markdown note or choose Insert attachment. Recording requires a microphone and saves local WebM audio. Each attachment is limited to 50 MB. PDF support includes page navigation, search, outlines, password prompts and page links. Some fonts, encodings and codecs are unsupported.
- The desktop Web viewer command opens a separate temporary HTTPS window without the vault bridge. Visiting a site makes network requests to that site. Opening normal external links uses the system browser. Editing notes does not require a service account.

### Release scope

The target is a familiar desktop workflow. Pixel identity, all Markdown extensions, complete graph physics, all Canvas and Bases semantics, Obsidian Sync, Publish, physical mobile device behaviour and native Windows/macOS releases are outside the verified build. Test the features you depend on before relying on Fillament.

## Editor keybindings in 1.2.3

Open Settings → Editor → Editor keybindings. Choose Standard, Vim or Helix. The same options are available in the command palette and the editing mode menu. The preference applies to Markdown editors across panes. Standard is the default.

- Vim uses the Replit CodeMirror Vim extension. Try gg, w, dd, u, i, Escape, / and :w. Fillament keeps its normal autosave behaviour.
- Helix starts in Normal mode. Press w then d to delete a word, x to select a line, v to extend, i to insert and Escape to return to Normal. Press % then s, enter a regular expression and press Enter to select matches. Press c and type to replace them together. Helix implements a subset of commands.
- In Live Preview choose Visible, Hidden or Source for YAML properties. Source mode always shows the entire document. Settings also controls line numbers and automatic pairs.

## Fillamentbot collaboration preview

[Open the handoff guide](kettlebot/README.md) to export a scoped task from Notes,
review it in a standalone Fillamentbot workspace and download a Factory issue.
The preview is local and manual; it does not launch or host agents.
