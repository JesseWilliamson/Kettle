# Fillament compatibility and release checks

**Release decision · Preview.** Test against a copy of a vault. A Markdown-compatible editor can still change links, metadata or canvas data when it saves. Keep a separate backup of the full folder, including attachments and hidden settings.

## What counts as evidence

The comparison target is [Obsidian Desktop 1.15.1](https://obsidian.md/changelog/), the public release dated 12 November 2026. The [core plugin list](https://obsidian.md/help/plugins) and [reference scenarios](RESEARCH.md) define the comparison. Current help pages can include behaviour added after a specific build. Running Obsidian community plugins is excluded from this comparison. Catalyst previews and platform-specific behaviour need separate testing.

A passing scenario covers exactly the interaction it asserts. A visible menu, an API stub, a similar screenshot or a matching file extension cannot establish feature parity. The tests exercise Fillament against expected behaviour. No automated side-by-side comparison with the Obsidian binary was performed.

## Verification

Build first with `npm ci` and `npm run build`. Keep a clean browser profile and use synthetic or backed-up data.

| Command | Coverage | Limits |
| --- | --- | --- |
| `node vault-test.cjs` | Temporary folders, Electron filesystem handlers, attachment validation, session isolation, BOM/CRLF, relative links and rename | Electron windows and OS dialogs are mocked. |
| `node journal-test.cjs` | Restart a disposable Chromium profile, test snapshot cleanup, vault isolation and interrupted moves | A controlled restart is different from power loss during I/O. |
| `node test-search.cjs` | 31 search queries, result location, invalid expressions and a pathological regular expression | Coverage is limited to the tested syntax and fixtures. |
| `node editor-test.cjs` | Mode changes, undo, callouts, embeds, code, math, footnotes, tasks, YAML, tables, folding, media controls and external requests | A rendered media control does not prove codec support. |
| `node graph-test.cjs` | Filters, groups, scope, chronology and interaction | Creation time can fall back to scan order. |
| `node views-test.cjs` | Base projections, typed edits, preserved comments, Canvas editing, labels and undo | Small known YAML and JSON fixtures. |
| `node workflow-test.cjs` | Daily note settings, extract selection, PDF navigation and search, password prompt and simulated recording | Uses a fake microphone and synthetic PDFs. |
| `node hotkeys-test.cjs` | Shortcut assignment, conflict resolution, persistence and reset | OS-reserved shortcuts still need testing on each target desktop. |
| `node themes/check.cjs` | Four bundled themes, both light and dark, snippets and reset | Third-party theme selectors differ. |
| `node test.cjs` | Browser smoke tests of navigation, tasks, backlinks, split editing, workspace commands, canvas, table and theme | Small fixture. A command that opens successfully does not establish every option. |
| `node release-test.cjs` | Independent browser regressions listed below | Synthetic notes, 1440 × 900 desktop viewport. Run `SLATE_CHECK=graph node release-test.cjs` to isolate the graph. |
| `node properties-test.cjs` | Property types and metadata changes | Complex YAML editing remains limited. |
| `electron viewer-test.cjs` | HTTPS fixture, origin restrictions, temporary session, no vault bridge | The fixture uses a test response. No public site was loaded. |
| `npm run test:desktop` | Electron renderer, preload and native folder backed by temporary files | The test supplies a folder path in place of interacting with a real directory picker. |
| `node tabs-test.cjs` | Graph tab, 61 tabs, keyboard traversal, closing, reopening, overflow and restoration | One wide desktop viewport. |
| `node dock-test.cjs` | Native pointer drags onto four edges, tab groups, graph, Outline and existing splits, pointer and keyboard resizing, reload and nested editing | One synthetic desktop workspace. Check restoration across rename, multiple windows and extreme pane sizes. |
| `node mobile-test.cjs` | Touch navigation, search, links, reading, graph, settings, creation, desktop resize and persistence | Chromium touch emulation. The tablet case checks navigation, search and reading. |
| `node editor-mobile-test.cjs` | Formatting toolbar, keyboard dismissal, viewport changes, quick actions, empty hosted vault and sync dialog | Synthetic HTTPS and browser filesystem. Verify real keyboards and text composition. |
| `node mobile-graph-test.cjs` | Graph gestures, control sheet, animation and resizing | Chromium emulation. The simulation uses Fillament’s own physics. |
| `node canvas-test.cjs` | Groups, card conversion, subpaths, edge reconnection, embedded Base, exports and pinch | PNG export simplifies text layout and formatting. |
| `node base-advanced-test.cjs` | Nested formulas, dates, lists, summaries, cycles, filters, links and phone-width views | Formula coverage is a subset. |
| `node base-grid-test.cjs` | Range selection, shortcuts, clipboard writes, validation, clear and undo | Check spreadsheet interoperability and invalid mixed-type pastes on real devices. |
| `node sync/app-test.cjs` | Two isolated browser profiles create and join an encrypted vault and restore note and PDF bytes | Simulated HTTPS service with synthetic browser filesystem data. |
| `node sync/stale-test.cjs` | Two tabs sharing a directory, stale inventory rejection, clean retry and a new file arriving mid-download | Chromium origin-private storage with the change observer disabled. |
| `node sync/model-test.cjs` | Key separation, authentication, conflict preservation, retries, rollback and diverging snapshots | Synthetic service. Each device needs a previously trusted local checkpoint for history comparison. |
| `node sync-server-test.mjs` | Worker and engine, two accounts, rejected requests, simultaneous creates and updates, conflict convergence and lost acknowledgements | In-memory conditional storage and synthetic identities. No live authentication or storage provider in this test. |
| `node sync/ui-test.cjs` | Sync opt-in, creation, joining, interrupted local writes and key handling | Browser harness with intercepted network responses. |
| `electron sync/desktop-test.cjs` | Isolated login, request checks, sync requests and redirect refusal | Simulated HTTPS login. |

### Independent test results

All 15 browser scenarios in `release-test.cjs` passed in the integrated Linux test environment. The graph interaction row covers two tests. A separate keyboard check of 1,200 notes verified End, Home and automatic reveal of off-screen files. The vault, query and recovery model suites also passed. Test results refer to these specific cases and fixtures.

| Scenario | Original failure or gap | Acceptance check |
| --- | --- | --- |
| Search and bookmarks | Accent-sensitive matching and no saved queries | Search for cafe finds Café. Toggle case, bookmark a search and restore its query. |
| Active file and pins | No pin command | An active explorer row is selected. A pinned tab stays open when a different file is selected. |
| Moving files | No drag target in the explorer | Move a file into a folder, rename it, reload and verify text, old path removal and the referring wikilink. |
| Cross-note heading | A jump calculated offsets from the source note, sometimes throwing an invalid line error. | Follow a link to an off-screen heading in the destination and check its rendered location. |
| Line endings | Opening a CRLF note could normalize it on mount. | Edit the first line and compare all resulting line terminators. Verify physical disk bytes separately. |
| Inline and fenced code | Literal examples became links in reading view. | Two source examples stay literal while a real link renders. |
| Explorer keyboard | File rows lacked keyboard navigation. | Check selection, move to parent, collapse, expand, then open another file by keyboard. |
| Graph navigation | Zoom controls alone provided no evidence of pointer hit testing. | Check wheel zoom and local filters separately. Hover a painted node and open the corresponding note. |
| Duplicate names and references | Links could select the wrong folder and renames could alter code or leave stale references. | Rename a note alongside a same-named note, checking a Markdown URL, wikilinks with headings and labels, literal code and a Canvas file card. |
| Theme recovery | An imported style could be difficult to undo. | Import a test stylesheet, reload, then restore defaults using Ctrl+Shift+0. |
| Vault switching | Unsaved or stale state could cross folders. | Open two folders containing the same file name, edit, switch and undo. Simulate an external edit, verify both disk files, then reload and restore the unsaved copy while preserving the external file. The browser uses origin-private filesystem handles and a simulated folder picker. |
| Malformed preferences | A damaged list of open tabs could prevent startup. | Corrupt session fields and verify the original note remains readable. |
| Two demo windows | A second window could replace a newer snapshot without warning. | Edit different notes in two tabs and check that stale writes produce a conflict without losing the first writer’s data. |
| Extraction and footnotes | Text extraction, footnote navigation and unique-note creation were missing. | Replace selected text with a link, verify both files, jump to a distant footnote and create two distinct timestamped notes. |

### Workspace and touch evidence

In the integrated Chromium build, a real drag moved a tab into a split, merged two tabs, then moved one into another split. The main editor stayed mounted. The checks also moved graph and Outline panels between groups, split a pre-existing graph below and a pre-existing horizontal editor to the right, changed text in a nested pane and verified it after reload. The layout uses a per-vault browser preference. It allows up to 32 panes including the main group. Verify focus history, duplicate views, renames, screen-reader cues and saved workspaces independently.

Touch checks passed at 320 × 568, 390 × 844, 430 × 932 and 844 × 390. They tested all five navigation button centres and a minimum 40 CSS pixels on each axis. The 768 × 1024 tablet used the wider layout. Browser emulation does not establish installed-app behaviour, native keyboard placement, safe areas, IME input, battery use or Safari compatibility.

The supplied desktop screenshots show a dark editor, a crowded strip of tabs and a purple drag preview covering roughly a quarter of the destination pane. The [Catppuccin theme variables](https://github.com/catppuccin/obsidian/blob/main/scss/base/_app-variables.scss) provide public timing references of 70, 140, 300 and 560 ms. [Obsidian’s mobile release notes](https://obsidian.md/changelog/2026-09-02-mobile-v1.14.0/) describe palette dismissal and direction-sensitive page transitions. Static screenshots cannot establish animation curves or timing. Confirm these with frame-by-frame recordings on equivalent hardware.

### Sync evidence and limits

A stale-tab regression originally deleted a newly synced note from the server. One tab still saw an empty folder after another tab created and uploaded the note. Both shared a checkpoint. With automatic file-change alerts disabled, the new inventory check blocked the stale upload before contacting the snapshot endpoint. A fresh tab synchronized without publishing a duplicate. A second test created a file during download and verified that local application stopped before any incoming files were written. Concurrent filesystem changes remain possible between inspection and writes.

The local engine and Worker test passed simultaneous edits from two simulated devices. Both text versions survived in a primary file and a conflict copy. A retry after losing the upload acknowledgement converged without publishing a duplicate revision. Two synthetic accounts using the same test key received separate stored objects. The test supplies the authenticated identity directly, so verifying that the production host authenticates users and supplies that identity remains a separate gate.

Fillament syncs encrypted snapshots. Preserve the recovery key separately and back up files before joining another device. The service sees account and routing metadata, revision and ciphertext length. The local working files, browser data and file recovery history can contain plaintext. Disconnecting clears the local sync checkpoint and leaves local and remote content intact. Modifications and deletions of existing attachments require manual reconciliation. The model caps the serialized plaintext at 12 MiB, including encoded attachments and metadata, the encrypted payload at 17 MiB, and the combined path and deletion count at 50,000. The client compares up to 4,096 revisions against the trusted checkpoint. Test first-device trust, real sign-in, partial local application, quota exhaustion and local recovery before relying on it.

## Performance sample

Run `SLATE_BENCH=1 node release-test.cjs`. This synthetic demo profile has 30 folders of 100 short notes, each with two links, YAML and a task. The harness issues individual keystrokes and measures until the second animation frame after each insertion. The numbers include input automation and frame scheduling. They measure visible interaction latency, excluding eventual disk durability.

| Headless Chromium on Linux | Before explorer virtualization | After virtualization and deferred demo persistence |
| --- | ---: | ---: |
| First editor visible after reload | 1,082 ms | 268 ms |
| Mounted explorer rows | 3,030 | 130 |
| Explorer open, median of 10 insertions | 290.5 ms | 33.5 ms |
| Graph open, explorer hidden, median of 6 insertions | 192 ms | 79 ms |

These are individual runs of development snapshots on a shared host. In the 1.2 preview with workspace docking and sync controls, the same fixture mounted 130 rows. Startup measured 369 ms, median explorer input took 33 ms and median graph input took 71 ms. The backlinks run had a 34 ms median and a 146 ms maximum across ten insertions. Large graph updates can be deferred after typing, so the two-frame check does not measure final graph convergence. The graph was opened at 1440 × 900 and other typing checks used 1024 × 820. A separate 10,000-paragraph note showed visible delays. Qualify performance again with real vaults and on target hardware.

## Feature inventory

The following matrix covers the built-in feature families. **Partial** means a user workflow exists but its full semantics or configuration are incomplete. **Open** means no equivalent end-to-end workflow has been verified. The third column lists examples of remaining work or unverified cases.

| Area | Assessment | Remaining evidence or gap |
| --- | --- | --- |
| Editing, reading and live preview | Partial | Round-trip complex tables, deep transclusions, rendering extensions and undo across panes. KaTeX has different macro coverage from MathJax. |
| Vault management and file explorer | Partial | Test multiple writers and folder moves. Ambiguous names use heuristics. Mixed line endings normalize on save. Change notices are advisory. Reload is explicit. Hidden configuration has limited support. |
| File recovery | Partial | Profile storage holds up to 30 regular snapshots per path for seven days. Deleted and conflicted text can remain until cleared. Verify power loss, failed restores, long histories and storage eviction. |
| Backlinks, outgoing links and tags | Partial | Verify the same paths, aliases, exclusions and nested tags across every index and pane. |
| Search and bookmarks | Partial | Check ranking, nested query semantics and bookmark grouping. The regular-expression engine omits backreferences and lookarounds. Search returns a single snippet per file. |
| Command palette and quick switcher | Partial | Exercise fuzzy results, recent items, platform shortcut conflicts and exact keyboard behaviour. |
| Graph view | Partial | Verify against the [graph reference](https://obsidian.md/help/plugins/graph) with real vaults, including relative links, large graphs, settings and drag physics. |
| Canvas | Partial | Verify [Canvas gestures](https://obsidian.md/help/plugins/canvas), media, groups, styling and lossless interchange of unfamiliar JSON fields. |
| Bases | Partial | Validate the [Base format](https://obsidian.md/help/bases) across formulas, functions, filters, custom views, grouping, embeds and summaries. |
| Properties view | Partial | Confirm property typing, vault-wide property actions and preservation of complex YAML. |
| Outline and word count | Partial | Compare malformed or repeated headings, hidden syntax, multilingual text and selections. |
| Daily notes and templates | Partial | Verify path, format and template settings in existing vaults. |
| Workspaces, tabs and split panes | Partial | Compare multi-window, focus history, restoring every pane and settings per folder. |
| Slides and random note | Partial | Check themed presentations, speaker workflows, random-note exclusions and file types. |
| Audio recorder, attachment import and PDF/media viewing | Partial | Check actual recording devices, permissions, codec support and edits to attached files. Supported imports have a 50 MB limit. Check PDF selection links and uncommon font encodings separately. |
| Page preview and slash commands | Partial | Hover previews have content limits. Only Fillament commands are available. |
| Footnotes, note composer and unique notes | Partial | Exercise multiline definitions, merging, link updates across directories and timestamp formats. |
| Web viewer | Partial | Desktop opens a separate temporary HTTPS window. Verify live browsing, redirects and desktop navigation controls. No embedded tab or extension support. |
| Encrypted sync | Partial | Fillament uses its own account and snapshot protocol. No Obsidian Sync interoperability, remote version browser or collaborative sharing has been verified. |
| Publishing | Open | Public publishing and custom-domain workflows remain unverified. |
| Appearance and custom styles | Partial | Four bundled themes plus local CSS are supported. Arbitrary Obsidian selectors and theme settings need separate verification. |
| Automation | Open | URI and CLI workflows require separate verification. |
| Mobile web workspace | Partial | Browser touch checks passed. Verify installation, offline reloads, input, gestures and accessible navigation on real devices. |
| Native platforms | Partial | Linux testing cannot establish Windows, macOS, iOS or Android support. |

## Gates before a production claim

1. **Protect the vault.** Use duplicate basenames, aliased paths, Markdown links, code examples, embedded files and canvas file nodes. Compare a full folder before and after open, rename, move, recovery and deletion. Exercise partial failures with unwritable files and external edits mid-operation. A preflight check cannot make multiple writes atomic.
2. **Exercise scale and interruptions.** Measure startup, typing, long searches, graph motion and memory on representative large vaults. Repeat with interrupted writes, restarts, no storage space and permission changes. Verify that switching folders cannot route pending writes into the next folder.
3. **Check interaction and accessibility.** Match the same vault, view, theme, font scale and window size in both apps. Inspect cursor placement, touchpad gestures, clipped labels, disabled commands, keyboard focus, screen readers, high contrast and reduced motion.
4. **Test release artifacts.** Launch the exact packaged build with normal desktop sandboxing. Validate installation, updates, signing, recovery and uninstall on each supported platform. Repeat the same checks on a clean machine.
5. **Verify the product boundary.** Complete interoperable tests for every in-scope editor mode, built-in workflow and hosted service before describing the product as a drop-in replacement.

## 1.2.1 preview

- Graph selection tests record actual drawing operations during pointer hover and wheel zoom, including neighbourhood dimming, label opacity and scale. The local graph test covers separate settings, link directions, depth and pinning.
- Sidebar and content tests exercise pointer drags between both sidebars and the editor, splitting a group, moving a note without moving the file, editing a sidebar note, restoring groups after reload and inserting links from Files.
- This preview supports one linked local graph per workspace. Multiple independently linked local graph panes, exact pixel identity and complete mobile gesture parity remain open.

## 1.2.2 preview

Global and local graphs remember zoom independently. Surviving nodes and edges retain their opacity as depth, direction and filters change. The local graph test captures each canvas draw during repeated depth changes and a neighbour-link toggle. The selection test checks initial scale, seven default sliders, reset and zoom persistence. Joining nodes still animate.

## 1.2.3 preview

The Markdown editor uses CodeMirror 6. Vim is provided by @replit/codemirror-vim. Helix is a custom selection-first extension. Neither mode promises complete native editor parity. The Hotkeys and settings menus use Radix. Tests exercise keyboard and pointer operation, YAML editing, marker and list behaviour, Vim normal and insert operations and Helix multi-selection edits. Markdown rendering, advanced commands, input methods and pixel identity still need wider comparison.
