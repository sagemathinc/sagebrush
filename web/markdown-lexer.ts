// Marked's lexer, with two changes.
// One: its rules for headings as CommonMark has them where Marked's differ (`rulesOf`), and a list's last line with the
// white space CommonMark counts as text (`list`).
// Two: the rule for a heading underlined with = or - is kept from being tried again on the same text. It reads on, line
// after line, to the underline or to a line that ends the paragraph. Where text is read line by line (in a list item),
// Marked tries it at each line, so a long item took time by the square of its lines. Here each run of lines is looked
// through once: with no underline in it, none of its lines begins such a heading.
// (Nothing here is on the stack while Marked reads what is nested in a quote or an item, so text can be nested as deep as
// with Marked alone; but for `list`, in a text that needs it.)
import { Lexer, Tokenizer, type MarkedOptions, type Tokens } from "marked";

/** The run of lines looked through last, without an underline in it, and how much of the text was left after it. The end
 * of that run, wherever it is read up to a line end, has none either (what follows it is looked at again). Only the run
 * is compared, not the text after it: a long text of many short runs would take time by the square of its length. */
class RunLexer extends Lexer {
  run = "";
  stop: string | undefined = "";
  rest = 0;
  constructor(options: MarkedOptions) {
    super(options);
    const tokenizer = options.tokenizer!;
    tokenizer.rules = rulesOf(tokenizer.rules);
  }
}

const UNDERLINE = /\n {0,3}(?:=+|-+)[ \t]*(?:\n|$)/y;
const HEAD = String.raw`((?:.|\n(?!\s*?\n|`, TAIL = String.raw`))+?)\n {0,3}(=+|-+) *(?:\n+|$)`;
type Rules = Tokenizer["rules"];
// (`ends`, by the rule: the lines an underlined heading doesn't read past)
const known = new Map<RegExp, Rules>(), ends = new Map<RegExp, RegExp>();

/** Marked's rules, but: only a line feed ends a heading's line (not U+2028 or U+2029), a line is blank with spaces and tabs
 * alone (not a no-break space), and tabs may follow an underline. */
function rulesOf(rules: Rules): Rules {
  const was = rules.block.lheading;
  let r = known.get(was);
  if (!r) {
    const s = was.source, i = s.indexOf(HEAD);
    r = rules;
    // (else the rule isn't written as this file knows it: Marked's as they are)
    if (i > 0 && s.endsWith(TAIL)) {
      const end = String.raw`[ \t]*\n|` + s.slice(i + HEAD.length, -TAIL.length);
      const lheading = new RegExp(s.slice(0, i) + String.raw`((?:[^\n]|\n(?!${end}))+?)\n {0,3}(=+|-+)[ \t]*(?:\n+|$)`, was.flags);
      ends.set(lheading, new RegExp(`(?:${end})`, `${was.flags}y`));
      r = {
        ...rules,
        block: { ...rules.block, lheading, heading: /^ {0,3}(#{1,6})(?=\s|$)([^\n]*)(?:\n+|$)/ },
        // (a line of a quote's paragraph without its ">" is no underline)
        other: { ...rules.other, blockquoteSetextReplace: /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g },
      };
    }
    known.set(was, r);
  }
  return r;
}
const at = (re: RegExp, s: string, i: number) => ((re.lastIndex = i), re.test(s));

/** Marked's own method for an underlined heading, tried only where there is an underline to find. */
export function lheading(this: Tokenizer, src: string): ReturnType<Tokenizer["lheading"]> {
  const lexer = this.lexer as unknown as RunLexer, end = lexer instanceof RunLexer ? ends.get(this.rules.block.lheading) : null;
  if (end) {
    const left = src.length - lexer.rest;
    if (left > 0 && left <= lexer.run.length && src[left] === lexer.stop && lexer.run.endsWith(src.slice(0, left)) && (!lexer.stop || at(end, src, left + 1)) && !at(UNDERLINE, src, left)) return undefined;
    let i = 0;
    for (;; i++) {
      i = src.indexOf("\n", i);
      if (i < 0) i = src.length;
      if (at(UNDERLINE, src, i)) return Tokenizer.prototype.lheading.call(this, src);
      if (i === src.length || at(end, src, i + 1)) break;
    }
    lexer.run = src.slice(0, i);
    lexer.stop = src[i];
    lexer.rest = src.length - i;
    return undefined;
  }
  return Tokenizer.prototype.lheading.call(this, src);
}

// (white space of JavaScript's, a no-break space say, that is text in CommonMark; and it at a line's end)
const TEXT_SPACE = /[^\S\t-\r ]/, LINE_END = /[^\S\n]*[^\S\t-\r ]/y;

/** Marked's own method for a list, but for the end of its last line: Marked trims the list's text with trimEnd(), which
 * takes a no-break space too, and that was then a paragraph of its own after the list. */
function list(this: Tokenizer, src: string): Tokens.List | undefined {
  const read = (lexer: object): Tokens.List | undefined => Tokenizer.prototype.list.call(Object.create(this, { lexer: { value: lexer } }), src);
  // (the items first, without what is in them)
  const items = read({ state: {}, inlineQueue: [], blockTokens: () => [] });
  LINE_END.lastIndex = items?.raw.length ?? 0;
  const end = items?.items.at(-1)!.text ? LINE_END.exec(src)?.[0] : "", lexer = this.lexer;
  if (!end) return Tokenizer.prototype.list.call(this, src);
  let left = items!.items.length;
  const t = read(Object.create(lexer, { blockTokens: { value: (s: string, to: []) => lexer.blockTokens(--left ? s : s + end, to) } }))!;
  const last = t.items.at(-1)!;
  last.text += end;
  last.raw += end;
  t.raw += end;
  return t;
}

/** Marked's lexer for `text`, with the changes above. Options with a tokenizer of their own (a Marked instance's defaults)
 * must have the `lheading` above in it. */
export function newLexer(options: MarkedOptions, text: string): Lexer {
  const tokenizer = options.tokenizer ?? Object.assign(new Tokenizer(), { lheading });
  if (TEXT_SPACE.test(text)) tokenizer.list = list;
  return new RunLexer({ ...options, tokenizer });
}
