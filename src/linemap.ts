// A compiled module's lineMap as it is stored (precompiled library chunks, optional packages' pre chunks, the local
// compile cache): run-length and delta encoded, since most JS lines of a Python line come in runs.  In memory
// (src/emit.ts Compiled, src/runtime/index.ts ScriptInfo) it is per line: lineMap[jsLine] is the Python line.
//
//   ["r", d1, n1, d2, n2, ...]   n1 lines map to line d1, the next n2 to d1 + d2, ...
//
// The leading "r" marks the form, so a stored per-line array (a plain array of numbers, as written before) is never
// read as runs: it is used as it is.  Anything else, or runs that don't cover exactly the code's lines (one entry per
// JS line, plus index 0), is refused (null), and the module is compiled from its source instead.
export const RUNS = "r";

export function encodeLineMap(lineMap: number[]): (string | number)[] {
  const out: (string | number)[] = [RUNS];
  let prev = 0;
  for (let i = 0; i < lineMap.length; ) {
    let j = i + 1;
    while (j < lineMap.length && lineMap[j] === lineMap[i]) j++;
    out.push(lineMap[i] - prev, j - i);
    prev = lineMap[i];
    i = j;
  }
  return out;
}

// (the number of lines of code, as its lineMap counts them: one per line, plus index 0)
export function lineMapLength(code: string): number {
  let n = 2;
  for (let i = code.indexOf("\n"); i >= 0; i = code.indexOf("\n", i + 1)) n++;
  return n;
}

// The per-line lineMap of `code` from its stored form, or null when it isn't one.
export function expandLineMap(stored: unknown, code: string): number[] | null {
  if (!Array.isArray(stored)) return null;
  if (stored[0] !== RUNS) return stored as number[];
  const want = lineMapLength(code);
  if (stored.length % 2 !== 1) return null;
  const out: number[] = [];
  let line = 0;
  for (let i = 1; i < stored.length; i += 2) {
    const d = stored[i], n = stored[i + 1];
    if (!Number.isSafeInteger(d) || !Number.isSafeInteger(n) || n < 1 || out.length + n > want) return null;
    line += d;
    if (line < 0 || !Number.isSafeInteger(line)) return null;
    for (let k = 0; k < n; k++) out.push(line);
  }
  return out.length === want ? out : null;
}
