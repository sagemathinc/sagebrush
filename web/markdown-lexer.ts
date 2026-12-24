// Marked's lexer, with one of its rules kept from being tried again on the same text. The rule for a heading underlined
// with = or - reads on, line after line, to the underline or to a line that ends the paragraph. Where text is read line by
// line (in a list item), Marked tries it at each line, so a long item took time by the square of its lines. Here each run
// of lines is looked through once: with no underline in it, none of its lines begins such a heading.
// (Nothing here is on the stack while Marked reads what is nested in a quote or an item, so text can be nested as deep as
// with Marked alone.)
import { Lexer, Tokenizer, type MarkedOptions } from "marked";

/** The run of lines looked through last, without an underline in it, the character it stopped at, and how much of the text
 * was left there. The end of that run, wherever it is read up to such a character, has none either (what follows it is
 * looked at again). Only the run is compared,
 * not the text after it: a long text of many short runs would take time by the square of its length. */
class RunLexer extends Lexer { run = ""; stop: string | undefined = ""; rest = 0; }

const UNDERLINE = /\n {0,3}(?:=+|-+) *(?:\n|$)/y;
const LINE = /.*/y;
const HEAD = String.raw`((?:.|\n(?!`, TAIL = String.raw`))+?)\n {0,3}(=+|-+) *(?:\n+|$)`;
// (the lines Marked's rule doesn't read past, from the rule itself; null: the rule isn't written as this file knows it)
const ends = new Map<RegExp, RegExp | null>();
function endOf(rule: RegExp): RegExp | null {
  let r = ends.get(rule);
  if (r === undefined) {
    const s = rule.source, i = s.indexOf(HEAD);
    ends.set(rule, (r = i > 0 && s.endsWith(TAIL) ? new RegExp(`(?:${s.slice(i + HEAD.length, -TAIL.length)})`, `${rule.flags}y`) : null));
  }
  return r;
}
const at = (re: RegExp, s: string, i: number) => ((re.lastIndex = i), re.test(s));

/** Marked's own rule for an underlined heading, tried only where there is an underline to find. */
export function lheading(this: Tokenizer, src: string): ReturnType<Tokenizer["lheading"]> {
  const lexer = this.lexer as unknown as RunLexer, end = lexer instanceof RunLexer ? endOf(this.rules.block.lheading) : null;
  if (end) {
    const left = src.length - lexer.rest;
    if (left > 0 && left <= lexer.run.length && src[left] === lexer.stop && lexer.run.endsWith(src.slice(0, left)) && (lexer.stop !== "\n" || at(end, src, left + 1)) && !at(UNDERLINE, src, left)) return undefined;
    // (a line ends where the rule's `.` does: at a line feed, or at another of JavaScript's line ends, which it doesn't pass)
    let i = 0;
    for (;; i++) {
      LINE.lastIndex = i;
      i += LINE.exec(src)![0].length;
      if (src[i] !== "\n" || at(end, src, i + 1)) break;
      if (at(UNDERLINE, src, i)) return Tokenizer.prototype.lheading.call(this, src);
    }
    if (!at(UNDERLINE, src, i)) {
      lexer.run = src.slice(0, i);
      lexer.stop = src[i];
      lexer.rest = src.length - i;
      return undefined;
    }
  }
  return Tokenizer.prototype.lheading.call(this, src);
}

/** Marked's lexer (`new Lexer(options)`), each run of lines looked through once. Options with a tokenizer of their own (a
 * Marked instance's defaults) must have the `lheading` above in it. */
export const newLexer = (options: MarkedOptions): Lexer => new RunLexer({ ...options, tokenizer: options.tokenizer ?? Object.assign(new Tokenizer(), { lheading }) });
