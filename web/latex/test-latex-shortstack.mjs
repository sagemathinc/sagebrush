// ci: checks.3 order=96 runner=bun chrome env=LATEX_CLI_PNG=1
// One article, pdflatex (TeX Live 2025), mutool draw -F stext.
// Compare positions within the preview, independent of the browser's fonts and scale.
//   bun web/latex/test-latex-shortstack.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import * as tables from "./engine/tables.mjs";
import { setKatex, installTables } from "./engine/render.mjs";
import { PAGE_CSS } from "./style.ts";

installTables(tables);
setKatex(katex.renderToString, katex.__renderToHTMLTree);
const src = String.raw`\documentclass{article}
\pagestyle{empty}
\begin{document}
\begin{tabular}{rl}
{\shortstack{Copper\\Cu}} & Peer \\
Next & Row
\end{tabular}

Before \shortstack[l]{\bfseries Silver\\Ag} and \shortstack[r]{Gold\\$x$} After

Step \shortstack{North\\N} and \shortstack[c]{South\\*[3pt]S} Done
\end{document}
`;
const result = new Engine({}).update(src, {});
const html = result.chunks.join("");
assert.deepEqual(result.problems, []);
assert.equal(html.match(/<tr>/g)?.length, 2);
assert.equal(html.match(/<td /g)?.length, 4);
assert.doesNotMatch(html, /\\shortstack|\[(?:[lrc]|3pt)\]/);
assert.match(html, /<span class="b">Silver<\/span>/); // Ag was in the regular face
assert.doesNotMatch(html, /<span class="b">Ag/);
assert.match(html, /<mi>x<\/mi>/);

// The surrounding size applies once. makecell and thead retain middle alignment.
const styled = new Engine().update(String.raw`\documentclass{article}\usepackage{makecell}
\begin{document}\large \shortstack{Red\\[2pt]Blue} \makecell*[l]{A\tabularnewline B} \thead{X\\Y}\end{document}`);
assert.deepEqual(styled.problems, []);
const box = styled.chunks.join("");
assert.match(box, /margin-bottom:2.00pt/);
assert.doesNotMatch(box, /sz-large[^>]*>Red|sz-large[^>]*>Blue/);
assert.equal(box.match(/vertical-align:middle/g)?.length, 2);

const browser = process.env.CHROME || Bun.which("google-chrome") || Bun.which("chromium") || Bun.which("chromium-browser");
if (!browser) {
  assert.notEqual(process.env.LATEX_CLI_PNG, "1", "Chromium required");
  console.log("ok: shortstack markup (layout skipped, no Chromium)");
  process.exit(0);
}
const dir = mkdtempSync(join(tmpdir(), "shortstack-"));
try {
  const file = join(dir, "row.html");
  writeFileSync(file, `<!doctype html><style>${PAGE_CSS}</style>
<link rel="stylesheet" href="${import.meta.resolve("katex/dist/katex.min.css")}">
<div class="tex-page"><div class="page">${html}</div></div>
<pre id="out"></pre><script>
const words = {}, walker = document.createTreeWalker(document.querySelector(".page"), NodeFilter.SHOW_TEXT);
for (let n; (n = walker.nextNode());) {
  if (!n.data.trim() || n.parentElement.closest("math")) continue;
  const range = document.createRange();
  range.setStart(n, n.data.length - n.data.trimStart().length);
  range.setEnd(n, n.data.trimEnd().length);
  words[n.data.trim()] = range.getBoundingClientRect();
}
document.querySelector("#out").textContent = JSON.stringify(words);
</script>`);
  const dom = execFileSync(browser, ["--headless", "--no-sandbox", "--disable-gpu", "--dump-dom", pathToFileURL(file).href],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 });
  const words = JSON.parse(/<pre id="out">([^<]+)<\/pre>/.exec(dom)[1]);
  const { Copper, Cu, Peer, Next, Row, Before, Silver, Ag, Gold, x, After, North, N, South, S } = words;
  console.log("Cu/Peer, North/South", Cu.top, Peer.top, North.top, South.top);
  const near = (a, b) => Math.abs(a - b) < 1;
  // PDF centers 170.615 / 170.612, baselines 131.610, 143.344 (Cu and Peer), then 155.299.
  assert.ok(Copper.top < Cu.top && near(Copper.x + Copper.width / 2, Cu.x + Cu.width / 2), "centered inside a right column");
  assert.ok(near(Cu.top, Peer.top) && Copper.right < Peer.left, "Peer beside the lower line");
  assert.ok(Next.top > Cu.top && near(Next.top, Row.top) && near(Copper.right, Next.right) && near(Peer.left, Row.left), "next outer row");
  // PDF left edges 179.873, right edges 252.096, baseline 176.597 across the surrounding text.
  assert.ok(Silver.top < Ag.top && near(Silver.left, Ag.left), "flush left");
  assert.ok(Gold.top < x.top && near(Gold.right, x.right), "flush right with math");
  assert.ok(near(Before.top, Ag.top) && near(After.top, Ag.top) && Before.right < Silver.left && Gold.right < After.left, "inline baseline");
  // South is 2.989 PDF points above North (3 TeX pt, about 4 CSS px). N and S stay level.
  assert.ok(near(N.top, S.top) && near(North.top - South.top, 4), "extra space above the final baseline");
  assert.ok(near(South.x + South.width / 2, S.x + S.width / 2), "explicit center");
  console.log("ok: shortstack table and inline layout");
} finally { rmSync(dir, { recursive: true, force: true }); }
