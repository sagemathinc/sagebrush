// What was spoken, as one writes it (dictation.ts). The browsers' speech services give words without punctuation: here a
// spoken mark ("comma", "new line") becomes that mark, a long pause ends the sentence, and a sentence begins with a
// capital.
//
// All that was said is read as one text, after the draft it goes into: where the service cut it says nothing. In it a
// mark's name is the mark, unless its sentence uses it as a noun:
//   - the words before ask for one: "the question mark", "a missing comma", "the trial period", "add comma";
//   - or the words after go on with it, as no sentence begins: "period ends on Friday", "this comma is wrong".
// Where it could be either ("the exam period should be quiet"), it stays a word: a word too many is seen and taken out,
// one that's gone is not. One exception: a question that is whole without it ("is it the last question mark") ends there.

/** One stretch of speech, as the service gave it. `after`: how long the person had paused before it, in ms. */
export type Phrase = { text: string; after: number };

/** a pause this long ends the sentence (counted from when the service said the last phrase was over, itself about a second
 *  after the last word) */
export const SENTENCE_PAUSE = 1200;

const MARKS = new Map<string, string>([
  ["period", "."], ["full stop", "."], ["comma", ","], ["question mark", "?"], ["exclamation mark", "!"], ["exclamation point", "!"],
  ["colon", ":"], ["semicolon", ";"], ["semi colon", ";"], ["ellipsis", "…"], ["dot dot dot", "…"],
  ["new line", "\n"], ["newline", "\n"], ["new paragraph", "\n\n"],
  ["open quote", "“"], ["open quotes", "“"], ["close quote", "”"], ["close quotes", "”"], ["end quote", "”"], ["end quotes", "”"],
  ...["paren", "parenthesis", "bracket"].flatMap((b): [string, string][] => [[`open ${b}`, "("], [`left ${b}`, "("], [`close ${b}`, ")"], [`right ${b}`, ")"]]),
]);
const LONGEST = 3; // (words in a name)
const OPENS = /[(“]/;
const ENDS = /[.?!…:;,。？！।]["”)]*$|[(“]$/;

/** a sentence that is plainly a question: a verb first, or a question word and then a verb */
const VERB = "(?:is|are|was|were|am|do|does|did|can|could|will|would|should|shall|has|have|had|may|might|isn't|aren't|wasn't|don't|doesn't|didn't|can't|couldn't|won't|wouldn't|shouldn't)";
const ASKS = new RegExp(`^[“(]?(?:(?:so|and|but|ok|okay|well|also|hey|hi),? )?(?:(?:what|why|how|where|who|when|which(?: \\w+)?|what \\w+|how (?:many|much|long|often)(?: \\w+)?) ${VERB}\\b|(?:what|who|where|how)'s |${VERB} (?:i|you|we|they|he|she|it|there|this|that|these|those|the|my|your|our|any|anyone|someone)\\b)`, "i");

// ---- a name used as a noun, by the words before it in its sentence
const THE = "(?:a|an|the|my|your|our|his|its|their|whose|each|every|any|another|no|which)";
const OTHER = "(?:first|second|third|last|next|previous|current|final|only|same|other|single|long|short)", LACKING = "(?:whole|entire|missing|extra|trailing)";
const NAMED = new RegExp(`(?:^| )(?:${THE}(?: ${OTHER}| ${LACKING})?|(?:this|that|her) ${LACKING}|per|of|^missing)$`);
// ("this", "that" and "her" stand alone as often: "if you see this comma let me know". "no comma I meant", "of which comma")
const APART = /^(?:(?:oh|well) )?no$|(?:^| )(?:of|in|for|to|with|from) which$/;
const PERIODS = new RegExp(`(?:^| )(?:(?:${THE}|this|that|her)(?: [\\w-]+){0,2} (?:trial|grace|notice|probation|probationary|transition|billing|reporting|incubation|refractory|orbital|sampling)|(?:${THE}|this|that|her) waiting|(?:during|in|over|within|throughout|at) (?:this|that)|her|has|having|(?:a|an|the|this|that)(?: [\\w-]+)? time)$`);
const TIMES = /(?:^| )(?:(?:all|most|of|at|by) the(?: same)?|the (?:first|second|third|last|next)) time$/; // ("we do it all the time period")
const WRITES = /(?:^| )(?:say|saying|said|type|typed|put|add|insert|with|without|the words?)$/;
// (what is written is named already: "as I said comma", "what should I add question mark")
const WRITTEN = /(?:^| )(?:what|which|who|whom|(?:as|like|all|anything|something|nothing|everything) (?:i|you|he|she|we|they|to))(?: \S+)* \S+$/;
// (a question that can end before it)
const WHOLE = new RegExp(`(?:^| )(?:his|any|each|another|which|the ${OTHER})$`);
function namedBefore(name: string, before: string, nameNext: boolean): boolean {
  if (APART.test(before)) return false;
  if (NAMED.test(before)) return !(name === "question mark" && (/ of$/.test(before) || WHOLE.test(before)) && ASKS.test(before));
  if (name === "period" && PERIODS.test(before) && !TIMES.test(before)) return true;
  if (name.startsWith("new")) return /(?:^| )(?:this|that|her|add|insert)$/.test(before);
  return /^[.,?!:;…]$/.test(MARKS.get(name)!) && !nameNext && WRITES.test(before) && !WRITTEN.test(before);
}

// ---- or by the words after it
const GOES_ON = /^(?:ends|ended|starts|started|begins|began|lasts|lasted|expires|expired|means|needs|belongs|goes)\b/;
const HELPS = /^(?:is|was|has|had|does|did|can|could|will|would|should|must|may|might|isn't|wasn't|doesn't|didn't|won't)\b(?! (?:i|you|we|they|he|she|it|there|this|that|these|those|everyone|everybody|anyone|anybody|someone|somebody|nobody|everything|anything|something|the|a|an|my|your|our|his|her|their|its|any|all)\b)/;
const OF_THIS = /^(?:of(?! course\b)|doing|missing|needed|in (?:the|line|my|your|a)|(?:here|there)(?! (?:is|are|was|were|i|you|we|they|he|she|it)\b))\b/;
/** `asked`: the next mark that's said is a question mark ("we are ready period is Python there question mark"). */
function goesOn(name: string, before: string, after: string, starts: boolean, asked: boolean): boolean {
  if (/^(?:separated|delimited|characters?)\b/.test(after) || (name === "period" && /^of\b(?! course\b)/.test(after)) || (name === "colon" && /^cancer\b/.test(after))) return true;
  const that = /(?:^| )(?:this|that|her)$/.test(before);
  if ((that || starts) && OF_THIS.test(after)) return true;
  return (that || starts || name === "period") && (GOES_ON.test(after) || (HELPS.test(after) && !asked));
}

type Word = { text: string; /** after a long pause */ apart: boolean; /** the last of what the service gave at once */ last: boolean };
/** The mark's name that begins at a word, said without a long pause in it. */
function nameAt(w: Word[], i: number): string | null {
  let said = "", name: string | null = null;
  for (let k = i; k < Math.min(i + LONGEST, w.length) && (k === i || !w[k].apart); k++) if (MARKS.has((said += (k > i ? " " : "") + w[k].text.toLowerCase()))) name = said;
  return name;
}

const stopOf = (lang: string) => (/^(?:ja|zh|yue)\b/i.test(lang) ? "。" : /^(?:hi|bn|mr|ne)\b/i.test(lang) ? "।" : /^(?:th|lo|my|km)\b/i.test(lang) ? "" : ".");
/** Whether a sentence begins after this text. */
export const beginsAfter = (text: string) => !text.trim() || /\n\s*$/.test(text) || /[.?!…。？！।]["”)]*\s*$/.test(text);
/** The sentence that this text leaves open, or "". */
const openIn = (text: string) => (beginsAfter(text) ? "" : text.split(/[.?!…。？！।]["”)]*\s|\n/).at(-1)!.trim());

/** The phrases as text, to go after `draft`. `done`: the person has stopped, so the last sentence is over too (a word or
 *  two stay as they are: they may go into a sentence that's typed). */
export function written(phrases: Phrase[], lang: string, draft: string, done: boolean): string {
  const english = /^en\b/i.test(lang), stop = stopOf(lang), begins = beginsAfter(draft), typed = openIn(draft);
  const w = phrases.flatMap((p, n) => p.text.split(/\s+/).filter(Boolean).map((text, i, all): Word => ({ text, apart: !i && n > 0 && p.after >= SENTENCE_PAUSE, last: i === all.length - 1 })));
  let out = "", from = 0; // (from: where the sentence being said begins)
  const sentence = () => `${from ? "" : typed} ${out.slice(from)}`.trim();
  const end = () => {
    if (!out.slice(from).trim() || !stop || ENDS.test(out)) return;
    out += english && ASKS.test(sentence()) ? "?" : stop;
    from = out.length;
  };
  for (let i = 0; i < w.length; ) {
    let name = english ? nameAt(w, i) : null, n = 1, noun = false;
    if (name) {
      const size = name.split(" ").length, next = i + size, before = sentence().replace(/^[“(]+/, "").toLowerCase();
      let z = next;
      while (z < w.length && !w[z].apart) z++;
      const after = w.slice(next, z).map((x) => x.text).join(" ").toLowerCase(), nameNext = next < z && !!nameAt(w, next);
      let k = next;
      while (k < z && !nameAt(w, k)) k++;
      noun = namedBefore(name, before, nameNext);
      // (nothing is there yet for it to end)
      const first = !before && (out ? out.endsWith("\n") : begins) && !!after && !nameNext && /^[.,?!:;]$/.test(MARKS.get(name)!);
      if (noun || first || goesOn(name, before, after, !before || w[i].apart, k < z && nameAt(w, k) === "question mark")) name = null;
      n = size;
    }
    const mark = name && MARKS.get(name)!;
    // (a pause, then a mark: that mark is what ends the sentence)
    if (w[i].apart && !noun && (!mark || OPENS.test(mark))) end();
    if (!mark) {
      const text = w.slice(i, i + n).map((x) => x.text).join(" "), capital = (from > 0 || begins) && /^[(“]?$/.test(out.slice(from).trim());
      out += (out && !/[\s(“。]$/.test(out) ? " " : "") + (capital ? text.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : text);
      // (a service that writes the marks itself)
      if (w[i + n - 1].last && /[.?!…。？！।]["”)]*$/.test(text)) from = out.length;
    } else if (OPENS.test(mark)) out += (out && !/[\s(“]$/.test(out) ? " " : "") + mark;
    else {
      out = out.replace(/ +$/, "");
      // (a sentence's end and then its closing quote: the next begins after both)
      const over = /[”)]/.test(mark) && !out.slice(from) && /[.?!…]$/.test(out || draft.trimEnd());
      if (/[.?!,:;]$/.test(out) && /[.?!,:;]/.test(mark)) out = out.slice(0, -1);
      out += mark;
      if (over || /[.?!…\n]/.test(mark)) from = out.length;
    }
    i += n;
  }
  if (done && (from > 0 || out.trim().split(/\s+/).length > 3)) end();
  return out;
}
