// ci: web-artifacts.2 order=32 runner=bun
// What was spoken, written with its marks and its sentences (spoken.ts).
//   bun web/agents/test-spoken.mjs
import { SENTENCE_PAUSE, beginsAfter, written } from "./spoken.ts";
let n = 0, bad = 0;
const L = SENTENCE_PAUSE + 100;
const is = (said, want, { lang = "en-US", begins = true, done = true } = {}) => {
  n++;
  const p = (Array.isArray(said) ? said : [said]).map((x) => (typeof x === "string" ? { text: x, after: 0 } : { text: x[0], after: x[1] })), got = written(p, lang, begins, done);
  if (got !== want) { bad++; console.log(`FAIL ${JSON.stringify(said)}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
};
// marks that were said
is("hello comma world period how are you question mark", "Hello, world. How are you?");
is("this is great exclamation point", "This is great!");
is("this works full stop next one", "This works. Next one.");
is("three things colon apples semicolon pears", "Three things: apples; pears.");
is("first line new line second line", "First line\nSecond line.");
is("Dear Ann comma new paragraph thanks for the note period", "Dear Ann,\n\nThanks for the note.");
is("use it open paren carefully close paren please", "Use it (carefully) please.");
is("Period", ".", { begins: false });
is(["a first sentence", "period"], "A first sentence.");
is(["a first sentence", ["period", L]], "A first sentence.");
// words that only look like marks
is("the trial period ends on Friday", "The trial period ends on Friday.");
is("over a period of time it grows", "Over a period of time it grows.");
is("add a new line of text to the file", "Add a new line of text to the file.");
is("there is a comma missing in line two", "There is a comma missing in line two.");
// a long pause ends a sentence, a short one doesn't
is(["plot the data", ["then fit a line", L]], "Plot the data. Then fit a line.");
is(["plot the data", ["and then fit a line", 300]], "Plot the data and then fit a line.");
is(["plot the data comma", ["then fit a line", L]], "Plot the data, then fit a line.");
is(["can you plot the data", ["use a log scale", L]], "Can you plot the data? Use a log scale.");
is("what is the status of the run", "What is the status of the run?");
is("how do I end a sentence", "How do I end a sentence?");
is("when I refresh my browser I see the demo", "When I refresh my browser I see the demo.");
is("what I want is a period here", "What I want is a period here.");
// a few words stay as they are: they may go into a sentence that's typed
is("a sine wave", "a sine wave", { begins: false });
is("tell me", "Tell me");
// while it listens: no end put on what is still being said
is("plot the data and then", "Plot the data and then", { done: false });
// other languages: their own end, no English marks
is(["das ist ein guter Satz", ["und noch einer hier", L]], "Das ist ein guter Satz. Und noch einer hier.", { lang: "de-DE" });
is("la period de tiempo es larga", "La period de tiempo es larga.", { lang: "es-ES" });
is(["今日は晴れです", ["明日は雨です", L]], "今日は晴れです。明日は雨です。", { lang: "ja-JP" });
is([], "");
for (const [t, w] of [["", true], ["Plot", false], ["Done. ", true], ["one\n", true], ["He said “yes.”", true], ["a, ", false]]) { n++; if (beginsAfter(t) !== w) { bad++; console.log(`FAIL beginsAfter ${JSON.stringify(t)}`); } }
console.log(bad ? `spoken: ${bad} of ${n} FAILED` : `spoken: all ${n} passed`);
process.exit(bad ? 1 : 0);
