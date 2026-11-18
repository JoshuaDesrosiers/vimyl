/**
 * Loading a scene from a parsed `.grd` file.
 *
 * `loadScene` builds one artboard: its nodes and components, the file's view models,
 * prefabs, timelines and state machines. Problems are diagnostics on the result (and on
 * `scene.diagnostics`); loading never throws for bad content.
 */
import type { ArtboardNode, FileNode, MachineNode, TimelineNode, Value } from "@griddle/lang";
import { ANY_STATE, NODE_INPUTS, ZERO_SPAN, type PathExprNode } from "@griddle/lang";
import { buildNode, scenePathResolver } from "./build";
import { compileExpr, type PathResolver } from "./expr";
import { MachineRunner, TRIGGER, createMachine, type Machine, type Transition } from "./machine";
import { PrefabImpl } from "./prefab";
import { propAccessor, rawOf, type PropValue } from "./props";
import type { RuntimeRegistry } from "./runtime-registry";
import { Scene } from "./scene";
import type { Timeline, Track } from "./timeline";
import type { AssetResolver, CoreDiagnostic } from "./types";
import { ViewModelInstance } from "./viewmodel";

/** Options of {@link loadScene}. */
export interface LoadOptions {
  /** Component classes, built-ins and scripts. */
  registry: RuntimeRegistry;
  /** Artboard to load. Default: the first one in the file. */
  artboard?: string;
  /** See `SceneOptions.dev`. Default `true`. */
  dev?: boolean;
  capacity?: number;
  assets?: AssetResolver;
}

/** What {@link loadScene} returns. */
export interface LoadResult {
  scene: Scene;
  /** Everything reported while loading, in order. */
  diagnostics: CoreDiagnostic[];
}

function compileTimeline(scene: Scene, t: TimelineNode): Timeline {
  const tracks: Track[] = [];
  for (const tr of t.tracks) {
    const node = scene.ids.get(tr.node);
    const acc = propAccessor(tr.prop);
    if (node === undefined || acc === null) {
      scene.report({
        severity: "warning",
        code: "core/timeline-node",
        message:
          node === undefined
            ? `timeline \`${t.name}\` animates \`${tr.node}\`, which is not in this artboard; the track is skipped`
            : `timeline \`${t.name}\` animates unknown property \`${tr.node}.${tr.prop}\`; the track is skipped`,
        span: tr.span,
      });
      continue;
    }
    const keys: { frame: number; value: PropValue }[] = [];
    for (const k of tr.keys) {
      const raw = rawOf(k.value as Value);
      if (raw !== null) keys.push({ frame: k.frame, value: raw });
    }
    keys.sort((a, b) => a.frame - b.frame);
    tracks.push({
      node,
      prop: acc,
      frames: Int32Array.from(keys, (k) => k.frame),
      values: keys.map((k) => k.value),
      base: acc.get(node),
      last: -1,
      // x and y keys are offsets (see timeline.ts)
      relative: (tr.prop === "x" || tr.prop === "y") && keys.every((k) => typeof k.value == "number"),
      applied: 0,
    });
  }
  return { name: t.name, frames: Math.max(1, t.frames), fps: Math.max(1, t.fps), loop: t.loop, tracks };
}

/**
 * `node.hovered`, `node.pressed` and `node.focused` in a machine condition: reads the scene's `nodeInputs` each tick.
 * Returns `null` for any other path, and for a path whose first segment is a view model (the property wins).
 */
function nodeInput(scene: Scene, path: PathExprNode): (() => boolean) | null {
  const [id, name] = path.segments;
  if (path.segments.length !== 2 || id === undefined || scene.viewModels.has(id)) return null;
  const which = (NODE_INPUTS as readonly string[]).indexOf(name!);
  if (which < 0) return null;
  const node = scene.ids.get(id);
  if (node === undefined) {
    scene.report({
      severity: "warning",
      code: "core/unknown-path",
      message: `a machine condition reads \`${path.segments.join(".")}\`, but \`${id}\` is not a node of this artboard, so it is always false`,
      span: path.span,
    });
    return () => false;
  }
  const slot = node.slot;
  // A freed slot can be reused by another node: only the node itself counts.
  return () => {
    const src = scene.nodeInputs;
    if (src === null || scene.nodes[slot] !== node) return false;
    return which === 0 ? src.hovered(slot) : which === 1 ? src.pressed(slot) : src.focused(slot);
  };
}

function compileMachine(scene: Scene, m: MachineNode): Machine | null {
  if (m.states.length === 0) {
    scene.report({ severity: "warning", code: "core/unknown-timeline", message: `machine \`${m.name}\` has no states`, span: m.span });
    return null;
  }
  const states = m.states.map((s) => s.name);
  const stateIndex = (name: string): number => states.indexOf(name);
  const plays = m.states.map((s) => {
    const list: Timeline[] = [];
    for (const p of s.plays) {
      const tl = scene.timelines.get(p.name);
      if (tl === undefined) {
        scene.report({ severity: "warning", code: "core/unknown-timeline", message: `state \`${s.name}\` plays unknown timeline \`${p.name}\``, span: p.span });
      } else list.push(tl);
    }
    return list;
  });
  const resolver = scenePathResolver(scene, scene.root);
  const conditions: PathResolver = { resolve: (p) => resolver.resolve(p), input: (p) => nodeInput(scene, p) };
  const transitions: Transition[] = [];
  for (const t of m.transitions) {
    const from = t.from === ANY_STATE ? -1 : stateIndex(t.from);
    const to = stateIndex(t.to);
    if (to < 0 || (from < 0 && t.from !== ANY_STATE)) continue;
    const trig = t.trigger;
    switch (trig.kind) {
      case "on": {
        const source = resolver.resolve(trig.path);
        if (source === null) continue;
        transitions.push({ from, to, kind: TRIGGER.on, source, when: null, ms: 0 });
        break;
      }
      case "when":
        transitions.push({ from, to, kind: TRIGGER.when, source: null, when: compileExpr(trig.expr, conditions, []), ms: 0 });
        break;
      case "afterEnd":
        transitions.push({ from, to, kind: TRIGGER.afterEnd, source: null, when: null, ms: 0 });
        break;
      case "afterMs":
        transitions.push({ from, to, kind: TRIGGER.afterMs, source: null, when: null, ms: trig.ms });
        break;
    }
  }
  const initial = m.initials[0] === undefined ? 0 : Math.max(0, stateIndex(m.initials[0].name));
  return createMachine({ name: m.name, states, plays, transitions, initial }, scene.time.now | 0);
}

/**
 * Builds a scene from a parsed file.
 *
 * @example
 * const { file } = parse(source);
 * const { scene, diagnostics } = loadScene(file, { registry });
 * scene.advance(1 / 60);
 */
export function loadScene(file: FileNode, options: LoadOptions): LoadResult {
  const boards = file.decls.filter((d): d is ArtboardNode => d.kind === "artboard");
  const board = options.artboard === undefined ? boards[0] : boards.find((b) => b.name === options.artboard);
  const scene = new Scene({
    registry: options.registry,
    width: board?.width ?? 96,
    height: board?.height ?? 64,
    ...(options.dev !== undefined ? { dev: options.dev } : {}),
    ...(options.capacity !== undefined ? { capacity: options.capacity } : {}),
    ...(options.assets !== undefined ? { assets: options.assets } : {}),
  });
  if (board !== undefined && board.fit !== undefined && board.fit !== null) scene.fitPad = Math.max(0, board.fit);
  if (board === undefined) {
    scene.report({
      severity: "error",
      code: "core/no-artboard",
      message: options.artboard === undefined ? "the file has no artboard" : `the file has no artboard named \`${options.artboard}\``,
      span: ZERO_SPAN,
    });
    return { scene, diagnostics: scene.diagnostics.slice() };
  }

  for (const d of file.decls) {
    if (d.kind === "viewmodel") {
      const vm = new ViewModelInstance(d);
      scene.viewModels.set(d.name, vm);
      scene.viewModelList.push(vm);
    } else if (d.kind === "prefab") {
      scene.prefabs.set(d.name, new PrefabImpl(scene, d.name, d));
    }
  }

  // The first camera node is the scene camera; later ones stay in the tree as extra cameras (render targets).
  let adopted = false;
  for (const n of board.nodes) {
    const node = buildNode(scene, n, scene.root, true);
    if (node.type === "camera" && !adopted) {
      scene.adoptCamera(node);
      adopted = true;
    }
  }
  scene.ids.set(scene.camera.id, scene.camera);

  for (const d of file.decls) if (d.kind === "timeline") scene.timelines.set(d.name, compileTimeline(scene, d));
  for (const d of file.decls) {
    if (d.kind !== "machine") continue;
    const machine = compileMachine(scene, d);
    if (machine === null) continue;
    // States with `goto <Artboard>` switch the player when they are entered.
    const gotos = d.states.map((s) => s.goto?.name ?? null);
    scene.machines.push(
      new MachineRunner(
        machine,
        (mm, _from, to) => {
          scene.onStateChange?.(mm.name, mm.states[to]!);
          const g = gotos[to];
          if (g !== null && g !== undefined) scene.switchArtboard(g);
        },
        scene.onTimelineRestore,
      ),
    );
  }

  scene.awakeSubtree(scene.root);
  scene.settle();
  return { scene, diagnostics: scene.diagnostics.slice() };
}
