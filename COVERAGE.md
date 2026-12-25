# Fillament feature checklist

**Preview.** This is a source review of the 1.6.6 work in progress. A checked box means an implementation exists. See [PARITY.md](PARITY.md) and [AUDIT.md](AUDIT.md) for test scope and earlier results. Keep a backup and use a copy of your vault.

## Workspace and editing

- [x] React, TypeScript, Radix, shadcn/ui and custom components. The current sidebar layout replaces the original top bar. Appearance includes four themes, light and dark modes, local CSS and snippets.
- [x] Rounded tabs, overflow, middle-click close, nested splits, dragging between sidebars and editors, graph tabs and expansion of an adjacent group when the main tab set empties.
- [x] Markdown in CodeMirror 6 with source, live preview and reading views. Vim and selection-first Helix bindings, command palette, hotkey filters and settings.
- [x] Large sample vault. Open the app with `#harbour` appended to its URL for 972 linked sample files.
- [x] Canvas supports groups, card types, edge editing and export. Bases supports table, cards, list and Kanban views, property edits, filters, formulas and summaries.
- [ ] Check pinned tabs across nested splits and reloads, multi-window focus, editor composition, advanced modal commands, complex YAML and Markdown round trips, unfamiliar Canvas fields, native clipboard behaviour and the remaining Bases functions.
- [ ] Compare commands, menus, focus, timing and core workflows with a matched Obsidian vault. Publishing, URI and CLI workflows remain open. Fillament is an independent implementation with a deliberate visual redesign. Obsidian plugin compatibility is excluded by request.

## Graph and optional AI

- [x] Global graph with neutral default nodes, local root highlight, directional links, depth, filters, pinning, zoom-dependent labels, drag inertia and animated new nodes. Centre force defaults to 0.2. Resize and depth regression tests exist.
- [x] Draggable floating local graph with zoom, fit, collapse and note navigation. Find connections traverses local Markdown links, shows a single steady sweep and asks before inserting a link. Replay is a manual action.
- [x] Right-sidebar chat moves between panes with its draft. 18 flat-colour 3D companions have separate greetings, gaze and mood responses. Preset swatches come first, with a separate custom colour panel.
- [x] Built-in local text extraction and graph search work without a provider. Generative chat can use Ollama or the [OpenAI bridge](ai/README.md) with a user-supplied API key. Connection suggestions use local graph paths.
- [ ] Verify graph labels, forces, selection and animation timing side by side on large vaults. Only one independently linked local graph is supported. Check avatar performance on physical phones.
- [ ] Validate live provider calls and network permissions. ChatGPT sign-in is optional on desktop. Verify browser consent, token refresh and a completed response with an eligible account. Hosted plan usage and separate paid AI entitlements remain unavailable.

## Release and operations

- [x] Private web preview, mobile web interface, standalone HTML and Linux x86-64 Electron package. The software factory investigation produced a proposal.
- [x] Opt-in end-to-end encrypted snapshots with conflict handling. The [account pilot](accounts/README.md) contains a separate OIDC and SQLite service. The private preview relies on host identity.
- [ ] Verify real account login and device recovery, cross-device sync, interrupted writes, attachment changes, rollback and backup restoration. Local working files can remain plaintext. The snapshot limit is 12 MiB of encoded plaintext.
- [ ] Set up production hosting and account lifecycle, plan selection, checkout, subscription changes, payment events and access enforcement. No AWS or Neon production deployment or active billing is established.
- [ ] Test physical phones, installed offline launches, accessibility, signed desktop packages and updates. Implement automated release checks and rollback from the factory proposal before a production rollout.
