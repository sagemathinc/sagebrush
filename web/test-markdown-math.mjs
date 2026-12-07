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
// (the blank line written as a line break of its own, &#10;, which the page reads as the same blank line)
has("<div><pre>a\n\nb</pre></div>", [], "P1 7: a <pre> in HTML keeps its blank line", (h) => h.includes("<pre>a\n&#10;b</pre></div>"));
check(render('<ol start="10000"><li>x</li></ol>').includes('<ol start="10000">'), "P1 8: an HTML list's start is kept", render('<ol start="10000"><li>x</li></ol>'));
{
  const h = render('<ol start="2147483647"><li>x</li><li value="-2147483648">y</li><li value="2147483648">z</li></ol>');
  check(h.includes('start="2147483647"') && h.includes('value="-2147483648"') && !h.includes('value="2147483648"'), "P1 8: list numbers to a 32-bit integer's bounds, and no further", h);
}

// ---- the P2s the same change settles
has("$x+\ny$ and $z$", [["x+\ny", false], ["z", false]], "P2 9: a formula across a line break");
has("$ x $", [["x", false]], "P2 9: spaces just inside the dollars");
has("a $$x+\\$$$ after", [["x+\\$", true]], "P2 10: an escaped dollar in a displayed formula", (h) => / after<\/p>/.test(h));
has("Before \\\\(x\\\\) after", [["x", false]], "P2 11: \\\\( \\\\) delimiters");
has("Before \\\\[x\\\\] after", [["x", true]], "P2 11: \\\\[ \\\\] delimiters");
has("<p>$x$</p>", [["x", false]], "P2 12: a formula in an HTML paragraph");
has("$x_{\\verb|$|}$", [["x_{\\verb|$|}", false]], "P2 13: a dollar inside braces doesn't end the formula");

// ---- the review's round 1 (Codex, a8c74a88): each as master renders it
const lit = (src, want, what) => { const h = render(src); check(!/class="math/.test(h) && h.includes(want), what, h); };
lit("`<pre>x</pre>`", "<code>&lt;pre&gt;x&lt;/pre&gt;</code>", "R1 1: HTML in inline code stays text");
lit("```html\n<pre>x</pre>\n```", "&lt;pre&gt;x&lt;/pre&gt;</code></pre>", "R1 1: HTML in a fence stays text");
lit("> <pre>a\n>\n> b</pre>", "<blockquote>\n<pre>a\n\nb</pre></blockquote>", "R1 2: a <pre> in a quote: no quote markers in it");
check(render("<pre>a\nb</pre>") === "<pre>a\nb</pre>", "R1 2: a <pre> alone: no paragraphs around it", render("<pre>a\nb</pre>"));
has("   ```text\n   $5\n   ```\n$x$", [["x", false]], "R1 3: an indented fence's dollar stays in it", (h) => h.includes("<code data-lang=\"text\">$5</code>"));
has("`a $5\nb` and $x$", [["x", false]], "R1 3: a code span across a line keeps its dollar");
has("<code>$5</code> and $x$", [["x", false]], "R1 3: HTML code keeps its dollar");
has("`\\(` and $x$", [["x", false]], "R1 4: \\( in code is no delimiter", (h) => h.includes("<code>\\(</code>"));
has("```\n\\begin{align}\n```\n$x$", [["x", false]], "R1 4: \\begin in a fence is no delimiter");
{
  // (a highlighter that wraps each digit, as Python's numbers are: a marker in the code would be split by it)
  const highlight = (c) => c.replace(/[&<>]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[x]).replace(/\d/g, (d) => `<b>${d}</b>`);
  const h = render("```\n\\(x\\)\n```", { highlight });
  check(h.includes("<code>\\(x\\)</code>") && !/[\uE000-\uF8FF]/.test(h), "R1 5: a fence's \\(x\\) stays its text, highlighted, no marker in it", h);
}
has('[price](#item "$5") and $x$', [["x", false]], "R1 6: a link title's dollar is the title's", (h) => h.includes('title="$5">price</a>'));
has('<a href="#i" title="$5">p</a> and $x$', [["x", false]], "R1 6: an HTML attribute's dollar is the attribute's", (h) => h.includes('title="$5"'));
has("![cost $5](x.png) and $x$", [["x", false]], "R1 6: an image's alt keeps its dollar");
{
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const h = render("![photo](attachment:figure-$x$.png)", { attachments: { "figure-$x$.png": { "image/png": png } } });
  check(/<img src="data:image\/png;base64,/.test(h) && !/class="math/.test(h), "R1 7: an attachment named with $...$ is found", h);
}
has("[see][eq-$x$]\n\n[eq-$x$]: #ok", [], "R1 8: a reference label with $...$ still resolves", (h) => h.includes('<a href="#ok">see</a>'));
has("> $$\n> x=1\n> $$", [["x=1", true]], "R1 9: a quoted displayed formula: the quote's > not in its TeX");
has("intro\n$$x$$\nafter", [["x", true]], "R1 10: a $$ line between lines: its own block, as before", (h) => h === '<p>intro</p>\n<div class="math display" data-tex="x">$$x$$</div>\n<p>after</p>\n');
has("$\\text{<pre>x</pre>}$", [["\\text{&lt;pre&gt;x&lt;/pre&gt;}", false]], "R1 12: HTML in a formula is the formula's");
has("$\\text{\uE000}$", [["\\text{\uE000}", false]], "R1 12: a private-use character in a formula is the formula's");
has('<abbr title="&#57344;0&#57345;">Title</abbr> $x$', [["x", false]], "R1 13: a tooltip's character references are kept", (h) => h.includes('title="\uE0000\uE001"'));
has("$a_{b$ then **$$y$$**\n\nz", [["a_{b", false], ["y", true]], "R1 14: after a formula left open, the next one is found");
has("a*$x*y$*b", [["x*y", false]], "R1 15: asterisks either side of a formula stay text, as JupyterLab's", (h) => h.includes("a*<span") && !h.includes("<em>"));

// ---- the review's final round (Codex, b96fb22a): each as master renders it
has("$x<y$ and $z>w$", [["x&lt;y", false], ["z&gt;w", false]], "R2 1: two inequalities are two formulas, not a tag");
has("``a ` $5`` and $x$", [["x", false]], "R2 2: a code span with a shorter backtick run in it keeps its dollar", (h) => h.includes("<code>a ` $5</code>"));
has("| Head |\n| --- |\n$$x$$", [["x", true]], "R2 3: a displayed formula on a table's row stays in the table", (h) => /<td><span class="math display"/.test(h));
has("> $$\n> x\n> >0\n> $$", [["x\n&gt;0", true]], "R2 4: a quoted formula keeps its own >, only the quote's are taken off");
has('[price](#item "first\n$5") and $x$', [["x", false]], "R2 5: a link title across a line keeps its dollar", (h) => h.includes('title="first\n$5">price</a>'));
has("\\![see $x$](#item)", [["x", false]], "R2 6: an escaped ! is no image: the link's formula is typeset", (h) => h.includes('!<a href="#item">see <span'));
has("intro\n $$x$$\nafter", [["x", true]], "R2 7: an indented $$ line is a block of its own, as before", (h) => h === '<p>intro</p>\n<div class="math display" data-tex="x">$$x$$</div>\n<p>after</p>\n');
// (as the page shows it: &#10; is the line break it stands for)
check(render("<pre>a\n \nb</pre>").replace(/&#10;/g, "\n") === "<pre>a\n \nb</pre>", "R2 8: a <pre>'s line of spaces keeps its spaces", render("<pre>a\n \nb</pre>"));
{
  let every = ""; for (let n = 0xe000; n <= 0xf8ff; n++) every += String.fromCharCode(n);
  const h = render("$x$ @undefined0undefined@ " + every);
  check(maths(h).length === 1 && h.includes("@undefined0undefined@"), "R2 9: a cell using every private-use character: one formula, its text kept", h.slice(0, 200));
}

// ---- the narrow check of the final round (Codex, a16c822e): each as master renders it
has("<mailto:?subject=$5> and $x$", [["x", false]], "N 1: an autolink keeps its dollar; the next formula is typeset", (h) => h.includes('<a href="mailto:?subject=$5">'));
has("\\\\![cost $5](pic.png) and $x$", [["x", false]], "N 2: an image after an escaped backslash keeps its alt (written as text here: no such image)", (h) => h.startsWith("<p>\\cost $5 and "));
has("- item\n  $$x$$\n  after", [["x", true]], "N 3: an indented displayed formula in a list item stays in it", (h) => /^<ul>\n<li>item[\s\S]*\$\$x\$\$[\s\S]*after<\/li>\n<\/ul>\n$/.test(h));
has("- a\n\n  $$x$$\n\n  b", [["x", true]], "N 3: after a blank line too, as a block in the item", (h) => /<li>[\s\S]*<div class="math display"[\s\S]*<p>b<\/p>\n<\/li>/.test(h));
has("left | right\n$$x$$\nafter", [["x", true]], "N 4: a | in prose is no table: the displayed formula is a block of its own", (h) => h === '<p>left | right</p>\n<div class="math display" data-tex="x">$$x$$</div>\n<p>after</p>\n');
has("# ``one `\n$x$\n# two ``", [["x", false]], "N 5: backticks in two headings are no code span", (h) => /<h1>``one `<\/h1>\n<p><span class="math"/.test(h));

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
