// The one door to a cell's or file's tree: Python's nodes for Python's text and for Sage's, each at the place it was
// typed.  No reader of Sage code has a rewritten text any more, so a line and column of the tree is one of the source.
import { parse } from "../pyparse/src/index";
import { lowerSage, parseSage } from "../pyparse/src/sage";
import type { ParseWarning } from "../pyparse/src/pegen";

export interface RawParseOptions {
  /** the source is Sage's: a whole number is an int constant, which our runtime reads as Sage's Integer in Sage code */
  sage?: boolean;
  /** the source is a file's: Sage makes a file's numbers at its top, so R.<x>, n = S, 3 is right there */
  file?: boolean;
  warn?: (w: ParseWarning) => void;
  interactive?: boolean;
  /** `from __future__ import barry_as_FLUFL` holds from the start */
  barry?: boolean;
}

/** The source's tree, of Python's nodes only.  Throws PegenError, its place in the source as typed. */
export function rawParse(source: string, mode: "exec" | "eval" | "single" = "exec", opts: RawParseOptions = {}): any {
  const { sage, file, ...rest } = opts;
  return sage ? lowerSage(parseSage(source, mode, { ...rest, file }), { plainIntegers: true }) : parse(source, mode, rest);
}
