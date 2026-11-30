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
// The characters whose Python mapping may not be the host's own: the overrides, Unicode 17 assignments, and for
// lower the sigma (the host's final-sigma context reads its own Unicode) and U+0130, the one character whose
// lowercase is longer, so that every other character keeps its place in the host's result
const cls = (keys: Iterable<string>) => [...keys].map((c) => `\\u{${c.codePointAt(0)!.toString(16)}}`).join("");
let special: Record<"upper" | "lower", RegExp> | undefined;

// Like followedByCased, backwards from just before s[i]: as CPython's final-sigma rule
function precededByCased(s: string, i: number): boolean {
  let n = 0;
  while (i > 0) {
    const j = i > 1 && (s.charCodeAt(i - 1) & 0xfc00) === 0xdc00 && (s.charCodeAt(i - 2) & 0xfc00) === 0xd800 ? i - 2 : i - 1;
    const prev = String.fromCodePoint(s.codePointAt(j)!);
    if (!caseIgnorable(prev)) return caseOf(prev) !== undefined;
    i -= prev.length;
    if ((++n & 4095) === 0) pollInterrupt();
  }
  return false;
}

// s mapped by the host at once, in one flat string, as the base did, when from s[from] on that is Python's mapping
// (the host maps each special character of s as Python does, and each sigma by Python's final-sigma context), or
// else undefined. (Only the special characters are checked, in place, so the peak is the host's own result.)
function hostCase(s: string, mode: "upper" | "lower", from = 0): string | undefined {
  admitHeap(s.length, "string casing");
  const host = (c: string) => mode === "upper" ? c.toUpperCase() : c.toLowerCase();
  // (the host copies even a string it leaves unchanged: one with no character it changes is its own result)
  const out = (mode === "upper" ? /\p{CWU}/u : /\p{CWL}/u).test(s) ? host(s) : s;
  if (/^[\x00-\x7f]*$/.test(s)) return out;
  special ??= {
    upper: new RegExp(`[${cls(Data.UPPER_OVERRIDES.keys())}]|${Data.AFTER_UNICODE_16.source}`, "gu"),
    lower: new RegExp(`[${cls(Data.LOWER_OVERRIDES.keys())}\\u03a3\\u0130]|${Data.AFTER_UNICODE_16.source}`, "gu"),
  };
  // (in lower, shift is where s[i] is in out, less i; the first from units are mapped without context)
  const re = special[mode];
  let shift = from && host(s.slice(0, from)).length - from, n = 0;
  re.lastIndex = from;
  for (let m = re.exec(s); m !== null; m = re.exec(s)) {
    const c = m[0], i = m.index;
    const sigma = c === "\u03a3" && mode === "lower";
    const want = sigma ? (precededByCased(s, i) && !followedByCased(s, i + 1) ? "ς" : "σ") : Data.AFTER_UNICODE_16.test(c) ? c :
      (mode === "upper" ? Data.UPPER_OVERRIDES : Data.LOWER_OVERRIDES).get(c) ?? host(c);
    if (sigma ? out[i + shift] !== want : host(c) !== want) return;
    if (mode === "lower") shift += want.length - c.length;
    if ((++n & 4095) === 0) pollInterrupt();
  }
  return out;
}

export function mapCase(s: string, mode: Mapping): string {
  if (mode === "upper" || mode === "lower") {
    const out = hostCase(s, mode);
    if (out !== undefined) return out;
  }
  if (mode === "capitalize" && s.length > 2) {
    // (the first character by its title mapping, the rest lowercased by the host when it can be, in s's context; an
    // uncased first character, say, is its own title and lowercase, and the host's result is then the answer, uncopied)
    const first = String.fromCodePoint(s.codePointAt(0)!), lowered = hostCase(s, "lower", first.length);
    if (lowered !== undefined) {
      const head = mapCase(first, "capitalize"), low = first.toLowerCase();
      if (head === low) return lowered;
      allocStr(head.length + lowered.length - low.length);
      return head + lowered.slice(low.length);
    }
  }
  // (the output admitted as it grows, chunk by chunk: a worst-case estimate
  // up front would refuse results that fit)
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
