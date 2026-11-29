// CPython 3.14 uses Unicode 16. Filter Unicode 17 additions and supplement
// the properties and mappings missing in the oldest supported Node.
import * as Data from "./str-unicode-data";
import { allocStr } from "./argconv";
import { admitHeap } from "./heap";
import { pollInterrupt } from "./ops";

export const isAlpha = (c: string) => Data.ALPHA_SUPPLEMENT.test(c) || (/\p{L}/u.test(c) && !Data.AFTER_UNICODE_16.test(c));
export const isNumeric = (c: string) => Data.NUMERIC_SUPPLEMENT.test(c) || (/\p{N}/u.test(c) && !Data.AFTER_UNICODE_16.test(c));
export const isPrintable = (c: string) => c === " " || Data.PRINTABLE_SUPPLEMENT.test(c) ||
  (!/[\p{C}\p{Z}]/u.test(c) && !Data.AFTER_UNICODE_16.test(c));
export const isNondecimalDigit = (c: string) => Data.NONDECIMAL_DIGIT.test(c);

export function isIdentifier(s: string): boolean {
  let start = true, n = 0;
  for (const c of s) {
    if (Data.AFTER_UNICODE_16.test(c)) return false;
    // All letters newly assigned in Unicode 16 also have XID_Start.
    if (!Data.ALPHA_SUPPLEMENT.test(c)) {
      if (start ? c !== "_" && !/\p{XID_Start}/u.test(c) :
        !/\p{XID_Continue}/u.test(c) && !Data.XID_CONTINUE_SUPPLEMENT.test(c)) return false;
    }
    start = false;
    if ((++n & 4095) === 0) pollInterrupt();
  }
  return !start;
}

type Case = "upper" | "lower" | "title";
function caseOf(c: string): Case | undefined {
  if (Data.AFTER_UNICODE_16.test(c)) return;
  if (/\p{Uppercase}/u.test(c) || Data.UPPERCASE_SUPPLEMENT.test(c)) return "upper";
  if (/\p{Lowercase}/u.test(c) || Data.LOWERCASE_SUPPLEMENT.test(c)) return "lower";
  if (/\p{Lt}/u.test(c)) return "title";
}
const caseIgnorable = (c: string) => Data.CASE_IGNORABLE_SUPPLEMENT.test(c) ||
  (/\p{Case_Ignorable}/u.test(c) && !Data.CASE_IGNORABLE_EXCLUSIONS.test(c) && !Data.AFTER_UNICODE_16.test(c));

export function hasCase(s: string, want: Case): boolean {
  let prevCased = false, anyCased = false, n = 0;
  for (const c of s) {
    const kind = caseOf(c);
    if (kind !== undefined) {
      if (want === "title" ? (kind === "lower") !== prevCased : kind !== want) return false;
      anyCased = true;
    }
    prevCased = kind !== undefined;
    if ((++n & 4095) === 0) pollInterrupt();
  }
  return anyCased;
}

// Look past case-ignorable characters even if they are themselves cased.
// A sigma is never case-ignorable, so these lookaheads cannot overlap.
function followedByCased(s: string, i: number): boolean {
  let n = 0;
  while (i < s.length) {
    const next = String.fromCodePoint(s.codePointAt(i)!);
    if (!caseIgnorable(next)) return caseOf(next) !== undefined;
    i += next.length;
    if ((++n & 4095) === 0) pollInterrupt();
  }
  return false;
}

type Mapping = Case | "capitalize" | "swapcase";
export function mapCase(s: string, mode: Mapping): string {
  if (/^[\x00-\x7f]*$/.test(s) && (mode === "upper" || mode === "lower")) {
    admitHeap(s.length, "string casing");
    return mode === "upper" ? s.toUpperCase() : s.toLowerCase();
  }
  // Unicode 16's full case mappings produce at most three UTF-16 units
  // per input code point. Admit the output before building it.
  const maxOutputBytes = 6 * s.length;
  admitHeap(maxOutputBytes, "string casing");
  let out = "", i = 0, prevCased = false, beforeSigma = false;
  const pieces: string[] = [];
  const flush = () => {
    const chunk = pieces.join("");
    allocStr(out.length + chunk.length);
    out += chunk;
    pieces.length = 0;
    pollInterrupt();
  };
  for (const c of s) {
    const kind = caseOf(c);
    const title = mode === "title" && !prevCased || mode === "capitalize" && i === 0;
    const lower = mode === "lower" || mode === "title" && prevCased ||
      mode === "capitalize" && i !== 0 || mode === "swapcase" && kind === "upper";
    i += c.length;
    let mapped = c;
    if (!Data.AFTER_UNICODE_16.test(c)) {
      if (lower) {
        mapped = c === "Σ" && beforeSigma && !followedByCased(s, i) ? "ς" : Data.LOWER_OVERRIDES.get(c) ?? c.toLowerCase();
      } else if (title || mode === "upper" || mode === "swapcase" && kind === "lower") {
        mapped = (title ? Data.TITLE_OVERRIDES.get(c) : undefined) ?? Data.UPPER_OVERRIDES.get(c) ?? c.toUpperCase();
      }
    }
    prevCased = kind !== undefined;
    if (!caseIgnorable(c)) beforeSigma = prevCased;
    pieces.push(mapped);
    if (pieces.length === 4096) flush();
  }
  if (pieces.length) flush();
  return out;
}
