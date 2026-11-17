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
