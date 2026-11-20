/**
 * Token pattern, ported from the reference `LEXRX`. In order:
 * 1. a token with a data suffix (`bg-pri*CART>0`, `hidden*!MENU`, `x*K==a`);
 * 2. a quoted string, possibly glued to a prefix, possibly unterminated;
 * 3. `)` with an optional `*N`;
 * 4. `(`;
 * 5. one of `> + ^`;
 * 6. any other run of characters.
 */
export const LEXRX =
  /[^\s()>+^"|]*\*!?[A-Za-z_]\w*(?:(?:==|!=|>=|<=|>|<)[^\s()+^"|]+)?|[^\s()>+^"]*"[^"]*"?|\)(?:\*\d+)?|\(|[>+^]|[^\s()>+^"]+/g;

/** Splits a source line into tokens. An unterminated quote runs to the end of the input. */
export function lex(src: string): string[] {
  return src.match(LEXRX) ?? [];
}
