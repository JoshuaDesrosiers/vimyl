import { useEffect, useRef, type CSSProperties } from "react";
import { loadable, useLoaded } from "../theme/loadable";

/** The color field (swatch button and picker) is a lazy chunk: until it loads, a plain select of the palette characters stands in. */
export const colorFieldChunk = loadable(() => import("./ColorField"));

/** Props of the color field. */
export interface ColorFieldProps {
  label: string;
  value: string;
  mixed: boolean;
  disabled?: boolean | undefined;
  ctx: FieldContext;
  onPick(v: string): void;
}

function ColorFieldLazy(p: ColorFieldProps) {
  const m = useLoaded(colorFieldChunk);
  if (m !== null) return <m.ColorField {...p} />;
  const labels: Record<string, string> = {};
  for (const s of p.ctx.swatches) labels[s.char] = `${s.char} ${s.color ?? "clear"}`;
  return <Select label={p.label} value={p.value} options={p.ctx.swatches.map((s) => s.char)} labels={labels} mixed={p.mixed} disabled={p.disabled} onPick={p.onPick} />;
}
import type { FieldSchema, Value } from "@griddle/lang";
import type { Swatch } from "./node-props";
import { asItems, asNumber, asText, asVec, itemDefault, itemSchemaOf, stepOf, textValue, withAppended, withItem, withoutItem } from "./field-values";
import { NumberField } from "./NumberField";

/** What the reference pickers choose from. */
export interface FieldContext {
  /** Ids of the nodes of the artboard or prefab being edited. */
  nodes: readonly string[];
  prefabs: readonly string[];
  viewModels: readonly string[];
  /** Imported assets (paths). */
  assets: readonly string[];
  /** The palette characters a `color` field can take. */
  swatches: readonly Swatch[];
  /** Changes the color of a palette character (the swatch picker's editor). `phase` brackets a drag into one undo step. */
  editSwatch?: ((char: string, hex: string, phase?: "start" | "end") => void) | undefined;
}

/** Props of {@link FieldControl}. */
export interface FieldControlProps {
  fs: FieldSchema;
  value: Value;
  /** The targets disagree: show the em dash and write the user's value to all of them. */
  mixed: boolean;
  ctx: FieldContext;
  /** Accessible name (the field's label, with the component name when needed). */
  label: string;
  disabled?: boolean | undefined;
  onChange(value: Value): void;
  /** A scrub starts or ends. */
  onGesture?: ((phase: "start" | "end") => void) | undefined;
}

export const swatchStyle = (color: string | null): CSSProperties => (color === null ? {} : { background: color });

/** A `<select>` over `options`, with the current value kept as an extra option when it is not in the list. */
export function Select({ label, value, options, mixed, disabled, empty, onPick, labels }: { label: string; value: string; options: readonly string[]; mixed: boolean; disabled?: boolean | undefined; empty?: string; onPick(v: string): void; labels?: Readonly<Record<string, string>> }) {
  const known = options.includes(value);
  return (
    <select className={`inp${mixed ? " mixed" : ""}`} aria-label={label} disabled={disabled} value={mixed ? "\u0000mixed" : value} onChange={(e) => onPick(e.currentTarget.value)}>
      {mixed ? <option value={"\u0000mixed"} disabled>{"\u2014"}</option> : null}
      {empty !== undefined ? <option value="">{empty}</option> : null}
      {!known && value !== "" && !mixed ? <option value={value}>{`${value} (missing)`}</option> : null}
      {options.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </select>
  );
}

/**
 * The control of one field, chosen by its type. Nothing is written per component: every component's inspector section is
 * these controls, in the order of its schema.
 *
 * - number, int: numeric input with drag-to-scrub and min, max, step
 * - bool: checkbox   - enum: select   - color: palette swatch and select
 * - node, prefab, data, asset: reference picker   - vec2: two inputs   - list: repeatable rows
 *
 * @example
 * <FieldControl fs={schema.fields[0]} value={{ t: "num", v: 48 }} mixed={false} ctx={ctx} label="speed" onChange={set} />
 */
export function FieldControl({ fs, value, mixed, ctx, label, disabled, onChange, onGesture }: FieldControlProps) {
  switch (fs.type) {
    case "number":
    case "int":
      return (
        <NumberField
          label={label}
          value={mixed ? null : asNumber(value)}
          min={fs.min}
          max={fs.max}
          step={stepOf(fs)}
          int={fs.type === "int"}
          prefix="#"
          disabled={disabled}
          title={fs.tooltip}
          onChange={(n) => onChange({ t: "num", v: n })}
          onGesture={onGesture}
        />
      );
    case "bool":
      return <Checkbox label={label} checked={value.t === "bool" && value.v} mixed={mixed} disabled={disabled} onChange={(b) => onChange({ t: "bool", v: b })} />;
    case "text":
      return (
        <input
          className={`inp${mixed ? " mixed" : ""}`}
          aria-label={label}
          placeholder={mixed ? "\u2014" : undefined}
          disabled={disabled}
          title={fs.tooltip}
          value={mixed ? "" : asText(value)}
          onChange={(e) => onChange({ t: "str", v: e.currentTarget.value })}
        />
      );
    case "enum":
      return <Select label={label} value={asText(value)} options={fs.options ?? []} mixed={mixed} disabled={disabled} onPick={(v) => onChange({ t: "ident", v })} />;
    case "color":
      return <ColorFieldLazy label={label} value={asText(value)} mixed={mixed} disabled={disabled} ctx={ctx} onPick={(v) => onChange({ t: "ident", v })} />;
    case "node":
      return <Select label={label} value={asText(value)} options={ctx.nodes} mixed={mixed} disabled={disabled} empty="(none)" onPick={(v) => onChange(textValue("node", v))} />;
    case "prefab":
      return <Select label={label} value={asText(value)} options={ctx.prefabs} mixed={mixed} disabled={disabled} empty="(none)" onPick={(v) => onChange(textValue("prefab", v))} />;
    case "data":
      return <Select label={label} value={asText(value)} options={ctx.viewModels} mixed={mixed} disabled={disabled} empty="(none)" onPick={(v) => onChange(textValue("data", v))} />;
    case "asset":
      return <Select label={label} value={asText(value)} options={ctx.assets} mixed={mixed} disabled={disabled} empty="(none)" onPick={(v) => onChange(textValue("asset", v))} />;
    case "vec2": {
      const v = asVec(value);
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <NumberField label={`${label} x`} prefix="x" value={mixed ? null : v.x} step={fs.step ?? 1} disabled={disabled} onChange={(x) => onChange({ t: "vec", x, y: v.y })} onGesture={onGesture} />
          <NumberField label={`${label} y`} prefix="y" value={mixed ? null : v.y} step={fs.step ?? 1} disabled={disabled} onChange={(y) => onChange({ t: "vec", x: v.x, y })} onGesture={onGesture} />
        </div>
      );
    }
    case "list": {
      const items = asItems(value);
      return (
        <div className="list" role="group" aria-label={label}>
          {mixed ? <span className="dim">{"\u2014 lists differ; editing replaces them"}</span> : null}
          {items.map((item, i) => {
            const sub = itemSchemaOf(fs, i);
            return (
              <div className="list-row" key={i}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <FieldControl fs={sub} value={item} mixed={false} ctx={ctx} label={`${label} item ${i + 1}`} disabled={disabled} onChange={(v) => onChange(withItem(value, i, v))} onGesture={onGesture} />
                </div>
                <button type="button" className="btn sm" aria-label={`Remove ${label} item ${i + 1}`} disabled={disabled} onClick={() => onChange(withoutItem(value, i))}>
                  x
                </button>
              </div>
            );
          })}
          <button type="button" className="btn sm" disabled={disabled} onClick={() => onChange(withAppended(value, itemDefault(fs.of)))}>
            + Add {label}
          </button>
        </div>
      );
    }
  }
}

function Checkbox({ label, checked, mixed, disabled, onChange }: { label: string; checked: boolean; mixed: boolean; disabled?: boolean | undefined; onChange(b: boolean): void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return <input ref={ref} className="chk" type="checkbox" aria-label={label} disabled={disabled} checked={!mixed && checked} onChange={(e) => onChange(e.currentTarget.checked)} />;
}

