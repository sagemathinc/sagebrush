// Marked's lexer, with four changes.
// One: its rules for headings as CommonMark has them, where Marked's differ (`rulesOf`).
// Two: the rule for a heading underlined with = or - is kept from being tried again on the same text. It reads on, line
// after line, to the underline or to a line that ends the paragraph. Where text is read line by line (in a list item),
// Marked tries it at each line, so a long item took time by the square of its lines. Here each run of lines is looked
// through once: with no underline in it, none of its lines begins such a heading.
// Three: a "~" before a "/" is a home folder's, and strikes nothing through ("~/a to ~/b", "from lab:~/a").
// Four: a "*" or "_" that nothing after it can end is not looked for an end: Marked reads the rest of the text at each.
// (Nothing here is on the stack while Marked reads what is nested in a quote or an item, so text can be nested as deep as
// with Marked alone.)
import { Lexer, Tokenizer, type MarkedOptions } from "marked";

/** An underlined heading's rule and what this file reads of it: a line's text, the underline after it, and the lines it
 * doesn't read past. */
interface Underlined { rule: RegExp; line: RegExp; underline: RegExp; end: RegExp }

/** The run of lines looked through last, without an underline in it, by which rule, the character it stopped at, and how
 * much of the text was left there. The end of that run, wherever it is read up to such a character, has none either (what
 * follows it is looked at again). Only the run is compared, not the text after it: a long text of many short runs would
 * take time by the square of its length. */
class RunLexer extends Lexer {
  by: Underlined | undefined;
  run = "";
  stop: string | undefined = "";
  rest = 0;
  constructor(options: MarkedOptions) {
    super(options);
    const tokenizer = options.tokenizer!;
    tokenizer.rules = rulesOf(tokenizer.rules);
  }
}

const HEAD = String.raw`((?:.|\n(?!`, BLANK = String.raw`\s*?\n|`, TAIL = String.raw`))+?)\n {0,3}(=+|-+) *(?:\n+|$)`;
type Rules = Tokenizer["rules"];
// (of its rules, those for blocks and the common ones; the ones inside a line stay each lexer's own: they differ where
// line breaks are kept)
const known = new Map<RegExp, Pick<Rules, "block" | "other">>();
// (by the rule: how it is read in a list item, and elsewhere)
const readings = new Map<RegExp, { item: Underlined; other: Underlined }>();

/** Marked's rules, but: only a line feed ends a heading's line (not U+2028 or U+2029), a line is blank with spaces and tabs
 * alone (not a no-break space), and tabs may follow an underline. */
function rulesOf(rules: Rules): Rules {
  const was = rules.block.lheading;
  let r = known.get(was);
  if (!r) {
    const s = was.source, i = s.indexOf(HEAD + BLANK), sticky = `${was.flags}y`;
    r = { block: rules.block, other: rules.other };
    // (else the rule isn't written as this file knows it: Marked's as they are)
    if (i > 0 && s.endsWith(TAIL)) {
      const ends = s.slice(i + HEAD.length + BLANK.length, -TAIL.length), end = String.raw`[ \t]*\n|` + ends;
      const lheading = new RegExp(s.slice(0, i) + String.raw`((?:[^\n]|\n(?!${end}))+?)\n {0,3}(=+|-+)[ \t]*(?:\n+|$)`, was.flags);
      readings.set(lheading, {
        // (Marked reads a line === after an item, not indented, as the item's underline: with its own rule, so no more of
        // them are)
        item: { rule: was, line: /.*/y, underline: /\n {0,3}(?:=+|-+) *(?:\n|$)/y, end: new RegExp(`(?:${BLANK}${ends})`, sticky) },
        other: { rule: lheading, line: /[^\n]*/y, underline: /\n {0,3}(?:=+|-+)[ \t]*(?:\n|$)/y, end: new RegExp(`(?:${end})`, sticky) },
      });
      r = {
        block: { ...rules.block, lheading, heading: /^ {0,3}(#{1,6})(?=[^\S\u2028\u2029]|$)([^\n]*)(?:\n+|$)/ },
        // (a line of a quote's paragraph without its ">" is no underline)
        other: { ...rules.other, blockquoteSetextReplace: /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g },
      };
    }
    known.set(was, r);
  }
  return { ...rules, ...r };
}
const hits = (re: RegExp, s: string, i: number) => ((re.lastIndex = i), re.test(s));
const readingOf = (t: Tokenizer) => readings.get(t.rules.block.lheading)?.[t.lexer.state.top ? "other" : "item"];

/** The rule for an underlined heading where `t` reads now. */
export const underlinedRule = (t: Tokenizer): RegExp => readingOf(t)?.rule ?? t.rules.block.lheading;

/** Marked's own method for an underlined heading, tried only where there is an underline to find. */
export function lheading(this: Tokenizer, src: string): ReturnType<Tokenizer["lheading"]> {
  const lexer = this.lexer as unknown as RunLexer, by = readingOf(this);
  const read = () => Tokenizer.prototype.lheading.call(by?.rule === this.rules.block.lheading || !by ? this : Object.create(this, { rules: { value: { ...this.rules, block: { ...this.rules.block, lheading: by.rule } } } }), src);
  if (by && lexer instanceof RunLexer) {
    const { line, underline, end } = by, left = src.length - lexer.rest;
    if (lexer.by === by && left > 0 && left <= lexer.run.length && src[left] === lexer.stop && lexer.run.endsWith(src.slice(0, left)) && (lexer.stop !== "\n" || hits(end, src, left + 1)) && !hits(underline, src, left)) return undefined;
    // (a line ends where the rule's does: at a line feed, or in an item at another of JavaScript's line ends too, which it
    // doesn't pass)
    let i = 0;
    for (;; i++) {
      line.lastIndex = i;
      i += line.exec(src)![0].length;
      if (src[i] !== "\n" || hits(end, src, i + 1)) break;
      if (hits(underline, src, i)) return read();
    }
    if (!hits(underline, src, i)) {
      lexer.by = by;
      lexer.run = src.slice(0, i);
      lexer.stop = src[i];
      lexer.rest = src.length - i;
      return undefined;
    }
  }
  return read();
}

/** The "~" and "~~" of a text that can end what is struck through: where each is, and where what begins before it (after
 * the one before) ends: the place after its "~", or -1. By how many "~" there are. */
type Ends = { at: number[]; end: number[] }[];
const RUNS = /([^~])(~+)(?=([^~])?)/gu, SPACE = /\s/, SIGN = /[\p{P}\p{S}]/u;
/** Those of `masked`, in one pass; Marked looks through the rest of the text at each "~". As Marked pairs them: one with
 * white space before it, or a sign before and a letter after, begins another; each that ends one is the last begun's. A
 * home folder's is text, as "\\~" is. */
function endsOf(masked: string): Ends {
  const all = [1, 2].map(() => ({ at: [] as number[], step: [] as number[] }));
  for (const m of masked.matchAll(RUNS)) {
    const n = m[2]!.length, before = m[1]!, after = m[3] ?? "";
    if (n > 2 || (n === 1 && after === "/")) continue;
    const space = SPACE.test(before), out = !after || SPACE.test(after), sign = !out && SIGN.test(after);
    if (space && out) continue;
    all[n - 1]!.at.push(m.index + before.length);
    all[n - 1]!.step.push(space ? (sign || !out ? 1 : 0) : SIGN.test(before) && !out && !sign ? 1 : -1);
  }
  return all.map(({ at, step }, k) => {
    // (from the last to the first: `next`, by how many are begun and not ended after one, the nearest such place)
    const end = new Array<number>(at.length), next = new Map<number, number>();
    let open = 0;
    for (const x of step) open += x;
    for (let i = at.length - 1; i >= 0; i--) {
      next.set(open, i);
      open -= step[i]!;
      const e = next.get(open - 1);
      end[i] = e === undefined ? -1 : at[e]! + k + 1;
    }
    return { at, end };
  });
}
const firstFrom = (at: number[], from: number): number => {
  let lo = 0, hi = at.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (at[mid]! < from) lo = mid + 1; else hi = mid; }
  return lo;
};

/** The runs of "*" (or of "_") in a text: where each begins, how many are begun and not ended before it (`open`: it adds
 * its length, or takes it away where it can end one), and the fewest there are after it or after any later one. */
interface Runs { at: number[]; open: number[]; least: number[] }
const STARS = /([^*])(\*+)(?=([^*])?)/gu, LOWS = /([^_])(_+)(?=([^_])?)/gu;
function runsOf(masked: string, c: "*" | "_"): Runs {
  const at: number[] = [], open: number[] = [], least: number[] = [];
  // (beside a "*", Marked has "~" as a letter)
  const isSign = (s: string) => SIGN.test(s) && !(c === "*" && s === "~");
  let n = 0;
  for (const m of masked.matchAll(c === "*" ? STARS : LOWS)) {
    const before = m[1]!, after = m[3] ?? "", space = SPACE.test(before), out = !after || SPACE.test(after);
    const word = !space && !isSign(before), inWord = !out && !isSign(after);
    // (between two spaces it's text, and so is a "_" within a word)
    if ((space && out) || (c === "_" && word && inWord)) continue;
    at.push(m.index + before.length);
    open.push(n);
    n += space || (!word && inWord) ? m[2]!.length : -m[2]!.length;
    least.push(n);
  }
  for (let i = least.length - 2; i >= 0; i--) least[i] = Math.min(least[i]!, least[i + 1]!);
  return { at, open, least };
}
// (where a text begins so, Marked passes over its first "*", or "_": it's alone in strong text of the other sign)
const PASSED = { "*": /[^_*]*__[^_*]*\*[^_*]*__/y, _: /[^_*]*\*\*[^_*]*_[^_*]*\*\*/y };
/** Whether enough runs after the one `src` begins with can end it. (Marked counts as here, but for runs that can both begin
 * and end one, which may not end this one: so it finds no end where there is none here.) */
function canEnd(reading: Reading, src: string, masked: string, c: "*" | "_"): boolean {
  const left = src.length;
  // (a long run is counted once: it's looked at from each of its signs on, where it's text)
  let run = reading.run;
  if (!run || left > run.from || left <= run.after) {
    let n = 1;
    while (src[n] === c) n++;
    reading.run = run = { from: left, after: left - n };
  }
  const n = left - run.after, { at, open, least } = (reading[c] ??= runsOf(masked, c)), from = masked.length - run.after, i = firstFrom(at, from);
  return i < at.length && n + least[i]! - open[i]! <= (hits(PASSED[c], masked, from) ? 1 : 0);
}
/** The emphasis `src` begins with, as Marked's own method finds it, what's nested in it not read yet. */
function emphasisAt(t: Tokenizer, src: string, masked: string, before: string) {
  const c = src[0] as "*" | "_", reading = t.options.gfm && !t.options.pedantic ? readingIn(t.lexer, masked) : undefined;
  // (looked for only once Marked has found no end for one: where each has its end, that takes no time of its own)
  if (reading?.missed?.[c] && !canEnd(reading, src, masked, c)) return undefined;
  const token = Tokenizer.prototype.emStrong.call(Object.create(t, { lexer: { value: UNREAD } }), src, masked, before);
  if (!token && reading) (reading.missed ??= {})[c] = true;
  return token;
}
const UNREAD = { inlineTokens: () => [] };
/** Marked's own method for emphasis, tried only where something after it can end it. */
export function emStrong(this: Tokenizer, src: string, masked: string, before = ""): ReturnType<Tokenizer["emStrong"]> {
  if (src[0] !== "*" && src[0] !== "_") return undefined;
  const t = emphasisAt(this, src, masked, before);
  // (read here, with nothing of the above on the stack)
  if (t) t.tokens = this.lexer.inlineTokens(t.text);
  return t;
}

/** What was read last, by the lexer: of a text, of the one nested in it that is being read, and so on (each is at most half
 * as long as the one it's in, so together they're no more than twice the first). run: the last run of a sign that was
 * looked at, by how much of the text there is from it on, and after it. missed: a sign that begins something had no end. */
interface Reading { masked: string; ends?: Ends; "*"?: Runs; _?: Runs; run?: { from: number; after: number }; missed?: { "*"?: true; _?: true } }
const read = new WeakMap<Lexer, Reading[]>();
function readingIn(lexer: Lexer, masked: string): Reading {
  let l = read.get(lexer);
  if (!l) read.set(lexer, (l = []));
  while (l.length && l.at(-1)!.masked.length < masked.length) l.pop();
  const last = l.at(-1);
  if (last?.masked === masked) { last.masked = masked; return last; } // (the same string from here on: compared at once)
  // (a text most of which is nested in it isn't kept meanwhile: reading it once more after that takes no longer than what
  //  was read in between)
  if (last && last.masked.length < 2 * masked.length) l.pop();
  const now: Reading = { masked };
  l.push(now);
  return now;
}
/** Struck through text, as Marked's own method has it, but a home folder's "~" is text. */
export function del(this: Tokenizer, src: string, masked: string, before = ""): ReturnType<Tokenizer["del"]> {
  if (src[0] !== "~" || src.startsWith("~/")) return undefined;
  const { delLDelim, punctuation } = this.rules.inline, begin = delLDelim.exec(src);
  if (!begin || (begin[1] && before && !punctuation.exec(before))) return undefined;
  const n = src[1] === "~" ? 2 : 1, from = masked.length - src.length, reading = readingIn(this.lexer, masked), { at, end } = (reading.ends ??= endsOf(masked))[n - 1]!, lo = firstFrom(at, from + n);
  if (!(end[lo]! > 0)) return undefined;
  const raw = src.slice(0, end[lo]! - from), text = raw.slice(n, -n);
  return { type: "del", raw, text, tokens: this.lexer.inlineTokens(text) };
}

/** Marked's lexer (`new Lexer(options)`), with the changes above. Options with a tokenizer of their own (a Marked
 * instance's defaults) must have the `lheading`, `del` and `emStrong` above in it. */
export const newLexer = (options: MarkedOptions): Lexer => new RunLexer({ ...options, tokenizer: options.tokenizer ?? Object.assign(new Tokenizer(), { lheading, del, emStrong }) });

/** A text for Marked with a mark after the white space of JavaScript's that ends a line and is text in CommonMark (a
 * no-break space, say): Marked trims a list's text with trimEnd(), which takes it, and it was then a paragraph of its own
 * after the list. (Not in a line with a |: a table's rows are trimmed so too, and are rows for it.) `open` takes the marks out again. The text itself where there
 * is none, or no character is free for the mark. */
export function sealed(text: string): { text: string; open: (s: string) => string } {
  const ends = /((?:^|[\r\n])[^|\r\n]*[^\S\t-\r ])(?=[ \t]*(?:[\r\n]|$))/g;
  if (!ends.test(text)) return { text, open: (s) => s };
  // (a private-use character the text doesn't have, never one a page is written with; none free: no marks)
  const used = new Set(text.match(/[\ue000-\uf8ff]/g));
  let c = 0xe000;
  while (c <= 0xf8ff && used.has(String.fromCharCode(c))) c++;
  if (c > 0xf8ff) return { text, open: (s) => s };
  const mark = String.fromCharCode(c);
  return { text: text.replace(ends, `$1${mark}`), open: (s) => s.replaceAll(mark, "") };
}
