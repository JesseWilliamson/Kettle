# Fillament 1.6.6 parity audit

Browser tests cover the floating graph, replay, confirmed link insertion, chat movement and character settings. Model endpoints were simulated. The loopback bridge was tested separately with a stub upstream. Mobile checks used emulation.

The comparison uses the Obsidian 1.15.1 desktop package, the supplied screenshots and the feature inventory in [PARITY.md](PARITY.md). Community plugin compatibility is outside scope. Fillament is independently implemented. These tests cover particular interactions and do not establish visual or behavioural identity.

The 1.3 interface intentionally takes its own visual direction. The compatibility comparison below concerns functionality.

## Changes and regression coverage

| Area | What changed | Checks |
| --- | --- | --- |
| Workspace | Sidebar navigation, quick actions, mobile dock, theme switch and graph toolbar | studio-test.cjs |
| Split collapse | Closing the last main tab promotes the adjacent tabs or graph while keeping nested groups | fill-tabs-test.cjs |
| Optional AI chat | Software-rendered 3D companion, note attachment, offline extractive replies, mocked Ollama transport. No live model verified. | chat-test.cjs |
| AI companion | Palette and motion persistence, live preview, draft retention and tab moves | blob-test.cjs and companion-test.cjs |
| Graph traversal | One pass on each canvas, resize and tab switch | trace-once-test.cjs |
| Folder organisation | Drag to move, F2 or context rename, empty folder and open-pane remapping, collision checks | folder-test.cjs and vault-test.cjs |
| Editor history | Shared document edits with independent pane histories, Source and Live mode changes, both redo shortcuts | editor-split-test.cjs |
| Bases | Calendar arithmetic, object operations, nested tags, lists and links | base-advanced-test.cjs |
| Canvas | Clipboard interchange, sizing gesture, group alignment and platform modifiers | canvas-test.cjs |
| Encrypted sync | Offline concurrent edits in two isolated Chromium profiles, a lost acknowledgement and conditional-write retry | sync/offline-race-test.mjs |
| Optional account server | Signed test tokens, state and nonce checks, SQLite isolation, logout, session lock and return to original account | accounts/test.mjs and accounts/browser-test.mjs |
| Command palette | Recent and pinned ordering, search, shortcuts and keyboard selection | prompt-test.cjs and chrome-test.cjs |
| Settings | Searchable categories, plugin pages and narrow screen navigation | settings-test.cjs, hotkeys-test.cjs and workflow-test.cjs |
| Quick switcher | Aliases, optional unresolved links and attachments, open to the right and in an existing pane | prompt-test.cjs and chrome-test.cjs |
| Workspace | Middle-click closing, grouped graph actions, history button state and ribbon sizing | chrome-test.cjs, tabs-test.cjs and dock-test.cjs |
| Split collapse | Closing the last main tab promotes the adjacent tabs or graph while keeping nested groups | fill-tabs-test.cjs |
| File explorer | Indentation, guides, hover expansion and keyboard focus | release-test.cjs and drag-content-test.cjs |
| Graph | Local gear, global timelapse wand, local pin menu and distinct tab icon | local-graph-test.cjs, graph-test.cjs and chrome-test.cjs |
| Modal editing | Vim and Helix status anchored outside the note | modal-editor-test.cjs and chrome-test.cjs |

## Reference comparisons still needed

Compare fuzzy command rankings, animation timing, keyboard focus after closing a dialog, light themes, and reduced motion across identical desktop viewports. Verify long names and disabled core plugins. A screenshot of one vault cannot establish equivalence across fonts or platforms.

## Highest priority remaining checks

| Area | Existing test entry points | Missing evidence |
| --- | --- | --- |
| Vault safety and encrypted sync | vault-test.cjs, journal-test.cjs, sync-server-test.mjs | Run against a live hosted service and two physical devices. Simulated gateway and object store tests cannot verify provider configuration or backup restoration. |
| Workspace | tabs-test.cjs, sidebars-test.cjs, drag-content-test.cjs | Move a pinned tab across both sidebars and multiple splits, reload, then verify order, focus and editor selection. Folders containing media, hidden entries or unsupported files are deliberately refused. Verify system permissions and power failure during multi-file moves. |
| Split collapse | Closing the last main tab promotes the adjacent tabs or graph while keeping nested groups | fill-tabs-test.cjs |
| Graph | graph-selection-test.cjs, local-graph-test.cjs | Compare label onset and node motion with a matched reference vault. Exercise two independently linked local graphs. The current design supports one. |
| Editor | editor-test.cjs, modal-editor-test.cjs | Verify composition input across panes, nested embeds, Vim mappings and Helix multi-selection on physical keyboards. Helix is a Fillament extension. |
| Canvas and Bases | canvas-test.cjs, base-grid-test.cjs, base-advanced-test.cjs | Test real OS clipboard exchange with Obsidian, unfamiliar schemas, embedded media, advanced date formatting and HTML/icon formulas. |
| Mobile and desktop | mobile-test.cjs, mobile-graph-test.cjs, native-test.cjs | Test installed offline launches and real touch keyboards. Validate the packaged desktop build with normal sandboxing. |

Publishing, URI and CLI workflows remain open in the inventory. Encrypted sync uses Fillament’s protocol. A successful local build alone cannot establish production readiness or service compatibility.
