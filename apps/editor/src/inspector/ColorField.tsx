import { useRef, useState } from "react";
import { FloatingColorPicker } from "../theme/ColorPicker";
import { useOutsideClose } from "../theme/MenuButton";
import { Select, swatchStyle, type ColorFieldProps } from "./FieldControl";

/**
 * A `color` field: a swatch button that opens the {@link ColorPicker} (choose a palette character, or edit that
 * character's color in the palette) next to a select of the characters for keyboard users.
 */
export function ColorField({ label, value, mixed, disabled, ctx, onPick }: ColorFieldProps) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  useOutsideClose([btn, layer], open, () => setOpen(false));
  const sw = ctx.swatches.find((s) => s.char === value);
  const labels: Record<string, string> = {};
  for (const s of ctx.swatches) labels[s.char] = `${s.char} ${s.color ?? "clear"}`;
  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <button
        ref={btn}
        type="button"
        className={`sw${sw !== undefined && sw.color === null ? " clear" : ""}`}
        style={swatchStyle(sw?.color ?? null)}
        aria-label={`${label}: ${sw === undefined ? "no color" : `${sw.char} ${sw.color ?? "clear"}`}. Open color picker`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      />
      <Select label={label} value={value} options={ctx.swatches.map((s) => s.char)} labels={labels} mixed={mixed} disabled={disabled} onPick={onPick} />
      {open ? (
        <FloatingColorPicker
          anchor={btn}
          layerRef={layer}
          label={`${label} color`}
          hex={sw?.color ?? null}
          swatches={ctx.swatches}
          selectedChar={value}
          onPickChar={(c) => onPick(c)}
          onHex={sw !== undefined && sw.color !== null && ctx.editSwatch !== undefined ? (hex, phase) => ctx.editSwatch!(sw.char, hex, phase) : undefined}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
