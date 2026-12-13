// ci: checks.3 order=110 runner=bun
// The package fixtures against TeX's text (web/latex/package-fixtures.mjs): each fixture's preview shows exactly its
// expect.json's share of TeX's tokens, stray tokens and problems. A ratchet held both ways: a change that shows less
// fails, and so does one that shows more until the same PR records the new numbers (so a later change can't quietly
// give the gain back), toward recall 1, no strays and no problems.
//   bun web/latex/test-latex-packages.mjs            (the checks)
//   bun web/latex/test-latex-packages.mjs --report   (each fixture's numbers, its missing and stray tokens, and problems)
import { fixtureNames, measure, expectOf } from "./package-fixtures.mjs";

const report = process.argv.includes("--report");
const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
const names = fixtureNames();
check("fixtures-found", names.length >= 11, names);
for (const name of names) {
  const m = measure(name), e = expectOf(name);
  const probs = [...new Set(m.problems.map((p) => p.kind + ":" + p.name))];
  if (report) console.log(name, JSON.stringify({ recall: Math.round(m.recall * 1e4) / 1e4, stray: m.strayCount, problems: m.problems.length, missing: m.missing, strayTokens: m.strayTokens, missingTokens: m.missingTokens, problemNames: probs }));
  // (better than recorded fails too: record the gain in expect.json in the same change)
  const way = (got, want, better) => (got === want ? "" : better ? " (better: record it in expect.json)" : " (worse)");
  const r4 = Math.round(m.recall * 1e4) / 1e4;
  check(name + "-recall" + way(r4, e.recall, r4 > e.recall), r4 === e.recall, { recall: r4, want: e.recall, missing: m.missing });
  check(name + "-stray" + way(m.strayCount, e.stray, m.strayCount < e.stray), m.strayCount === e.stray, { stray: m.strayCount, want: e.stray, tokens: m.stray.slice(0, 20) });
  check(name + "-problems" + way(m.problems.length, e.problems, m.problems.length < e.problems), m.problems.length === e.problems, { problems: m.problems.length, want: e.problems, names: probs });
  // (the tokens themselves too: a swap the counts don't show (the body's "Body" lost a letter while a leaked header word
  //  stands in for it) is a change)
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  check(name + "-stray-tokens", same(m.strayTokens, e.strayTokens), { got: m.strayTokens, want: e.strayTokens });
  check(name + "-missing-tokens", same(m.missingTokens, e.missingTokens), { got: m.missingTokens, want: e.missingTokens });
}

const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}: ${failed.join(", ")}` : `ok: the LaTeX package fixtures, ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
