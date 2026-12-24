// Marked's lexer, with three changes.
// One: its rules for headings as CommonMark has them, where Marked's differ (`rulesOf`).
// Two: the rule for a heading underlined with = or - is kept from being tried again on the same text. It reads on, line
// after line, to the underline or to a line that ends the paragraph. Where text is read line by line (in a list item),
// Marked tries it at each line, so a long item took time by the square of its lines. Here each run of lines is looked
// through once: with no underline in it, none of its lines begins such a heading.
// Three: a "~" before a "/" is a home folder's, and strikes nothing through ("~/a to ~/b", "from lab:~/a").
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
const known = new Map<RegExp, Rules>();
// (by the rule: how it is read in a list item, and elsewhere)
const readings = new Map<RegExp, { item: Underlined; other: Underlined }>();

/** Marked's rules, but: only a line feed ends a heading's line (not U+2028 or U+2029), a line is blank with spaces and tabs
 * alone (not a no-break space), and tabs may follow an underline. */
function rulesOf(rules: Rules): Rules {
  const was = rules.block.lheading;
  let r = known.get(was);
  if (!r) {
    const s = was.source, i = s.indexOf(HEAD + BLANK), sticky = `${was.flags}y`;
    r = rules;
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
        ...rules,
        block: { ...rules.block, lheading, heading: /^ {0,3}(#{1,6})(?=[^\S\u2028\u2029]|$)([^\n]*)(?:\n+|$)/ },
        // (a line of a quote's paragraph without its ">" is no underline)
        other: { ...rules.other, blockquoteSetextReplace: /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g },
      };
    }
    known.set(was, r);
  }
  return r;
}
const at = (re: RegExp, s: string, i: number) => ((re.lastIndex = i), re.test(s));
const readingOf = (t: Tokenizer) => readings.get(t.rules.block.lheading)?.[t.lexer.state.top ? "other" : "item"];

/** The rule for an underlined heading where `t` reads now. */
export const underlinedRule = (t: Tokenizer): RegExp => readingOf(t)?.rule ?? t.rules.block.lheading;

/** Marked's own method for an underlined heading, tried only where there is an underline to find. */
export function lheading(this: Tokenizer, src: string): ReturnType<Tokenizer["lheading"]> {
  const lexer = this.lexer as unknown as RunLexer, by = readingOf(this);
  const read = () => Tokenizer.prototype.lheading.call(by?.rule === this.rules.block.lheading || !by ? this : Object.create(this, { rules: { value: { ...this.rules, block: { ...this.rules.block, lheading: by.rule } } } }), src);
  if (by && lexer instanceof RunLexer) {
    const { line, underline, end } = by, left = src.length - lexer.rest;
    if (lexer.by === by && left > 0 && left <= lexer.run.length && src[left] === lexer.stop && lexer.run.endsWith(src.slice(0, left)) && (lexer.stop !== "\n" || at(end, src, left + 1)) && !at(underline, src, left)) return undefined;
    // (a line ends where the rule's does: at a line feed, or in an item at another of JavaScript's line ends too, which it
    // doesn't pass)
    let i = 0;
    for (;; i++) {
      line.lastIndex = i;
      i += line.exec(src)![0].length;
      if (src[i] !== "\n" || at(end, src, i + 1)) break;
      if (at(underline, src, i)) return read();
    }
    if (!at(underline, src, i)) {
      lexer.by = by;
      lexer.run = src.slice(0, i);
      lexer.stop = src[i];
      lexer.rest = src.length - i;
      return undefined;
    }
  }
  return read();
}

// (the text strikethrough is looked for in, the last one asked about: it's the same for every "~" of a paragraph)
let asked = "", plain = "";
/** Marked's own method for struck through text, a home folder's "~" being text to it, as "\\~" is. */
export function del(this: Tokenizer, src: string, masked: string, before?: string): ReturnType<Tokenizer["del"]> {
  if (src.startsWith("~/")) return undefined;
  if (masked !== asked) { asked = masked; plain = masked.replace(/~+(?=\/)/g, (m) => (m.length === 1 ? "+" : m)); }
  return Tokenizer.prototype.del.call(this, src, plain, before);
}

/** Marked's lexer (`new Lexer(options)`), with the changes above. Options with a tokenizer of their own (a Marked
 * instance's defaults) must have the `lheading` and `del` above in it. */
export const newLexer = (options: MarkedOptions): Lexer => new RunLexer({ ...options, tokenizer: options.tokenizer ?? Object.assign(new Tokenizer(), { lheading, del }) });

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
