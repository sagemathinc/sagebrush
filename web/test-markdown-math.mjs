// ci: checks.3 order=157 runner=bun
// Math in a Markdown cell (web/markdown.ts): a dollar sign written as a character reference (&#36;, &#x24;, &dollar;)
// is a delimiter too, as the browser shows it as "$" and JupyterLab's MathJax typesets it (#5538); \$, prices, code
// and an escaped "&" stay text, as with a plain "$".   bun web/test-markdown-math.mjs
import { render } from "./markdown.ts";

let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const html = (s) => render(s, { remote: false }).trim();
const is = (src, want) => { const got = html(src); check(got === want, `${JSON.stringify(src)}: ${got} (want ${want})`); };
const has = (src, want) => { const got = html(src); check(got.includes(want), `${JSON.stringify(src)}: ${got} (want it to have ${want})`); };
const span = (tex, shown) => `<span class="math" data-tex="${tex}">${shown}</span>`;

// the issue: each way of writing the dollar, as a plain "$" is
is("$x$", `<p>${span("x", "$x$")}</p>`);
for (const d of ["&#36;", "&#x24;", "&#X24;", "&#036;", "&#x0024;", "&dollar;"]) {
  // (as text: marked writes a numeric reference's "$", and leaves &dollar; for the browser)
  const t = d === "&dollar;" ? d : "$";
  is(`${d}x${d}`, `<p>${span("x", "$x$")}</p>`);
  is(`a ${d}x^2${d} b`, `<p>a ${span("x^2", "$x^2$")} b</p>`);
  // display math, inline and as a block
  has(`a ${d}${d}x${d}${d} b`, `<span class="math display" data-tex="x">$$x$$</span> b</p>`);
  is(`${d}${d}\nx\n${d}${d}\n`, `<div class="math display" data-tex="x">$$\nx\n$$</div>`);
  // the same rules as "$": a price, a space just inside, a digit right after, inside code
  is(`${d}5 and ${d}6`, `<p>${t}5 and ${t}6</p>`);
  is(`${d} x${d}`, `<p>${t} x${t}</p>`);
  is(`${d}x${d}5`, `<p>${t}x${t}5</p>`);
  is("`" + d + "x" + d + "`", `<p><code>${d.replace("&", "&amp;")}x${d.replace("&", "&amp;")}</code></p>`);
}
// one written each way
is("&#36;x$ and $y&#x24;", `<p>${span("x", "$x$")} and ${span("y", "$y$")}</p>`);
// no dollar inside a $...$, written either way: "$a &#36; b$" pairs no dollars, as "$a $ b$" doesn't
is("$a &#36; b$", "<p>$a $ b$</p>");
is("$a $ b$", "<p>$a $ b$</p>");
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
