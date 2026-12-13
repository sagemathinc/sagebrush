// ci: web-browser/board-unit.2 order=126 runner=bun
// The clean-room corpus (bench/latex/cleanroom): TikZ smooth and function plots, \foreach ranges with "...", and
// \the of a dimension, each against TeX Live's own output (expected/, made by generate.mjs); BibTeX's plain style is
// test-latex-cleanroom-bib.mjs.
//   bun web/latex/test-latex-cleanroom.mjs [--report]     (--report: each failing case's detail)
import { readFileSync } from "node:fs";
import { evalMath, renderTikz, splitOptions, TIKZ_LIMITS } from "./engine/tikz.mjs";
import * as TP from "./engine/tikz-plot.mjs";
const { expandForeach, plotHandler, plotSamples } = TP;

const dir = new URL("../../bench/latex/cleanroom/expected/", import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
const report = process.argv.includes("--report");
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (report ? " " + JSON.stringify(detail).slice(0, 1500) : "")); };
const TOL = 0.02; // pt: the preview writes 2 decimals

// ---- TikZ: each picture's paths after the 1pt reference square, in pt, y up, from the picture's origin
const segsOf = (svg) => {
  const ds = [...svg.matchAll(/<path d="([^"]*)"/g)].map((m) => m[1]);
  if (!ds.length) return null;
  const num = (s) => (s.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
  const o = num(/^M([^A-Z]*)/.exec(ds[0])[1]);
  const pt = (x, y) => [x - o[0], o[1] - y];
  return ds.slice(1).map((d) => {
    const segs = [];
    for (const m of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
      const n = num(m[2]);
      if (m[1] === "M" && segs.at(-1)?.[0] === "M") segs.pop();
      if (m[1] === "Z") segs.push(["Z"]);
      else if (m[1] === "C") segs.push(["C", ...pt(n[0], n[1]), ...pt(n[2], n[3]), ...pt(n[4], n[5])]);
      else segs.push([m[1], ...pt(n[0], n[1])]);
    }
    return segs;
  });
};
const same = (a, b) => a.length === b.length && a.every((p, i) => p.length === b[i].length && p.every((s, j) => s.length === b[i][j].length
  && s[0] === b[i][j][0] && s.slice(1).every((v, k) => Math.abs(v - b[i][j][k + 1]) <= TOL)));
{
  const { cases } = json("tikz-plots.json");
  for (const [id, c] of Object.entries(cases)) {
    let got = null, err = null;
    try { got = segsOf(renderTikz("\\fill (0,0) rectangle (1pt,1pt);\n" + c.source, {}, { problem() {}, colors: {}, idn: 0 })); } catch (e) { err = String(e?.why ?? e?.message ?? e); }
    check(got && same(got, c.paths), "tikz " + id + ": the paths TeX Live draws", { source: c.source, err, got, want: c.paths });
  }

  // TeX Live 2025 probes of a plot-local transform and of r with a product, group or signed exponent.
  const probes = [
    ["shifted cycle continuation", String.raw`\draw[shift={(2pt,3pt)}] plot[smooth cycle,xshift=1pt] coordinates {(2pt,3pt) (7pt,11pt) (13pt,17pt)} -- ++(2pt,4pt);`,
      [["M", 10.0022, 13.9977], ["L", 17.001, 23.9998]], 2],
    ["product sample before radians and power", String.raw`\draw plot[samples at={2*0.5,2*1}] ({(\x)*10pt},{(\x r^2/100)*10pt});`,
      [["M", 10.0022, 5.7284], ["L", 20.0005, 22.9177]]],
    ["grouped sample before radians", String.raw`\draw plot[samples at={1+1,1+2}] ({(\x)*10pt},{(sin((\x) r))*10pt});`,
      [["M", 20.0005, 9.0926], ["L", 30.0028, 1.4115]]],
    ["signed sample exponent before radians", String.raw`\draw plot[samples at={2^-2,2^-1}] ({(\x)*10pt},{(\x r^2/100)*10pt});`,
      [["M", 2.5015, 2.0428], ["L", 5.0031, 6.7283]]],
    // TeX Live 2025 probes following fn-at-radians-neg-div: a signed operand can include a product,
    // another signed operand or r, and ends at the argument separator. A plus after / keeps its usual grouping.
    ["negative divisor includes a product", String.raw`\draw plot[samples at={0.25,0.5}] ({\x*10pt},{(3/-\x*2)*1pt});`,
      [["M", 2.5015, -6.0029], ["L", 5.0031, -3.0034]]],
    ["nested negative divisors", String.raw`\draw plot[samples at={0.25,0.5}] ({\x*10pt},{(3/-\x/-2)*1pt});`,
      [["M", 2.5015, 23.9998], ["L", 5.0031, 11.998]]],
    ["negative factor with radians and power", String.raw`\draw plot[samples at={0.25,0.5}] ({\x*10pt},{(3*-\x r^2)*1pt});`,
      [["M", 2.5015, -10.7433], ["L", 5.0031, -42.9731]]],
    ["negative exponent with radians", String.raw`\draw plot[samples at={0.25,0.5}] ({\x*10pt},{(sin(\x r^-0.0005 r))*10pt});`,
      [["M", 2.5015, 8.6299], ["L", 5.0031, 8.524]]],
    ["negative divisor ends at a function comma", String.raw`\draw plot[samples at={0.25,0.5}] ({\x*10pt},{(min(3/-\x r,1)+2)*1pt});`,
      [["M", 2.5015, 1.7919], ["L", 5.0031, 1.8977]]],
    ["positive divisor with radians", String.raw`\draw plot[samples at={0.25,0.5}] ({\x*10pt},{(sin(\x r/+0.5 r))*10pt});`,
      [["M", 2.5015, -3.6504], ["L", 5.0031, 6.7949]]],
    // TeX Live 2025 probes following cycle-relrel-then-rel: the path reference before the plot applies
    // to all its relative coordinates, and the final input point sets the reference for the continuation.
    ["relative two-point cycle continuation", String.raw`\draw plot[smooth cycle] coordinates {(8pt,5pt) ++(3pt,2pt)} -- ++(4pt,9pt);`,
      [["M", 2.9995, 1.9997], ["L", 7.0027, 11.002]]],
    ["smooth plot with several relative coordinates", String.raw`\draw (40pt,30pt) -- plot[smooth] coordinates {++(8pt,5pt) +(3pt,2pt) ++(7pt,4pt)} -- ++(4pt,9pt);`,
      [["M", 40.001, 29.9988], ["L", 48.0036, 34.9979], ["C", 48.0036, 34.9979, 43.1416, 32.1396, 43.0005, 31.9985],
        ["C", 42.8633, 31.8612, 47.0038, 33.9981, 47.0038, 33.9981], ["L", 51.003, 43.0005]]],
    ["shifted sharp plot with relative continuation", String.raw`\draw (40pt,30pt) plot[sharp plot,xshift=6pt,yshift=7pt] coordinates {(8pt,5pt) (13pt,11pt) +(7pt,4pt)} -- ++(4pt,9pt);`,
      [["M", 14.0016, 11.998], ["L", 19.0007, 18.0008], ["L", 53.0027, 41.0008], ["L", 51.003, 43.0005]]],
  ];
  const paths = (source) => segsOf(renderTikz("\\fill (0,0) rectangle (1pt,1pt);\n" + source, {}, { problem() {}, colors: {}, idn: 0 }));
  for (const [id, source, want, tail] of probes) {
    let got = null, err = null;
    try {
      const result = paths(source);
      got = tail ? result?.map((p) => p.slice(-tail)) : result;
    } catch (e) { err = e.why ?? e.message; }
    check(got && same(got, [want]), "tikz " + id, { source, got, err, want });
  }

  // #5738 and its review (TeX Live probes): pgfmath adds and multiplies TeX dimensions, so an operand of + - * is
  // taken to the nearest sp: a tiny domain's end 0.0002 is 13sp, and the plot of \x*10000 ends at 56.44pt (56.91pt from
  // the exact decimal). A plot variable is written in as the domain gives it (\x2 is 0.00012, 0.00022). A divisor, a
  // function's argument and a value on its own keep their digits. Each [source, first y or null, last [x, y]].
  const sum = Array(23).fill("\\x").join("+");
  for (const [what, source, y0, end] of [
    ["tiny domain", String.raw`\draw plot[domain=0:0.0002,samples=4] (0,{\x*10000});`, 0, [0, 56.44]],
    ["tiny samples at", String.raw`\draw plot[samples at={0,0.0002}] (0,{\x*10000});`, 0, [0, 56.44]],
    ["tiny negative domain", String.raw`\draw plot[domain=0:-0.0002,samples=4] (0,{\x*10000});`, 0, [0, -56.44]],
    ["tiny coordinate", String.raw`\draw (0,0) -- (0,{0.0002*10000});`, 0, [0, 56.44]],
    ["tiny coordinate in pt", String.raw`\draw (0,0) -- (0,{0.0002pt*10000});`, 0, [0, 1.98]],
    ["tiny coordinate with an exponent", String.raw`\draw (0,0) -- (0,{2e-4*10000});`, 0, [0, 56.44]],
    ["a sum of tiny samples", `\\draw plot[domain=0:0.0002,samples=4] (0,{(${sum})*1000});`, 0, [0, 129.81]],
    ["a sum of tiny samples, two of them", `\\draw plot[domain=0:0.0002,samples=2] (0,{(${sum})*1000});`, 0, [0, 129.81]],
    ["a tiny sample followed by a digit", String.raw`\draw plot[domain=0.0001:0.0002,samples=2] (0,{\x2*10000});`, 34.73, [0, 60.78]],
    ["tiny samples at followed by a digit", String.raw`\draw plot[samples at={0.0001,0.0002}] (0,{\x2*10000});`, 34.73, [0, 60.78]],
    ["a tiny divisor", String.raw`\draw (0,0) -- (0,{1pt/0.0001-9999pt});`, 0, [0, 1]],
    ["a tiny square root", String.raw`\draw (0,0) -- (0,{sqrt(.00001999)*10000pt});`, 0, [0, 44.71]],
    ["a tiny node scale", String.raw`\draw (0,0) -- (1,0); \node[scale=.000001] at (0,0) {};`, 0, [28.45, 0]],
    // (the final review's TeX Live probes: a computed domain end is written in as pgfmath writes it (0.00021), a product
    //  is truncated to sp, a decimal in cm is read to sp before its factor, and a node may be scaled to 0)
    ["a sum of tiny samples, a sum ending the domain", `\\draw plot[domain=0:0.0001+0.0001,samples=4] (0,{(${sum})*1000});`, 0, [0, 139.80]],
    ["a sum of tiny samples, a product ending the domain", `\\draw plot[domain=0:0.0001*2,samples=4] (0,{(${sum})*1000});`, 0, [0, 139.80]],
    ["a computed tiny node scale", String.raw`\draw (0,0) -- (1,0); \node[scale=.000001+.000001] at (0,0) {};`, 0, [28.45, 0]],
    ["a chained product of tiny values", String.raw`\draw (0,0) -- (0,{0.01pt*0.01*10000});`, 0, [0, 0.92]],
    ["a chained product of scaled points", String.raw`\draw (0,0) -- (0,{3sp*0.5*10000});`, 0, [0, 0.15]],
    ["a difference of cm and pt", String.raw`\draw (0,0) -- (0,{(.0002cm-.00565pt)*10000});`, 0, [0, -0.15]],
    ["a tiny coordinate in cm", String.raw`\draw (0,0) -- (0,{.0002cm*10000});`, 0, [0, 56.30]],
    // (Codex's narrow check: a quotient of lengths is a TeX dimension, to the nearest sp: 2cm/1cm is 2)
    ["a ceiling of a ratio of lengths", String.raw`\draw (0,0) -- ({ceil(2cm/1cm)*1cm},0);`, 0, [56.91, 0]],
    ["a ceiling of a ratio of cm and mm", String.raw`\draw (0,0) -- ({ceil(3cm/5mm)*5mm},0);`, 0, [85.36, 0]],
    // (a quotient of plain numbers keeps its digits; a ratio of lengths read as TeX reads them, to the nearest sp)
    ["a ceiling of a nested quotient", String.raw`\draw (0,0) -- ({ceil(1/(1/3))*10pt},0);`, 0, [30, 0]],
    ["a floor of a nested quotient", String.raw`\draw (0,0) -- ({floor(1/(1/10))*10pt},0);`, 0, [100, 0]],
    ["a ceiling of a long ratio of lengths", String.raw`\draw (0,0) -- ({ceil(20cm/1cm)*1pt},0);`, 0, [21, 0]],
    ["a ceiling of a ratio of lengths just over 19", String.raw`\draw (0,0) -- ({ceil(19cm/1cm)*1pt},0);`, 0, [19, 0]],
    // (a quotient is master's, of its operands as master reads them: Codex's round-5 check)
    ["a ceiling of a length over half of it", String.raw`\draw (0,0) -- ({ceil(1mm/(1mm/2))*10pt},0);`, 0, [20, 0]],
    ["a ceiling of a length over a third of half of it", String.raw`\draw (0,0) -- ({ceil(10pt/(5pt/3))*10pt},0);`, 0, [60, 0]],
  ]) {
    let got = null, err = null;
    try { got = paths(source)?.[0]; } catch (e) { err = e.why ?? e.message; }
    const near = (p, x, y) => p && Math.abs(p.at(-2) - x) <= TOL && Math.abs(p.at(-1) - y) <= TOL;
    check(got && near(got[0], 0, y0) && near(got.at(-1), ...end), "tikz sp-rounded operand: " + what, { source, got, err, y0, end });
  }
  // (Codex's narrow checks: a grid's lines in whole sp as TeX's, its step's multiples from the near corner exactly, to the far
  //  one and 0.01pt past it; the line counts are TeX Live's, from 528 grids that all agree)
  for (const [what, source, lines] of [
    ["corner in cm, default step", String.raw`\draw (0,0) grid (2cm,2cm);`, 6],
    ["step in cm, corners in units", String.raw`\draw[step=1cm] (1,1) grid (3,3);`, 6],
    ["step and corners in cm", String.raw`\draw[step=5mm] (0,0) grid (1cm,2cm);`, 8],
    ["5mm step, corners in units: no line 1sp short of the corner", String.raw`\draw[step=5mm] (1,1) grid (3,3);`, 8],
    ["shifted corners in cm", String.raw`\draw[step=1cm] (2cm,2cm) grid (4cm,4cm);`, 4],
    ["shifted corners in units", String.raw`\draw[step=1cm] (3,3) grid (5,5);`, 6],
    ["a 0.3 step: a line just past the far corner", String.raw`\draw[step=0.3] (1,1) grid (3,3);`, 14],
    ["a unitless step, negative corners", String.raw`\draw[step=0.5] (-1,-1) grid (1,1);`, 10],
    // (a computed step, a length over an integer, is TeX's \divide of it, to whole sp: Codex's narrow check)
    ["a step of 1cm/2", String.raw`\draw[step=1cm/2] (-1,-1) grid (1,1);`, 10],
    ["a step of 1cm/3", String.raw`\draw[step=1cm/3] (-1,-1) grid (1,1);`, 14],
    ["a step of 2cm/3", String.raw`\draw[step=2cm/3] (0,0) grid (2,2);`, 8],
    ["a step of 1cm/7", String.raw`\draw[step=1cm/7] (0,0) grid (1.5,1.5);`, 22],
    ["a step of 1cm/2.5, pgfmath's quotient", String.raw`\draw[step=1cm/2.5] (2cm,2cm) grid (4cm,4cm);`, 12],
    // (a step and a corner written as a length over an integer are TeX's \divide of it, alike: Codex's round-6 check)
    ["a step and corners of 1cm/2", String.raw`\draw[step=1cm/2] (1cm/2,1cm/2) grid (2cm,2cm);`, 8],
    ["a step of 1cm/2.0", String.raw`\draw[step=1cm/2.0] (-1,-1) grid (1,1);`, 10],
    ["a step of 0.6cm/3", String.raw`\draw[step=0.6cm/3] (1,1) grid (2,2);`, 12],
    ["a step of 0.8cm/2, a negative corner of it", String.raw`\draw[step=0.8cm/2] (-0.8cm/2,-1) grid (1,1);`, 9],
  ]) {
    let got = null, err = null;
    try { got = paths(source)?.[0]?.filter((c) => c[0] === "L").length; } catch (e) { err = e.why ?? e.message; }
    check(got === lines, "tikz grid borders: " + what, { source, got, err, lines });
  }
  check(evalMath("0.0002*10000").v === 130000 / 65536 && evalMath("-0.0002*1").v === -13 / 65536
    && evalMath("0.0002").v === 0.0002 && evalMath("16383.999995").v === 16383.999995 && evalMath("16383.999995*1").v === 16383.999995
    && evalMath("0.5cm").v === 932339 / 65536 && evalMath("0.5cm*1e0").v === 932339 / 65536 && evalMath("0.5e0cm").v === 0.5 * 72.27 / 2.54,
  "pgfmath operands of + - * to the nearest sp", [evalMath("0.0002*10000").v, evalMath("16383.999995*1").v]);

  const nested = "1/-".repeat(TIKZ_LIMITS.EXPR_DEPTH + 1) + "1";
  let why = null;
  try { paths(`\\draw plot[samples at={1,2}] (\\x,{${nested}});`); } catch (e) { why = e.why; }
  check(why === "an expression nested over " + TIKZ_LIMITS.EXPR_DEPTH + " deep", "tikz signed operand nesting limit", { why });

  const source = "\\draw[" + Array(30000).fill("smooth").join(",") + "] plot coordinates {(0,0) (1,1) (2,0)};";
  const start = performance.now();
  const got = paths(source);
  const elapsed = performance.now() - start;
  check(elapsed <= 1000, "tikz 30,000 plot options: within 1 s", { elapsed });
  check(got && same(got, cases["coords-three-tdefault"].paths), "tikz 30,000 plot options: same curve", { got });
}

// ---- \foreach: each list's values, as \foreach writes them (spaces around a value aside: the preview writes it as text)
const fail = (message) => { throw new Error(message); };
const num = (s) => evalMath(s).v;
const expand = (list, limit = 10000) => expandForeach(splitOptions(list).map((x) => x.trim().replace(/^\{([\s\S]*)\}$/, "$1")),
  { num, fail, limit, what: "a \\foreach list" });
{
  const fe = json("foreach.json");
  for (const [id, c] of Object.entries(fe)) {
    let got = null, err = null;
    try { got = expand(c.list); }
    catch (e) { err = String(e?.message ?? e); }
    check(got && JSON.stringify(got) === JSON.stringify(c.values.map((v) => v.trim())), "foreach " + id + ": the values \\foreach gives", { list: c.list, err, got, want: c.values });
  }
}

// ---- the manual's own examples (pgfmanual §22.5, §88) and the preview's limits, beside the recorded cases
{
  const sameItems = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const commands = (source) => segsOf(renderTikz("\\fill (0,0) rectangle (1pt,1pt);\n" + source, {}, { problem() {}, colors: {}, idn: 0 }))[0]
    .map((s) => s[0]).join("");
  const sampleTail = (keys) => {
    const xs = plotSamples(keys, { num, fail, expand });
    return [xs.length, xs.at(-1)];
  };
  const extra = [
    ["context prefix", () => expand("2^1,2^...,2^7"), [1, 2, 3, 4, 5, 6, 7].map((i) => "2^" + i)],
    ["context suffix", () => expand("A_1,..._1,H_1"), [..."ABCDEFGH"].map((s) => s + "_1")],
    ["literal pairs", () => expand("(1,2), (3,4)"), ["(1,2)", "(3,4)"]],
    ["pair before a range", () => expand("(1,2),2,3,...,6"), ["(1,2)", "2", "3", "4", "5", "6"]],
    ["word before a letter range", () => expand("intro,e,...,a"), ["intro", "e", "a"]],
    ["letters and numbers in a range", () => expand("q,110,...,95"), ["q", "110", "k", "h", "e", "b", "?"]],
    ["words with the same first letter", () => expand("ab,ad,...,al"), "a \\foreach range that never ends"],
    ["exact item limit", () => expand("1,...,2", 2), ["1", "2"]],
    ["item limit", () => expand("1,...,100000", 4), "a \\foreach range of more than 4 items"],
    ["later sharp handler", () => plotHandler([["tension", "1"], ["smooth cycle", null], ["sharp plot", null]], { num, fail }), { kind: "lines", tension: 1 }],
    ["plot path move", () => commands("\\draw (0,0) -- (1,0) plot coordinates {(2,0) (3,0)};"), "MLML"],
    ["plot path line", () => commands("\\draw (0,0) -- plot coordinates {(2,0) (3,0)};"), "MLL"],
    ["plot handler stays local", () => commands("\\draw[smooth] plot coordinates {(0,0) (1,1) (2,0)} plot[sharp plot] coordinates {(3,0) (4,1) (5,0)} plot coordinates {(6,0) (7,1) (8,0)};"), "MCCMLLMCC"],
    ["later domain", () => plotSamples([["samples", "3"], ["samples at", "3,4,5"], ["domain", "0:1"]], { num, fail, expand }), ["0", "0.5", "1"]],
    ["later samples", () => plotSamples([["domain", "0:1"], ["samples at", "3,4,5"], ["samples", "2"]], { num, fail, expand }), ["0", "1"]],
    ["later samples at", () => plotSamples([["domain", "0:1"], ["samples", "2"], ["samples at", "1+2,4"]], { num, fail, expand }), ["1+2", "4"]],
    // PGF 3.1.11a live probes: truncation can accumulate and even change the count with many small steps.
    ["explicit default domain", () => sampleTail([["domain", "-5:5"]]), [25, "4.99976"]],
    ["explicit default count", () => sampleTail([["samples", "25"]]), [25, "4.99976"]],
    ["reversed domain with many samples", () => sampleTail([["domain", "0.75:-0.72"], ["samples", "513"]]), [513, "-0.71875"]],
    ["narrow domain with many samples", () => sampleTail([["domain", "0:0.2"], ["samples", "901"]]), [937, "0.19995"]],
    ["second range after a contextual range", () => expand("A1,A2,A...,A4,5,...,21"), ["A1", "A2", "A3", "A4", "5", "8", "11", "14", "17", "20"]],
    ["second range when the first misses its bound", () => expand("1,4,...,11,13,...,40"), ["1", "4", "7", "10", "13", "22", "31", "40"]],
    ["combined range item limit", () => expand("1,...,3,5,...,17", 6), "a \\foreach range of more than 6 items"],
    ["second range with zero step", () => expand("1,...,3,1,...,7"), "a \\foreach range that never ends"],
  ];
  for (const [name, run, want] of extra) {
    let got;
    try { got = run(); } catch (e) { got = e.why ?? e.message; }
    check(sameItems(got, want), "tikz " + name, { got, want });
  }
}

// ---- a step of zero: refused (h.fail) before any item, never a loop (TeX Live's own \foreach never ends on it)
{
  let failed = null, got = null;
  const t0 = Date.now();
  try { got = expandForeach(["1", "1", "...", "5"], { num: Number, fail: (m) => { failed = m; throw new Error(m); }, limit: 10000, what: "a \\foreach list" }); } catch {}
  check(failed !== null && got === null && Date.now() - t0 < 1000, "foreach step of zero: refused with a message", { failed, got });
}

// ---- \the of a dimension: by its value in sp, and by the decimal a document writes
{
  const d = json("the-dimen.json");
  for (const [sp, want] of Object.entries(d.sp)) {
    let got = null; try { got = TP.dimenText?.(Number(sp)); } catch (e) { got = "error: " + (e?.message ?? e); }
    check(got === want, "dimen " + sp + "sp: \\the writes " + want, { got, want });
  }
  for (const [text, want] of Object.entries(d.text)) {
    let got = null; try { got = TP.dimenText?.(TP.dimenSp?.(text)); } catch (e) { got = "error: " + (e?.message ?? e); }
    check(got === want, "dimen " + text + ": \\the writes " + want, { got, want });
  }

  // Additional TeX Live probes. Check the scanner in sp via \number\dimen0 to pin ties and negative zero directly.
  for (const [sp, want] of [[1024, "0.01563"], [-1024, "-0.01563"]]) {
    const got = TP.dimenText(sp);
    check(got === want, "dimen formatter tie " + sp + "sp", { got, want });
  }
  for (const [text, want] of [
    ["0.0000076293945312499pt", 0],
    ["0.00000762939453125pt", 1],
    ["-0.00000762939453125pt", -1],
    ["-0.0pt", 0],
    ["0.99999999999999999pt", 65536],
    [" 3 PT ", 196608],
    ["1,5pt", 98304],
    ["- + - .5pt", 32768],
    ["16383.99999237060546874pt", 1073741823],
  ]) {
    let got; try { got = TP.dimenSp(text); } catch (e) { got = e.name; }
    check(Object.is(got, want), "dimen scanner " + JSON.stringify(text), { got: Object.is(got, -0) ? "-0" : got, want });
  }
  for (const [text, want] of [["16383.99999237060546875pt", "RangeError"], ["1", "SyntaxError"]]) {
    // TeX reports "Dimension too large" and "Illegal unit of measure" on these inputs.
    let got; try { got = TP.dimenSp(text); } catch (e) { got = e.name; }
    check(got === want, "dimen scanner rejects " + JSON.stringify(text), { got, want });
  }
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the clean-room corpus, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
