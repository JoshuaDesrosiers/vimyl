import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { FloatingLayer, type FloatingLayerProps } from "./FloatingLayer";
import "./color-picker.css";

/** One palette entry offered by the picker. `color` null is transparent. */
export interface PickerSwatch {
  char: string;
  color: string | null;
}

/** Props of {@link ColorPicker}. */
export interface ColorPickerProps {
  /** Accessible name of the picker. */
  label: string;
  /** The color being edited (`#rrggbb`), or null when only a palette character can be chosen (transparent). */
  hex: string | null;
  /** Live edits while dragging or typing. `phase` "start"/"end" bracket a drag so it becomes one undo step. */
  onHex?: ((hex: string, phase?: "start" | "end") => void) | undefined;
  /** Palette characters to choose from; picking one calls `onPickChar`. */
  swatches?: readonly PickerSwatch[] | undefined;
  selectedChar?: string | undefined;
  onPickChar?: ((char: string) => void) | undefined;
  onClose(): void;
}

/** `#rrggbb` → [h 0..360, s 0..1, v 0..1]. */
export function hexToHsv(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

/** [h, s, v] → `#rrggbb` (lower case). */
export function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (u: number) => Math.round((u + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Accepts `#rgb`, `#rrggbb`, with or without `#`; returns `#rrggbb` or null. */
export function parseHex(text: string): string | null {
  const t = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) return `#${t[0]}${t[0]}${t[1]}${t[1]}${t[2]}${t[2]}`;
  if (/^[0-9a-f]{6}$/.test(t)) return `#${t}`;
  return null;
}

const SV_W = 168, SV_H = 112, HUE_H = 12;

/**
 * A 1-bit color picker: a saturation/value field, a hue strip, a hex input, and (optionally) the palette's characters
 * as swatches. The chrome is black and white per the design system; only the colors being edited are colored.
 * Keyboard: arrows move the field's handle (Shift: 10x), Page Up/Down and Home/End move the hue; Escape closes.
 */
export function ColorPicker({ label, hex, onHex, swatches, selectedChar, onPickChar, onClose }: ColorPickerProps) {
  const [hsv, setHsv] = useState<[number, number, number]>(() => (hex === null ? [0, 0, 0] : hexToHsv(hex)));
  const [text, setText] = useState(hex ?? "");
  const sv = useRef<HTMLCanvasElement>(null);
  const hue = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    if (hex !== null) {
      setHsv(hexToHsv(hex));
      setText(hex);
    }
  }, [hex]);

  useEffect(() => {
    const c = sv.current?.getContext("2d");
    if (c) {
      const base = hsvToHex(hsv[0], 1, 1);
      c.fillStyle = base;
      c.fillRect(0, 0, SV_W, SV_H);
      const wg = c.createLinearGradient(0, 0, SV_W, 0);
      wg.addColorStop(0, "#fff");
      wg.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = wg;
      c.fillRect(0, 0, SV_W, SV_H);
      const bg = c.createLinearGradient(0, 0, 0, SV_H);
      bg.addColorStop(0, "rgba(0,0,0,0)");
      bg.addColorStop(1, "#000");
      c.fillStyle = bg;
      c.fillRect(0, 0, SV_W, SV_H);
    }
    const h = hue.current?.getContext("2d");
    if (h) {
      for (let x = 0; x < SV_W; x++) {
        h.fillStyle = hsvToHex((x / SV_W) * 360, 1, 1);
        h.fillRect(x, 0, 1, HUE_H);
      }
    }
  }, [hsv[0]]);

  const emit = (next: [number, number, number], phase?: "start" | "end") => {
    setHsv(next);
    const out = hsvToHex(...next);
    setText(out);
    onHex?.(out, phase);
  };

  const dragOn = (el: HTMLCanvasElement | null, apply: (fx: number, fy: number, phase?: "start" | "end") => void) => ({
    onPointerDown: (e: RPointerEvent) => {
      if (el === null) return;
      el.setPointerCapture(e.pointerId);
      dragging.current = true;
      const r = el.getBoundingClientRect();
      apply((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, "start");
    },
    onPointerMove: (e: RPointerEvent) => {
      if (!dragging.current || el === null) return;
      const r = el.getBoundingClientRect();
      apply((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    },
    onPointerUp: () => {
      if (!dragging.current) return;
      dragging.current = false;
      onHex?.(hsvToHex(...hsv), "end");
    },
  });
  const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
  const editable = hex !== null && onHex !== undefined;

  return (
    <div
      className="color-picker"
      role="dialog"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      {swatches !== undefined && swatches.length > 0 ? (
        <div className="cp-swatches" role="listbox" aria-label="Palette">
          {swatches.map((s) => (
            <button
              key={s.char}
              type="button"
              role="option"
              aria-selected={s.char === selectedChar}
              aria-label={`${s.char} ${s.color ?? "transparent"}`}
              title={`${s.char}  ${s.color ?? "transparent"}`}
              className={`sw${s.color === null ? " clear" : ""}${s.char === selectedChar ? " on" : ""}`}
              style={s.color === null ? undefined : { background: s.color }}
              onClick={() => onPickChar?.(s.char)}
            >
              <span className="cp-char">{s.char}</span>
            </button>
          ))}
        </div>
      ) : null}
      {editable ? (
        <>
          <div className="cp-field">
            <canvas
              ref={sv}
              width={SV_W}
              height={SV_H}
              tabIndex={0}
              role="slider"
              aria-label="saturation and brightness"
              aria-valuetext={`saturation ${Math.round(hsv[1] * 100)}%, brightness ${Math.round(hsv[2] * 100)}%`}
              {...dragOn(sv.current, (fx, fy, phase) => emit([hsv[0], clamp01(fx), clamp01(1 - fy)], phase))}
              onKeyDown={(e) => {
                const d = e.shiftKey ? 0.1 : 0.01;
                const [h, s, v] = hsv;
                const map: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] };
                const m = map[e.key];
                if (m) {
                  e.preventDefault();
                  emit([h, clamp01(s + m[0]), clamp01(v + m[1])]);
                }
              }}
            />
            <span className="cp-handle" style={{ left: hsv[1] * SV_W - 4, top: (1 - hsv[2]) * SV_H - 4 }} aria-hidden="true" />
          </div>
          <div className="cp-field">
            <canvas
              ref={hue}
              width={SV_W}
              height={HUE_H}
              tabIndex={0}
              role="slider"
              aria-label="hue"
              aria-valuemin={0}
              aria-valuemax={360}
              aria-valuenow={Math.round(hsv[0])}
              {...dragOn(hue.current, (fx, _fy, phase) => emit([clamp01(fx) * 359.99, hsv[1], hsv[2]], phase))}
              onKeyDown={(e) => {
                const step = e.key === "PageUp" || e.key === "PageDown" ? 30 : e.shiftKey ? 10 : 1;
                const dir = e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "PageUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "PageDown" ? -1 : 0;
                if (e.key === "Home" || e.key === "End") {
                  e.preventDefault();
                  emit([e.key === "Home" ? 0 : 359.99, hsv[1], hsv[2]]);
                } else if (dir !== 0) {
                  e.preventDefault();
                  emit([(hsv[0] + dir * step + 360) % 360, hsv[1], hsv[2]]);
                }
              }}
            />
            <span className="cp-hue-handle" style={{ left: (hsv[0] / 360) * SV_W - 1 }} aria-hidden="true" />
          </div>
          <div className="cp-row">
            <span className="sw" style={{ background: hsvToHex(...hsv) }} aria-hidden="true" />
            <input
              className="inp"
              aria-label="hex color"
              value={text}
              spellCheck={false}
              onChange={(e) => {
                setText(e.currentTarget.value);
                const p = parseHex(e.currentTarget.value);
                if (p !== null) {
                  setHsv(hexToHsv(p));
                  onHex?.(p);
                }
              }}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

/** A {@link ColorPicker} in a {@link FloatingLayer} next to `anchor` (kept in this lazy module, out of the first load). */
export function FloatingColorPicker({ anchor, layerRef, ...picker }: ColorPickerProps & { anchor: FloatingLayerProps["anchor"]; layerRef?: FloatingLayerProps["layerRef"] }) {
  return <FloatingLayer anchor={anchor} layerRef={layerRef}>{() => <ColorPicker {...picker} />}</FloatingLayer>;
}
