// What was spoken, as one writes it (dictation.ts). The browsers' speech services give words without punctuation: here a
// spoken mark ("comma", "new line") becomes that mark, a long pause ends the sentence, and a sentence begins with a
// capital. Words that only look like a mark ("a long period", "period of time") stay words.

/** One stretch of speech, as the service gave it. `after`: how long the person had paused before it, in ms. */
export type Phrase = { text: string; after: number };

/** a pause this long ends the sentence (counted from when the service said the last phrase was over, itself about a second
 *  after the last word) */
export const SENTENCE_PAUSE = 1200;

// (the mark, and whether it closes up with the word before, the word after)
const MARKS: [RegExp, string][] = [
  [/^(?:period|full stop)$/, "."], [/^comma$/, ","], [/^question mark$/, "?"], [/^exclamation (?:mark|point)$/, "!"], [/^colon$/, ":"], [/^(?:semicolon|semi colon)$/, ";"],
  [/^new line$|^newline$/, "\n"], [/^new paragraph$/, "\n\n"], [/^(?:open|left) (?:paren|parenthesis|bracket)$/, "("], [/^(?:close|right) (?:paren|parenthesis|bracket)$/, ")"],
  [/^open quotes?$/, "“"], [/^(?:close|end) quotes?$/, "”"], [/^ellipsis$|^dot dot dot$/, "…"],
];
const LONGEST = 3;
/** a word before a mark's name that makes it a plain word ("a comma", "the trial period") */
const PLAIN_BEFORE = /^(?:a|an|the|this|that|these|those|my|your|our|his|her|its|their|each|every|any|no|one|same|another|of|in|for|per|long|short|time|trial|grace|waiting|first|second|third|last|next|whole|entire|missing|word|say|saying|said|typed?|with|without|put|add|insert)$/i;
const ENDS = /[.?!…:;,。？！।]["”)]*$/;

/** a sentence that is plainly a question: a verb first, or a question word and then a verb */
const VERB = "(?:is|are|was|were|am|do|does|did|can|could|will|would|should|shall|has|have|had|may|might|isn't|aren't|wasn't|don't|doesn't|didn't|can't|couldn't|won't|wouldn't|shouldn't)";
const ASKS = new RegExp(`^(?:(?:so|and|but|ok|okay|well|also|hey|hi),? )?(?:(?:what|why|how|where|who|when|which(?: \\w+)?|what \\w+|how (?:many|much|long|often) ?\\w*|what's|who's|where's|how's)(?: ${VERB}\\b|(?<='s) )|${VERB} (?:i|you|we|they|he|she|it|there|this|that|these|those|the|my|your|our|any|anyone|someone)\\b)`, "i");

type Tok = { word: string } | { mark: string };
function tokens(text: string, english: boolean): Tok[] {
  const w = text.split(/\s+/).filter(Boolean), out: Tok[] = [];
  for (let i = 0; i < w.length; ) {
    let n = 0;
    if (english) for (let k = Math.min(LONGEST, w.length - i); k > 0 && !n; k--) {
      const said = w.slice(i, i + k).join(" ").toLowerCase(), m = MARKS.find(([r]) => r.test(said));
      if (!m) continue;
      const before = out.at(-1);
      // (one word that is also a plain word, in a sentence that uses it so)
      if (k === 1 && ((before && "word" in before && PLAIN_BEFORE.test(before.word)) || (/^(?:period|colon)$/.test(said) && /^(?:of|in|between|from|where|when|was|is)$/i.test(w[i + 1] ?? "")))) continue;
      if (k > 1 && said.startsWith("new ") && before && "word" in before && /^(?:a|the|this|each|every)$/i.test(before.word)) continue;
      out.push({ mark: m[1] }); n = k;
    }
    if (!n) { out.push({ word: w[i] }); n = 1; }
    i += n;
  }
  return out;
}

const stopOf = (lang: string) => (/^(?:ja|zh|yue)\b/i.test(lang) ? "。" : /^(?:hi|bn|mr|ne)\b/i.test(lang) ? "।" : /^(?:th|lo|my|km)\b/i.test(lang) ? "" : ".");
/** Whether a sentence begins after this text. */
export const beginsAfter = (text: string) => !text.trim() || /\n\s*$/.test(text) || /[.?!…。？！।]["”)]*\s*$/.test(text);
/** The phrases as text. `begins`: a sentence begins with them (what they're put after is over). `done`: the person has stopped, so the last sentence is over too (a word or two stay as they are:
 *  they may go into a sentence that's typed). */
export function written(phrases: Phrase[], lang: string, begins: boolean, done: boolean): string {
  const english = /^en\b/i.test(lang), stop = stopOf(lang);
  let out = "", from = 0; // (from: where the sentence being said begins)
  const end = () => {
    const s = out.slice(from).trim();
    if (!s || !stop || ENDS.test(out)) return;
    out += english && ASKS.test(s) ? "?" : stop;
    from = out.length;
  };
  for (const [i, p] of phrases.entries()) {
    const toks = tokens(p.text, english);
    // (a pause, then a mark: that mark is what ends it)
    if (i && p.after >= SENTENCE_PAUSE && toks.length && !("mark" in toks[0])) end();
    for (const t of toks) {
      if ("mark" in t) {
        if (/^\n/.test(t.mark)) { out = out.replace(/ +$/, "") + t.mark; from = out.length; }
        else if (/[(“]/.test(t.mark)) out += (out && !/\s$/.test(out) ? " " : "") + t.mark;
        else { out = out.replace(/ +$/, ""); if (/[.?!,:;]$/.test(out) && /[.?!,:;]/.test(t.mark)) out = out.slice(0, -1); out += t.mark; if (/[.?!…]/.test(t.mark)) from = out.length; }
        continue;
      }
      const first = /^[(“]?$/.test(out.slice(from).trim());
      const word = first && (from > 0 || begins) ? t.word.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : t.word;
      out += (out && !/[\s(“]$/.test(out) && !/[。]$/.test(out) ? " " : "") + word;
    }
  }
  if (done && (from > 0 || out.trim().split(/\s+/).length > 3)) end();
  return out;
}
