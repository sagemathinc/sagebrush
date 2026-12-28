// One field being written here (a note's text, an arrow's label, the board's title) while others may write it too, from its
// opening to its leaving. What is typed is kept meanwhile (typing.ts), so others have it, and what comes from them is made of
// it. Of each text the board had, it is known what was typed here, and where in it that is, piece by piece (words3.ts); from
// there it is followed through each change made elsewhere.
//   - They left it, and some of what was there before it, as it was: theirs are changes around it, and it goes on in its place.
//   - Else it can't be told whether they wrote around it or a text of their own: both are there whole, one after the other
//     (something may be there twice, never lost, and never one text made of two).
import { lineMerge3 } from "../notebook/text-overlap";
import { TEXT_FIELDS } from "./merge";
import { ONE_LINE } from "./take";
import { align, pieces, solid, surely, word } from "./words3";

/** The fields of something open here, by name. */
export type Texts = Map<string, SharedText>;
type Val = unknown; // (a text; a color or the like; undefined: the field isn't there)
const same = (a: Val, b: Val) => (a ?? "") === (b ?? "");
/** (the board's title is one name, its file's: never two put together) */
export const BOARD_TITLE = "the board's title";

/** A text the board had: what was typed here in it, and where each piece of that is in it (-1: taken out by others); what it
 * is without that, and where in it each piece is that was there as it was opened; and the others' text as they wrote it, with
 * the same of it. `apart`: what is typed here is a paragraph of its own in it. */
interface Said { text: Val; typed: Val; at: number[]; other: Val; was: number[]; theirs: Val; there: number[]; apart?: boolean }
/** …as it is kept beside the board as its page goes (open.ts). */
export interface SharedState { field: string; raw?: Val; was?: Val; seen: Said[] }

export class SharedText {
  // (the board's texts since it was opened, the last the one it has now: a change from elsewhere was made of one of them)
  private seen: Said[];
  /** `raw`: the document's, as it is opened; `was`: what the field says then; `fresh`: whether some of it was
   * written lately (that is never said twice, as an old text both began from may be). */
  constructor(readonly field: string, private raw: Val, private was: Val, private fresh = () => false) {
    this.seen = [this.plain(raw, was)];
  }
  static from(s: SharedState): SharedText {
    const t = new SharedText(s.field, s.raw, s.was);
    t.seen = s.seen;
    return t;
  }
  get state(): SharedState { return { field: this.field, raw: this.raw, was: this.was, seen: [this.seen[0], ...this.seen.slice(1).slice(-7)] }; }
  copy(): SharedText {
    const c = new SharedText(this.field, this.raw, this.was, this.fresh);
    c.seen = this.seen.slice();
    return c;
  }
  private get last() { return this.seen[this.seen.length - 1]; }
  /** the document's text now */
  get now(): Val { return this.last.text; }
  /** what the document has of what is typed here */
  get said(): Val { return this.last.typed; }
  /** the others' text, without what is typed here */
  get other(): Val { return this.last.other; }
  /** whether something typed here is in the document */
  get mine() { return !same(this.said, this.was); }
  /** …or was */
  get seenMine() { return this.seen.some((x) => !same(x.typed, this.was)); }
  private saw(x: Said) {
    if (x === this.last) return;
    this.seen.push(x);
    if (this.seen.length > 50) this.seen.splice(1, 1);
  }

  /** The document's text for what is typed here. */
  text(typed: Val): Val { return this.with(this.last, typed, true).text; }
  /** …and it is put there. */
  keep(typed: Val): Val {
    this.saw(this.with(this.last, typed, true));
    return this.now;
  }
  /** What is typed here is taken back: the others' text is. */
  undo(): Val { return this.keep(this.was); }
  /** Of a text the document had or has: the others' part. */
  bare(text: Val): Val { const x = this.at(text); return x ? x.other : text; }
  private at(text: Val) { return this.seen.findLast((x) => same(x.text, text)); }

  /** Changed elsewhere, from `base` to `now`: what the document is to say (`theirs`: as they have it, whatever is typed
   * here, until that is put there next). */
  take(base: Val, now: Val, theirs = false): Val {
    const e = this.at(base), said = this.said;
    if (same(now, (e ?? this.last).text)) return this.now;
    if (theirs) this.saw({ text: now, typed: said, at: [], other: now, was: [], theirs: now, there: [] });
    else {
      const x = e ? this.follow(e, now) : this.beside(said, now);
      if (x !== e) this.saw(x);
      // (a paragraph of its own before: that it stays)
      const own = same(x.typed, this.was) && this.seen.some((y) => y.apart && same(y.typed, said));
      this.saw(own ? this.beside(said, x.other, x.was) : this.with(x, said));
    }
    return this.now;
  }

  /** Whether a text is known here: the document had it. */
  knows(text: Val) { return !!this.at(text); }
  /** …the first */
  get opened(): Val { return this.seen[0].text; }
  /** The same field was left and is open again as `later`: what is put there now is made of what was typed here. False: the
   * person changed that itself. */
  goesOn(later: SharedText): boolean {
    for (const { text } of later.seen) if (!this.at(text)) {
      const x = this.follow(this.last, text);
      if (!same(x.text, text)) return false;
      this.saw(x);
    }
    return same(this.now, later.now) || (this.saw({ ...this.at(later.now)! }), true);
  }

  // (a text that can be put together of two)
  private texts(...v: Val[]) { return TEXT_FIELDS.includes(this.field) && v.every((x) => typeof x === "string" && x); }
  private of(t: Val) { return pieces(this.field, String(t ?? "")); }
  private get sep() { return ONE_LINE.has(this.field) ? " / " : "\n\n"; }
  // (a text with nothing typed here in it but what `was` there)
  private plain(text: Val, typed: Val): Said {
    const at = surely(this.of(typed), this.of(text));
    return { text, typed, at, other: text, was: at, theirs: text, there: at };
  }
  // (what is typed here, alone; `x`: what is known of the others' stays)
  private alone(typed: Val, x: Pick<Said, "other" | "was" | "theirs" | "there">): Said { return { text: typed, typed, at: this.of(typed).map((_, i) => i), other: x.other, was: x.was, theirs: x.theirs, there: x.there }; }
  /** Both whole, what is typed here first (`was`: where what was there first is in theirs). */
  private beside(typed: Val, theirs: Val, was = surely(this.of(this.was), this.of(theirs))): Said {
    if (same(typed, this.was) || (!typed && this.field !== BOARD_TITLE)) return this.plain(theirs, typed);
    const x = { other: theirs, was, theirs, there: was };
    if (!this.texts(typed, theirs)) return this.alone(typed, x);
    // (the same text written by both: once, until one of them goes on)
    if (typed === theirs) return { ...this.alone(typed, x), at: this.of(typed).map(() => -1) };
    return { ...this.alone(typed, x), text: typed + this.sep + theirs, apart: true };
  }

  /** `x`, with that typed in it now (`since`: after `x` was here). */
  private with(x: Said, typed: Val, since = false): Said {
    if (same(typed, x.typed) && (this.field !== BOARD_TITLE || same(typed, x.text))) return x;
    if (same(typed, this.was)) return { text: x.other, typed, at: x.was, other: x.other, was: x.was, theirs: x.other, there: x.was };
    if (this.field === BOARD_TITLE || same(x.other, this.raw)) return this.alone(typed, x);
    if (!TEXT_FIELDS.includes(this.field)) return { ...this.alone(typed, x), text: typed ?? x.other };
    // (begun when the others had more already than the field said: a text of its own beside theirs, unless lines apart)
    const begun = since && same(x.typed, this.was) && !this.fresh() && this.field !== "code" && !("text" in lineMerge3(String(this.was ?? ""), String(typed ?? ""), String(x.other ?? ""), { left: 20_000_000 }));
    return begun ? this.beside(typed, x.other, x.was) : this.on(x, typed) ?? this.beside(typed, x.theirs, x.there);
  }
  /** The same, each piece typed since in its place; null: they and the person changed the same place. */
  private on(x: Said, typed: Val): Said | null {
    if (!this.texts(x.text)) return null;
    const M = this.of(x.typed), N = this.of(typed), T = this.of(x.text), at = x.at;
    const put = (from: number, to: number, own: string[]): Said => ({ ...x, text: [...T.slice(0, from), ...own, ...T.slice(to)].join(""), typed, at: own.map((_, i) => from + i) });
    if (x.apart) return N.length ? put(at[0], at[at.length - 1] + 1, N) : null;
    // (what is typed changed, from M[f, t) to N[g, h); what stays, of the text it was made of)
    const to = align(M, N), was = new Set(align(this.of(this.was), M)), gone = new Set<number>(), add = new Map<number, number[]>();
    let anchor = false;
    for (let i = 0, g = 0; i <= M.length; i++) {
      if (i < M.length && to[i] < 0) continue;
      const h = i < M.length ? to[i] : N.length;
      let f = i;
      while (f > 0 && to[f - 1] < 0) f--;
      if (i < M.length && was.has(i) && word(M[i]) && at[i] >= 0) anchor = true;
      if (f < i || g < h) {
        // (what is changed, and what is next to it, is as the person has it)
        if (!whole(M, at, T, f, i)) return null;
        const old = at.slice(f, i).filter((k) => k >= 0), l = M.findLastIndex((p, k) => k < f && solid(p));
        for (let k = 1; k < old.length; k++) if (T.slice(old[k - 1] + 1, old[k]).some(solid)) return null;
        for (const k of old) gone.add(k);
        let p = old.length ? old[0] : f > 0 && at[f - 1] >= 0 ? at[f - 1] + 1 : i < M.length && at[i] >= 0 ? at[i] : l >= 0 ? at[l] + 1 : 0;
        // (a line of its own: past what they put on the one before it, or before what they put on the one after)
        if (!old.length && g < h) {
          const theirs = (k: number) => k >= 0 && k < T.length && T[k] !== "\n" && !at.includes(k);
          if (N[g] === "\n") while (theirs(p)) p++;
          else if (N[h - 1] === "\n") while (theirs(p - 1)) p--;
        }
        add.set(p, [...(add.get(p) ?? []), ...Array.from({ length: h - g }, (_, k) => g + k)]);
      }
      g = h + 1;
    }
    if (!anchor) return null;
    const out: string[] = [], is = new Array<number>(T.length).fill(-1), now = new Array<number>(N.length).fill(-1);
    for (let p = 0; p <= T.length; p++) {
      for (const k of add.get(p) ?? []) { now[k] = out.length; out.push(N[k]); }
      if (p < T.length && !gone.has(p)) { is[p] = out.length; out.push(T[p]); }
    }
    to.forEach((k, i) => { if (k >= 0 && at[i] >= 0) now[k] = is[at[i]]; });
    // (two words would be one)
    if (out.some((t, i) => i > 0 && word(t) && word(out[i - 1]))) return null;
    return { ...x, text: out.join(""), typed, at: now };
  }

  // (where the others' pieces are in a text what is typed here, at `at`, is a paragraph of its own in; null: it isn't one)
  private rest(T: string[], at: number[]): number[] | null {
    const s = at[0], e = at[at.length - 1] + 1, k = this.of(this.sep).length, sep = (i: number) => i >= 0 && T.slice(i, i + k).join("") === this.sep;
    const before = sep(s - k), after = sep(e);
    if (e - s !== at.length || !(before || (after && !s)) || !(after || e === T.length)) return null;
    return T.map((_, i) => i).filter((i) => i < (before ? s - k : 0) || i >= (after && !before ? e + k : e));
  }
  // (where `T`'s pieces are in what was made of it, if they only put paragraphs before and after it; null: they didn't)
  private stands(T: string[], N: string[]): number[] | null {
    const sep = this.of(this.sep), edge = (i: number, d: number) => i === (d < 0 ? 0 : N.length) || sep.every((p, k) => N[d < 0 ? i - sep.length + k : i + k] === p);
    for (let s = 0; s + T.length <= N.length; s++) if (edge(s, -1) && edge(s + T.length, 1) && T.every((p, i) => N[s + i] === p)) return T.map((_, i) => s + i);
    return null;
  }
  /** What `now`, that others made of the text `x`, is. */
  private follow(x: Said, now: Val): Said {
    // (nothing typed here in it; just that taken out: it is put there again)
    if (same(x.typed, this.was)) {
      const to = surely(this.of(x.text), this.of(now)), at = x.at.map((k) => (k < 0 ? -1 : to[k]));
      return { text: now, typed: x.typed, at, other: now, was: at, theirs: now, there: at };
    }
    if (!this.texts(x.text, x.typed, now)) return same(now, x.other) ? x : this.beside(x.typed, now);
    const T = this.of(x.text), N = this.of(now), M = this.of(x.typed), to = this.stands(T, N) ?? surely(T, N), at = x.at.map((k) => (k < 0 ? -1 : to[k])), first = align(this.of(this.was), M);
    const p = x.apart ? this.rest(T, x.at) : null, was = p ? x.was.map((k) => (k < 0 ? -1 : to[p[k]])) : first.map((k) => (k < 0 ? -1 : at[k]));
    const own = M.map((p, i) => word(p) && (x.apart || !first.includes(i))), both = () => this.beside(x.typed, now, was);
    if (same(now, x.other) && own.includes(true)) return x;
    // (where what was typed and kept at one time ends, and more was typed later: theirs may be between the two)
    const ends = new Set<number>();
    for (const e of this.seen) {
      const P = this.of(e.typed), d = M.length - P.length;
      let p = 0, s = 0;
      if (d <= 0) continue;
      while (p < P.length && P[p] === M[p]) p++;
      while (s < P.length - p && P[P.length - 1 - s] === M[M.length - 1 - s]) s++;
      if (p + s === P.length) for (const k of [p, p + d]) ends.add(M.slice(0, k).filter(word).length);
    }
    // (each piece typed here is there still, next to the ones it was next to)
    let left = -1, nth = -1, seen = -1;
    for (let i = 0; i < M.length; i++) {
      if (!word(M[i])) continue;
      nth++;
      if (own[i]) {
        if (i > seen) {
          if (!whole(M, at, N, i, i + 1)) return both();
          seen = M.indexOf("\n", i);
          if (seen < 0) seen = M.length;
        }
        if (left >= 0 && own[left] && !ends.has(nth) && N.slice(at[left] + 1, at[i]).some(word) && !T.slice(x.at[left] + 1, x.at[i]).some(word)) return both();
      }
      left = i;
    }
    const next: Said = { text: now, typed: x.typed, at, other: now, was, theirs: now, there: was };
    if (p) {
      const o = this.rest(N, at);
      if (o) {
        next.apart = true;
        next.other = next.theirs = o.map((k) => N[k]).join("");
        next.was = next.there = x.was.map((k) => (k < 0 ? -1 : o.indexOf(to[p[k]])));
        return next;
      }
    }
    const bare = this.on(next, this.was);
    if (bare) [next.other, next.was] = [bare.text, bare.at];
    return next;
  }
}
/** On the lines of `M` from piece `f` to `t`, that are at `at` in `T`, the others only added: each piece there was is there. */
function whole(M: string[], at: number[], T: string[], f: number, t: number): boolean {
  while (f > 0 && M[f - 1] !== "\n") f--;
  while (t < M.length && M[t] !== "\n") t++;
  if (at.slice(f, t).some((k) => k < 0)) return false;
  // (nor is another line there joined to them)
  const joined = (k: number, d: number) => { while (T[k] !== undefined && T[k] !== "\n") { if (at.includes(k)) return true; k += d; } return false; };
  return f === t || (!joined(at[f] - 1, -1) && !joined(at[t - 1] + 1, 1));
}
