// Rill, Sagebrush's R mode (design/rill.md): the CLI's and the prompt's side.  `sagebrush --r` (or `--rill`) runs R:
// `-c` source, a .R file and R on stdin as Rscript runs a program, and the interactive prompt as R's console does.
import { R } from "./compile";
import { getattr } from "./runtime/object";

/** An R program as the Python that runs it: lib/_rill's run(), whose result is the exit status.  (A JSON string is a
 * valid Python string literal.)  shared: run in the session the prompt then goes on in (-i), so what the program
 * defined is there, as R's console after `R -e` would have it. */
export function rillSource(src: string, shared = false): string {
  // (its figures shown as the other modes' are: SVG files, --figures DIR's, src/cli.ts R.host.display)
  return `import sys, _rill\n_rill.host_shows_figures()\nsys.exit(_rill.run(${JSON.stringify(src)}${shared ? ", shared=True" : ""}))\n`;
}

/** The command line's prompt shows R's figures as its other modes' are (SVG files, src/cli.ts R.host.display), as a
 * console: its page kept from one input to the next, as R's console does, and shown at the end of each input that
 * changed it. */
export function rillShowsFigures(): void {
  R.callObj(getattr(R.importModule("_rill"), "host_shows_figures"), [true]);
}

/** One input at the prompt (or a notebook cell) as the Python that runs it in the shared session: an error is reported
 * on stderr and the session goes on.  Run in the session's own host module (__sagebrush_host__), never in __main__:
 * Python cells share that, and neither a variable _rill nor a rebound __import__ there may reach R's cells. */
export function rillCellSource(src: string): string {
  return `import _rill\n_rill.run_cell(${JSON.stringify(src)})\n`;
}

/** Whether the lines typed so far end inside an R statement (the prompt then reads another line, after "+ "). */
export function rillIsIncomplete(src: string): boolean {
  const v = R.callObj(getattr(R.importModule("_rill"), "is_incomplete"), [src]);
  return v === true || String(R.str(v)) === "True";
}

/** R's own q() or quit() at the prompt: the session ends with its status (0 unless one is given), else null. The
 * input is parsed and its arguments matched as R matches them (lib/_rill quit_status): a q the session binds is
 * called, and a malformed call is R's syntax error, never an exit. */
export function rillQuit(src: string): number | null {
  if (!/\b(?:q|quit)\b/.test(src)) return null;
  const v = R.callObj(getattr(R.importModule("_rill"), "quit_status"), [src]);
  if (typeof v === "number") return v;
  const s = String(R.str(v));
  return s === "None" ? null : Number(s);
}

/** Why `--r` can't run what the other arguments ask for, or null: -m (a Python module) and --emit (no Python is
 * compiled from R) are refused; -c, a file, stdin and the prompt are R's. */
export function rillRefusal(o: { mod: string | null; emit: boolean }): string | null {
  if (o.mod !== null) return "--r runs R: -m runs a Python module";
  if (o.emit) return "--r runs R: --emit has nothing to print (R isn't compiled to Python)";
  return null;
}

/** The R prompt's first lines: Sagebrush's version (without its Python language), and how to leave. */
export const rillBanner = (version: string) => `${version.replace(/ \(.*\)$/, "")} (R, a subset, on a JavaScript runtime: what is not implemented yet says so)\nType q() or Ctrl-D to leave.\n`;

/** Tab completion in R (src/interactive.ts completeIn): the R name before the caret, completed from the session's
 * variables, the functions and values Rill implements and R's reserved words (lib/_rill completions); never Python's
 * names. Nothing inside a string, after $ or @ (an element's name) or :: (a package's). [matches, the name]. */
export function rillCompletions(line: string): [string[], string] {
  const m = /(?:[A-Za-z]|\.(?![0-9]))[A-Za-z0-9._]*$/.exec(line);
  if (!m) return [[], ""];
  const word = m[0], before = line.slice(0, m.index);
  if (/(?:[$@]|::)\s*$/.test(before) || /[\w.]$/.test(before)) return [[], word];
  // (inside a string or a comment, as far as the line shows: nothing)
  let q: string | null = null;
  for (let i = 0; i < before.length; i++) {
    const c = before[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; }
    else if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "#") return [[], word];
  }
  if (q !== null) return [[], word];
  try {
    const v = R.callObj(getattr(R.importModule("_rill"), "completions"), [word]);
    return [R.toArray(R.builtins.list(v)).filter((n: unknown) => typeof n === "string"), word];
  } catch {
    return [[], word];
  }
}

/** A .R file is R's. */
export const isRFile = (f: string | null) => f !== null && /\.[Rr]$/.test(f);
