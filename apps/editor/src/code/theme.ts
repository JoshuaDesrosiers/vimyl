/**
 * The code editor's look, from the design tokens (`theme/tokens.css`, `design-system.md`): black ground, white text, muted line
 * numbers, and the accent colors for syntax only: keywords purple, strings green, numbers orange, `@field` decorators yellow,
 * types and components cyan, comments muted italic. No radius, no blur; focus is a dashed outline that is never removed.
 */
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

export const codeTheme = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "var(--bk)", color: "var(--wh)", fontFamily: "var(--font-ui)", fontSize: "19px" },
    ".cm-scroller": { fontFamily: "var(--font-ui)", lineHeight: "21px", overflow: "auto" },
    ".cm-content": { caretColor: "var(--wh)", padding: "6px 0" },
    ".cm-line": { padding: "0 12px 0 6px" },
    "&.cm-focused": { outline: "1px dashed var(--wh)", outlineOffset: "-3px" },
    ".cm-cursor, .cm-dropCursor": { borderLeft: "2px solid var(--wh)" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: "rgba(255,255,255,.35)" },
    ".cm-gutters": { backgroundColor: "var(--bk)", color: "var(--muted)", border: "0", borderRight: "1px dashed rgba(255,255,255,.35)" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 8px 0 10px", minWidth: "36px" },
    ".cm-activeLine": { backgroundColor: "rgba(255,255,255,.06)" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--wh)" },
    ".cm-foldPlaceholder": { backgroundColor: "transparent", border: "1px solid var(--wh)", color: "var(--wh)", borderRadius: "0", padding: "0 4px" },
    ".cm-matchingBracket": { outline: "1px solid var(--wh)", backgroundColor: "transparent" },
    ".cm-nonmatchingBracket": { outline: "1px solid var(--acc-pink)" },
    ".cm-tooltip": { backgroundColor: "var(--bk)", color: "var(--wh)", border: "1px solid var(--wh)", borderRadius: "0", boxShadow: "3px 3px 0 var(--wh)" },
    ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-ui)", fontSize: "19px" },
    ".cm-tooltip-autocomplete > ul > li": { padding: "0 8px" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--wh)", color: "var(--bk)" },
    ".cm-completionDetail": { color: "var(--muted)", marginLeft: "10px", fontStyle: "normal" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionDetail": { color: "var(--bk)" },
    ".cm-diagnostic": { padding: "2px 8px", borderLeft: "0", fontFamily: "var(--font-ui)" },
    ".cm-diagnostic-error": { borderLeft: "3px solid var(--acc-pink)" },
    ".cm-diagnostic-warning": { borderLeft: "3px solid var(--acc-yellow)" },
    ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--acc-pink)" },
    ".cm-lintRange-warning": { backgroundImage: "none", textDecoration: "underline wavy var(--acc-yellow)" },
    ".cm-grd-cell": { fontFamily: "var(--font-ui)" },
    ".cm-searchMatch": { outline: "1px solid var(--wh)", backgroundColor: "transparent" },
    ".cm-panels": { backgroundColor: "var(--bk)", color: "var(--wh)", borderTop: "1px solid var(--wh)" },
    ".cm-textfield, .cm-button": { backgroundImage: "none", backgroundColor: "var(--bk)", color: "var(--wh)", border: "1px solid var(--wh)", borderRadius: "0", fontFamily: "var(--font-ui)", fontSize: "17px" },
  },
  { dark: true },
);

/** Syntax colors: one per kind of token, the accents of the design system (all at least 4.5:1 on black). */
export const codeHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword], color: "var(--acc-purple)" },
  { tag: [t.string, t.special(t.string)], color: "var(--acc-green)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--acc-orange)" },
  { tag: [t.meta, t.annotation], color: "var(--acc-yellow)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--acc)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--muted)", fontStyle: "italic" },
  { tag: [t.propertyName, t.variableName], color: "var(--wh)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--wh)" },
  { tag: [t.separator, t.punctuation, t.brace, t.operator], color: "var(--wh)" },
  { tag: t.invalid, color: "var(--acc-pink)" },
]);

/** The theme and the syntax colors together. */
export function codeLook(): Extension {
  return [codeTheme, syntaxHighlighting(codeHighlight)];
}
