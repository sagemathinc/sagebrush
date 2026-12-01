// Unicode 16 normalization (UAX #15): decompose (including algorithmic Hangul), order
// each run of combining marks by class, and optionally compose unblocked pairs.
// The mapping and composition exclusions are recorded by gen-unicodedata.py.

import { allocStr } from "./argconv";
import { admitHeap } from "./heap";
import { pollInterrupt } from "./ops";
import { CATEGORY, EAST_ASIAN_WIDTH, COMBINING, NFD, NFKD, COMPOSE } from "./unicodedata-tables";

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
export const category = (cp: number): string => (categories ??= property(CATEGORY))(cp);
export const eastAsianWidth = (cp: number): string => (widths ??= property(EAST_ASIAN_WIDTH))(cp);

const pairKey = (a: number, b: number) => a * CODE_POINT_RADIX + b;
const points = (value: string) => value.split(",").map(hex);
const normalizationTables = () => ({
  classes: new Map(records(COMBINING, (key, value) => [hex(key), hex(value)] as const)),
  canonical: new Map(records(NFD, (key, value) => [hex(key), points(value)] as const)),
  compatibility: new Map(records(NFKD, (key, value) => [hex(key), points(value)] as const)),
  pairs: new Map(records(COMPOSE, (key, value) => {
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

export function normalize(source: string, compatibility: boolean, composed: boolean): string {
  if (!/[^\x00-\x7f]/.test(source)) return source;
  const { classes, canonical, compatibility: compat, pairs } = tables ??= normalizationTables();
  const decomposition = (cp: number) => (compatibility ? compat.get(cp) : undefined) ?? canonical.get(cp);
  // Run the decomposition twice. Count its exact size before allocating the
  // intermediate array; the second pass writes into the admitted buffer.
  function decompose(chars?: number[]): [number, number] {
    let n = 0, units = 0;
    for (let i = 0, seen = 0; i < source.length;) {
      if ((seen++ & 65535) === 0) pollInterrupt();
      const cp = source.codePointAt(i)!;
      i += cp > 0xffff ? 2 : 1;
      const s = cp - S_BASE;
      if (s >= 0 && s < S_COUNT) {
        const trail = s % T_COUNT;
        if (chars !== undefined) {
          chars[n] = L_BASE + Math.floor(s / N_COUNT);
          chars[n + 1] = V_BASE + Math.floor((s % N_COUNT) / T_COUNT);
          if (trail !== 0) chars[n + 2] = T_BASE + trail;
        }
        n += trail === 0 ? 2 : 3;
        units += trail === 0 ? 2 : 3;
        continue;
      }
      const mapping = decomposition(cp);
      if (mapping === undefined) {
        if (chars !== undefined) chars[n] = cp;
        n++;
        units += cp > 0xffff ? 2 : 1;
      } else {
        for (const mapped of mapping) {
          if (chars !== undefined) chars[n] = mapped;
          n++;
          units += mapped > 0xffff ? 2 : 1;
        }
      }
    }
    return [n, units];
  }
  const [n, units] = decompose();
  allocStr(units);
  // Decomposed points, the largest possible mark run and sort workspace,
  // plus the output chunks and their joined UTF-16 string.
  admitHeap(40 * n + 4 * units, "normalizing Unicode text");
  const chars = new Array<number>(n);
  decompose(chars);
  const combining = (cp: number) => classes.get(cp) ?? 0;
  orderMarks(chars, combining);
  if (composed) compose(chars, combining, pairs);
  const chunks: string[] = [];
  const chunkSize = 1024;
  for (let i = 0; i < chars.length; i += chunkSize) {
    if ((i & 65535) === 0) pollInterrupt();
    chunks.push(String.fromCodePoint(...chars.slice(i, i + chunkSize)));
  }
  return chunks.join("");
}
