// ci: checks.2 order=62 runner=bun
// A "~" in Markdown (web/markdown.ts): ~~x~~ and ~x~ are struck through, addresses in a home folder are kept as written.
//   bun web/test-markdown-tilde.mjs
import { boardSvg } from "./board/svg";
import { Lexer } from "marked";
import { render } from "./markdown";
import { newLexer } from "./markdown-lexer";

let bad = 0;
const ok = (is, name, got) => { console.log(`${is ? "ok  " : "FAIL"} ${name}`, is ? "" : JSON.stringify(got)); if (!is) bad++; };
const p = (s, o) => render(s, o).trim().replace(/^<p>|<\/p>$/g, "");

for (const o of [{}, { texParens: true, html: false }]) {
  for (const s of [
    "May I move attic:~/app.log to lab:~/x.txt, or ~/old to ~/new?", "~/a ~/b ~/c", "~/a to ~/b~", "about ~5 GB in lab:~/x",
    "(~/a, ~/b)", "from ~/a\nto ~/b", "~/a/~b/ and ~/c", "~/", "~",
  ]) ok(p(s, o) === s, `as written: ${JSON.stringify(s)}`, p(s, o));
  for (const [s, want] of [
    ["~~gone~~ here", "<del>gone</del> here"], ["~gone~ here", "<del>gone</del> here"], ["~~/a~~ now /b", "<del>/a</del> now /b"],
    ["~~a~~/b", "<del>a</del>/b"], ["~/a is ~~old~~, ~/b *new*", "~/a is <del>old</del>, ~/b <em>new</em>"],
    ["**~/a** and **~/b**", "<strong>~/a</strong> and <strong>~/b</strong>"], ["~copy (~/a)~", "<del>copy (~/a)</del>"], ["~~copy ~/a to ~/b~~", "<del>copy ~/a to ~/b</del>"], ["~a~ ~/b ~c~", "<del>a</del> ~/b <del>c</del>"],
    ["`~/a` and ~/b, ~/c", "<code>~/a</code> and ~/b, ~/c"],
    ["[~/a](https://x.example/~u/) to ~/b", '<a href="https://x.example/~u/" target="_blank" rel="noopener noreferrer">~/a</a> to ~/b'],
  ]) ok(p(s, o) === want, `${JSON.stringify(s)}`, p(s, o));
}
// (many of them, in a time that grows with the text)
for (const one of ["see ~/a (~/b) ", "see ~/a, ~b~/c and ", "lab:~/a ", "**copy** (~/a) to (~/b) ", "~ok~ ", "~~*a* b~~ ", "~5 ", "a~ "]) {
  const ms = (n) => { const t = performance.now(), html = render(one.repeat(n)); return [performance.now() - t, html]; };
  ms(500);
  const [few] = ms(5000), [many, html] = ms(20000);
  ok(html.includes("<del>") === /~ok~|~~/.test(one) && many < Math.max(500, few * 10), `${JSON.stringify(one)} 20,000 times in one paragraph`, [few, many]);
}
{
  const ms = (n) => { const t = performance.now(), html = render(`see ${"~".repeat(n)} end`); return [performance.now() - t, html.includes("~".repeat(n))]; };
  ms(1000);
  const [few] = ms(20000), [many, there] = ms(80000);
  ok(there && many < Math.max(300, few * 10), "80,000 of them in a row", [few, many]);
}
// (without a home folder: as Marked reads it, whatever the text)
{
  let x = 7, differ = null;
  const next = (n) => (x = (x * 48271) % 2147483647) % n, bits = ["~", "~", "~~", "~~~", "a", "b ", " ", "*", "**", ".", "(", ")", "é", "😀", "\\", "`", "[a](b)", "<b>", "\n", "_"];
  for (let i = 0; i < 20000 && differ === null; i++) {
    const s = Array.from({ length: 2 + next(14) }, () => bits[next(bits.length)]).join(""), of = (l) => JSON.stringify(l.inlineTokens(s));
    const mine = newLexer({ gfm: true }), marked = new Lexer({ gfm: true });
    if (of(mine) !== of(marked)) differ = [s, of(mine), of(marked)];
  }
  ok(differ === null, "20,000 texts of ~ and other signs: as Marked reads them", differ);
}
// (a board's picture reads its text with the same lexer)
const { svg } = boardSvg({ nodes: [{ id: "n", text: "copy (~/a) to (~/b), ~gone~", w: 500 }] }), words = svg.replace(/<title>.*?<\/title>/gs, "").replace(/<[^>]*>/g, "");
ok(words.includes("copy (~/a) to (~/b), gone"), "a board as a picture", words.slice(-200));
process.exit(bad ? 1 : 0);
