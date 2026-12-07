// ci: web-browser/board-unit.2 order=125 runner=bun
// Math in the notebook's Markdown (web/markdown.ts), against JupyterLab 4.6's rendering: math is taken out before the
// Markdown is read and put back after (audit B1305), so a formula's | * ] are its own, the Markdown's code and
// preformatted text keep their dollars, and the pairing is JupyterLab's.   bun web/test-markdown-math.mjs
import { render } from "./markdown.ts";

let checks = 0;
const fails = [];
const check = (ok, what, got) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(got)); };
// (the formulas of an output, in order: [tex, displayed])
const maths = (h) => [...h.matchAll(/<(span|div) class="math( display)?" data-tex="([^"]*)">/g)].map((m) => [m[3], !!m[2]]);
const has = (src, want, what, extra = () => true) => { const h = render(src); check(JSON.stringify(maths(h)) === JSON.stringify(want) && extra(h), what, h); };

// ---- the audit's P1s
has("A | B\n- | -\n$x|y$ | z", [["x|y", false]], "P1 1: a formula's | in a table cell is the formula's; the row's other cell kept", (h) => /<td>z<\/td>/.test(h));
has("A | B\n- | -\n$x\\|y$ | z", [["x\\|y", false]], "P1 1: \\| in a table cell's formula is a double bar");
has("$x$2$y$", [["x", false], ["y", false]], "P1 2: a digit between formulas is text", (h) => /<\/span>2<span/.test(h));
has("$$x\n\n$$\ny\n$$", [["y", true]], "P1 3: an unmatched $$ before a blank line stays text; the later equation is math", (h) => /<p>\$\$x<\/p>/.test(h));
has("*$a*b$*", [["a*b", false]], "P1 4: emphasis around a formula with * in it", (h) => /<em><span class="math"/.test(h));
has("[see $x \\in [a,b)$](#x)", [["x \\in [a,b)", false]], "P1 4: a link around a formula with brackets in it", (h) => /<a href="#x">see <span/.test(h));
has("$`$x$`", [], "P1 5: an unmatched $ before inline code stays text; the code keeps its dollars", (h) => /<p>\$<code>\$x\$<\/code><\/p>/.test(h));
has("<code>$x$</code>", [], "P1 6: HTML code's dollars are text", (h) => /<code>\$x\$<\/code>/.test(h));
has("<div><pre>a\n\nb</pre></div>", [], "P1 7: a <pre> in HTML keeps its blank line", (h) => h.includes("<pre>a\n\nb</pre>"));
check(render('<ol start="10000"><li>x</li></ol>').includes('<ol start="10000">'), "P1 8: an HTML list's start is kept", render('<ol start="10000"><li>x</li></ol>'));

// ---- the P2s the same change settles
has("$x+\ny$ and $z$", [["x+\ny", false], ["z", false]], "P2 9: a formula across a line break");
has("$ x $", [["x", false]], "P2 9: spaces just inside the dollars");
has("a $$x+\\$$$ after", [["x+\\$", true]], "P2 10: an escaped dollar in a displayed formula", (h) => / after<\/p>/.test(h));
has("Before \\\\(x\\\\) after", [["x", false]], "P2 11: \\\\( \\\\) delimiters");
has("Before \\\\[x\\\\] after", [["x", true]], "P2 11: \\\\[ \\\\] delimiters");
has("<p>$x$</p>", [["x", false]], "P2 12: a formula in an HTML paragraph");
has("$x_{\\verb|$|}$", [["x_{\\verb|$|}", false]], "P2 13: a dollar inside braces doesn't end the formula");

// ---- what stays as it was
has("$$\nx=1\n$$", [["x=1", true]], "a $$ block on its own lines: a displayed block", (h) => /^<div class="math display"/.test(h));
has("\\(a\\) and \\[b\\]", [["a", false], ["b", true]], "\\( \\) and \\[ \\] with one backslash");
has("\\begin{align}a&=b\\end{align}", [["\\begin{align}a&amp;=b\\end{align}", true]], "an environment is displayed");
has("```\n$x$\n```\n\n$y$", [["y", false]], "a fence's dollars are its own", (h) => h.includes("<code>$x$</code>"));
has("`$x$` and $y$", [["y", false]], "inline code's dollars are its own", (h) => h.includes("<code>$x$</code>"));
has("a ~~b~~ $c$", [["c", false]], "a tilde of the text is kept", (h) => h.includes("<del>b</del>"));
has('[t](u "$x$")', [], "a formula in a link's title is its text, not an element in an attribute", (h) => h.includes('title="$x$"'));
has("x 1 y", [], "the private-use marker characters already in a cell are kept as they were", (h) => h.includes("x 1 y"));
has("price \\$5 and \\$10", [], "escaped dollars are text", (h) => h.includes("price $5 and $10"));

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: math in the notebook's Markdown, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
