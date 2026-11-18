/**
 * @griddle/core: scene graph, Unity-style components, prefabs, timelines, state machines,
 * data bindings and the fixed-step loop. No rendering and no DOM.
 *
 * User scripts import this package as `@griddle/engine`.
 *
 * @example
 * import { Component, field, input } from "@griddle/core";
 *
 * export class Mover extends Component {
 *   @field({ min: 0, max: 200 }) speed = 48;
 *   update(dt: number) { this.node.x += input.axis("x") * this.speed * dt; }
 * }
 */

// Importing field.ts first guarantees Symbol.metadata exists before any decorated class is evaluated.
export { FIELDS_KEY, ensureMetadata, getMetadata, metadataKey } from "./metadata";
export { addFieldMeta, defineField, field, fields, getFieldMetas } from "./field";
export type { FieldMeta, FieldOptions } from "./field";

export { Component, HOOK, HOOK_NAMES, PHASE, RequireError, computeMask, construct } from "./component";
export type { ClassInfo, ComponentClass, ComponentTemplate, ExtraField } from "./component";
export { CORE_DIAGNOSTIC_CODES } from "./types";
export type {
  AssetRef,
  AssetResolver,
  Collision,
  CoreDiagnostic,
  CoreDiagnosticCode,
  Ctor,
  DataRef,
  LooseData,
  NodeInputSource,
  PhysicsBody,
  Prefab,
  SpawnOptions,
  Vec2,
  ViewModels,
} from "./types";

export { Time } from "./time";
export type { TimeView } from "./time";
export { clamp, chance, mulberry32, rand, setRandomSource } from "./util";
export { DEFAULT_ACTIONS, DEFAULT_AXES, InputState, input, setActiveInput } from "./input";
export type { ActionBinding, AxisBinding, EventTargetLike, GamepadLike, InputEventLike } from "./input";

export { BLEND_NAMES, NF, SceneNode } from "./node";
export type { NodeOwner, NodeTemplate } from "./node";
export { COLLISION, Scene } from "./scene";
export type { PhysicsStepper, Playback, SceneOptions } from "./scene";
export { Dispatcher, LIST } from "./dispatch";
export { RuntimeRegistry } from "./runtime-registry";
export { ComponentRegistry } from "./registry";
export { extractClass, extractModule, extractSchema } from "./extract";
export type { ExtractOptions, ExtractedClass } from "./extract";
export { loadScene } from "./load";
export type { LoadOptions, LoadResult } from "./load";
export { PrefabImpl } from "./prefab";

export { coerceValue, deserializeComponent, serializeComponent } from "./serialize";
export type { Coerced, DeserializedComponent } from "./serialize";
export { isRefType, itemSchema, liveFromValue, refName, valueFromLive } from "./values";
export { lookupNode, resolveRefs } from "./refs";
export { diffSchemas, hotReload, migrateValues, replaceComponent } from "./hot-reload";
export { playTimeline, scrubTimeline, stopTimeline } from "./playback";
export type { ReloadResult, SchemaDiff } from "./hot-reload";

export { ViewModelInstance, VM_KEY } from "./viewmodel";
export type { VmValue } from "./viewmodel";
export { compileExpr } from "./expr";
export type { Evaluator, PathDep, PathResolver } from "./expr";
export { createBinding, invalidateBindings, updateBindings } from "./binding";
export type { Binding } from "./binding";
export { propAccessor, rawOf } from "./props";
export type { PropAccessor, PropValue } from "./props";
export { applyTimeline, frameAt, keyIndex, restoreTimeline, timelineEnded } from "./timeline";
export type { Timeline, Track } from "./timeline";
export { MachineRunner, TRIGGER, createMachine, pickTransition, stepMachine } from "./machine";
export type { Machine, StateChangeHandler, Transition } from "./machine";

export { FixedStepper, GameLoop, defaultLoopHost, defaultVisibilityHost } from "./loop";
export type { LoopHost, LoopTarget, VisibilityHost } from "./loop";
export { SourceMapIndex, SourceMaps } from "./source-map";
export type { OriginalPosition, SourceMapJson, SourceMapLookup } from "./source-map";
