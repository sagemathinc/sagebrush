// ci: web-browser/board-unit.2 order=127 runner=bun
// The clean-room corpus (bench/latex/cleanroom), BibTeX's plain style: each group's .bbl against the one TeX Live's
// bibtex wrote (expected/bibtex/, made by generate.mjs), byte for byte. TikZ and \foreach are test-latex-cleanroom.mjs.
//   bun web/latex/test-latex-cleanroom-bib.mjs [--report]     (--report: each failing case's detail)
import { readFileSync } from "node:fs";
import { bibToBbl } from "./bib.ts";

const dir = new URL("../../bench/latex/cleanroom/expected/", import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
const report = process.argv.includes("--report");
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (report ? " " + JSON.stringify(detail).slice(0, 1500) : "")); };

// ---- BibTeX, plain: each group's .bbl, byte for byte
{
  const idx = json("bibtex.json");
  for (const [id, g] of Object.entries(idx)) {
    const bib = readFileSync(new URL("bibtex/" + id + ".bib", dir), "utf8"), want = readFileSync(new URL("bibtex/" + id + ".bbl", dir), "utf8");
    const keys = g.cite.filter((k) => k !== "*"), at = g.cite.indexOf("*");
    let got = null, err = null;
    try { got = bibToBbl([bib], at < 0 ? { all: false, keys } : { all: true, keys, allAt: at }); } catch (e) { err = String(e?.message ?? e); }
    check(got === want, "bibtex " + id + ": the .bbl BibTeX writes", { err, got, want });
  }
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the clean-room corpus, BibTeX, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
