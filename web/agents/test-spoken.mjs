// ci: web-artifacts.2 order=32 runner=bun
// What was spoken, written with its marks and its sentences (spoken.ts).
//   bun web/agents/test-spoken.mjs
import { readFileSync } from "node:fs";
import { SENTENCE_PAUSE, beginsAfter, written } from "./spoken.ts";
let n = 0, bad = 0;
const L = SENTENCE_PAUSE + 100;
const is = (said, want, { lang = "en-US", draft = "", done = true } = {}) => {
  n++;
  const p = (Array.isArray(said) ? said : [said]).map((x) => (typeof x === "string" ? { text: x, after: 0 } : { text: x[0], after: x[1] })), got = written(p, lang, draft, done);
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
is("Period", ".", { draft: "Plot" });
is(["a first sentence", "period"], "A first sentence.");
is(["a first sentence", ["period", L]], "A first sentence.");
// words that only look like marks
is("the trial period ends on Friday", "The trial period ends on Friday.");
is("over a period of time it grows", "Over a period of time it grows.");
is("add a new line of text to the file", "Add a new line of text to the file.");
is("there is a comma missing in line two", "There is a comma missing in line two.");
is("the question mark is missing", "The question mark is missing.");
is("question mark is missing", "Question mark is missing.");
is("add a missing comma to the first line", "Add a missing comma to the first line.");
is("say period to end a sentence", "Say period to end a sentence.");
is("make it a comma separated list", "Make it a comma separated list.");
is("save it comma separated", "Save it comma separated.");
is("this comma is in the wrong place", "This comma is in the wrong place.");
is("during this period nothing changed", "During this period nothing changed.");
is("her comma is missing", "Her comma is missing.");
is("the sine has period two pi", "The sine has period two pi.");
is("the exam period should be quiet", "The exam period should be quiet.");
is("the semi colon is missing", "The semi colon is missing.");
is("there is an open quote missing", "There is an open quote missing.");
is("replace this comma with a period", "Replace this comma with a period.");
is("calculate the rotation period in seconds", "Calculate the rotation period in seconds.");
is("how long is the average waiting period for a refund", "How long is the average waiting period for a refund?");
is("remember that period of my life", "Remember that period of my life.");
is("the Oxford comma is optional here", "The Oxford comma is optional here.");
// marks, whatever ordinary word is by them
is("we are ready period is everyone here question mark", "We are ready. Is everyone here?");
is("we are ready period is Python installed question mark", "We are ready. Is Python installed?");
is("if you see this comma let me know period", "If you see this, let me know.");
is("close the door period when you are done lock it", "Close the door. When you are done lock it.");
is("the exam is over period in June we travel", "The exam is over. In June we travel.");
is("that takes too long period of course we can wait", "That takes too long. Of course we can wait.");
is("I told her comma and she agreed", "I told her, and she agreed.");
is("as I said comma it works", "As I said, it works.");
is("no comma I meant the other one", "No, I meant the other one.");
is("we do it all the time period it works", "We do it all the time. It works.");
is("what did you say question mark", "What did you say?");
is("what are you waiting for question mark", "What are you waiting for?");
is("is it the last question mark", "Is it the last?");
is("what is this question mark", "What is this?");
is("one comma two comma three", "One, two, three");
is("I can do that new line please send the details period", "I can do that\nPlease send the details.");
is("I can do that new paragraph please send the details period", "I can do that\n\nPlease send the details.");
is("the file is ready period can Python read it comma or should I convert it question mark", "The file is ready. Can Python read it, or should I convert it?");
is(["I sent it to her", ["period then we left period", L]], "I sent it to her. Then we left.");
is("open quote yes exclamation mark close quote comma he said period", "“Yes!”, he said.");
// where the service cut it says nothing: not in a noun, not in a mark's name; a long pause does part a name
is(["the trial", "period ends on Friday"], "The trial period ends on Friday.");
is("period ends on Friday", "period ends on Friday.", { draft: "The trial" });
is("and then period", "and then.", { draft: "The trial" });
is(["first line new", "line second line"], "First line\nSecond line.");
is(["is it ready question", "mark"], "Is it ready?");
is(["one dot", "dot", "dot two"], "One… Two.");
is(["the first line is new", ["line two is old", L]], "The first line is new. Line two is old.");
// quotation marks and a sentence's end
is("open quote hello period close quote then we left period", "“Hello.” Then we left.");
is(["hello world", ["open quote here we go period close quote", L]], "Hello world. “Here we go.”");
is("close quote then we left period", "” Then we left.", { draft: "He said “hello." });
is(["open quote here we go", ["close quote", L]], "“Here we go”");
// a question or not by all of its sentence, what's typed of it too
is("what is going on here", "what is going on here.", { draft: "I know" });
is("plot the data for me", "plot the data for me?", { draft: "Can you" });
is("plot the data for me", "Plot the data for me.", { draft: "Can you?" });
is("plot the data for me", "plot the data for me?", { draft: "It works. Can you " });
// line breaks at the end stay
is("first line new line", "First line\n");
is("first line new paragraph", "First line\n\n");
// a service that writes marks itself
is(["hello world.", ["here we go period", L]], "Hello world. Here we go.");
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
is("a sine wave", "a sine wave", { draft: "Plot" });
is("tell me", "Tell me");
// while it listens: no end put on what is still being said
is("plot the data and then", "Plot the data and then", { done: false });
// other languages: their own end, no English marks
is(["das ist ein guter Satz", ["und noch einer hier", L]], "Das ist ein guter Satz. Und noch einer hier.", { lang: "de-DE" });
is("la period de tiempo es larga", "La period de tiempo es larga.", { lang: "es-ES" });
is(["今日は晴れです", ["明日は雨です", L]], "今日は晴れです。明日は雨です。", { lang: "ja-JP" });
is([], "");
// ordinary dictated sentences: a mark's name as a word, as the mark ("/": where the service cut, "//": after a long pause)
const lines = readFileSync(new URL("./test-spoken.txt", import.meta.url), "utf8").split("\n").filter((l) => l && !l.startsWith("# "));
for (const l of lines) {
  const [said, want] = l.split(" => "), parts = said.split(/ (\/\/?) /);
  is(parts.flatMap((x, i) => (i % 2 ? [] : [[x, parts[i - 1] === "//" ? L : 0]])), want.replaceAll("\\n", "\n"));
}
if (lines.length < 250) { bad++; console.log(`FAIL only ${lines.length} sentences read`); }
for (const [t, w] of [["", true], ["Plot", false], ["Done. ", true], ["one\n", true], ["He said “yes.”", true], ["a, ", false]]) { n++; if (beginsAfter(t) !== w) { bad++; console.log(`FAIL beginsAfter ${JSON.stringify(t)}`); } }
console.log(bad ? `spoken: ${bad} of ${n} FAILED` : `spoken: all ${n} passed`);
process.exit(bad ? 1 : 0);
