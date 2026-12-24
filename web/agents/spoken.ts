// What was spoken, as one writes it (dictation.ts). The browsers' speech services give words without punctuation: here a
// spoken mark ("comma", "new line") becomes that mark, a long pause ends the sentence, and a sentence begins with a
// capital.
//
// All that was said is read as one text, after the draft it goes into: where the service cut it says nothing. In it a
// mark's name is the mark, but a word:
//   1. where a noun has to come: "the comma", "every period", "a missing comma", "the waiting period", "period dramas";
//   2. where one may come ("this comma", "say comma", "the first period") and the sentence goes on after it;
//   3. "period" (or "comma") after another noun, where what follows goes on after a noun: "the rotation period in seconds";
//   4. as the first word of a sentence that goes on ("comma is a word").
// A sentence goes on if words follow without a long pause that don't begin one ("then", "we", "can you", "ask", "tests
// are"). So where it can't be told, the name is the mark if it ends what was said, else a word: a word too many is seen
// and taken out, one that's gone is not. test-spoken.txt has some 260 sentences of both kinds.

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
const ASKING = new RegExp(`^${VERB}\\b`);
const ASKS = new RegExp(`^[“(]?(?:(?:so|and|but|ok|okay|well|also|hey|hi),? )?(?:(?:what|why|how|where|who|when|which(?: \\w+)?|what \\w+|how (?:many|much|long|often)(?: \\w+)?) ${VERB}\\b|(?:what|who|where|how)'s |${VERB} (?:i|you|we|they|he|she|it|there|this|that|these|those|the|a|an|my|your|our|his|her|its|their|any|anyone|everyone|someone)\\b)`, "i");

const words = (s: string) => new Set(s.split(" "));
/** a noun comes after these; `MAY`: one may; `ONES`: one may, after "the" or so (a period without: "in third period") */
const NEEDS = words("a an the my your our its their whose every each another any");
const MAY = words("this that her his which no some one say says saying said type typed typing add insert put with without of per between has having");
const ONES = words("first second third fourth last next previous final only same other right wrong best");
/** kinds of marks, and of periods */
const KINDS = words("missing extra trailing leading oxford serial decimal single double big new"), TIMES = words("whole entire big little short long brief new longest shortest grace waiting trial probation probationary billing reporting sampling incubation refractory orbital cooling-off");
/** little words, which are no nouns */
const LITTLE = words("i you he she it we they me him us them this that these those here there now then so and or but not is are was were be been am do does did done have has had can could will would should shall must may might to too in on at for from with by of up out off down over about into very also just again still ready");
const NUMBER = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|(?:four|six|seven|eight|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|\d+)$/;
const PERSON = "(?:i|you|he|she|it|we|they|there)(?:'\\w+)?(?![\\w'])", SUBJECT = `(?:${PERSON}|(?:this|these|those|the|a|an|my|your|our|his|her|its|their|every\\w*|any\\w*|some\\w*|no\\w*|all)\\b)`;
/** what begins a sentence, or goes on after a mark: "we", "can you", "in June we", "tests are", "then", "ask" */
const BEGINS = new RegExp(`^(?:${SUBJECT}|${VERB} (?:${SUBJECT}|that\\b)|(?:when|while) ${SUBJECT}|(?:and |or |but )?(?!here|there|now)(?:[\\w-]+ ){1,2}?(?:${VERB}|sa(?:id|ys)|\\w+ed)\\b|(?:and|or|in|on|at|for|with|from|to|by|after|before|until|during) (?:[\\w-]+ ){0,3}?${PERSON}|(?:that's|what's|who's|let's|from now on|of course|then|so|but|if|because|since|now|also|please|thanks|thank|let|what|why|how|who|where|yes|ok|okay|maybe|however|ask|use|run|check|send|see|look|tell|try|make|open|close|keep|give|call|go|show|leave|move|add|put|set|take|wait|start|stop|remove|delete|replace|change|write|read|do|don't)\\b)`);
/** what goes on after a noun: "in", "is", "equals the" */
const AFTER_NOUN = new RegExp(`^(?:(?:of|in|on|at|for|from|to|with|by|between|during|before|after|until|when|while|than|that|which|and|or|${VERB.slice(3, -1)}|must|ended|started|began|lasted|expired)\\b|\\w+[^s]s(?: (?:the|a|an|in|on|at|for|from|to|with|by|when|after|before|as|too|\\w+ly)\\b|$))`);
/** what a noun makes a word of its own with */
const PAIRS = /^(?:\S+ (?:separated|delimited)|period (?:of (?!course\b)|(?:drama|piece|instrument|costume|house|pain)s?\b|furniture\b))/;
/** no sentence yet: "in that", "does the trial" */
const HALF = new RegExp(`^(?:(?:in|during|after|before|since|for|over|within|until) (?:this|that)|${VERB} (?:the|this|that|my|your|our|its|their) \\S+)$`);
/** a noun they name already: "as I said", "what I typed" (or "no") */
const NAMED = /^no$|(?:^| )(?:as|like|what|which|all|any\w+|some\w+|no\w+|every\w+) (?:i|you|he|she|we|they|to) (?:\S+ )*(?:sa\w+|type\w*|add|insert|put|with)$/;
/** Whether a mark's name is a word here. `before`: its sentence up to it; `after`: what was said next, up to a long pause;
 *  `asks`: the sentence after it is said to be a question. */
function isWord(name: string, before: string[], after: string, asks: boolean): boolean {
  const said = before.join(" "), [last = "", prev = "", first = ""] = before.toReversed(), period = name === "period", noun = nounBefore(before);
  const one = NEEDS.has(prev) || MAY.has(prev);
  // 1.
  if (NEEDS.has(last) || ((period ? TIMES : KINDS).has(last) && (one || (noun && NEEDS.has(first)))) || PAIRS.test(`${name.replace(/ /g, "-")} ${after}`)) return true;
  if (period && ((NUMBER.test(prev) && /^(?:day|week|month|year|hour|minute)$/.test(last)) || (ONES.has(last) && NEEDS.has(prev) && /^(?:in|during|within|over)$/.test(first)))) return true;
  if (after && HALF.test(said)) return true;
  let goesOn = !!after && !BEGINS.test(after) && !(asks && ASKING.test(after)) && !(NUMBER.test(last) && NUMBER.test(after.split(" ")[0]));
  // (anything may be said on a new line, or in quotation marks)
  if (!/[.,?!:;]/.test(MARKS.get(name)!) || NAMED.test(said)) goesOn &&= AFTER_NOUN.test(after);
  // 4.
  if (!last) return goesOn && /[.,?!:;]/.test(MARKS.get(name)!);
  // 2.
  if (goesOn && (MAY.has(last) || (ONES.has(last) && (period || (one && AFTER_NOUN.test(after)))))) return true;
  // 3.
  if (!noun || !(period || name === "comma")) return false;
  return (goesOn && (period ? AFTER_NOUN : ASKING).test(after)) || (period && (goesOn || !after) && /(?:^| )(?:(?:during|within|throughout|outside)(?: \S+){1,3}|(?:in|on|at|with|by) the best)$/.test(said));
}
/** Whether what was said last is a noun: with its "the" a word or two before, or on its own */
function nounBefore(before: string[]): boolean {
  let k = before.length;
  while (k > 0 && !LITTLE.has(before[k - 1]) && !NEEDS.has(before[k - 1]) && !/[,:;]$/.test(before[k - 1]) && !(k > 1 && /\wed$/.test(before[k - 1]))) k--;
  return k < before.length && before.length - k <= 2 && (k === 0 || NEEDS.has(before[k - 1]));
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
  let out = "", from = 0, was = 0; // (from: where the sentence being said begins; was: the one before it)
  const sentence = () => `${from ? "" : typed} ${out.slice(from)}`.trim();
  const over = () => { was = from; from = out.length; };
  const end = () => {
    if (!out.slice(from).trim() || !stop || ENDS.test(out)) return;
    out += english && ASKS.test(sentence()) ? "?" : stop;
    over();
  };
  for (let i = 0; i < w.length; ) {
    let name = english ? nameAt(w, i) : null, n = 1, open = false;
    if (name) {
      n = name.split(" ").length;
      let z = i + n, k = z;
      while (z < Math.min(w.length, i + 60) && !w[z].apart) z++;
      // (how the sentence after it ends, if that's said)
      while (k < z && !/^[.?!\n]/.test(MARKS.get(nameAt(w, k) ?? "") ?? "")) k++;
      const after = nameAt(w, i + n) && !w[i + n].apart ? "" : w.slice(i + n, Math.min(z, i + n + 9)).map((x) => x.text).join(" ").toLowerCase();
      // (its last words are enough)
      const before = (sentence().replace(/^.{9,}(?=.{200}$)/s, "… ") || /[”)]$/.exec(out)?.[0] || "").replace(/^[“(]+/, "").toLowerCase().replace(/\bcooling off$/, "cooling-off").split(/\s+/).filter(Boolean);
      if (isWord(name, before, after, nameAt(w, k) === "question mark")) { open = NEEDS.has(before.at(-1) ?? ""); name = null; }
    }
    const mark = name && MARKS.get(name)!;
    // (a pause, then a mark: that mark is what ends the sentence)
    if (w[i].apart && !open && (!mark || OPENS.test(mark))) end();
    if (!mark) {
      const text = w.slice(i, i + n).map((x) => x.text).join(" "), capital = (from > 0 || begins) && /^[(“]?$/.test(out.slice(from).trim());
      out += (out && !/[\s(“。]$/.test(out) ? " " : "") + (capital ? text.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : text);
      // (a service that writes the marks itself)
      if (w[i + n - 1].last && /[.?!…。？！।]["”)]*$/.test(text)) over();
    } else if (OPENS.test(mark)) out += (out && !/[\s(“]$/.test(out) ? " " : "") + mark;
    else {
      out = out.replace(/ +$/, "");
      // (a sentence's end and then its closing quote: the next begins after both)
      const closes = /[”)]/.test(mark) && !out.slice(from) && /[.?!…]$/.test(out || draft.trimEnd());
      if (/[.?!,:;]$/.test(out) && /[.?!,:;]/.test(mark)) out = out.slice(0, -1);
      // (“Yes!”, he said)
      if (/[,:;]/.test(mark) && !out.slice(from)) from = was;
      out += mark;
      if (closes) from = out.length;
      else if (/[.?!…\n]/.test(mark)) over();
    }
    i += n;
  }
  if (done && (from > 0 || out.trim().split(/\s+/).length > 3)) end();
  return out;
}
