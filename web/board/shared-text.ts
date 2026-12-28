// One field being written here (a note's text, an arrow's label, the board's title) while others may write it too, from its
// opening to its leaving. What is typed is kept meanwhile (typing.ts), so others have it, and what comes from them may hold
// it: the field's text for the document is therefore always made anew, of three things: what it was as it was opened, what
// is typed here now, and what the others have made of it without what is typed here. Never of an earlier such text: so both
// are in it, each once, however often it was kept and whoever wrote in between, as if nothing had been kept before the end.
import { lineMerge3 } from "../notebook/text-overlap";
import { TEXT_FIELDS } from "./merge";
import { ONE_LINE, typedOver } from "./take";
import { addedBoth, words3 } from "./words3";

/** The fields of something open here, by name. */
export type Texts = Map<string, SharedText>;
type Val = unknown; // (a text; a color or the like; undefined: the field isn't there)
const same = (a: Val, b: Val) => (a ?? "") === (b ?? "");
/** (the board's title is one name, its file's: never two put together) */
export const BOARD_TITLE = "the board's title";
const isText = (...v: Val[]) => v.every((x) => typeof x === "string");
const high = (c: number) => c >= 0xd800 && c < 0xdc00;

/** Two changes of one text, each one stretch of it, both made: `a`'s before `b`'s where they put something in at one place;
 * null: they change the same stretch. */
export function stretches(base: string, a: string, b: string): string | null {
  const of = (x: string) => {
    const n = Math.min(base.length, x.length);
    let p = 0, s = 0;
    while (p < n && base[p] === x[p]) p++;
    if (p && high(base.charCodeAt(p - 1))) p--;
    while (s < n - p && base[base.length - 1 - s] === x[x.length - 1 - s]) s++;
    if (s && high(base.charCodeAt(base.length - s - 1))) s--;
    return { from: p, to: base.length - s, put: x.slice(p, x.length - s) };
  };
  const x = of(a), y = of(b), [f, g] = x.to <= y.from ? [x, y] : y.to <= x.from ? [y, x] : [];
  return f && g ? base.slice(0, f.from) + f.put + base.slice(f.to, g.from) + g.put + base.slice(g.to) : null;
}

export class SharedText {
  /** the others' text, without what is typed here */
  other: Val;
  // (their text with what was typed here in it, as they left it: it stays so, and what is typed next goes where that is)
  private kept: { typed: string; text: string; at?: number } | null = null;
  // (what is typed here was begun when the others had more already than the field said: a text of its own beside theirs)
  private aside = false;
  // (what the document said, what was typed here in it, and what was the others': a change from elsewhere was made of one)
  private seen: { text: Val; typed: Val; other: Val }[];
  /** `raw`: the document's, as it is opened; `was`: what the field says then; `fresh`: whether some of it was
   * written lately (that is never said twice, as an old text both began from may be). */
  constructor(private field: string, private raw: Val, private was: Val, private fresh = () => false) {
    this.other = raw;
    this.seen = [{ text: raw, typed: was, other: raw }];
  }
  copy(): SharedText {
    const c = new SharedText(this.field, this.raw, this.was, this.fresh);
    c.other = this.other; c.kept = this.kept; c.aside = this.aside; c.seen = this.seen.slice();
    return c;
  }
  private get last() { return this.seen[this.seen.length - 1]; }
  /** the document's text now */
  get now(): Val { return this.last.text; }
  /** what the document has of what is typed here */
  get said(): Val { return this.last.typed; }
  /** whether something typed here is in the document */
  get mine() { return !same(this.said, this.was); }
  /** …or was */
  get seenMine() { return this.seen.some((x) => !same(x.typed, this.was)); }
  private saw(text: Val, typed: Val) {
    this.seen.push({ text, typed, other: this.other });
    if (this.seen.length > 50) this.seen.splice(1, 1);
  }

  /** The document's text for what is typed here. */
  text(typed: Val): Val {
    if (same(typed, this.was)) return this.other;
    const k = this.kept;
    if (k) {
      if (typed === k.typed) return k.text;
      if (typeof typed === "string") {
        if (k.at !== undefined) return k.text.slice(0, k.at) + typed + k.text.slice(k.at + k.typed.length);
        const r = lineMerge3(k.typed, typed, k.text, { left: 20_000_000 }), t = "text" in r ? r.text : words3(k.typed, typed, k.text, true) ?? stretches(k.typed, typed, k.text);
        if (t !== null) return t;
      }
    }
    // (the board's title is one name: the person's)
    if (same(this.other, this.raw) || this.field === BOARD_TITLE) return typed;
    if (TEXT_FIELDS.includes(this.field) && isText(typed, this.other)) {
      const was = String(this.was ?? ""), t = typed as string, o = this.other as string, r = lineMerge3(was, t, o, { left: 20_000_000 });
      // (two who write on where the same words end, at once: one after the other, what was there not repeated)
      return "text" in r ? r.text : (!this.begun(typed) && addedBoth(was, t, o)) || typedOver(this.field, was, t, o);
    }
    return typed ?? this.other;
  }
  private begun(typed: Val) { return same(this.said, this.was) && !same(typed, this.was) ? !same(this.other, this.raw) && !this.fresh() : this.aside; }
  /** …and it is put there. */
  keep(typed: Val): Val {
    const t = this.text(typed);
    this.aside = this.begun(typed);
    this.saw(t, typed);
    return t;
  }
  /** Of a text the document had or has: the others' part. */
  bare(text: Val): Val { return this.at(text)?.other ?? (this.at(text) ? undefined : text); }
  private at(text: Val) { return this.seen.findLast((x) => same(x.text, text)); }

  /** Changed elsewhere, from `base` to `now`: what the document is to say (`theirs`: as they have it, whatever is typed
   * here, until that is put there next). */
  take(base: Val, now: Val, theirs = false): Val {
    const e = this.at(base) ?? this.last, newest = same(e.typed, this.said);
    if (same(now, e.text)) return this.now;
    this.their(e, now);
    // (theirs as it is, where what is typed here is in it once: nothing to write back)
    const said = this.said, right = theirs || newest && (this.kept || same(this.text(said), now) || (isText(now, said) && !same(this.without(now as string, said as string) ?? now, now)));
    const t = right ? now : this.text(said);
    if (!right) this.saw(now, e.typed);
    this.saw(t, said);
    return t;
  }
  // (what `now`, made of `e`, is without what was typed here)
  private their(e: { text: Val; typed: Val; other: Val }, now: Val) {
    this.kept = null;
    this.other = now;
    const m = e.typed;
    if (same(m, this.was) || same(e.text, e.other) || same(now, e.other) || !m || !isText(now, m, e.text) || !TEXT_FIELDS.includes(this.field)) return;
    const N = now as string, S = e.text as string, O = String(e.other ?? "");
    // (their lines and the person's apart: the person's taken back)
    const i = N.indexOf(m as string), whole = i >= 0 && N.indexOf(m as string, i + 1) < 0, here = () => { this.kept = whole ? { typed: m as string, text: N, at: i } : null; };
    const r = lineMerge3(S, O, N, { left: 20_000_000 });
    if ("text" in r) { this.other = r.text; if (this.text(m) === N) return here(); }
    // (the person's a text of its own beside theirs: made so here, or by another who writes it too)
    const apart = this.without(N, m as string), was = String(this.was ?? "");
    if (apart !== null && (!same(e.other, this.raw) || from(was, apart))) { this.other = apart; this.aside = true; return here(); }
    // (the person's words within theirs: whole; or as far as they left them)
    if (whole) { this.other = N.slice(0, i) + was + N.slice(i + (m as string).length); return here(); }
    // (…and what they wrote around and between them)
    const w = words3(S, O, N, true);
    if (w !== null) { this.other = w; this.kept = { typed: m as string, text: N }; return; }
    const o = stretches(S, O, N);
    if (o !== null && stretches(O, S, o) === N) { this.other = o; this.kept = { typed: m as string, text: N }; return; }
    this.other = apart ?? now;
  }
  private without(text: string, m: string): string | null {
    const sep = ONE_LINE.has(this.field) ? " / " : "\n\n", i = !m ? -1 : (sep + text + sep).indexOf(sep + m + sep);
    if (i < 0) return null;
    const before = i ? text.slice(0, i - sep.length) : "", after = text.slice(i + m.length + sep.length);
    return i && after ? before + sep + after : i ? before : after || (this.raw as string);
  }
}
/** Whether `t` was made of `was`: most of it is there, at its start and its end. */
function from(was: string, t: string) {
  const n = Math.min(was.length, t.length);
  let p = 0, s = 0;
  while (p < n && was[p] === t[p]) p++;
  while (s < n - p && was[was.length - 1 - s] === t[t.length - 1 - s]) s++;
  return p + s > 0 && 2 * (p + s) >= was.length;
}
