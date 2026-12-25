# Obsidian desktop reference checks

The [release log](https://obsidian.md/changelog/) identifies 1.15.1, dated 12 November 2026, as the public desktop release in the retrieved material. The 1.16.1 entry on 9 December is a Catalyst build. The [help site](https://obsidian.md/help/plugins) changes independently of those releases. The checks below describe reference behaviour. See PARITY.md for the build assessment.

## Visual checks

Compare the [official desktop showcase](https://obsidian.md/) and [a real graph with an expanded university vault](https://medium.com/%40nathanjflack/how-obsidian-changed-my-cs-notetaking-forever-ca7297929cbc) with a matching Fillament setup. Use separate screenshots for a single document, a two-pane layout, a graph with the settings open and a deeply nested folder. Compare text clipping, folder indentation, link visibility, hidden sidebar widths and interactive hit areas. Vault contents, themes and plug-ins change screenshots. These references do not establish pixel measurements or default physics constants.

## Files, tabs and editing

- [Explorer](https://obsidian.md/help/plugins/file-explorer) · Check new file, new folder, sort, automatic reveal, then expand/collapse in that order. Sort by name, modified or created, in both directions. Enable automatic reveal and navigate from another pane. The selected file should scroll into view even if its parent was closed.
- Select a file range with Shift, then add a separate selection with Alt on Linux/Windows or Option on macOS. Move to another folder with a drag. Drop a file into an editor to create a link. Test folder-specific creation of notes, nested folders, canvases and bases, and searching within a folder.
- [View modes](https://obsidian.md/help/edit-and-read) · Open an edited note beside its reading view with Ctrl/Cmd-click on the view switcher. Move the cursor into bold text and out again in Live Preview. Verify the source markers appear for editing and disappear on exit. Source exposes all syntax. Ctrl/Cmd+E returns from reading to the configured editing mode. The status control also selects modes.
- [Search](https://obsidian.md/help/plugins/search) · Starting a global search from a selection uses that text. With an empty query, show recent searches. Test phrase escapes, adjacency as AND, OR, exclusion, grouping, file/path/content, line/block/section, tasks, tags, case overrides, regex, property presence and comparisons. Distinguish an empty YAML value from quoted empty text or an empty list. A fenced code example must not match a tag query. Test Latin accent folding on café, Łódź and Straße. Advanced filters should also be exercised in graph groups.

## Graph

[Graph view](https://obsidian.md/help/plugins/graph) · Link notes A → B → C, D → B and leave E isolated. B should grow with incoming references. Hover B to highlight neighbours, click to open, right-click for note actions. Pan by dragging or arrows, zoom via wheel or plus/minus, and test Shift acceleration. In the local graph of A, one hop reveals B, two reveal C and D. E stays outside the local graph.

Inspect settings in this order. Filters cover queries, tags, attachments, unresolved destinations and orphans. Groups accept a colour per query. Display includes arrowheads, label fading, node and edge size, and animation in file creation order. Forces control centring, repulsion, link strength and rest length. Reset should restore defaults.

## Canvas and Bases

- [Canvas](https://obsidian.md/help/plugins/canvas) · Double-click the background to create text. Double-click a card to edit, then Escape to finish. Drag from an edge to connect two cards. The arrow points to the destination. Double-clicking a connection edits its label. Delete and undo should round-trip that connection with its metadata.
- Test drag selection, Shift addition, Alt duplication, edge resizing, grouping and colour. Wheel pans, Shift-wheel pans horizontally, Ctrl/Cmd-wheel or Space-wheel zooms. Space-drag and middle-drag pan. Shift+1 fits the full board and Shift+2 fits selected cards. Check right-side zoom/undo controls and bottom text, note and media actions.
- [Bases overview](https://obsidian.md/help/bases) and [views](https://obsidian.md/help/bases/views) · Verify table, list, cards and Kanban on a shared dataset. Treat map support separately. The view selector precedes result count, sort, grouping, filters, visible properties, search and new file. Test CSV export and grouping independently of filtering. Search uses displayed properties.
- [Base syntax](https://obsidian.md/help/bases/syntax) · Open a multi-view YAML file. Apply both global and per-view filters. Verify property order, group direction, file metadata, formulas, limits and summaries. Change a property in one view and check the underlying Markdown and the other views. In an embed, the first view is the default and a hash selects a named view. Unsupported configurations must be preserved.

## Mobile and advanced interactions

- [Canvas on a phone](https://obsidian.md/help/plugins/canvas) · Pan with one finger and pinch to zoom. Tap a card for Remove, Set color, Zoom to selection and Edit. Hold a selected card to move it, drag edges to resize and double-tap to edit. Hold empty space to add content or groups, change grid or object snapping and toggle read-only mode. Drag a connection into empty space and choose a new card or note. Hold the connection to edit its label, follow it or remove it.
- [Desktop Canvas](https://obsidian.md/help/plugins/canvas) · Test alignment on all six axes, row, column and grid layouts, spacing and size justification. Alt-drag duplicates, Shift constrains movement and Space temporarily disables snapping during the drag. Export the whole board and the viewport separately to PNG. Check privacy mode hides text.
- [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) · Preserve node order from back to front. Check group background styles cover, ratio and repeat. File subpaths begin with a hash. When edge endpoints omit decorations, the start has none and the destination has an arrow.
- [Table](https://obsidian.md/help/bases/views/table) · Check Shift-click ranges, Ctrl+A within a group, Ctrl+Space for a column, Shift+Space for a row and Ctrl+Shift+Arrow to extend a selection. Check Backspace to clear, Escape to deselect, Enter to edit or toggle, Tab in both directions, Home, End, Page Up and Page Down. Verify undo and redo after edits. Compare four row heights. Summaries appear above grouped rows and below ungrouped rows.
- [List](https://obsidian.md/help/bases/views/list) · Check bullets, numbers and no markers. Compare nested properties with inline values separated by commas. [Cards](https://obsidian.md/help/bases/views/cards) · Use a local image link, URL and hex colour as covers. Test square defaults and both cover and contain.
- [Kanban](https://obsidian.md/help/bases/views/kanban) · Missing grouping values belong in None. The first visible property titles each card. Reorder columns and check empty groups. Formulas and file properties restrict creation and moves. Grouping by file.folder allows a move that relocates the file. On a [phone](https://obsidian.md/help/bases/views), look for Results, Sort, Group and Properties under Display.
- Fillament's graph gesture thresholds, sheet layout and spring coefficients are design choices. The [graph reference](https://obsidian.md/help/plugins/graph) provides no numerical targets for them. The regression test in mobile-graph-test.cjs checks node growth and settling, a reduced-motion entrance, bitmap continuity during splitter drags and touch interactions.

## Desktop release inspection

Compared the supplied 2048-pixel screenshots with the tab bar and layout behaviour in the official [1.15.1 release](https://github.com/obsidianmd/obsidian-releases/releases/tag/v1.15.1). Inspected the packaged CSS metrics and JavaScript workspace, animation and split logic as references. No downloaded Obsidian source or packaged assets are part of Fillament. The default tab width is 200 CSS pixels, the shoulder curve measures 10 pixels, and the active tab starts 6 pixels below the strip edge. Fillament compresses tabs before allowing horizontal overflow. The two screenshots show different apparent scales. The selected default is a 40-pixel strip and a 13-pixel label. The editor and strip sample as #1c1c1c and #282828. Timing constants inform the local transitions. Runtime animation equivalence across the app remains unverified.

## Graph and workspace checks in 1.2.1

The reference was the compiled desktop bundle and stylesheet from [Obsidian 1.15.1](https://github.com/obsidianmd/obsidian-releases/releases/tag/v1.15.1). Fillament uses its own renderer and workspace implementation.

For zoom z and Text fade threshold t, ordinary label opacity is clamp(log₂(z) + 1 − t, 0, 1) before neighbourhood dimming. At the default t = 0, test at 0.5, 1/√2 and 1 for zero, half and full opacity. Labels use a 2× raster buffer, 300 px word wrapping and square-root zoom scaling. Hover keeps the focused label fully opaque at a minimum scale of 1 and shifts it down by 15 px. The cached sprites are drawn using Canvas 2D. Font rasterisation and texture filtering can differ from the reference.

The global graph and a local graph can stay visible together. Verify that changing local depth and link direction leaves global settings unchanged. Move the local panel by its header and use the pin to lock its root. Test both sidebar tab strips and the upper and lower edges of sidebar content. File drops into the editable text area should insert links at the drop position.

The default centre strength is 0.1, repulsion is 1000, link strength is 1 and preferred link distance is 250. Centre and link strengths use logarithmic slider positions. Repulsion uses a cubic mapping. The previous 68-unit link length packed labels too tightly at the initial fit. Fillament still uses a separate D3 simulation, so trajectories and final layouts can differ.

## 1.2.2 graph defaults

The renderer opens at scale 1. Saved zoom takes precedence. Restore default settings changes filters, groups, display and forces while keeping the current camera. Fit graph remains a separate Fillament command. At default zoom, normal labels start 5 px below the circle, with an extra 15 px offset on hover. Node and line multipliers are 1 and the fade threshold is 0.

The simulation follows the 1.15.1 fallback force order and parameters. X and Y gravity each use 0.1. Link strength is divided by the smaller endpoint degree. Charge is −1000 with a minimum distance of 30, collision radius is 60 with strength 0.5, and velocity retention is 60% per tick. Cooling reaches 0.001 in 300 ticks. Updates and dragging reheat to at least 0.3. The D3 implementation and the reference WebAssembly solver may produce different coordinates.

## 1.2.3 editor

[Obsidian developer documentation](https://docs.obsidian.md/Plugins/Editor/Editor) confirms the underlying editor. Inspected desktop theme variables for the six heading levels, line height, readable width, title and margins. Fillament uses an independent CodeMirror 6 extension set. The default readable line is 700 px with 32 px desktop margins. The H1 scale is 1.618 and body line height is 1.5. User themes can override these values.
