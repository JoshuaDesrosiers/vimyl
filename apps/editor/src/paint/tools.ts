/**
 * The paint tools' names: small, so the toolbar, the status bar and the editor's entry can name them without loading the tools themselves
 * (the gestures, the controller and the keyboard painter load the first time a paint tool is chosen).
 */

/** The tools of the toolbar that paint or select pixels. */
export type PaintTool = "pencil" | "eraser" | "fill" | "picker" | "line" | "rect" | "marquee";

/** Every paint tool, in toolbar order. */
export const PAINT_TOOLS: readonly PaintTool[] = ["pencil", "eraser", "fill", "picker", "line", "rect", "marquee"];

/** Display names, for labels and announcements. */
export const TOOL_LABELS: Readonly<Record<PaintTool, string>> = {
  pencil: "Pencil",
  eraser: "Eraser",
  fill: "Fill",
  picker: "Picker",
  line: "Line",
  rect: "Rectangle",
  marquee: "Select pixels",
};
