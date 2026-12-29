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

/** The names that the var() of each `f(x, y) = e` under `node` binds: x and y, as globals, also inside a function. */
export function argumentNames(node: any): Set<string> {
  const out = new Set<string>();
  const walk = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    // (statements only: such a form is one, and an expression can be deep)
    if (n._type === "Expr") { if (n.silent) for (const name of n.value.args[0].value.split(",")) out.add(name); return; }
    for (const k of ["body", "orelse", "finalbody", "handlers", "cases"]) if (Array.isArray(n[k])) walk(n[k]);
  };
  walk(node);
  return out;
}

/** The assignments under `node` that `f(x, y) = e` stands for, each with its x and y.  In it they are the definition's own;
 *  outside it, as in a default of the function around it, x is any other x. */
export function symbolicDefinitions(node: any): Map<any, Set<string>> {
  const out = new Map<any, Set<string>>();
  const walk = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((s, i) => { if (s?.silent) out.set(n[i + 1], argumentNames(s)); else walk(s); });
    for (const k of ["body", "orelse", "finalbody", "handlers", "cases"]) if (Array.isArray(n[k])) walk(n[k]);
  };
  walk(node);
  return out;
}
