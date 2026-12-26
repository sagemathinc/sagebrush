// The package fixtures (test/fixtures/latex/packages/<name>/): small documents, each using one family of commands
// arXiv papers use most (tables, front matter, algorithms, subfigures, boxes, headers, footnotes), with TeX's text
// for each as the oracle. A fixture's folder has:
//   - main.tex: the document;
//   - tex.txt: its PDF's text, `pdftotext -enc UTF-8 main.pdf tex.txt` after `latexmk -pdf main.tex` (TeX Live 2025);
//   - expect.json: what the preview shows today, exactly, so any change is seen: {"recall": the share of TeX's tokens
//     the preview shows (4 decimals), "stray": the tokens the preview shows that TeX's body text doesn't (a chip's
//     name, an argument shown as text, page furniture leaked into the body), "problems": the problems check says,
//     "furniture": the tokens of TeX's page furniture, not body text, each taken out once ("1", the page number, when
//     it isn't given; the preview is one long page and shows none), "note": why, where the numbers aren't 1, 0 and 0}.
// The tokens are bench/latex/fidelity.mjs's (words of letters or digits, lowercased, one-letter words dropped). Page
// furniture is taken out by token, not by line: pdftotext can place a footer's page number before the body's last line.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLists, installLengths, installAlgorithms, installFigures, installNatbib, installFrontmatter } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs")); installFrontmatter(await import("./engine/frontmatter.mjs"));
installLengths(await import("./engine/lengths.mjs"));
installLists(await import("./engine/lists.mjs"));
import * as algorithmsCode from "./engine/algorithms.mjs";
import * as figuresCode from "./engine/figures.mjs";
import * as natbibCode from "./engine/natbib.mjs";
import { classify } from "./engine/classify.mjs";
import * as NAMES from "./tex-names.ts";
import { tokens, compare, htmlText } from "../../bench/latex/fidelity.mjs";

export const FIXTURES = new URL("../../test/fixtures/latex/packages/", import.meta.url).pathname;

/** The fixtures' names. */
export const fixtureNames = () => readdirSync(FIXTURES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

/** A fixture's TeX text as tokens, its page furniture (expect.json's "furniture", else the page number "1") taken out. */
export function texTokens(name) {
  const t = tokens(readFileSync(join(FIXTURES, name, "tex.txt"), "utf8"));
  for (const w of expectOf(name).furniture ?? ["1"]) {
    const k = t.get(w);
    if (!k) throw new Error(name + ": furniture token " + JSON.stringify(w) + " isn't in tex.txt");
    if (k === 1) t.delete(w); else t.set(w, k - 1);
  }
  return t;
}

/** A fixture rendered by the preview's engine, with KaTeX's HTML (not its MathML, which would count math twice). */
export function renderFixture(name) {
  setKatex((src, o) => katex.renderToString(src, { ...o, output: "html" }), katex.__renderToHTMLTree);
  installFigures(figuresCode);
  installAlgorithms(algorithmsCode);
  installNatbib(natbibCode);
  const r = new Engine().update(readFileSync(join(FIXTURES, name, "main.tex"), "utf8"));
  const html = r.chunks.join("\n");
  // (the problems as check says them: packages and misspelt commands made exact with the names, as the editor's worker
  //  and the CLI do, engine/classify.mjs)
  return { html, text: htmlText(html), problems: classify(r.problems, NAMES) };
}

/** How near the preview is to TeX for a fixture: recall of TeX's tokens, the stray tokens (the preview's that TeX's
 * PDF lacks, with their counts), and the problems. */
export function measure(name) {
  const r = renderFixture(name), tex = texTokens(name), prev = tokens(r.text);
  const c = compare(tex, prev);
  const stray = [], missing = [];
  for (const [w, k] of prev) { const j = tex.get(w) ?? 0; if (k > j) stray.push([w, k - j]); }
  for (const [w, k] of tex) { const j = prev.get(w) ?? 0; if (k > j) missing.push([w, k - j]); }
  // (each as "token×count", sorted: compared whole, so a change that swaps one token for another, the counts unchanged,
  //  is seen)
  const tally = (xs) => xs.map(([w, k]) => w + "×" + k).sort();
  return { recall: c.recall, missing: c.missing, stray, strayCount: stray.reduce((n, [, k]) => n + k, 0), strayTokens: tally(stray), missingTokens: tally(missing), problems: r.problems, html: r.html };
}

export const expectOf = (name) => JSON.parse(readFileSync(join(FIXTURES, name, "expect.json"), "utf8"));
