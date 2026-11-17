# Design: Nested Artboards

## Language
```grd
artboard Button 48x16 { ...  }            // own viewmodel Btn, machine, timelines
artboard Menu 160x144 {
  artboard_instance play: Button at 56,40 {
    bind Btn.label = "PLAY"
    bind Btn.disabled = Menu.locked
    on Btn.clicked -> Menu.start
  }
}
```
AST: `SceneNode { nodeType: "artboard_instance", props: { artboard, at }, binds: BindNode[], forwards: ForwardNode[] }`. The cycle check is a DFS over instance edges.

## Runtime
- **Compile once, instantiate many.** `loadScene` compiles each artboard into an `ArtboardTemplate` (node list, compiled machines and timelines, schemas). An instance is a `SceneScope` with its own view-model storage, machine state arrays and node slots appended to the parent's transform SoA, so dispatch, physics and rendering iterate one flat set. Per-instance state lives in typed arrays indexed by scope.
- **Data flow per tick:** parent bindings (dirty) → write child VM → child machines/timelines/bindings → child trigger forwards fire parent triggers (queued for the parent's next machine step in the same tick).
- **Rendering:** the scene renderer walks instance scopes like groups with a clip rectangle (render gains a per-instance clip in the draw-list flags; WebGL2 uses scissor-free per-instance UV clamping in the shader to stay in one draw call; Canvas2D clamps in the rasterizer). Golden tests cover byte identity.
- **Pooling:** instances created by spawn (a prefab containing an instance) reuse scopes.

## Editor
- `artboard_instance` ops (add, set binds, set forwards) are typed ops with inverses.
- Edit-in-place: opens the child tab (from `editor-artboards`) with a breadcrumb; the parent preview renders behind via a dithered overlay.

## Testing
- Property: random nesting graphs → validator flags exactly the cyclic ones; parse/print round trip with binds/forwards.
- Unit: two instances keep separate state; binds dirty-only; trigger forwarding order.
- Golden: instance clipping identical across backends.
- Bench: 50 × 20-node instances ≤ 0.5 ms, 0 B/frame.
- E2E: drag artboard to stage, bind a prop, edit child and see instances update; axe.
