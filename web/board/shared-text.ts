// One field being written here (a note's text, an arrow's label, the board's title) while others may write it too, from its
// opening to its leaving. What is typed is kept meanwhile (typing.ts), so others have it, and what comes from them is made of
// it. Of each text the board had, it is known what was typed here, and where in it that is, piece by piece (words3.ts); from
// there it is followed through each change made elsewhere.
//   - They left it, and only put something before or after it, or some of what was there before it is as it was: theirs are
//     changes around it, and it goes on in its place, corrected too: what is this person's stays so, whoever wrote it back.
//   - Else it can't be told whether they wrote around it or a text of their own: both are there, one after the other, the
//     lines both have once. What they make of this person's text next replaces what they made of it before.
//   - Once it is kept and nothing was typed for a while, it is a text as any: a change made elsewhere simply stands.
import { lineMerge3 } from "../notebook/text-overlap";
import { TEXT_FIELDS } from "./merge";
import { ONE_LINE } from "./take";
import { align, linesIn, pieces, placeOf, solid, surely, word } from "./words3";

/** The fields of something open here, by name. */
export type Texts = Map<string, SharedText>;
type Val = unknown; // (a text; a color or the like; undefined: the field isn't there)
const same = (a: Val, b: Val) => (a ?? "") === (b ?? "");
/** (the board's title is one name, its file's: never two put together) */
export const BOARD_TITLE = "the board's title";
/** What is typed is this person's until this long after the last of it, once it is kept. */
export const SETTLED_MS = 3000;

/** A text the board had: what was typed here in it, and where each piece of that is in it (-1: taken out by others); what it
 * is without that, and where in it each piece is that was there as it was opened; and the others' text as they wrote it, with
 * the same of it. `sure`: only something before or after it was put to what is typed here. `apart`: what is typed here is a
 * paragraph of its own in it; `lacks`: `theirs` is without the lines both have; `made`: the paragraphs of `theirs` that are
 * what they made of what is typed here. */
interface Said { text: Val; typed: Val; at: number[]; other: Val; was: number[]; theirs: Val; there: number[]; sure?: boolean; apart?: boolean; lacks?: boolean; made?: [from: number, to: number] }
/** …as it is kept beside the board as its page goes (open.ts): each text by what it has of one before it, places as runs. */
export interface SharedState { field: string; raw: number | null; was: number | null; open?: boolean; texts: (string | [of: number, start: number, middle: string, end: number])[]; seen: PackedSaid[]; heard: [text: number | null, from: number, to: number][] }
type PackedSaid = { s: (number | null)[]; p: number[][] } & Pick<Said, "sure" | "apart" | "lacks" | "made">;

export class SharedText {
  /** when it was opened, or the last of what is typed was put into the board */
  since = Date.now();
  /** it says what others wrote, whatever was typed before (`stand`): to be shown in its field */
  stood = false;
  // (the board's texts since it was opened, the last the one it has now: a change from elsewhere was made of one of them)
  private seen: Said[];
  // (what others wrote, as they wrote it: the text it was made of, and what it is here: the next change may be made of it)
  private heard: { text: Val; from: Said; to: Said }[] = [];
  /** `raw`: the document's, as it is opened; `was`: what the field says then; `fresh`: whether some of it was
   * written lately (that is never said twice, as an old text both began from may be). */
  constructor(readonly field: string, private raw: Val, private was: Val, private fresh = () => false) {
    this.seen = [this.plain(raw, was)];
  }
  static from(s: SharedState): SharedText {
    const all: string[] = [], v = (i: number | null) => (i === null ? undefined : all[i]);
    for (const x of s.texts) all.push(typeof x === "string" ? x : all[x[0]].slice(0, x[1]) + x[2] + all[x[0]].slice(all[x[0]].length - x[3]));
    const t = new SharedText(s.field, v(s.raw), v(s.was));
    t.since = s.open ? Infinity : -Infinity;
    t.seen = s.seen.map(({ s: [text, typed, other, theirs], p: [at, was, there], ...x }) => ({ text: v(text), typed: v(typed), at: spread(at), other: v(other), was: spread(was), theirs: v(theirs), there: spread(there), ...x }));
    t.heard = s.heard.map(([text, from, to]) => ({ text: v(text), from: t.seen[from], to: t.seen[to] }));
    return t;
  }
  get state(): SharedState {
    const texts: SharedState["texts"] = [], all: string[] = [];
    const n = (v: Val) => {
      if (v === undefined || v === null) return null;
      const t = String(v), i = all.indexOf(t);
      if (i >= 0) return i;
      let least: SharedState["texts"][number] = t, size = t.length;
      for (let k = all.length - 1; k >= 0 && size > 200; k--) {
        const of = all[k];
        let p = 0, e = 0;
        while (p < t.length && t[p] === of[p]) p++;
        while (e < Math.min(t.length, of.length) - p && t[t.length - 1 - e] === of[of.length - 1 - e]) e++;
        if (t.length - p - e < size) { size = t.length - p - e; least = [k, p, t.slice(p, t.length - e), e]; }
      }
      texts.push(least);
      return all.push(t) - 1;
    };
    const raw = n(this.raw), was = n(this.was), last = [this.seen[0], ...this.seen.slice(1).slice(-7)], seen = last.map(({ text, typed, at, other, was, theirs, there, ...x }) => ({ s: [text, typed, other, theirs].map(n), p: [at, was, there].map(runs), ...x }));
    const heard = this.heard.flatMap(({ text, from, to }): SharedState["heard"] => (last.includes(from) && last.includes(to) ? [[n(text), last.indexOf(from), last.indexOf(to)]] : []));
    return { field: this.field, raw, was, open: !this.quiet, texts, seen, heard };
  }
  copy(): SharedText {
    const c = new SharedText(this.field, this.raw, this.was, this.fresh);
    c.seen = this.seen.slice();
    c.heard = this.heard.slice();
    c.since = this.since;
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
    if (!same(typed, this.said)) this.since = Date.now();
    this.saw(this.with(this.last, typed, true));
    return this.now;
  }
  /** What is typed here is taken back: the others' text is. */
  undo(): Val { return this.keep(this.was); }
  private get quiet() { return Date.now() - this.since >= SETTLED_MS; }
  /** Whether what is typed here is a text as any by now, for a change made of `base`: that has all of it, and nothing was
   * typed for a while. */
  settled(base: Val) { return this.quiet && same(base, this.now); }
  /** The same field, with what others wrote in it and nothing typed here. */
  stand(now: Val): SharedText {
    const t = new SharedText(this.field, now, now, this.fresh);
    t.since = this.since;
    t.stood = true;
    return t;
  }
  /** …shown there, which says `typed` then: as opened now. */
  shown(typed: Val): SharedText {
    const t = new SharedText(this.field, this.raw, typed, this.fresh);
    t.since = this.since;
    return t;
  }
  /** Of a text the document had or has: the others' part. */
  bare(text: Val): Val { const x = this.at(text) ?? this.told(text)?.to; return x ? x.other : text; }
  private at(text: Val) { return this.seen.findLast((x) => same(x.text, text)); }
  private told(text: Val) { return this.heard.findLast((x) => same(x.text, text)); }

  /** Changed elsewhere, from `base` to `now`: what the document is to say (`theirs`: as they have it, whatever is typed
   * here, until that is put there next). */
  take(base: Val, now: Val, theirs = false): Val {
    const e = this.at(base) ?? this.told(base)?.from, said = this.said;
    if (same(now, (e ?? this.last).text) || (same(now, base) && this.told(base))) return this.now;
    if (theirs) this.saw({ text: now, typed: said, at: [], other: now, was: [], theirs: now, there: [] });
    else {
      const x = e ? this.follow(e, now) : this.beside(said, now);
      if (x !== e) this.saw(x);
      // (a paragraph of its own before: that it stays)
      const own = same(x.typed, this.was) && this.seen.some((y) => y.apart && same(y.typed, said));
      this.saw(own ? this.beside(said, x.other, x.was) : this.with(x, said));
      if (e) this.heard = [...this.heard.slice(-7), { text: now, from: e, to: this.last }];
    }
    return this.now;
  }

  /** Whether a text is known here: the document had it. */
  knows(text: Val) { return !!(this.at(text) ?? this.told(text)); }
  /** Whether a text has what was typed here already, as one it was put into before. */
  has(text: Val): boolean {
    const x = this.last;
    if (same(text, x.text)) return true;
    if (!this.texts(text, x.text, x.typed) || same(x.typed, this.was)) return false;
    const W = this.of(this.was), N = this.of(text), here = align(W, this.of(x.typed)), there = align(W, N), kept = new Set(here);
    if (W.some((p, i) => word(p) && here[i] < 0 && there[i] >= 0)) return false;
    return this.of(x.typed).some((p, i) => word(p) && !kept.has(i)) && same(this.follow(x, text).text, text);
  }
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
  // (the pieces of the last few texts asked for: one is, some times in a row; never changed)
  private lately: [string, string[]][] = [];
  private of(v: Val): string[] {
    const t = String(v ?? "");
    let x = this.lately.find((l) => l[0] === t);
    if (!x) { x = [t, pieces(this.field, t)]; this.lately = [...this.lately.slice(-3), x]; }
    return x[1];
  }
  private get end() { return ONE_LINE.has(this.field) ? "/" : "\n"; }
  private get sep() { return ONE_LINE.has(this.field) ? " / " : "\n\n"; }
  // (a text with nothing typed here in it but what `was` there)
  private plain(text: Val, typed: Val): Said {
    const at = surely(this.of(typed), this.of(text));
    return { text, typed, at, other: text, was: at, theirs: text, there: at, sure: added(this.of(typed), at, this.of(text), this.end) };
  }
  // (what is typed here as a paragraph of its own: on a line, without the spaces at its ends)
  private para(typed: Val): number[] { const N = this.of(typed), a = ONE_LINE.has(this.field) ? N.findIndex(word) : 0, e = ONE_LINE.has(this.field) ? N.findLastIndex(word) : N.length - 1; return N.map((_, i) => (i < a || i > e ? -1 : i - a)); }
  // (what is typed here, alone; `x`: what is known of the others' stays)
  private alone(typed: Val, x: Pick<Said, "other" | "was" | "theirs" | "there">): Said { return { text: typed, typed, at: this.of(typed).map((_, i) => i), other: x.other, was: x.was, theirs: x.theirs, there: x.there, sure: true }; }
  /** Both whole, what is typed here first (`was`: where what was there first is in theirs; `lacks`: theirs is without it). */
  private beside(typed: Val, theirs: Val, was = surely(this.of(this.was), this.of(theirs)), lacks = false): Said {
    const x = lacks ? { ...this.first(theirs), theirs, there: this.of(this.was).map(() => -1) } : { other: theirs, was, theirs, there: was };
    if (same(typed, this.was)) return { ...this.plain(x.other, typed), theirs, there: x.there, lacks };
    if ((!typed || (ONE_LINE.has(this.field) && !String(typed).trim())) && this.field !== BOARD_TITLE) return { ...this.plain(theirs, typed), ...x, lacks };
    if (!this.texts(typed, theirs)) return { ...this.alone(typed, x), sure: !theirs, lacks };
    // (the same text written by both: once, until one of them goes on)
    if (typed === theirs) return { ...this.alone(typed, x), sure: false, at: this.of(typed).map(() => -1), lacks };
    const at = this.para(typed);
    return { ...this.alone(typed, x), text: this.of(typed).filter((_, i) => at[i] >= 0).join("") + this.sep + theirs, at, apart: true, lacks };
  }
  // (what there was as it was opened, and theirs after it)
  private first(theirs: Val): Pick<Said, "other" | "was"> {
    return { other: [this.was, theirs].filter((v) => v !== undefined && v !== "").join(this.sep) || undefined, was: this.of(this.was).map((_, i) => i) };
  }
  /** Of a text with pieces of this person's in it, at `at`, the lines that aren't, and what else is on those that are. */
  private rid(T: string[], at: number[]): string {
    const mine = marks(at, T.length), out: string[] = [], line = ONE_LINE.has(this.field);
    let gone = false;
    for (let i = 0; i <= T.length; ) {
      const e = T.indexOf(this.end, i), l = T.slice(i, e < 0 ? T.length : e), own = l.some((p, k) => mine[i + k] && word(p));
      const t = (own ? l.filter((_, k) => !mine[i + k]) : l).join(""), left = own || line ? t.trim() : t;
      if (own && !left) gone = true;
      // (no more blank lines than there were)
      else if (!(gone && !left.trim() && !(out[out.length - 1] ?? "").trim())) { out.push(left); gone = false; }
      i += l.length + 1;
    }
    return out.join(line ? this.sep : "\n").replace(/^(?:[^\S\n]*\n)+|(?:\n[^\S\n]*)+$/g, "");
  }

  /** `x`, with that typed in it now (`since`: after `x` was here). */
  private with(x: Said, typed: Val, since = false): Said {
    if (same(typed, x.typed) && (this.field !== BOARD_TITLE || same(typed, x.text))) return x;
    if (same(typed, this.was)) return { text: x.other, typed, at: x.was, other: x.other, was: x.was, theirs: x.other, there: x.was };
    if (this.field === BOARD_TITLE || same(x.other, this.raw)) return this.alone(typed, x);
    if (!TEXT_FIELDS.includes(this.field)) return { ...this.alone(typed, x), text: typed ?? x.other };
    // (begun when the others had more already than the field said: a text of its own beside theirs, unless lines apart)
    const begun = since && same(x.typed, this.was) && !this.fresh() && this.field !== "code" && !("text" in lineMerge3(String(this.was ?? ""), String(typed ?? ""), String(x.other ?? ""), { left: 20_000_000 }));
    if (begun) return this.beside(typed, x.other, x.was);
    // (changed where they put something between: theirs after it)
    return this.on(x, typed) ?? (x.sure ? this.beside(typed, this.rid(this.of(x.text), x.at), undefined, true) : this.beside(typed, x.theirs, x.there, x.lacks));
  }
  /** The same, each piece typed since in its place; null: they and the person changed the same place. */
  private on(x: Said, typed: Val): Said | null {
    if (!this.texts(x.text)) return null;
    const M = this.of(x.typed), N = this.of(typed), T = this.of(x.text), at = x.at;
    // (put together of pieces, `now` of them typed here: spaces that are next to each other then are one piece)
    const say = (out: string[], now: number[]): Said => {
      const text = out.join(""), of: number[] = [], P = this.of(text);
      for (let i = 0, k = 0, end = 0, c = 0; i < out.length; c += out[i++].length) { while (c >= end + P[k].length) end += P[k++].length; of.push(k); }
      return { ...x, text, typed, at: now.map((k) => (k < 0 ? -1 : of[k])) };
    };
    if (x.apart) {
      const [from, to] = span(at), own = this.para(typed);
      return own.some((k) => k >= 0) ? say([...T.slice(0, from), ...N.filter((_, i) => own[i] >= 0), ...T.slice(to)], own.map((k) => (k < 0 ? -1 : from + k))) : null;
    }
    const mine = marks(at, T.length);
    // (what is typed changed, from M[f, t) to N[g, h); what stays, of the text it was made of)
    const to = align(M, N), was = marks(align(this.of(this.was), M), M.length), gone = new Uint8Array(T.length), add = new Map<number, number[]>();
    let anchor = false;
    for (let i = 0, g = 0; i <= M.length; i++) {
      if (i < M.length && to[i] < 0) continue;
      const h = i < M.length ? to[i] : N.length;
      let f = i;
      while (f > 0 && to[f - 1] < 0) f--;
      if (i < M.length && was[i] && word(M[i]) && at[i] >= 0) anchor = true;
      if (f < i || g < h) {
        // (what is changed, and what is next to it, is as the person has it)
        if (!whole(M, at, T, f, i, mine)) return null;
        const old = at.slice(f, i).filter((k) => k >= 0), l = M.findLastIndex((p, k) => k < f && solid(p));
        for (let k = 1; k < old.length; k++) if (T.slice(old[k - 1] + 1, old[k]).some(solid)) return null;
        for (const k of old) gone[k] = 1;
        let p = old.length ? old[0] : f > 0 && at[f - 1] >= 0 ? at[f - 1] + 1 : i < M.length && at[i] >= 0 ? at[i] : l >= 0 ? at[l] + 1 : 0;
        // (a line of its own: past what they put on the one before it, or before what they put on the one after)
        if (!old.length && g < h) {
          const theirs = (k: number) => k >= 0 && k < T.length && T[k] !== "\n" && !mine[k];
          if (N[g] === "\n") while (theirs(p)) p++;
          else if (N[h - 1] === "\n") while (theirs(p - 1)) p--;
        }
        // (with the spaces next to it, where they have none)
        const lone = (k: number) => k >= 0 && k < M.length && at[k] < 0 && !solid(M[k]), s = g < h && lone(f - 1) ? g - 1 : g, e = g < h && lone(i) ? h + 1 : h;
        add.set(p, [...(add.get(p) ?? []), ...Array.from({ length: e - s }, (_, k) => s + k)]);
      }
      g = h + 1;
    }
    if (!anchor && !x.sure) return null;
    // (two words would be one: with a space between; two lines of code: not to be put together)
    let one = false;
    const out: string[] = [], is = new Array<number>(T.length).fill(-1), now = new Array<number>(N.length).fill(-1), put = (t: string) => { if (out.length && word(t) && word(out[out.length - 1])) { out.push(" "); one = true; } return out.push(t) - 1; };
    for (let p = 0; p <= T.length; p++) {
      for (const k of add.get(p) ?? []) now[k] = put(N[k]);
      if (p < T.length && !gone[p]) is[p] = put(T[p]);
    }
    to.forEach((k, i) => { if (k >= 0 && at[i] >= 0) now[k] = is[at[i]]; });
    if (one && this.field === "code") return null;
    return say(out, now);
  }

  // (where the others' pieces are in a text what is typed here, at `at`, is a paragraph of its own in; null: it isn't one)
  private rest(T: string[], at: number[]): number[] | null {
    const [s, e] = span(at), k = this.of(this.sep).length, sep = (i: number) => i >= 0 && T.slice(i, i + k).join("") === this.sep;
    const before = sep(s - k), after = sep(e);
    if (e - s !== at.filter((i) => i >= 0).length ||!(before || (after && !s)) || !(after || e === T.length)) return null;
    return T.map((_, i) => i).filter((i) => i < (before ? s - k : 0) || i >= (after && !before ? e + k : e));
  }
  // (where `T`'s pieces are in what was made of it, if they only put something before or after it; null: they didn't)
  private stands(T: string[], N: string[]): number[] | null {
    const sep = this.of(this.sep), edge = (i: number, d: number) => i === (d < 0 ? 0 : N.length) || sep.every((p, k) => N[d < 0 ? i - sep.length + k : i + k] === p);
    const at = (s: number) => T.every((p, i) => N[s + i] === p), end = N.length - T.length;
    for (let s = 0; s <= end; s++) if (N[s] === T[0] && edge(s, -1) && edge(s + T.length, 1) && at(s)) return T.map((_, i) => s + i);
    return end < 0 ? null : at(0) ? T.map((_, i) => i) : at(end) ? T.map((_, i) => end + i) : null;
  }
  /** What `now`, that others made of the text `x`, is. */
  private follow(x: Said, now: Val): Said {
    // (nothing typed here in it; just that taken out: it is put there again)
    if (same(x.typed, this.was)) {
      const to = surely(this.of(x.text), this.of(now)), at = x.at.map((k) => (k < 0 ? -1 : to[k]));
      return { text: now, typed: x.typed, at, other: now, was: at, theirs: now, there: at, sure: x.sure && added(this.of(x.text), to, this.of(now), this.end, x.at) };
    }
    if (!this.texts(x.text, x.typed, now)) return same(now, x.other) ? x : this.beside(x.typed, now);
    if (!same(now, x.text) && (same(now, x.other) || (x.apart && same(now, x.theirs)))) return x;
    const T = this.of(x.text), N = this.of(now), M = this.of(x.typed), its = x.apart ? this.its(x, String(now)) : null;
    if (its && !its.at) return its.said();
    const to = this.stands(T, N) ?? surely(T, N), at = its?.at ?? x.at.map((k) => (k < 0 ? -1 : to[k])), first = align(this.of(this.was), M), old = marks(first, M.length);
    const p = x.apart ? this.rest(T, x.at) : null, was = p ? x.was.map((k) => (k < 0 ? -1 : to[p[k]] ?? -1)) : first.map((k) => (k < 0 ? -1 : at[k])), mine = marks(at, N.length);
    const own = M.map((p, i) => word(p) && (x.apart || !old[i])), both = () => its?.said() ?? this.both(x, String(now), M, at, own, was);
    // (where what was typed and kept at one time ends, and more was typed later: theirs may be between the two)
    const ends = new Set<number>(), L = String(x.typed), begins = [0], words = [0];
    for (const p of M) { begins.push(begins[begins.length - 1] + p.length); words.push(words[words.length - 1] + (word(p) ? 1 : 0)); }
    const upTo = (c: number) => { let l = 0, h = M.length; while (l < h) { const m = (l + h + 1) >> 1; if (begins[m] <= c) l = m; else h = m - 1; } return l; };
    for (const { typed } of this.seen) {
      const P = String(typed ?? ""), within = (c: number) => c > 0 && c < P.length && this.of(P.slice(c - 1, c + 1)).length === 1;
      let c = 0, e = P.length;
      if (P.length >= L.length) continue;
      if (L.startsWith(P)) c = P.length; else while (P[c] === L[c]) c++;
      const p = upTo(c) - (begins[upTo(c)] === c && within(c) ? 1 : 0), more = L.length - P.length;
      while (e > begins[p] && P[e - 1] === L[e + more - 1]) e--;
      let k = upTo(e + more);
      if (begins[k] < e + more || within(e)) k++;
      if (begins[p] + L.length - begins[k] === P.length) ends.add(words[p]).add(words[k]);
    }
    // (each piece typed here is there still, on its line next to the ones it was next to)
    let left = -1, nth = -1, seen = -1;
    for (let i = 0; i < M.length; i++) {
      if (!word(M[i])) continue;
      nth++;
      if (own[i]) {
        if (i > seen) {
          if (!whole(M, at, N, i, i + 1, mine)) return both();
          seen = M.indexOf("\n", i);
          if (seen < 0) seen = M.length;
        }
        if (left >= 0 && own[left] && !ends.has(nth) && !M.slice(left, i).includes("\n") && N.slice(at[left] + 1, at[i]).some(word) && !T.slice(x.at[left] + 1, x.at[i]).some(word)) return both();
      }
      left = i;
    }
    const next: Said = { text: now, typed: x.typed, at, other: now, was, theirs: now, there: was, sure: x.sure && added(T, to, N, this.end, x.at) };
    if (p) {
      const o = this.rest(N, at);
      if (o) {
        next.apart = true;
        next.lacks = x.lacks;
        next.made = its?.made;
        next.other = next.theirs = o.map((k) => N[k]).join("");
        next.was = next.there = x.lacks ? x.there : x.was.map((k) => (k < 0 ? -1 : o.indexOf(to[p[k]])));
        if (x.lacks) Object.assign(next, this.first(next.theirs));
        return next;
      }
    }
    const bare = this.on(next, this.was);
    if (bare) [next.other, next.was] = [bare.text, bare.at];
    else if (next.sure) Object.assign(next, this.first(this.rid(N, at)));
    return next;
  }
  // (theirs isn't what is typed here with something around it: both, the lines of this person's that they left once)
  private both(x: Said, now: string, M: string[], at: number[], own: boolean[], was: number[]): Said {
    const N = this.of(now), left = this.left(M, at, N), theirs = left.length ? this.rid(N, left) : now, y = this.beside(x.typed, theirs, was, !!left.length);
    // (what they made of it: some of it is there, some isn't)
    if (y.apart && !x.apart && (same(x.other, this.raw) || same(x.other, this.was)) && own.some((o, i) => o && at[i] < 0) && M.some((p, i) => word(p) && at[i] >= 0)) y.made = [0, theirs.split(this.sep).length];
    return y;
  }
  // (of the pieces `at` which `M`'s are in `N`: those of whole lines, that are lines there with nothing else on them)
  private left(M: string[], at: number[], N: string[]): number[] {
    // (nothing else up to the line's end)
    const alone = (k: number, d: number) => { while (k >= 0 && k < N.length && !word(N[k]) && N[k] !== "\n") k += d; return k < 0 || k >= N.length || N[k] === this.end; };
    return linesIn(M, this.end).flatMap(([i, n]) => {
      const l = at.slice(i, i + n);
      return l.every((k, m) => k >= 0 && k === l[0] + m) && alone(l[0] - 1, -1) && alone(l[n - 1] + 1, 1) ? l : [];
    });
  }
  // (of `x`, where what is typed here is a paragraph of its own, `now`: where its pieces are there, if all are; `said`: what is
  //  there in its place is what they made of it: once, and instead of what they had made of it before; null: not to be told)
  private its(x: Said, now: string): { at?: number[]; made?: Said["made"]; said: () => Said } | null {
    const sep = this.sep, T = this.of(x.text), up = T.slice(0, span(x.at)[0]).join(""), P = String(x.text).split(sep), Q = now.split(sep);
    const m = up ? up.split(sep).length - 1 : 0, n = String(x.typed).split(sep).length, place = placeOf(P, Q, m, m + n);
    if (!place) return null;
    const [f, t] = place, there = Q.slice(f, t).join(sep), others = [...Q.slice(0, f), ...Q.slice(t)];
    // (what they had made of it, among theirs then and now)
    const old = x.made?.map((k) => (k < m || (k === m && k !== x.made![0]) ? k : k + n)) as Said["made"], had = old ? placeOf(P, Q, old[0], old[1]) : null;
    const as = (k: number) => (k <= f ? k : k - (t - f)), kept = !!had && Q.slice(...had).join(sep) === P.slice(...old!).join(sep), more = !!had && others.length > had[1] - had[0];
    const made: Said["made"] = had && (kept || more) && (had[1] <= f || had[0] >= t) ? [as(had[0]), as(had[1])] : undefined;
    const M = this.of(x.typed), to = surely(M, this.of(there)), from = this.of(Q.slice(0, f).map((q) => q + sep).join("")).length;
    if (f === t) return null;
    return { at: M.every((p, i) => !word(p) || to[i] >= 0) ? to.map((k) => (k < 0 ? -1 : from + k)) : undefined, made, said: () => this.madeOf(x, P, Q, place, n, old, had, made) };
  }
  private madeOf(x: Said, P: string[], Q: string[], [f, t]: [number, number], n: number, old: Said["made"], had: Said["made"] | null, made: Said["made"]): Said {
    const sep = this.sep, there = Q.slice(f, t).join(sep), others = [...Q.slice(0, f), ...Q.slice(t)], as = (k: number) => (k <= f ? k : k - (t - f)), M = this.of(x.typed), own = this.left(M, surely(M, this.of(there)), this.of(there)), new1 = own.length ? this.rid(this.of(there), own) : there, one = new1.split(sep);
    const say = (rest: string[], made?: Said["made"]) => ({ ...this.beside(x.typed, rest.join(sep), this.of(this.was).map(() => -1), x.lacks || !!own.length), made });
    if (!new1 || others.some((_, i) => one.every((q, k) => others[i + k] === q))) return say(others, made);
    // (they changed both: what they had made of it, then or now, says what they changed)
    if (had && (had[1] <= f || had[0] >= t) && Q.slice(...had).join(sep) !== P.slice(...old!).join(sep)) {
      const O = this.of(new1), to = align(O, M), H = new Set(this.of([...P.slice(...old!), ...Q.slice(...had)].join(sep)));
      if (O.every((p, i) => !word(p) || to[i] >= 0 || H.has(p))) return say(others, [as(had[0]), as(had[1])]);
    }
    if (made) return say([...others.slice(0, made[0]), ...one, ...others.slice(made[1])], [made[0], made[0] + one.length]);
    return say([...others.slice(0, f), ...one, ...others.slice(f)], t - f === n ? [f, f + one.length] : undefined);
  }
}
/** Whether of `T`, made into `N` (its pieces are at `to` there), each line with something at `at` is there with nothing put into
 * it, and more only before or only after it (on its own line: only if no line went): that is `T` with more around it. */
function added(T: string[], to: number[], N: string[], end: string, at?: number[]): boolean {
  const mine = at && marks(at, T.length), some = (k: number, d: number) => { while (N[k] !== undefined && N[k] !== end) { if (word(N[k])) return true; k += d; } return false; };
  const lines = linesIn(T, end), fewer = linesIn(N, end).length < lines.length;
  return lines.every(([i, n]) => {
    const l = to.slice(i, i + n);
    if (mine && !l.some((_, k) => mine[i + k] && word(T[i + k]))) return true;
    return l.every((k, m) => k >= 0 && k === l[0] + m) && [some(l[0] - 1, -1), some(l[n - 1] + 1, 1)].filter(Boolean).length < (fewer ? 1 : 2);
  });
}
/** Where some pieces at `at` begin, and end. */
const span = (at: number[]): [number, number] => { const l = at.filter((k) => k >= 0); return [l[0] ?? 0, (l[l.length - 1] ?? -1) + 1]; };
/** Of `n` places, which are among `at`. */
const marks = (at: number[], n: number) => { const m = new Uint8Array(n); for (const k of at) if (k >= 0) m[k] = 1; return m; };
/** Places as runs: from, how many (-1: nowhere). */
const runs = (at: number[]) => { const out: number[] = []; at.forEach((k, i) => { if (i && k === (at[i - 1] < 0 ? -1 : at[i - 1] + 1)) out[out.length - 1]++; else out.push(k, 1); }); return out; };
const spread = (r: number[]) => { const out: number[] = []; for (let i = 0; i < r.length; i += 2) for (let k = 0; k < r[i + 1]; k++) out.push(r[i] < 0 ? -1 : r[i] + k); return out; };
/** On the lines of `M` from piece `f` to `t`, that are at `at` in `T`, the others only added: each word there was is there. */
function whole(M: string[], at: number[], T: string[], f: number, t: number, mine: Uint8Array): boolean {
  while (f > 0 && M[f - 1] !== "\n") f--;
  while (t < M.length && M[t] !== "\n") t++;
  if (at.slice(f, t).some((k, i) => k < 0 && word(M[f + i]))) return false;
  const [s, e] = span(at.slice(f, t));
  // (nor is another line there joined to them)
  const joined = (k: number, d: number) => { while (T[k] !== undefined && T[k] !== "\n") { if (mine[k]) return true; k += d; } return false; };
  return s === e || (!joined(s - 1, -1) && !joined(e, 1));
}
