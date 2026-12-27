// Unicode 16 normalization (UAX #15): decompose (including algorithmic Hangul), order
// each run of combining marks by class, and optionally compose unblocked pairs.
// The mapping and composition exclusions are recorded by gen-unicodedata.py.

import { allocStr } from "./argconv";
import { admitHeap } from "./heap";
import { pollInterrupt } from "./ops";
import { unicodeTables } from "./special-load";

const CODE_POINT_RADIX = 0x110000;
const hex = (s: string) => parseInt(s, 16);

function records<T>(data: string, decode: (key: string, value: string) => T): T[] {
  return data.slice(0, -1).split(";").map((record) => {
    const split = record.indexOf(":");
    return decode(record.slice(0, split), record.slice(split + 1));
  });
}

function property(data: string): (cp: number) => string {
  const ranges = records(data, (key, value) => [hex(key), value] as const);
  return (cp) => {
    let lo = 0, hi = ranges.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (ranges[mid][0] <= cp) lo = mid;
      else hi = mid;
    }
    return ranges[lo][1];
  };
}

let categories: ((cp: number) => string) | undefined;
let widths: ((cp: number) => string) | undefined;
export const category = (cp: number): string => (categories ??= property(unicodeTables().CATEGORY))(cp);
export const eastAsianWidth = (cp: number): string => (widths ??= property(unicodeTables().EAST_ASIAN_WIDTH))(cp);

const pairKey = (a: number, b: number) => a * CODE_POINT_RADIX + b;
const points = (value: string) => value.split(",").map(hex);
const normalizationTables = () => ({
  classes: new Map(records(unicodeTables().COMBINING, (key, value) => [hex(key), hex(value)] as const)),
  canonical: new Map(records(unicodeTables().NFD, (key, value) => [hex(key), points(value)] as const)),
  compatibility: new Map(records(unicodeTables().NFKD, (key, value) => [hex(key), points(value)] as const)),
  pairs: new Map(records(unicodeTables().COMPOSE, (key, value) => {
    const [a, b] = points(key);
    return [pairKey(a, b), hex(value)] as const;
  })),
});
let tables: ReturnType<typeof normalizationTables> | undefined;

const S_BASE = 0xac00, L_BASE = 0x1100, V_BASE = 0x1161, T_BASE = 0x11a7;
const L_COUNT = 19, V_COUNT = 21, T_COUNT = 28;
const N_COUNT = V_COUNT * T_COUNT, S_COUNT = L_COUNT * N_COUNT;

function composeHangul(a: number, b: number): number | undefined {
  const l = a - L_BASE, v = b - V_BASE;
  if (l >= 0 && l < L_COUNT && v >= 0 && v < V_COUNT) return S_BASE + (l * V_COUNT + v) * T_COUNT;
  const s = a - S_BASE, t = b - T_BASE;
  if (s >= 0 && s < S_COUNT && s % T_COUNT === 0 && t > 0 && t < T_COUNT) return a + t;
  return undefined;
}

function orderMarks(chars: number[], combining: (cp: number) => number): void {
  let from = 0, previous = 0, unordered = false;
  for (let i = 0; i <= chars.length; i++) {
    if ((i & 65535) === 0) pollInterrupt();
    const ccc = i === chars.length ? 0 : combining(chars[i]);
    if (ccc === 0) {
      if (unordered) {
        let comparisons = 0;
        const ordered = chars.slice(from, i).sort((a, b) => {
          if ((++comparisons & 65535) === 0) pollInterrupt();
          return combining(a) - combining(b);
        });
        for (let j = 0; j < ordered.length; j++) chars[from + j] = ordered[j];
      }
      from = i + 1;
      unordered = false;
    } else if (ccc < previous) {
      unordered = true;
    }
    previous = ccc;
  }
}

function compose(chars: number[], combining: (cp: number) => number, pairs: ReadonlyMap<number, number>): void {
  let write = 0, starter = -1, lastClass = 0;
  for (let i = 0; i < chars.length; i++) {
    if ((i & 65535) === 0) pollInterrupt();
    const cp = chars[i], ccc = combining(cp);
    if (starter >= 0 && (lastClass === 0 || lastClass < ccc)) {
      const a = chars[starter];
      const composite = composeHangul(a, cp) ?? pairs.get(pairKey(a, cp));
      if (composite !== undefined) {
        chars[starter] = composite;
        continue;
      }
    }
    if (ccc === 0) starter = write;
    chars[write++] = cp;
    lastClass = ccc;
  }
  chars.length = write;
}

// Normalization never crosses a boundary: a code point whose decomposition
// starts with a class-0 code point that (for the composing forms) is never the
// second of a composition pair (nor a Hangul V or T jamo). No mark is
// reordered across it, and nothing before it composes with what follows. So
// the text is normalized segment by segment, each from one boundary to the
// next. A segment the quick check keeps (UAX #15, section 9: no code point the
// form changes or may compose, marks in canonical order) is skipped without
// work space, and segments that come out unchanged are copied: an unchanged
// string is returned itself, and the work space is one segment's.
type Tables = ReturnType<typeof normalizationTables>;
// (whether a code point with a decomposition recomposes to itself, per form: only code points the tables
// map are kept, so each cache stays within the tables' size whatever text is normalized)
const recomposeCache = [new Map<number, boolean>(), new Map<number, boolean>()];
let seconds: Set<number> | undefined;

function decomposeInto(out: number[], cp: number, decomposition: (cp: number) => number[] | undefined): number {
  const s = cp - S_BASE;
  if (s >= 0 && s < S_COUNT) {
    const trail = s % T_COUNT;
    out.push(L_BASE + Math.floor(s / N_COUNT), V_BASE + Math.floor((s % N_COUNT) / T_COUNT));
    if (trail !== 0) out.push(T_BASE + trail);
    return trail === 0 ? 2 : 3;
  }
  const mapping = decomposition(cp);
  if (mapping === undefined) {
    out.push(cp);
    return 1;
  }
  for (const mapped of mapping) out.push(mapped);
  return mapping.length;
}

// (a code point's full decomposition, in UTF-16 units; nothing cached)
function decomposedUnits(cp: number, decomposition: (cp: number) => number[] | undefined): number {
  const s = cp - S_BASE;
  if (s >= 0 && s < S_COUNT) return s % T_COUNT === 0 ? 2 : 3;
  const mapping = decomposition(cp);
  if (mapping === undefined) return cp > 0xffff ? 2 : 1;
  let v = 0;
  for (const c of mapping) v += c > 0xffff ? 2 : 1;
  return v;
}

function normalizePoints(chars: number[], t: Tables, composed: boolean): number[] {
  const combining = (cp: number) => t.classes.get(cp) ?? 0;
  orderMarks(chars, combining);
  if (composed) compose(chars, combining, t.pairs);
  return chars;
}

export function normalize(source: string, compatibility: boolean, composed: boolean): string {
  return normalized(source, compatibility, composed, false)!;
}

// (whether the source is already in the form: false at the first segment that
// changes, without building the result)
export function isNormalized(source: string, compatibility: boolean, composed: boolean): boolean {
  return normalized(source, compatibility, composed, true) === source;
}

const YES = 0, MAYBE = 1, NO = 2;

function normalized(source: string, compatibility: boolean, composed: boolean, check: boolean): string | null {
  if (!/[^\x00-\x7f]/.test(source)) return source;
  const t = tables ??= normalizationTables();
  const decomposition = (cp: number) => (compatibility ? t.compatibility.get(cp) : undefined) ?? t.canonical.get(cp);
  const recomposes = recomposeCache[compatibility ? 1 : 0];
  const hangul = (cp: number) => cp >= S_BASE && cp < S_BASE + S_COUNT;
  if (composed && seconds === undefined) {
    seconds = new Set<number>();
    for (const key of t.pairs.keys()) seconds.add(key % CODE_POINT_RADIX);
  }
  const second = (cp: number) => composed && (seconds!.has(cp) || (cp >= V_BASE && cp < V_BASE + V_COUNT) || (cp > T_BASE && cp < T_BASE + T_COUNT));
  // (a Hangul syllable decomposes to a leading jamo L, a boundary)
  const boundary = (cp: number): boolean => {
    if (cp < 0x80 || hangul(cp)) return true;
    const first = decomposition(cp)?.[0] ?? cp;
    return (t.classes.get(first) ?? 0) === 0 && !second(first);
  };
  // (a code point's quick check, UAX #15's NF*_QC: YES when the form keeps it
  // as it is, MAYBE when it may compose with what precedes it, NO when the
  // form changes it)
  const quick = (cp: number): number => {
    if (cp < 0x80) return YES;
    if (second(cp)) return MAYBE;
    // (a syllable recomposes to itself; decomposing forms take it apart)
    if (hangul(cp)) return composed ? YES : NO;
    const mapping = decomposition(cp);
    if (mapping === undefined) return YES;
    if (!composed) return NO;
    let v = recomposes.get(cp);
    if (v === undefined) {
      const back = normalizePoints(mapping.slice(), t, true);
      v = back.length === 1 && back[0] === cp;
      recomposes.set(cp, v);
    }
    if (!v) return NO;
    // (one that recomposes to itself may still compose with what precedes it
    // when its decomposition starts with a second of a pair or a mark:
    // U+113C5 after U+1138B is U+1138E U+113C2)
    return second(mapping[0]) || (t.classes.get(mapping[0]) ?? 0) !== (t.classes.get(cp) ?? 0) ? MAYBE : YES;
  };
  // (a segment's quick check, UAX #15's: YES when every code point is YES and
  // the marks are in canonical order, so the segment is unchanged and needs no
  // work space, NO at a NO code point or marks out of order; a MAYBE code point
  // with no class-0 code point before it in the segment has nothing to compose
  // with, as at the start of a text of marks)
  const segment = (from: number, to: number): number => {
    let result = YES, last = 0, starter = false;
    for (let k = from; k < to;) {
      const cp = source.codePointAt(k)!;
      k += cp > 0xffff ? 2 : 1;
      const ccc = cp < 0x80 ? 0 : t.classes.get(cp) ?? 0;
      if (ccc !== 0 && last > ccc) return NO;
      last = ccc;
      const q = quick(cp);
      if (q === NO) return NO;
      if (q === MAYBE && starter) result = MAYBE;
      if (ccc === 0) starter = true;
    }
    return result;
  };
  // (pieces of the result: copied runs of the source and normalized segments,
  // joined 4096 at a time into flat strings, so a text of many short
  // segments doesn't hold one small string per segment)
  const pieces: string[] = [], pending: string[] = [];
  const add = (piece: string) => {
    pending.push(piece);
    if (pending.length >= 4096) {
      pieces.push(pending.join(""));
      pending.length = 0;
    }
  };
  // (at the first segment that changes, the rest of the result bounded: each
  // remaining code point's full decomposition, which composition only
  // shortens; the bound's pieces and their joined copy admitted against the
  // heap, so an expanding text is a MemoryError up front, never a host
  // out-of-memory abort, and an unchanged text reserves nothing)
  let admitted = false;
  const admitRest = (from: number) => {
    admitted = true;
    let bound = from;
    for (let k = from, n = 0; k < source.length;) {
      if ((n++ & 65535) === 0) pollInterrupt();
      const cp = source.codePointAt(k)!;
      k += cp > 0xffff ? 2 : 1;
      bound += cp < 0x80 ? 1 : decomposedUnits(cp, decomposition);
    }
    if (bound > source.length) admitHeap(4 * bound, "normalizing Unicode text");
  };
  let copyFrom = 0, units = 0, seen = 0;
  let i = 0;
  while (i < source.length) {
    if ((seen++ & 65535) === 0) pollInterrupt();
    const cp = source.codePointAt(i)!;
    const w = cp > 0xffff ? 2 : 1;
    // the segment: this code point and every one up to the next boundary
    let j = i + w;
    while (j < source.length) {
      const next = source.codePointAt(j)!;
      if (boundary(next)) break;
      j += next > 0xffff ? 2 : 1;
      if ((seen++ & 65535) === 0) pollInterrupt();
    }
    // (a segment the quick check keeps: nothing to do)
    const q = segment(i, j);
    if (q === YES) {
      i = j;
      continue;
    }
    if (check && q === NO) return null;
    const chars: number[] = [];
    let n = 0, admitAt = 65536;
    for (let k = i; k < j;) {
      const c = source.codePointAt(k)!;
      k += c > 0xffff ? 2 : 1;
      n += decomposeInto(chars, c, decomposition);
      // (a segment's work space: its decomposed points, their sort and its text)
      if (n >= admitAt) {
        admitHeap(40 * n, "normalizing Unicode text");
        admitAt = 2 * n;
      }
    }
    normalizePoints(chars, t, composed);
    let text = "";
    for (let k = 0; k < chars.length; k += 1024) text += String.fromCodePoint(...chars.slice(k, k + 1024));
    if (text !== source.slice(i, j)) {
      if (check) return null;
      if (!admitted) admitRest(i);
      if (copyFrom < i) add(source.slice(copyFrom, i));
      units += i - copyFrom + text.length;
      allocStr(units);
      add(text);
      copyFrom = j;
    }
    i = j;
  }
  if (copyFrom === 0) return source;
  if (copyFrom < source.length) add(source.slice(copyFrom));
  units += source.length - copyFrom;
  allocStr(units);
  admitHeap(2 * units, "normalizing Unicode text");
  return pieces.length === 0 ? pending.join("") : pieces.concat(pending).join("");
}
