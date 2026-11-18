import { LINE_ICONS, type IconName } from "./icons";

/** Props of {@link PixelIcon}. */
export interface PixelIconProps {
  name: IconName;
  /** Whole-pixel scale: the icon is `9 * scale` CSS pixels wide. Default 2, as in the mockup. */
  scale?: number;
}

/**
 * A 9x9 pixel-art icon drawn as one crisp SVG path, in the current text color (white on black, black when the button is
 * pressed and inverted). It is decorative: the button that holds it carries the accessible name.
 *
 * @example
 * <button aria-label="Pencil tool"><PixelIcon name="pencil" /></button>
 */
export function PixelIcon({ name, scale = 2 }: PixelIconProps) {
  // A modern line icon: 16 CSS pixels at the default scale, 14 at scale 1.
  const size = scale <= 1 ? 14 : 16 + (Math.round(scale) - 2) * 4;
  return (
    <svg className="pxi" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-icon={name}>
      <path d={LINE_ICONS[name]} />
    </svg>
  );
}
