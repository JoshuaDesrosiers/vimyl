/** One choice of a {@link Seg}. */
export interface SegOption<T extends string> {
  value: T;
  label: string;
  /** Longer accessible name, when the label is short. */
  title?: string;
}

/** Props of {@link Seg}. */
export interface SegProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  options: readonly SegOption<T>[];
  value: T;
  onChange(value: T): void;
}

/**
 * A segmented switch (the Design | Animate | Code mode switch). A group of toggle buttons: exactly one has
 * `aria-pressed="true"`, and the active one is named by its text, not only by color.
 *
 * @example
 * <Seg label="Mode" options={[{ value: "design", label: "Design" }]} value="design" onChange={setMode} />
 */
export function Seg<T extends string>({ label, options, value, onChange }: SegProps<T>) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
