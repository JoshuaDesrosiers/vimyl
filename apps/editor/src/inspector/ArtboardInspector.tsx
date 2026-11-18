import { useMemo } from "react";
import type { FileNode } from "@griddle/lang";
import { useEditor } from "../app/context";
import { announce } from "../theme/announce";
import { useSignalValue } from "../theme/use-signal";
import { FieldControl, type FieldContext } from "./FieldControl";
import { NumberField } from "./NumberField";
import { PALETTE_PRESETS, swatchesOf } from "./node-props";
import { PHYSICS_DEFAULTS, artboardOf, effectivePhysics, planArtboard, planPhysics } from "./artboard-ops";
import { editSwatchOf } from "./swatch-edit";

function Row({ label, glyph, children }: { label: string; glyph?: string; children: React.ReactNode }) {
  return (
    <div className="prop one">
      <span className="lbl">
        {glyph !== undefined ? <span className="glyph" aria-hidden="true">{glyph}</span> : null}
        <span>{label}</span>
      </span>
      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/**
 * The inspector when nothing is selected: Artboard (size, background, accessible label), Palette preset, Physics world and
 * Runtime stats.
 */
export function ArtboardInspector({ file, owner }: { file: FileNode; owner: string | null }) {
  const editor = useEditor();
  const doc = useSignalValue(editor.doc)!;
  const preset = useSignalValue(editor.preset);
  const stats = useSignalValue(editor.stats);
  const found = artboardOf(file, owner);
  const board = found?.board ?? null;
  const swatches = useMemo(() => swatchesOf(file), [file]);
  const editSwatch = useMemo(() => editSwatchOf(doc), [doc]);
  const ctx: FieldContext = useMemo(() => ({ nodes: [], prefabs: [], viewModels: [], assets: [], swatches, editSwatch }), [swatches, editSwatch]);

  if (board === null) {
    return (
      <div>
        <div className="ins-h"><span className="px">Artboard</span></div>
        <p className="dim" style={{ padding: "4px 10px" }}>This file has no artboard. Add one in Code mode.</p>
      </div>
    );
  }
  const name = board.name;
  const phys = effectivePhysics(board);
  const art = (patch: Parameters<typeof planArtboard>[2], label: string, coalesce?: string) => {
    const op = planArtboard(file, name, patch);
    if (op !== null) doc.run(label, [op], coalesce === undefined ? undefined : { coalesce });
  };
  const physics = (patch: Parameters<typeof planPhysics>[2], label: string, coalesce?: string) => {
    const op = planPhysics(file, name, patch);
    if (op !== null) doc.run(label, [op], coalesce === undefined ? undefined : { coalesce });
  };
  const gesture = (key: string) => (p: "start" | "end") => (p === "start" ? doc.history.beginGesture(key) : doc.history.endGesture());

  return (
    <div data-testid="artboard-inspector">
      <div className="ins-h">
        <span className="px">Artboard</span>
        <span>{name}</span>
      </div>
      <details className="sec" open>
        <summary>
          <span className="px">Size and look</span>
        </summary>
        <div className="sec-body">
          <Row label="size" glyph="#">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              <NumberField label="width" prefix="w" int min={1} max={512} value={board.width} onChange={(n) => art({ width: n }, "Set artboard width", "artboard.width")} onGesture={gesture("artboard.width")} />
              <NumberField label="height" prefix="h" int min={1} max={512} value={board.height} onChange={(n) => art({ height: n }, "Set artboard height", "artboard.height")} onGesture={gesture("artboard.height")} />
            </div>
          </Row>
          <Row label="background" glyph="*">
            <FieldControl fs={{ key: "bg", type: "color", default: { t: "ident", v: "" } }} value={{ t: "ident", v: board.bg ?? "" }} mixed={false} ctx={ctx} label="background" onChange={(v) => art({ bg: v.t === "ident" ? v.v : null }, "Set background")} />
          </Row>
          <Row label="label" glyph={'"'}>
            <input className="inp" aria-label="Accessible label" placeholder="what screen readers say" value={board.label ?? ""} onChange={(e) => art({ label: e.currentTarget.value }, "Set label", "artboard.label")} />
          </Row>
        </div>
      </details>

      <details className="sec" open>
        <summary>
          <span className="px">Palette preset</span>
        </summary>
        <div className="sec-body">
      <div className="prop one">
        <span className="lbl">preset</span>
        <select
          className="inp"
          aria-label="Palette preset"
          value={preset}
          onChange={(e) => {
            editor.preset.value = e.currentTarget.value;
            announce(`Palette preset ${e.currentTarget.value === "artboard" ? "reset to the file's colors" : e.currentTarget.value}`);
          }}
        >
          <option value="artboard">artboard (file colors)</option>
          {PALETTE_PRESETS.map((p) => (
            <option key={p.name} value={p.name}>{p.label}</option>
          ))}
        </select>
      </div>
      <p className="dim" style={{ padding: "0 10px", margin: "2px 0 6px" }}>A preview only: it swaps the palette in the running scene and is not saved.</p>
        </div>
      </details>

      {found !== null ? (
        <>
          <details className="sec" open>
            <summary>
              <span className="px">Physics world</span>
            </summary>
            <div className="sec-body">
            <Row label="gravity" glyph="#">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <NumberField label="gravity x" prefix="x" value={phys.gravityX} step={10} onChange={(x) => physics({ gravity: { x, y: phys.gravityY } }, "Set gravity", "physics.gravity")} onGesture={gesture("physics.gravity")} />
                <NumberField label="gravity y" prefix="y" value={phys.gravityY} step={10} onChange={(y) => physics({ gravity: { x: phys.gravityX, y } }, "Set gravity", "physics.gravity")} onGesture={gesture("physics.gravity")} />
              </div>
            </Row>
            <Row label="scale" glyph="#">
              <NumberField label="pixels per meter" value={phys.scale} min={1} max={256} step={1} onChange={(n) => physics({ scale: n }, "Set physics scale", "physics.scale")} onGesture={gesture("physics.scale")} />
            </Row>
            <Row label="rate" glyph="#">
              <NumberField label="steps per second" value={phys.rate} min={1} max={240} int step={1} onChange={(n) => physics({ rate: n }, "Set physics rate", "physics.rate")} onGesture={gesture("physics.rate")} />
            </Row>
            <Row label="layers" glyph="[">
              <FieldControl
                fs={{ key: "layers", type: "list", of: "text", default: { t: "list", items: PHYSICS_DEFAULTS.layers.map((v) => ({ t: "str" as const, v })) } }}
                value={{ t: "list", items: phys.layers.map((v) => ({ t: "str" as const, v })) }}
                mixed={false}
                ctx={ctx}
                label="layers"
                onChange={(v) => physics({ layers: v.t === "list" ? v.items.flatMap((i) => (i.t === "str" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(i.v) ? [i.v] : [])) : null }, "Set physics layers")}
              />
            </Row>
            <Row label="deterministic" glyph="?">
              <FieldControl fs={{ key: "deterministic", type: "bool", default: { t: "bool", v: false } }} value={{ t: "bool", v: phys.deterministic }} mixed={false} ctx={ctx} label="deterministic" onChange={(v) => physics({ deterministic: v.t === "bool" ? v.v : false }, "Set deterministic physics")} />
            </Row>
            </div>
          </details>
        </>
      ) : null}

      <details className="sec" open>
        <summary>
          <span className="px">Runtime stats</span>
        </summary>
        <div className="sec-body" aria-label="Runtime stats" role="group">
        <Stat label="frame" value={`${stats.ms.toFixed(2)} ms`} />
        <Stat label="entities" value={String(stats.entities)} />
        <Stat label="backend" value={stats.backend} />
        <Stat label="native" value={`${board.width}x${board.height}, scale ${stats.scale}`} />
        {stats.state !== "" ? <Stat label="state" value={stats.state} /> : null}
        </div>
      </details>
    </div>
  );
}
