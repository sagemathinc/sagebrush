// Python source -> CPython-shaped AST, with CPython's exact SyntaxErrors.
import { GeneratedParser } from "./parser.gen";
export { PegenError } from "./pegen";
export type { SyntaxErrorInfo, ParseWarning } from "./pegen";
import type { ParseWarning } from "./pegen";

/** Parse like ast.parse(source, mode=mode): "exec" (default), "eval",
 *  "single" or "func_type".  Returns a CPython-shaped AST; throws PegenError.
 *  opts.sage enables Sage operators (`^` is `**`, `^^` is xor).  opts.warn is told each SyntaxWarning
 *  CPython's parser gives (an invalid escape sequence in a literal), as it is found; opts.interactive: the
 *  source is compile()'s "single" mode's (a warning's line keeps its own line end, as eval mode's).
 *  opts.intMaxStrDigits: sys.get_int_max_str_digits(), applied to decimal int literals (0, the default: none).
 *  opts.featureVersion: ast.parse's feature_version, the minor version of the Python 3 whose newer syntax is refused.
 *  opts.barry: `from __future__ import barry_as_FLUFL` holds from the start (<> for !=); opts.noImpliedDedent:
 *  compile()'s PyCF_DONT_IMPLY_DEDENT, the end of a "single" source doesn't end a block still open. */
export function parse(
  source: string,
  mode: "exec" | "eval" | "single" | "func_type" = "exec",
  opts: { sage?: boolean; warn?: (w: ParseWarning) => void; interactive?: boolean; intMaxStrDigits?: number; featureVersion?: number; barry?: boolean; noImpliedDedent?: boolean } = {},
): any {
  return new GeneratedParser(source, { ...opts, bareEnd: mode === "eval" }).run(mode);
}
