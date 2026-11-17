/**
 * TEST- AND BENCH-ONLY: the pipeline of a script as it runs in the browser, in Node: the real esbuild-wasm compiles it and the real
 * extraction reads its schema, so `scripts-budget.test.ts` and `bench/scripts.bench.ts` time what R4.1 (transpile and extract
 * within 100 ms) is about.
 */
import * as esbuild from "esbuild-wasm";
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { compileScripts } from "../play/script-build";
import { extractOne } from "./schema-extract";

let ready: Promise<void> | null = null;

/** Starts esbuild-wasm once. */
export function startEsbuild(): Promise<void> {
  ready ??= esbuild.initialize({});
  return ready;
}

const shared = { "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx };

/** A component of a typical size: a dozen lines, four fields. */
export const TYPICAL = `import { Component, field, type DataRef } from "@griddle/engine";
import { RigidBody } from "@griddle/physics";

/** Moves the node with the arrow keys. */
export class Mover extends Component {
  @field({ min: 0, max: 200 }) speed = 48;
  @field({ min: 0 }) jumpVelocity = 120;
  @field({ min: 0, max: 500 }) coyoteMs = 80;
  @field({ type: "data" }) player!: DataRef<"Player">;
  private body!: RigidBody;

  start() {
    this.body = this.require(RigidBody);
  }

  update(dt: number) {
    if (this.player.hp <= 0) return;
    this.body.velocity.x = this.speed * dt;
  }
}
`;

/** Compiles the script and reads its schemas, as the pipeline does. Returns the schema count. */
export async function compileAndExtract(path: string, text: string): Promise<number> {
  await startEsbuild();
  const r = await compileScripts({ transform: (input, options) => esbuild.transform(input, options) as never }, new Map([[path, text]]));
  if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("\n"));
  const e = extractOne(r.modules, shared, path);
  if (e.diagnostics.some((d) => d.severity === "error")) throw new Error(e.diagnostics[0]!.message);
  return e.schemas.length;
}
