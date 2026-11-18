# Requirements: Editor Artboard Manager

## Introduction
A `.grd` file can hold many artboards, and the runtime can mount any of them by name. The editor only shows one "active scope" and has no UI to manage artboards. This spec adds artboard management: create, rename, duplicate, delete, reorder, resize and switch, plus a tab strip that matches the mockup's space bar. It is also the foundation for editing nested artboards (`nested-artboards`).

## Requirements

### R1: Artboard list and switching
1. The left panel SHALL have an **Artboards** section listing every artboard (name, size, node count, a mini thumbnail rendered by the real runtime), plus prefabs as a sub-list.
2. **One unified document tab strip** (owner decision) SHALL replace both the space-bar artboard tab and Code mode's file tabs: a single row holding open artboards (e.g. `HUD`), script files (`Damager.ts`, ...) and the `.grd` source view, each with a type icon, using the active-tab styling from `design-system.md`. Selecting an artboard tab shows the stage; selecting a code tab shows the code editor in the same center area. Tabs can be closed (middle-click, ×, Ctrl+W) and reopened; at least one tab stays open; open tabs and order persist per project.
3. Switching the active artboard SHALL swap the hierarchy, stage, inspector, Animate dock and Code highlight to that artboard, keeping each artboard's own zoom, scroll and selection.
4. Keyboard: Ctrl+Tab / Ctrl+Shift+Tab cycle tabs; the Artboards list is an ARIA listbox; every action is reachable from a context menu and the command palette.

### R1b: Code opens in tabs (no Code mode)
1. **Code mode is removed** from the mode switch (Design | Animate remain). Double-clicking (or Enter on) a script in the Scripts list, a script component's script link in the inspector, or "Go to definition" opens that file as a document tab; double-clicking an artboard opens its tab. "View .grd source" (artboard context menu / command palette) opens the `.grd` source as a tab.
2. A code tab keeps everything `editor-scripts` built: CodeMirror editing, diagnostics, hot reload, Problems panel links; switching between an artboard tab and a code tab preserves both views' state (scroll, cursor, selection).
3. Dirty state shows on the tab (a dot); closing a dirty tab asks to save or discard.
4. Keyboard: Ctrl+Tab cycles all document tabs; Ctrl+P quick-opens any artboard or script by name.

### R1c: IDE-style document tabs (owner request)
1. Tabs behave like a code IDE (VS Code model): single-click in the Assets/Scripts/Artboards lists opens a **preview tab** (italic title, replaced by the next preview); double-click, editing, or double-clicking the tab pins it. Tabs can be dragged to reorder (and reordered with Ctrl+Shift+PageUp/PageDown); middle-click closes.
2. Tab context menu: Close, Close Others, Close to the Right, Close Saved, Close All, Pin/Unpin, Copy Path, Reveal in Assets. Pinned tabs sit at the left, compact.
3. Overflowing tabs scroll horizontally (wheel/trackpad) with the active tab kept in view, plus an overflow "⋯" menu listing all open tabs.
4. Ctrl+W closes, Ctrl+Shift+T reopens the last closed tab, Ctrl+Tab cycles MRU order (with a small switcher popup while Ctrl is held), Ctrl+P quick-opens any artboard, script, prefab or sprite asset by fuzzy name.
5. Every tab kind (artboard, prefab, script, .grd source, sprite asset) shares the strip; each kind has a MINI pixel icon. The open tab set, order, pins and per-tab view state persist with the project.
6. ARIA: `tablist` with roving focus; tab close buttons are reachable (Delete on a focused tab closes it); announcements on open/close.

### R1d: Sprite assets open in drawing tabs (owner request; replaces on-canvas painting)
1. Painting no longer happens on the artboard stage. Double-clicking (or Enter on) a sprite/image asset in the Assets list, or "Edit sprite" on a sprite node, opens that asset in a **drawing tab**: the pixel editor (all `editor-paint` tools, palette, onion skin, undo) on a centered, zoomed canvas of just that asset.
2. The drawing tab shows the asset's **frames** as a filmstrip (add, duplicate, delete, reorder, per-frame duration) so every frame of the asset is editable there.
3. The paint tool rail/toolbar stays visible but is **disabled (grayed, `aria-disabled`) unless a drawing tab is focused**; its tooltip says "Open a sprite to draw". Tool shortcuts (B, E, G, ...) only act in a drawing tab.
4. The existing mini pixel editor becomes a **"Quick edit" context-menu action** on sprite nodes and sprite assets: a small floating editor (use `FloatingLayer`) for touch-ups, with an "Open in tab" button.
5. Edits in a drawing tab update every artboard using that asset live (shared document; one undo history per document).

### R2: Create, rename, duplicate, delete, reorder
1. **New artboard** opens a dialog: name (validated as a `.grd` identifier, unique), size presets (96×64, 128×128, 160×144, 240×160, 320×180, custom), background palette char, and an optional camera with default post stack.
2. Rename SHALL update every reference across the file: nested artboard instances (`nested-artboards`), `mount` examples in comments are not rewritten, and the runtime's exported typings follow the new name.
3. Duplicate copies the artboard with all nodes, components, timelines and machines that belong to it, with a new unique name.
4. Delete asks for confirmation when the artboard is referenced (instances) and lists the references; deleting a referenced artboard requires removing or replacing those instances in the same command.
5. Reorder by drag or Alt+↑/↓ changes the order of `artboard` declarations in the file (the first artboard is the default the runtime mounts).
6. Each operation is one undo step.

### R3: Artboard properties
1. The artboard inspector (nothing selected) SHALL edit name, size (integer, 8..1024 each side), background, label (a11y), physics block and "default artboard" flag.
2. Resizing SHALL keep node positions (top-left anchored) and offer anchor options (top-left, center, bottom-right) applied as one command that moves nodes.

### R4: Stage overview
1. A "Fit all" stage mode SHALL show every artboard side by side at the largest common integer zoom, each with its label; clicking one makes it active.

### R5: Quality
1. Switching artboards ≤ 50 ms for artboards of 200 nodes (scene rebuild through the existing stage path).
2. axe: zero violations; keyboard-only journey: create, rename, switch, delete.
3. Thumbnails render through the runtime at native resolution, cached and refreshed at most once per second while editing.
