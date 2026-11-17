/**
 * The painting code, loaded on first use: the stage controller imports this when a paint tool is first chosen, so none of it is in
 * the editor's first load (`apps/editor/src/bundle-budget.test.ts`).
 */
export { PaintController } from "./paint-controller";
export { PaintKeys } from "./keys";