// ci: checks.2 order=62 runner=bun
// A "~" in Markdown (web/markdown.ts): ~~x~~ and ~x~ are struck through, addresses in a home folder are kept as written.
//   bun web/test-markdown-tilde.mjs
import { render } from "./markdown";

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
    ["**~/a** and **~/b**", "<strong>~/a</strong> and <strong>~/b</strong>"], ["`~/a` and ~/b, ~/c", "<code>~/a</code> and ~/b, ~/c"],
    ["[~/a](https://x.example/~u/) to ~/b", '<a href="https://x.example/~u/" target="_blank" rel="noopener noreferrer">~/a</a> to ~/b'],
  ]) ok(p(s, o) === want, `${JSON.stringify(s)}`, p(s, o));
}
// (many of them, in a time that grows with the text)
const t0 = performance.now(), long = "see ~/a, ~b~/c and ".repeat(5000);
ok(!render(long).includes("<del>") && performance.now() - t0 < 10000, "5,000 times in one paragraph", [performance.now() - t0]);
process.exit(bad ? 1 : 0);
