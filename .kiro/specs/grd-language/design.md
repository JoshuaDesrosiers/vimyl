# Design: Griddle Markup Language (.grd)

## Overview
Hand-written lexer + recursive-descent parser in `@griddle/lang`, producing a typed AST with spans and attached comments: leading comments on declarations, nodes, components and list items (palette entries, view model props, component fields, tracks, states, transitions), and trailing comments (`trailingComments`) on every `{ ... }` block for comments that appear before its closing `}`. Validation runs as a separate pass given a **component schema registry**: built-ins plus schemas extracted from user scripts. The printer emits canonical text.

```
source ─lex─▶ tokens ─parse─▶ AST + syntax diags ─validate(schemas)─▶ semantic diags
                                   └──print──▶ canonical source
```
Sprite bodies are lexed in **grid mode**: each non-empty line is one raw row token, and `---` separates frames.

## Example (abridged, see `examples/hud.grd`)
```grd
griddle 1

palette sweetie {
  .  transparent
  k  #1a1c2c
  w  #f4f4f4
}

sprite ghost 12x12 palette=sweetie fps=4 {
  ....kkkk....
  ...
  ---
  ...
}
nineslice panel { top 2 right 2 bottom 2 left 2 fill stretch }

viewmodel Player {
  hp: number = 72 range 0..100
  isHurt: trigger
}

script "./scripts/PlayerController.ts"

artboard Hud 96x64 bg=k {
  physics { gravity 0,300  scale 16 }
  camera main {
    Camera { }
    CameraShake { amplitude: 2 }
    Scanlines { strength: 0.18 }
    DitherVignette disabled { }
    PaletteLock { palette: artboard }
  }
  rect floor at 0,54 size 96x10 fill=s {
    RigidBody { body: fixed }
    BoxCollider { width: 96  height: 10  friction: 0.8 }
  }
  sprite ghost at 10,42 {
    PlayerController { }
    RigidBody { }
    BoxCollider { width: 10  height: 11  offsetX: 1  offsetY: 1 }
    HitFlash { }
  }
  nineslice hp_bar: bar at 38,32 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100 {
      DamageTrail { }
    }
  }
}

prefab Bat: bat {
  RigidBody { body: kinematic }
  BoxCollider { width: 7  height: 5  sensor: true }
  Damager { }
  SineMotion { }
}
```
Empty `{ }` means "all defaults". The editor prints component blocks one per line, with fields separated by two spaces. Line breaks inside a block are allowed.

## Grammar (EBNF, abridged)
```ebnf
file       = header , { comment | decl } ;
decl       = palette | sprite | nineslice | viewmodel | script | artboard | prefab | timeline | machine ;
script     = "script" , STRING ;
viewmodel  = "viewmodel" , IDENT , "{" , { IDENT , ":" , vtype , [ "=" , literal ] , [ "range" , NUM , ".." , NUM ] } , "}" ;
artboard   = "artboard" , IDENT , SIZE , [ "bg" , "=" , PCHAR ] , [ "label" , "=" , STRING ] , "{" , [ physics ] , { node } , "}" ;
physics    = "physics" , "{" , { "gravity" SNUM "," SNUM | "scale" NUM | "rate" NUM | "layers" "[" [ IDENT , { "," , IDENT } ] "]" | "deterministic" ( "true" | "false" ) } , "}" ;
node       = nodeHead , [ "{" , { node | component } , "}" ] ;
nodeHead   = "camera" IDENT
           | "rect" IDENT "at" VEC "size" SIZE "fill" "=" PCHAR
           | "sprite" IDENT [ ":" IDENT ] "at" VEC
           | "nineslice" IDENT ":" IDENT "at" VEC "size" SIZE
           | "text" IDENT [ "at" VEC ] [ STRING ] { textOpt }
           | "progress" IDENT ":" IDENT "bind" expr
           | "group" IDENT ;
component  = TYPEIDENT , [ "disabled" ] , "{" , { IDENT , ":" , value } , "}" ;   (* TYPEIDENT = PascalCase *)
value      = NUM | "true" | "false" | IDENT | STRING | VEC | "[" , [ value , { "," , value } ] , "]" ;
prefab     = "prefab" , TYPEIDENT , ":" , IDENT , "{" , { node | component } , "}" ;
timeline   = "timeline" , IDENT , INT "f" , "fps" "=" INT , [ "loop" ] , "{" , { IDENT "." IDENT , { INT ":" value } } , "}" ;
machine    = "machine" , TYPEIDENT , "{" , "initial" IDENT , { state | transition } , "}" ;
state      = "state" , IDENT , "{" , { "play" IDENT } , "}" ;
transition = ( IDENT | "*" ) , "->" , IDENT , ( "when" expr | "on" path | "after" "end" | "after" INT "ms" ) ;
```
Components are distinguished from nodes because node keywords are lowercase and component types are PascalCase. That keeps the grammar LL(1).

### Node input conditions (added by `runtime-player`)
A machine's `when` expression may read what the pointer and assistive technology are doing to a node:

```grd
machine Menu_Logic {
  initial idle
  state idle { play idle_float }
  state glow { play hover_glow }
  idle -> glow when start_btn.hovered or start_btn.focused
  glow -> idle when not (start_btn.hovered or start_btn.focused)
  *    -> press when start_btn.pressed
}
```
`<node_id>.hovered`, `<node_id>.pressed` and `<node_id>.focused` are ordinary two-segment paths in the grammar (`path = IDENT { "." IDENT }`), so the parser and printer needed no change. What gives them a meaning is the validator: in a machine `when`, a path whose second segment is one of `NODE_INPUTS` (exported by `@griddle/lang`) and whose first segment is not a declared view model is a boolean read of that node. The node must exist in some artboard (`grd/expr-unknown-node`) and the form is not allowed in bindings or templates (`grd/expr-input-context`), because bindings recompute only when a view model property changes and a pointer is not one. The values come from `NodeInputs` of `@griddle/a11y` (see `runtime-player`); a scene without a player reads `false`.

A `sprite` node names the sprite it draws with `: <sprite>`, like `nineslice` and `progress`. When the `: <sprite>` part is omitted, the id is the sprite name (`sprite ghost at 10,42` is shorthand for `sprite ghost: ghost at 10,42`). The AST always stores the resolved name in `props.sprite`, and the printer writes the shorthand when it equals the id. Several nodes can therefore share one sprite: `sprite ghost_a: ghost at 10,42` and `sprite ghost_b: ghost at 40,42`.

The `physics` block is the artboard's physics world (spec `physics-rapier`). It is not a node and not a component: it appears at most once, only directly in an artboard, and the printer writes it first. `layers` is bracketed so a layer can have any name, even `scale` or `rate`.

## Component schema registry
```ts
type FieldType = "number" | "int" | "bool" | "text" | "enum" | "color" | "node" | "prefab" | "data" | "asset" | "vec2" | "list";
interface FieldSchema { key: string; type: FieldType; default: Value; min?: number; max?: number; step?: number; options?: string[]; of?: FieldType }
interface ComponentSchema { type: string; category: string; fields: FieldSchema[]; source: "builtin" | { script: string } }
validate(ast, registry: Map<string, ComponentSchema>): Diagnostic[]
print(ast, registry?): string   // registry enables default-elision; without it, all present fields print
```
Schemas for user scripts are produced by `@griddle/core`'s `extractSchema()`, which reads `@field` metadata (see the `engine-components` spec).

## AST highlights
```ts
interface ArtboardNode { kind: "artboard"; name: string; width: number; height: number; bg: string | null; label: string | null; physics: PhysicsNode | null; nodes: SceneNode[]; ... }
interface PhysicsNode { kind: "physics"; gravity: { x: number; y: number } | null; scale: number | null; rate: number | null; layers: string[] | null; deterministic: boolean | null; span: Span; comments: string[]; trailingComments: string[] }
interface ComponentNode { kind: "component"; type: string; disabled: boolean; fields: { key: string; value: Value; span: Span; comments: string[] }[]; span: Span; comments: string[]; trailingComments: string[] }
interface SceneNode { kind: "node"; nodeType: "camera" | "rect" | "sprite" | "nineslice" | "text" | "progress" | "group"; id: string; props: Record<string, Value>; bind: Expr | null; children: SceneNode[]; components: ComponentNode[]; span: Span; comments: string[]; trailingComments: string[] }
type Value = { t: "num"; v: number } | { t: "bool"; v: boolean } | { t: "ident"; v: string } | { t: "str"; v: string } | { t: "vec"; x: number; y: number } | { t: "list"; items: Value[] };
```

## Performance
- The lexer works on char codes with no per-char string allocation. Tokens are stored in a struct-of-arrays (`Uint32Array` kinds/offsets).
- Grid rows are kept as source slices until requested.
- Benchmark: `bench/grd-parse.bench.ts` on a generated 1 MB file. Budget: ≤ 50 ms.

## Testing strategy
- Unit: every diagnostic; every node form; every value form.
- Property (fast-check):
  - arbitrary AST → `parse(print(ast)) ≅ ast`;
  - printer idempotence;
  - mutated sources never throw;
  - for random schemas + values, default-elided print → parse → fill defaults gives the original values.
- Example corpus: `examples/*.grd` parses and validates with zero errors.
