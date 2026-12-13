// CPython 3.14 uses Unicode 16. Filter Unicode 17 additions and supplement
// the properties and mappings missing in the oldest supported Node.
import * as Data from "./str-unicode-data";
import { allocStr, MAX_STR } from "./argconv";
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

// (the most units the host's case mapping makes of one, ΐ's uppercase three, and for each code unit whether the host
// changes it, bit 0, and how many more units it makes, the rest, read from the host at the first string long enough
// to need it: only U+0130 grows in lower, no astral character's mapping is longer, and a surrogate counts as changed)
const MAX_GROWTH = 3;
const growth: Partial<Record<"upper" | "lower", Uint8Array>> = {};

// Whether the host changes some character of t, a string past ASCII. The host's mapping of t is no longer than the
// longest string the host holds, or MemoryError, before the host is asked (past it the host crashes); Python's result
// is as long, its special characters mapping one for one.
function hostChanges(t: string, mode: "upper" | "lower"): boolean {
  if (t.length * MAX_GROWTH <= MAX_STR) return (mode === "upper" ? /\p{CWU}/u : /\p{CWL}/u).test(t);
  let more = growth[mode];
  if (more === undefined) {
    more = growth[mode] = new Uint8Array(0x10000);
    for (let u = 0; u < 0x10000; u++) {
      const c = String.fromCharCode(u), m = mode === "upper" ? c.toUpperCase() : c.toLowerCase();
      more[u] = (m.length - 1) << 1 | +(m !== c || (u & 0xf800) === 0xd800);
    }
  }
  let n = t.length, changed = 0;
  for (let i = 0; i < t.length; i++) {
    const v = more[t.charCodeAt(i)];
    n += v >> 1;
    changed |= v;
    if ((i & 0xfffff) === 0xfffff) pollInterrupt();
  }
  allocStr(n);
  return (changed & 1) === 1;
}

// s from s[from] on mapped by the host at once, in one flat string, as the base did, when that is Python's mapping
// (the host maps each special character of s as Python does, and each sigma by Python's final-sigma context, which
// reads all of s), and whether that is s from s[from] on unchanged, or else undefined. (Only the special characters
// are checked, in place, so the peak is the host's own result; the first from units are never given to the host, so
// its result is never longer than Python's.)
function hostCase(s: string, mode: "upper" | "lower", from = 0): [string, boolean] | undefined {
  admitHeap(s.length, "string casing");
  const host = (c: string) => mode === "upper" ? c.toUpperCase() : c.toLowerCase();
  const t = from ? s.slice(from) : s, ascii = /^[\x00-\x7f]*$/.test(t);
  // (the host copies even a string it leaves unchanged: one with no character it changes is its own result)
  const changes = ascii ? (mode === "upper" ? /[a-z]/ : /[A-Z]/).test(t) : hostChanges(t, mode), out = changes ? host(t) : t;
  if (ascii) return [out, !changes];
  special ??= {
    upper: new RegExp(`[${cls(Data.UPPER_OVERRIDES.keys())}]|${Data.AFTER_UNICODE_16.source}`, "gu"),
    lower: new RegExp(`[${cls(Data.LOWER_OVERRIDES.keys())}\\u03a3\\u0130]|${Data.AFTER_UNICODE_16.source}`, "gu"),
  };
  // (in lower, shift is where s[i] is in out, less i; one sigma the host cased otherwise, as the first of the rest
  // after capitalize's first character, whose context the host doesn't see, is mended in place, at mend)
  const re = special[mode];
  let shift = -from, n = 0, mend = -1, mended = "";
  re.lastIndex = from;
  for (let m = re.exec(s); m !== null; m = re.exec(s)) {
    const c = m[0], i = m.index;
    const sigma = c === "\u03a3" && mode === "lower";
    const want = sigma ? (precededByCased(s, i) && !followedByCased(s, i + 1) ? "ς" : "σ") : Data.AFTER_UNICODE_16.test(c) ? c :
      (mode === "upper" ? Data.UPPER_OVERRIDES : Data.LOWER_OVERRIDES).get(c) ?? host(c);
    if (sigma && out[i + shift] !== want) {
      if (mend >= 0) return;
      mend = i + shift, mended = want;
    } else if (!sigma && host(c) !== want) return;
    if (mode === "lower") shift += want.length - c.length;
    if ((++n & 4095) === 0) pollInterrupt();
  }
  return mend < 0 ? [out, !changes] : [out.slice(0, mend) + mended + out.slice(mend + 1), false];
}

/** How many code units mapCase has cased character by character, not by the host at once (read by tests: the host's
 *  way is the one whose peak is its own result, so a large string with a sigma stays within a small heap, #13212). */
export const caseStats = { charLoopUnits: 0 };

export function mapCase(s: string, mode: Mapping): string {
  if (mode === "upper" || mode === "lower") {
    const out = hostCase(s, mode);
    if (out !== undefined) return out[0];
  }
  if (mode === "capitalize" && s.length > 2) {
    // (the first character by its title mapping, and only the rest lowercased by the host when it can be, in s's
    // context; s itself when neither changes)
    const first = String.fromCodePoint(s.codePointAt(0)!), tail = hostCase(s, "lower", first.length);
    if (tail !== undefined) {
      const head = mapCase(first, "capitalize"), [lowered, same] = tail;
      if (head === first && same) return s;
      allocStr(head.length + lowered.length);
      return head + lowered;
    }
  }
  // (the output admitted as it grows, chunk by chunk: a worst-case estimate
  // up front would refuse results that fit)
  caseStats.charLoopUnits += s.length;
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
