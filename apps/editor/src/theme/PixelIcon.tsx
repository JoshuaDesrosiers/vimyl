import { ICON_SIZE, iconPath, type IconName } from "./icons";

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
  const size = ICON_SIZE * Math.max(1, Math.round(scale));
  return (
    <svg className="pxi" width={size} height={size} viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false" data-icon={name}>
      <path d={iconPath(name)} fill="currentColor" />
    </svg>
  );
}
