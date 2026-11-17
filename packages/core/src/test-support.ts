/**
 * TEST-ONLY helpers shared by the core tests and benchmarks.
 */
import { parse, validate, ZERO_SPAN, BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, type ComponentNode, type FileNode } from "@griddle/lang";
import { ComponentRegistry } from "./registry";
import { Scene } from "./scene";
import type { SceneNode } from "./node";
import { loadScene, type LoadResult } from "./load";
import { Component, type ComponentClass } from "./component";
import { field } from "./field";

/** A scene with the given component modules registered. Nodes are created with `addNode`. */
export function newScene(...modules: Record<string, unknown>[]): Scene {
  const registry = new ComponentRegistry();
  for (const m of modules) registry.registerModule(m);
  return new Scene({ registry });
}

/** Creates a registered group node and returns it. */
export function addNode(scene: Scene, id: string, parent: SceneNode = scene.root): SceneNode {
  const node = scene.createNode("group", id, parent);
  scene.ids.set(id, node);
  return node;
}

/** Parses `.grd` text, failing the test on syntax errors, and loads its first artboard. */
export function loadSource(source: string, registry: ComponentRegistry, dev = true): LoadResult & { file: FileNode } {
  const { file, diagnostics } = parse(source);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map(formatDiagnostic).join("\n"));
  return { ...loadScene(file, { registry, dev }), file };
}

/** Runs the language validator against a registry plus the built-in schemas. */
export function validateWith(file: FileNode, registry: ComponentRegistry) {
  return validate(file, createRegistry(BUILTIN_SCHEMAS, registry.schemas()));
}

/** Advances a scene by `frames` frames of 1/60 s. */
export function run(scene: Scene, frames: number, dt = 1 / 60): void {
  for (let i = 0; i < frames; i++) scene.advance(dt);
}

/** A file with one artboard holding one group node that carries `block`. For print/parse round trips. */
export function fileWithComponent(block: ComponentNode): FileNode {
  return {
    kind: "file",
    version: 1,
    versionSpan: ZERO_SPAN,
    headerComments: [],
    trailingComments: [],
    decls: [
      {
        kind: "artboard",
        name: "A",
        width: 8,
        height: 8,
        bg: null,
        label: null,
        physics: null,
        span: ZERO_SPAN,
        comments: [],
        trailingComments: [],
        nodes: [
          {
            kind: "node",
            nodeType: "group",
            id: "g",
            props: {},
            bind: null,
            children: [],
            components: [block],
            span: ZERO_SPAN,
            comments: [],
            trailingComments: [],
          },
        ],
      },
    ],
  };
}
/** Moves its node every frame. */
export class Mover extends Component {
  @field() speed = 10;
  update(dt: number): void {
    this.node.x += this.speed * dt;
    if (this.node.x > 90) this.node.x = 0;
  }
}

/** Steps a counter in update and reads a sibling in lateUpdate. */
export class Counter extends Component {
  count = 0;
  total = 0;
  update(): void {
    this.count++;
  }
  lateUpdate(): void {
    this.total += this.count;
  }
}

/** Runs in the fixed step. */
export class Pulse extends Component {
  @field() phase = 0;
  fixedUpdate(dt: number): void {
    this.phase += dt;
    if (this.phase > 1) this.phase -= 1;
  }
}

/** Does nothing; present to prove idle components cost nothing in dispatch. */
export class Idle extends Component {
  @field() note = "idle";
}

/** Bobs its node vertically every frame. */
export class Bob extends Component {
  @field() amount = 0.5;
  private t = 0;
  update(dt: number): void {
    this.t += dt;
    this.node.y = 20 + Math.sin(this.t * 4) * this.amount;
  }
}

/** Advances the sprite frame counter. */
export class Flip extends Component {
  update(): void {
    this.node.frame = (this.node.frame + 1) % 4;
  }
}

/**
 * The scene of the dispatch benchmark: `nodes` nodes with `perNode` components each.
 * By default every component implements `update` (the worst case for dispatch). With
 * `mixed`, the components cycle through classes that implement update, fixedUpdate,
 * lateUpdate or nothing.
 */
export function buildDispatchScene(nodes = 500, perNode = 4, mixed = false): Scene {
  const registry = new ComponentRegistry();
  registry.registerModule({ Mover, Counter, Pulse, Idle, Bob, Flip });
  const scene = new Scene({ registry, capacity: nodes + 16, dev: false });
  const classes: ComponentClass[] = mixed ? [Mover, Counter, Pulse, Idle] : [Mover, Counter, Bob, Flip];
  for (let i = 0; i < nodes; i++) {
    const node = scene.createNode("group", `n${i}`, scene.root);
    for (let k = 0; k < perNode; k++) node.addComponent(classes[(i + k) % classes.length]!);
  }
  scene.advance(1 / 60);
  return scene;
}