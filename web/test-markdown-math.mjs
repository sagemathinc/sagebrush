// ci: checks.3 order=157 runner=bun
// Math in a Markdown cell (web/markdown.ts): a dollar sign written as a character reference (&#36;, &#x24;, &dollar;)
// is a delimiter too, as the browser shows it as "$" and JupyterLab's MathJax typesets it (#5538): in a run of text
// only (never across code or a link), its TeX the text as shown. \$, prices, code and an escaped "&" stay text, as
// with a plain "$", and math written with "$" itself is unchanged, its TeX and source as written.
//   bun web/test-markdown-math.mjs
import { render } from "./markdown.ts";

let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
// (a dollar's reference as the browser shows it: the source shown until KaTeX typesets it keeps the reference)
const html = (s) => render(s, { remote: false }).trim().replace(/&(?:#0*36|#[xX]0*24|dollar);/g, "$");
const exact = (src, want) => { const got = render(src, { remote: false }).trim(); check(got === want, `${JSON.stringify(src)}: ${got} (want ${want})`); };
const is = (src, want) => { const got = html(src); check(got === want, `${JSON.stringify(src)}: ${got} (want ${want})`); };
const has = (src, want) => { const got = html(src); check(got.includes(want), `${JSON.stringify(src)}: ${got} (want it to have ${want})`); };
const span = (tex, shown) => `<span class="math" data-tex="${tex}">${shown}</span>`;

// the issue: each way of writing the dollar, as a plain "$" is
is("$x$", `<p>${span("x", "$x$")}</p>`);
for (const d of ["&#36;", "&#x24;", "&#X24;", "&#036;", "&#x0024;", "&dollar;"]) {
  // (as text: marked writes a numeric reference's "$", and leaves &dollar; for the browser)
  const t = "$";
  is(`${d}x${d}`, `<p>${span("x", "$x$")}</p>`);
  is(`a ${d}x^2${d} b`, `<p>a ${span("x^2", "$x^2$")} b</p>`);
  // display math, inline and as a block
  has(`a ${d}${d}x${d}${d} b`, `<span class="math display" data-tex="x">$$x$$</span> b</p>`);
  is(`${d}${d}\nx\n${d}${d}\n`, `<p><span class="math display" data-tex="x">$$\nx\n$$</span></p>`);
  // the same rules as "$": a price, a space just inside, a digit right after, inside code
  is(`${d}5 and ${d}6`, `<p>${t}5 and ${t}6</p>`);
  is(`${d} x${d}`, `<p>${t} x${t}</p>`);
  is(`${d}x${d}5`, `<p>${t}x${t}5</p>`);
  is("`" + d + "x" + d + "`", `<p><code>${d.replace("&", "&amp;")}x${d.replace("&", "&amp;")}</code></p>`);
}
// one written each way
is("&#36;x$ and $y&#x24;", `<p>${span("x", "$x$")} and ${span("y", "$y$")}</p>`);
// no dollar inside a $...$: "&#36;a $ b&#36;" pairs none, as "$a $ b$" doesn't
is("&#36;a $ b&#36;", "<p>$a $ b$</p>");
is("$a $ b$", "<p>$a $ b$</p>");
// the TeX of math delimited by a reference is the text as shown (review of #8731, 3)
is("&#36;x &lt; y&#36;", `<p>${span("x &lt; y", "$x &lt; y$")}</p>`);
is("&#36;&#36;x &lt; y &amp; z&#36;&#36;", `<p><span class="math display" data-tex="x &lt; y &amp; z">$$x &lt; y &amp; z$$</span></p>`);
// math written with "$": a reference inside is TeX source as written, as before (review of #8731, 1, 5)
exact("$\\verb|&dollar;|$", `<p>${span("\\verb|&amp;dollar;|", "$\\verb|&amp;dollar;|$")}</p>`);
exact("$a &#36; b$", `<p>${span("a &amp;#36; b", "$a &amp;#36; b$")}</p>`);
exact("$$x % &dollar;&dollar;\n+y$$", `<div class="math display" data-tex="x % &amp;dollar;&amp;dollar;\n+y">$$x % &amp;dollar;&amp;dollar;\n+y$$</div>`);
exact("\\(\\text{\\&dollar;}\\)", `<p>${span("\\text{\\&amp;dollar;}", "\\(\\text{\\&amp;dollar;}\\)")}</p>`);
// never across code or a link: a "$" that pairs with nothing stays text (review of #8731, 2)
exact("Pay $5. Type `&#36;` for a dollar sign.", "<p>Pay $5. Type <code>&amp;#36;</code> for a dollar sign.</p>");
exact("Pay $5. [Notes](#&dollar;)", '<p>Pay $5. <a href="#&amp;dollar;">Notes</a></p>');
exact("&#36;a `b&#36;` c", "<p>$a <code>b&amp;#36;</code> c</p>");
// two references that pair with nothing: text, with no line break (review of #8731, 4)
exact("x&dollar;&dollar;", "<p>x&dollar;&dollar;</p>");
// inside emphasis, a heading, a list and a table cell, as in any text
is("**&#36;x&#36;**", `<p><strong>${span("x", "$x$")}</strong></p>`);
is("# &#36;x&#36;", `<h1>${span("x", "$x$")}</h1>`);
is("- &#36;x&#36;\n- b", `<ul>\n<li>${span("x", "$x$")}</li>\n<li>b</li>\n</ul>`);
has("| a |\n|---|\n| &#36;x&#36; |", `<td>${span("x", "$x$")}</td>`);
// not references to a dollar: an escaped "&", "&amp;#36;", another number, no semicolon
is("\\&#36;x&#36;", "<p>&amp;#36;x$</p>");
is("&amp;#36;x&amp;#36;", "<p>&amp;#36;x&amp;#36;</p>");
is("&#37;x&#37;", "<p>%x%</p>");
is("&#36x&#36", "<p>&amp;#36x&amp;#36</p>");
// unchanged: \$ is a dollar, fenced code is code, \( \) and \[ \] still math
is("\\$x\\$", "<p>$x$</p>");
is("```\n&#36;x&#36;\n```", `<pre class="code"><code>&amp;#36;x&amp;#36;</code></pre>`);
is("\\(x\\) and \\[y\\]", `<p>${span("x", "\\(x\\)")} and <span class="math display" data-tex="y">\\[y\\]</span></p>`);

if (fails.length) {
  console.error(fails.join("\n"));
  console.error(`markdown math: ${fails.length} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`markdown math: ${checks} checks passed`);
