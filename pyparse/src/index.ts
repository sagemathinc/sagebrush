// Python source -> CPython-shaped AST, with CPython's exact SyntaxErrors.
import { GeneratedParser } from "./parser.gen";
export { PegenError } from "./pegen";
export type { SyntaxErrorInfo, ParseWarning } from "./pegen";
import type { ParseWarning } from "./pegen";

/** Parse like ast.parse(source, mode=mode): "exec" (default), "eval" or
 *  "single".  Returns a CPython-shaped AST; throws PegenError.
 *  opts.sage enables Sage operators (`^` is `**`, `^^` is xor).  opts.warn is told each SyntaxWarning
 *  CPython's parser gives (an invalid escape sequence in a literal), as it is found; opts.interactive: the
 *  source is compile()'s "single" mode's (a warning's line keeps its own line end, as eval mode's). */
export function parse(
  source: string,
  mode: "exec" | "eval" | "single" = "exec",
  opts: { sage?: boolean; warn?: (w: ParseWarning) => void; interactive?: boolean } = {},
): any {
  return new GeneratedParser(source, opts).run(mode);
}
