// ci: checks.3 order=107 runner=bun
// TikZ in the LaTeX preview (web/latex/engine/tikz.mjs: paths, styles, transforms, \foreach), without a
// browser: the picture's bounding box against TeX's own (pgf 3.1.11a, TeX Live 2025: each picture's `current bounding
// box` written by pdflatex, numbers recorded below, so a wrong formula here can't also be the expected answer); the
// geometry a box can't see (+ and ++, scope and style isolation); the output's safety (colours as rgb(), numbers ours,
// no raw option text); every bound, met by a hostile picture with a named problem and no partial picture; and the
// engine's use of it (drawn, or a placeholder naming what it doesn't draw, and check's problem).
//   bun web/latex/test-latex-tikz.mjs
import { safePreviewHtml } from "../safe-preview.ts";
import katex from "katex";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { renderTikz, TikzError, evalMath, colorRgb, TIKZ_LIMITS } from "./engine/tikz.mjs";
import { Engine, withFigures, declaresFigures } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLengths, installFigures, installNatbib } from "./engine/render.mjs";
import { tikzLabel, charWidthRenders } from "./engine/picture.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
installNatbib(await import("./engine/natbib.mjs"));
import * as figuresCode from "./engine/figures.mjs";
import { installRefNames, installSageShow } from "./engine/render.mjs";
import * as refNamesCode from "./engine/refnames.mjs";
import * as sageShowCode from "./engine/sageshow.mjs";
installRefNames(refNamesCode); installSageShow(sageShowCode);
setKatex(katex.renderToString, katex.__renderToHTMLTree);

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
// (a section that throws fails as a row of its own, named, rather than stopping the file: so a broken branch names its row)
const section = (name, fn) => { try { fn(); } catch (e) { check(name + " (crashed)", false, String(e?.stack ?? e).slice(0, 300)); } };
const R = () => ({ colors: {}, idn: 0 });

// ---- what a picture paints, in TeX's coordinates, pt: its paths, and each arrow tip's outline where SVG puts it (a marker's
// shape, its reference point on the path's end, turned the way the path goes there)
const pathOf = (d) => [...d.matchAll(/([MLC])([^MLCZ]*)/g)].flatMap(([, c, v]) => { const n = v.match(/-?[\d.]+/g).map(Number), w = c === "C" ? 6 : 2, o = []; for (let i = 0; i < n.length; i += w) o.push([c, ...Array.from({ length: w / 2 }, (_, k) => [n[i + 2 * k], n[i + 2 * k + 1]])]); return o; });
const attr = (t, k) => new RegExp(" " + k + '="([^"]*)"').exec(t)?.[1];
function paintedOf(h) {
  const box = attr(h, "data-box").split(" ").map(Number), heads = {}, lines = [], tips = [];
  for (const m of h.matchAll(/<marker id="([^"]*)" [^>]*refX="([^"]*)"[^>]*>(.*?)<\/marker>/g)) heads[m[1]] = [...m[3].matchAll(/<path [^>]*>/g)].map(([t]) => {
    const w = +(attr(t, "stroke-width") ?? 0), cap = attr(t, "stroke-linecap") === "square" ? w / 2 : 0, dx = +(/translate\((\S+) 0\)/.exec(t)?.[1] ?? 0) - m[2];
    return { w, p: pathOf(attr(t, "d")).map(([c, ...q]) => [c, ...q.map(([x, y]) => [x + dx, y + Math.sign(y) * cap])]) };
  });
  for (const [t] of h.replace(/<defs>.*?<\/defs>/g, "").matchAll(/<path d="[^>]*>/g)) {
    const p = pathOf(attr(t, "d")).map(([c, ...q]) => [c, ...q.map(([x, y]) => [x + box[0], box[3] - y])]);
    if (attr(t, "stroke") !== "none" || attr(t, "fill") !== "none") lines.push({ w: +attr(t, "stroke-width"), p });
    for (const end of ["start", "end"]) {
      const id = /#([^)]*)/.exec(attr(t, "marker-" + end) ?? "")?.[1]; if (!id) continue;
      const q = p.flatMap((s) => s.slice(1)); if (end === "end") q.reverse();
      const at = q[0], from = q.find((z) => Math.hypot(z[0] - at[0], z[1] - at[1]) > 1e-9) ?? [at[0] - 1, at[1]], l = Math.hypot(at[0] - from[0], at[1] - from[1]), to = [(at[0] - from[0]) / l, (at[1] - from[1]) / l];
      tips.push({ at, to, heads: heads[id].map((s) => ({ w: s.w, p: s.p.map(([c, ...z]) => [c, ...z.map(([x, y]) => [at[0] + to[0] * x + to[1] * y, at[1] + to[1] * x - to[0] * y])]) })) });
    }
  }
  return { box, lines, tips };
}
const tipsOf = (h) => paintedOf(h).tips;
// (how far apart two outlines are: from any point of either to the other, a curve as 16 lines)
function apart(a, b, closed) {
  const line = (p) => { const o = []; let c; for (const [k, ...q] of p) { if (k !== "C") o.push(q[0]); else for (let i = 1; i <= 16; i++) { const t = i / 16, u = 1 - t; o.push([0, 1].map((j) => u * u * u * c[j] + 3 * u * u * t * q[0][j] + 3 * u * t * t * q[1][j] + t * t * t * q[2][j])); } c = q.at(-1); } return closed ? [...o, o[0]] : o; };
  const far = (p, l) => Math.min(...l.slice(1).map((z, i) => { const s = l[i], x = z[0] - s[0], y = z[1] - s[1], n = x * x + y * y, t = n ? Math.max(0, Math.min(1, ((p[0] - s[0]) * x + (p[1] - s[1]) * y) / n)) : 0; return Math.hypot(p[0] - s[0] - t * x, p[1] - s[1] - t * y); }));
  const x = line(a), y = line(b); return Math.max(...x.map((p) => far(p, y)), ...y.map((p) => far(p, x)));
}
const label = (t, f) => tikzLabel(t, f);
const draw = (src, opts = { label }, r = R()) => renderTikz(src, opts, r);
const named = (src) => { try { draw(src); return null; } catch (e) { return e instanceof TikzError ? e.why : "NOT NAMED: " + e?.message; } };
// ---- the figures' chunk (engine/figures.mjs, TikZ's drawing, a lazy chunk of its own): before it is installed a picture
// is a neutral placeholder ([tikzpicture], right too under a failed load's notice), the render says it needs it (needFigures) and check has no problem for it; a document
// without a picture never needs it; a failed load is the chunk's notice; installed, the same text rendered again draws
// the picture without expanding it again. (First in the file: installing is once, for the whole module.)
{
  const doc = (b) => "\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\n" + b + "\n\\end{document}\n";
  const pic = doc("A\n\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}\nB");
  const eng = new Engine(), before = eng.update(pic), bh = before.chunks.join("");
  check("figures-chunk-needed", before.needFigures === true && bh.includes('<div class="placeholder">[tikzpicture]</div>') && !/class="tikz"/.test(bh) && bh.includes("A") && bh.includes("B") && !(before.problems || []).some((p) => /tikz/.test(p.name)), { need: before.needFigures, problems: before.problems });
  const plain = new Engine().update(doc("no picture"));
  check("figures-chunk-not-needed", plain.needFigures === false, plain.needFigures);
  check("figures-declared", declaresFigures(pic) && !declaresFigures(doc("\\tikz is not a picture")) && !declaresFigures("\\begin{tikzpicturex}x"), null);
  // (#18030: a picture after a % on its line is a comment's, and fetches nothing; \% is a percent sign, \\% a line
  //  break then a comment; a real picture on the next line, or later on a line after another, is declared)
  const declared = { "% \\begin{tikzpicture}\nplain text": false, "a % b \\begin{tikzpicture}": false, "a \\\\% \\begin{tikzpicture}": false,
    "50\\% \\begin{tikzpicture}": true, "% \\begin{tikzpicture}\n\\begin{tikzpicture}": true, "\\begin{tikzpicture} % \\begin{tikzpicture}": true,
    "x % \\begin{tikzpicture} \\begin{tikzpicture}": false };
  const wrong = Object.entries(declared).filter(([t, want]) => declaresFigures(doc(t)) !== want);
  check("figures-declared-not-in-comments", wrong.length === 0, wrong);
  { const long = "% " + "\\begin{tikzpicture}".repeat(200_000), t0 = performance.now(), d = declaresFigures(long);
    check("figures-declared-linear", d === false && performance.now() - t0 < 500, performance.now() - t0); }
  let failed;
  withFigures(new Engine().update(pic), () => Promise.reject(new Error("HTTP 404")), () => null).then((r) => { failed = r; });
  await Promise.resolve(); await Promise.resolve(); await new Promise((f) => setTimeout(f, 0));
  check("figures-chunk-load-failed", !!failed && /TikZ(?:'|&#39;)s pictures could not be loaded \(HTTP 404\)/.test(failed.chunks[0]) && failed.problems.some((p) => p.kind === "figures"), failed?.problems);
  // (its references before the chunk is there: all those written in it and in the styles; with it, a picture that isn't drawn: a style's where
  //  it is used, an unused one's not)
  const early = (b) => new Engine().update(doc(b + String.raw`\begin{thebibliography}{9}\bibitem{x} X\bibitem{y} Y\end{thebibliography}`)).cites?.keys.join() ?? "";
  const ts = String.raw`\tikzset{l/.style={label=above:{\cite{x}}}}`, inPic = (b, o = "") => "\\begin{tikzpicture}" + o + b + "\\end{tikzpicture}";
  const refs = (not = "") => [ts + inPic(not + "\\node[l] {A};"), ts + inPic(not + "\\node {l};"), inPic(not + ts + "\\node {A};"), inPic(not + "\\nocite{y}\\node {\\cite{x}};"), ts + inPic(not + "\\node[draw,m] {A};", "[m/.style={red,l}]"), inPic(not + "\\node {A};", "[every node/.style={label={[red]above:{\\cite{y}}}}]"), ts + inPic(not + "\\draw (0,0) -- node[l] {\\cite{y}} (1,1);")];
  const seen = refs().map(early);
  check("figures-chunk-references", seen.join("|") === "x|x|x|y,x|x|y|y,x", seen);
  installFigures(figuresCode);
  { const undrawn = refs("\\shade[ball color=red] (0,0) circle (1);").map(early);
    check("figures-undrawn-references", undrawn.join("|") === "x|||y,x|x|y|y,x", undrawn); }
  const after = eng.update(pic), ah = after.chunks.join("");
  check("figures-chunk-installed", after.needFigures === false && after.stats.mode === "unchanged" && /class="tikz"/.test(ah) && !ah.includes('<div class="placeholder">[tikzpicture]</div>'), { need: after.needFigures, mode: after.stats.mode });
  // (#18057: what a picture paints outside its box is shown, not clipped: TeX paints it in full (an arrow's tip, a
  //  label wider in the browser than KaTeX's metrics). The svg and every arrow marker are overflow:visible)
  { const h = draw("\\draw[->] (0,0) -- (1,0) node[right] {$x$};");
    const svgs = h.match(/<svg[^>]*>/g) || [], markers = h.match(/<marker[^>]*>/g) || [];
    check("overflow-visible", svgs.length === 1 && /style="[^"]*overflow:visible/.test(svgs[0]) && markers.length > 0 && markers.every((m) => /overflow="visible"/.test(m)), { svgs, markers }); }
}
// a hostile case in its own process (tikz-case.mjs), killed at a real deadline: {why, ms}, ms the child's own time
const CASE = new URL("./tikz-case.mjs", import.meta.url).pathname;
const guarded = (src, limits, label = false) => {
  const r = spawnSync(process.execPath, [CASE], { input: JSON.stringify({ src, limits, label }), timeout: 10000, killSignal: "SIGKILL", maxBuffer: 1 << 20, encoding: "utf8" });
  if (r.error || r.signal) return { why: "KILLED at the deadline (" + (r.signal || r.error?.code) + ")", ms: 10000 };
  try { return JSON.parse(r.stdout); } catch { return { why: "NO RESULT: " + String(r.stderr).slice(-200), ms: 0 }; }
};
// (a string of exactly n UTF-8 bytes: ch as often as fits, then ASCII; measured by Buffer, not by the code under test)
const bytes = (s) => Buffer.byteLength(s, "utf8");
const fill = (n, ch) => { const k = Math.floor(n / bytes(ch)); return ch.repeat(k) + "a".repeat(n - k * bytes(ch)); };
const box = (h) => /data-box="([^"]+)"/.exec(h)[1].split(" ").map(Number);
// the path's points, canvas pt, y up (the SVG's d has them y down, from the box's top left)
const points = (h) => { const [x0, , , y1] = box(h); return [.../d="([^"]+)"/.exec(h)[1].matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1] + x0, y1 - +m[2]]); };
const CM = 72.27 / 2.54, near = (a, b, e = 0.02) => Math.abs(a - b) <= e;

// ---- rounded corners, and nodes placed by pos on a rectangle, a corner, an arc, a closing line (#19244, #19265, #19269):
// each [name, source, the box, the path] from pdflatex (pgf 3.1, the operators of its uncompressed page, in pt)
section("rounded-and-pos", () => {
  const ROUND = [
    ["rect", "\\fill[rounded corners=10pt] (0,0) rectangle (2,2);", [0.0, 0.0, 56.91, 56.91], "M0,0 M0,10 L0,46.91 C0,52.43,4.48,56.91,10,56.91 L46.91,56.91 C52.43,56.91,56.91,52.43,56.91,46.91 L56.91,10 C56.91,4.48,52.43,0,46.91,0 L10,0 C4.48,0,0,4.48,0,10 M56.91,56.91"],
    ["rectneg", "\\draw[rounded corners=10pt] (2,2) rectangle (0,1);", [-0.2, 28.25, 57.11, 57.11], "M56.91,56.91 M56.91,46.91 L56.91,38.45 C56.91,32.93,52.43,28.45,46.91,28.45 L10,28.45 C4.48,28.45,0,32.93,0,38.45 L0,46.91 C0,52.43,4.48,56.91,10,56.91 L46.91,56.91 C52.43,56.91,56.91,52.43,56.91,46.91 M0,28.45"],
    ["tri", "\\draw[rounded corners=5pt] (0,0)--(2,0)--(1,2)--cycle;", [-0.2, -0.2, 57.11, 57.11], "M5,0 L51.91,0 C54.67,0,55.91,2,54.67,4.47 L30.69,52.43 C29.45,54.9,27.45,54.9,26.22,52.43 L2.24,4.47 C1,2,2.24,0,5,0"],
    ["open", "\\draw[rounded corners=5pt] (0,0)--(2,0)--(1,2)--(0,2);", [-0.2, -0.2, 57.11, 57.11], "M0,0 L51.91,0 C54.67,0,55.91,2,54.67,4.47 L30.69,52.43 C29.45,54.9,26.21,56.91,23.45,56.91 L0,56.91"],
    ["backnocycle", "\\draw[rounded corners=5pt] (0,0)--(2,0)--(2,2)--(0,0);", [-0.2, -0.2, 57.11, 57.11], "M0,0 L51.91,0 C54.67,0,56.91,2.24,56.91,5 L56.91,51.91 C56.91,54.67,55.32,55.32,53.37,53.37 L0,0"],
    ["backcycle", "\\draw[rounded corners=5pt] (0,0)--(2,0)--(2,2)--(0,0)--cycle;", [-0.2, -0.2, 57.11, 57.11], "M5,0 L51.91,0 C54.67,0,56.91,2.24,56.91,5 L56.91,51.91 C56.91,54.67,55.32,55.32,53.37,53.37 L3.54,3.54 C1.58,1.58,0,2.24,0,5 L0,5 C0,2.24,2.24,0,5,0"],
    ["curve", "\\draw[rounded corners=5pt] (0,0)--(1,0)..controls (1,1) and (2,0)..(2,1)--(3,1);", [-0.2, -0.2, 85.56, 28.65], "M0,0 L23.45,0 C26.21,0,28.45,2.24,28.45,5 C28.45,28.45,56.91,0,56.91,23.45 C56.91,26.21,59.15,28.45,61.91,28.45 L85.36,28.45"],
    ["curveclose", "\\draw[rounded corners=5pt] (0,0)..controls (0,1) and (1,1)..(1,0)--cycle;", [-0.2, -0.2, 28.65, 28.65], "M0,5 C0,28.45,28.45,28.45,28.45,5 C28.45,2.24,26.21,0,23.45,0 L5,0 C2.24,0,0,2.24,0,5"],
    ["twocurves", "\\draw[rounded corners=5pt] (0,0)..controls (0,1) and (1,1)..(1,0)..controls (2,0) and (2,1)..(3,1);", [-0.2, -0.2, 85.56, 28.65], "M0,0 C0,28.45,28.45,28.45,28.45,5 C28.45,2.24,30.69,0,33.45,0 C56.91,0,56.91,28.45,85.36,28.45"],
    ["small", "\\draw[rounded corners=10pt] (0,0) rectangle (15pt,40pt);", [-0.2, -0.2, 15.2, 40.2], "M0,0 M0,10 L0,30 C0,35.52,4.48,40,10,40 L5,40 C10.52,40,15,35.52,15,30 L15,10 C15,4.48,10.52,0,5,0 L10,0 C4.48,0,0,4.48,0,10 M15,40"],
    ["tiny", "\\draw[rounded corners=10pt] (0,0) rectangle (5pt,5pt);", [-0.2, -0.2, 5.2, 5.2], "M0,0 M0,10 L0,-5 C0,0.52,4.48,5,10,5 L-5,5 C0.52,5,5,0.52,5,-5 L5,10 C5,4.48,0.52,0,-5,0 L10,0 C4.48,0,0,4.48,0,10 M5,5"],
    ["rectthen", "\\draw[rounded corners=5pt] (0,0) rectangle (1,1) -- (2,2) -- (3,1);", [-0.2, -0.2, 85.56, 57.11], "M0,0 M0,5 L0,23.45 C0,26.21,2.24,28.45,5,28.45 L23.45,28.45 C26.21,28.45,28.45,26.21,28.45,23.45 L28.45,5 C28.45,2.24,26.21,0,23.45,0 L5,0 C2.24,0,0,2.24,0,5 M28.45,28.45 L53.37,53.37 C55.32,55.32,58.49,55.32,60.44,53.37 L85.36,28.45"],
    ["cyclethen", "\\draw[rounded corners=5pt] (0,0)--(1,0)--(1,1)--cycle--(-1,-1)--(-2,0);", [-57.11, -28.65, 28.65, 28.65], "M5,0 L23.45,0 C26.21,0,28.45,2.24,28.45,5 L28.45,23.45 C28.45,26.21,26.87,26.87,24.92,24.92 L3.54,3.54 C1.58,1.58,2.24,0,5,0 L-24.64,-25.21 C-26.75,-27,-30.04,-26.87,-31.99,-24.92 L-56.91,0"],
    ["xscale", "\\draw[xscale=2,rounded corners=5pt] (0,0) rectangle (1,1);", [-0.2, -0.2, 57.11, 28.65], "M0,0 M0,5 L0,23.45 C0,26.21,2.24,28.45,5,28.45 L51.91,28.45 C54.67,28.45,56.91,26.21,56.91,23.45 L56.91,5 C56.91,2.24,54.67,0,51.91,0 L5,0 C2.24,0,0,2.24,0,5 M56.91,28.45"],
    ["scale", "\\draw[scale=2,rounded corners=5pt] (0,0) rectangle (1,1);", [-0.2, -0.2, 57.11, 57.11], "M0,0 M0,5 L0,51.91 C0,54.67,2.24,56.91,5,56.91 L51.91,56.91 C54.67,56.91,56.91,54.67,56.91,51.91 L56.91,5 C56.91,2.24,54.67,0,51.91,0 L5,0 C2.24,0,0,2.24,0,5 M56.91,56.91"],
    ["rot", "\\draw[rotate=30,rounded corners=5pt] (0,0) rectangle (1,1);", [-14.43, -0.2, 24.84, 39.07], "M0,0 M-2.5,4.33 L-11.73,20.31 C-13.11,22.7,-12.29,25.76,-9.9,27.14 L6.08,36.37 C8.48,37.75,11.53,36.93,12.91,34.54 L22.14,18.56 C23.52,16.16,22.7,13.11,20.31,11.73 L4.33,2.5 C1.94,1.12,-1.12,1.94,-2.5,4.33 M10.41,38.87"],
    ["circ", "\\draw[rounded corners=5pt] (0,0) circle (1);", [-28.65, -28.65, 28.65, 28.65], "M0,0 M28.45,0 C28.45,15.71,15.71,28.45,0,28.45 C-15.71,28.45,-28.45,15.71,-28.45,0 C-28.45,-15.71,-15.71,-28.45,0,-28.45 C15.71,-28.45,28.45,-15.71,28.45,0 M0,0"],
    ["node", "\\node[draw,rounded corners=5pt] {ABCDEF};", [-24.92, -6.95, 24.92, 6.95], "M19.72,6.75 L-19.72,6.75 C-22.48,6.75,-24.72,4.51,-24.72,1.75 L-24.72,-1.75 C-24.72,-4.51,-22.48,-6.75,-19.72,-6.75 L19.72,-6.75 C22.48,-6.75,24.72,-4.51,24.72,-1.75 L24.72,1.75 C24.72,4.51,22.48,6.75,19.72,6.75 M-24.72,-6.75"],
    ["straight", "\\draw[rounded corners=5pt] (0,0)--(1,0)--(2,0)--(2,1);", [-0.2, -0.2, 57.11, 28.65], "M0,0 L23.45,0 C26.21,0,30.69,0,33.45,0 L51.91,0 C54.67,0,56.91,2.24,56.91,5 L56.91,28.45"],
    ["hv", "\\draw[rounded corners=5pt] (0,0)-|(2,1)|-(0,2)--cycle;", [-0.2, -0.2, 57.11, 57.11], "M5,0 L51.91,0 C54.67,0,56.91,2.24,56.91,5 L56.91,23.45 C56.91,26.21,56.91,30.69,56.91,33.45 L56.91,51.91 C56.91,54.67,54.67,56.91,51.91,56.91 L5,56.91 C2.24,56.91,0,54.67,0,51.91 L0,5 C0,2.24,2.24,0,5,0"],
    ["flat", "\\draw[rounded corners=5pt] (0,0) rectangle (2,0);", [-0.2, -0.2, 57.11, 0.2], "M0,0 M0,5 L0,5 C0,2.24,2.24,0,5,0 L51.91,0 C54.67,0,56.91,2.24,56.91,5 L56.91,5 C56.91,2.24,54.67,0,51.91,0 L5,0 C2.24,0,0,2.24,0,5 M56.91,0"],
    ["arc180", "\\draw[rounded corners=5pt] (0,0)--(1,0) arc (0:180:1)--(-1,-1)--cycle;", [-28.65, -28.65, 28.65, 28.65], "M5,0 L23.45,0 C26.21,0,28.45,2.24,28.45,5 C28.45,15.71,15.71,28.45,0,28.45 C-15.71,28.45,-28.45,15.71,-28.45,5 C-28.45,2.24,-28.45,-2.24,-28.45,-5 L-28.45,-23.45 C-28.45,-26.21,-26.87,-26.87,-24.92,-24.92 L-3.54,-3.54 C-1.58,-1.58,2.24,0,5,0"],
    ["arcstart", "\\draw[rounded corners=5pt] (1,0) arc (0:180:1)--cycle;", [-28.65, -0.2, 28.65, 28.65], "M28.45,5 C28.45,15.71,15.71,28.45,0,28.45 C-15.71,28.45,-28.45,15.71,-28.45,5 C-28.45,2.24,-26.21,0,-23.45,0 L23.45,0 C26.21,0,28.45,2.24,28.45,5"],
    ["arcfull", "\\draw[rounded corners=5pt] (1,0) arc (0:360:1)--cycle;", [-28.65, -28.65, 28.65, 28.65], "M28.45,5 C28.45,15.71,15.71,28.45,0,28.45 C-15.71,28.45,-28.45,15.71,-28.45,0 C-28.45,-15.71,-15.71,-28.45,0,-28.45 C15.71,-28.45,28.45,-15.71,28.45,-5 C28.45,-2.24,28.45,2.24,28.45,5 L28.45,5 C28.45,2.24,28.45,2.24,28.45,5"],
    ["smooth", "\\draw[rounded corners=5pt] plot[smooth] coordinates {(0,0) (1,1) (2,0)} -- (3,0);", [-0.2, -0.2, 85.56, 28.65], "M0,0 C0,0,20.56,28.45,23.45,28.45 C26.21,28.45,30.69,28.45,33.45,28.45 C36.35,28.45,56.91,0,56.91,5 C56.91,2.24,59.15,0,61.91,0 L85.36,0"],
    ["smoothcyc", "\\draw[rounded corners=5pt] plot[smooth cycle] coordinates {(0,0) (1,1) (2,0)};", [-4.15, -4.15, 61.05, 28.65], "M33.45,28.45 C36.35,28.45,60.85,3.95,60.44,3.54 C58.49,1.58,55.32,-1.58,53.37,-3.54 C52.96,-3.95,3.95,-3.95,3.54,-3.54 C1.58,-1.58,-1.58,1.58,-3.54,3.54 C-3.95,3.95,20.56,28.45,23.45,28.45 C26.21,28.45,28.45,30.69,28.45,33.45 L28.45,33.45 C28.45,30.69,30.69,28.45,33.45,28.45"],
    ["bend", "\\draw[rounded corners=5pt] (0,0) to[bend left] (2,0) -- (2,2);", [-0.2, -0.2, 57.11, 57.11], "M0,0 C19.22,11.1,37.69,11.1,52.58,2.5 C54.97,1.12,56.91,2.24,56.91,5 L56.91,56.91"],
    ["circleline", "\\draw[rounded corners=5pt] (0,0) circle (1) -- (3,0) -- (3,1);", [-28.65, -28.65, 85.56, 28.65], "M0,0 M28.45,0 C28.45,15.71,15.71,28.45,0,28.45 C-15.71,28.45,-28.45,15.71,-28.45,0 C-28.45,-15.71,-15.71,-28.45,0,-28.45 C15.71,-28.45,28.45,-15.71,28.45,0 M0,0 L80.36,0 C83.12,0,85.36,2.24,85.36,5 L85.36,28.45"],
    ["sharpcircleline", "\\draw (0,0) circle (1) -- (3,0) -- (3,1);", [-28.65, -28.65, 85.56, 28.65], "M0,0 M28.45,0 C28.45,15.71,15.71,28.45,0,28.45 C-15.71,28.45,-28.45,15.71,-28.45,0 C-28.45,-15.71,-15.71,-28.45,0,-28.45 C15.71,-28.45,28.45,-15.71,28.45,0 M0,0 L85.36,0 L85.36,28.45"],
    ["linecircle", "\\draw[rounded corners=5pt] (0,0)--(2,0) circle (1);", [-0.2, -28.65, 85.56, 28.65], "M0,0 L56.91,0 M85.36,0 C85.36,15.71,72.62,28.45,56.91,28.45 C41.19,28.45,28.45,15.71,28.45,0 C28.45,-15.71,41.19,-28.45,56.91,-28.45 C72.62,-28.45,85.36,-15.71,85.36,0 M56.91,0"],
    ["linerect", "\\draw[rounded corners=5pt] (0,0)--(2,0) rectangle (3,1);", [-0.2, -0.2, 85.56, 28.65], "M0,0 L56.91,0 M56.91,5 L56.91,23.45 C56.91,26.21,59.15,28.45,61.91,28.45 L80.36,28.45 C83.12,28.45,85.36,26.21,85.36,23.45 L85.36,5 C85.36,2.24,83.12,0,80.36,0 L61.91,0 C59.15,0,56.91,2.24,56.91,5 M85.36,28.45"],
    ["movemove", "\\draw[rounded corners=5pt] (0,0) (3,0)--(3,1)--cycle;", [-0.2, -0.2, 85.56, 28.65], "M0,0 M85.36,5 L85.36,23.45 C85.36,26.21,85.36,26.21,85.36,23.45 L85.36,5 C85.36,2.24,85.36,2.24,85.36,5"],
    ["dup", "\\draw[rounded corners=5pt] (0,0)--(1,0)--(1,0)--(1,1);", [-0.2, -0.2, 28.65, 28.65], "M0,0 L23.45,0 C26.21,0,28.45,2.24,28.45,5 L28.45,5 C28.45,2.24,28.45,2.24,28.45,5 L28.45,28.45"],
    ["nodeedge", "\\node (a) at (0,0) {A};\\node (b) at (3,1) {B};\\draw[rounded corners=5pt] (a)-|(b);", [-7.08, -6.75, 92.23, 35.2], "M7.28,0 L80.36,0 C83.12,0,85.36,2.24,85.36,5 L85.36,21.5"],
    ["nodethrough", "\\node (a) at (0,0) {A};\\draw[rounded corners=5pt] (-2,0)--(a)--(0,2);", [-57.11, -6.75, 7.08, 57.11], "M-56.91,0 L-7.28,0 M0,6.95 L0,56.91"],
    ["yneg", "\\draw[yscale=-1,rounded corners=5pt] (0,0) rectangle (1,2);", [-0.2, -57.11, 28.65, 0.2], "M0,0 M0,-5 L0,-51.91 C0,-54.67,2.24,-56.91,5,-56.91 L23.45,-56.91 C26.21,-56.91,28.45,-54.67,28.45,-51.91 L28.45,-5 C28.45,-2.24,26.21,0,23.45,0 L5,0 C2.24,0,0,-2.24,0,-5 M28.45,-56.91"],
  ];
  // (a path as points along it, its moves that draw nothing left out; the furthest a point of either is from the other)
  const along = (d) => {
    const out = []; let c = null, st = null;
    const run = (at) => { for (let i = 0; i <= 8; i++) out.push(at(i / 8)); };
    for (const [, op, v] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
      const a = c, p = (v.match(/-?[\d.]+/g) || []).map(Number), e = op === "Z" ? st : p.slice(-2);
      if (op === "M") st = e;
      else run((t) => [0, 1].map((k) => (op === "C" ? (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * p[k] + 3 * (1 - t) * t * t * p[k + 2] + t ** 3 * e[k] : a[k] + t * (e[k] - a[k]))));
      c = e;
    }
    return out;
  };
  const far = (A, B) => Math.max(...A.map((p) => Math.min(...B.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))));
  const bad = [];
  for (const [name, src, want, path] of ROUND) {
    const h = draw(src), b = box(h), ds = [...h.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1].replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => +x + b[0] + "," + (b[3] - +y)));
    // (1.6 pt: the points along a long curve are up to 3 pt apart; the witness's own path is exact below)
    const e = Math.max(far(along(ds.join("")), along(path)), far(along(path), along(ds.join(""))));
    if (!(e < 1.6) || want.some((v, q) => Math.abs(v - b[q]) > 0.05)) bad.push([name, +e.toFixed(2), b, want]);
  }
  check("rounded-corners-as-pgf", bad.length === 0, bad);
  // (every corner exactly: the witness's path, four curves; and a clip's, #19265)
  const four = "M0,46.91L0,10C0,4.48 4.48,0 10,0L46.91,0C52.43,0 56.91,4.48 56.91,10L56.91,46.91C56.91,52.43 52.43,56.91 46.91,56.91L10,56.91C4.48,56.91 0,52.43 0,46.91Z";
  check("rounded-rectangle-four-corners", draw("\\fill[rounded corners=10pt] (0,0) rectangle (2,2);").includes(four), draw("\\fill[rounded corners=10pt] (0,0) rectangle (2,2);"));
  check("rounded-clip-four-corners", new RegExp("<clipPath[^>]*><path d=\"[^\"]*" + four).test(draw("\\clip[rounded corners=10pt] (0,0) rectangle (2,2);\\fill[red] (-1,-1) rectangle (3,3);")), null);
  const NODES = [
    ["mid", "\\draw (0,0) rectangle (2,2) node[midway,name=A] {A};", [28.45, 28.45]],
    ["pos5", "\\draw (0,0) rectangle (2,2) node[pos=.5] (A) {A};", [28.45, 28.45]],
    ["pos25", "\\draw (0,0) rectangle (4,2) node[pos=.25] (A) {A};", [28.45, 14.23]],
    ["pos0", "\\draw (0,0) rectangle (4,2) node[pos=0] (A) {A};", [0.0, 0.0]],
    ["start", "\\draw (0,0) rectangle (4,2) node[at start] (A) {A};", [0.0, 0.0]],
    ["near", "\\draw (0,0) rectangle (4,2) node[near end] (A) {A};", [85.36, 42.68]],
    ["none", "\\draw (0,0) rectangle (4,2) node (A) {A};", [113.81, 56.91]],
    ["neg", "\\draw (4,2) rectangle (0,1) node[pos=.25] (A) {A};", [85.36, 49.79]],
    ["inline", "\\draw (0,0) rectangle node (A) {A} (8,2);", [113.81, 28.45]],
    ["inlinepos", "\\draw (0,0) rectangle node[pos=.25] (A) {A} (8,2);", [56.91, 14.23]],
    ["rot", "\\draw[rotate=30] (0,0) rectangle (4,2) node[midway] (A) {A};", [35.06, 53.09]],
    ["relc", "\\draw (1,1) rectangle +(2,2) node[midway] (A) {A};", [56.91, 56.91]],
    ["circ", "\\draw (1,1) circle (1) node[midway] (A) {A};", [0.0, 0.0]],
    ["circ2", "\\draw (0,0) -- (1,1) circle (1) node[midway] (A) {A};", [14.23, 14.23]],
    ["grid", "\\draw (0,0) grid (4,2) node[midway] (A) {A};", [0.0, 0.0]],
    ["after", "\\draw (0,0) rectangle (2,2) (5,5) node[midway] (A) {A};", [28.45, 28.45]],
    ["two", "\\draw (0,0) rectangle (4,2) node[midway] {B} node[pos=.75] (A) {A};", [85.36, 42.68]],
    ["cyc", "\\draw (0,0) -- (4,0) -- (4,2) -- cycle node[midway] (A) {A};", [56.91, 28.45]],
    ["hv", "\\draw (0,0) -| (4,2) node[pos=.25] (A) {A};", [56.91, 0.0]],
    ["hv5", "\\draw (0,0) -| (4,2) node[pos=.5] (A) {A};", [113.81, 0.0]],
    ["hvmid", "\\draw (0,0) |- (4,2) node[pos=.75] (A) {A};", [56.91, 56.91]],
    ["coordm", "\\draw (0,0) rectangle (4,2) coordinate[midway] (A);", [56.91, 28.45]],
    ["arc", "\\draw (0,0) arc (0:90:2) node[midway] (A) {A};", [-16.67, 40.24]],
    ["nodecorner", "\\node[draw] (n) at (0,0) {N};\\draw (n) rectangle (4,2) node[midway] (A) {A};", [56.91, 28.45]],
    ["moveonly", "\\draw (1,1) node[midway] (A) {A};", [0.0, 0.0]],
    ["plotmid", "\\draw plot coordinates {(0,0) (1,0) (3,2)} node[midway] (A) {A};", [0.0, 0.0]],
    ["linethenplot", "\\draw (0,0)--(0,2) plot coordinates {(1,0) (3,2)} node[midway] (A) {A};", [0.0, 28.45]],
    ["hvinline", "\\draw (0,0) -| node (A) {A} (4,2);", [113.81, 0.0]],
    ["vhinline", "\\draw (0,0) |- node[near end] (A) {A} (4,2);", [56.91, 56.91]],
    ["cycinline", "\\draw (0,0) -- (4,0) -- (4,2) -- node (A) {A} cycle;", [56.91, 28.45]],
    ["hvnodes", "\\node[draw] (a) at (0,0) {aaaa};\\node[draw] (b) at (4,2) {bb};\\draw (a) -| (b) node[pos=.25] (A) {A};", [63.67, 0.0]],
    ["hvnodes75", "\\node[draw] (a) at (0,0) {aaaa};\\node[draw] (b) at (4,2) {bb};\\draw (a) -| (b) node[pos=.75] (A) {A};", [113.81, 24.95]],
    ["arcr", "\\draw (1,0) arc (0:270:1) node[pos=.25] (A) {A};", [10.89, 26.29]],
    ["arce", "\\draw (1,0) arc[start angle=20,end angle=200,x radius=2,y radius=1] node[near end] (A) {A};", [-76.6, 2.29]],
    ["rectthenline", "\\draw (0,0) rectangle (1,1) -- (3,0) node[midway] (A) {A};", [56.91, 14.23]],
    ["circthenline", "\\draw (0,0) circle (1) -- (3,0) node[midway] (A) {A};", [42.68, 0.0]],
    ["roundmid", "\\draw[rounded corners=10pt] (0,0)--(2,0)--(2,2) node[midway] (A) {A};", [56.91, 28.45]],
    ["cycnodes", "\\node[draw] (a) at (0,0) {aaaa};\\draw (a) -- (4,0) -- (4,2) -- cycle node[midway] (A) {A};", [63.67, 28.45]],
    ["cyctwice", "\\draw (0,0) -- (4,0) -- cycle -- (0,3) node[midway] (A) {A};", [0.0, 42.68]],
  ];
  // (a finished to leaves the last segment as it was, a node inside it is on it; "cycle" ends where the next word begins)
  NODES.push(["to-after", "\\draw (0,0) to[bend left] (2,0) node[midway] (A) {A};", [0, 0]], ["line-then-to", "\\draw (0,0) -- (2,0) to[out=90,in=0] (2,2) node[midway] (A) {A};", [28.45, 0]],
    ["to-inside", "\\draw (0,0) to[bend left] node (A) {A} (2,0);", [28.45, 8.32]], ["cycle-circle", "\\draw (0,0) -- (2,0) -- (2,1) -- cycle circle (1) node[midway] (A) {A};", [28.45, 14.23]]);
  const off = [];
  for (const [name, src, want] of NODES) {
    let at; try { const h = draw(src + "\\draw (A.center) -- +(1pt,0);"), b = box(h), d = [...h.matchAll(/<path d="M(-?[\d.]+),(-?[\d.]+)/g)].at(-1); at = [+d[1] + b[0], b[3] - +d[2]]; } catch (e) { at = String(e.why ?? e.message); }
    if (typeof at === "string" || Math.hypot(at[0] - want[0], at[1] - want[1]) > 0.05) off.push([name, at, want]);
  }
  check("nodes-by-pos-as-tikz", off.length === 0, off);
  // (280 paths with nodes, closings, arcs, plots and grids, each with pdflatex's own path operators and node centres
  //  (pgf 3.1, uncompressed pages), operator for operator: test-fixtures/tikz-paths.json, [source, {name: centre}, path])
  {
    const off = [];
    const ops = (d) => { const out = []; for (const [, op, v] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) { const q = [op, ...(v.match(/-?[\d.]+/g) || []).map(Number)]; if (op === "M" && out.at(-1)?.[0] === "M") out.pop(); out.push(q); } if (out.at(-1)?.[0] === "M") out.pop(); return out; };
    for (const [src, at, path] of JSON.parse(readFileSync(new URL("test-fixtures/tikz-paths.json", import.meta.url), "utf8"))) {
      const h = draw(src), b = box(h);
      const got = ops([...h.replace(/<defs>.*?<\/defs>/g, "").matchAll(/<path d="([^"]+)"/g)].map((m) => m[1].replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => +x + b[0] + "," + (b[3] - +y))).join("")), want = ops(path);
      // (pgf's lengths are approximate, to 0.4%: a bend's control points, and what is rounded next to one)
      const tol = src.includes("bend") ? 0.4 : 0.12;
      const same = got.length === want.length && got.every((q, k) => q[0] === want[k][0] && q.slice(1).every((v, j) => Math.abs(v - want[k][j + 1]) < tol));
      // (a coordinate isn't drawn: its place is that of an empty node put at it)
      const cen = (h, n) => new RegExp('data-name="' + n + '" data-c="([-\\d.]+) ([-\\d.]+)"').exec(h);
      const c = Object.entries(at).filter(([n, w]) => { const m = cen(h, n) ?? cen(draw(src + "\\node (probe) at (" + n + ") {};"), "probe"); return !m || Math.abs(+m[1] - w[0]) > tol || Math.abs(+m[2] - w[1]) > tol; });
      if (!same || c.length) off.push([src, c, same ? "" : got]);
    }
    check("paths-and-nodes-as-pgf", off.length === 0, off.slice(0, 3));
  }
  // (a coordinate's labels are drawn, where TikZ puts them: X over the rectangle's middle, below a \coordinate)
  const lab = draw("\\draw (0,0) rectangle (2,2) coordinate[midway,label=above:X] (M);"), lab2 = draw("\\coordinate[label=below:X] (A) at (1,1);\\draw (A)--(2,2);");
  const centre = (h) => /data-c="([-\d.]+) ([-\d.]+)"/.exec(h)?.slice(1).map(Number) ?? [NaN, NaN];
  check("coordinate-label", near(centre(lab)[0], 28.45, 0.1) && near(centre(lab)[1], 28.45 + 6.95, 0.3) && near(centre(lab2)[1], 28.45 - 6.95, 0.3), [centre(lab), centre(lab2)]);
  // (TeX's largest length bounds the radius, and a rounded corner's points are held to the picture's limit)
  check("rounded-radius-bound", /16383\.99pt/.test(named("\\draw[rounded corners=17000pt] (0,0)--(1,0)--(1,1);") ?? "") && named("\\draw[rounded corners=1200pt] (0,0)--(20pt,0)--(20pt,20pt);") === null, named("\\draw[rounded corners=17000pt] (0,0)--(1,0)--(1,1);"));
  check("rounded-output-bound", /a point farther than/.test(named("\\draw[rounded corners=10pt] (2845275pt,0)--(2845274pt,0)--(2845274pt,1pt);") ?? ""), named("\\draw[rounded corners=10pt] (2845275pt,0)--(2845274pt,0)--(2845274pt,1pt);"));
  // (a document's own cmyk and gray colours mix in their models in a picture, the last definition of a name the one used)
  const docInk = (defs, c) => /fill="(rgb\([^)]*\))"/.exec(new Engine().update("\\documentclass{article}\\usepackage{tikz}" + defs + "\\begin{document}\n\\begin{tikzpicture}\\fill[" + c + "] (0,0) rectangle (1,1);\\end{tikzpicture}\n\\end{document}").chunks.join(""))?.[1];
  const ink = "\\definecolor{ink}{cmyk}{1,0,0,.5}";
  const inks = [docInk(ink, "ink!50!olive"), docInk(ink, "ink"), docInk(ink + "\\definecolor{ink}{rgb}{1,0,0}", "ink!50!olive"), docInk("\\definecolor{g}{gray}{.5}", "g!50!olive")];
  check("document-cmyk-in-a-mix", JSON.stringify(inks) === JSON.stringify(["rgb(0,128,0)", "rgb(0,128,128)", "rgb(191,64,0)", "rgb(128,128,0)"]), inks);
  // (#19298, #19281: olive is a cmyk colour to xcolor, so its mixes are made there)
  const mixes = { "white!50!olive": [191, 191, 64], "olive!50": [191, 191, 64], "ink!50!olive": [0, 128, 0], "olive!50!ink": [0, 128, 0], "olive!30!red": [217, 38, 0], "red!30!olive": [166, 89, 0], "olive!70!black": [89, 89, 0], "olive": [128, 128, 0], "olive!50!cyan": [64, 191, 64] };
  const wrong = Object.entries(mixes).filter(([c, v]) => { const g = /fill="rgb\((.*?)\)"/.exec(draw("\\definecolor{ink}{cmyk}{1,0,0,.5}\\fill[" + c + "] (0,0) rectangle (1,1);")); return !g || g[1] !== v.join(","); });
  check("olive-mixes-in-cmyk", wrong.length === 0, wrong);
});

// ---- the bounding box as TeX's: [name, source, TeX's x0 y0 x1 y1 in pt], within 0.05 pt (our numbers are to 0.01).
// Measured with \usetikzlibrary{arrows.meta} loaded, as the preview takes it to be (#18040: its tips widen the box)
const TEX = [
  ["line", "\\draw (0,0) -- (2,1);", [-0.2, -0.2, 57.10548, 28.65274]],
  // (Dec 18 2026: \par in a picture, a blank line or written, is nothing to TikZ (32 scoreboard documents had a picture
  //  the preview stopped on for it))
  ["par-blank-line", "\\draw (0,0) -- (2,1);\n\n\\draw (3,0) -- (4,2);", [-0.2, -0.2, 114.01097, 57.10548]],
  ["par-written", "\\par\\draw (0,0) -- (1,1);\\par\\par", [-0.2, -0.2, 28.65274, 28.65274]],
  // (#18035: \par or a blank line where the path reads its next operation: after a point, between operations, before
  //  a node or the ;, after the options. pdflatex 3.1.11a's boxes)
  ["par-in-path", "\\draw (0,0) \\par -- (1,1);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["par-in-path-blank-line", "\\draw (0,0)\n\n-- (1,1);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["par-in-path-between", "\\draw (0,0) -- (1,1) \\par -- (2,0) \\par\\par -- (2,2);", [-0.2, -0.2, 57.10548, 57.10548]],
  ["par-in-path-before-end", "\\draw (0,0) -- (1,1) \\par;", [-0.2, -0.2, 28.65274, 28.65274]],
  ["par-in-path-after-options", "\\draw[thick] \\par\\par (0,0) circle (1);", [-28.85274, -28.85274, 28.85274, 28.85274]],
  ["par-in-path-before-node", "\\draw (0,0) rectangle (1,1) \\par node[above] {x};", [-0.2, -0.2, 34.42462, 39.62424]],
  // (Codex on #18562: a braced \foreach body may hold a \par in its path; a \par between the path's option groups is
  //  skipped too)
  ["par-in-path-foreach-braced", "\\foreach \\x in {1,2} {\\draw (\\x,0) \\par -- (\\x,1);}", [28.25275, -0.2, 57.10548, 28.65274]],
  ["par-in-path-foreach-braced-blank-line", "\\foreach \\x in {1,2} {\\draw (\\x,0)\n\n-- (\\x,1);}", [28.25275, -0.2, 57.10548, 28.65274]],
  ["par-between-option-groups", "\\draw[red] \\par [thick] (0,0) -- (1,1);", [-0.4, -0.4, 28.85274, 28.85274]],
  ["par-between-option-groups-blank-line", "\\draw[red]\n\n[thick] (0,0) -- (1,1);", [-0.4, -0.4, 28.85274, 28.85274]],
  // (#18040: with arrows.meta loaded, the legacy tips (to, stealth, latex) still add nothing to the box)
  ["legacy-to-meta", "\\draw[-to] (0,0) -- (1,0);", [-0.2, -0.2, 28.65274, 0.2]],
  ["legacy-stealth-meta", "\\draw[-stealth] (0,0) -- (1,0);", [-0.2, -0.2, 28.65274, 0.2]],
  ["legacy-latex-meta", "\\draw[-latex] (0,0) -- (1,0);", [-0.2, -0.2, 28.65274, 0.2]],
  ["meta-Stealth", "\\draw[-Stealth] (0,0) -- (1,0);", [-0.2, -1.79999, 28.65274, 1.79999]],
  // (Codex on #18630: > and >> are the default tip as the path ends, the last >= read, a style's too; >> takes its width)
  ["default-tip-late", "[>=stealth] \\draw[->,>=Stealth] (0,0) -- (1,0);", [-0.2, -1.79999, 28.65274, 1.79999]],
  ["default-tip-late-style", "[>=stealth] \\tikzset{myarr/.style={->,>=Stealth}} \\draw[myarr] (0,0) -- (1,0);", [-0.2, -1.79999, 28.65274, 1.79999]],
  ["default-tip-legacy", "\\draw[>=latex,->] (0,0) -- (1,0);", [-0.2, -0.2, 28.65274, 0.2]],
  ["default-tip-meta", "\\draw[>=Latex,->] (0,0) -- (1,0);", [-0.2, -1.79999, 28.65274, 1.79999]],
  ["doubled-legacy-default", "\\draw[>=stealth,->>] (0,0) -- (1,0);", [-0.2, -0.2, 28.65274, 0.2]],
  ["doubled-legacy-default-start", "\\draw[>=stealth,<<-] (0,0) -- (1,0);", [-0.2, -0.2, 28.65274, 0.2]],
  ["doubled-legacy-default-arrows", "\\draw[>=stealth,arrows={->>}] (0,0) -- (1,0);", [-0.2, -0.2, 28.65274, 0.2]],
  ["doubled-meta-default", "\\draw[>=Stealth,->>] (0,0) -- (1,0);", [-0.2, -1.79999, 28.65274, 1.79999]],
  // (shapes.geometric's regular polygon: sides, text and minimum sizes, rotation, an edge cut at its border, its compass
  //  and angle anchors, a style as a document writes it, not drawn; pdflatex 3.1.11a with shapes.geometric loaded)
  ["poly-triangle-text", "\\node[regular polygon, regular polygon sides=3, draw, inner sep=1pt] {x};", [-9.11346, -5.34618, 9.11346, 10.49236]],
  ["poly-triangle-min-width", "\\node[regular polygon, regular polygon sides=3, draw, minimum width=0.9cm, inner sep=1pt] {};", [-11.2883, -6.60182, 11.2883, 13.00365]],
  ["poly-square-wide-text", "\\node[regular polygon, regular polygon sides=4, draw] {WWW};", [-26.71753, -26.71753, 26.71753, 26.71753]],
  ["poly-pentagon-default", "\\node[regular polygon, draw] {x};", [-10.12825, -8.64545, 10.12825, 10.6391]],
  ["poly-hexagon-text", "\\node[regular polygon, regular polygon sides=6, draw, inner sep=1pt] {x};", [-6.14194, -5.34587, 6.14194, 5.34587]],
  ["poly-octagon-min-height", "\\node[regular polygon, regular polygon sides=8, draw, minimum height=1cm] {};", [-13.34293, -13.34293, 13.34293, 13.34293]],
  ["poly-rotate", "\\node[regular polygon, regular polygon sides=5, regular polygon rotate=20, draw, minimum width=1cm, inner sep=1pt] {};", [-14.41766, -13.8752, 11.99422, 13.56847]],
  ["poly-shape-key", "\\node[shape=regular polygon, regular polygon sides=6, draw, thick, minimum size=1cm] {};", [-14.62636, -12.72041, 14.62636, 12.72041]],
  ["poly-edge-cut", "\\node[regular polygon, regular polygon sides=3, draw, minimum width=0.9cm] (a) at (0,0) {}; \\coordinate (t) at (0,2); \\draw (a) -- (2,0) (a) -- (t) (a) -- (-1.5,-1);", [-42.8791, -28.65274, 57.10548, 57.10548]],
  ["poly-anchors", "\\node[regular polygon, regular polygon sides=6, minimum width=1cm] (a) {}; \\fill (a.north east) circle (1pt) (a.200) circle (1pt) (a.west) circle (1pt);", [-15.45772, -12.32042, 14.22636, 12.32042]],
  ["poly-style", "\\tikzset{dagobs/.style={regular polygon, regular polygon sides=3, draw=black, thick, minimum width=0.9cm, inner sep=1pt}} \\node[dagobs] (u) at (0,0) {$U$}; \\node[dagobs] (v) at (2,0) {$V$}; \\draw[->] (u) -- (v);", [-12.54707, -7.51033, 69.62097, 14.62067]],
  ["poly-not-drawn", "\\node[regular polygon, regular polygon sides=6, minimum width=1cm] {}; \\draw (0,0) -- (0.1,0);", [-14.22636, -12.32042, 14.22636, 12.32042]],
  ["poly-rounded", "\\node[draw, regular polygon, regular polygon sides=3, rounded corners=4pt, minimum size=40pt] {};", [-17.52055, -10.2, 17.52055, 20.2]],
  // (every shape's minimum width and height are 1pt unless set: an empty node with no inner sep is no smaller)
  ["poly-empty-min-size", "\\node[draw, regular polygon, inner sep=0pt] {};", [-0.67552, -0.6045, 0.67552, 0.7]],
  ["node-empty-min-size", "\\node[draw, inner sep=0pt] {}; \\node[draw, circle, inner sep=0pt] {};", [-0.7, -0.7, 0.7, 0.7]],
  ["poly-min-size-zero", "\\node[draw, regular polygon, inner sep=0pt, minimum size=0pt] {};", [-0.2, -0.2, 0.2, 0.2]],
  // (Dec 18 2026: \useasboundingbox, and the option use as bounding box: its path, not drawn unless asked, joins the box
  //  as it stands and then fixes it: later paths, nodes and bounding boxes don't change it, until the end of the scope it
  //  was in (75 pictures of the scoreboard's TikZ cluster stopped on it))
  ["ubox-after", "\\useasboundingbox (0,0) rectangle (1,1); \\draw (-1,-1) -- (2,2);", [0, 0, 28.45274, 28.45274]],
  ["ubox-before-inside", "\\draw (0,0) -- (4,4); \\useasboundingbox (1,1) rectangle (2,2);", [-0.2, -0.2, 114.01097, 114.01097]],
  ["ubox-before-and-after", "\\draw (0,0) -- (1,1); \\useasboundingbox (2,2) rectangle (3,3); \\draw (5,5) -- (6,6);", [-0.2, -0.2, 85.35823, 85.35823]],
  ["ubox-option", "\\path[use as bounding box] (0,0) rectangle (2,1); \\draw (0,0) -- (5,5);", [0, 0, 56.90549, 28.45274]],
  ["ubox-twice", "\\useasboundingbox (0,0) rectangle (1,1); \\useasboundingbox (2,2) rectangle (3,3); \\draw (4,4) -- (5,5);", [0, 0, 28.45274, 28.45274]],
  ["ubox-node-after", "\\useasboundingbox (0,0) rectangle (1,1); \\node[draw] at (3,3) {x};", [0, 0, 28.45274, 28.45274]],
  ["ubox-drawn", "\\draw[use as bounding box] (0,0) rectangle (1,1); \\draw (2,2) -- (3,3);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["ubox-scope-ends", "\\begin{scope}\\useasboundingbox (0,0) rectangle (1,1);\\end{scope} \\draw (2,2) -- (3,3);", [0, 0, 85.55823, 85.55823]],
  // (round 2, the Codex review and the coordinator's narrow of #18032, each TeX's box from pdflatex: a box alone; \foreach's
  //  passes each a group; the path's own nodes in it; a path with no segment; the key on a scope or a node does nothing;
  //  a style appended to the key; a plot's variable kept; a drawn node at the path's end; an undrawn path before it,
  //  and any undrawn path, reserving its space)
  ["ubox-alone", "\\useasboundingbox (0,0) rectangle (2,1);", [0, 0, 56.90549, 28.45274]],
  ["ubox-foreach", "\\foreach \\x in {1,2} \\draw[use as bounding box] (0,0) -- (\\x,\\x);", [-0.2, -0.2, 57.10548, 57.10548]],
  ["ubox-foreach-after", "\\foreach \\x in {1,2} \\draw[use as bounding box] (0,0) -- (\\x,\\x); \\draw (0,0) -- (3,3);", [-0.2, -0.2, 85.55823, 85.55823]],
  ["ubox-node-on-path", "\\useasboundingbox (0,0) rectangle (1,1) node[minimum size=20pt] {}; \\draw (0,0) -- (2,2);", [0, 0, 38.45274, 38.45274]],
  ["ubox-empty-path", "\\draw (0,0) -- (1,1); \\useasboundingbox; \\draw (0,0) -- (2,2);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["ubox-scope-option", "\\begin{scope}[use as bounding box]\\draw (0,0) -- (1,1); \\draw (0,0) -- (2,2);\\end{scope}", [-0.2, -0.2, 57.10548, 57.10548]],
  ["ubox-node-option", "\\node[draw,use as bounding box,minimum size=20pt] {}; \\draw (0,0) -- (2,2);", [-10.2, -10.2, 57.10548, 57.10548]],
  ["ubox-style", "\\tikzset{use as bounding box/.append style={draw}} \\useasboundingbox (0,0) rectangle (1,1); \\draw (2,2) -- (3,3);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["ubox-plot-variable", "\\foreach \\t in {1} \\useasboundingbox[draw,variable=\\t,samples=2,domain=0:1] plot (\\t,\\t);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["ubox-drawn-node", "\\draw[use as bounding box] (0,0) -- (2,1) node[right, minimum size=20pt] {}; \\draw (5,5) -- (6,6);", [-0.2, -0.2, 77.10548, 38.45274]],
  ["ubox-undrawn-before", "\\path (0,0) rectangle (4,3); \\draw[use as bounding box] (0,0) -- (2,1);", [-0.2, -0.2, 113.81097, 85.35823]],
  ["undrawn-path-reserves", "\\path (-1,-1) -- (0,0); \\draw (0,0) -- (1,1);", [-28.45274, -28.45274, 28.65274, 28.65274]],
  // (round 2: a .style of the document's replaces the key, so nothing is fixed and a later path grows the box; .style
  //  then .append style, the same)
  ["ubox-style-replaces", "\\tikzset{use as bounding box/.style={draw}} \\useasboundingbox (0,0) rectangle (1,1); \\draw (2,2) -- (3,3);", [-0.2, -0.2, 85.55823, 85.55823]],
  ["ubox-style-then-append", "\\tikzset{use as bounding box/.style={draw}, use as bounding box/.append style={red}} \\useasboundingbox (0,0) rectangle (1,1); \\draw (2,2) -- (3,3);", [-0.2, -0.2, 85.55823, 85.55823]],
  // (plot, Nov 27 2026: the bounding box as pgf's, its curves' control points in it; \x^2 at -1 is -1, as pgfmath
  //  reads -1^2; a stray ) as pgfmath reads it)
  ["plot-smooth-stray", "\\draw[smooth, samples=9, domain=-1.5:1.5] plot (\\x, {(\\x)^2)});", [-42.8791, -0.2, 42.8791, 64.21866]],
  ["plot-x-squared", "\\draw[domain=-1:1, samples=5] plot (\\x, \\x^2);", [-28.65274, -28.65274, 28.65274, 28.65274]],
  ["plot-coords-smooth", "\\draw[smooth] plot coordinates {(0,0) (1,1) (2,0) (3,1)};", [-0.2, -0.2, 85.55823, 28.65274]],
  ["plot-line-to", "\\draw (0,-1) -- plot[domain=0:1, samples=3] (\\x, {(\\x)^2});", [-0.2, -28.65274, 28.65274, 28.65274]],
  // (Dec 2 2026, a review's cases: TikZ's samples (\foreach's "..." in TeX's fixed point: the default domain stops at
  //  4.583, 24 points; samples=2.5 isn't rounded), samples at written in as text (1+2 in \x^2 is 5; 1cm is a length), a
  //  range's precision, the plot's own shift, + points in plot coordinates, a stray ) in the x part)
  ["plot-default-domain", "\\draw plot (\\x,\\x);", [-142.46371, -142.46371, 130.61172, 130.61172]],
  ["plot-samples-fractional", "\\draw[domain=0:1,samples=2.5] plot (\\x,\\x);", [-0.2, -0.2, 19.1695, 19.1695]],
  ["plot-samples-at-text", "\\draw[samples at={1+2,4}] plot (\\x,{\\x^2});", [85.15823, 142.06372, 114.01097, 455.4439]],
  ["plot-samples-at-units", "\\draw[x=2cm,samples at={1cm,2cm}] plot (\\x,0);", [28.25275, -0.2, 57.1055, 0.2]],
  ["plot-local-shift", "\\draw (0,0) -- (0,0.1); \\draw plot[yshift=1cm] coordinates {(0,0) (1,0)};", [-0.2, -0.2, 28.65274, 28.65274]],
  ["plot-relative", "\\draw (3,2) -- plot coordinates {+(1,0) +(0,1)};", [85.15823, 56.70549, 114.01097, 85.55823]],
  // (an empty plot: the current point kept, + and ++ after it from the origin (#3587))
  ["plot-empty-then-rel", "\\draw (0,0) -- (1,0) plot coordinates {} -- +(0,1);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["plot-empty-then-rel-off-origin", "\\draw (2,3) -- (1,1) plot coordinates {} -- +(0,1);", [-0.2, 28.25275, 57.10548, 85.55823]],
  ["plot-empty-then-rel-endpoint", "\\draw (1,0) -- (2,0) plot coordinates {} -- +(0,1);", [-0.2, -0.2, 57.10548, 28.65274]],
  ["plot-empty-then-relrel", "\\draw (2,3) -- (1,1) -- plot coordinates {} ++(1,0) -- +(0,1);", [28.25275, -0.2, 57.10548, 85.55823]],
  ["plot-stray-paren-x", "\\draw[domain=1:2,samples=2] plot ({1+2)*\\x},\\x);", [85.15823, 28.25275, 170.91646, 57.10548]],
  ["plot-samples-at-range", "\\draw[samples at={0,0.125,...,0.5}] plot ({8*\\x},0);", [-0.2, -0.2, 114.01097, 0.2]],
  ["thickline", "\\draw[line width=4pt] (0,0) -- (2,0);", [-2.0, -2.0, 58.90549, 2.0]],
  ["arrow", "\\draw[->] (0,0) -- (2,0);", [-0.2, -2.59998, 57.10548, 2.59998]],
  ["stealth", "\\draw[-Stealth] (0,0) -- (2,0);", [-0.2, -1.79999, 57.10548, 1.79999]],
  ["circle", "\\draw (1,1) circle (1);", [-0.2, -0.2, 57.10548, 57.10548]],
  ["arc", "\\draw (1,0) arc (0:90:1);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["arc2", "\\draw (1,0) arc (0:135:1);", [-20.31914, -0.2, 28.65274, 28.65274]],
  ["ellipse", "\\draw (0,0) ellipse (2 and 1);", [-57.10548, -28.65274, 57.10548, 28.65274]],
  ["scale-rotate", "\\draw[scale=2, rotate=30] (0,0) -- (1,0);", [-0.2, -0.2, 49.48172, 28.65274]],
  ["rotate-scale", "\\draw[rotate=30, scale=2] (0,0) -- (1,0);", [-0.2, -0.2, 49.48172, 28.65274]],
  ["shift-rotate", "\\draw[shift={(1,0)}, rotate=90] (1,0) -- (2,0);", [28.25275, 28.25275, 28.65274, 57.10548]],
  ["rotate-shift", "\\draw[rotate=90, shift={(1,0)}] (1,0) -- (2,0);", [-0.2, 56.70549, 0.2, 85.55823]],
  ["polar-xy", "\\draw[x=2cm,y=1cm] (0,0) -- (90:1);", [-0.2, -0.2, 0.2, 28.65274]],
  ["polar-xy30", "\\draw[x=2cm,y=1cm] (0,0) -- (30:1) -- (150:1);", [-49.48174, -0.2, 49.48174, 14.42636]],
  ["polar-units", "\\draw[x=2cm,y=1cm] (0,0) -- (90:1cm) -- (0:1cm);", [-0.2, -0.2, 28.65274, 28.65274]],
  ["round-half", "\\draw (0,0) -- (1,{round(-2.5)}) -- ({round(2.5)},0);", [-0.2, -85.55823, 85.55823, 0.2]],
  ["arc-offquarter", "\\draw[thick] (3,0) arc (-30:200:1);", [30.70416, -0.4, 93.61511, 47.1241]],
  ["arc-options", "\\draw (0,-2) arc [start angle=180, end angle=360, radius=1];", [-0.2, -85.55823, 57.10548, -56.70549]],
  ["scale-xshift", "\\draw[scale=2, xshift=1cm] (1,0) -- (1,1);", [113.61098, -0.2, 114.01097, 57.10548]],
  ["xshift-scale", "\\draw[xshift=1cm, scale=2] (1,0) -- (1,1);", [85.15823, -0.2, 85.55823, 57.10548]],
  ["xscale-yshift", "\\draw[xscale=3, yshift=1cm] (1,0) -- (2,1);", [85.15823, 28.25275, 170.91646, 57.10548]],
  ["yshift-yscale", "\\draw[yshift=1cm, yscale=3] (1,0) -- (2,1);", [28.25275, 28.25275, 57.10548, 114.01097]],
  ["xscale", "\\draw[xscale=2] (0,0) circle (1);", [-57.10548, -28.65274, 57.10548, 28.65274]],
  ["relplus", "\\draw (1,1) -- +(1,0) -- +(0,1);", [28.25275, 28.25275, 57.10548, 57.10548]],
  ["relplusplus", "\\draw (1,1) -- ++(1,0) -- ++(0,1);", [28.25275, 28.25275, 57.10548, 57.10548]],
  ["to", "\\draw (0,0) to[out=90,in=180] (2,1);", [-0.2, -0.2, 57.10548, 28.65274]],
  ["bend", "\\draw (0,0) to[bend left] (2,0);", [-0.2, -0.2, 57.10548, 11.2957]],
  ["controls", "\\draw (0,0) .. controls (1,2) and (2,2) .. (3,0);", [-0.2, -0.2, 85.55823, 57.10548]],
  ["grid", "\\draw[step=0.5] (0.2,0.2) grid (1.7,1.3);", [5.49046, 5.49046, 48.56956, 37.18864]],
  ["polar", "\\draw (0,0) -- (30:2);", [-0.2, -0.2, 49.48172, 28.65274]],
  ["units", "\\draw (0,0) -- (1cm,20pt);", [-0.2, -0.2, 28.65274, 20.2]],
  ["xunit", "\\draw[x=2cm] (0,0) -- (1,1);", [-0.2, -0.2, 57.1055, 28.65274]],
  ["foreach", "\\foreach \\x in {0,0.5,...,2} \\draw (\\x,0) -- (\\x,\\x);", [-0.2, -0.2, 57.10548, 57.10548]],
  ["rect", "\\draw (1,1) rectangle (3,2);", [28.25275, 28.25275, 85.55823, 57.10548]],
  ["cycle", "\\draw (0,0) -- (1,0) -- (1,1) -- cycle;", [-0.2, -0.2, 28.65274, 28.65274]],
  ["hv", "\\draw (0,0) |- (2,1) -| (3,0);", [-0.2, -0.2, 85.55823, 28.65274]],
  ["latex", "\\draw[-Latex] (0,0) -- (2,0);", [-0.2, -1.79999, 57.10548, 1.79999]],
  ["bar", "\\draw[|-|] (0,0) -- (2,0);", [-0.2, -2.29999, 57.10548, 2.29999]],
  ["dbl", "\\draw[->>] (0,0) -- (2,0);", [-0.2, -2.59998, 57.10548, 2.59998]],
  ["toThick", "\\draw[->, ultra thick] (0,0) -- (2,0);", [-0.8, -5.36774, 57.70549, 5.36774]],
  ["stealthThick", "\\draw[-Stealth, ultra thick] (0,0) -- (2,0);", [-0.8, -3.825, 57.70549, 3.825]],
  ["both", "\\draw[<->] (0,0) -- (2,0);", [-0.2, -2.59998, 57.10548, 2.59998]],
  ["diag", "\\draw[->] (0,0) -- (2,2);", [-0.2, -0.2, 57.27318, 57.27318]],
  ["fillnoline", "\\fill (0,0) rectangle (1,1);", [0.0, 0.0, 28.45274, 28.45274]],
  ["gridcorner", "\\draw[step=1] (0.2,0.2) grid (0.8,0.8);", [5.49046, 5.49046, 28.65274, 28.65274]],
];
// (an empty plot that starts the path leaves no point: a relative point, a curve or a bend after it is said, as master
//  says it, not drawn from a guess (the review of #16295: TikZ goes on from the origin there; the preview doesn't yet))
section("empty-plot-first", () => {
  const said = ["\\draw plot coordinates {} +(1,0) -- +(0,1);", "\\draw plot coordinates {} .. controls +(1,0) and +(0,1) .. +(2,1) (3,3) -- (4,4);", "\\draw plot coordinates {} |- +(1,2);", "\\draw plot coordinates {} -| +(1,2);"]
    .map((src) => { try { draw(src); return [src, "drawn"]; } catch (e) { return [src, e instanceof TikzError && !/internal/.test(e.message) ? "said" : "INTERNAL " + e.message]; } });
  check("empty-plot-first-then-relative-said", said.every(([, r]) => r === "said"), said);
});
section("tex-boxes", () => {
  const bad = [];
  for (const [name, src, t] of TEX) {
    let b; try { b = box(draw(src)); } catch (e) { bad.push([name, String(e.message)]); continue; }
    const d = Math.max(...b.map((v, q) => Math.abs(v - t[q])));
    if (!(d <= 0.05)) bad.push([name, b, t, +d.toFixed(3)]);
  }
  check("tex-bounding-boxes", bad.length === 0 && TEX.length === 123, bad);
  // (#18035: a \par inside an operation, after -- before its point, is TeX's error ("Cannot parse this coordinate"):
  //  named, not drawn)
  // (Codex on #18562: an UNBRACED \foreach body is \pgffor@next's argument, which can't hold a paragraph: TeX stops,
  //  "Paragraph ended before \pgffor@next was complete"; the preview names it, as master did, never draws it)
  for (const [n, src] of [["par", "\\foreach \\x in {1,2} \\draw (\\x,0) \\par -- (\\x,1);"], ["blank-line", "\\foreach \\x in {1,2} \\draw (\\x,0)\n\n-- (\\x,1);"]])
    check("par-in-unbraced-foreach-named-" + n, /unbraced \\foreach body/.test(named(src) ?? ""), named(src));
  check("par-inside-operation-named", typeof named("\\draw (0,0) -- \\par (1,1);") === "string", named("\\draw (0,0) -- \\par (1,1);"));
  // (#18672: a doubled tip is two of the path's default tip, the second as far behind as pdflatex 3.1.11a puts it, read off
  //  its PDF at lines of 0.4, 0.8, 1.2 and 1.6 pt; at either end)
  const heads = (src) => { const m = /<marker[\s\S]*?<\/marker>/.exec(draw(src))?.[0] ?? "", ps = [...m.matchAll(/<path (?:transform="translate\(-([\d.]+) 0\)" )?(d="[^"]*")/g)]; return [ps.length, ps[0]?.[1], ps.length > 1 && ps[0][2] === ps[1][2], ps.at(-1)?.[2]]; };
  const LW = [0.4, 0.8, 1.2, 1.6];
  for (const [d, ...gaps] of [["", 2.48, 3.36, 4.24, 5.12], ["to", 1.82, 2.59, 3.36, 4.13], ["Stealth", 4.8, 6.6, 8.4, 10.2], ["Latex", 4.8, 6.6, 8.4, 10.2], ["Triangle", 3.585, 4.832, 6.08, 7.327], ["latex", 4, 5.2, 6.4, 7.6], ["stealth", 3.2, 4.16, 5.12, 6.08], ["|", 0.4, 0.8, 1.2, 1.6]]) {
    const src = (w, a) => "\\draw[line width=" + w + "pt," + (d && ">=" + d + ",") + a + "] (0,0) -- (3,0);";
    const bad = LW.flatMap((w, k) => ["->>", "<<-", "<<->>", "|->>"].map((a) => [w, a, heads(src(w, a)), heads(src(w, "->"))]).filter(([, , h, one]) => !(h[0] === 2 && Math.abs(h[1] - gaps[k]) < 0.006 && h[2] && one[0] === 1 && one[3] === h[3])));
    check("doubled-tip-" + (d || "default"), bad.length === 0, bad);
  }
  // (a Triangle: its outline's corners and its picture's height, read off the same PDFs)
  { const got = LW.map((w) => { const h = draw("\\draw[line width=" + w + "pt,>=Triangle,->] (0,0) -- (2,0);"), p = /<marker[^>]*><path d="M(\S+) 0L(\S+) (\S+)L(\S+) (\S+)Z"/.exec(h)?.slice(1).map(Number), b = /data-box="([^"]*)"/.exec(h)[1].split(" ").map(Number); return p && [p[0] - p[1], p[2], b[3] - b[1]]; });
    const want = [[2.985, 1.77, 4.14], [3.633, 2.19, 5.58], [4.28, 2.61, 7.02], [4.927, 3.03, 8.46]];
    check("triangle-tip", got.every((g, k) => g?.every((x, j) => Math.abs(x - want[k][j]) < 0.016)), got); }
  // (what is painted, not only the box (Codex on #18032: a change that painted no bounding path passed the boxes):
  //  \useasboundingbox paints nothing, its draw or a style's draw paints it, a path outside the fixed box is painted)
  const painted = (src) => (draw(src).match(/<path /g) || []).length;
  const paints = [["\\useasboundingbox (0,0) rectangle (2,1);", 0], ["\\useasboundingbox (0,0) rectangle (1,1); \\draw (-1,-1) -- (2,2);", 1],
    ["\\path[use as bounding box] (0,0) rectangle (2,1); \\draw (0,0) -- (5,5);", 1], ["\\draw[use as bounding box] (0,0) rectangle (1,1); \\draw (2,2) -- (3,3);", 2],
    ["\\tikzset{use as bounding box/.append style={draw}} \\useasboundingbox (0,0) rectangle (1,1); \\draw (2,2) -- (3,3);", 2], ["\\path (-1,-1) -- (0,0); \\draw (0,0) -- (1,1);", 1]];
  const wrongPaint = paints.map(([src, n]) => [src, painted(src), n]).filter(([, got, n]) => got !== n);
  check("ubox-painted", wrongPaint.length === 0, wrongPaint);
  // (round 2: a box fixed while still empty: TeX's own box is pgf's empty one (16000pt, 16000pt, -16000pt, -16000pt), and
  //  the page reserves 0 x 0 for the picture (pdflatex: the tikzpicture's \hbox is 0.0pt wide, high and deep) while
  //  everything after it is painted, outside: the preview reserves 0 0 0 0 and paints it, never "an empty picture")
  const emptyFirst = [["\\useasboundingbox; \\draw (0,0) -- (3,3);", 1], ["\\path[use as bounding box]; \\draw (0,0) -- (3,3);", 1],
    ["\\useasboundingbox; \\node[draw, minimum size=20pt] at (1,1) {};", 1], ["\\useasboundingbox; \\draw (2,1) -- (3,3);", 1]];
  const wrongEmpty = emptyFirst.map(([src, n]) => { try { const h = draw(src); return [src, box(h).join(" "), painted(src), n]; } catch (e) { return [src, String(e.why || e.message), -1, n]; } })
    .filter(([, b, got, n]) => b !== "0 0 0 0" || got !== n);
  check("ubox-fixed-empty-paints", wrongEmpty.length === 0, wrongEmpty);
  // (the transform order TeX applies: the last option first. shift then rotate is not rotate then shift)
  const tb = (n) => TEX.find((r) => r[0] === n)[2];
  check("transform-order-pinned", tb("shift-rotate")[1] > 28 && tb("rotate-shift")[1] > 56 && tb("scale-xshift")[0] > 113 && tb("xshift-scale")[0] < 86, null);
});

// ---- geometry the box doesn't show
{
  // + doesn't move the reference point, ++ does: (1,1) -- +(1,0) -- +(0,1) ends at (1,2); with ++ at (2,2)
  section("relative-plus", () => {
    const p1 = points(draw("\\draw (1,1) -- +(1,0) -- +(0,1);")), p2 = points(draw("\\draw (1,1) -- ++(1,0) -- ++(0,1);"));
    check("relative-plus", near(p1[2][0], CM) && near(p1[2][1], 2 * CM), p1);
    check("relative-plusplus", near(p2[2][0], 2 * CM) && near(p2[2][1], 2 * CM), p2);
  });
  // a scope's transform and styles stay in it; the path after it is as if it weren't there
  section("scope-isolation", () => {
    const sc = draw("\\begin{scope}[shift={(5,5)}, my/.style={red}] \\draw[my] (0,0) -- (1,0); \\end{scope} \\draw (0,0) -- (1,0);");
    const paths = [...sc.matchAll(/<path d="([^"]+)" fill="none" stroke="([^"]+)"/g)];
    check("scope-isolation", paths.length === 2 && paths[0][2] === "rgb(255,0,0)" && paths[1][2] === "rgb(0,0,0)" && named("\\begin{scope}[my/.style={red}] \\end{scope} \\draw[my] (0,0) -- (1,0);") === "an option the preview doesn't draw: my", paths.map((p) => p[2]));
  });
  // a named point used in another scope: where it was put on the canvas, whatever this scope's transform
  section("named-point-canvas", () => {
    const nm = points(draw("\\coordinate (A) at (1,0); \\begin{scope}[rotate=90, scale=3] \\draw (0,0) -- (A); \\end{scope}"));
    check("named-point-canvas", near(nm[1][0], CM) && near(nm[1][1], 0), nm);
  });
  // \foreach: lists, ranges with a step, pairs, nesting
  section("foreach-pairs-ranges-nesting", () => {
    const fe = draw("\\foreach \\x/\\y in {0/1, 2/3} \\draw (\\x,0) -- (\\x,\\y); \\foreach \\a in {0,0.5,...,1} \\foreach \\b in {0,1} \\draw (\\a,\\b) -- +(0.1,0);");
    const fp = points(draw("\\foreach \\x/\\y in {2/3} \\draw (\\x,0) -- (\\x,\\y);"));
    const fg = draw("\\foreach \\x in {0,2} \\foreach \\y in {0,2} { \\draw (\\x,\\y) -- +(1,0); \\draw (\\x,\\y) -- +(0,1); }");
    check("foreach-pairs-ranges-nesting", (fg.match(/<path /g) || []).length === 8 && (fe.match(/<path /g) || []).length === 2 + 3 * 2 && near(fp.at(-1)[0], 2 * CM) && near(fp.at(-1)[1], 3 * CM), [(fe.match(/<path /g) || []).length, fp]);
  });
  // x= and y= as vectors: (1,1) is x + y
  section("xy-vectors", () => {
    const xv = points(draw("\\draw[x={(1cm,0.5cm)}, y={(0cm,2cm)}] (0,0) -- (1,1);"));
    check("xy-vectors", near(xv[1][0], CM) && near(xv[1][1], 2.5 * CM), xv);
  });
  // a style, then appended to: both apply (red, and thick's 0.8 pt)
  section("append-style", () => {
    const ap = draw("\\draw[my/.style={red}, my/.append style={thick}, my] (0,0) -- (1,0);");
    check("append-style", /stroke="rgb\(255,0,0\)"/.test(ap) && /stroke-width="0.8"/.test(ap), ap.slice(0, 300));
  });
  // polar, calc's midpoint, units and x=
  section("polar-calc-units", () => {
    const pc = points(draw("\\coordinate (A) at (0,0); \\coordinate (B) at (2,2); \\draw (30:2) -- ($(A)!0.5!(B)$) -- (1cm,10pt);"));
    check("polar-calc-units", near(pc[0][0], 2 * CM * Math.cos(Math.PI / 6)) && near(pc[1][0], CM) && near(pc[1][1], CM) && near(pc[2][1], 10), pc);
  });
  // pgfmath: degrees, precedence, unary minus, functions
  section("pgfmath", () => {
    check("pgfmath", near(evalMath("2+3*4^2").v, 50) && near(evalMath("sin(30)").v, 0.5, 1e-9) && near(evalMath("-2^2").v, -4) && evalMath("round(-2.5)").v === -3 && evalMath("round(2.5)").v === 3 && near(evalMath("max(1,sqrt(16))").v, 4) && evalMath("2cm").units && near(evalMath("2cm").v, 2 * CM), null);
  });
  // colours: xcolor's names and mixes, the document's \definecolor, as rgb() only
  section("colours", () => {
    check("colours", colorRgb("blue!50") === "rgb(128,128,255)" && colorRgb("red!30!green") === "rgb(77,179,0)" && colorRgb("mine", { mine: "rgb(1,2,3)" }) === "rgb(1,2,3)" && colorRgb("nope") === null, null);
  });
}

// ---- output safety: every value is ours (numbers we formatted, colours as rgb(), fixed words)
section("safety", () => {
  const all = [
    "\\draw[->, red!20, line width=2pt, dashed, opacity=0.5] (0,0) to[bend left] (3,1);",
    "\\filldraw[fill=blue!10, draw=black, rounded corners] (0,0) rectangle (2,1);",
    "\\draw[-Stealth, thick] (0,0) .. controls (1,1) and (2,1) .. (3,0); \\draw[|-|] (0,-1) -- (3,-1);",
  ].map((s) => draw(s)).join("");
  const attrs = [...all.matchAll(/ (fill|stroke)="([^"]*)"/g)].map((m) => m[2]);
  check("safety-colours-rgb-only", attrs.length > 0 && attrs.every((v) => /^(none|rgb\(\d{1,3},\d{1,3},\d{1,3}\))$/.test(v)), [...new Set(attrs)]);
  check("safety-numbers", !/NaN|Infinity|undefined/.test(all) && [...all.matchAll(/ d="([^"]*)"/g)].every((m) => /^[MLCZ0-9., -]*$/.test(m[1])), null);
  check("safety-no-raw-option-text", named('\\draw[draw=red" onload="alert(1)] (0,0) -- (1,0);') !== null && named("\\draw[fill=url(#x)] (0,0) -- (1,0);") !== null && named("\\draw[line cap=<script>] (0,0) -- (1,0);") !== null, null);
});

// ---- bounds and malformed input: each a named problem (TikzError), never a partial picture, NaN, or unbounded work
// ---- nodes: their boxes as TeX's (pdflatex, pgf 3.1.11a, TeX Live 2025, as the paths'), their anchors and placement,
// their text, and what they don't do
const lastPoints = (h) => { const [x0, , , y1] = box(h), ds = [...h.matchAll(/ d="([^"]+)"/g)]; return [...ds[ds.length - 1][1].matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1] + x0, y1 - +m[2]]); };
const centre = (h, n) => new RegExp('data-name="' + n + '" data-c="([^"]+)"').exec(h)[1].split(" ").map(Number);
section("nodes", () => {
  // [name, source, TeX's x0 y0 x1 y1]: the text's box is KaTeX's metrics (its fonts are Computer Modern-based);
  // TeX kerns some letters and sets inline math with its own spacing, which KaTeX's widths don't: those four within 0.15
  const NODE_TEX = [
  ["n-empty", "\\node at (0,0) {};", [-3.33298, -3.33298, 3.33298, 3.33298]],
  ["n-x", "\\node at (0,0) {$x$};", [-6.19061, -5.48575, 6.19061, 5.48575]],
  ["n-A", "\\node at (0,0) {A};", [-7.08298, -6.74963, 7.08298, 6.74963]],
  ["n-drawA", "\\node[draw] at (0,0) {A};", [-7.28297, -6.94963, 7.28297, 6.94963]],
  ["n-circ", "\\node[draw,circle] at (0,0) {A};", [-9.94853, -9.94853, 9.94853, 9.94853]],
  ["n-isep0", "\\node[draw,inner sep=0pt] at (0,0) {A};", [-3.95, -3.61665, 3.95, 3.61665]],
  ["n-minw", "\\node[draw,minimum width=2cm] at (0,0) {A};", [-28.65274, -6.94963, 28.65274, 6.94963]],
  ["n-west", "\\node[anchor=west] at (1,0) {Ab};", [28.65274, -6.80519, 48.37427, 6.80519]],
  ["n-above", "\\draw (0,0) -- (2,0) node[above] {A};", [-0.2, -0.2, 63.98846, 13.69926]],
  ["n-mid", "\\draw (0,0) -- (2,0) node[midway,below] {$y$};", [-0.2, -13.11592, 57.10548, 0.2]],
  ["n-scale2", "\\node[scale=2] at (0,0) {A};", [-14.16595, -13.49927, 14.16595, 13.49927]],
  ["n-small", "\\node[font=\\small] at (0,0) {A};", [-6.801, -6.40796, 6.801, 6.40796]],
  ["n-unscaled", "\\draw[scale=3] (0,0) node[draw] {A} -- (1,0);", [-7.28297, -6.94963, 85.55823, 6.94963]],
  ["n-math", "\\node[draw] at (0,0) {$x^2+y^2=1$};", [-28.78522, -8.57521, 28.78522, 8.57521]],
  ["n-edge", "\\node[draw] (A) at (0,0) {A}; \\node[draw,circle] (B) at (3,1) {B}; \\draw[->] (A) -- (B);", [-7.28297, -6.94963, 95.17517, 38.26968]],
  ["n-text", "\\node at (0,0) {Hello world};", [-28.34691, -6.80519, 28.34691, 6.80519]],
  ["n-label", "\\node[draw,label=above:$x$] at (0,0) {A};", [-7.28297, -6.94963, 7.28297, 18.12112]],
  ["n-of", "\\node[draw] (A) at (0,0) {A}; \\node[draw,right=of A] (B) {B};", [-7.28297, -6.94963, 49.88501, 6.94963]],
  ["n-rightof", "\\node[draw] (A) at (0,0) {A}; \\node[draw,right of=A] (B) {B};", [-7.28297, -6.94963, 35.52739, 6.94963]],
  ["s-scalepos", "\\node[scale=2] at (1,0) {};", [21.78679, -6.66595, 35.1187, 6.66595]],
  ["s-xshift", "\\node[xshift=1cm] at (1,0) {};", [53.57251, -3.33298, 60.23846, 3.33298]],
  ["s-diag", "\\node[draw] (A) at (0,0) {A}; \\node[draw,above right=of A] (B) {B};", [-7.28297, -6.94963, 49.88501, 49.30164]],
  ["s-lines", "\\node[draw,align=center] at (0,0) {A\\\\Ab};", [-10.06076, -12.94963, 10.06076, 12.94963]],
  ["s-ellipse", "\\node[draw,ellipse] at (0,0) {A};", [-10.21684, -9.74542, 10.21684, 9.74542]],
  ["s-scopescale", "\\begin{scope}[scale=2] \\node[draw] at (1,0) {A}; \\end{scope}", [49.62251, -6.94963, 64.18846, 6.94963]],
  ["s-pathcolor", "\\draw[red] (0,0) -- (1,0) node[right] {A};", [-0.2, -6.74963, 42.8187, 6.74963]],
  ["s-pos", "\\draw (0,0) -- (2,2) node[pos=0.25,left] {A};", [-0.2, -0.2, 57.10548, 57.10548]],
  ["s-curve", "\\draw (0,0) .. controls (0,2) and (2,2) .. (2,0) node[midway,above] {A};", [-0.2, -0.2, 57.10548, 57.10548]],
  ["s-tobend", "\\node[draw,circle] (A) at (0,0) {A}; \\node[draw,circle] (B) at (3,0) {B}; \\draw (A) to[bend left] (B);", [-9.94853, -9.94853, 95.17517, 18.45808]],
  ["s-hello", "\\node[draw] at (0,0) {Hello, world!};", [-31.32469, -7.97742, 31.32469, 7.97742]],
  ["s-bf", "\\node[font=\\bfseries] at (0,0) {Ab};", [-10.8746, -6.80519, 10.8746, 6.80519]],
  ["m-x1", "\\node[inner sep=0pt] at (0,0) {$x_1$};", [-5.1007, -2.90276, 5.1007, 2.90276]],
  ["m-frac", "\\node[inner sep=0pt] at (0,0) {$\\frac{a}{b}$};", [-3.36882, -5.1998, 3.36882, 5.1998]],
  ["m-sqrt", "\\node[inner sep=0pt] at (0,0) {$\\sqrt{x}$};", [-7.0243, -5.19998, 7.0243, 5.19998]],
  ["q-bl", "\\node[below left] at (0,0) {$A$};", [-14.36595, -13.69926, -0.2, -0.2]],
  ["q-br", "\\node[below right] at (0,0) {$B$};", [0.2, -13.69926, 14.95274, -0.2]],
  ["q-C", "\\node at (0,0) {$C$};", [-7.26422, -6.74963, 7.26422, 6.74963]],
  ["q-v1", "\\node at (0,0) {$v_1$};", [-7.99965, -6.23573, 7.99965, 6.23573]],
  ["q-lab", "\\node[draw, circle, label=right:$v_3$] (c) at (0,0) {};", [-4.91386, -6.23573, 21.11316, 6.23573]],
  ["q-mid", "\\node (A) at (0,0) {$A$}; \\node (B) at (2,0) {$B$}; \\draw[->] (A) -- node[above] {$f$} (B);", [-7.08298, -6.74963, 64.28186, 15.75484]],
  ["q-midsz", "\\node[draw] (A) at (0,0) {Long text}; \\node[draw] (B) at (4,0) {$B$}; \\draw (A) -- node[above] {$f$} (B);", [-24.85246, -7.92184, 121.38734, 15.75484]],
  ];
  const LOOSE = new Set(["n-math", "n-text", "s-hello", "q-lab"]);
  const bad = [];
  for (const [name, src, t] of NODE_TEX) {
    let b; try { b = box(draw(src)); } catch (e) { bad.push([name, e.why ?? e.message]); continue; }
    const dd = Math.max(...b.map((v, q) => Math.abs(v - t[q])));
    if (!(dd <= (LOOSE.has(name) ? 0.15 : 0.05))) bad.push([name, b, t, +dd.toFixed(3)]);
  }
  check("node-tex-boxes", bad.length === 0 && NODE_TEX.length === 41, bad);
  // anchors as TeX puts them (pdflatex's \pgfpointanchor): a line from one to another, its ends read back
  const two = "\\node[draw] (A) at (0,0) {A}; \\node[draw,circle] (B) at (3,1) {B};";
  const ends = [["A.north", "A.east", [0, 6.94963], [7.28297, 0]], ["A.base", "B.north", [0, -3.41666], [85.35823, 38.26968]], ["B.north east", "B.west", [92.29985, 35.39436], [75.54129, 28.45274]]]
    .map(([a, b, pa, pb]) => { const lp = lastPoints(draw(two + "\\draw (" + a + ") -- (" + b + ");")); return [a, b, lp, near(lp[0][0], pa[0], 0.05) && near(lp[0][1], pa[1], 0.05) && near(lp[1][0], pb[0], 0.05) && near(lp[1][1], pb[1], 0.05)]; });
  check("node-anchors-as-tex", ends.every((e) => e[3]), ends.filter((e) => !e[3]));
  // placed as TeX places them: right=of A (positioning), right of=A (the old form), above right=of A
  const pl = [["\\node[draw] (A) at (0,0) {A}; \\node[draw,right=of A] (B) {B};", [42.81036, 0]], ["\\node[draw] (A) at (0,0) {A}; \\node[draw,right of=A] (B) {B};", [28.45274, 0]],
    ["\\node[draw] (A) at (0,0) {A}; \\node[draw,above right=of A] (B) {B};", [42.81036, 42.352]]].map(([src, c]) => [src, centre(draw(src), "B"), c]);
  check("node-positions-as-tex", pl.every(([, got, c]) => near(got[0], c[0], 0.05) && near(got[1], c[1], 0.05)), pl);
  // a node inside an operation, -- node (f) {...} (B): midway along the segment as cut at the nodes' borders (from TeX's
  // q-midsz box: A's east anchor at 24.85 pt, B's west at 106.23)
  const mid = centre(draw("\\node[draw] (A) at (0,0) {Long text}; \\node[draw] (B) at (4,0) {$B$}; \\draw (A) -- node[above] (f) {$f$} (B);"), "f");
  check("node-inside-an-operation", near(mid[0], (24.85246 + 106.2347) / 2, 0.15), mid);
  // nodes aren't scaled with their picture (TikZ's default): a scope's scale moves a node, its own scale= sizes it
  const us = draw("\\begin{scope}[scale=2] \\node[draw] (A) at (1,0) {A}; \\end{scope} \\node[scale=2] (B) at (0,2) {B};");
  const ub = (n) => new RegExp('data-name="' + n + '" data-c="[^"]+" data-box="([^"]+)"').exec(us)[1].split(" ").map(Number);
  check("nodes-unscaled-by-default", near(centre(us, "A")[0], 2 * CM) && near(ub("A")[2] - ub("A")[0], 2 * 7.08298, 0.05) && near(ub("B")[2] - ub("B")[0], 2 * 2 * (3.54167 + 3.333), 0.1), [centre(us, "A"), ub("A"), ub("B")]);
  // a line between nodes stops at their borders (outer sep included), toward the other's centre; data-edges names it
  const he = draw(two + "\\draw (A) -- (B);"), le = lastPoints(he), bc = [3 * CM, CM], u = Math.hypot(bc[0], bc[1]);
  check("edges-stop-at-borders", near(le[0][0], 7.28297, 0.05) && near(le[0][1], 7.28297 / 3, 0.05) && near(Math.hypot(le[1][0] - bc[0], le[1][1] - bc[1]), 9.817, 0.05) && near(le[1][0], bc[0] - (9.817 * bc[0]) / u, 0.05)
    && /data-name="A"[^>]*data-edges="2"/.test(he) && /data-name="B"[^>]*data-edges="2"/.test(he), [le, he.match(/data-edges="[^"]*"/g)]);
  // its text: a line where TeX's text box is, at the node's size, in its text colour as rgb(); KaTeX's line-height 0
  const ht = draw("\\node[text=red, font=\\small] at (0,0) {A};"), st = /<span style="position:absolute;left:([\d.]+)pt;top:([\d.]+)pt;width:([\d.]+)pt;[^"]*"><span class="katex" style="line-height:0;font-size:([\d.]+)pt">/.exec(ht);
  check("node-text-placed", /color:rgb\(255,0,0\)/.test(ht) && st && near(+st[1], 3.333, 0.02) && near(+st[2], 3.333, 0.02) && near(+st[3], 7.5 * 0.9 * 1.028, 0.02) && near(+st[4], 9, 0.02), st);
  // styles on every node, labels, and a node's text KaTeX can't typeset, named
  // a node's extent within the canvas's bounds, not only its centre; node text typeset within its total, each distinct
  // character's width once; labels of labels refused by construction (KaTeX's text in the child, under the deadline)
  // (a time limit is about the work, not the machine's load: over it, the picture is drawn again, up to three times, and the
  //  fastest counts; what it draws or refuses is the same each time)
  const best = (...a) => { let g = guarded(...a); for (let k = 0; k < 2 && g.ms > 1500; k++) { const h = guarded(...a); if (h.ms < g.ms) g = h; } return g; };
  const ext = ["\\node[minimum width=1e300pt] {A};", "\\node[minimum height=1e300pt] {A};", "\\node[scale=1e290] {A};", "\\node[inner sep=1e300pt] {A};"].map((src) => best(src, undefined, true));
  check("node-extent-bounded", ext.every((g) => /^a point farther than/.test(g.why ?? "") && g.ms <= 1500), ext);
  const nt = best("\\foreach \\i in {1,...,1999} {\\node at (0,\\i/100) {" + "word ".repeat(330) + "};}", undefined, true);
  // (20,000 distinct characters, in 30 nodes of 2,500 each, each typeset once for its width however often it is used)
  const cjkOf = (g) => Array.from({ length: 2500 }, (_, k) => String.fromCodePoint(0x4e00 + g * 2500 + k)).join("");
  const cj = best(Array.from({ length: 30 }, (_, k) => "\\node at (0," + k + ") {" + cjkOf(k % 8) + "};").join(" "), undefined, true);
  const lab = best("[every node/.style={label=x}] \\node {A};", undefined, true);
  // the node count exactly at its bound (drawn) and one past (named)
  const nn = (n) => guarded("\\foreach \\i in {1,...," + n + "} \\node at (0,0) {};");
  const n2 = [nn(TIKZ_LIMITS.NODES), nn(TIKZ_LIMITS.NODES + 1)];
  check("node-count-exact", n2[0].why === null && /^more than 2000 nodes in a picture$/.test(n2[1].why ?? ""), n2);
  // node text's HTML, UTF-8 bytes, metered before it is kept: exactly at the total and one byte past (the total lowered for
  // the row, the HTML a stub of 3-byte or 4-byte characters); a picture whose labels would make far more stops at the total,
  // the most HTML ever kept never past it; one line of text over 8 KiB refused before it is typeset
  const lh = [];
  for (const ch of ["中", "𝑥"]) for (const n of [3, 4]) {
    const g = guarded(Array.from({ length: n }, () => "\\node at (0,0) {x};").join(" "), { LABEL_HTML: 3000 }, { stub: fill(1000, ch) });
    lh.push([ch, n, g, n === 3 ? g.why === null : /^node text past/.test(g.why ?? "") && g.labelPeak <= 3000]);
  }
  const many = best("\\foreach \\i in {1,...,1999} \\node {$\\sum_{k=1}^{n} k^2 = \\frac{n(n+1)(2n+1)}{6}$};", undefined, true);
  const longLine = best("\\node {" + "word ".repeat(1700) + "};", undefined, true);
  check("label-html-bounded", lh.every((x) => x[3]) && /^node text past 1 MiB of HTML in a picture$/.test(many.why ?? "") && many.labelPeak <= TIKZ_LIMITS.LABEL_HTML && many.ms <= 1500
    && /^a line of a node's text over 8 KiB$/.test(longLine.why ?? "") && longLine.ms <= 1500, [lh.map((x) => [x[0], x[1], x[2].why, x[2].labelPeak]), many, longLine]);
  // each distinct character typeset once for its width, however often used: 6,000 new ones, three times each
  const fresh = Array.from({ length: 6000 }, (_, k) => String.fromCodePoint(0x6000 + k)).join(""), r0 = charWidthRenders.n;
  for (let k = 0; k < 3; k++) draw(Array.from({ length: 3 }, (_, q) => "\\node at (0," + q + ") {" + fresh.slice(q * 2000, q * 2000 + 2000) + "};").join(" "));
  check("char-widths-once", charWidthRenders.n - r0 === 6000, charWidthRenders.n - r0);
  // the picture's own size, UTF-8 bytes (node text a stub of 3-byte characters, so bytes aren't characters): exactly at
  // the cap drawn, a byte under it refused
  const stub = { stub: "中".repeat(2000) }, ss = "\\node at (0,0) {x}; \\node at (1,0) {y};";
  const B = bytes(draw(ss, { label: () => ({ html: stub.stub, w: 5, h: 5, d: 0 }) }));
  const sb = [guarded(ss, { SVG_BYTES: B }, stub), guarded(ss, { SVG_BYTES: B - 1 }, stub)];
  check("svg-cap-bytes-exact", sb[0].why === null && /^a picture over/.test(sb[1].why ?? ""), [B, sb]);
  check("node-text-bounded", /^node text past 256 KiB in a picture$/.test(nt.why ?? "") && nt.ms <= 1500 && cj.why === null && cj.ms <= 1500 && /^labels of labels/.test(lab.why ?? "") && lab.ms <= 1500, [nt, cj, lab]);
  // (the layout tree KaTeX exports privately, which the sizes are read from: here, and as the LaTeX build's math module exports it)
  check("katex-layout-tree-exported", typeof katex.__renderToHTMLTree === "function" && /export \{[^}]*__renderToHTMLTree[^}]*\} from "katex"/.test(readFileSync(new URL("./math-dev.ts", import.meta.url), "utf8")), null);
  check("every-node-style", near(box(draw("[every node/.style={draw}] \\node at (0,0) {A};"))[2], 7.28297, 0.02) && named("\\node {$\\notacommand x$};") === "a node's text KaTeX can't typeset: $\\notacommand x$", named("\\node {$\\notacommand x$};"));
});

// ---- \cite and \ref in a picture (Dec 24 2026): their text where they stand, as in a formula, and the entry cited; the sizes are
// pdflatex's (pgf 3.1.11a). A picture that isn't drawn cites its keys too, and before the figures' chunk is there.
// The text is put in as a line is typeset: a \foreach's variable has its value in a key, and a comma or $ in it parts nothing
section("references", () => {
  const doc = (pics) => new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}\begin{document}\section{S}\label{s}` + pics.map((x) => "\n\n\\begin{tikzpicture}" + x + "\\end{tikzpicture}").join("") + "\n\n" + String.raw`Z \ref{q}\section{S}\label{t}\begin{thebibliography}{9}\bibitem{x} Xx\bibitem{y} Yy\end{thebibliography}\end{document}`, { cold: true });
  const text = (h) => h.replace(/<math\b[^]*?<\/math>/g, "").replace(/<[^>]*>/g, "").replace(/[\s\u00a0\u200b]+/g, "");
  for (const [n, src, shown, w, cites] of [
    ["cite", String.raw`\node[draw] {A \cite{x}};`, "A[1]", 28.45, "x"],
    ["cite-in-a-label", String.raw`\node[draw,label=above:\cite{x,y}] {A};`, "A[1,2]", 28.33, "x,y"],
    ["ref-back", String.raw`\node[draw] {\ref{s}};`, "1", 12.07, ""],
    ["ref-ahead", String.raw`\node[draw] {\ref{t}};`, "2", 12.07, ""],
    ["ref-in-math", String.raw`\node[draw] {$\ref{t}$};`, "2", 12.07, ""],
    ["nocite", String.raw`\node[draw] {A\nocite{y}};`, "A", 14.57, "y"],
    ["foreach-keys", String.raw`\foreach \i in {x,y} \node[draw] at (0,0) {\cite{\i}};`, "[1][2]", 17.62, "x,y"],
    ["foreach-ref", String.raw`\foreach \i in {s,t} \node[draw] at (0,0) {\ref{\i}};`, "12", 12.07, ""],
    ["foreach-item", String.raw`\foreach \c/\i in {\cite{x,y}/1} \node[draw] {\c};`, "[1,2]", 28.73, "x,y"],
    ["foreach-note", String.raw`\foreach \i in {1,2} \node[draw] at (0,0) {\cite[\i, \S 3]{x}};`, "[1,1,§3][1,2,§3]", 44.29, "x"],
    ["order", String.raw`\foreach \i in {y} \node[draw] {\cite{\i}}; \node {\cite{x}};`, "[2][1]", 17.62, "y,x"],
    ["loop-label", String.raw`\foreach \i in {q} {\node[draw] {A}; \label{\i}\nocite{y}}`, "A", 14.57, "y"],
    ["nocite-first", String.raw`\nocite{y}\node[draw] {\cite{x}};`, "[1]", 17.62, "y,x"],
    ["nocite-before", String.raw`\node[draw] {A\nocite{y}\cite{x}};`, "A[1]", 25.12, "y,x"],
    ["label-space", String.raw`\node[draw] {A \label{z}};`, "A", 17.9, ""],
    ["note-math", String.raw`\foreach \i in {1} \node[draw] {\cite[$x_\i$]{x}};`, "[1,x1]", 0, "x"],
    ["note-ref", String.raw`\node[draw] {\cite[see \ref{s}]{x}};`, "[1,see1]", 44.9, "x"],
    ["style-in-a-loop", String.raw`\tikzset{l/.style={label=above:{\cite{\k}}}}\foreach \i/\k in {1/x,2/y} \node[l] at (\i,0) {A};`, "A[1]A[2]", 0, "x,y"],
    ["picture-style-in-loops", String.raw`[m/.style={label=above:{\ref{\k}\cite{x}}}]\foreach \k in {s,t} \foreach \i in {1} {\node[m] {A};}`, "A1[1]A2[1]", 0, "x"],
    ["paren-math", String.raw`\node[draw] {\(\ref{t}\)};`, "2", 12.07, ""],
  ]) {
    const u = doc([src]), h = u.chunks.find((c) => c.includes("<svg")) ?? "", got = [text(h), +(/<svg width="([\d.]+)pt/.exec(h)?.[1] ?? 0), u.cites.keys.join()];
    check("references-" + n, got[0] === shown && (!w || near(got[1], w, 0.02)) && got[2] === cites, got);
  }
  check("references-label", /Z <a [^>]*>1<\/a>/.test(doc([String.raw`\node {A\label{q}};`]).chunks.join("")), null);
  check("references-foreach-label", /Z <a [^>]*>1<\/a>/.test(doc([String.raw`\foreach \i in {q} \node {A\label{\i}};`]).chunks.join("")), null);
  // (a long note, repeated by a \foreach: the limits hold for the text put in, before it is typeset)
  for (const [note, n, loops, why] of [[10000, 600, 1, "a line of a node's text over 8 KiB"], [7000, 1, 60, "node text past 256 KiB"]]) {
    const u = doc([String.raw`\foreach \q in {1,...,` + loops + String.raw`} \foreach \c in {\cite[` + "n".repeat(note) + "]{x}} \\node {" + "\\c".repeat(n) + "};"]);
    check("references-limit-" + note, u.problems.some((p) => p.name.includes(why)), u.problems);
  }
  // (\nameref in math: a formula in the title once, not its MathML and annotation too)
  const nr = new Engine().update(String.raw`\documentclass{article}\usepackage{tikz,hyperref}\begin{document}\section{On $R$ x}\label{r}\begin{tikzpicture}\node {\nameref{r}};\end{tikzpicture} $\nameref{r}$\end{document}`, { cold: true }).chunks.join("").replace(/<h2[^]*?<\/h2>/, "");
  check("references-nameref", (text(nr).match(/OnRx/g) ?? []).length === 2, text(nr));
  // (\tikzset's: cited where the style is used)
  const set = (b) => { const u = new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}\begin{document}\tikzset{l/.style={label=above:{\cite{x}}}}\begin{tikzpicture}\node` + b + String.raw` {A};\end{tikzpicture}\begin{thebibliography}{9}\bibitem{x} Xx\end{thebibliography}\end{document}`, { cold: true }); return [text(u.chunks.find((c) => c.includes("<svg")) ?? ""), u.cites?.keys.join() ?? ""].join("|"); };
  check("references-tikzset", set("[l]") === "A[1]|x" && set("") === "A|", [set("[l]"), set("")]);
  // (a style's loop variable: its value where the style is used, a formula's too; the document's style and an undrawn picture)
  const all = (pre, pic) => { const v = new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}\begin{document}\section{S}\label{s}` + pre + "\\begin{tikzpicture}" + pic + String.raw`\end{tikzpicture}\par See \ref{q}.\begin{thebibliography}{9}\bibitem{x} Xx\bibitem{y} Yy\end{thebibliography}\end{document}`, { cold: true }), c = v.chunks.join(""); return [text(v.chunks.find((q) => q.includes("<svg")) ?? "").replace(/See.*/, ""), v.cites?.keys.join() ?? "", /See ([^]*?)\./.exec(c)[1].replace(/<[^>]*>/g, "")].join("|"); };
  const S = (b) => String.raw`\tikzset{l/.style={label=above:{` + b + "}}}";
  for (const [n, pre, pic, want] of [
    ["unused-in-picture", "", S("\\cite{x}\\label{q}") + "\\node {A};", "A||??"],
    ["used-in-picture", "", S("\\cite{x}\\label{q}") + "\\node[l] {A};", "A[1]|x|1"],
    ["unused-not-drawn", "", S("\\cite{x}\\label{q}") + "\\node[text width=2cm] {A};", "|??".replace("|", "||")],
    ["used-not-drawn", S("\\cite{x}\\label{q}"), "\\node[l,text width=2cm] {A};", "|x|1"],
    ["argument", String.raw`\tikzset{l/.style={label=below:{#1}},m/.style 2 args={label=#1,pin=#2}}`, String.raw`\node[l={(a)\cite{y}\label{q}}] {A};\node[m={\cite{x}}{B}] {A};`, "|y,x|1"],
    ["order-not-drawn", S("\\cite{x}"), String.raw`\node[l,pin=a] (A) at (0,0) {\cite{y}};`, "|y,x|??"],
    ["interval-not-drawn", String.raw`\tikzset{/tikz/l/.style={pin=above:{P\label{q}}}}`, String.raw`\node[label={$[0,1)$},l] {A};`, "||1"],
    ["every-not-drawn", String.raw`\tikzset{every circle node/.style={label=\cite{x}},every node/.style={label=\cite{y}}}`, String.raw`\node[pin=a] {B};`, "|y|??"],
    // (a style is its scope's, its group's or its path's, Codex on #24216; and every one's of the nodes in it)
    ["scope-not-drawn", "", String.raw`[l/.style={label=below:{\cite{x}}}]\begin{scope}[l/.style={draw}]\node[l,text width=2cm] {A};\end{scope}\node[l] at (3,0) {B};`, "|x|??"],
    ["scope-tikzset-not-drawn", S("\\cite{x}"), String.raw`\begin{scope}\tikzset{l/.style={label=\cite{y}}}\node[text width=2cm] {A};\end{scope}\node[l] {B};`, "|x|??"],
    ["path-not-drawn", S("\\cite{x}"), String.raw`\node[l/.style={draw},l,text width=2cm] {A};\node[l] {B};`, "|x|??"],
    ["loop-not-drawn", S("\\cite{x}"), String.raw`\foreach \i in {1,2} {\tikzset{l/.style={draw}}\node[l,text width=2cm] {A};}\node[l] {B};`, "|x|??"],
    ["every-in-scope-not-drawn", "", String.raw`\begin{scope}[every node/.style={label=\cite{y}}]\node[text width=2cm] {A};\end{scope}\begin{scope}[every node/.style={label=\cite{x}}]\draw (0,0)--(1,0);\end{scope}`, "|y|??"],
    ["every-in-itself", "", String.raw`[m/.style={label={[every node/.style={m}]a node}},every node/.style={m}]\node[text width=2cm] {\cite{x}};`, "|x|??"],
    ["argument-key-not-drawn", String.raw`\tikzset{l/.style={label=above:{\cite{#1}}},m/.style={l=y}}`, String.raw`\node[l=x] {A};\node[m] {A};`, "|x,y|??"],
    ["path-label-not-drawn", S("\\cite{x}"), String.raw`[l]\begin{scope}[l]\draw[l] (0,0) -- node[text width=2cm] {\cite{y}} (1,0);\end{scope}`, "|y|??"],
    ["every-node-order-not-drawn", "", String.raw`[every node/.style={label=\cite{x}}]\node[text width=2cm] (node) {\cite{y}};\draw (node) -- (1,0);`, "|y,x|??"],
    ["mixed-keys-not-drawn", "", String.raw`\foreach \i in {y} \node[text width=2cm] {\cite{x,\i}};`, "|x,y|??"],
    ["loop", S("\\cite{\\k}"), "\\foreach \\i/\\k in {1/x,2/y} \\node[l] at (\\i,0) {A};", "A[1]A[2]|x,y|??"],
    ["loop-ref", S("\\ref{\\i}$\\i$"), "\\foreach \\i in {s} \\node[l] {A};", "A1s||??"],
  ]) { const g = all(pre, pic); check("references-style-" + n, g === want, g); }
  // (natbib's aliases, their text inside the citation's brackets, as pdflatex's; a style's too, and a loop's)
  {
    const pic = (b) => { const v = new Engine().update(String.raw`\documentclass{article}\usepackage{natbib}\usepackage{tikz}\defcitealias{a}{Paper~I}\defcitealias{b}{P2}\begin{document}\begin{tikzpicture}` + b + String.raw`\end{tikzpicture}\begin{thebibliography}{4}\bibitem[Ann(2000)]{a} J.\bibitem[{de Bob(2001)}]{b} K.\end{thebibliography}\end{document}`, { cold: true }); return text(v.chunks.find((q) => q.includes("<svg")) ?? "").replace(/\u00a0/g, " "); };
    for (const [n, b, want] of [
      ["parenthesized", String.raw`\node {Q \citepalias[see][p. 2]{a} Z};`, "Q(seePaperI,p.2)Z"], ["alone", String.raw`\node {Q \citetalias{a} Z};`, "QPaperIZ"], ["two", String.raw`\node {Q \citepalias{a,b} Z};`, "Q(PaperI;P2)Z"],
      ["style", String.raw`\tikzset{l/.style={label=above:{\citetalias{b}}}}\node[l] {A};`, "AP2"], ["capital", String.raw`\node {Q \Citet{b} Z};`, "QDeBob(2001)Z"],
      ["loop", String.raw`\foreach \i/\k in {1/a,2/b,3/c} \node at (\i,0) {\citetalias{\k}};`, "PaperIP2?"], ["loop-undefined", String.raw`\defcitealias{a}{}\foreach \i/\k in {1/b,2/a} \node at (\i,0) {[\citetalias{\k}]};`, "[P2][]"],
      ["loop-in-a-style", String.raw`\tikzset{l/.style={label=above:{\citepalias[p. \i]{\k}}}}\foreach \i/\k in {1/a,2/b} \node[l] at (\i,0) {};`, "(PaperI,p.1)(P2,p.2)"],
      ["loop-key-beside-another", String.raw`\foreach \i/\k in {1/a,2/b} \node at (\i,0) {\citepalias{b,\k}};`, "(P2;PaperI)(P2;P2)"],
      ["loop-after-many", "\\defcitealias{k}{X}".repeat(3) + Array.from({ length: 70 }, (_, i) => "\\defcitealias{k" + i + "}{X}").join("") + String.raw`\foreach \i/\k in {1/a,2/b} \node at (\i,0) {\citetalias{\k}};`, "PaperIP2"],
    ]) { const g = pic(b); check("references-alias-" + n, g === want, g); }
    // (a loop's citations of aliases cite what those say, and nothing another alias does: the list's order is BibTeX's)
    for (const [n, b, want] of [
      ["order", String.raw`\foreach \x/\k in {0/a,3/b,6/c} \node at (\x,0) {\citetalias{\k}};`, "a,b,c"], ["not-cited", String.raw`\foreach \x/\k in {0/a,3/b} \node at (\x,0) {\citetalias{\k}};`, "a,b"],
      ["inside", String.raw`\foreach \x/\k in {0/d,3/a} \node at (\x,0) {\citetalias{\k}};`, "d,e,f,a,b"], ["style", String.raw`\tikzset{l/.style={label=above:{\citetalias{\k}}}}\foreach \x/\k in {0/b,3/d} \node[l] at (\x,0) {};`, "b,d,e,f"],
    ]) {
      const v = new Engine().update(String.raw`\documentclass{article}\usepackage[numbers]{natbib}\usepackage{tikz}\begin{document}\defcitealias{a}{Baseline}\defcitealias{b}{Follow-up}\defcitealias{c}{\citeauthor{c} model}\defcitealias{d}{\citeauthor{e} by \citeauthor{f}}\begin{tikzpicture}` + b + String.raw`\end{tikzpicture} See \citep{b}.\bibliographystyle{unsrtnat}\bibliography{r}\end{document}`, { cold: true }), g = v.cites?.keys.join();
      check("references-alias-cites-" + n, g === want, g);
    }
    const none = text(new Engine().update(String.raw`\documentclass{article}\usepackage{natbib}\usepackage{tikz}\begin{document}\begin{tikzpicture}\foreach \i/\k in {1/a,2/b} \node at (\i,0) {\citetalias{\k}};\end{tikzpicture}\begin{thebibliography}{4}\bibitem[Ann(2000)]{a} J.\bibitem[Bob(2001)]{b} K.\end{thebibliography}\end{document}`, { cold: true }).chunks.find((q) => q.includes("<svg")) ?? "");
    check("references-alias-loop-none-defined", none === "(alias?)(alias?)", none);
  }
  // (a plot's variable a style declares is the plot's in a loop too)
  { const p = (o) => draw(String.raw`[curve/.style={domain=0:2,samples=5,variable=\x,thick}]\foreach \x in {1,2} \draw[` + o + String.raw`] plot (\x,{\x*\x});`).replace(/tk\d+/g, ""); check("plot-variable-in-a-style", p("curve") === p("domain=0:2,samples=5,variable=\\x,thick"), p("curve")); }
  // (what a picture that isn't drawn cites, in pdflatex's order (3.1.11a, measured): scopes, hooks, styles and their
  //  arguments, labels, edges, matrices, loops; and pictures the preview draws, never drawn here: the drawing's own order)
  {
    let off = true; const D = (document) => new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}\begin{document}` + document + String.raw`\begin{thebibliography}{9}\bibitem{zz} Z\end{thebibliography}\end{document}`, { cold: true }), keys = (u) => u.cites?.keys.join() ?? "";
    installFigures({ install(proto, host) { figuresCode.install(proto, host); const draw = proto.drawTikz; proto.drawTikz = function (src, ...a) { return draw.call(this, off ? "\\node[text width=1cm] {};" : src, ...a); }; } });
    const wrong = []; for (const [want, pic, pre = ""] of [
      ["b,a,c", String.raw`\node[label=\cite{a},circle,every circle node/.style={label=\cite{c}}]{\cite{b}};`],
      ["b,a,x", String.raw`[every label/.style={execute at end node={\cite{x}}}]\node[label=above:\cite{a}]{\cite{b}};`],
      ["a,b,c", String.raw`[execute at begin node={\cite{a}}]\node{\cite{b}};\node{\cite{c}};`],
      ["a,b,c", String.raw`[execute at begin scope={\cite{a}}]\node{\cite{b}};\begin{scope}\node{\cite{c}};\end{scope}`],
      ["a,b,c,d", String.raw`\begin{scope}[execute at begin scope={\nocite{a}},execute at end scope={\nocite{d}}]\node{\cite{b}};\begin{scope}\node{\cite{c}};\end{scope}\end{scope}`],
      ["a,b,e", String.raw`[execute at begin picture={\node{\cite{a}};},execute at end picture={\node{\cite{e}};}]\node{\cite{b}};`],
      ["b", String.raw`\draw[label=\cite{a}](0,0)--node{\cite{b}}(1,1);`],
      ["b,a", String.raw`\draw[decorate,decoration={markings,mark=at position .5 with {\node{\cite{a}};}}](0,0)--node{\cite{b}}(1,1);`],
      ["b", String.raw`[decoration={markings,mark=at position .5 with {\node{\cite{a}};}}]\draw(0,0)--node{\cite{b}}(1,1);`],
      ["a,b", String.raw`\draw(0,0)edge["\cite{a}"](1,1) node{\cite{b}};`],
      ["b,a,c", String.raw`\node["\cite{a}",label=\cite{c}]{\cite{b}};`],
      ["a,b", String.raw`\draw(0,0)to[edge label=\cite{a}](1,1)node{\cite{b}};`],
      ["a,b,c", String.raw`\draw(0,0)to node{\cite{a}}(1,1)node[label=\cite{c}]{\cite{b}};`],
      ["a,b", String.raw`\draw(0,0)edge node{\cite{a}}(1,1) (1,1)node{\cite{b}};`],
      ["b,c,d,a", String.raw`\matrix[label=\cite{a}]{\node{\cite{b}};&\node[label=\cite{d}]{\cite{c}};\\};`],
      ["b,c,d,a", String.raw`\matrix[matrix of nodes,label=\cite{a}]{\cite{b}&|[label=\cite{d}]|\cite{c}\\};`],
      ["a,ca,b,cb", String.raw`\foreach\i in{a,b}{\node[label=\cite{c\i}]{\cite{\i}};}`],
      ["a,b,c,d", String.raw`\foreach\i/\j in{a/b,c/d}\node[label=\cite{\j}]{\cite{\i}};`],
      ["s1,s2,s3", String.raw`\foreach\i in{1,...,3}\node{\cite{s\i}};`],
      ["ax,ay,bx,by", String.raw`\foreach\i in{a,b}\foreach\j in{x,y}\node{\cite{\i\j}};`],
      ["1,l1,2,l2,e", String.raw`\draw(0,0)foreach\i in{1,2}{--(\i,0)node[label=\cite{l\i}]{\cite{\i}}}node{\cite{e}};`],
      ["a,la,b,lb", String.raw`\path node foreach\i in{a,b}[label=\cite{l\i}] at(0,0){\cite{\i}};`],
      ["b,a", String.raw`[l/.style={label=\cite{a}}]\draw[l/.style={draw}](0,0)node[l]{\cite{b}};\node[l]{};`],
      ["b,c,a", String.raw`[l/.style={label=\cite{a}}]\draw(0,0){[l/.style={draw}]node[l]{\cite{b}}}node[l]{\cite{c}};`],
      ["c,a,b", String.raw`[l/.style 2 args={label=\cite{#1},label=below:\cite{#2}}]\node[l={a}{b}]{\cite{c}};`],
      ["a,c", String.raw`[l/.code={\nocite{#1}}]\node[l=a]{\cite{c}};`],
      ["c,a,b", String.raw`[l/.style={label=\cite{#1}},l/.default=a]\node[l]{\cite{c}};\node[l=b]{};`],
      ["c,a", String.raw`[l/.style={label=\cite{a}}]\tikzset{m/.style=l}\node[m,l/.style={label=\cite{b}}]{\cite{c}};`],
      ["c,b,a", String.raw`\node[label={[label=\cite{a}]above:\cite{b}}]{\cite{c}};`],
      ["c,a,b", String.raw`\node[pin={[pin edge={draw}]above:\cite{a}},label=\cite{b}]{\cite{c}};`],
      ["c,a,b", String.raw`[execute at end node={\cite{a}}]\node[label=\cite{b}]{\cite{c}};`],
      ["a,b", String.raw`\coordinate[label=\cite{a}](p)at(0,0);\node at(p){\cite{b}};`],
      ["a,b", String.raw`\draw(0,0)coordinate[label=\cite{a}](p)--node[pos=.5]{\cite{b}}(1,0);`],
      ["b,a,c", String.raw`\tikzstyle{l}=[label=\cite{a}]\node[l]{\cite{b}};\tikzstyle{l}+=[label=\cite{c}]\node[l]{};`],
      ["b,a,c", String.raw`\node{A\begin{tikzpicture}[l/.style={label=\cite{a}}]\node[l]{\cite{b}};\end{tikzpicture}\cite{c}};`],
      ["b,c,a", String.raw`[l/.style={label=\cite{a}}]{\tikzset{l/.style={draw}}\node[l]{\cite{b}};}\node[l]{\cite{c}};`],
      ["x,w,c,y,v", String.raw`\node[execute at begin node={\cite{x}},execute at end node={\cite{y}},execute at begin node={\cite{w}},execute at end node={\cite{v}}]{\cite{c}};`],
      ["b,a", String.raw`\node[l]{\cite{b}};\pic{};`, String.raw`\tikzset{every picture/.style={l/.style={label=\cite{a}}}}`],
      ["x", String.raw`\node[text width=1cm]{[see \cite{x}]};`],
      ["y,x", String.raw`[execute at end picture={\node {\cite{x}};}]\node[text width=1cm]{\cite{y}};`],
      ["x", String.raw`\begin{scope}[execute at begin scope={\nocite{x}}]\node[text width=1cm]{A};\end{scope}`],
      ["y,x", String.raw`\node[label=above:{\cite{x}}] (node-a) {\cite{y}};`],
      ["y,x", String.raw`\node[text width=1cm] at ({1+1},0) [label=above:{\cite{x}}] {\cite{y}};`],
      ["y,x", String.raw`\node[text width=1cm]{A};\node[circle]{\cite{y}};`, String.raw`\tikzset{every circle node/.style={label=above:{\cite{x}}}}`],
      ["x", String.raw`[l/.style={execute at end node={\cite{x}}}]\node[text width=1cm,label={[l]above:A}]{B};`],
      ["x", String.raw`[every label/.style={execute at end node={\cite{x}}}]\node[text width=1cm,label=above:A]{B};`],
      ["", String.raw`[l/.style={label=\cite{x}}]\scope[l/.style={draw}]\node[text width=1cm]{A};\node[l]{B};\endscope`],
      ["x", String.raw`[l/.style={label=\cite{x}}]\begingroup\tikzset{l/.style={draw}}\node[l]{A};\endgroup\node[l]{B};`],
      ["x,y", String.raw`[l/.style={label=above:{\cite{#1}}}]\node[l={x,y}]{A};`],
      ["x", String.raw`[l/.style={label=above:{\cite{#1}}}]\node[l={x}]{A};`],
      ["x", String.raw`[l/.style={label=above:{\cite{#1}}},l/.default=x]\node[l]{A};`],
      ["x", String.raw`[every path/.style={l/.style={label=\cite{x}}}]\node[l,text width=1cm]{A};`],
      ["x", String.raw`\node[l,text width=1cm]{A};`, String.raw`\tikzset{every picture/.style={l/.style={label=\cite{x}}}}`],
      ["x", String.raw`\node[l,text width=1cm]{A};`, String.raw`\tikzset{every scope/.style={l/.style={label=\cite{x}}}}`],
      ["y,x", String.raw`\node[text width=1cm,label=above:{\cite{x}},node contents={\cite{y}}];`],
      ["x,y", String.raw`\foreach \i in {y} \node[text width=1cm]{\cite{x,\i}};`],
      ["x,y", String.raw`\node[text width=1cm,execute at begin node={\cite{x}}]{\cite{y}};`],
      ["y,x", String.raw`[l/.style={label=above:{\cite{x}}},l/.prefix style={label=below:{\cite{y}}}]\node[l,text width=1cm]{A};`],
      ["", String.raw`[l/.style={draw}]\node[l={\cite{x}},text width=1cm]{A};`],
      ["y", String.raw`\draw[label=\cite{x}] (0,0)--node {\cite{y}} (1,1);`],
      ["a,b", String.raw`[l/.style args={#1 and #2}{label=\cite{#1},pin=\cite{#2}}]\node[l=a and b]{A};`],
      ["c,a,b1,b2", String.raw`[l/.style={label=\cite{a}}]\foreach\i in{1,2}{\tikzset{l/.append style={pin=\cite{b\i}}}\node[l]at(\i,0){\cite{c}};}\node[l]{};`],
      ["c,k1,k2", String.raw`[l/.style={label=\cite{k\i}}]\foreach\i in{1,2}{\node[l]at(\i,0){\cite{c}};}`],
      ["a3,b4", String.raw`\foreach\i[count=\n from 3]in{a,b}{\node at(\n,0){\cite{\i\n}};}`],
      ["a,b,c,d", String.raw`\path(0,0)node(a){\cite{a}}edge[bend left]node[above]{\cite{b}}(1,0)edge node[label=\cite{d}]{\cite{c}}(2,0);`],
      ["a,b,c,e1,e2", String.raw`\node{\cite{a}}child{node[label=\cite{c}]{\cite{b}}}child foreach\i in{1,2}{node{\cite{e\i}}};`],
      ["a,b,c,d", String.raw`\draw(0,0)--(1,0)node[midway,label=\cite{b}]{\cite{a}}--(1,1)node{\cite{c}};\node[below=2pt of current bounding box.south]{\cite{d}};`],
      ["a,b,c,d", String.raw`\node(a){\begin{tabular}{c}\cite{a}\\\cite{b}\end{tabular}};\node[label={[red,font=\small]left:\cite{d}}]{\textbf{\cite{c}}};`],
      ["a,b,c,d", String.raw`\matrix(m)[matrix of nodes,nodes={draw},column sep=1cm]{\cite{a}&\cite{b}\\\cite{c}&{}\\};\draw(m-1-1)--(m-2-1)node{\cite{d}};`],
      ["a,p,b", String.raw`\begin{scope}[xshift=1cm,l/.style={pin=\cite{p}}]\begin{scope}\node[l]{\cite{a}};\end{scope}\end{scope}\node[l/.try]{\cite{b}};`],
      ["b,a", String.raw`\draw[postaction={decorate,decoration={markings,mark=at position .5 with {\node{\cite{a}};}}}](0,0)--node{\cite{b}}(1,1);`],
      ["a,b", String.raw`\path[decorate,decoration={text along path,text={|\cite{a}|x}}](0,0)--(3,0);\node{\cite{b}};`],
      ["a,b", String.raw`\newcommand\bx[1]{\node{\cite{#1}};}\bx{a}\bx{b}`],
      ["a,b,c,e", String.raw`\draw(0,0)--(1,0)node(n)[right,align=left]{\cite{a}\\\cite{b}};\draw(n.south)--++(0,-1)node[l/.style={label=\cite{e}},l]{\cite{c}};`],
      ["a,b,c", String.raw`\foreach\x/\l in{0/{a,b},1/c}{\node at(\x,0){\cite{\l}};}`],
      ["b,c,a", String.raw`\tikzstyle{l}=[label=\cite{a}]\begin{scope}\tikzstyle l=[draw]\node[l]{\cite{b}};\end{scope}\node[l]{\cite{c}};`],
      ["b,a", String.raw`\tikzstyle{every node}=[draw,execute at end node=\cite{a}]\node{\cite{b}};`],
      ["b,a", String.raw`\draw(0,0)to[edge label=\cite{a}]node{\cite{b}}(1,1);`],
      ["b,a", String.raw`\draw(0,0)edge[edge label=\cite{a}]node{\cite{b}}(1,1);`],
      ["b,a", String.raw`\draw(0,0)to["\cite{a}"]node{\cite{b}}(1,1);`],
      ["b,a,c,d", String.raw`\draw(0,0)edge["\cite{a}",edge label=\cite{c},edge node={node{\cite{d}}}]node{\cite{b}}(1,1);`],
      ["aa,ac,bb,bc", String.raw`\foreach\i in{a,b}{\foreach\j in{\i,c}{\node{\cite{\i\j}};}}`],
    ]) { const got = keys(D(pre + String.raw`\begin{tikzpicture}` + pic + String.raw`\end{tikzpicture}`)); if (got !== want) wrong.push([pic, got, want]); }
    check("references-not-drawn-as-pdflatex", !wrong.length, wrong);
    // (loops over text, edges, matrices' rows and columns, trees, pics, code and choices, and random mixes of them)
    const rows = JSON.parse(readFileSync(new URL("./tikz-cite-vectors.json", import.meta.url), "utf8")).rows, off1 = rows.map(([want, before, pic]) => [pic, keys(D(before + String.raw`\begin{tikzpicture}` + pic + String.raw`\end{tikzpicture}`)), want]).filter(([, got, want]) => got !== want);
    check("references-as-pdflatex", rows.length > 200 && !off1.length, off1);
    let sd = 7; const rnd = () => { sd = (sd + 0x6D2B79F5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }, pick = (a) => a[Math.floor(rnd() * a.length)];
    const cite = () => "\\cite{" + pick([..."abcdef"]) + "}", name = () => pick(["l", "m"]), def = () => pick([name(), name(), "every node"]) + "/." + pick(["style", "append style"]) + "={" + pick(["draw", "red,label=below:{" + cite() + "}", "label=" + cite()]) + "}";
    const o = () => { const a = []; while (rnd() < 0.6) a.push(pick([name, name, def, () => "label={" + cite() + "}"])()); return a.length ? "[" + a.join() + "]" : ""; }, node = () => "\\node" + o() + " {" + pick(["A", cite()]) + "};";
    const step = (d) => (d > 2 ? node : pick([node, node, () => "\\tikzset{" + def() + "}", () => "\\draw" + o() + " (0,0) -- node" + o() + " {" + cite() + "} (1,1);", () => "\\begin{scope}" + o() + body(d + 1) + "\\end{scope}", () => "\\foreach \\i in {1} {" + body(d + 1) + "}"]))(), body = (d) => Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => step(d)).join("");
    let n = 0; const bad = [];
    for (let k = 0; k < 200; k++) { const doc = String.raw`\tikzset{l/.style={label=\cite{a}},m/.style={red}}\begin{tikzpicture}` + o() + body(0) + String.raw`\end{tikzpicture}`; off = false; const u = D(doc); off = true; if (u.problems.length) continue; n++; const v = D(doc); if (!v.problems.length || keys(v) !== keys(u)) bad.push([doc, keys(u), keys(v)]); }
    check("references-counted-as-drawn", n > 100 && !bad.length, [n, bad[0]]);
    installFigures(figuresCode);
  }
  // (styles naming styles, many times over, in a picture that isn't drawn: a bounded count)
  { const t0 = performance.now(), names = [..."abcdefghijklmnop"]; all("\\tikzset{" + names.map((c, k) => c + c + "/.style={" + (k ? (names[k - 1].repeat(2) + ",").repeat(9) : "label=\\cite{x}") + "}").join() + "}", ("\\node[pp,text width=2cm] {A" + "[".repeat(2000) + "};\\end{tikzpicture}\\begin{tikzpicture}").repeat(40)); check("references-count-bounded", performance.now() - t0 < 1500, performance.now() - t0); }
  // (the limits count the line's own text with its references', in bytes)
  const own = doc(["\\node {" + "a ".repeat(3500) + "\\cite[" + "n".repeat(2000) + "]{x}};"]), wide = doc(["\\foreach \\i in {1,...,45} \\node {\\cite[" + "\u2013".repeat(2050) + "]{x}};"]);
  check("references-limits-in-bytes", own.problems.some((p) => /line of a node's text over 8 KiB/.test(p.name)) && wide.problems.some((p) => /node text past 256 KiB/.test(p.name)), [own.problems, wide.problems]);
  // (a note's \ref, in the text and in math)
  const note = doc([]) && new Engine().update(String.raw`\documentclass{article}\begin{document}\section{S}\label{s}\par N \cite[Sec.~\ref{s}, \ref{t}]{x}.\par $\cite[$k$, \ref{t}]{x}$\section{T}\label{t}\begin{thebibliography}{9}\bibitem{x} Xx\end{thebibliography}\end{document}`, { cold: true }).chunks.join("");
  check("references-in-notes", text(note).includes("N[1,Sec.1,2].") && text(note).includes("[1,k,2]"), text(note));
  const w = doc([String.raw`\draw (\ref{s},0) -- (1,1);`]).problems.find((p) => /tikz/.test(p.name))?.name ?? "";
  check("references-named", w.includes("\\ref{...}") && !/[\ue000-\uf8ff]/.test(w), w);
  const u = doc([String.raw`\draw[foo] (0,0) -- node {\cite{y}} (1,1);`]);
  check("references-not-drawn", u.problems.some((p) => /foo/.test(p.name)) && u.cites.keys.join() === "y", [u.problems, u.cites]);
});

// ---- regular polygons beyond the box (Dec 18 2026, pgf 3.1.11a's own paths, read from its PDF, bp taken to pt): where the path starts
// (corner 1, so a dash pattern starts where TikZ's does), every corner rounded, edges cut at the border, compass and angle
// anchors; a fractional count of sides named; a border lookup costs the same for any count of sides
section("polygons", () => {
  const start = (src) => points(draw(src))[0];
  const s3 = start("\\node[draw, regular polygon, regular polygon sides=3, minimum size=42pt] {};"), s4 = start("\\node[draw, regular polygon, regular polygon sides=4, minimum size=42pt] {};");
  const s6 = start("\\node[draw, dashed, regular polygon, regular polygon sides=6, minimum size=42pt] {};");
  check("poly-starts-at-corner-1", near(s3[0], 0) && near(s3[1], 21) && near(s4[0], 14.84944) && near(s4[1], 14.84944) && near(s6[0], 10.5) && near(s6[1], 18.18653), [s3, s4, s6]);
  const rd = draw("\\node[draw, regular polygon, regular polygon sides=3, rounded corners=4pt, minimum size=40pt] {};");
  check("poly-rounded-every-corner", (/d="([^"]+)"/.exec(rd)[1].match(/C/g) || []).length === 3, rd);
  // (Codex on #18857: each cutback measured from the polygon's own corners, so all six are equal (4pt, a straight 2pt left
  //  of each 10pt side), and the path starts just after corner 1, as pgf's does: its on-curve points, M, L and each
  //  curve's end, in order)
  const onCurve = (h) => { const [x0, , , y1] = box(h); return [.../d="([^"]+)"/.exec(h)[1].matchAll(/([MLC])([^MLCZ]+)/g)].map((m) => m[2].trim().split(" ").pop().split(",").map(Number)).map((q) => [q[0] + x0, y1 - q[1]]); };
  const h6 = onCurve(draw("\\node[draw, regular polygon, regular polygon sides=6, rounded corners, minimum size=20pt] {};"));
  const w6 = [[1, 8.6604], [-1, 8.6604], [-7, 5.1963], [-8, 3.4641], [-8, -3.4641], [-7, -5.1963], [-1, -8.6604], [1, -8.6604], [7, -5.1963], [8, -3.4641], [8, 3.4641], [7, 5.1963], [1, 8.6604]];
  check("poly-rounded-equal-cutbacks", h6.length === w6.length && h6.every((q, k) => near(q[0], w6[k][0], 0.03) && near(q[1], w6[k][1], 0.03)), h6);
  const d6 = start("\\node[draw, dashed, regular polygon, regular polygon sides=6, rounded corners=2pt, minimum size=42pt] {};");
  check("poly-rounded-dash-start", near(d6[0], 8.5) && near(d6[1], 18.1868), d6);
  const h = draw("\\node[regular polygon, regular polygon sides=3, draw, minimum width=0.9cm] (a) at (0,0) {}; \\coordinate (t) at (0,2); \\draw (a) -- (2,0) (a) -- (t) (a) -- (-1.5,-1);"), [x0, , , y1] = box(h);
  const ms = [...[...h.matchAll(/ d="([^"]+)"/g)].pop()[1].matchAll(/M(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1] + x0, y1 - +m[2]]);
  const want = [[7.62374, 0], [0, 13.20442], [-9.90349, -6.60237]];
  check("poly-edge-cut-starts", ms.length === 3 && ms.every((q, k) => near(q[0], want[k][0], 0.05) && near(q[1], want[k][1], 0.05)), ms);
  const hp = draw("\\node[regular polygon, regular polygon sides=7, minimum width=2cm] (a) at (0,0) {}; \\draw (a.east) -- (a.north) (a.200) -- (a.south west);"), [hx, , , hy] = box(hp);
  const hq = [...hp.matchAll(/ d="([^"]+)"/g)].pop()[1].match(/-?[\d.]+,-?[\d.]+/g).map((t) => t.split(",").map(Number)).map((q) => [q[0] + hx, hy - q[1]]);
  const hw = [[26.49938, 0], [0, 28.67633], [-25.61114, -9.32171], [-18.38526, -18.38526]];
  check("poly-heptagon-anchors", hq.length === 4 && hq.every((q, k) => near(q[0], hw[k][0], 0.05) && near(q[1], hw[k][1], 0.05)), hq);
  const frac = named("\\node[draw, regular polygon, minimum size=40pt, regular polygon sides=3.5] {};");
  check("poly-fractional-sides-named", typeof frac === "string" && /regular polygon's sides/.test(frac), frac);
  const t0 = performance.now(), big = named("\\node[regular polygon, regular polygon sides=20000] (p) {}; \\foreach \\i in {1,...,10000} \\draw (p.east) -- (1,0);"), ms2 = performance.now() - t0;
  check("poly-border-lookup-constant", ms2 < 1500 && (big === null || !/NOT NAMED/.test(big)), [ms2, big]);
});
// ---- the baseline option (Dec 19 2026): the picture's y that sits on the text's baseline, so its bottom is that far
// below it (TeX's box: depth max(0, b - y0), height max(0, y1 - b)). TeX's numbers from pdflatex (pgf 3.1.11a): each
// picture's \\dp, or b - y0 when it is above or below the picture. A bare number is pt; plain baseline is 0pt. Read when
// the picture ends, so the current bounding box and every node are known
section("baseline", () => {
  const BASE = [
    ["none", "", "\\draw (0,0) rectangle (1,2);", null],
    ["plain", "baseline", "\\draw (0,-1) rectangle (1,2);", 28.65274],
    ["bbox-center", "baseline=(current bounding box.center)", "\\draw (0,0) rectangle (1,2);", 28.65274],
    ["ex", "baseline=-0.5ex", "\\draw (0,-1) rectangle (1,1);", 26.49997],
    ["yshift-bbox", "baseline={([yshift=-1ex]current bounding box.center)}", "\\draw (0,0) rectangle (1,2);", 24.3472],
    ["node-base", "baseline=(char.base)", "\\node[draw] (char) at (0,1) {x}; \\draw (0,0) -- (1,0);", 26.49997],
    ["above", "baseline=3cm", "\\draw (0,0) rectangle (1,2);", 85.55826],
    ["below", "baseline=-2cm", "\\draw (0,0) rectangle (1,2);", -56.70551],
    ["node-center", "baseline=(M.center)", "\\node (M) at (2,3) {$M$}; \\draw (0,0) -- (1,1);", 85.55823],
    ["scaled-north", "scale=2,baseline=(current bounding box.north)", "\\draw (0,0) rectangle (1,1);", 57.30548],
    ["xy-point", "baseline={(0,0.5)}", "\\draw (0,0) rectangle (1,2);", 14.42636],
    ["bare-number", "baseline=1", "\\draw (0,0) rectangle (1,2);", 1.2],
    ["bbox-south", "baseline=(current bounding box.south)", "\\draw[->] (0,0) -- (1,1);", 0],
    // (TESTS and Codex on #19053: the point and its shift are read in the canvas, outside the picture's scale, rotate,
    //  x/y vectors; a node's mid anchor is half the picture font's ex above its base, whatever the node's own font)
    ["scale-half-yshift", "scale=0.5,baseline={([yshift=-.5ex]current bounding box.center)}", "\\draw (0,0) rectangle (2,2);", 12.27],
    ["scale-yshift-ex", "scale=2,baseline={([yshift=-.5ex]current bounding box.center)}", "\\draw (0,0) rectangle (1,1);", 26.5],
    ["scale-yshift-cm", "scale=2,baseline={([yshift=0.5cm]current bounding box.center)}", "\\draw (0,0) rectangle (1,1);", 42.88],
    ["scale-point", "scale=2,baseline={(0,0.25)}", "\\draw (0,0) rectangle (1,1);", 7.31],
    ["xy-vectors-point", "x=2cm,y=2cm,baseline={(0,0.5)}", "\\draw (0,0) rectangle (1,1);", 14.43],
    ["yscale-point", "yscale=0.5,baseline={(0,1)}", "\\draw (0,0) rectangle (1,2);", 28.65],
    ["scale-point-tall", "scale=2,baseline={(0,0.5)}", "\\draw (0,0) rectangle (1,2);", 14.42636],
    ["scale-yshift-pt", "scale=2,baseline={([yshift=5pt]current bounding box.center)}", "\\draw (0,0) rectangle (1,2);", 62.10548],
    ["rotate-xshift", "rotate=90,baseline={([xshift=10pt]current bounding box.center)}", "\\draw (0,0) rectangle (1,2);", 14.42638],
    ["node-mid-large", "baseline=(A.mid)", "\\node[font=\\Large] (A) {x};", 5.48575],
  ];
  const bad = [];
  for (const [name, o, body, want] of BASE) {
    let got;
    try { const va = /vertical-align:([^;]+);/.exec(draw((o ? "[" + o + "]" : "") + body))[1]; got = va === "baseline" ? null : -parseFloat(va); } catch (e) { got = "ERR " + (e.why ?? e.message); }
    if (!(want === null ? got === null : typeof got === "number" && Math.abs(got - want) <= 0.05)) bad.push([name, got, want]);
  }
  check("baseline-as-tex", bad.length === 0 && BASE.length === 23, bad);
  // (a picture under 1pt tall, its span 1pt: its top on the baseline, as TeX's box of height 0 and depth 0.4pt, the
  //  stroke below the baseline, not above it)
  const thin = draw("[baseline=(current bounding box.north)] \\draw (0,0) -- (1,0);"), tva = parseFloat(/vertical-align:([^;]+);/.exec(thin)[1]), th = parseFloat(/height:([\d.]+)pt/.exec(thin)[1]);
  check("baseline-thin-picture-top", near(tva + th, 0), [tva, th]);
  // (what it doesn't draw is named: another option before the point, an anchor of the bounding box it doesn't have)
  const rot = named("[baseline={([rotate=10]current bounding box.center)}] \\draw (0,0) -- (1,1);"), anc = named("[baseline=(current bounding box.base)] \\draw (0,0) -- (1,1);");
  const nw = named("[baseline=(current bounding box.northwest)] \\draw (0,0) -- (1,1);");
  check("baseline-unsupported-named", /baseline option/.test(rot ?? "") && /current bounding box/.test(anc ?? "") && /current bounding box/.test(nw ?? ""), [rot, anc, nw]);
});
// ---- \\clip and \\definecolor in a picture (Dec 19 2026; R's tikzDevice writes both, many times in one picture). A clip
// path's own extent joins the box, which then takes nothing more until its scope ends (pdflatex, pgf 3.1.11a: each
// picture's current bounding box); what follows it in its scope is painted inside it, nested clips inside each other.
// \\definecolor is xcolor's (rgb, RGB, gray, HTML, cmyk), local to the picture and to its scope, as TeX's groups
section("clip-definecolor", () => {
  const CLIP = [
    ["clip-first", "\\clip (0,0) rectangle (1,1); \\draw (-1,-1) -- (3,3);", [0, 0, 28.45274, 28.45274]],
    ["clip-after", "\\draw (-1,-1) -- (3,3); \\clip (0,0) rectangle (1,1);", [-28.65274, -28.65274, 85.55823, 85.55823]],
    ["clip-scope-ends", "\\begin{scope}\\path[clip] (0,0) rectangle (1,1); \\draw (-1,-1) -- (3,3);\\end{scope} \\draw (0,0) -- (2,0);", [-0.2, -0.2, 57.10548, 28.45274]],
    ["clip-nested", "\\path[clip] (0,0) rectangle (2,2); \\clip (1,1) rectangle (3,3); \\draw (-1,-1) -- (4,4);", [0, 0, 56.90549, 56.90549]],
    ["clip-drawn", "\\path[draw,clip] (0,0) rectangle (1,1); \\fill (0.5,0.5) circle (1);", [-0.2, -0.2, 28.65274, 28.65274]],
    ["clip-empty-scope", "\\begin{scope}\\clip (0,0) rectangle (1,1);\\end{scope} \\draw (-1,-1) -- (3,3);", [-28.65274, -28.65274, 85.55823, 85.55823]],
    ["clip-circle", "\\clip (0,0) circle (1); \\fill (-2,-2) rectangle (2,2);", [-28.45274, -28.45274, 28.45274, 28.45274]],
  ];
  const bad = [];
  for (const [name, src, t] of CLIP) { let b; try { b = box(draw(src)); } catch (e) { bad.push([name, e.why ?? e.message]); continue; } if (!b.every((v, q) => Math.abs(v - t[q]) <= 0.05)) bad.push([name, b, t]); }
  check("clip-boxes-as-tex", bad.length === 0, bad);
  // (painted inside: the path after a clip refers to it, the one before doesn't; a nested clip is inside the outer one;
  //  after its scope, nothing is clipped)
  const h = draw("\\draw (0,0) -- (1,0); \\begin{scope}\\clip (0,0) rectangle (2,2); \\clip (1,1) rectangle (3,3); \\draw (-1,-1) -- (4,4);\\end{scope} \\draw (0,1) -- (1,1);");
  const ps = [...h.matchAll(/<path d="[^"]*" fill="[^"]*" stroke="[^"]*"( clip-path="url\(#([^)]+)\)")?/g)].map((m) => m[2] ?? null), cps = [...h.matchAll(/<clipPath id="([^"]+)"( clip-path="url\(#([^)]+)\)")?>/g)].map((m) => [m[1], m[3] ?? null]);
  check("clip-painted-inside", ps.length === 3 && ps[0] === null && ps[2] === null && cps.length === 2 && ps[1] === cps[1][0] && cps[1][1] === cps[0][0] && cps[0][1] === null, [ps, cps]);
  // (a node's text is drawn when it lies inside the clip, named when the clip would cut it)
  const inside = named("\\clip (0,0) rectangle (2,1); \\node at (1,0.5) {$x$};"), across = named("\\clip (0,0) rectangle (2,1); \\node at (2,0.5) {$x$};"), round = named("\\clip (0,0) circle (1); \\node at (0,0) {$x$};");
  check("clip-node-text", inside === null && /text across a clip/.test(across ?? "") && /text across a clip/.test(round ?? ""), [inside, across, round]);
  // (\definecolor: each model's colour as xcolor's; a later one replaces an earlier; local to its scope and its picture)
  const col = (src) => [...draw(src).matchAll(/stroke="(rgb\([^)]+\)|#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]);
  const c1 = col("\\definecolor{a}{gray}{0.20} \\draw[a] (0,0) -- (1,0); \\definecolor{a}{RGB}{50,136,189} \\draw[a] (0,0) -- (1,1); \\definecolor{b}{rgb}{1,0.5,0} \\draw[b] (0,0) -- (0,1); \\definecolor{c}{HTML}{3288BD} \\draw[c] (0,0) -- (1,2); \\definecolor{d}{cmyk}{0,1,1,0.5} \\draw[d] (0,0) -- (2,1);");
  check("definecolor-models", JSON.stringify(c1) === JSON.stringify(["rgb(51,51,51)", "rgb(50,136,189)", "rgb(255,128,0)", "rgb(50,136,189)", "rgb(128,0,0)"]), c1);
  const R1 = { colors: {}, idn: 0 }, scoped = named("\\begin{scope}\\definecolor{z}{gray}{0.5}\\end{scope} \\draw[draw=z] (0,0) -- (1,0);");
  draw("\\definecolor{z}{gray}{0.5} \\draw[z] (0,0) -- (1,0);", { label }, R1);
  check("definecolor-local", /colour the preview doesn't know: z/.test(scoped ?? "") && !Object.hasOwn(R1.colors, "z"), [scoped, R1.colors]);
  const unk = named("\\definecolor{q}{hsb}{0.5,1,1} \\draw[q] (0,0) -- (1,0);"), out = named("\\definecolor{q}{RGB}{300,0,0} \\draw[q] (0,0) -- (1,0);");
  // (Codex on #19239 at 3baebced, pdflatex's results: a definition replaces xcolor's own name; a \\foreach pass is a TeX
  //  group for colours but not for clips (a pgf scope); cmyk as xcolor converts it (1 - min(1, c + k)); a mix rounded
  //  once, at the end; any name and 0. read; an empty \\clip clips everything; the box frozen after the clip path's own
  //  nodes; a triangle is not a rectangle, a closed --- rectangle is; a rectangle and a circle leave a hole (pgf's
  //  rectangle goes up its first side); clip's .style replaces it, .append style adds; fill with clip refused)
  const fillOf = (src) => { try { return (/<path d="[^"]*" fill="([^"]+)"/.exec(draw(src)) || [])[1]; } catch (e) { return "ERR " + (e.why ?? e.message); } };
  const tryDraw = (src) => { try { return draw(src); } catch (e) { return "ERR " + (e.why ?? e.message); } }, tryBox = (h) => (h.startsWith("ERR") ? [NaN, NaN, NaN, NaN] : box(h));
  const cx = [
    [fillOf("\\definecolor{red}{RGB}{0,0,255}\\fill[red] (0,0) rectangle (1,1);"), "rgb(0,0,255)"],
    [fillOf("\\definecolor{foo}{rgb}{1,0,0}\\foreach \\i in {1}{\\definecolor{foo}{rgb}{0,0,1}}\\fill[foo] (0,0) rectangle (1,1);"), "rgb(255,0,0)"],
    [fillOf("\\definecolor{ink}{cmyk}{.5,.25,0,.5}\\fill[red!50!ink] (0,0) rectangle (1,1);"), "rgb(128,32,64)"],
    // (Codex round 2: a tint of a cmyk colour mixes in cmyk, white there 0,0,0,0: (0.5,0,0,0.25), RGB (64,191,191))
    [fillOf("\\definecolor{ink}{cmyk}{1,0,0,.5}\\fill[ink!50] (0,0) rectangle (1,1);"), "rgb(64,191,191)"],
    // (Codex's final review: a gray first (white, gray, black...) takes the other's model, so white!50!ink is the same
    //  cmyk tint; a 0% mix takes the other colour as it is, model and all; a tiny cmyk component is read)
    [fillOf("\\definecolor{ink}{cmyk}{1,0,0,.5}\\fill[white!50!ink] (0,0) rectangle (1,1);"), "rgb(64,191,191)"],
    [fillOf("\\definecolor{ink}{cmyk}{1,0,0,.5}\\fill[ink!0!red!50!ink] (0,0) rectangle (1,1);"), "rgb(128,64,64)"],
    [fillOf("\\definecolor{ink}{cmyk}{.0000001,0,0,.5}\\fill[ink] (0,0) rectangle (1,1);"), "rgb(128,128,128)"],
    [fillOf("\\definecolor{foo}{rgb}{.5,.5,.5}\\fill[foo!50] (0,0) rectangle (1,1);"), "rgb(191,191,191)"],
    [fillOf("\\definecolor{123}{RGB}{0,255,0}\\fill[123] (0,0) rectangle (1,1);"), "rgb(0,255,0)"],
    [fillOf("\\definecolor{foo}{gray}{0.}\\fill[foo] (0,0) rectangle (1,1);"), "rgb(0,0,0)"],
  ];
  check("definecolor-as-xcolor", cx.every(([g, w]) => g === w), cx);
  const e6 = tryDraw("\\draw (0,0)--(1,0);\\clip;\\fill[red] (0,0) rectangle (2,2);"), e7 = tryDraw("\\foreach \\i in {1}{\\clip (0,0) rectangle (1,1);}\\fill[red] (-1,-1) rectangle (3,3);");
  check("clip-empty-and-foreach", tryBox(e6).every((v, q) => Math.abs(v - [-0.2, -0.2, 28.65274, 0.2][q]) <= 0.05) && /fill="rgb\(255,0,0\)"[^>]*clip-path/.test(e6) && /fill="rgb\(255,0,0\)"[^>]*clip-path/.test(e7), [tryBox(e6), tryBox(e7)]);
  const b10 = tryBox(tryDraw("\\clip (0,0) rectangle (2,2) node[draw,minimum size=1cm] {};"));
  check("clip-own-nodes-in-box", b10.every((v, q) => Math.abs(v - [0, 0, 71.33185, 71.33185][q]) <= 0.05), b10);
  const tri = named("\\clip (0,0)--(2,0)--(2,2)--(2,2)--cycle;\\node at (.5,1.5) {A};"), lin = named("\\clip (0,0)--(2,0)--(2,2)--(0,2)--(0,0);\\node at (1,1) {A};");
  check("clip-rect-or-not", /text across a clip/.test(tri ?? "") && lin === null, [tri, lin]);
  const hole = /<clipPath[^>]*><path d="M0,113.82M0,113.82L0,0L113.82,0L113.82,113.82Z/.test(tryDraw("\\clip (-2,-2) rectangle (2,2) (0,0) circle (1);\\fill[blue] (-3,-3) rectangle (3,3);"));
  check("rectangle-pgf-direction", hole, null);
  const st13 = tryDraw("\\tikzset{clip/.style={draw}}\\clip (0,0) rectangle (1,1);\\fill[red] (-1,-1) rectangle (2,2);"), ap13 = tryDraw("\\tikzset{clip/.append style={draw}}\\clip (0,0) rectangle (1,1);\\fill[red] (-1,-1) rectangle (2,2);");
  check("clip-style-semantics", !/<clipPath/.test(st13) && /stroke="rgb\(0,0,0\)"/.test(st13) && /<clipPath/.test(ap13) && /stroke="rgb\(0,0,0\)"/.test(ap13), null);
  check("clip-fill-refused", /clipping path that is also filled/.test(named("\\path[clip,fill=blue] (0,0) rectangle (2,2);\\fill[red] (1,1) rectangle (3,3);") ?? ""), null);
  check("definecolor-unsupported-named", /definecolor the preview doesn't draw/.test(unk ?? "") && /definecolor the preview doesn't draw/.test(out ?? ""), [unk, out]);
});
section("bounds", () => {
  const t0 = Date.now();
  const cases = {
    "a style naming itself": "[a/.style={a}] \\draw[a] (0,0) -- (1,0);",
    "two styles naming each other": "[a/.style={b}, b/.style={a}] \\draw[a] (0,0) -- (1,0);",
    "\\foreach nested past its depth": "\\foreach \\a in {1} \\foreach \\b in {1} \\foreach \\c in {1} \\foreach \\d in {1} \\foreach \\e in {1} \\draw (0,0) -- (1,0);",
    "\\foreach bodies past their total": "\\foreach \\a in {1,...,101} \\foreach \\b in {1,...,101} \\draw (\\a,\\b) -- +(1,0);",
    "a \\foreach range past its total": "\\foreach \\a in {1,...,100000} \\draw (0,0) -- (1,0);",
    "\\foreach chained past its depth": Array.from({ length: 8000 }, (_, k) => "\\foreach \\v" + k.toString(26).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 26))) + " in {1} ").join("") + "\\draw (0,0) -- (1,0);",
    "scopes nested past their depth": "\\begin{scope}".repeat(9000) + "\\draw (0,0) -- (1,0);" + "\\end{scope}".repeat(9000),
    "styles fanning out": "[a/.style={red}" + "bcdefgh".split("").map((c, k) => ", " + c + "/.style={" + Array(10).fill("abcdefg"[k]).join(",") + "}").join("") + "] \\draw[h] (0,0) -- (1,1);",
    "a \\foreach body grown past the source's size": "\\foreach \\x in {" + Array(5000).fill(111).join(",") + "} {" + "\\x".repeat(100000) + "}",
    // (a value naming a later variable: each replacement checked on the text as it is then, three reviewers' probes)
    "a later variable in a value (1)": "\\foreach \\x/\\y in {" + "\\y".repeat(1000) + "/" + "1".repeat(1000) + "} {" + "\\x".repeat(100) + "}",
    "a later variable in a value (2)": "\\foreach \\a/\\b in {" + "\\b".repeat(300) + "/" + "red ".repeat(300).trim() + "} {\\draw[\\a](0,0)--(1,1);}",
    "a later variable in a value (3)": "\\foreach \\a/\\b in {\\b/" + "Z".repeat(100) + "} {" + "\\a ".repeat(10000) + "}",
    "picture text read past its total": "\\foreach \\x in {1,...,9999} {%" + "c".repeat(200000) + "\n}",
    "a range that never ends": "\\foreach \\a in {1,1,...,5} \\draw (0,0) -- (1,0);",
    "a grid past its lines": "\\draw[step=0.001] (0,0) grid (10,10);",
    "a grid step of 0": "\\draw[step=0] (0,0) grid (1,1);",
    "a point too far": "\\draw (0,0) -- (1000000,0);",
    "an expression too long": "\\draw (0,0) -- ({" + "1+".repeat(300) + "1},0);",
    "an expression too deep": "\\draw (0,0) -- ({" + "(".repeat(60) + "1" + ")".repeat(60) + "},0);",
    "division by 0": "\\draw (0,0) -- ({1/0},0);",
    "sqrt of a negative": "\\draw (0,0) -- ({sqrt(-1)},0);",
    "tan(90)": "\\draw (0,0) -- ({tan(90)},0);",
    "ln(0)": "\\draw (0,0) -- ({ln(0)},0);",
    "overflow": "\\draw (0,0) -- ({10^400},0);",
    "a scale of 0 then a named point": "\\coordinate (A) at (1,1); \\draw[scale=0] (0,0) -- (A);",
    "a command without its ;": "\\draw (0,0) -- (1,0)",
    "an unbalanced (": "\\draw (0,0 -- (1,0);",
    "an unknown command": "\\frobnicate (0,0);",
    "an unknown option": "\\draw[wiggly] (0,0) -- (1,0);",
    "a node's text width": "\\node[text width=2cm] {};",
    "too many nodes": "\\foreach \\i in {1,...,2001} \\node at (0,0) {};",
    "an anchor unknown": "\\node (A) {}; \\draw (A.top) -- (1,0);",
    "a node not defined": "\\node[right=of Z] {};",
    "a font unknown": "\\node[font=\\Tiny] {};",
    "a node stretched to nothing": "\\node[xscale=0] {};",
    "\\shade": "\\shade (0,0) rectangle (1,1);",
    "an axis inside": "\\begin{axis} \\end{axis}",
    "a picture past its source size": "\\draw (0,0) -- (1,0);" + " ".repeat(TIKZ_LIMITS.SRC_MAX),
    "an empty picture": "",
  };
  // (each by its own name: a bound turned off must not pass because another one, or a later check, catches the case)
  const why = {
    "a style naming itself": /^styles naming styles more than 8 deep/, "two styles naming each other": /^styles naming styles more than 8 deep/,
    "\\foreach nested past its depth": /^\\foreach inside \\foreach more than 4 deep$/, "\\foreach chained past its depth": /^\\foreach inside \\foreach more than 4 deep$/, "\\foreach bodies past their total": /^\\foreach bodies expanded more than 10000 times$/,
    "a \\foreach range past its total": /^a \\foreach range of more than 10000 items$/, "a range that never ends": /^a \\foreach range that never ends$/,
    "scopes nested past their depth": /^scopes inside scopes more than 32 deep$/, "styles fanning out": /^options and styles past 1000000 bytes applied in all/,
    "a later variable in a value (1)": /^a \\foreach body over 256 KiB once its variables are replaced$/, "a later variable in a value (2)": /^a \\foreach body over 256 KiB once its variables are replaced$/,
    "a later variable in a value (3)": /^a \\foreach body over 256 KiB once its variables are replaced$/,
    "a \\foreach body grown past the source's size": /^a \\foreach body over 256 KiB once its variables are replaced$/, "picture text read past its total": /^more than 4 MiB of picture text read/,
    "a grid past its lines": /^a grid of more than 2000 lines$/, "a grid step of 0": /^a grid with a step of 0$/, "a point too far": /^a point farther than/,
    "an expression too long": /^an expression over 400 characters$/, "an expression too deep": /^an expression nested over 40 deep$/, "division by 0": /^division by 0$/,
    "sqrt of a negative": /^sqrt of a negative number/, "tan(90)": /^tan\(90\) is infinite$/, "ln(0)": /^ln of 0$/, "overflow": /^a value too large/,
    "a scale of 0 then a named point": /flattens the picture/, "a command without its ;": /without its ;$/, "an unbalanced (": /^an unbalanced \(/,
    "an unknown command": /^\\frobnicate isn't drawn/, "an unknown option": /: wiggly$/, "a node's text width": /^a node's text width isn't drawn by the preview yet$/,
    "too many nodes": /^more than 2000 nodes in a picture$/, "an anchor unknown": /^an anchor the preview doesn't know: top$/, "a node not defined": /^a node not defined before it is used: \(Z\)$/,
    "a font unknown": /^a font the preview doesn't set: \\Tiny$/, "a node stretched to nothing": /^a node scaled to nothing$/,
    "\\shade": /^\\shade isn't drawn/, "an axis inside": /^the axis environment inside a picture/, "a picture past its source size": /^a picture over 256 KiB/, "an empty picture": /^an empty picture$/,
  };
  // (each in its own process, killed at 10 s; each must also finish its own work within 1.5 s)
  const slow = [];
  const unnamed = Object.entries(cases).map(([k, s]) => { const g = guarded(s); if (g.ms > 1500) slow.push([k, g.ms]); return [k, g.why]; }).filter(([k, w]) => w === null || !why[k]?.test(w));
  check("bounds-each-quick", slow.length === 0, slow);
  // the byte caps, in UTF-8, each exactly at its limit and one byte past, with a 3-byte (BMP) and a 4-byte (astral) character
  const byteRows = [];
  for (const ch of ["中", "𝑥"]) {
    // the source
    const pre = "\\draw (0,0) -- (1,0); %", srcOf = (n) => pre + fill(n - bytes(pre), ch);
    byteRows.push(["source " + ch, guarded(srcOf(TIKZ_LIMITS.SRC_MAX)), guarded(srcOf(TIKZ_LIMITS.SRC_MAX + 1)), /^a picture over 256 KiB of source$/]);
    // one expansion: its body with \x four times, each replaced by a 48,000-byte value
    const V = fill(48000, ch), head = "%" + "\\x".repeat(4), tail = "\n\\draw (0,0) -- (1,0);";
    const expOf = (n) => "\\foreach \\x in {" + V + "} {" + head + fill(n - 4 * (bytes(V) - 2) - bytes(head + tail), ch) + tail + "}";
    byteRows.push(["expansion " + ch, guarded(expOf(TIKZ_LIMITS.SRC_MAX)), guarded(expOf(TIKZ_LIMITS.SRC_MAX + 1)), /^a \\foreach body over 256 KiB once its variables are replaced$/]);
    // all text read: the source, then 20 expansions of a 99,000-byte body, each scanned for \x and then read
    const B = "%" + fill(99000 - 2, ch) + "\n", loop = "\\foreach \\x in {1,...,20} {" + B + "}";
    const allOf = (n) => { const left = n - 20 * 2 * bytes(B), p = "\\draw (0,0) -- (1,0); %"; return p + fill(left - bytes(p) - 1 - bytes(loop), ch) + "\n" + loop; };
    byteRows.push(["all text " + ch, guarded(allOf(TIKZ_LIMITS.LEX_TEXT)), guarded(allOf(TIKZ_LIMITS.LEX_TEXT + 1)), /^more than 4 MiB of picture text read/]);
  }
  // the total read is checked before each scan and before each replacement is made, not only when the expansion is read:
  // the most text read or about to be made at any point (the child's trace) never passes it. Many variables scanning a
  // large body (one variable named 1,000 times; another 25,000 times over a body of failed matches), and a body each
  // expansion makes again, near the total
  const scanned = [
    guarded("\\foreach " + Array(1000).fill("\\q").join("/") + " in {" + Array(1000).fill("1").join("/") + "} {%" + "x".repeat(150000) + "\n\\draw (0,0) -- (1,1);}"),
    guarded("\\foreach " + Array(25000).fill("\\a").join("/") + " in {" + Array(25000).fill("1").join("/") + "} {%" + "\\aa".repeat(43000) + "\n}"),
    guarded("\\draw (0,0) -- (1,0); \\foreach \\x in {1,...,30} {%" + "\\x".repeat(50000) + "\n}"),
  ];
  check("text-read-stops-at-total", scanned.every((g) => /^more than 4 MiB of picture text read/.test(g.why ?? "") && g.peak <= TIKZ_LIMITS.LEX_TEXT && g.ms <= 1500), scanned);
  check("byte-caps-exact", byteRows.every(([, at, past, re]) => at.why === null && re.test(past.why ?? "") && at.ms <= 1500 && past.ms <= 1500), byteRows.map(([k, a, b]) => [k, a, b]));
  // float loops that count their steps: a range at 2^53, where x + 1 is x, and an arc at 1e20 degrees, both drawn
  const fl = [guarded("\\foreach \\x in {9007199254740992,...,9007199254740994} {\\draw (0,0) -- (1,0);}"), guarded("\\draw (0,0) arc[start angle=1e20, delta angle=20000, radius=1];")];
  // an arc's angles brought near 0 first: one starting at 360 * 2^45 degrees is the one starting at 0
  const far = box(draw("\\draw (0,0) arc[start angle=12666373951979520, delta angle=90, radius=1];")), near0 = box(draw("\\draw (0,0) arc[start angle=0, delta angle=90, radius=1];"));
  check("arc-far-angles", far.every((v, q) => Math.abs(v - near0[q]) <= 0.05), [far, near0]);
  // the scope depth exactly (32 scopes drawn) and one past it (33, named), at once
  const nest = (n) => "\\begin{scope}".repeat(n) + "\\draw (0,0) -- (1,0);" + "\\end{scope}".repeat(n);
  const sd = [guarded(nest(TIKZ_LIMITS.SCOPE_DEPTH)), guarded(nest(TIKZ_LIMITS.SCOPE_DEPTH + 1))];
  check("scope-depth-exact", sd[0].why === null && /^scopes inside scopes more than 32 deep$/.test(sd[1].why) && sd.every((g) => g.ms <= 1500), sd);
  // the SVG's own cap, which the others keep a real picture under: met with the cap lowered for this row
  const sv = [guarded("\\foreach \\x in {1,...,10} \\draw (0,0) -- (\\x,1);", { SVG_BYTES: 2000 }), guarded("\\foreach \\x in {1,...,200} \\draw (0,0) -- (\\x,1);", { SVG_BYTES: 2000 })];
  check("svg-cap", sv[0].why === null && /^a picture over .* MiB of rendered output$/.test(sv[1].why), sv);
  check("float-loops-end", fl.every((g) => g.why === null && g.ms <= 1500), fl);
  // an item's $ is text, not a replacement pattern ($& would be the variable itself)
  check("foreach-item-literal", named("\\foreach \\c in {$&} {\\draw[\\c] (0,0) -- (1,0);}") === "an option the preview doesn't draw: $&", named("\\foreach \\c in {$&} {\\draw[\\c] (0,0) -- (1,0);}"));
  // any other error in a picture (here the renderer's colours throwing) is the picture's named problem
  let other; try { renderTikz("\\draw[mine] (0,0) -- (1,0);", {}, { get colors() { throw new RangeError("x"); }, idn: 0 }); } catch (e) { other = e; }
  check("other-errors-named", other instanceof TikzError && /couldn't draw \(too large\)/.test(other.why), String(other));
  check("bounds-and-malformed-named", unnamed.length === 0, unnamed);
  check("bounds-quick", Date.now() - t0 < 60000, Date.now() - t0);
  const segs = guarded("\\foreach \\a in {1,...,1000} \\foreach \\b in {1,...,9} \\draw (0,0) -- (1,0) -- (2,0) -- (3,0);");
  check("bound-segments", /path segments|expanded more than/.test(segs.why ?? "") && segs.ms <= 1500, segs);
});

// ---- in the engine: drawn, styles from \tikzset, a placeholder naming what it doesn't draw, check's problem; marker ids
section("engine", () => {
  const doc = (b, pre = "") => "\\documentclass{article}\n\\usepackage{tikz}\n" + pre + "\\begin{document}\n" + b + "\n\\end{document}\n";
  const r1 = new Engine().update(doc("\\begin{tikzpicture}[scale=2]\n\\draw[mine] (0,0) circle (1);\n\\end{tikzpicture}", "\\tikzset{mine/.style={blue, thick}}\n"));
  const h1 = r1.chunks.join("");
  check("engine-drawn-with-tikzset", /class="tikz"/.test(h1) && /stroke="rgb\(0,0,255\)"/.test(h1) && !(r1.problems || []).some((p) => /tikz/.test(p.name)), r1.problems);
  const r2 = new Engine().update(doc("\\begin{tikzpicture}\n\\draw (0,0) -- (1,1) node[right, text width=2cm] {x};\n\\end{tikzpicture}"));
  const h2 = r2.chunks.join("");
  check("engine-placeholder-named", !/class="tikz"/.test(h2) && /\[tikzpicture: a node(?:'|&#39;)s text width isn(?:'|&#39;)t drawn by the preview yet\]/.test(h2) && (r2.problems || []).some((p) => p.kind === "not-rendered" && /text width/.test(p.name)), r2.problems);
  // (\par in a picture, as a blank line in the document makes it (32 scoreboard documents): nothing to TikZ, the picture
  //  drawn whole; before Dec 18 2026 the preview stopped on it)
  const rp = new Engine().update(doc("\\begin{tikzpicture}\n\\draw (0,0) -- (2,1);\n\n\\draw (3,0) -- (4,2);\n\n\\end{tikzpicture}"));
  const hp = rp.chunks.join("");
  check("engine-par-in-picture", /class="tikz"/.test(hp) && (box(hp) || []).join(" ") === "-0.2 -0.2 114.01 57.11" && !(rp.problems || []).some((p) => /tikz/.test(p.name)), { box: /data-box="[^"]+"/.exec(hp)?.[0], problems: rp.problems });
  // a node through the engine: its text typeset by KaTeX (the renderer's own label), its data on the page
  const r5 = new Engine().update(doc("\\begin{tikzpicture}\\node[draw] (A) {$x^2$}; \\draw[->] (A) -- (2,0);\\end{tikzpicture}"));
  const h5 = r5.chunks.join("");
  check("engine-node-drawn", /class="tikz-n" data-name="A" data-c="[^"]+" data-box="[^"]+" data-edges="1"/.test(h5) && /class="katex" style="line-height:0;font-size:10pt"/.test(h5) && !(r5.problems || []).length, [h5.slice(0, 300), r5.problems]);
  // through the engine: an environment inside a picture is named (pgfplots' axis), and calc's $...$ reaches tikz.mjs
  const r3 = new Engine().update(doc("\\begin{tikzpicture}\\begin{axis}\\addplot {x^2};\\end{axis}\\end{tikzpicture}\n\n\\begin{tikzpicture}\\coordinate (A) at (0,0); \\coordinate (B) at (2,2); \\draw (A) -- ($(A)!0.5!(B)$);\\end{tikzpicture}"));
  const h3 = r3.chunks.join("");
  check("engine-environments-and-calc", /\[tikzpicture: the axis environment inside a picture/.test(h3) && (h3.match(/class="tikz"/g) || []).length === 1, [h3.match(/\[tikzpicture: [^\]]*\]/g), r3.problems]);
  // the document's \\tikzset, at most TIKZ_LIMITS.TIKZSET characters kept: past it, check's problem and the style not kept
  const ts = [];
  for (const ch of ["中", "𝑥"]) for (const n of [TIKZ_LIMITS.TIKZSET, TIKZ_LIMITS.TIKZSET + 1]) {
    const t = "pad/.style={" + fill(n - bytes("pad/.style={}"), ch) + "}";
    const r4 = new Engine().update(doc("\\tikzset{" + t + "}\n\\begin{tikzpicture}\\draw (0,0) -- (1,0);\\end{tikzpicture}"));
    ts.push([ch, n, (r4.problems || []).some((p) => p.kind === "not-rendered" && p.name === "\\tikzset past 64 KiB")]);
  }
  check("tikzset-cap", ts.every(([, n, refused]) => refused === (n > TIKZ_LIMITS.TIKZSET)), ts);
  // two pictures with arrows: each marker id once, every reference to one that exists; after an edit, still so
  const e = new Engine(), pic = "\\begin{tikzpicture}\\draw[->] (0,0) -- (1,0); \\draw[-Stealth, red] (0,1) -- (1,1);\\end{tikzpicture}\n";
  const ids = (h) => { const defs = [...h.matchAll(/<marker id="([^"]+)"/g)].map((m) => m[1]), refs = [...h.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]); return { defs, refs, ok: defs.length === new Set(defs).size && refs.every((r) => defs.includes(r)) && defs.length >= 4 }; };
  const a = ids(e.update(doc(pic + pic)).chunks.join("")), b = ids(e.update(doc(pic + "Text.\n" + pic + pic)).chunks.join(""));
  check("marker-ids-unique-after-edits", a.ok && b.ok && b.defs.length >= 6, { a, b });
});

// ---- plot: pgfmath's stray ), smooth controls (clean-room corpus coords-three-tdefault), the variable's
//      samples, and what the preview can't draw
section("plot", () => {
  // (pgfmath's ^ left to right: 2^3^2 is 64, 2)^3^2 too (TeX Live 2025); \foreach's "..." as pgffor's: {0,0.1,...,1}
  //  is ten items, 0.20001 the third, 1 not reached (TeX Live 2025's own list)
  check("plot-pgfmath-power-left", evalMath("2^3^2").v === 64 && evalMath("2)^3^2").v === 64 && evalMath("2^-1").v === 0.5 && evalMath("-2^2").v === -4, [evalMath("2^3^2").v, evalMath("2)^3^2").v]);
  const fe = draw("\\foreach \\v in {0,0.1,...,1} \\draw (\\v,0) -- (\\v,1);");
  check("plot-foreach-dots-as-pgffor", (fe.match(/M/g) || []).length === 10, (fe.match(/M/g) || []).length);
  // (a plot's variable shadows an outer \\foreach's of the same name, as in TeX: through (0,0), (0.5,0.5), (1,1) cm; with
  //  variable=\\t the outer \\x is the \\foreach's, y = 2 cm; the \\foreach's other uses still replaced)
  const sh = (src) => points(draw(src)).map(([x, y]) => [+(x / CM).toFixed(3), +(y / CM).toFixed(3)]);
  check("plot-shadows-foreach", JSON.stringify(sh("\\foreach \\x in {2} { \\draw[domain=0:1,samples=3] plot (\\x,\\x); }")) === JSON.stringify([[0, 0], [0.5, 0.5], [1, 1]])
    && JSON.stringify(sh("\\foreach \\x in {2} { \\draw[variable=\\t,domain=0:1,samples=3] plot (\\t,\\x); }")) === JSON.stringify([[0, 2], [0.5, 2], [1, 2]])
    && JSON.stringify(sh("\\foreach \\x in {3} { \\draw (\\x,0) -- (\\x,1); }")) === JSON.stringify([[3, 0], [3, 1]])
    // (the \\foreach's own name declared as the plot's, on the path or on the plot: the declaration kept, the plot's own)
    && JSON.stringify(sh("\\foreach \\t in {2} { \\draw[variable=\\t,domain=0:1,samples=3] plot (\\t,\\t); }")) === JSON.stringify([[0, 0], [0.5, 0.5], [1, 1]])
    && JSON.stringify(sh("\\foreach \\t in {2} { \\draw plot[variable=\\t,domain=0:1,samples=3] (\\t,\\t); }")) === JSON.stringify([[0, 0], [0.5, 0.5], [1, 1]]),
    [sh("\\foreach \\x in {2} { \\draw[domain=0:1,samples=3] plot (\\x,\\x); }"), sh("\\foreach \\x in {2} { \\draw[variable=\\t,domain=0:1,samples=3] plot (\\t,\\x); }")]);
  // (a node's text "variable=\\t" is text, not a declaration: the \\foreach's value written in, as PGF 3.1.11a shows
  //  variable=2 and variable=3; a braced declaration on the path still kept)
  const nv = draw("\\foreach \\t in {2,3} { \\node at (\\t,0) {variable=\\t}; }");
  check("plot-variable-in-node-text", /variable=2/.test(nv) && /variable=3/.test(nv) && !/variable=\\t/.test(nv) && !/can.t typeset/.test(nv)
    && JSON.stringify(sh("\\foreach \\t in {2} { \\draw[variable={\\t},domain=0:1,samples=3] plot (\\t,\\t); }")) === JSON.stringify([[0, 0], [0.5, 0.5], [1, 1]]), nv.slice(0, 400));
  // (a node's options aren't a declaration either: label={variable=\\t} gets the value, as PGF 3.1.11a shows variable=2
  //  and variable=3; a "[" in math, $a\\in[0,1)$, leaves a following plot's declaration read, through (0,0), (0.5,0.5),
  //  (1,1) cm, as PGF draws it)
  const lv = draw("\\foreach \\t in {2,3} { \\node[label={variable=\\t}] at (\\t,0) {}; }");
  const iv = draw("\\foreach \\t in {2} { \\node at (0,2) {$a\\in[0,1)$}; \\draw[variable=\\t,domain=0:1,samples=3] plot (\\t,\\t); }");
  check("plot-variable-in-node-options-and-math", /variable=2/.test(lv) && /variable=3/.test(lv) && !/can.t/.test(lv) && !/can.t read/.test(iv)
    && JSON.stringify(points(iv).map(([x, y]) => [+(x / CM).toFixed(3), +(y / CM).toFixed(3)])) === JSON.stringify([[0, 0], [0.5, 0.5], [1, 1]]), [lv.slice(0, 300), iv.slice(0, 300)]);
  // (inside braces in a path's options, every node/.style={variable=\\t}, it is another key's value, not the path's
  //  declaration: \\t is the \\foreach's, y = 2 cm)
  check("plot-variable-braced-value", JSON.stringify(sh("\\foreach \\t in {2} { \\draw[domain=0:1,samples=3,every node/.style={variable=\\t}] plot (\\x,\\t); }")) === JSON.stringify([[0, 2], [0.5, 2], [1, 2]]),
    (() => { try { return sh("\\foreach \\t in {2} { \\draw[domain=0:1,samples=3,every node/.style={variable=\\t}] plot (\\x,\\t); }"); } catch (e) { return String(e.message); } })());
  // ("plot" in a label's text is text, label={plot[variable=\\t]}: PGF 3.1.11a shows plot[variable=2]; an escaped brace in
  //  a path's options, label={$\\{$}, doesn't hide the path's variable=\\t, through (0,0), (0.5,0.5), (1,1) cm, on the path
  //  or the plot)
  const pl = draw("\\foreach \\t in {2} { \\node at (0,2) {$a\\in[0,1)$}; \\node[label={plot[variable=\\t]}] at (\\t,0) {}; }");
  const diag = JSON.stringify([[0, 0], [0.5, 0.5], [1, 1]]);
  const eb = (s) => { try { return JSON.stringify(sh(s)); } catch (e) { return String(e.message); } };
  check("plot-variable-literal-plot-and-escaped-brace", /plot\[variable=2\]/.test(pl) && !/can.t/.test(pl)
    && eb("\\foreach \\t in {2} { \\draw[label={$\\{$},variable=\\t,domain=0:1,samples=3] plot (\\t,\\t); }") === diag
    && eb("\\foreach \\t in {2} { \\draw plot[label={$\\{$},variable=\\t,domain=0:1,samples=3] (\\t,\\t); }") === diag,
    [pl.slice(0, 300), eb("\\foreach \\t in {2} { \\draw[label={$\\{$},variable=\\t,domain=0:1,samples=3] plot (\\t,\\t); }")]);
  // ("plot[...]" in a node's text, after a word, with no plot after it: text, as PGF 3.1.11a shows
  //  Example plot[label={,variable=2])
  const npl = draw("\\foreach \\t in {2} { \\node at (0,0) {Example plot[label=$\\{$,variable=\\t]}; }");
  check("plot-variable-plot-words-in-node-text", /variable=2/.test(npl) && !/can.t/.test(npl), npl.slice(0, 300));
  // (an inline node before -- plot is drawn)
  // (an empty group after a coordinate is nothing, as in TeX: \\coordinate (A) at (-1,0) {}; is common)
  for (const c of ["\\coordinate (A) at (-1,0) {}; \\draw (A) -- (1,1);", "\\coordinate[label=above:X] (A) at (1,0) {}; \\draw (A) -- (1,1);", "\\draw (0,0) -- (1,0) coordinate (A) {} -- (1,1);", "\\path (0,0) -- (1,0) coordinate[midway] (A) { }; \\draw (A) -- (2,2);"])
    check("coordinate-empty-group", /<path /.test(draw(c)) && draw(c) === draw(c.replace(/ \{ ?\}/, "")), c);
  check("plot-inline-node", /class="tikz-n"/.test(draw("\\draw (0,0) -- node {a} plot coordinates {(1,0) (2,0)};")), null);
  check("plot-pgfmath-stray-paren", evalMath("(2)^2)").v === 4 && evalMath("1+2)*3").v === 9 && evalMath("2*3)+4").v === 10 && evalMath("(1+2))*3").v === 9 && evalMath("2)-4").v === -2, null);
  // (three points, smooth: M p0 C p0 (p1 - d) p1 C (p1 + d) p2 p2, d = 0.13875 (p2 - p0); in cm, y up)
  const pts = points(draw("\\draw[smooth] plot coordinates {(0,0) (1,1) (2,0)};")).map(([x, y]) => [x / CM, y / CM]);
  const T = 0.2775 * 0.5, want = [[0, 0], [0, 0], [1 - 2 * T, 1], [1, 1], [1 + 2 * T, 1], [2, 0], [2, 0]];
  check("plot-smooth-as-pgf", pts.length === 7 && pts.every((p, k) => near(p[0], want[k][0], 0.001) && near(p[1], want[k][1], 0.001)), pts);
  // (samples: 5 over -1:1 is -1, -0.5, 0, 0.5, 1; a sharp plot's points; samples at a list)
  const sp = points(draw("\\draw[domain=-1:1, samples=5] plot (\\x, {2*\\x});")).map(([x, y]) => [x / CM, y / CM]);
  check("plot-samples", sp.length === 5 && sp.every((p, k) => near(p[0], -1 + k / 2, 0.001) && near(p[1], 2 * (-1 + k / 2), 0.001)), sp);
  const sa = points(draw("\\draw[samples at={0,1,3}] plot (\\x, 0);")).map(([x]) => x / CM);
  check("plot-samples-at", sa.length === 3 && near(sa[0], 0, 0.001) && near(sa[1], 1, 0.001) && near(sa[2], 3, 0.001), sa);
  // (-- plot: a line to its first point; plot alone: a move)
  const dOf = (src) => /d="([^"]+)"/.exec(draw(src))[1];
  const lt = dOf("\\draw (0,-1) -- plot[domain=0:1, samples=2] (\\x, 0);"), mv = dOf("\\draw (0,-1) plot[domain=0:1, samples=2] (\\x, 0);");
  check("plot-line-to-and-move", (lt.match(/M/g) || []).length === 1 && (lt.match(/L/g) || []).length === 2 && (mv.match(/M/g) || []).length === 2 && (mv.match(/L/g) || []).length === 1, [lt, mv]);
  // (what the preview doesn't draw, named; a plot past the picture's segments bound, named)
  check("plot-file-function-named", /plot file/.test(named("\\draw plot file {data.txt};")) && /plot function/.test(named("\\draw plot function {x**2};")), [named("\\draw plot file {data.txt};"), named("\\draw plot function {x**2};")]);
  // (the bound: each drawn segment counted once, so a plot of 19,000 samples is drawn and one of 30,000 refused by name;
  //  a step under 0.0001 gives the two ends, as TikZ's: samples=30000 over 0:1 is two points)
  check("plot-bounded", /20000|segments|items/i.test(named("\\draw[samples=30000, domain=0:30000] plot (\\x, 0);") ?? "") && named("\\draw[samples=19000, domain=0:19000] plot (\\x, 0);") === null
    && (/d="([^"]+)"/.exec(draw("\\draw[samples=30000, domain=0:1] plot (\\x, 0);"))[1].match(/[ML]/g) || []).length === 2, [named("\\draw[samples=30000, domain=0:30000] plot (\\x, 0);"), named("\\draw[samples=19000, domain=0:19000] plot (\\x, 0);")]);
});

// ---- where a node is put: distances under transform shape, the old form (right of=a), coordinates, labels' angles, and an
// ellipse's box in a picture with more in it. Centres and boxes are pdflatex's (TikZ 3.1.11a), the same with and without
// the positioning library wherever both take the source. N: minimum width=40pt,minimum height=20pt
{
  const wide = (s) => s.replaceAll("N]", "minimum width=40pt,minimum height=20pt]").replaceAll("N,", "minimum width=40pt,minimum height=20pt,");
  const off = (rows, get) => rows.map(([src, t]) => { try { return [src, get(wide(src)), t]; } catch (e) { return [src, [NaN], e.why ?? e.message]; } }).filter(([, c, t]) => !(c.length === t.length && c.every((v, k) => near(v, t[k], 0.03))));
  const at = (s) => lastPoints(draw(s + " \\draw (n.center) -- (500pt,500pt);"))[0], size = (s) => box(draw(s));
  const same = (name, get, rows) => section(name, () => { const bad = off(rows, get); check(name, !bad.length, bad); });
  same("side-distance-with-transform-shape", at, [
    ["\\begin{scope}[rotate=90,transform shape]\\node[draw,below=20pt,N] (n) at (2,0) {};\\end{scope}", [30.2, 56.90549]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,above=10pt,N] (n) at (0,0) {};\\end{scope}", [-10.09999, 17.49376]],
    ["\\begin{scope}[scale=2,transform shape]\\node[draw,above=10pt,N] (n) at (0,0) {};\\end{scope}", [0.0, 40.4]],
    ["\\begin{scope}[xscale=2,rotate=30,transform shape]\\node[draw,above=10pt,N] (n) at (0,0) {};\\end{scope}", [-20.2, 17.49376]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,right=10pt of a,N] (n) {};\\end{scope}", [43.64784, 25.20001]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,above right=10pt of a,N] (n) {};\\end{scope}", [27.37578, 47.52628]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,right=of a,N] (n) {};\\end{scope}", [59.62842, 34.42638]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,right=1 of a,N] (n) {};\\end{scope}", [59.62842, 34.42638]],
    ["\\begin{scope}[scale=2,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,right of=a,N] (n) {};\\end{scope}", [56.90549, 0.0]],
    ["\\begin{scope}[xscale=2,rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,right=10pt of a,N] (n) {};\\end{scope}", [87.29568, 25.20001]],
    ["\\begin{scope}[rotate=30]\\node[draw,N] (a) at (0,0) {};\\node[draw,right=10pt of a,transform shape,N] (n) {};\\end{scope}", [46.3541, 15.09999]],
    ["\\begin{scope}[rotate=30]\\node[draw,N] (a) at (0,0) {};\\node[draw,right of=a,transform shape,N] (n) {};\\end{scope}", [24.64085, 14.22636]]]);
  same("side-distance-and-of-turned", at, [
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=90,right of=a,N] (n) {};", [0.0, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\tikzset{every node/.style={rotate=90}}\\node[draw,right of=a,N] (n) {};", [0.0, 28.45274]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,right of=a,N] (n) {};\\end{scope}", [24.64085, 14.22636]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,scale=2,right of=a,N] (n) {};", [56.90549, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=30,xshift=10pt,right of=a,N] (n) {};", [33.30113, 19.22636]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=30,scale=2,right of=a,N] (n) {};", [49.28172, 28.45274]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=20,right of=a,N] (n) {};\\end{scope}", [18.28918, 21.79628]],
    ["\\begin{scope}[scale=2,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=20,right of=a,N] (n) {};\\end{scope}", [53.47392, 19.46313]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=90,right=10pt of a,N] (n) {};", [30.2, 20.2]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=30,above right=10pt of a,N] (n) {};", [39.66484, 36.20454]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,rotate=20,right=10pt of a,N] (n) {};\\end{scope}", [39.13847, 30.57426]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,right of=a,above=10pt,N] (n) {};", [28.45274, 20.2]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,above=10pt,right of=a,N] (n) {};", [28.45274, 10.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,right=10pt of a,right of=a,N] (n) {};", [38.45274, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,above of=a,left,N] (n) {};", [-20.2, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,node distance=10pt and 20pt,above right=of a,N] (n) {};", [60.4, 30.4]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,above right=of a,N] (n) {};", [68.85274, 48.85274]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,node distance=2,right=of a,N] (n) {};", [97.30548, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,above right=1 of a,N] (n) {};", [60.51913, 40.51913]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,above=10pt,right=10pt of a,N] (n) {};", [50.4, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,right=10pt of a,left=5pt,N] (n) {};", [-5.0, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,right=10pt of a,rotate=30,above=5pt,N] (n) {};", [15.1, 13.83348]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,right=10pt of a,above=1,N] (n) {};", [20.2, 38.65274]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,right of=a,above of=a,N] (n) {};", [28.45274, 28.45274]],
    ["\\begin{scope}[x=2cm,y=3cm]\\node[draw,N] (a) at (0,0) {};\\node[draw,right=1 of a,N] (n) {};\\end{scope}", [97.3055, 0.0]],
    ["\\begin{scope}[x=2cm,y=3cm]\\node[draw,N] (a) at (0,0) {};\\node[draw,above right=1 of a,N] (n) {};\\end{scope}", [80.63829, 80.75746]]]);
  same("coordinate-options", at, [
    ["\\path (0,0);\\coordinate[rotate=90] (n) at (50pt,0);", [50.0, 0.0]],
    ["\\begin{scope}[scale=2]\\path (0,0);\\coordinate[xshift=10pt] (n) at (5pt,0);\\end{scope}", [20.0, 0.0]],
    ["\\begin{scope}[scale=2,transform shape]\\path (0,0);\\coordinate[xshift=10pt] (n) at (5pt,0);\\end{scope}", [30.0, 0.0]],
    ["\\begin{scope}[rotate=30]\\path (0,0);\\coordinate[xshift=10pt] (n) at (50pt,0);\\end{scope}", [53.30139, 25.0]],
    ["\\begin{scope}[scale=2]\\path (0,0);\\coordinate[shift={(10pt,5pt)}] (n) at (5pt,0);\\end{scope}", [20.0, 5.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\coordinate[right=10pt of a] (n);", [30.2, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\coordinate[right of=a] (n);", [28.45274, 0.0]],
    ["\\tikzset{every node/.style={xshift=10pt}}\\path (0,0);\\coordinate[yshift=0pt] (n) at (50pt,0);", [60.0, 0.0]],
    ["\\draw (0,0) -- (1,0) coordinate[midway] (n);", [14.22636, 0.0]],
    ["\\path (0,0) -- (1,0) coordinate[pos=.25,above=10pt] (n);", [7.11317, 10.0]],
    ["\\node[coordinate,draw,label={[draw,minimum size=6pt,inner sep=0pt]above:{}}] (n) at (1,1) {};", [28.45274, 28.45274]],
    ["\\coordinate[rotate=30,xshift=10pt] (n) at (50pt,0);", [58.66028, 5.0]],
    ["\\begin{scope}[rotate=30,transform shape]\\coordinate (a) at (5pt,0);\\coordinate[right of=a] (n);\\end{scope}", [28.971, 16.72636]]]);
  same("coordinate-labels", size, [
    ["\\path (0,0);\\coordinate[label={[draw,minimum size=6pt,inner sep=0pt]above:{}}] (n) at (50pt,0);", [0.0, 0.0, 53.2, 6.4]],
    ["\\path (0,0);\\coordinate[label={[draw,minimum size=6pt,inner sep=0pt]20:{}}] (n) at (50pt,0);", [0.0, 0.0, 56.4, 6.4]],
    ["\\path (0,0);\\coordinate[rotate=30,label={[draw,minimum size=6pt,inner sep=0pt]above:{}}] (n) at (50pt,0);", [0.0, 0.0, 53.2, 6.4]],
    ["\\draw (0,0) -- (1,0) coordinate[midway,label={[draw,minimum size=6pt,inner sep=0pt]above:{}}] (n);", [-0.2, -0.2, 28.65274, 6.4]],
    ["\\path (0,0);\\coordinate[scale=2,label={[draw,minimum size=6pt,inner sep=0pt]above:{}}] (n) at (50pt,0);", [0.0, 0.0, 53.2, 6.4]],
    ["\\path (0,0);\\coordinate[label={[draw,minimum size=6pt,inner sep=0pt]above left:{}}] (n) at (50pt,0);", [0.0, 0.0, 50.0, 6.4]],
    ["\\begin{scope}[rotate=30,transform shape]\\path (0,0);\\coordinate[label={[draw,minimum size=6pt,inner sep=0pt]above:{}}] (n) at (50pt,0);\\end{scope}", [0.0, 0.0, 45.99965, 32.06946]]]);
  same("label-angle-cut-to-a-degree", at, [
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]2.5:{}}] (nn) at (0,0) {};", [23.4, 0.70522]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]-2.5:{}}] (nn) at (0,0) {};", [23.4, -0.70522]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]2.9:{}}] (nn) at (0,0) {};", [23.4, 0.70522]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]-0.5:{}}] (nn) at (0,0) {};", [23.4, 0.0]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]-3.7:{}}] (nn) at (0,0) {};", [23.4, -4.25874]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]45.5:{}}] (nn) at (0,0) {};", [13.40092, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]-45.5:{}}] (nn) at (0,0) {};", [13.40092, -13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]87.9:{}}] (nn) at (0,0) {};", [3.7346, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]92.9:{}}] (nn) at (0,0) {};", [-0.3561, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]177.9:{}}] (nn) at (0,0) {};", [-23.4, 4.25874]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]0.9:{}}] (nn) at (0,0) {};", [23.4, 0.0]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]-89.5:{}}] (nn) at (0,0) {};", [0.17804, -13.4]]]);
  same("ellipse-box-in-a-wider-picture", size, [
    ["\\begin{scope}[rotate=-13,transform shape]\\draw (0,0)--(1,0);\\node[fill,ellipse,N] at (6,3) {};\\end{scope}", [-0.2, -6.6003, 206.27074, 54.6485]],
    ["\\path (0,0)--(300pt,0);\\node[fill,ellipse,N,rotate=-13] at (170pt,85pt) {};", [0.0, 0.0, 300.0, 94.88023]],
    ["\\node[fill,ellipse,N,rotate=-13] at (170pt,85pt) {};\\path (0,0)--(300pt,0);", [0.0, 0.0, 300.0, 97.22835]],
    ["\\path (300pt,0);\\node[fill,ellipse,N,rotate=-13] at (170pt,85pt) {};", [149.27036, 0.0, 300.0, 97.22835]],
    ["\\path (0,0)--(300pt,0);\\node[fill,ellipse,N,rotate=30] at (170pt,85pt) {};", [0.0, 0.0, 300.0, 99.1832]],
    ["\\path (0,0)--(300pt,0);\\node[ellipse,N,rotate=30] at (170pt,85pt) {};", [0.0, 0.0, 300.0, 99.1832]],
    ["\\path (0,0)--(300pt,0);\\path[rotate=30] (170pt,85pt) ellipse (20pt and 10pt);", [0.0, 0.0, 300.0, 172.79556]],
    ["\\path (0,0)--(300pt,0) node[midway,ellipse,rotate=30,N]{};", [0.0, -14.1832, 300.0, 14.1832]],
    ["\\path (0,0) -- (100pt,0) (170pt,85pt) node[fill,ellipse,rotate=30,N]{} (300pt,0);", [0.0, 0.0, 300.0, 99.1832]],
    ["\\draw[line width=10pt] (0,0)--(149pt,0);\\node[fill,ellipse,N,rotate=30] at (170pt,85pt) {};", [-5.0, -5.0, 190.08202, 99.1832]]]);
  same("ellipse-box-when-drawn", size, [
    ["\\path (0,0)--(300pt,0);\\draw[rotate around={-13:(170pt,85pt)}] (170pt,85pt) ellipse (20pt and 10pt);", [0.0, 0.0, 300.0, 97.42834]],
    ["\\path (0,0)--(300pt,0);\\node[draw,circle,minimum width=40pt,rotate=-30] at (170pt,85pt) {};", [0.0, 0.0, 300.0, 108.04347]],
    ["\\path (0,0)--(300pt,0);\\filldraw[rotate around={-13:(170pt,85pt)}] (170pt,85pt) ellipse (20pt and 10pt);", [0.0, 0.0, 300.0, 97.42834]],
    ["\\path (0,0)--(300pt,0);\\node[draw,fill,circle,minimum width=40pt,rotate=-30] at (170pt,85pt) {};", [0.0, 0.0, 300.0, 108.04347]],
    ["\\path (0,0)--(300pt,0);\\fill[rotate around={-13:(170pt,85pt)}] (170pt,85pt) ellipse (20pt and 10pt);", [0.0, 0.0, 300.0, 94.88023]],
    ["\\path (0,0)--(300pt,0);\\draw[rotate around={-13:(170pt,85pt)}] (170pt,85pt) ellipse (20pt and 10pt) (300pt,0) circle (3pt);", [0.0, -30.187, 300.0, 97.42834]],
    ["\\path (0,0)--(300pt,0);\\draw[rotate around={-13:(170pt,85pt)}] (0,0) circle (3pt) (170pt,85pt) ellipse (20pt and 10pt);", [-18.25821, 0.0, 300.0, 95.08023]],
    ["\\path (0,0)--(300pt,0);\\draw[draw=none,rotate around={-13:(170pt,85pt)}] (170pt,85pt) ellipse (20pt and 10pt);", [0.0, 0.0, 300.0, 94.88023]],
    ["\\path (0,0)--(300pt,0);\\path[clip,draw,rotate around={-13:(170pt,85pt)}] (170pt,85pt) ellipse (20pt and 10pt);", [0.0, 0.0, 300.0, 97.42834]]]);
  same("coordinate-followed-by-nothing-of-its-own", at, [
    ["\\coordinate (n) at (1,0) {};", [28.45274, 0.0]],
    ["\\coordinate (n) at (1,0) \\par;", [28.45274, 0.0]],
    ["\\coordinate (n) at (1,0) {} [xshift=10pt];", [28.45274, 0.0]],
    ["\\coordinate (n) at (1,0) [xshift=10pt];", [28.45274, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\coordinate (n) at (2,2) [right of=a];", [56.90549, 56.90549]],
    ["\\path (0,0) coordinate (n) {} -- (2,0);", [0.0, 0.0]]]);
  same("coordinate-label-after-its-name", size, [
    ["\\path (0,0);\\coordinate (n) at (1,0) [label=right:{x}];", [0.0, 0.0, 0.0, 0.0]]]);
  same("bare-distances-along-the-picture-s-vectors", at, [
    ["\\begin{scope}[y=-1cm]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,below=1 of a] (n) {};\\end{scope}", [0.0, 8.05275]],
    ["\\begin{scope}[y=-1cm]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above=10pt of a] (n) {};\\end{scope}", [0.0, 30.4]],
    ["\\begin{scope}[y=-1cm]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above right=1 and 2 of a] (n) {};\\end{scope}", [97.30548, -8.05275]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,right=1 of a] (n) {};\\end{scope}", [60.31683, 0.0]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,left=1 of a] (n) {};\\end{scope}", [-60.31683, 0.0]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above=1 of a] (n) {};\\end{scope}", [0.0, 63.0791]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,below=1 of a] (n) {};\\end{scope}", [0.0, -63.0791]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above right=1 of a] (n) {};\\end{scope}", [54.48334, 50.5787]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above left=1 and 2 of a] (n) {};\\end{scope}", [-88.76958, 77.30547]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above right=1 and 20pt of a] (n) {};\\end{scope}", [51.86409, 48.85274]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above right=20pt and 1 of a] (n) {};\\end{scope}", [68.85274, 54.62636]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above right=20pt and 10pt of a] (n) {};\\end{scope}", [50.4, 40.4]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,node distance=1,right=of a] (n) {};\\end{scope}", [60.31683, 0.0]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,node distance=1 and 2,below right=of a] (n) {};\\end{scope}", [88.76958, -77.30547]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)}]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above right=of a] (n) {};\\end{scope}", [68.85274, 48.85274]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y={(-0.3cm,1cm)},rotate=30,transform shape]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above right=1 and 2 of a] (n) {};\\end{scope}", [38.22426, 111.3335]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y=-1cm]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above=1 of a] (n) {};\\end{scope}", [0.0, 6.17361]],
    ["\\begin{scope}[x={(1cm,0.5cm)},y=-1cm]\\node[draw,N] (a) at (0,0) {};\\node[draw,N,above left=1 and 2 of a] (n) {};\\end{scope}", [-97.30548, 20.39998]],
    ["\\node[draw,N] (a) at (0,0) {};\\begin{scope}[node distance=1]\\node[draw,N,above=of a,y=-1cm] (n) {};\\end{scope}", [0.0, 48.85274]],
    ["\\node[draw,N] (a) at (0,0) {};\\begin{scope}[scale=2,transform shape,y=-1cm]\\node[draw,N,above right=1 of a] (n) {};\\end{scope}", [100.83826, -9.6383]]]);
  same("label-positions", at, [
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]center:{}}] (a) at (0,0) {};", [0.0, 0.0]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]{90+72*1}:{}}] (a) at (0,0) {};", [-23.4, 9.76338]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]{45}:{}}] (a) at (0,0) {};", [13.40092, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]+45:{}}] (a) at (0,0) {};", [13.40092, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]north east:{}}] (a) at (0,0) {};", [23.4, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]south:{}}] (a) at (0,0) {};", [0.0, -13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]mid:{}}] (a) at (0,0) {};", [0.0, 5.35277]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]base east:{}}] (a) at (0,0) {};", [23.4, 0.0]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]{north west}:{}}] (a) at (0,0) {};", [-23.4, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]--45:{}}] (a) at (0,0) {};", [13.40092, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]90+45:{}}] (a) at (0,0) {};", [-13.40092, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]above  left:{}}] (a) at (0,0) {};", [-13.40092, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]{center}:{}}] (a) at (0,0) {};", [0.0, 0.0]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]mid east:{}}] (a) at (0,0) {};", [23.4, 5.35277]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]{sin(30)*90}:{}}] (a) at (0,0) {};", [13.40092, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]-400:{}}] (a) at (0,0) {};", [15.35732, -13.4]],
    ["\\node[draw,N,rotate=30,label={[draw,minimum size=6pt,inner sep=0pt,name=n]center:{}}] (a) at (0,0) {};", [0.0, 0.0]],
    ["\\node[draw,N,rotate=30,label={[draw,minimum size=6pt,inner sep=0pt,name=n]north east:{}}] (a) at (0,0) {};", [15.59377, 22.13347]],
    ["\\node[draw,N,rotate=30,label={[draw,minimum size=6pt,inner sep=0pt,name=n]south:{}}] (a) at (0,0) {};", [8.29999, -12.03348]],
    ["\\node[draw,N,rotate=70,label={[draw,minimum size=6pt,inner sep=0pt,name=n]north east:{}}] (a) at (0,0) {};", [-5.87599, 25.67052]],
    ["\\node[draw,N,ellipse,label={[draw,minimum size=6pt,inner sep=0pt,name=n]north east:{}}] (a) at (0,0) {};", [17.48357, 10.41249]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]{}}] (a) at (0,0) {};", [0.0, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]:{}}] (a) at (0,0) {};", [0.0, 13.4]],
    ["\\coordinate[label={[draw,minimum size=6pt,inner sep=0pt,name=n]center:{}}] (a) at (0,0);", [0.0, 0.0]],
    ["\\node[draw,regular polygon,minimum size=40pt,label={[draw,minimum size=6pt,inner sep=0pt,name=n]north east:{}}] (a) at (0,0) {};", [14.92819, 14.92819]]]);
  same("label-s-own-anchor-or-side", at, [
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,anchor=west]above:{}}] (a) at (0,0) {};", [3.2, 10.2]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,anchor=west]20:{}}] (a) at (0,0) {};", [23.4, 7.35214]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,anchor=north]above:{}}] (a) at (0,0) {};", [0.0, 7.0]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,right]above:{}}] (a) at (0,0) {};", [3.2, 10.2]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,above=5pt]above:{}}] (a) at (0,0) {};", [0.0, 18.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,below]above:{}}] (a) at (0,0) {};", [0.0, 7.0]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,rotate=30]above:{}}] (a) at (0,0) {};", [-1.59999, 12.97128]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,anchor=20]20:{}}] (a) at (0,0) {};", [17.0, 6.18745]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,above left]above:{}}] (a) at (0,0) {};", [-3.2, 13.4]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,right=3pt]above:{}}] (a) at (0,0) {};", [6.2, 10.2]],
    ["\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n,right of=a]above:{}}] (a) at (0,0) {};", [28.45274, 10.2]],
    ["\\tikzset{every node/.style={xshift=3pt}}\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]above:{}}] (a) at (0,0) {};", [6.0, 13.4]],
    ["\\tikzset{every node/.style={right}}\\node[draw,N,label={[draw,minimum size=6pt,inner sep=0pt,name=n]above:{}}] (a) at (0,0) {};", [20.2, 13.4]]]);
  same("of-with-a-point-or-a-place-on-a-path", at, [
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,N,right of=a] (n) at (2,2) {};", [85.35823, 56.90549]],
    ["\\node[draw,N] (a) at (0,0) {};\\node (n) at (2,2) [draw,N,right of=a] {};", [28.45274, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node at (2,2) [draw,N,right of=a] (n) {};", [28.45274, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\node[draw,N,right=10pt of a] (n) at (2,2) {};", [87.10548, 56.90549]],
    ["\\node[draw,N] (a) at (0,0) {};\\node (n) at (2,2) [draw,N,right=10pt of a] {};", [50.4, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[midway,draw,N,right of=a] (n) {};", [85.35823, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[draw,N,right of=a,midway] (n) {};", [85.35823, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[midway,draw,N,right=10pt of a] (n) {};", [87.10548, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[draw,N,right=10pt of a] (n) {};", [50.4, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- node[draw,N,right of=a] (n) {} (4,2);", [85.35823, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- node[draw,N,right=10pt of a] (n) {} (4,2);", [87.10548, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[draw,N,right of=a] (n) at (3,3) {};", [113.81097, 85.35823]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[pos=1,draw,N,right of=a] (n) {};", [142.26372, 56.90549]],
    ["\\node[draw,N] (a) at (0,0) {};\\coordinate[right of=a] (n) at (2,2);", [85.35823, 56.90549]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[draw,N,right of=a,pos=.25] (n) at (3,3) {};", [56.90549, 14.22636]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[draw,N,midway] (n) at (3,3) {};", [56.90549, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node (n) at (3,3) [draw,N,right of=a] {};", [28.45274, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node (n) at (3,3) [draw,N,midway,right of=a] {};", [85.35823, 28.45274]],
    ["\\node[draw,N] (a) at (0,0) {};\\tikzset{every node/.style={right of=a}}\\node[draw,N] (n) at (2,2) {};", [85.35823, 56.90549]],
    ["\\node[draw,N] (a) at (0,0) {};\\tikzset{every node/.style={right of=a}}\\node[draw,N] (n) {};", [28.45274, 0.0]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) node[draw,N,right=10pt of a] (n) at (3,3) {};", [115.55823, 85.35823]],
    ["\\node[draw,N] (a) at (0,0) {};\\path (0,0) -- (4,2) coordinate[midway,right=10pt of a] (n);", [66.90549, 28.45274]]]);
  // (refused by name: what depends on the positioning library, and curves to a turned node at an angle)
  // (a \coordinate isn't one of the counted nodes)
  section("coordinates-not-counted", () => {
    const why = named("\\foreach \\i in {1,...,400} {" + "\\coordinate (c) at (1,1);".repeat(6) + "} \\draw (0,0) -- (c);");
    check("coordinates-not-counted", why === null && 2400 > TIKZ_LIMITS.NODES, why);
  });
  section("refused-by-name", () => {
    const bend = /at a turned or stretched node isn't drawn/, a = "\\node[draw,rotate=30,N] (a) at (0,0) {}; ";
    const bends = [[a + "\\draw (a) to[bend left] (3,2);", bend], [a + "\\draw (3,2) to[out=90,in=20] (a);", bend], [a + "\\draw (a) to (3,2);", null], [a + "\\draw (a.east) to[bend left] (3,2);", null]];
    const refused = (rows) => rows.map(([s, re]) => [s, named(wide(s)), re]).filter(([, why, re]) => (re ? !re.test(why ?? "") : why !== null)).map(([s, why]) => [s, why]);
    const labels = ["$f:A$", "{a:b}", "text:{x}", "base:{x}"].map((l) => ["\\node[draw,label=" + l + "] {};", /a label's position the preview can't read/]);
    check("label-position-refused", !refused(labels).length, refused(labels));
    const after = [["\\path (0,0) coordinate (a) [xshift=10pt] -- (2,0);", /a path the preview can't read/], ["\\coordinate (a) at (1,0) -- (2,0);", /followed by more than its at/], ["\\coordinate (a) at (1,0) {text};", /followed by more than its at/]];
    check("after-a-coordinate-s-name-refused", !refused(after).length, refused(after));
    check("bend-at-turned-node-refused", !refused(bends).length, refused(bends));
  });
}

// ---- turned and stretched nodes: rotate, xscale, yscale, scale, rotate around and shifts in a node's options, in the order
// given, about the point it is put at; with transform shape, its picture's too. Each box and anchor (the node's, in pt)
// is pdflatex's (TikZ 3.1.11a, \\pgfgetlastxy)
section("turned-curves", () => {
  // (TeX's box skips a first control point within its x range in a circle or an ellipse, never in another curve)
  const CURVES = [
    ["\\draw[rotate=30] (0,0) ellipse (20pt and 10pt);", [-20.28201, -14.3832, 20.28201, 14.3832]],
    ["\\path[rotate=30] (-60pt,0) -- (60pt,0) (0,0) ellipse (20pt and 10pt);", [-51.96167, -30.0, 51.96167, 30.0]],
    ["\\path[rotate=30] (20pt,0) arc (0:360:20pt and 10pt);", [-20.08202, -14.78299, 20.08202, 14.78299]],
    ["\\path (-50pt,0) -- (50pt,0) (0,0) .. controls (5pt,-20pt) and (10pt,0) .. (10pt,0);", [-50.0, -20.0, 50.0, 0.0]],
    ["\\path (0,0) -- (50pt,0) (30pt,0) circle (10pt);", [0.0, -10.0, 50.0, 10.0]],
    ["\\path[rotate=50] (5pt,3pt) ellipse (20pt and 10pt) (40pt,0) circle (15pt);", [-16.17075, -9.56218, 42.52734, 46.62949]],
    ["\\node[draw,ellipse,rotate=50,minimum width=40pt,minimum height=20pt] at (0,0) {};", [-17.28659, -15.52074, 17.28659, 19.07082]],
    ["\\node[draw,rounded corners=6pt,rotate=50,minimum width=40pt,minimum height=20pt] at (0,0) {};", [-20.7162, -21.94865, 20.7162, 21.94865]],
    ["\\node[draw,circle,rounded corners=6pt,rotate=50,minimum width=40pt] at (0,0) {};", [-22.6209, -21.51735, 22.6209, 22.6209]]];
  const off = CURVES.map(([src, t]) => [src, box(draw(src)), t]).filter(([, b, t]) => !b.every((v, q) => near(v, t[q], 0.03)));
  check("turned-curves-tex-boxes", !off.length, off);
});
section("turned-nodes", () => {
  const TURNED = [
    ["rotate", "\\node[draw,rotate=30,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-22.52055, -18.86028, 22.52055, 18.86028], {"east": [17.49376, 10.09999]}],
    ["rotate, not drawn", "\\node[ellipse,rotate=30,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-20.08202, -14.1832, 20.08202, 14.78299], {}],
    ["circle", "\\node[draw,circle,rotate=30,minimum size=30pt] (n) at (0,0) {};", [-17.3326, -17.3326, 17.3326, 17.3326], {"north": [-7.6, 13.16362]}],
    ["polygon", "\\node[draw,regular polygon,regular polygon sides=3,rotate=20,minimum size=40pt] (n) at (0,0) {};", [-13.05582, -15.52104, 19.89633, 18.99394], {"north": [-6.97762, 19.17062], "east": [11.06783, 4.0284]}],
    ["anchor", "\\node[draw,rotate=30,anchor=west,minimum width=40pt,minimum height=20pt] (n) at (10pt,5pt) {};", [4.9732, -3.76028, 50.01431, 33.96027], {"center": [27.49376, 15.09999], "east": [44.98752, 25.19998]}],
    ["xscale, yscale", "\\node[draw,xscale=2,yscale=.5,minimum width=40pt,minimum height=20pt] (n) at (10pt,5pt) {};", [-30.2, -0.2, 50.2, 10.2], {"45": [30.40186, 10.09999]}],
    ["rotate then xscale", "\\node[draw,rotate=30,xscale=2,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-39.84111, -28.86028, 39.84111, 28.86028], {"east": [34.98752, 20.2]}],
    ["xscale then rotate", "\\node[draw,xscale=2,rotate=30,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-44.84111, -18.86028, 44.84111, 18.86028], {"north": [-10.2, 8.83348], "east": [34.98752, 10.09999]}],
    ["mirrored", "\\node[draw,xscale=-1,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-20.2, -10.2, 20.2, 10.2], {"east": [-20.2, 0]}],
    ["two turns and a scale", "\\node[draw,rotate=30,rotate=20,scale=2,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-41.23271, -43.69792, 41.23271, 43.69792], {"north": [-15.62746, 13.11295]}],
    ["shift after a turn", "\\node[draw,rotate=30,xshift=20pt,minimum width=40pt,minimum height=20pt] (n) at (10pt,0) {};", [4.8, -8.86028, 49.84111, 28.86028], {"center": [27.32056, 10]}],
    ["shift before a turn", "\\node[draw,xshift=20pt,rotate=30,minimum width=40pt,minimum height=20pt] (n) at (10pt,0) {};", [7.47945, -18.86028, 52.52055, 18.86028], {"center": [30, 0]}],
    ["a shift in a scaled picture", "\\begin{scope}[scale=2]\\node[draw,xshift=10pt,minimum width=40pt,minimum height=20pt] (n) at (5pt,0) {};\\end{scope}", [-0.2, -10.2, 40.2, 10.2], {"center": [20, 0]}],
    ["rotate around", "\\node[draw,rotate around={30:(10pt,0)},minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-21.18083, -23.86028, 23.86028, 13.86028], {"center": [1.33972, -5]}],
    ["in a turned picture", "\\begin{scope}[rotate=30]\\node[draw,rotate=20,minimum width=40pt,minimum height=20pt] (n) at (50pt,0) {};\\end{scope}", [20.88719, 8.56252, 65.71559, 41.43748], {"east": [62.28351, 31.90903]}],
    ["transform shape", "\\begin{scope}[rotate=30]\\node[draw,transform shape,rotate=20,minimum width=40pt,minimum height=20pt] (n) at (50pt,0) {};\\end{scope}", [22.58504, 3.05104, 64.01775, 46.94896], {"east": [56.28578, 40.47424]}],
    ["transform shape, a shift", "\\begin{scope}[rotate=30,scale=2]\\node[draw,transform shape,xshift=10pt,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};\\end{scope}", [-27.52055, -27.52055, 62.16167, 47.52055], {"center": [17.32056, 10], "east": [52.30807, 30.2]}],
    ["transform shape, a stretch", "\\begin{scope}[xscale=2]\\node[draw,transform shape,rotate=30,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};\\end{scope}", [-44.84111, -18.86028, 44.84111, 18.86028], {"north": [-10.2, 8.83348]}],
    ["right of a turned node", "\\node[draw,rotate=30,minimum width=40pt,minimum height=20pt] (a) at (0,0) {}; \\node[draw,right=10pt of a,minimum size=20pt] (n) {};", [-22.52055, -18.86028, 47.89375, 20.29999], {"center": [37.69376, 10.09999]}],
    ["above, then turned", "\\node[draw,above=10pt,rotate=30,minimum width=40pt,minimum height=20pt] (n) at (0,0) {};", [-27.62054, -0.0268, 17.42056, 37.69376], {"center": [-5.09999, 18.83348]}],
    ["on a path", "\\draw (0,0) -- node[draw,rotate=30,above,minimum width=40pt,minimum height=20pt] (n) {} (100pt,0);", [-0.2, -10.0268, 100.2, 27.69376], {"center": [44.90001, 8.83348]}]];
  const bad = [];
  for (const [name, src, t, at] of TURNED) {
    try {
      const h = draw(src), b = box(h);
      if (!b.every((v, q) => near(v, t[q], 0.03))) bad.push([name, b, t]);
      for (const [a, p] of Object.entries(at)) {
        const e = lastPoints(draw(src + " \\draw (n." + a + ") -- (500pt,500pt);"))[0];
        if (!(near(e[0], p[0], 0.03) && near(e[1], p[1], 0.03))) bad.push([name, a, e, p]);
      }
    } catch (e) { bad.push([name, e.why ?? e.message]); }
  }
  check("turned-node-tex-boxes-and-anchors", bad.length === 0 && TURNED.length === 21, bad);
});
section("turned-ends", () => {
  // (a line to a turned node stops on its turned border: the lines' first points in the PDF)
  const ends = [["rotate=30,minimum width=40pt,minimum height=20pt", "(100pt,60pt)", [17.324, 10.394]], ["rotate=30,minimum width=40pt,minimum height=20pt", "(-10pt,80pt)", [-1.374, 10.985]],
    ["ellipse,rotate=30,xscale=2,minimum width=40pt,minimum height=20pt", "(100pt,60pt)", [34.571, 20.742]], ["regular polygon,regular polygon sides=5,rotate=25,minimum size=40pt", "(100pt,60pt)", [15.372, 9.223]]]
    .map(([o, to, p]) => [o, lastPoints(draw("\\node[" + o + "] (n) at (0,0) {}; \\draw (n) -- " + to + ";"))[0], p]);
  check("turned-node-line-ends", ends.every(([, e, p]) => near(e[0], p[0], 0.03) && near(e[1], p[1], 0.03)), ends);
});
section("stretched-corners", () => {
  // (a stretched node's corners are cut by the same 4 pt on every side: the four sides' ends in the PDF)
  const rd = points(draw("\\node[draw,rotate=30,xscale=2,rounded corners=4pt,minimum width=40pt,minimum height=20pt] at (0,0) {};"));
  check("stretched-node-rounded-corners", [[-36.178, -9.34], [-37.642, -14.804], [-31.641, -25.197], [-26.177, -26.661], [36.178, 9.34], [37.642, 14.804]].every((p) => rd.some((q) => near(q[0], p[0], 0.03) && near(q[1], p[1], 0.03))), rd);
});
section("turned-text", () => {
  // (its text: a tikzDevice axis title, turned 90 degrees about the node's centre, its baseline at the anchor, x = 13.08)
  const ht = draw("\\node[rotate= 90.00,anchor=base,inner sep=0pt, outer sep=0pt, scale=  1.10] (n) at ( 13.08pt,136.61pt) {Response};");
  const tm = /transform-origin:([-\d.]+)pt ([-\d.]+)pt;transform:matrix\(([^)]*)\)/.exec(ht), wd = /width:([\d.]+)pt;display:flex/.exec(ht);
  check("turned-node-text", near(centre(ht, "n")[0], 10.39111, 0.1) && near(centre(ht, "n")[1], 136.61, 0.02) && tm && tm[3] === "0,-1,1,0,0,0" && near(+tm[1], +wd[1] / 2, 0.02) && near(+tm[2], (7.5166 + 2.1389) / 2, 0.1), [ht.slice(-700), tm && tm[0]]);
  check("unturned-node-text-has-no-transform", !/transform/.test(draw("\\node[scale=2] {A};")), null);
});
section("turned-text-clip", () => {
  // (its text under a clip: inside when its turned box is, named when that box crosses it)
  check("turned-node-text-in-clip", named("\\clip (-10pt,-30pt) rectangle (10pt,30pt); \\node[rotate=90] at (0,0) {Response};") === null
    && /across a clip/.test(named("\\clip (-30pt,-10pt) rectangle (30pt,10pt); \\node[rotate=90] at (0,0) {Response};") ?? ""), null);
});
section("node-labels", () => {
  // (a label on a node: at the angle of its direction on the node's own border, above left 135 degrees, its anchor facing
  //  back by where that lies on the page: a side's near an axis, else a corner's. The label's centre)
  const lb = [["rotate=30,minimum width=40pt,minimum height=20pt", "above left", [-17.13426, 6.93301]], ["rotate=30,minimum width=40pt,minimum height=20pt", "20", [17.01768, 19.66714]], ["rotate=30,minimum width=40pt,minimum height=20pt", "below", [8.3, -12.03348]], ["rotate=30,xscale=3,minimum width=40pt,minimum height=20pt", "110", [-17.94527, 6.46478]], ["xscale=-1,minimum width=40pt,minimum height=20pt", "20", [-23.4, 10.55214]], ["rotate=100,minimum width=40pt,minimum height=20pt", "above left", [-11.4738, -15.01721]], ["xscale=3,minimum width=40pt,minimum height=20pt", "above left", [-33.80278, 13.4]], ["minimum size=20pt", "20", [13.4, 6.91246]], ["minimum size=20pt", "1", [13.4, 0.17804]], ["minimum size=20pt", "3", [13.4, 3.7346]], ["minimum size=20pt", "87", [3.7346, 13.4]], ["minimum size=20pt", "92", [-0.3561, 13.4]], ["minimum size=20pt", "183", [-13.4, -3.7346]], ["minimum size=20pt", "270", [0, -13.4]], ["minimum size=20pt", "357", [13.4, -3.7346]], ["minimum size=20pt,rotate=2", "above", [-0.35594, 13.39377]], ["minimum size=20pt,rotate=3", "above", [-3.73383, 13.38599]], ["minimum size=20pt,rotate=90", "right", [0, 13.4]], ["minimum size=20pt,rotate=-90", "above", [13.4, 0]]]
    .map(([o, d, p]) => { try { return [o, d, centre(draw("\\node[draw," + o + ",label={[draw,minimum size=6pt,inner sep=0pt,name=l]" + d + ":{}}] (n) at (0,0) {};"), "l"), p]; } catch (e) { return [o, d, [NaN, NaN], e.why ?? e.message]; } });
  check("labels-as-tex", lb.every(([, , c, p]) => near(c[0], p[0], 0.03) && near(c[1], p[1], 0.03)), lb.filter(([, , c, p]) => !(near(c[0], p[0], 0.03) && near(c[1], p[1], 0.03))));
});
section("places-as-tex", () => {
  // (where nodes and coordinates go, pdflatex's (TikZ 3.1.11a) boxes and points: a node's own x and y vectors, named and
  //  computed points in its shifts and turns; pos= along the last operation with a way (an elbow's halves, a rectangle's
  //  diagonal, an arc by angle, a cycle, cut at a node's border) or from the origin; a coordinate with a shape; how an
  //  arc is split)
  const ROWS = [
    ["\\tikzset{every node/.style={y=-1cm}}\\coordinate (n) at (1,1);\\draw (0,0)--(n);", [-0.2, -0.2, 28.65, 28.65], {"n": [28.45, 28.45]}],
    ["\\coordinate (a) at (30pt,0);\\node[scale=2,shift={($(a)+(10pt,0)$)}] (n) at (10pt,0) {};", [43.33, -6.67, 56.67, 6.67], {"n": [50, 0]}],
    ["\\coordinate (a) at (30pt,0);\\node[rotate around={90:($(a)+(10pt,0)$)}] (n) at (20pt,0) {};", [36.67, -23.33, 43.33, -16.67], {"n": [40, -20]}],
    ["\\path (0,0) -| (40pt,20pt) node[midway] (n) at (40pt,0) {};", [0, -3.33, 43.33, 20], {"n": [40, 0]}],
    ["\\path (0,0) rectangle (40pt,20pt) node[midway] (n) at (20pt,10pt) {};", [0, 0, 40, 20], {"n": [20, 10]}],
    ["\\path (0,0) arc (0:180:20pt) node[midway] (n) at (20pt,10pt) {};", [-40, 0, 0, 23.33], {"n": [-20, 20]}],
    ["\\path (0,0) -- (40pt,20pt) (60pt,0) node[midway] (n) at (40pt,0) {};", [0, 0, 60, 20], {"n": [20, 10]}],
    ["\\node[midway] (n) at (20pt,10pt) {};", [-3.33, -3.33, 3.33, 3.33], {"n": [0, 0]}],
    ["\\coordinate[rotate=90,draw,circle,minimum size=40pt,label={[draw,name=n,minimum size=10pt]right:{}}] (a) at (0,0);", [-20.2, -20.2, 20.2, 30.6], {"n": [0, 25.4], "a": [0, 0], "a.east": [0, 20.2]}],
    ["\\coordinate[label={[draw,name=n,minimum size=10pt]3:{}}] (a) at (0,0);", [0, -5.2, 10.4, 5.2], {"n": [5.2, 0]}],
    ["\\node[draw,minimum size=20pt,rotate=-2.5,label={[name=n,minimum size=8pt]above:{}}] (a) {};", [-10.63, -10.63, 10.63, 18.39], {"n": [0.44, 14.39]}],
    ["\\node[minimum width=40pt,minimum height=20pt,rotate=90] (n) {};\\draw (100pt,50pt) -| (n);", [-10, -20, 100.2, 50.2], {"n": [0, 0]}],
    ["\\node[minimum width=40pt,minimum height=20pt,rotate=90] (n) {};\\draw (100pt,50pt) |- (n);", [-10, -20, 100.2, 50.2], {"n": [0, 0]}],
    ["\\node[minimum size=10pt] (n) at (-30pt,0) {};\\draw[rotate=45] (n) -- (0,0) (0,0) ellipse (20pt and 10pt);", [-35, -15.08, 18.25, 15.08]],
    ["\\node[rotate around={90:(1,0)},x=2cm] (n) at (0,0) {};", [53.57, -60.24, 60.24, -53.57], {"n": [56.91, -56.91]}],
    ["\\coordinate[x=2cm] (n) at (1,1);\\draw (0,0)--(n);", [-0.2, -0.2, 28.65, 28.65], {"n": [28.45, 28.45]}],
    ["\\node (a) at (30pt,0) {};\\node[shift={(a)}] (n) at (20pt,0) {};", [26.67, -3.33, 33.33, 3.33], {"n": [30, 0]}],
    ["\\node (a) at (30pt,0) {};\\node[rotate around={90:(a)}] (n) at (20pt,0) {};", [26.67, -13.33, 33.33, 3.33], {"n": [30, -10]}],
    ["\\path (0,0) -| (40pt,20pt) node[midway] (n) {};", [0, -3.33, 43.33, 20], {"n": [40, 0]}],
    ["\\path (0,0) -| (40pt,20pt) node[pos=0.25] (n) {};", [0, -3.33, 40, 20], {"n": [20, 0]}],
    ["\\path (0,0) |- (40pt,20pt) node[pos=0.75] (n) {};", [0, 0, 40, 23.33], {"n": [20, 20]}],
    ["\\path (0,0) rectangle (40pt,20pt) node[midway] (n) {};", [0, 0, 40, 20], {"n": [20, 10]}],
    ["\\path (0,0) -- (40pt,0) circle (10pt) node[midway] (n) {};", [0, -10, 50, 10], {"n": [20, 0]}],
    ["\\path (0,0) arc (0:90:20pt) node[midway] (n) {};", [-20, 0, 0, 20], {"n": [-5.86, 14.14]}],
    ["\\path (0,0) arc (0:180:20pt) node[pos=0.25] (n) {};", [-40, 0, 0, 20], {"n": [-5.86, 14.14]}],
    ["\\path (0,0) arc (0:270:20pt) node[near end] (n) {};", [-41.81, -20, 0, 20], {"n": [-38.48, -7.65]}],
    ["\\path (5pt,7pt) node[midway] (n) {};", [-3.33, -3.33, 5, 7], {"n": [0, 0]}],
    ["\\path (0,0) grid (1,1) node[midway] (n) {};", [-3.33, -3.33, 28.45, 28.45], {"n": [0, 0]}],
    ["\\path (0,0) -- (40pt,0) grid (60pt,20pt) node[midway] (n) {};", [0, -3.33, 60, 20], {"n": [20, 0]}],
    ["\\path (0,0) -- (40pt,0) -- (40pt,30pt) -- cycle node[midway] (n) {};", [0, 0, 40, 30], {"n": [20, 15]}],
    ["\\path (0,0) .. controls (10pt,30pt) and (30pt,30pt) .. (40pt,0) node[midway] (n) at (3pt,3pt) {};", [0, 0, 40, 30], {"n": [20, 22.5]}],
    ["\\path (0,0) .. controls (10pt,30pt) and (30pt,30pt) .. (40pt,0) (60pt,0) node[midway] (n) {};", [0, 0, 60, 30], {"n": [20, 22.5]}],
    ["\\path (0,0) to[bend left] (40pt,0) node[midway] (n) at (3pt,3pt) {};", [-3.33, -3.33, 40, 7.8], {"n": [0, 0]}],
    ["\\path (0,0) to (40pt,0) node[midway] (n) at (3pt,3pt) {};", [-3.33, -3.33, 40, 3.33], {"n": [0, 0]}],
    ["\\path (0,0) -- (40pt,0) plot coordinates {(0,10pt) (10pt,0) (30pt,0)} node[midway] (n) {};", [0, -3.33, 40, 10], {"n": [20, 0]}],
    ["\\path plot[smooth] coordinates {(0,0) (10pt,10pt) (30pt,0)} node[midway] (n) {};", [-3.33, -3.33, 30, 10], {"n": [0, 0]}],
    ["\\path (0,0) -- (40pt,0) +(10pt,10pt) node[midway] (n) {};", [0, -3.33, 50, 10], {"n": [20, 0]}],
    ["\\path (0,0) -- (40pt,0) coordinate (q) node[midway] (n) {};", [0, -3.33, 40, 3.33], {"n": [20, 0], "q": [40, 0]}],
    ["\\path (0,0) -- (40pt,0) node {} (50pt,0) node[midway] (n) at (1pt,1pt) {};", [0, -3.33, 50, 3.33], {"n": [20, 0]}],
    ["\\path (0,0) -- (40pt,20pt) (60pt,0) node[at end] (n) {};", [0, 0, 60, 23.33], {"n": [40, 20]}],
    ["\\path (0,0) -| node[midway] (n) {} (40pt,20pt);", [0, -3.33, 43.33, 20], {"n": [40, 0]}],
    ["\\path (0,0) |- node[near start] (n) {} (40pt,20pt);", [-3.33, 0, 40, 20], {"n": [0, 10]}],
    ["\\path (0,0) -| node (n) {} (40pt,20pt);", [0, -3.33, 43.33, 20], {"n": [40, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (0,0) -- (20pt,0) to (60pt,0) node[midway] (n) {};", [-10.2, -10.2, 60, 10.2], {"n": [10, 0]}],
    ["\\path (0,0) -- (20pt,0) -- plot coordinates {(40pt,0) (60pt,0)} node[midway] (n) {};", [0, -3.33, 60, 3.33], {"n": [10, 0]}],
    ["\\begin{scope}[shift={(10pt,5pt)},scale=2]\\node[midway] (n) at (20pt,10pt) {};\\end{scope}", [3.33, -1.67, 16.67, 11.67], {"n": [10, 5]}],
    ["\\begin{scope}[shift={(10pt,5pt)}]\\path (3pt,3pt) node[midway] (n) {};\\end{scope}", [6.67, 1.67, 13.33, 8.33], {"n": [10, 5]}],
    ["\\node[draw] (a) at (40pt,0) {};\\node[right=10pt of a,midway] (n) {};", [10.2, -3.53, 43.53, 3.53], {"n": [13.53, 0]}],
    ["\\node[draw] (a) at (40pt,0) {};\\node[midway,right=10pt of a] (n) {};", [10.2, -3.53, 43.53, 3.53], {"n": [13.53, 0]}],
    ["\\node[draw] (a) at (40pt,0) {};\\path (0,0) -- (10pt,10pt) node[midway,right=10pt of a] (n) {};", [0, -3.53, 43.53, 10], {"n": [18.53, 5]}],
    ["\\tikzset{every node/.style={midway}}\\node (n) at (40pt,0) {};", [-3.33, -3.33, 3.33, 3.33], {"n": [0, 0]}],
    ["\\tikzset{every node/.style={midway}}\\path (0,0) -- (10pt,0) coordinate (n);", [0, 0, 10, 0], {"n": [5, 0]}],
    ["\\path (0,0) -- (10pt,0) coordinate[midway] (n);", [0, 0, 10, 0], {"n": [5, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\node[draw,circle,minimum size=20pt] (b) at (60pt,40pt) {};\\path (a) -| (b) node[pos=0.25] (n) {} node[pos=0.75] (m) {} node[midway] (k) {} node[at end] (e) {};", [-10.2, -10.2, 70.2, 50.2], {"n": [35.1, 0], "m": [60, 14.9], "k": [60, 0], "e": [60, 29.8]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\node[draw,circle,minimum size=20pt] (b) at (60pt,40pt) {};\\path (a) |- (b) node[pos=0.25] (n) {} node[pos=0.75] (m) {} node[midway] (k) {} node[at end] (e) {} node[at start] (f) {};", [-10.2, -10.2, 70.2, 50.2], {"n": [0, 25.1], "m": [24.9, 40], "k": [0, 40], "e": [49.8, 40], "f": [0, 10.2]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\node[draw,circle,minimum size=20pt] (b) at (60pt,0) {};\\path (a) -| (b) node[pos=0.25] (n) {} node[pos=0.75] (m) {} node[midway] (k) {} node[at end] (e) {};", [-10.2, -10.2, 70.2, 10.2], {"n": [35.1, 0], "m": [60, 0], "k": [60, 0], "e": [60, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (a) rectangle (40pt,20pt) node[midway] (n) {} node[at start] (m) {};", [-10.2, -10.2, 40, 20], {"n": [20, 10], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (40pt,20pt) rectangle (a) node[midway] (n) {} node[at end] (m) {};", [-10.2, -10.2, 40, 20], {"n": [20, 10], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (0,40pt) -- (40pt,40pt) -- (a) -- cycle node[midway] (n) {} node[at start] (m) {};", [-10.2, -10.2, 40, 40], {"n": [0, 0], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (a) -- (40pt,40pt) -- (40pt,0) -- cycle node[midway] (n) {} node[at end] (m) {};", [-10.2, -10.2, 40, 40], {"n": [25.1, 5.1], "m": [10.2, 10.2]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (0,40pt) -- (40pt,40pt) -- node[midway] (n) {} cycle;", [-10.2, -10.2, 40, 43.33], {"n": [20, 40]}],
    ["\\path (0,0) -| (40pt,20pt) node[pos=0.5,name=n] {} -- (60pt,20pt) node[midway] (m) {};", [0, -3.33, 60, 23.33], {"n": [40, 0], "m": [50, 20]}],
    ["\\path[rotate=30] (0,0) -| (40pt,20pt) node[pos=0.25] (n) {};", [0, 0, 34.64, 37.32], {"n": [17.32, 10]}],
    ["\\path[scale=2] (0,0) arc (30:120:20pt and 10pt) node[pos=0.3] (n) {};", [-54.64, 0, 0, 12.84], {"n": [-12.86, 6.77]}],
    ["\\path[rotate=30] (0,0) arc[start angle=0,end angle=-200,x radius=20pt,y radius=10pt] node[pos=0.3] (n) {} node[pos=0.8] (m) {};", [-35.67, -25.69, 2.76, 0], {"n": [-4.33, -12.5], "m": [-31.89, -22.36]}],
    ["\\path (0,0) -- (40pt,0) arc (0:0:10pt) node[pos=0.3] (n) {};", [0, -3.33, 43.33, 3.33], {"n": [40, 0]}],
    ["\\path (10pt,0) plot[domain=0:1] (\\x,\\x) node[midway] (n) {};", [-3.33, -3.33, 28.45, 28.45], {"n": [0, 0]}],
    ["\\coordinate (a) at (30pt,10pt);\\node[shift={(a)},scale=2] (n) at (10pt,0) {};", [23.33, 3.33, 36.67, 16.67], {"n": [30, 10]}],
    ["\\coordinate (a) at (30pt,10pt);\\node[scale=2,shift={(a)}] (n) at (10pt,0) {};", [23.33, 3.33, 36.67, 16.67], {"n": [30, 10]}],
    ["\\coordinate (a) at (30pt,10pt);\\node[xshift=5pt,rotate=30,shift={(a)},xshift=3pt] (n) at (10pt,0) {};", [28.05, 6.95, 37.15, 16.05], {"n": [32.6, 11.5]}],
    ["\\coordinate (a) at (30pt,10pt);\\begin{scope}[rotate=30,scale=2]\\node[xshift=5pt,shift={(a)},xshift=3pt] (n) at (10pt,0) {};\\end{scope}", [29.67, 6.67, 36.33, 13.33], {"n": [33, 10]}],
    ["\\coordinate (a) at (30pt,10pt);\\begin{scope}[rotate=30,scale=2,transform shape]\\node[xshift=5pt,shift={($(a)+(1pt,1pt)$)},xshift=3pt] (n) at (10pt,0) {};\\end{scope}", [26.82, 6.63, 45.03, 24.84], {"n": [35.93, 15.73]}],
    ["\\coordinate (a) at (30pt,10pt);\\node[draw] (b) at (5pt,50pt) {};\\node[right=10pt of b,shift={($(a)+(1pt,1pt)$)},xshift=3pt] (n) {};", [1.47, 7.67, 40.87, 53.53], {"n": [37.53, 11]}],
    ["\\coordinate (a) at (30pt,10pt);\\node[draw] (b) at (5pt,50pt) {};\\node[xshift=3pt,shift={($(a)+(1pt,1pt)$)},right of=b,xshift=3pt] (n) {};", [1.47, 7.67, 65.79, 53.53], {"n": [62.45, 11]}],
    ["\\coordinate (a) at (30pt,10pt);\\node[draw] (b) at (5pt,50pt) {};\\node[right of=b,xshift=3pt,shift={($(a)+(1pt,1pt)$)}] (n) {};", [1.47, 7.67, 34.33, 53.53], {"n": [31, 11]}],
    ["\\coordinate (a) at (30pt,10pt);\\node[anchor=west,shift={(a)},minimum size=20pt] (n) {};", [30.2, 0, 50.2, 20], {"n": [40.2, 10]}],
    ["\\coordinate (a) at (30pt,10pt);\\path (0,0) -- (20pt,20pt) node[midway,shift={(a)},minimum size=20pt] (n) {};", [0, 0, 40, 20], {"n": [30, 10]}],
    ["\\node[draw,minimum size=20pt] (a) at (30pt,10pt) {};\\node[shift={(a.north)}] (n) at (3pt,3pt) {};", [19.8, -0.2, 40.2, 23.53], {"n": [30, 20.2]}],
    ["\\node[draw,minimum size=20pt] (a) at (30pt,10pt) {};\\begin{scope}[shift={(a)},rotate=20]\\node (n) at (3pt,3pt) {};\\end{scope}", [19.8, -0.2, 40.2, 20.2], {"n": [31.79, 13.85]}],
    ["\\node[draw,minimum size=20pt] (a) at (30pt,10pt) {};\\begin{scope}[rotate=20,scale=2,shift={(a.north)}]\\node (n) at (3pt,3pt) {};\\end{scope}", [19.8, -0.2, 40.2, 31.22], {"n": [33.58, 27.89]}],
    ["\\node[draw,minimum size=20pt] (a) at (30pt,10pt) {};\\begin{scope}[xshift=5pt,rotate around={40:(a)}]\\node (n) at (3pt,3pt) {};\\end{scope}", [14.31, -12.84, 40.2, 20.2], {"n": [17.65, -9.5]}],
    ["\\node[draw,minimum size=20pt] (a) at (30pt,10pt) {};\\begin{scope}[xshift=5pt,rotate around={40:($(a)+(2pt,0)$)}]\\node (n) at (3pt,3pt) {};\\end{scope}", [14.78, -14.12, 40.2, 20.2], {"n": [18.11, -10.79]}],
    ["\\node[draw,minimum size=20pt] (a) at (30pt,10pt) {};\\path[shift={(a)}] (0,0) -- (10pt,10pt) coordinate (n);", [19.8, -0.2, 40.2, 20.2], {"n": [40, 20]}],
    ["\\node[shift={(1,0)},x=2cm] (n) at (1,1) {};", [110.48, 25.12, 117.14, 31.79], {"n": [113.81, 28.45]}],
    ["\\begin{scope}[shift={(1,0)},x=2cm]\\node (n) at (1,1) {};\\end{scope}", [82.03, 25.12, 88.69, 31.79], {"n": [85.36, 28.45]}],
    ["\\node[scale=2,shift={(1,0)},y=2cm,rotate around={30:(0,1)}] (n) at (1,1) {};", [133.16, 63.05, 151.37, 81.26], {"n": [142.26, 72.15]}],
    ["\\node[x=2cm,shift={(1,0)},x=3cm] (n) at (1,1) {};", [167.38, 25.12, 174.05, 31.79], {"n": [170.72, 28.45]}],
    ["\\node[draw,x=2cm] (b) {};\\node[x=2cm,right=1 of b,minimum size=10pt,draw] (n) {};", [-3.53, -5.2, 70.84, 5.2], {"n": [65.64, 0]}],
    ["\\begin{scope}[x=2cm]\\node[draw] (b) {};\\node[right=1 of b,x=1cm,minimum size=10pt,draw] (n) {};\\end{scope}", [-3.53, -5.2, 70.84, 5.2], {"n": [65.64, 0]}],
    ["\\node[draw,x=2cm] (n) at ($(1,1)+(1,0)$) {};", [110.28, 24.92, 117.34, 31.99], {"n": [113.81, 28.45]}],
    ["\\path[x=2cm] (1,0) node[x=3cm] (n) at (1,1) {};", [56.91, 0, 88.69, 31.79], {"n": [85.36, 28.45]}],
    ["\\coordinate[circle,minimum size=20pt] (a) at (5pt,5pt);", [-5, -5, 15, 15], {"a": [5, 5], "a.east": [15.2, 5]}],
    ["\\coordinate[draw,rectangle] (a) at (5pt,5pt);", [1.47, 1.47, 8.53, 8.53], {"a": [5, 5], "a.east": [8.53, 5], "a.north east": [8.53, 8.53]}],
    ["\\coordinate[draw,shape=ellipse,inner sep=5pt] (a) at (5pt,5pt);", [-2.27, -2.27, 12.27, 12.27], {"a": [5, 5], "a.east": [12.27, 5]}],
    ["\\path (0,0) -- (30pt,0) coordinate[draw,circle,minimum size=10pt,midway] (a);", [0, -5.2, 30, 5.2], {"a": [15, 0], "a.east": [20.2, 0]}],
    ["\\coordinate[draw,circle,minimum size=20pt,anchor=west] (a) at (5pt,5pt);\\draw (a) -- (40pt,5pt);", [5, -5.2, 40.2, 15.2], {"a": [15.2, 5], "a.east": [25.4, 5]}],
    ["\\coordinate[draw,circle,minimum size=20pt] (a) at (5pt,5pt) {};", [-5.2, -5.2, 15.2, 15.2], {"a": [5, 5]}],
    ["\\coordinate[draw,regular polygon,minimum size=20pt] (a) at (5pt,5pt);", [-4.71, -3.29, 14.71, 15.2], {"a": [5, 5], "a.east": [13.72, 5]}],
    ["\\tikzset{every node/.style={y=-1cm}}\\node (n) at (1,1) {};", [25.12, -31.79, 31.79, -25.12], {"n": [28.45, -28.45]}],
    ["\\tikzset{every node/.style={y=-1cm}}\\path (0,0) node (n) at (1,1) {};", [0, -31.79, 31.79, 0], {"n": [28.45, -28.45]}],
    ["\\tikzset{every node/.style={y=-1cm}}\\path (0,0) coordinate (n) at (1,1);", [0, 0, 0, 0], {"n": [28.45, 28.45]}],
    ["\\node (n) at (1,1) [x=2cm] {};", [53.57, 25.12, 60.24, 31.79], {"n": [56.91, 28.45]}],
    ["\\node[x=2cm] (n) at (1,1) [x=3cm] {};", [82.03, 25.12, 88.69, 31.79], {"n": [85.36, 28.45]}],
    ["\\node [x=2cm] (n) at (1,1) {};", [53.57, 25.12, 60.24, 31.79], {"n": [56.91, 28.45]}],
    ["\\path (0,0) coordinate[x=2cm] (n) at (1,1);", [0, 0, 0, 0], {"n": [28.45, 28.45]}],
    ["\\path (0,0) coordinate (n) at (1,1);", [0, 0, 0, 0], {"n": [28.45, 28.45]}],
    ["\\path (0,0) node[x=2cm] (n) at (1,1) {};", [0, 0, 60.24, 31.79], {"n": [56.91, 28.45]}],
    ["\\path (0,0) coordinate[shift={(1,0)},x=2cm] (n) at (1,1);", [0, 0, 0, 0], {"n": [85.36, 28.45]}],
    ["\\tikzset{every node/.style={midway}}\\path (0,0) coordinate (n) at (1,1);", [0, 0, 0, 0], {"n": [0, 0]}],
    ["\\node[transform shape,scale=2,x=2cm] (n) at (1,1) {};", [50.24, 21.79, 63.57, 35.12], {"n": [56.91, 28.45]}],
    ["\\node[x=2cm,right=1cm] (n) at (1,1) {};", [85.56, 25.12, 92.22, 31.79], {"n": [88.89, 28.45]}],
    ["\\begin{scope}[x=2cm]\\node[draw] (b) {};\\node[x=1cm,right=1 of b,minimum size=10pt,draw] (n) {};\\end{scope}", [-3.53, -5.2, 42.39, 5.2], {"n": [37.19, 0]}],
    ["\\node[draw] (b) {};\\node[right=1 of b,x=2cm,minimum size=10pt,draw] (n) {};", [-3.53, -5.2, 42.39, 5.2], {"n": [37.19, 0]}],
    ["\\node[draw] (b) {};\\node[node distance=1,x=2cm,right=of b,minimum size=10pt,draw] (n) {};", [-3.53, -5.2, 70.84, 5.2], {"n": [65.64, 0]}],
    ["\\path (10pt,10pt) -- (40pt,10pt) -- node (n) {} cycle;", [10, 6.67, 40, 13.33], {"n": [25, 10]}],
    ["\\path (10pt,10pt) -- (40pt,10pt) -- (40pt,50pt) -- node (n) {} cycle;", [10, 10, 40, 50], {"n": [25, 30]}],
    ["\\path (10pt,10pt) -- (40pt,10pt) -- (40pt,50pt) -- node[near end] (n) {} cycle;", [10, 10, 40, 50], {"n": [17.5, 20]}],
    ["\\node[draw,minimum size=20pt] (a) at (5pt,6pt) {};\\path (0,40pt) -- (40pt,40pt) -- (a) -- cycle node[midway] (n) {} node[at end] (m) {};", [-5.2, -4.2, 40, 40], {"n": [5, 6], "m": [5, 6]}],
    ["\\node[draw,minimum size=20pt] (a) at (5pt,6pt) {};\\path (0,40pt) -- (40pt,40pt) -- (a) -- node[midway] (n) {} node[at end] (m) {} cycle;", [-5.2, -4.2, 40, 40], {"n": [5, 6], "m": [5, 6]}],
    ["\\path (0,0) -- (40pt,0) -- (40pt,20pt) -- cycle node[midway] (n) {};", [0, 0, 40, 20], {"n": [20, 10]}],
    ["\\draw (0,0) -- (40pt,0) -- (40pt,20pt) -- cycle;\\node[draw,minimum size=20pt] (a) at (5pt,6pt) {};\\draw (a) -- (50pt,50pt) -- cycle;", [-5.2, -4.2, 50.2, 50.2]],
    ["\\path (0,0) to node (n) {} (40pt,20pt);", [0, 0, 40, 20], {"n": [20, 10]}],
    ["\\path (0,0) to node[near end] (n) {} (40pt,20pt) node[midway] (m) {};", [-3.33, -3.33, 40, 20], {"n": [30, 15], "m": [0, 0]}],
    ["\\path (5pt,5pt) to[bend left] node[near end] (n) {} (40pt,20pt) node[midway] (m) {};", [-3.33, -3.33, 40, 23.41], {"n": [29.56, 20.07], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\node[draw,minimum size=20pt] (b) at (80pt,30pt) {};\\path (a) to node[near end] (n) {} (b) node (m) {};", [-10.2, -10.2, 90.2, 40.2], {"n": [54.9, 20.59], "m": [80, 30]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (0,0) -- (60pt,0) (a) node[midway] (m) {} -- (90pt,50pt);", [-10.2, -10.2, 90, 50], {"m": [30, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (a) -- (60pt,0) (3pt,0) node[midway] (m) {} -- (90pt,50pt);", [-10.2, -10.2, 90, 50], {"m": [35.1, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (a) node[midway] (m) {} -- (60pt,0);", [-10.2, -10.2, 60, 10.2], {"m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\node[draw,minimum size=20pt] (b) at (60pt,40pt) {};\\path (a) -| (b) -- (90pt,90pt) node[midway] (m) {};", [-10.2, -10.2, 90, 90], {"m": [78.06, 70.1]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\node[draw,minimum size=20pt] (b) at (60pt,40pt) {};\\path[rotate=30] (a) -| (b) node[near start] (m) {} node[near end] (n) {};", [-10.2, -10.2, 70.2, 50.2], {"m": [36.26, 20.93], "n": [64.11, 32.89]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\node[draw,minimum size=20pt] (b) at (60pt,40pt) {};\\path (a.north) |- (b.west) node[near start] (m) {} node[near end] (n) {};", [-10.2, -10.2, 70.2, 50.2], {"m": [0, 25.1], "n": [24.9, 40]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (a) -| (3pt,40pt) node[near start] (m) {} node[near end] (n) {} node[at start] (k) {};", [-10.2, -10.2, 13.53, 40], {"m": [6.6, 0], "n": [3, 20], "k": [10.2, 0]}],
    ["\\node[draw,minimum size=20pt] (a) {};\\path (a) |- (3pt,4pt) node[near start] (m) {} node[near end] (n) {} node[at start] (k) {};", [-10.2, -10.2, 10.2, 13.53], {"m": [0, 7.1], "n": [1.5, 4], "k": [0, 10.2]}],
    ["\\path (0,0) -| (40pt,20pt) node[pos=1.5] (n) {} node[pos=-0.5] (m) {};", [-43.33, -3.33, 43.33, 43.33], {"n": [40, 40], "m": [-40, 0]}],
    ["\\path (0,0) -| (40pt,20pt) node[pos=0.4999] (n) {} node[pos=0.5001] (m) {};", [0, -3.33, 43.33, 20], {"n": [39.99, 0], "m": [40, 0]}],
    ["\\path (0,0) -- (30pt,10pt) coordinate (q) (50pt,50pt) node[midway,below] (n) {};", [0, -1.87, 50, 50], {"n": [15, 1.47]}],
    ["\\begin{scope}[rotate=30,scale=2]\\node[midway,minimum width=20pt] (n) {};\\end{scope}", [-20.65, -15.77, 20.65, 15.77], {"n": [0, 0], "n.east": [17.67, 10.2]}],
    ["\\begin{scope}[rotate=30,scale=2]\\path (3pt,3pt) node[midway,xshift=5pt,minimum width=20pt] (n) {};\\end{scope}", [-11.99, -10.77, 29.31, 20.77], {"n": [8.66, 5], "n.east": [26.33, 15.2]}],
    ["\\begin{scope}[rotate=30,scale=2]\\path (3pt,3pt) -- (9pt,3pt) node[midway,xshift=5pt,minimum width=20pt] (n) {};\\end{scope}", [2.2, 7.86, 22.39, 14.53], {"n": [12.39, 11.2], "n.east": [22.59, 11.2]}],
    ["\\begin{scope}[rotate=30,scale=2]\\path (3pt,3pt) to (9pt,3pt) node[midway,xshift=5pt,minimum width=20pt] (n) {};\\end{scope}", [-11.99, -10.77, 29.31, 20.77], {"n": [8.66, 5], "n.east": [26.33, 15.2]}],
    ["\\begin{scope}[rotate=30,scale=2]\\node[midway,right=10pt,minimum width=20pt] (n) {};\\end{scope}", [14.33, 4.43, 55.64, 35.97], {"n": [34.99, 20.2], "n.east": [52.65, 30.4]}],
    ["\\begin{scope}[rotate=30,scale=2]\\coordinate[midway,xshift=10pt] (n);\\node (m) {};\\end{scope}", [-3.33, -3.33, 3.33, 3.33], {"n": [17.32, 10], "m": [0, 0]}],
    ["\\draw[rotate=30] (0,0) arc[start angle=0,end angle=-200,x radius=20pt,y radius=10pt];", [-35.87, -24.08, 2.96, 0.2]],
    ["\\draw (0,0) arc[start angle=0,end angle=-200,x radius=20pt,y radius=10pt];", [-41.02, -10.2, 0.2, 3.62]],
    ["\\draw[rotate=30] (0,0) arc[start angle=0,end angle=200,x radius=20pt,y radius=10pt];", [-36.3, -22.56, 0.2, 4.98]],
    ["\\draw[rotate=30] (0,0) arc[start angle=0,end angle=90,x radius=20pt,y radius=10pt];", [-22.52, -1.54, 0.2, 4.98]],
    ["\\draw (0,0) arc (10:101:20pt);", [-23.71, -0.2, 0.2, 17.05]],
    ["\\draw (0,0) arc (10:-81:20pt);", [-16.77, -23.43, 1.44, 0.2]],
    ["\\draw (0,0) arc (10:-104:20pt);", [-24.73, -24.63, 1.44, 0.2]],
    ["\\draw (0,0) arc (10:126:20pt);", [-31.65, -0.2, 0.2, 18.34]],
    ["\\draw (0,0) arc (10:-170:20pt);", [-39.59, -25.29, 2.12, 0.2]],
    ["\\draw (0,0) arc (10:124.9:20pt);", [-31.34, -0.2, 0.2, 17.75]],
    ["\\draw[rotate=20] (0,0) arc (0:-114.9:20pt and 10pt);", [-23.8, -18.44, 1.42, 0.2]],
    ["\\draw (0,0) arc (10:125.1:20pt);", [-31.4, -0.2, 0.2, 18.34]],
    ["\\draw[rotate=20] (0,0) arc (0:-115.1:20pt and 10pt);", [-23.87, -18.45, 2.09, 0.2]],
    ["\\draw (0,0) arc (10:215:20pt);", [-40.92, -15.14, 0.2, 18.34]],
    ["\\draw (0,0) arc (10:215.1:20pt);", [-41.51, -15.17, 0.2, 18.34]],
    ["\\draw (0,0) arc (10:370:20pt);", [-41.51, -25.29, 2.12, 18.34]],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) -- (50pt,50pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-0.2, -10.2, 110.2, 50.2], {"n": [69.9, 30.1], "m": [89.81, 10.2]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) -- (50pt,50pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -40, 110.2, 50.2], {"n": [91.31, -14.8], "m": [92.81, -39.8]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) rectangle (40pt,20pt) -- (60pt,0) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -30.2, 110.2, 20.2], {"n": [41.5, -5], "m": [43, -30]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (40pt,0) circle (10pt) -- (40pt,20pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-3.33, -10.2, 110.2, 20.2], {"n": [20, 10], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (40pt,0) circle (10pt) -- (40pt,20pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -50.2, 110.2, 20.2], {"n": [41.5, -25], "m": [43, -50]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) grid[step=5pt] (50pt,10pt) -- (40pt,20pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-3.33, -10.2, 110.2, 20.2], {"n": [20, 10], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) grid[step=5pt] (50pt,10pt) -- (40pt,20pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -40.2, 110.2, 20.2], {"n": [51.5, -15], "m": [53, -40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) grid[step=5pt] (50pt,10pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -40.2, 110.2, 10.2], {"n": [51.5, -15], "m": [53, -40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (40pt,0) plot coordinates {(10pt,5pt) (30pt,7pt)} -- (40pt,20pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -45.2, 110.2, 20.2], {"n": [11.5, -20], "m": [13, -45]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (3pt,4pt) plot[smooth cycle] coordinates {(10pt,5pt) (30pt,7pt) (20pt,30pt)} -- (40pt,20pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [2.8, -43.2, 110.2, 30.48], {"n": [31.5, -18], "m": [33, -43]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw plot coordinates {(10pt,5pt) (30pt,7pt) (40pt,30pt)} -- cycle node[midway] (n) {} node[at end] (m) {};", [-3.33, -10.2, 110.2, 30.2], {"n": [20, 15], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw plot[smooth] coordinates {(10pt,5pt) (30pt,7pt) (40pt,30pt)} -- cycle node[midway] (n) {} node[at end] (m) {};", [-3.33, -10.2, 110.2, 30.2], {"n": [20, 15], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (b) -- (50pt,50pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [49.8, -40, 110.2, 50.2], {"n": [91.31, -14.8], "m": [92.81, -39.8]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (b) to (20pt,50pt) -- (0,5pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-3.33, -10.2, 110.2, 50.2], {"n": [0, 2.5], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) circle (3pt) -- (20pt,50pt) -- (0,5pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-0.2, -10.2, 110.2, 50.2], {"n": [50, 2.5], "m": [100, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) circle (3pt) -- (20pt,50pt) -- (0,5pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -50.2, 110.2, 50.2], {"n": [101.5, -25], "m": [103, -50]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) -- plot coordinates {(50pt,50pt) (20pt,50pt)} -- cycle node[midway] (n) {} node[at end] (m) {};", [-0.2, -10.2, 110.2, 50.2], {"n": [60, 25], "m": [100, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) -- plot coordinates {(50pt,50pt) (20pt,50pt)} -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -50.2, 110.2, 50.2], {"n": [101.5, -25], "m": [103, -50]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (40pt,0) ellipse (10pt and 5pt) circle (3pt) -- (40pt,20pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -50.2, 110.2, 20.2], {"n": [41.5, -25], "m": [43, -50]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (b) grid[step=5pt] (50pt,10pt) -- (40pt,20pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [39.8, -10.2, 110.2, 20.2], {"n": [70, 10], "m": [100, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (b) grid[step=5pt] (50pt,10pt) -- (40pt,20pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [39.8, -40.2, 110.2, 20.2], {"n": [51.5, -15], "m": [53, -40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) to (20pt,50pt) -- (0,5pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-3.33, -10.2, 110.2, 50.2], {"n": [0, 2.5], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) to[bend left] (20pt,50pt) -- (0,5pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-3.33, -10.2, 110.2, 50.2], {"n": [0, 2.5], "m": [0, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (0,0) -- (b) to[bend left] (20pt,50pt) -- (0,5pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -49.84, 110.2, 50.2], {"n": [91.3, -24.64], "m": [92.8, -49.64]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) -- (20pt,9pt) (b) circle (5pt) -- (50pt,50pt) -- (b) node[midway] (n) {} -- (7pt,-30pt) -- cycle node[midway] (m) {};", [6.8, -30.2, 110.2, 50.2], {"n": [69.9, 30.1], "m": [48.4, -16.64]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) -- (20pt,9pt) (b) plot coordinates {(50pt,50pt) (20pt,50pt)} -- cycle node[midway] (n) {} node[at end] (m) {};", [6.8, -10.2, 110.2, 50.2], {"n": [60, 25], "m": [100, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) -- (20pt,9pt) (b.north) -- (50pt,50pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [6.8, -40, 110.2, 50.2], {"n": [101.5, -14.8], "m": [103, -39.8]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) -- (20pt,9pt) -- cycle -- (50pt,50pt) -- (0,70pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [-0.2, -43.2, 110.2, 70.2], {"n": [8.5, -18], "m": [10, -43]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) rectangle (20pt,9pt) -- cycle -- (50pt,50pt) -- (0,70pt) -- (b) node[midway] (n) {} -- (7pt,-30pt) -- cycle node[midway] (m) {};", [-0.2, -30.2, 110.2, 70.2], {"n": [44.9, 38.57], "m": [48.4, -16.64]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) -- (b) -- cycle -- (50pt,50pt) -- (0,70pt) -- cycle node[midway] (n) {} node[at end] (m) {};", [-0.2, -10.2, 110.2, 70.2], {"n": [50, 35], "m": [100, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) -- (b) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [6.8, -50.2, 110.2, 10.2], {"n": [101.5, -25], "m": [103, -50]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw (7pt,7pt) -| (b) |- (3pt,90pt) -- cycle -- ++(3pt,-50pt) node[midway] (n) {} coordinate (m);", [2.8, -40, 110.2, 90.2], {"n": [101.5, -14.8], "m": [103, -39.8]}],
    ["\\tikzset{every node/.style={diamond,draw}}\\coordinate (n) at (1,1);\\draw (0,60pt)--(n);", [-0.2, 28.25, 28.65, 60.2], {"n": [28.45, 28.45]}],
    ["\\tikzset{every node/.style={text width=2cm,draw}}\\coordinate (n) at (1,1);\\draw (0,60pt)--(n);", [-0.2, 28.25, 28.65, 60.2], {"n": [28.45, 28.45]}],
    ["\\tikzset{every node/.style={xshift=5pt,diamond}}\\coordinate (n) at (1,1);\\draw (0,60pt)--(n);", [-0.2, 28.25, 33.65, 60.2], {"n": [33.45, 28.45]}],
    ["\\tikzset{every node/.style={shape=star}}\\coordinate (n) at (1,1);\\draw (0,60pt)--(n);", [-0.2, 28.25, 28.65, 60.2], {"n": [28.45, 28.45]}],
    ["\\tikzset{fancy/.style={diamond,xshift=3pt},every node/.style={fancy}}\\path (0,0) -- (1,1) coordinate[midway] (n);", [0, 0, 28.45, 28.45], {"n": [17.23, 14.23]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[] (10pt,3pt) -- (20pt,0) -- (20pt,15pt) -- cycle -| (40pt,40pt) node[near start] (n) {} node[near end] (m) {};", [9.8, -10.2, 110.2, 40.2], {"n": [25, 3], "m": [40, 21.5]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[] (10pt,3pt) -- (b) -- (20pt,30pt) -- cycle -- (40pt,40pt) -- cycle node[midway] (n) {} coordinate (m);", [9.8, -10.2, 110.2, 40.2], {"n": [64.9, 21.91], "m": [89.8, 3.82]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle -- plot coordinates {(30pt,3pt) (40pt,40pt)} node[midway] (n) {} coordinate (m);", [9.8, -10.2, 110.2, 40.2], {"n": [25, 10], "m": [40, 40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[] (10pt,3pt) -- (9pt,0) circle (5pt) -- (20pt,15pt) -- cycle -- (40pt,40pt) node[midway] (n) {} coordinate (m);", [3.8, -10.2, 110.2, 40.2], {"n": [24.5, 20], "m": [40, 40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) -- (20pt,0) -- (20pt,15pt) -- cycle -- (b) node[midway] (n) {} -- (5pt,-20pt) coordinate (m);", [9.8, -40.2, 110.2, 30.2], {"n": [64.9, 7.02], "m": [10, -40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) -- (20pt,0) -- (20pt,15pt) -- cycle -- plot coordinates {(30pt,3pt) (40pt,40pt)} node[midway] (n) {} coordinate (m);", [19.8, -10.2, 110.2, 80.2], {"n": [30, 18], "m": [80, 80]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) -- (b) -- (20pt,30pt) -- cycle rectangle (40pt,40pt) node[midway] (n) {} coordinate (m);", [19.8, -10.2, 179.8, 80.2], {"n": [129.8, 50.2], "m": [80, 80]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle -- (40pt,40pt) node[midway] (n) {} coordinate (m);", [19.8, -10.2, 110.2, 80.2], {"n": [80, 70], "m": [80, 80]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle +(3pt,3pt) node (n) {} -- +(5pt,0) coordinate (m);", [19.8, -10.2, 110.2, 69.33], {"n": [86, 66], "m": [90, 60]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) -- (b) -- cycle circle (5pt) -- (40pt,40pt) node[midway] (n) {} coordinate (m);", [19.8, -10.2, 210.2, 80.2], {"n": [140, 40], "m": [80, 80]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) -- (9pt,0) circle (5pt) -- (20pt,15pt) -- cycle -- ++(0,20pt) node[midway] (n) {} coordinate (m);", [7.8, -10.2, 110.2, 40.2], {"n": [36, 20], "m": [36, 40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[scale=2] (10pt,3pt) -- (9pt,0) circle (5pt) -- (20pt,15pt) -- cycle to (40pt,40pt) coordinate (n) coordinate (m);", [7.8, -10.2, 110.2, 80.2], {"n": [80, 80], "m": [80, 80]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[shift={(9pt,4pt)}] (10pt,3pt) -- (20pt,0) -- (20pt,15pt) -- cycle to (40pt,40pt) coordinate (n) coordinate (m);", [18.8, -10.2, 110.2, 44.2], {"n": [49, 44], "m": [49, 44]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[shift={(9pt,4pt)}] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle node[below] (n) {} coordinate (m);", [18.8, -10.2, 110.2, 22.8], {"n": [38, 19.47], "m": [38, 23]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[shift={(9pt,4pt)}] (10pt,3pt) -- (b) -- cycle -| (40pt,40pt) node[near start] (n) {} node[near end] (m) {};", [18.8, -10.2, 110.2, 44.2], {"n": [79, 4], "m": [49, 24]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[shift={(9pt,4pt)}] (10pt,3pt) -- (9pt,0) circle (5pt) -- (20pt,15pt) -- cycle -- (40pt,40pt) -- cycle node[midway] (n) {} coordinate (m);", [12.8, -10.2, 110.2, 44.2], {"n": [34, 25.5], "m": [27, 8]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[rotate=30] (10pt,3pt) -- (20pt,0) -- (20pt,15pt) -- cycle -- cycle node[midway] (n) {} coordinate (m);", [1.45, -10.2, 110.2, 23.19], {"n": [4.78, 8.88], "m": [2.4, 10.16]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[rotate=30] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle -- (b) node[midway] (n) {} -- (5pt,-20pt) coordinate (m);", [0.96, -15.02, 110.2, 23.19], {"n": [43.41, 13.64], "m": [14.33, -14.82]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[rotate=30] (10pt,3pt) -- (b) -- cycle rectangle (40pt,40pt) node[midway] (n) {} coordinate (m);", [6.96, -10.2, 110.2, 84.84], {"n": [50.62, 52.32], "m": [14.64, 54.64]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[rotate=30] (10pt,3pt) -- (9pt,0) circle (5pt) -- (20pt,15pt) -- cycle +(3pt,3pt) node (n) {} -- +(5pt,0) coordinate (m);", [1.88, -10.2, 110.2, 23.19], {"n": [5.6, 11.89], "m": [8.83, 10.29]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[xshift=5pt,scale=1.5,rotate=20] (10pt,3pt) -- (b) -- (20pt,30pt) -- cycle node[below] (n) {} coordinate (m);", [17.36, -10.2, 131.58, 55.06], {"n": [128.25, 51.73], "m": [128.25, 55.26]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[xshift=5pt,scale=1.5,rotate=20] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle -| (40pt,40pt) node[near start] (n) {} node[near end] (m) {};", [11.2, -10.2, 110.2, 77.1], {"n": [35.05, 61.07], "m": [43.07, 70.84]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[xshift=5pt,scale=1.5,rotate=20] (10pt,3pt) -- (b) -- cycle -- (40pt,40pt) -- cycle node[midway] (n) {} coordinate (m);", [17.36, -10.2, 110.2, 77.1], {"n": [70.44, 38.45], "m": [145.97, 51.31]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[xshift=5pt,scale=1.5,rotate=20] (10pt,3pt) -- (9pt,0) circle (5pt) -- (20pt,15pt) -- cycle -- plot coordinates {(30pt,3pt) (40pt,40pt)} node[midway] (n) {} coordinate (m);", [9.02, -10.2, 110.2, 77.1], {"n": [21.53, 20.38], "m": [40.86, 76.9]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[yscale=-1] (10pt,3pt) -- (b) -- (20pt,30pt) -- cycle -- (b) node[midway] (n) {} -- (5pt,-20pt) coordinate (m);", [4.8, -30.2, 110.2, 20.2], {"n": [89.8, 3.82], "m": [5, 20]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[yscale=-1] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle rectangle (40pt,40pt) node[midway] (n) {} coordinate (m);", [9.8, -40.2, 110.2, 15.2], {"n": [30, -12.5], "m": [40, -40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[yscale=-1] (10pt,3pt) -- (b) -- cycle +(3pt,3pt) node (n) {} -- +(5pt,0) coordinate (m);", [9.8, -10.2, 110.2, 10.2], {"n": [103, -3], "m": [105, 0]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[x=2cm,y=-1cm] (10pt,3pt) -- (20pt,0) -- (20pt,15pt) -- cycle node[below] (n) {} coordinate (m);", [6.67, -10.2, 110.2, 15.2], {"n": [10, -0.53], "m": [10, 3]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[x=2cm,y=-1cm] (10pt,3pt) -- (b) -- (20pt,30pt) -- cycle -| (40pt,40pt) node[near start] (n) {} node[near end] (m) {};", [9.8, -10.2, 110.2, 40.2], {"n": [64.9, 3.82], "m": [40, 21.91]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[x=2cm,y=-1cm] (10pt,3pt) rectangle (20pt,15pt) -- (30pt,5pt) -- cycle -- (40pt,40pt) -- cycle node[midway] (n) {} coordinate (m);", [9.8, -10.2, 110.2, 40.2], {"n": [30, 27.5], "m": [20, 15]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[x=2cm,y=-1cm] (10pt,3pt) -- (b) -- cycle -- plot coordinates {(30pt,3pt) (40pt,40pt)} node[midway] (n) {} coordinate (m);", [9.8, -10.2, 110.2, 40.2], {"n": [100, 0], "m": [40, 40]}],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[rounded corners] (0,0) -- (2,0) -- (2,1) -- cycle node[below] (n) {A} -| (3,2);", [-7.08, -13.7, 110.2, 57.11]],
    ["\\node[draw,minimum size=20pt] (b) at (100pt,0) {};\\draw[rounded corners] (0,0) circle (1) -- (3,2) -- (0,3);", [-28.65, -28.65, 110.2, 85.56]],
    ["\\draw[scale=2] (1,1) +(1,0) -- +(0,1) coordinate (n);", [56.71, 56.71, 114.01, 114.01], {"n": [56.91, 113.81]}],
    ["\\draw[scale=2] (1,1) +(1,0) -- ++(0,1) -- +(1,1) coordinate (n);", [56.71, 56.71, 114.01, 170.92], {"n": [113.81, 170.72]}],
    ["\\draw[scale=2] (1,1) ++(1,0) -- +(0,1) coordinate (n);", [56.71, 56.71, 114.01, 114.01], {"n": [113.81, 113.81]}],
    ["\\draw[scale=2] (1,1) -- +(1,0) +(0,1) -- (0,0) coordinate (n);", [-0.2, -0.2, 114.01, 114.01], {"n": [0, 0]}],
    ["\\draw (1,1) +(1,0) circle (3pt) +(0,1) coordinate (n);", [28.25, 25.25, 60.11, 57.11], {"n": [28.45, 56.91]}],
    ["\\draw[scale=2] (1,1) +(1,0) circle (3pt) +(0,1) coordinate (n);", [56.71, 50.71, 120.01, 114.01], {"n": [56.91, 113.81]}],
    ["\\draw (1,1) +(1,0) rectangle +(2,2) +(0,1) coordinate (n);", [28.25, 28.25, 85.56, 85.56], {"n": [28.45, 56.91]}],
    ["\\draw[scale=2] (1,1) +(1,0) rectangle +(2,2) +(0,1) coordinate (n);", [56.71, 56.71, 170.92, 170.92], {"n": [56.91, 113.81]}],
    ["\\draw[scale=2] (1,1) +(1,0) -- +(0,1) -- cycle coordinate (n);", [56.71, 56.71, 114.01, 114.01], {"n": [227.62, 113.81]}],
    ["\\draw[scale=2] (1,1) +(1,0) arc (0:90:5pt) -- +(1,1) coordinate (n);", [56.71, 56.71, 160.92, 124.01], {"n": [160.72, 123.81]}],
    ["\\draw (1,1) +(1,0) grid +(1,1) +(0,3) coordinate (n);", [28.25, 28.25, 57.11, 114.01], {"n": [28.45, 113.81]}],
    ["\\draw[scale=2] (1,1) +(1,0) grid +(1,1) +(0,3) coordinate (n);", [56.71, 56.71, 114.01, 227.82], {"n": [56.91, 227.62]}],
    ["\\draw (1,1) +(1,0) to +(1,1) -- +(0,3) coordinate (n);", [28.25, 28.25, 57.11, 114.01], {"n": [28.45, 113.81]}],
    ["\\draw[scale=2] (1,1) +(1,0) to +(1,1) -- +(0,3) coordinate (n);", [56.71, 56.71, 114.01, 227.82], {"n": [56.91, 227.62]}],
    ["\\draw[scale=2] (1,1) +(1,0) plot coordinates {(0,0) (1,3)} -- +(0,3) coordinate (n);", [-0.2, -0.2, 114.01, 341.63], {"n": [56.91, 341.43]}],
    ["\\draw[scale=2] (0,0) -- (1,0) -- (1,1) -- cycle circle (3pt);", [-6.2, -6.2, 57.11, 57.11]],
    ["\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle node[below] (n) {A};", [56.71, -13.7, 120.89, 57.11], {"n": [113.81, -6.95]}],
    ["\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle -- ++(0,1) node (n) {A};", [56.71, -0.2, 120.89, 63.66], {"n": [113.81, 56.91]}],
    ["\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle to[bend left] (3,3) coordinate (n);", [56.71, -0.2, 170.92, 170.92], {"n": [170.72, 170.72]}],
    ["\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle coordinate (n) (3,0) -- (4,0);", [56.71, -0.2, 227.82, 57.11], {"n": [113.81, 0]}],
    ["\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle grid (3,1) coordinate (n);", [56.71, -0.2, 170.92, 57.11], {"n": [170.72, 56.91]}],
    ["\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle -- cycle coordinate (n);", [56.71, -0.2, 114.01, 57.11], {"n": [113.81, 0]}],
    ["\\draw[scale=2] (1,0) -- (2,0) -- node[above] (n) {} cycle;", [56.71, -0.2, 114.01, 6.87], {"n": [85.36, 3.53]}],
    ["\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle |- (5,5) coordinate (n);", [56.71, -0.2, 284.73, 284.73], {"n": [284.53, 284.53]}]];
  const bad = [];
  for (const [src, t, at = {}] of ROWS) {
    try {
      const b = box(draw(src));
      if (!b.every((v, q) => near(v, t[q], 0.06))) bad.push([src, b, t]);
      for (const [a, p] of Object.entries(at)) {
        const e = lastPoints(draw(src + "\\begin{scope}\\draw (" + (a.includes(".") ? a : a + ".center") + ") -- (900pt,900pt);\\end{scope}"))[0];
        if (!(near(e[0], p[0], 0.06) && near(e[1], p[1], 0.06))) bad.push([src, a, e, p]);
      }
    } catch (e) { bad.push([src, e.why ?? e.message]); }
  }
  check("places-as-tex", bad.length === 0 && ROWS.length === 252, [bad.length, bad]);
  // (an elbow's line stops at a node's border at either end, a turned one too: its first and last points in the PDF)
  const TN = "\\node[minimum width=40pt,minimum height=20pt,rotate=90] (n) {};";
  const el = [["(100pt,50pt) -| (n)", [100, 50], [0, 20.2]], ["(100pt,50pt) |- (n)", [100, 50], [10.2, 0]], ["(n) -| (100pt,50pt)", [10.2, 0], [100, 50]], ["(n) |- (100pt,50pt)", [0, 20.2], [100, 50]]]
    .map(([d, a, z]) => { const q = lastPoints(draw(TN + "\\draw " + d + ";")); return [d, q[0], a, q[q.length - 1], z]; });
  check("elbow-ends-at-turned-node", el.every(([, a, p, z, q]) => near(a[0], p[0], 0.03) && near(a[1], p[1], 0.03) && near(z[0], q[0], 0.03) && near(z[1], q[1], 0.03)), el);
});
section("label-facing", () => {
  // (which anchor of a label faces back, by its place's angle on a coordinate (true) or a node, and by a node's own turn)
  const FA = [[true,1,[5.2,0]],[false,1,[15.4,0.18]],[true,3,[5.2,0]],[false,3,[15.4,5.73]],[true,4,[5.2,5.2]],[false,4,[15.4,5.91]],[true,45,[5.2,5.2]],[false,45,[15.4,15.4]],[true,87,[0,5.2]],[false,87,[5.73,15.4]],[true,88,[0,5.2]],[false,88,[0.36,15.4]],[true,93,[0,5.2]],[false,93,[-5.73,15.4]],[true,94,[-5.2,5.2]],[false,94,[-5.91,15.4]],[true,177,[-5.2,0]],[false,177,[-15.4,5.73]],[true,183,[-5.2,0]],[false,183,[-15.4,-5.73]],[true,267,[0,-5.2]],[false,267,[-5.73,-15.4]],[true,270,[0,-5.2]],[false,270,[0,-15.4]],[true,273,[0,-5.2]],[false,273,[5.73,-15.4]],[true,357,[5.2,0]],[false,357,[15.4,-5.73]]];
  const FT = [[2.4,"above",[-0.43,15.39]],[2.4,"left",[-15.39,-0.43]],[2.5,"above",[-0.44,15.39]],[2.5,"left",[-15.39,-0.44]],[2.8,"above",[-0.5,15.39]],[2.8,"left",[-15.39,-0.5]],[2.9,"above",[-5.72,15.39]],[2.9,"left",[-15.39,-5.72]],[3,"above",[-5.73,15.39]],[3,"left",[-15.39,-5.73]],[-2.5,"above",[0.44,15.39]],[-2.5,"left",[-15.39,0.44]],[-2.8,"above",[0.5,15.39]],[-2.8,"left",[-15.39,0.5]],[-2.9,"above",[5.72,15.39]],[-2.9,"left",[-15.39,5.72]],[-3,"above",[5.73,15.39]],[-3,"left",[-15.39,5.73]]];
  const lab = "label={[draw,name=n,minimum size=10pt]";
  const got = [...FA.map(([c, a, p]) => ["\\" + (c ? "coordinate[" : "node[draw,minimum size=20pt,") + lab + a + ":{}}] (a) at (0,0)" + (c ? ";" : " {};"), p]),
    ...FT.map(([r, d, p]) => ["\\node[draw,minimum size=20pt,rotate=" + r + "," + lab + d + ":{}}] (a) {};", p])].map(([s, p]) => { let c; try { c = centre(draw(s), "n"); } catch (e) { c = [NaN, NaN]; } return [s, c, p]; });
  const off = got.filter(([, c, p]) => !(near(c[0], p[0], 0.03) && near(c[1], p[1], 0.03)));
  check("label-facing-as-tex", !off.length && got.length === 46, off);
});
section("drawn-lines-as-tex", () => {
  // (the lines drawn, pdflatex's own path operators: where a line starts after a rectangle, a circle, a grid, a closed part
  //  or a node, and where a cycle closes. A move with nothing drawn after it is left out)
  const B = "\\node[draw,minimum size=20pt] (b) at (100pt,0) {};";
  const LINES = [
    ["(0,0) rectangle (40pt,20pt) -- (60pt,0)", "M0,0 L0,20 L40,20 L40,0 Z M40,20 L60,0"],
    ["(0,0) circle (5pt) -- (0,30pt) -- (60pt,0)", "M5,0 C0,5 C-5,0 C0,-5 C5,0 Z M0,0 L0,30 L60,0"],
    ["(0,0) circle (5pt) -- (b)", "M5,0 C0,5 C-5,0 C0,-5 C5,0 Z M0,0 L89.8,0"],
    ["(0,0) circle (5pt) .. controls (10pt,30pt) .. (b)", "M5,0 C0,5 C-5,0 C0,-5 C5,0 Z M0,0 C89.8,3.4"],
    ["(0,0) rectangle (9pt,9pt) -| (b)", "M0,0 L0,9 L9,9 L9,0 Z M9,9 L100,9 L100,10.2"],
    ["(0,0) -- (b) -- (50pt,50pt) -- cycle -- (b) -- (70pt,70pt)", "M0,0 L89.8,0 M89.8,10.2 L50,50 Z L89.8,10.2 M95.6,10.2 L70,70"],
    ["(0,0) rectangle (40pt,20pt) -- (60pt,0) -- cycle -- ++(3pt,-50pt)", "M0,0 L0,20 L40,20 L40,0 Z M40,20 L60,0 Z L43,-30"],
    ["(0,0) -- (40pt,0) circle (10pt) -- (40pt,20pt) -- cycle -- ++(3pt,-50pt)", "M0,0 L40,0 M50,0 C40,10 C30,0 C40,-10 C50,0 Z M40,0 L40,20 Z L43,-50"],
    ["(0,0) circle (5pt) -- (b) -- (7pt,-30pt) -- cycle", "M5,0 C0,5 C-5,0 C0,-5 C5,0 Z M0,0 L89.8,0 M89.8,-3.3 L7,-30 Z"],
    ["(0,0) -- (b) -- plot coordinates {(50pt,50pt) (20pt,50pt)} -- cycle -- ++(3pt,-50pt)", "M0,0 L89.8,0 M100,0 L50,50 L20,50 Z L103,-50"],
    ["(0,0) -- (b) arc (0:90:10pt) -- (0,40pt) -- cycle", "M0,0 L89.8,0 M100,0 C90,10 L0,40 Z"],
    ["(b) circle (3pt) -- (0,0)", "M103,0 C100,3 C97,0 C100,-3 C103,0 Z M100,0 L0,0"],
    ["(0,0) -- (3pt,0) (b) -| (20pt,50pt) -- (0,5pt) -- cycle -- (b)", "M0,0 L3,0 M89.8,0 L20,0 L20,50 L0,5 Z L89.8,0"],
    ["(100pt,50pt) -| (b) -- (0,50pt)", "M100,50 L100,50 L100,10.2 M89.8,5.1 L0,50"]];
  const ops = (h) => { const b = box(h), all = [...h.matchAll(/ d="([^"]+)"/g)], r = [];
    for (const c of all[all.length - 1][1].matchAll(/([MLCZ])([^MLCZ]*)/g)) {
      if (r.length && r[r.length - 1][0] === "M" && c[1] === "M") r.pop();
      if (c[1] === "Z") { r.push("Z"); continue; }
      const n = c[2].match(/-?[\d.]+/g).map(Number), q = n.length - 2;
      r.push(c[1] + (n[q] + b[0]).toFixed(1) + "," + (b[3] - n[q + 1]).toFixed(1));
    }
    return r; };
  const same = (a, b) => a.length === b.length && a.every((x, k) => x[0] === b[k][0] && (x === "Z" || x.slice(1).split(",").every((v, q) => near(+v, +b[k].slice(1).split(",")[q], 0.16))));
  const off = LINES.map(([p, t]) => { let got; try { got = ops(draw(B + "\\draw " + p + ";")); } catch (e) { got = [e.why ?? e.message]; } return [p, got, t.split(" ")]; }).filter(([, a, b]) => !same(a, b));
  check("drawn-lines-as-tex", !off.length && LINES.length === 14, off);
});
section("coordinate-every-node-unseen", () => {
  // (an option of every node's that only shows on a shape or a text doesn't stop a coordinate's picture; one that would
  //  show does, and so does the coordinate's own shape)
  const P = (o, c) => named("\\tikzset{every node/.style={" + o + "}}\\coordinate" + c + " (n) at (1,1);\\draw (0,0) -- (n);");
  check("coordinate-every-node-unseen", P("diamond,draw", "") === null && P("text width=2cm", "") === null && /diamond/.test(P("diamond", "[draw,circle]") ?? "") && /pin/.test(P("pin=above:x", "") ?? "")
    && ["\\path -- cycle;", "\\draw -| (1,1);"].every((s) => /before it starts/.test(named(s) ?? ""))
    && /arc right after a cycle/.test(named("\\draw[scale=2] (1,0) -- (2,0) -- (2,1) -- cycle arc (0:90:5pt);") ?? ""), null);
});
section("olive", () => {
  // (olive is cmyk (0, 0, 1, 0.5) in xcolor, so a mix it starts is mixed in cmyk)
  const ol = [["olive", "rgb(128,128,0)"], ["olive!50", "rgb(191,191,64)"], ["olive!40!blue", "rgb(51,51,102)"], ["red!40!olive", "rgb(179,77,0)"], ["black!30!olive", "rgb(89,89,0)"]].map(([c, want]) => [c, colorRgb(c), want]);
  check("olive-cmyk", ol.every(([, got, want]) => got === want), ol);
});

// ---- styles, colours and tips as pdflatex (TikZ 3.1.11a) draws them, each box and colour read off its PDF
{
  const page = (pre, b) => new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}\usetikzlibrary{arrows.meta}` + pre + String.raw`\begin{document}\begin{tikzpicture}` + b + String.raw`\end{tikzpicture}\end{document}`, { cold: true }).chunks.join("");
  const size = (h) => { const m = /data-box="([^"]*)" style="[^"]*vertical-align:(-?[\d.]*)/.exec(h); if (!m) return ""; const [x0, y0, x1, y1] = m[1].split(" ").map(Number); return (x1 - x0).toFixed(2) + "x" + (y1 - y0).toFixed(2) + (m[2] ? "@" + m[2] : ""); };
  const paints = (h) => [...h.matchAll(/<path d="[^"]*" fill="([^"]*)" stroke="([^"]*)"/g)].map((m) => [m[1], m[2]].map((c) => ({ "rgb(255,0,0)": "red", "rgb(0,0,255)": "blue", "rgb(255,255,0)": "yellow", "rgb(128,128,128)": "gray", "rgb(0,0,0)": "black", none: "-" })[c] ?? c).join("/")).join(" ");
  const S = (x) => String.raw`\tikzset{${x}}`, line = String.raw`\draw (0,0) -- (1,0);`, box = String.raw`\draw (0,0) rectangle (1,2);`;
  // (#19064: every picture/.style and the like, run before the picture's own options)
  for (const [n, pre, b, want] of [
    ["baseline", S("every picture/.style={baseline=(current bounding box.center)}"), box, "28.85x57.31@-28.65"], ["scale", S("every picture/.style={scale=2}"), box, "57.31x114.21"], ["scale-twice", S("every picture/.style={scale=2}"), String.raw`[scale=3]\draw (0,0) rectangle (1,1);`, "171.12x171.12"],
    ["own-wins", S("every picture/.style={baseline=0.5cm}"), "[baseline=1cm]" + box, "28.85x57.31@-28.65"], ["append", S("every picture/.append style={line width=2pt}"), line, "30.45x2.00"], ["names-a-style", S("foo/.style={scale=2},every picture/.style={foo}"), line, "57.31x0.40"], ["too-late", "", "[every picture/.style={scale=2}]" + line, "28.85x0.40"],
    ["node", S("every picture/.style={every node/.style={draw}}"), String.raw`\node{A};`, "14.56x13.90"],
  ]) { const got = size(page(pre, b)); check("every-picture-" + n, got === want, got); }
  check("every-path-and-scope", paints(page(S("every path/.style={red}"), line)) === "-/red" && paints(page(S("every scope/.style={red}"), String.raw`\begin{scope}` + line + String.raw`\end{scope}` + line)) === "-/red -/red", [paints(page(S("every scope/.style={red}"), line))]);
  // (every scope is the picture's too, before every picture; every path is \node's and \coordinate's, but its draw and fill
  //  aren't a node's, and a command's own draw comes after it)
  for (const [n, pre, b, want] of [
    ["scope-is-the-pictures", S("every scope/.style={scale=2}"), line + String.raw`\begin{scope}\draw (0,0) rectangle (1,1);\end{scope}`, "114.21x114.21"], ["path-node", S("every path/.style={thick,blue}"), String.raw`\node[draw]{A};`, "14.96x14.30"],
    ["path-coordinate", S("every path/.style={xshift=1cm}"), String.raw`\coordinate (p) at (1,0);\draw (0,0) -- (p);`, "28.86x0.40"], ["path-draw-not-the-nodes", S("every path/.style={draw}"), String.raw`\node{A};`, "14.16x13.50"], ["path-draw-none", S("every path/.style={draw=none}"), line, "28.85x0.40"],
  ]) { const got = size(page(pre, b)); check("every-" + n, got === want, got); }
  check("every-path-draw-none-still-drawn", paints(page(S("every path/.style={draw=none}"), line)) === "-/black", paints(page(S("every path/.style={draw=none}"), line)));
  // (a \tikzset in a group or an environment ends with it; a style in a node's options is the node's)
  {
    const one = String.raw`\begin{tikzpicture}` + line + String.raw`\end{tikzpicture}`, two = (b) => paints(new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}\begin{document}` + b + one + String.raw`\end{document}`, { cold: true }).chunks.join(""));
    const got = [two("{" + S("every picture/.style={red}") + one + "}"), two(String.raw`\begin{center}` + S("every picture/.style={red}") + one + String.raw`\end{center}`), two(S("every picture/.style={red}") + one)];
    check("tikzset-ends-with-its-group", got.join() === "-/red -/black,-/red -/black,-/red -/red", got);
    // (\begingroup and \bgroup start one, and a command's argument is one)
    const red = S("every picture/.style={red}"), B = String.raw`\begingroup`, E = String.raw`\endgroup`;
    for (const [n, b, want] of [
      ["begingroup", B + red + E, "-/black"], ["bgroup", String.raw`\bgroup` + red + one + String.raw`\egroup`, "-/red -/black"], ["twocolumn", String.raw`\twocolumn[` + red + "A]", "-/black"], ["begingroup-inside", B + red + one + E, "-/red -/black"], ["begingroup-nested", B + B + red + E + one + E, "-/black -/black"], ["begingroup-braces", B + "{" + red + one + "}" + E, "-/red -/black"],
      ["begingroup-outer-kept", red + B + S("every picture/.style={blue}") + one + E, "-/blue -/red"], ["mbox", String.raw`\mbox{` + red + "}", "-/black"], ["fbox", String.raw`\fbox{` + red + "}", "-/black"], ["textbf", String.raw`\textbf{` + red + "}", "-/black"], ["textcolor", String.raw`\textcolor{blue}{` + red + "}", "-/black"],
      ["parbox", String.raw`\parbox{3cm}{` + red + "}", "-/black"], ["footnote", String.raw`A\footnote{` + red + "}", "-/black"], ["cell", String.raw`\begin{tabular}{ll}` + red + one + "&" + one + String.raw`\end{tabular}`, "-/red -/black -/black"],
    ]) { const g = two(b); check("tikzset-ends-with-" + n, g === want, g); }
    // (a style that every path defines for nodes ends with each node: their centres 1 cm apart, as written, in cm)
    const app = "every node/.append style={xshift=1cm}", at = (b) => ((c) => c.map((x) => ((x - c[0]) * 2.54 / 72.27).toFixed(1)).join(" "))([...page("", b).matchAll(/data-c="(\S+)/g)].map((m) => +m[1]));
    for (const [n, b, want] of [
      ["path", `[every path/.style={${app}}]` + String.raw`\node{A};\node at (1,0){B};\node at (2,0){C};`, "0.0 1.0 2.0"], ["scope", `[every path/.style={${app}}]` + String.raw`\begin{scope}\node{A};\node at (1,0){B};\end{scope}\node at (2,0){C};`, "0.0 1.0 2.0"],
      ["every-scope", `[every scope/.style={${app}}]` + String.raw`\begin{scope}\node{A};\node at (1,0){B};\end{scope}\node at (2,0){C};`, "0.0 1.0 1.0"], ["foreach", `[every path/.style={${app}}]` + String.raw`\foreach \x in {0,1,2}\node at (\x,0){A};`, "0.0 1.0 2.0"],
      ["itself", `[every path/.style={every path/.append style={xshift=1cm},${app}}]` + String.raw`\node{A};\node at (1,0){B};`, "0.0 1.0"], ["on-a-path", `[every path/.style={${app}}]` + String.raw`\path (0,0) node{A};\path (1,0) node{B} (2,0) node{C};`, "0.0 1.0 2.0"],
    ]) { const g = at(b); check("every-path-styles-end-with-the-node-" + n, g === want, g); }
    const texts = (b) => [...page(S("foo/.style={blue}"), b).matchAll(/class="tikz-n"[^>]*color:([^"]*)"/g)].map((m) => m[1]).join(" ");
    const g2 = [texts(String.raw`\node[foo/.style={red}]{A};\node[foo] at (1,0){B};`), texts(String.raw`\path (0,0) node[foo/.style={red}]{A} (1,0) node[foo]{B};`), texts(String.raw`\node[every node/.style={red}]{B};\node at (1,0){C};`)];
    check("node-options-styles-end-with-the-node", g2.join() === "rgb(0,0,0) rgb(0,0,255),rgb(0,0,0) rgb(0,0,255),rgb(0,0,0) rgb(0,0,0)", g2);
    // (a colour is a node's text's too, after a text= before it)
    const g3 = [String.raw`\node[text=blue,red,draw]{A};`, String.raw`\node[red,text=blue,draw]{A};`, String.raw`\begin{scope}[text=red]\node[draw,green]{B};\end{scope}`, String.raw`\node[text=blue,draw=red]{A};`].map(texts);
    check("last-colour-text", g3.join() === "rgb(255,0,0),rgb(0,0,255),rgb(0,255,0),rgb(0,0,255)", g3);
  }
  // (#18591: of draw=, fill= and a colour, the last written; a colour is both the line's and the filling's)
  for (const [n, b, want] of [
    ["draw-then-colour", String.raw`\draw[draw=blue,red] (0,0)--(1,1);`, "-/red"], ["colour-then-draw", String.raw`\draw[red,draw=blue] (0,0)--(1,1);`, "-/blue"], ["fill-then-colour", String.raw`\filldraw[fill=yellow,red] (0,0) rectangle (1,1);`, "red/red"], ["colour-then-fill", String.raw`\filldraw[red,fill=yellow] (0,0) rectangle (1,1);`, "yellow/red"], ["color-key", String.raw`\filldraw[fill=yellow,color=red] (0,0) rectangle (1,1);`, "red/red"],
    ["two-groups", String.raw`\fill[fill=blue][red] (0,0) rectangle (1,1);`, "red/-"], ["node", String.raw`\node[draw=blue,red]{A};`, "-/red"], ["scope", String.raw`\begin{scope}[draw=blue]\draw[red] (0,0)--(1,1);\draw (0,0)--(1,0);\end{scope}`, "-/red -/blue"], ["help-lines", String.raw`\draw[help lines] (0,0)--(1,1);\draw[help lines,red] (0,0)--(1,1);`, "-/gray -/red"], ["style", String.raw`\tikzset{e/.style={draw=blue}}\draw[e,red] (0,0)--(1,1);`, "-/red"],
  ]) { const got = paints(page("", b)); check("last-colour-" + n, got === want, got); }
  // (#18635: no tips on a path with a closed part; on one of several parts, at the last one's ends)
  for (const [n, b, want] of [
    ["cycle", String.raw`\draw[<->] (0,0) -- (1,0) -- (1,1) -- cycle;`, "28.85x28.85"], ["rectangle", String.raw`\draw[->] (0,0) rectangle (1,1);`, "28.85x28.85"], ["circle", String.raw`\draw[->] (0,0) circle (1);`, "57.30x57.30"], ["line-then-circle", String.raw`\draw[->] (0,0) -- (1,0) circle (.2);`, "34.54x11.78"],
    ["cycle-then-line", String.raw`\draw[<->] (0,0) -- (1,0) -- (1,1) -- cycle (2,0) -- (3,0);`, "85.76x28.85"],
  ]) { const h = page("", b), got = size(h); check("no-tips-" + n, got === want && !h.includes("<marker"), got); }
  // (a last part that is only a move, as a grid's end is, has both tips there, pointing up; a line after a grid has them)
  {
    const got = [String.raw`\draw[->] (0,0) grid (1,1);`, String.raw`\draw[<->] (0,0) -- (1,0) (2,0);`, String.raw`\draw[<->] (0,0) grid (2,2) (0,0) -- (3,0);`].map((b) => tipsOf(page("", b)).map((t) => t.at.concat(t.to).map((v) => +v.toFixed(2)).join(" ")).join(";"));
    check("tips-on-a-bare-end-and-a-grid", got.join() === "28.45 28.45 0 1,56.91 0 0 1;56.91 0 0 1,0 0 -1 0;85.36 0 1 0", got);
  }
  // (opacity sets draw opacity and fill opacity, the last written wins, a style's or a scope's before the path's own; a tip
  //  that is only a line (>, |) has the line's, a filled one the filling's, arrows.meta's with an outline in the line's:
  //  fill/stroke opacities of the path, then of its tip, - for not painted)
  {
    const ops = (tag) => ["fill", "stroke"].map((k) => { const c = new RegExp(" " + k + '="([^"]*)"').exec(tag)?.[1]; return !c || c === "none" ? "-" : new RegExp(k + '-opacity="([^"]*)"').exec(tag)?.[1] ?? "1"; }).join("/");
    const both = (b) => { const h = page("", b); return [...h.replace(/<defs>.*<\/defs>/, "").matchAll(/<path [^>]*>/g)].map((m) => ops(m[0])).join(" ") + ((t) => (t ? " | " + ops(t[1]) : ""))(/<marker[^>]*>(<path [^>]*>)/.exec(h)); };
    const L = "(0,0)--(1,0);";
    for (const [n, b, want] of [
      ["over-every-path", String.raw`[every path/.style={draw opacity=0}]\draw[opacity=1,->] ` + L, "-/1 | -/1"], ["then-draw", String.raw`\draw[opacity=.5,draw opacity=.2] ` + L, "-/0.2"], ["draw-then", String.raw`\draw[draw opacity=.2,opacity=.5] ` + L, "-/0.5"],
      ["fill-then", String.raw`\draw[fill opacity=.2,opacity=.5,fill] ` + L, "0.5/0.5"], ["then-fill", String.raw`\draw[opacity=.5,fill opacity=.2,fill] ` + L, "0.2/0.5"], ["draw-over-every-path", String.raw`[every path/.style={opacity=.3}]\draw[draw opacity=1,fill] ` + L, "0.3/1"],
      ["scope", String.raw`\begin{scope}[draw opacity=.2]\draw[opacity=.7] ` + L + String.raw`\draw ` + L + String.raw`\end{scope}`, "-/0.7 -/0.2"],
      ...["stealth", "latex"].flatMap((t) => [[t + "-draw", String.raw`\draw[>=` + t + ",->,draw opacity=0] " + L, "-/0 | 1/-"], [t + "-fill", String.raw`\draw[>=` + t + ",->,fill opacity=0] " + L, "-/1 | 0/-"]]),
      ...["Stealth", "Latex", "Triangle"].flatMap((t) => [[t + "-draw", String.raw`\draw[>=` + t + ",->,draw opacity=0] " + L, "-/0 | 1/0"], [t + "-fill", String.raw`\draw[>=` + t + ",->,fill opacity=0] " + L, "-/1 | 0/1"]]),
      ...["to", "|"].flatMap((t) => [[t + "-draw", String.raw`\draw[>=` + t + ",->,draw opacity=0] " + L, "-/0 | -/0"], [t + "-fill", String.raw`\draw[>=` + t + ",->,fill opacity=0] " + L, "-/1 | -/1"]]),
      ["see-through", String.raw`\draw[>=stealth,->,opacity=.3] ` + L, "-/0.3 | 0.3/-"],
    ]) { const got = both(b); check("opacity-" + n, got === want, got); }
  }
  // ---- the picture's box, pdflatex's own (arrows.meta loaded), in pt: a tip's length and a doubled one's; a segment of no
  // length, whose tips point up the page; every path's use as bounding box and anchor
  for (const [n, b, want] of [
    ["tip-box-default-0.4", String.raw`\draw[line width=0.4pt,->>] (0,0)--(5pt,0);\draw[line width=0.4pt,<<-] (0,2)--(30:3);`, [-0.2, -2.6, 74.12, 59.07]],
    ["tip-box-default-0.8", String.raw`\draw[line width=0.8pt,->>] (0,0)--(5pt,0);\draw[line width=0.8pt,<<-] (0,2)--(30:3);`, [-1.72, -3.52, 74.32, 59.88]],
    ["tip-box-default-1.2", String.raw`\draw[line width=1.2pt,->>] (0,0)--(5pt,0);\draw[line width=1.2pt,<<-] (0,2)--(30:3);`, [-3.48, -4.45, 74.52, 60.7]],
    ["tip-box-default-1.6", String.raw`\draw[line width=1.6pt,->>] (0,0)--(5pt,0);\draw[line width=1.6pt,<<-] (0,2)--(30:3);`, [-5.24, -5.37, 74.72, 61.51]],
    ["tip-box-Stealth-0.4", String.raw`\draw[line width=0.4pt,>=Stealth,->>] (0,0)--(5pt,0);\draw[line width=0.4pt,>=Stealth,<<-] (0,2)--(30:3);`, [-4.6, -1.8, 74.12, 57.77]],
    ["tip-box-Stealth-0.8", String.raw`\draw[line width=0.8pt,>=Stealth,->>] (0,0)--(5pt,0);\draw[line width=0.8pt,>=Stealth,<<-] (0,2)--(30:3);`, [-8.2, -2.47, 74.32, 58.09]],
    ["tip-box-Stealth-1.2", String.raw`\draw[line width=1.2pt,>=Stealth,->>] (0,0)--(5pt,0);\draw[line width=1.2pt,>=Stealth,<<-] (0,2)--(30:3);`, [-11.8, -3.15, 74.52, 58.41]],
    ["tip-box-Stealth-1.6", String.raw`\draw[line width=1.6pt,>=Stealth,->>] (0,0)--(5pt,0);\draw[line width=1.6pt,>=Stealth,<<-] (0,2)--(30:3);`, [-15.4, -3.83, 74.72, 58.73]],
    ["tip-box-Latex-0.4", String.raw`\draw[line width=0.4pt,>=Latex,->>] (0,0)--(5pt,0);\draw[line width=0.4pt,>=Latex,<<-] (0,2)--(30:3);`, [-4.6, -1.8, 74.12, 57.77]],
    ["tip-box-Latex-0.8", String.raw`\draw[line width=0.8pt,>=Latex,->>] (0,0)--(5pt,0);\draw[line width=0.8pt,>=Latex,<<-] (0,2)--(30:3);`, [-8.2, -2.47, 74.32, 58.09]],
    ["tip-box-Latex-1.2", String.raw`\draw[line width=1.2pt,>=Latex,->>] (0,0)--(5pt,0);\draw[line width=1.2pt,>=Latex,<<-] (0,2)--(30:3);`, [-11.8, -3.15, 74.52, 58.41]],
    ["tip-box-Latex-1.6", String.raw`\draw[line width=1.6pt,>=Latex,->>] (0,0)--(5pt,0);\draw[line width=1.6pt,>=Latex,<<-] (0,2)--(30:3);`, [-15.4, -3.83, 74.72, 58.73]],
    ["tip-box-Triangle-0.4", String.raw`\draw[line width=0.4pt,>=Triangle,->>] (0,0)--(5pt,0);\draw[line width=0.4pt,>=Triangle,<<-] (0,2)--(30:3);`, [-2.17, -2.07, 74.12, 58.26]],
    ["tip-box-Triangle-0.8", String.raw`\draw[line width=0.8pt,>=Triangle,->>] (0,0)--(5pt,0);\draw[line width=0.8pt,>=Triangle,<<-] (0,2)--(30:3);`, [-4.66, -2.79, 74.32, 58.73]],
    ["tip-box-Triangle-1.2", String.raw`\draw[line width=1.2pt,>=Triangle,->>] (0,0)--(5pt,0);\draw[line width=1.2pt,>=Triangle,<<-] (0,2)--(30:3);`, [-7.16, -3.51, 74.52, 59.2]],
    ["tip-box-Triangle-1.6", String.raw`\draw[line width=1.6pt,>=Triangle,->>] (0,0)--(5pt,0);\draw[line width=1.6pt,>=Triangle,<<-] (0,2)--(30:3);`, [-9.65, -4.23, 74.72, 59.67]],
    ["tip-box-|-0.4", String.raw`\draw[line width=0.4pt,>=|,->>] (0,0)--(5pt,0);\draw[line width=0.4pt,>=|,<<-] (0,2)--(30:3);`, [-0.43, -2.3, 74.12, 59.16]],
    ["tip-box-|-0.8", String.raw`\draw[line width=0.8pt,>=|,->>] (0,0)--(5pt,0);\draw[line width=0.8pt,>=|,<<-] (0,2)--(30:3);`, [-0.59, -3.1, 74.32, 59.95]],
    ["tip-box-|-1.2", String.raw`\draw[line width=1.2pt,>=|,->>] (0,0)--(5pt,0);\draw[line width=1.2pt,>=|,<<-] (0,2)--(30:3);`, [-0.74, -3.9, 74.52, 60.74]],
    ["tip-box-|-1.6", String.raw`\draw[line width=1.6pt,>=|,->>] (0,0)--(5pt,0);\draw[line width=1.6pt,>=|,<<-] (0,2)--(30:3);`, [-0.89, -4.7, 74.72, 61.52]],
    ["tip-box-stealth-0.4", String.raw`\draw[line width=0.4pt,>=stealth,->>] (0,0)--(5pt,0);\draw[line width=0.4pt,>=stealth,<<-] (0,2)--(30:3);`, [-0.2, -0.2, 74.12, 57.11]],
    ["tip-box-stealth-0.8", String.raw`\draw[line width=0.8pt,>=stealth,->>] (0,0)--(5pt,0);\draw[line width=0.8pt,>=stealth,<<-] (0,2)--(30:3);`, [-0.4, -0.4, 74.32, 57.31]],
    ["tip-box-stealth-1.2", String.raw`\draw[line width=1.2pt,>=stealth,->>] (0,0)--(5pt,0);\draw[line width=1.2pt,>=stealth,<<-] (0,2)--(30:3);`, [-0.6, -0.6, 74.52, 57.51]],
    ["tip-box-stealth-1.6", String.raw`\draw[line width=1.6pt,>=stealth,->>] (0,0)--(5pt,0);\draw[line width=1.6pt,>=stealth,<<-] (0,2)--(30:3);`, [-0.8, -0.8, 74.72, 57.71]],
    ["tip-box-single", String.raw`\draw[->,>=Stealth] (0,0)--(45:1pt);\draw[->] (1,0)--(45:3);`, [-3.96, -3.96, 61.68, 60.56]],
    ["tip-box-one-point", String.raw`\draw[>=Stealth,->>] (0,0);`, [-1.8, -9.6, 1.8, 0.2]],
    ["tip-box-one-point-default", String.raw`\draw[line width=1.6pt,->] (0,0);`, [-5.37, -5.12, 5.37, 0.8]],
    ["tip-box-short", String.raw`\draw[>=Stealth,->>] (0,0)--(0.2,0);`, [-3.91, -1.8, 5.89, 1.8]],
    ["no-length-1", String.raw`\draw[<->] (0,0)--(1,0) (2,0)--(2,0);`, [-0.2, -2.48, 59.51, 2.48]],
    ["no-length-2", String.raw`\draw[->] (0,0)--(0,0);`, [-2.6, -2.48, 2.6, 0.2]],
    ["no-length-3", String.raw`\draw[<-] (0,0)--(0,0);`, [-2.6, -2.48, 2.6, 0.2]],
    ["no-length-4", String.raw`\draw[<->] (0,0)--(1,0)--(1,0);`, [-0.2, -2.6, 31.05, 2.6]],
    ["no-length-5", String.raw`\draw[<->] (0,0)--(0,0)--(0,0);`, [-2.6, -2.48, 2.6, 0.2]],
    ["no-length-6", String.raw`\draw[<-] (0,0)--(0,0)--(1,0);`, [-2.6, -2.48, 28.65, 0.2]],
    ["no-length-7", String.raw`\draw[<->] (0,0) .. controls (0,0) and (0,0) .. (0,0);`, [-2.6, -2.48, 2.6, 2.48]],
    ["no-length-8", String.raw`\draw[->,rotate=90] (0,0)--(0,0);`, [-2.6, -2.48, 2.6, 0.2]],
    ["no-length-9", String.raw`\draw[<->,rounded corners] (0,0)--(1,0) (2,0)--(2,0);`, [-0.2, -2.48, 59.51, 2.48]],
    ["no-length-10", String.raw`\draw[<->>,>=Triangle] (2,0)--(2,0);`, [54.84, -7.17, 58.98, 3.59]],
    ["no-length-11", String.raw`\draw[<-|] (0,0)--(0,0);`, [-2.6, -0.4, 2.6, 2.48]],
    ["no-length-12", String.raw`\draw[<-stealth] (0,0)--(0,0);`, [-2.6, -0.2, 2.6, 2.48]],
    ["no-length-13", String.raw`\draw[->] (0,0) to[bend left] (0,0);`, [-2.6, -2.48, 2.6, 0.2]],
    ["every-path-bounding-node", String.raw`[every path/.style={use as bounding box}]\node{A};\draw (0,0)--(2,0);`, [-7.08, -6.75, 7.08, 6.75]],
    ["every-path-bounding-scope", String.raw`[every path/.style={use as bounding box}]\begin{scope}\node{A};\end{scope}\draw (0,0)--(2,0);`, [-7.08, -6.75, 57.11, 6.75]],
    ["every-path-bounding-foreach", String.raw`[every path/.style={use as bounding box}]\foreach \x in {0,1}\node at (\x,0){A};`, [-7.08, -6.75, 35.54, 6.75]],
    ["every-path-bounding-label", String.raw`[every path/.style={use as bounding box}]\node[label=above:L]{A};\node at (3,0){B};`, [-7.08, -6.75, 7.08, 20.65]],
    ["own-bounding-node", String.raw`\node[use as bounding box]{A};\draw (0,0)--(2,0);`, [-7.08, -6.75, 57.11, 6.75]],
    ["own-bounding-coordinate", String.raw`\coordinate[use as bounding box] (p) at (1,0);\draw (0,0)--(2,0);`, [-0.2, -0.2, 57.11, 0.2]],
    ["anchor-every-path", String.raw`[every path/.style={anchor=west}]\node{A};\draw (0,0)--(-1,0);`, [-28.65, -6.75, 14.37, 6.75]],
    ["anchor-picture", String.raw`[anchor=west]\node{A};`, [0.2, -6.75, 14.37, 6.75]],
    ["anchor-scope", String.raw`\begin{scope}[anchor=north east]\node{A};\end{scope}\node at(1,0){A};`, [-14.37, -13.7, 35.54, 6.75]],
    ["anchor-path", String.raw`\path[anchor=west] (0,0) node{A} (1,0) node[anchor=east]{A};`, [0.0, -6.75, 28.45, 6.75]],
    ["anchor-above", String.raw`[every path/.style={above}]\node{A};`, [-7.08, 0.2, 7.08, 13.7]],
    ["anchor-own-above", String.raw`[every path/.style={anchor=west}]\node[above]{A};`, [-7.08, 0.2, 7.08, 13.7]],
    ["anchor-label", String.raw`[every path/.style={anchor=west}]\node[label=above:L]{A};`, [0.2, -6.75, 14.37, 20.65]],
    ["anchor-every-node", String.raw`[every path/.style={anchor=west},every node/.style={anchor=east}]\node{A};`, [-14.37, -6.75, -0.2, 6.75]],
    ["anchor-center", String.raw`[anchor=west]\node[anchor=center]{A};`, [-7.08, -6.75, 7.08, 6.75]],
    ["anchor-not-pos", String.raw`\path[pos=.25] (0,0)--(4,0) node{A};`, [0.0, -6.75, 120.89, 6.75]],
    ["every-path-bounding-coordinate", String.raw`[every path/.style={use as bounding box}]\coordinate (p) at (1,0);\draw (0,0)--(p);`, [0, 0, 0, 0]],
  ]) { const got = /data-box="([^"]*)" style/.exec(page("", b))?.[1].split(" ").map(Number); check("box-" + n, got?.every((x, k) => Math.abs(x - want[k]) < 0.021), got); }
  // ---- labels (a coordinate's too, every label/.style, their own anchors and shifts), an inherited pos and right of,
  // a tip turned round and tripled: the box again as pdflatex has it, arrows.meta and positioning loaded
  const boxOf = (h) => /data-box="([^"]*)" style/.exec(h)?.[1].split(" ").map(Number), same = (got, want) => got?.every((x, k) => Math.abs(x - want[k]) < 0.021);
  for (const [n, b, want] of [
    ["label-coordinate", String.raw`\coordinate[label=above:L] (a) at (0,0);`, [-6.46, 0.2, 6.46, 13.7]],
    ["label-coordinate-bounding", String.raw`[every path/.style={use as bounding box}]\coordinate[label=above:L](a) at (1,1);\draw(0,0)--(2,2);`, [21.99, 28.65, 34.91, 42.15]],
    ["label-coordinate-on-a-path", String.raw`\draw (0,0)--(1,0) coordinate[label=right:L] (a);`, [-0.2, -6.75, 41.57, 6.75]],
    ["label-node-coordinate", String.raw`\path (0,0) node[coordinate,label=below:L]{};`, [-6.46, -13.7, 6.46, 0.0]],
    ["label-coordinate-angle", String.raw`\coordinate[label={[red]30:L},label=left:M](a) at (0,0);`, [-16.03, -6.75, 13.12, 13.7]],
    ["label-angle-node-30", String.raw`\node[label=30:L,draw]{A};`, [-7.28, -6.95, 20.4, 17.9]],
    ["label-angle-3", String.raw`\coordinate[label=3:L](a) at (0,0);`, [0.2, -6.75, 13.12, 6.75]],
    ["label-angle-4", String.raw`\coordinate[label=4:L](a) at (0,0);`, [0.2, 0.2, 13.12, 13.7]],
    ["label-angle-87", String.raw`\coordinate[label=87:L](a) at (0,0);`, [-6.46, 0.2, 6.46, 13.7]],
    ["label-angle-135", String.raw`\coordinate[label=135:L](a) at (0,0);`, [-13.12, 0.2, -0.2, 13.7]],
    ["label-angle-182", String.raw`\coordinate[label=182:L](a) at (0,0);`, [-13.12, -6.75, -0.2, 6.75]],
    ["label-angle-267", String.raw`\coordinate[label=267:L](a) at (0,0);`, [-6.46, -13.7, 6.46, -0.2]],
    ["label-angle--30", String.raw`\coordinate[label=-30:L](a) at (0,0);`, [0.2, -13.7, 13.12, -0.2]],
    ["label-coordinate-scaled", String.raw`\begin{scope}[scale=2]\coordinate[label=right:L](a) at (1,0);\end{scope}`, [57.11, -6.75, 70.02, 6.75]],
    ["label-coordinate-center", String.raw`\coordinate[label=center:L](a) at (0,0);`, [-6.46, -6.75, 6.46, 6.75]],
    ["coordinate-every-node", String.raw`[every node/.style={xshift=1cm}]\coordinate (a) at (0,0);\draw (0,0)--(a);`, [-0.2, -0.2, 28.65, 0.2]],
    ["coordinate-alone", String.raw`\coordinate (a);\draw (1,0)--(a);`, [-0.2, -0.2, 28.65, 0.2]],
    ["coordinate-above", String.raw`\coordinate[above=1cm] (p) at (0,0);\draw (0,0)--(p);`, [-0.2, -0.2, 0.2, 28.65]],
    ["label-center", String.raw`\node[label=center:L]{A};`, [-7.08, -6.75, 7.08, 6.75]],
    ["label-north-east", String.raw`\node[label=north east:L]{A};`, [-7.08, -6.75, 20.4, 20.65]],
    ["label-south", String.raw`\node[label=south:L]{A};`, [-7.08, -20.65, 7.08, 6.75]],
    ["pos-path", String.raw`\draw[pos=1] (0,0)--node{A}(4,0);`, [-0.2, -6.75, 120.89, 6.75]],
    ["pos-at-start", String.raw`\draw[at start] (0,0)--node{A}(4,0);`, [-7.08, -6.75, 114.01, 6.75]],
    ["pos-near-start", String.raw`\draw[near start] (0,0)--node{A}(1,0);`, [-0.2, -6.75, 28.65, 6.75]],
    ["pos-scope", String.raw`\begin{scope}[pos=1]\draw (0,0)--node{A}(4,0);\end{scope}`, [-0.2, -6.75, 120.89, 6.75]],
    ["pos-picture", String.raw`[pos=1]\draw (0,0)--node{A}(4,0);`, [-0.2, -6.75, 120.89, 6.75]],
    ["pos-own", String.raw`\draw[pos=1] (0,0)--node[midway]{A}(4,0);`, [-0.2, -6.75, 114.01, 6.75]],
    ["pos-after-the-point", String.raw`\draw[pos=.25] (0,0)--(4,0) node{A};`, [-0.2, -6.75, 120.89, 6.75]],
    ["pos-both", String.raw`\draw[pos=0] (0,0) -- (4,0) node{A} -- node{B}(4,2);`, [-0.2, -6.75, 120.89, 57.11]],
    ["pos-to", String.raw`\draw[pos=1] (0,0) to[out=0,in=180] node{A} (4,0);`, [-0.2, -6.75, 120.89, 6.75]],
    ["pos-corner", String.raw`\draw[pos=1] (0,0) |- node{A}(4,1);`, [-0.2, -0.2, 120.89, 35.2]],
    ["right-of-scope", String.raw`\node (B) at (2,1){B};\begin{scope}[right of=B]\node{A};\end{scope}`, [21.37, -6.75, 63.78, 35.2]],
    ["below-of-path", String.raw`\node (B) at (2,1){B};\path[below of=B] (0,0) node{A};`, [-7.08, -35.2, 63.78, 35.2]],
    ["right-of-line", String.raw`\node (B) at (2,1){B};\draw[right of=B] (0,0)--(1,0);`, [28.25, -0.2, 63.78, 35.2]],
    ["right-of-then-anchor", String.raw`\node (B) at (2,1){B};\path[right of=B,anchor=west] (0,0) node{A};`, [28.45, -6.75, 63.78, 35.2]],
    ["right-of-after-anchor", String.raw`\node (B) at (2,1){B};\path[anchor=west,right of=B] (0,0) node{A};`, [21.37, -6.75, 63.78, 35.2]],
    ["right-of-distance", String.raw`\node (B) at (2,1){B};\path[node distance=2cm,right of=B] (0,0) node{A};`, [49.82, -6.75, 63.99, 35.2]],
    ["right-of-distance-after", String.raw`\node (B) at (2,1){B};\path[right of=B,node distance=2cm] (0,0) node{A};`, [21.37, -6.75, 63.78, 35.2]],
    ["right-of-scaled", String.raw`\node (B) at (2,1){B};\path[scale=2,right of=B] (0,0) node{A};`, [49.82, -6.75, 63.99, 35.2]],
    ["right-of-in-right-of", String.raw`\node (B) at (2,1){B};\begin{scope}[right of=B]\node[below of=B]{A};\end{scope}`, [49.82, -6.75, 63.99, 35.2]],
    ["own-shift", String.raw`\node (B) at (2,1){B};\node[right of=B,xshift=1cm]{A};`, [50.03, 21.7, 120.89, 35.2]],
    ["own-shift-right-of", String.raw`\node (B) at (2,1){B};\node[right=1cm of B,yshift=-1cm,anchor=north west]{A};`, [50.03, -13.7, 106.8, 35.2]],
    ["own-shift-scaled", String.raw`\begin{scope}[scale=2]\node[xshift=1cm] at (0,1){A};\end{scope}`, [21.37, 50.16, 35.54, 63.66]],
    ["every-label", String.raw`[every label/.style={draw}]\node[label=above:L]{A};`, [-7.08, -6.75, 7.08, 20.85]],
    ["every-label-scope", String.raw`\begin{scope}[every label/.style={draw}]\node[label=above:L]{A};\end{scope}\node[label=above:L] at(2,0){A};`, [-7.08, -6.75, 63.99, 20.85]],
    ["every-label-not-its-own-node", String.raw`\node[every label/.style={draw},label=above:L]{A};`, [-7.08, -6.75, 7.08, 20.65]],
    ["every-node-not-its-own-node", String.raw`\node[every node/.style={draw},label=above:L]{A};`, [-7.08, -6.75, 7.08, 20.65]],
    ["every-label-after-every-node", String.raw`[every node/.style={inner sep=0pt},every label/.style={inner sep=10pt}]\node[label=above:L]{A};`, [-13.12, -3.42, 13.12, 30.65]],
    ["every-label-in-every-node", String.raw`[every node/.style={every label/.style={draw}}]\node[label=above:L]{A};`, [-7.08, -6.75, 7.08, 20.85]],
    ["every-label-anchor", String.raw`[every label/.style={anchor=west}]\node[label=above:L]{A};`, [-7.08, -6.75, 13.12, 13.7]],
    ["every-label-scale", String.raw`[every label/.append style={scale=2}]\node[label=above:L]{A};`, [-12.92, -6.75, 12.92, 34.35]],
    ["every-label-coordinate", String.raw`[every label/.style={draw}]\coordinate[label=above:L] (a) at (0,0);`, [-6.66, 0.0, 6.66, 13.9]],
    ["label-anchor-above", String.raw`\node[label={[above]right:R}]{A};`, [-7.08, -6.75, 14.3, 13.7]],
    ["label-anchor-west", String.raw`\node[label={[anchor=west]above:Q}]{A};`, [-7.08, -6.75, 14.64, 14.67]],
    ["label-anchor-left", String.raw`\node[label={[left]above:R}]{A};`, [-14.23, -6.75, 7.08, 13.7]],
    ["label-anchor-distance", String.raw`\node[label={[above=1cm]right:R}]{A};`, [-7.08, -6.75, 14.3, 42.15]],
    ["label-anchor-every-node", String.raw`[every node/.style={anchor=west}]\node[label=above:R]{A};`, [0.2, -6.75, 14.37, 20.65]],
    ["label-anchor-every-label", String.raw`[every node/.style={anchor=west},every label/.style={anchor=east}]\node[label=above:R]{A};`, [-6.94, -6.75, 14.37, 13.7]],
    ["label-shift", String.raw`\node[label={[xshift=1cm]above:R}]{A};`, [-7.08, -6.75, 35.47, 20.65]],
    ["label-shift-every-node", String.raw`[every node/.style={xshift=1cm}]\node[label=above:R]{A};`, [21.37, -6.75, 63.92, 20.65]],
    ["reversed-0.4", String.raw`\draw[line width=0.4pt,>-<<] (0,0)--(30:3);`, [-1.3, -2.25, 75.22, 44.93]],
    ["tripled-0.4", String.raw`\draw[line width=0.4pt,->>>] (0,0)--(8pt,1pt);`, [-0.2, -2.5, 8.2, 3.32]],
    ["reversed-1.6", String.raw`\draw[line width=1.6pt,>-<<] (0,0)--(30:3);`, [-2.68, -4.65, 76.61, 47.33]],
    ["tripled-1.6", String.raw`\draw[line width=1.6pt,->>>] (0,0)--(8pt,1pt);`, [-7.91, -6.23, 8.8, 5.89]],
    ["reversed-Stealth-0.4", String.raw`\draw[line width=0.4pt,>=Stealth,>-<<] (0,0)--(30:3);`, [-0.9, -1.56, 74.82, 44.24]],
    ["tripled-Stealth-0.4", String.raw`\draw[line width=0.4pt,>=Stealth,->>>] (0,0)--(8pt,1pt);`, [-6.51, -2.57, 8.2, 2.19]],
    ["reversed-Stealth-1.6", String.raw`\draw[line width=1.6pt,>=Stealth,>-<<] (0,0)--(30:3);`, [-1.91, -3.31, 75.83, 45.99]],
    ["tripled-Stealth-1.6", String.raw`\draw[line width=1.6pt,>=Stealth,->>>] (0,0)--(8pt,1pt);`, [-22.84, -6.59, 8.8, 3.53]],
    ["reversed-Latex-0.4", String.raw`\draw[line width=0.4pt,>=Latex,>-<<] (0,0)--(30:3);`, [-0.9, -1.56, 74.82, 44.24]],
    ["tripled-Latex-0.4", String.raw`\draw[line width=0.4pt,>=Latex,->>>] (0,0)--(8pt,1pt);`, [-6.51, -2.57, 8.2, 2.19]],
    ["reversed-Latex-1.6", String.raw`\draw[line width=1.6pt,>=Latex,>-<<] (0,0)--(30:3);`, [-1.91, -3.31, 75.83, 45.99]],
    ["tripled-Latex-1.6", String.raw`\draw[line width=1.6pt,>=Latex,->>>] (0,0)--(8pt,1pt);`, [-22.84, -6.59, 8.8, 3.53]],
    ["reversed-Triangle-0.4", String.raw`\draw[line width=0.4pt,>=Triangle,>-<<] (0,0)--(30:3);`, [-1.03, -1.79, 74.96, 44.47]],
    ["tripled-Triangle-0.4", String.raw`\draw[line width=0.4pt,>=Triangle,->>>] (0,0)--(8pt,1pt);`, [-2.93, -2.39, 8.2, 2.61]],
    ["reversed-Triangle-1.6", String.raw`\draw[line width=1.6pt,>=Triangle,>-<<] (0,0)--(30:3);`, [-2.11, -3.66, 76.04, 46.34]],
    ["tripled-Triangle-1.6", String.raw`\draw[line width=1.6pt,>=Triangle,->>>] (0,0)--(8pt,1pt);`, [-14.33, -5.92, 8.8, 4.29]],
    ["reversed-stealth-0.4", String.raw`\draw[line width=0.4pt,>=stealth,>-<<] (0,0)--(30:3);`, [-0.2, -0.2, 74.12, 42.88]],
    ["tripled-stealth-0.4", String.raw`\draw[line width=0.4pt,>=stealth,->>>] (0,0)--(8pt,1pt);`, [-0.2, -0.2, 8.2, 1.2]],
    ["reversed-stealth-1.6", String.raw`\draw[line width=1.6pt,>=stealth,>-<<] (0,0)--(30:3);`, [-0.8, -0.8, 74.72, 43.48]],
    ["tripled-stealth-1.6", String.raw`\draw[line width=1.6pt,>=stealth,->>>] (0,0)--(8pt,1pt);`, [-0.8, -0.8, 8.8, 1.8]],
    ["reversed-bar-0.4", String.raw`\draw[line width=0.4pt,>=|,>-<<] (0,0)--(30:3);`, [-1.15, -1.99, 75.07, 44.67]],
    ["tripled-bar-0.4", String.raw`\draw[line width=0.4pt,>=|,->>>] (0,0)--(8pt,1pt);`, [-0.2, -1.43, 8.29, 3.28]],
    ["reversed-bar-1.6", String.raw`\draw[line width=1.6pt,>=|,>-<<] (0,0)--(30:3);`, [-2.35, -4.07, 76.27, 46.75]],
    ["tripled-bar-1.6", String.raw`\draw[line width=1.6pt,>=|,->>>] (0,0)--(8pt,1pt);`, [-0.8, -4.26, 8.8, 5.66]],
    // (a node's shifts and distances with its scale and its scope's, distances without a unit, a label's box and side)
    ["shift-scaled-picture", String.raw`[scale=.8,every node/.style={scale=.8}]\node[draw](a){A};\node[draw,yshift=-1cm]at(0,-1){B};`, [-5.87, -51.12, 5.87, 5.6]],
    ["shift-transform-shape", String.raw`\begin{scope}[transform shape,scale=2]\node[draw,xshift=1cm]{A};\end{scope}`, [42.54, -13.7, 71.27, 13.7]],
    ["shift-scaled", String.raw`\node[draw,scale=.8,yshift=1cm]{A};\draw(0,0)--(1,0);`, [-5.87, -0.2, 28.65, 28.36]],
    ["shift-scaled-twice", String.raw`\node[draw,scale=2,shift={(1,0)},shift={(1cm,0)}]{A};`, [99.45, -13.7, 128.18, 13.7]],
    ["shift-every-node-then-scale", String.raw`[every node/.style={xshift=1cm,scale=2}]\node[draw]{A};`, [14.09, -13.7, 42.82, 13.7]],
    ["shift-scaled-at", String.raw`\node[draw,scale=2,xshift=1cm]at(1,1){A};`, [70.99, 14.75, 99.72, 42.15]],
    ["shift-scaled-turned", String.raw`[rotate=90]\node[draw,scale=2,xshift=1cm]at(1,0){A};`, [42.54, 14.75, 71.27, 42.15]],
    ["shift-then-scale", String.raw`\node[draw,shift={(1,0)},scale=2]at(1,0){A};`, [42.54, -13.7, 71.27, 13.7]],
    ["shift-label-transform-shape", String.raw`[scale=2,transform shape]\node[draw,label={[yshift=.5cm]above:L}]{A};`, [-14.37, -13.7, 14.37, 69.75]],
    ["shift-label-scaled", String.raw`\node[draw,label={[xshift=2pt,scale=2,yshift=2pt]30:R}]{A};`, [-7.28, -6.95, 37.74, 35.6]],
    ["shift-every-label-scaled", String.raw`[every label/.style={scale=2}]\node[label={[yshift=1cm]above:L}]{A};`, [-12.92, -6.75, 12.92, 91.25]],
    ["shift-transform-shape-vector", String.raw`[scale=2,transform shape]\node[draw,shift={(1,1)}]{A};`, [42.54, 43.21, 71.27, 70.6]],
    ["every-node-draw-label", String.raw`[every node/.style={draw,fill=red}]\node[label=above:L]{A};`, [-7.28, -6.95, 7.28, 20.65]],
    ["every-node-fill-every-label-fill", String.raw`[every node/.style={fill=red},every label/.append style={fill}]\node[label=above:L]{A};`, [-7.08, -6.75, 7.08, 20.65]],
    ["every-node-draw-label-draw", String.raw`[every node/.style={draw}]\node[label={[draw]above:L}]{A};`, [-7.28, -6.95, 7.28, 20.85]],
    ["every-node-draw-coordinate", String.raw`[every node/.style={draw}]\coordinate[label=above:L];`, [-6.46, 0.2, 6.46, 13.7]],
    ["every-node-draw-path", String.raw`[every node/.style={draw}]\draw(0,0)--(1,0)node[label=above:L]{A};`, [-0.2, -6.95, 35.74, 20.65]],
    ["angle-88", String.raw`\node[draw,label=-88:L]{A};`, [-7.28, -20.65, 7.28, 6.95]],
    ["angle-87.9", String.raw`\node[draw,label=-87.9:L]{A};`, [-7.28, -20.65, 13.48, 6.95]],
    ["angle--93", String.raw`\node[draw,label=-93:L]{A};`, [-13.48, -20.65, 7.28, 6.95]],
    ["angle--178", String.raw`\node[draw,label=-178:L]{A};`, [-20.4, -7, 7.28, 6.95]],
    ["angle-2.99", String.raw`\node[draw,label=2.99:L]{A};`, [-7.28, -6.95, 20.4, 7]],
    ["angle-87.99", String.raw`\node[draw,label=87.99:L]{A};`, [-7.28, -6.95, 13.48, 20.65]],
    ["angle-452.9", String.raw`\node[draw,label=452.9:L]{A};`, [-7.28, -6.95, 7.28, 20.65]],
    ["angle-453", String.raw`\node[draw,label=453:L]{A};`, [-13.48, -6.95, 7.28, 20.65]],
    ["distance-right-2", String.raw`\node[draw](a){A};\node[draw,right=2 of a]{B};`, [-7.28, -6.95, 78.34, 6.95]],
    ["distance-below-1.5", String.raw`\node[draw](a){A};\node[draw,below=1.5 of a]{B};`, [-7.28, -63.53, 7.28, 6.95]],
    ["distance-node-2", String.raw`[node distance=2]\node[draw](a){A};\node[draw,below=of a]{B};`, [-7.28, -77.75, 7.28, 6.95]],
    ["distance-above-1", String.raw`\draw(0,0)--(1,0)node[draw,above=1]{A};`, [-0.2, -0.2, 35.74, 42.35]],
    ["distance-y-down", String.raw`[y=-1cm]\node[draw](a){A};\node[draw,below=1 of a]{B};`, [-7.28, -6.95, 7.28, 21.5]],
    ["distance-y-down-alone", String.raw`[y=-1cm]\node[draw,above=1]{B};`, [-7.07, -28.45, 7.07, -14.55]],
    ["distance-x-vector", String.raw`[x={(1cm,1cm)}]\node[draw](a){A};\node[draw,right=1 of a]{B};`, [-7.28, -6.95, 49.89, 6.95]],
    ["distance-x-diagonal", String.raw`[x=2cm]\node[draw](a){A};\node[draw,above right=1 of a]{B};`, [-7.28, -6.95, 61.67, 40.97]],
    ["distance-and-diagonal", String.raw`[x=2cm]\node[draw](a){A};\node[draw,above right=1 and 1 of a]{B};`, [-7.28, -6.95, 78.34, 49.3]],
    ["distance-and", String.raw`\node[draw](a){A};\node[draw,right=1cm and 2cm of a]{B};`, [-7.28, -6.95, 78.34, 6.95]],
    ["distance-and-mixed", String.raw`\node[draw](a){A};\node[draw,right=1 and 2cm of a]{B};`, [-7.28, -6.95, 78.34, 6.95]],
    ["distance-diagonal-alone", String.raw`\node[draw,above left=1 and 2]{B};`, [-71.05, 28.45, -56.91, 42.35]],
    ["distance-diagonal", String.raw`\draw(0,0)--(1,0)node[draw,above right=1cm]{A};`, [-0.2, -0.2, 63.14, 34.02]],
    ["distance-sum", String.raw`\node[draw](a){A};\node[draw,right=1+1 of a]{B};`, [-7.28, -6.95, 78.34, 6.95]],
    ["distance-label", String.raw`\node[draw,label={[above=1]right:R}]{A};`, [-7.28, -6.95, 14.3, 42.15]],
    ["distance-old-of-2", String.raw`\node[draw](a){A};\begin{scope}[node distance=2]\path[right of=a](0,0)node[draw]{B};\end{scope}`, [-7.28, -6.95, 9.07, 6.95]],
    ["distance-node-after", String.raw`\node[draw](a){A};\node[draw,right=of a,node distance=2cm]{B};`, [-7.28, -6.95, 49.89, 6.95]],
    ["label-angle-40.7", String.raw`\node[draw,label={[draw,anchor=center]40.7:L}]{A};`, [-7.28, -6.95, 13.94, 13.06]],
    ["old-of-two-distances", String.raw`[scale=2,transform shape,node distance=1cm and 2cm]\node[draw](a){A};\node[draw,right of=a]{B};`, [-14.37, -13.7, 70.85, 13.7]],
    ["old-of-scaled-transform-shape", String.raw`[scale=2,transform shape]\node[draw](a){A};\node[draw,scale=2,right of=a]{B};`, [-14.37, -27.2, 141.51, 27.2]],
    ["of-transform-shape", String.raw`[scale=2,transform shape]\node[draw](a){A};\node[draw,right=1cm of a]{B};`, [-14.37, -13.7, 99.57, 13.7]],
    ["above-transform-shape", String.raw`[scale=2,transform shape]\node[draw,above=1]{A};`, [-14.37, 57.11, 14.37, 84.5]],
    ["above-scaled-transform-shape", String.raw`[scale=2,transform shape]\node[draw,scale=2,above=1]{A};`, [-28.53, 57.51, 28.53, 111.9]],
    ["of-shift-transform-shape", String.raw`[transform shape,scale=2]\node[draw](a){A};\node[draw,xshift=1cm,right=of a]{B};`, [-14.37, -13.7, 156.48, 13.7]],
    ["of-shift-scaled", String.raw`\node[draw](a){A};\node[draw,scale=2,xshift=1cm,right=of a]{B};`, [-7.28, -13.7, 120.74, 13.7]],
    ["of-shift-then-scale", String.raw`\node[draw](a){A};\node[draw,xshift=1cm,scale=2,right=of a]{B};`, [-7.28, -13.7, 92.29, 13.7]],
    ["old-of-shift-then-scale", String.raw`\node[draw](a){A};\node[draw,xshift=1cm,scale=2,right of=a]{B};`, [-7.28, -13.7, 99.31, 13.7]],
    ["of-then-above", String.raw`\node[draw](a){A};\node[draw,right=of a,above]{B};`, [-7.28, -6.95, 42.81, 13.9]],
    ["old-of-then-above-distance", String.raw`\node[draw](a){A};\node[draw,right of=a,above=1cm]{B};`, [-7.28, -6.95, 35.53, 42.35]],
    ["above-distance-then-old-of", String.raw`\node[draw](a){A};\node[draw,above=1cm,right of=a]{B};`, [-7.28, -6.95, 35.53, 35.4]],
    ["above-distance-then-left", String.raw`\node[draw,above=1cm,left]{A};`, [-14.57, 21.5, 0, 35.4]],
    ["of-then-above-distance", String.raw`\node[draw](a){A};\node[draw,right=1cm of a,above=1cm]{B};`, [-7.28, -6.95, 14.36, 42.35]],
    ["of-then-old-of", String.raw`\node[draw](a){A};\node[draw,right=1cm of a,right of=a]{B};`, [-7.28, -6.95, 63.98, 6.95]],
    ["old-of-then-of", String.raw`\node[draw](a){A};\node[draw,right of=a,right=of a]{B};`, [-7.28, -6.95, 78.34, 6.95]],
    // (an at after right=of A, a node on its path, distances as numbers or along a diagonal, center labels, turned and
    //  stretched coordinates, a label's angle past a turn or as a sum)
    ["at-a1", String.raw`\coordinate(a)at(2,1);\node[right=of a,above=1cm]at(1,0){B};`, [21.58, 28.65, 35.33, 42.15]], ["at-a2", String.raw`\coordinate(a)at(2,1);\node[right=of a]at(1,0){B};`, [57.11, -6.75, 70.85, 6.75]], ["at-a3", String.raw`\coordinate(a)at(2,1);\node at(1,0)[right=of a]{B};`, [85.56, 21.7, 99.31, 35.2]], ["at-a4", String.raw`\coordinate(a)at(2,1);\node[right=5mm of a]at(1,0){B};`, [42.88, -6.75, 56.63, 6.75]], ["at-a5", String.raw`\coordinate(a)at(2,1);\node[right of=a]at(1,0){B};`, [50.03, -6.75, 63.78, 6.75]], ["at-a7", String.raw`\coordinate(a)at(2,1);\node at(1,0)[right of=a]{B};`, [78.48, 21.7, 92.23, 35.2]], ["at-o5", String.raw`\coordinate(a)at(2,1);\node[right=of a](x)at(1,0){B};\node[below=of x]{C};`, [57.04, -49.1, 70.92, 6.75]],
    ["path-a8", String.raw`\coordinate(a)at(2,1);\path (0,0) node[right=of a]{B};`, [0, 0, 99.31, 35.2]], ["path-a9", String.raw`\coordinate(a)at(2,1);\path (0,0)--(4,0) node[midway,right=of a]{B};`, [0, -6.75, 113.81, 6.75]], ["path-o1", String.raw`\coordinate(a)at(2,1);\path (0,0)--(4,0) node[pos=.25,right=of a]{B};`, [0, -6.75, 113.81, 6.75]], ["path-o2", String.raw`\coordinate(a)at(2,1);\path (0,0)--(4,0) node[right=of a]{B};`, [0, 0, 113.81, 35.2]], ["path-o4", String.raw`\coordinate(a)at(2,1);\path (0,0)--node[right=of a]{B}(4,0);`, [0, -6.75, 113.81, 6.75]], ["path-o6", String.raw`\coordinate(a)at(2,1);\path (0,0)--(4,0) node[near end,right of=a]{B};`, [0, -6.75, 120.69, 6.75]],
    ["dist-d1", String.raw`[node distance=2]\node(a){A};\node[above right=of a]{B};`, [-7.08, -6.75, 61.47, 60.89]], ["dist-d2", String.raw`\node(a){A};\node[node distance=1cm,above right=of a]{B};`, [-7.08, -6.75, 41.35, 40.77]], ["dist-d3", String.raw`[node distance=1cm]\node(a){A};\node[above right=of a]{B};`, [-7.08, -6.75, 41.35, 40.77]], ["dist-d4", String.raw`[node distance=1cm and 1cm]\node(a){A};\node[above right=of a]{B};`, [-7.08, -6.75, 49.69, 49.1]], ["dist-d5", String.raw`\node(a){A};\node[above right=of a]{B};`, [-7.08, -6.75, 49.69, 49.1]], ["dist-d6", String.raw`[node distance=2 and 1]\node(a){A};\node[above right=of a]{B};`, [-7.08, -6.75, 49.69, 77.55]], ["dist-d7", String.raw`[node distance=2]\node(a){A};\node[right=of a]{B};`, [-7.08, -6.75, 78.14, 6.75]], ["dist-s10", String.raw`[x={(1cm,1cm)}]\node[above=1 and 2]{B};`, [-6.87, 85.56, 6.87, 99.06]], ["dist-s12", String.raw`[x={(1cm,1cm)}]\node[above right=1cm and 2]{B};`, [57.11, 85.56, 70.85, 99.06]], ["dist-s0", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[above left=1 and 2]{B};`, [-65.16, 57.11, -51.42, 70.6]], ["dist-s1", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[above left=1]{B};`, [-30.04, 30.38, -16.3, 43.88]], ["dist-s2", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[below right=1 and 2]{B};`, [51.42, -70.6, 65.16, -57.11]], ["dist-s3", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[left=1]{B};`, [-36.71, -6.75, -22.96, 6.75]], ["dist-s4", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[below=1]{B};`, [-6.87, -56.38, 6.87, -42.88]], ["dist-s5", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[left=1 and 2]{B};`, [-65.16, -6.75, -51.42, 6.75]], ["dist-s6", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[above=1cm and 2]{B};`, [-6.87, 57.11, 6.87, 70.6]], ["dist-s7", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[above left=1 and 2cm]{B};`, [-65.16, 28.65, -51.42, 42.15]], ["dist-s8", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[right=1cm and 2]{B};`, [57.11, -6.75, 70.85, 6.75]], ["dist-s9", String.raw`[x={(1cm,.5cm)},y={(-.2cm,1cm)}]\node[above left=1cm and 2]{B};`, [-70.85, 57.11, -57.11, 70.6]],
    ["center-l1", String.raw`\coordinate[label={[anchor=west]center:L}](a)at(0,0);`, [-6.46, -6.75, 6.46, 6.75]], ["center-l2", String.raw`[every label/.style={anchor=west}]\coordinate[label=center:L](a)at(0,0);`, [-6.46, -6.75, 6.46, 6.75]], ["center-l3", String.raw`\coordinate[label={[anchor=west]above:L}](a)at(0,0);`, [0.2, -6.75, 13.12, 6.75]], ["center-l4", String.raw`[every label/.style={anchor=west}]\node[draw,label=above:L](a)at(0,0){A};`, [-7.28, -6.95, 13.12, 13.7]], ["center-l5", String.raw`\node[draw,label={[above right]center:L}](a)at(0,0){A};`, [-7.28, -6.95, 7.28, 6.95]], ["center-l6", String.raw`\node[draw,label={[xshift=1cm]center:L}](a)at(0,0){A};`, [-7.28, -6.95, 34.91, 6.95]],
    ["coord-t1", String.raw`[rotate=90,transform shape]\coordinate(a)at(1,1);\draw(0,0)--(a);`, [-28.65, -0.2, 0.2, 28.65]], ["coord-k1", String.raw`[rotate=90,transform shape]\coordinate[xshift=1cm](a)at(1,1);\draw(0,0)--(a);`, [-28.65, -0.2, 0.2, 57.11]], ["coord-k2", String.raw`[transform shape,xscale=2]\coordinate[xshift=1cm](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 114.01, 28.65]], ["coord-k3", String.raw`[every node/.style={rotate=90}]\coordinate(a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 28.65, 28.65]], ["coord-k4", String.raw`[every node/.style={rotate=90,xshift=1cm}]\coordinate(a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 28.65, 57.11]], ["coord-k5", String.raw`\coordinate[xscale=2,xshift=1cm](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 85.56, 28.65]], ["coord-k6", String.raw`[rotate=90]\coordinate[xshift=1cm](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 0.2, 28.65]], ["coord-k7", String.raw`[rotate=90,transform shape]\coordinate(b)at(1,0);\coordinate[right=1cm of b](a);\draw(0,0)--(a);`, [-0.2, -0.2, 0.2, 57.11]], ["coord-k8", String.raw`\coordinate[rotate=90,label=right:L](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 41.57, 35.2]], ["coord-k9", String.raw`\path(0,0)--(2,0)coordinate[midway,rotate=30](a);\draw(a)--(1,1);`, [0, -0.2, 56.91, 28.65]], ["coord-k10", String.raw`\coordinate[scale=2](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 28.65, 28.65]],
    ["old-of-turned", String.raw`\coordinate(a)at(0,0);\coordinate[rotate=90,right of=a](b);\draw(a)--(b);`, [-0.2, -0.2, 0.2, 28.65]], ["old-of-before-turned", String.raw`\coordinate(a)at(0,0);\coordinate[right of=a,rotate=90](b);\draw(a)--(b);`, [-0.2, -0.2, 28.65, 0.2]], ["old-of-stretched", String.raw`\coordinate(a)at(0,0);\coordinate[yscale=2,above of=a](b);\draw(a)--(b);`, [-0.2, -0.2, 0.2, 57.11]],
    ["old-of-turned-twice", String.raw`\coordinate(a)at(0,0);\coordinate[rotate=90,right of=a,above of=a](b);\draw(a)--(b);`, [-28.65, -0.2, 0.2, 28.65]], ["old-of-turned-scope", String.raw`\coordinate(a)at(0,0);\begin{scope}[xscale=2]\coordinate[rotate=90,above of=a,xshift=5pt](b);\end{scope}\draw(a)--(b);`, [-28.65, -0.2, 0.2, 5.2]],
    ["coord-rk1", String.raw`\coordinate[rotate around={90:(1,0)}](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 57.11, 0.2]], ["coord-rk3", String.raw`\coordinate[yscale=2,yshift=1cm,rotate=90,xshift=1cm](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 28.65, 142.46]], ["coord-rk5", String.raw`\coordinate[rotate=90,shift={(1,0)}](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 28.65, 57.11]], ["coord-rk7", String.raw`[rotate=90,transform shape]\coordinate[right=1](a)at(1,1);\draw(0,0)--(a);`, [-28.65, -0.2, 0.2, 57.11]], ["coord-rk8", String.raw`[scale=2,transform shape]\coordinate[xshift=1cm](a)at(1,1);\draw(0,0)--(a);`, [-0.2, -0.2, 114.01, 57.11]],
    ["angle-g1", String.raw`\coordinate[label=+45:L](a)at(0,0);`, [0.2, 0.2, 13.12, 13.7]], ["angle-g2", String.raw`\coordinate[label=45+45:L](a)at(0,0);`, [-6.46, 0.2, 6.46, 13.7]], ["angle-g5", String.raw`\coordinate[label=2*45:L](a)at(0,0);`, [-6.46, 0.2, 6.46, 13.7]], ["angle-g9", String.raw`\coordinate[label=400:L](a)at(0,0);`, [0.2, 0.2, 13.12, 13.7]], ["angle-g13", String.raw`\coordinate[label=720:L](a)at(0,0);`, [0.2, -6.75, 13.12, 6.75]], ["angle-g17", String.raw`\coordinate[label=-225:L](a)at(0,0);`, [-13.12, 0.2, -0.2, 13.7]], ["angle-c-361", String.raw`\coordinate[label={-361:L}](a)at(0,0);`, [0.2, -6.75, 13.12, 6.75]], ["angle-c-450", String.raw`\coordinate[label={-450:L}](a)at(0,0);`, [0.2, -6.75, 13.12, 6.75]], ["angle-n-450", String.raw`\node[draw,label={-450:L}](a)at(0,0){A};`, [-7.28, -20.65, 7.28, 6.95]], ["angle-n-370", String.raw`\node[draw,label={-370:L}](a)at(0,0){A};`, [-7.28, -14.98, 20.4, 6.95]], ["angle-c540", String.raw`\coordinate[label={540:L}](a)at(0,0);`, [-13.12, -6.75, -0.2, 6.75]], ["angle-c585", String.raw`\coordinate[label={585:L}](a)at(0,0);`, [-13.12, -13.7, -0.2, -0.2]], ["angle-c630", String.raw`\coordinate[label={630:L}](a)at(0,0);`, [-6.46, -13.7, 6.46, -0.2]], ["angle-c810", String.raw`\coordinate[label={810:L}](a)at(0,0);`, [0.2, -6.75, 13.12, 6.75]], ["angle-n810", String.raw`\node[draw,label={810:L}](a)at(0,0){A};`, [-7.28, -6.95, 7.28, 20.65]], ["angle-n585", String.raw`\node[draw,label={585:L}](a)at(0,0){A};`, [-20.07, -20.65, 7.28, 6.95]], ["angle-c-30*3", String.raw`\coordinate[label={-30*3:L}](a)at(0,0);`, [-6.46, -13.7, 6.46, -0.2]], ["angle-n(45)", String.raw`\node[draw,label={(45):L}](a)at(0,0){A};`, [-7.28, -6.95, 20.07, 20.65]], ["angle-csin(30)*90", String.raw`\coordinate[label={sin(30)*90:L}](a)at(0,0);`, [0.2, 0.2, 13.12, 13.7]], ["angle-nsin(30)*90", String.raw`\node[draw,label={sin(30)*90:L}](a)at(0,0){A};`, [-7.28, -6.95, 20.07, 20.65]],
  ]) { let got; try { got = boxOf(draw(b)); } catch (e) { got = e.why; } check("box-" + n, Array.isArray(got) && same(got, want), got); }
  // ---- a side's distance with the positioning library and without it: [source, box and centre with it, the same without
  //  it], pdflatex's (TikZ 3.1.11a). N: minimum width=40pt,minimum height=20pt
  for (const [src, ...want] of [
    ["\\node[draw,scale=2,above=10pt,N] (n) {};", [-40.2, 10.2, 40.2, 50.6, 0.0, 30.4], [-40.2, 20.2, 40.2, 60.6, 0.0, 40.4]],
    ["\\node[draw,above right=10pt,rotate=30,N] (n) {};", [-3.06, 7.14, 41.99, 44.86, 19.46, 26.0], [-0.13, 10.07, 44.91, 47.79, 22.39, 28.93]],
    ["\\node[draw,above right=10pt,scale=2,N] (n) {};", [7.27, 7.27, 87.67, 47.67, 47.47, 27.47], [10.2, 10.2, 90.6, 50.6, 50.4, 30.4]],
    ["\\node[draw,rotate=30,above=10pt,N] (n) {};", [-27.62, -0.03, 17.42, 37.69, -5.1, 18.83], [-32.62, -1.37, 12.42, 36.35, -10.1, 17.49]],
    ["\\node[draw,above=1,N] (n) {};", [-20.2, 28.45, 20.2, 48.85, 0.0, 38.65], [-20.2, 1.0, 20.2, 21.4, 0.0, 11.2]],
    ["\\node[draw,above=10pt,left=10pt,N] (n) {};", [-50.4, -10.2, -10.0, 10.2, -30.2, 0.0], [-50.4, -0.2, -10.0, 20.2, -30.2, 10.0]],
    ["\\node[draw,above=10pt,above=0pt,N] (n) {};", [-20.2, 0.0, 20.2, 20.4, 0.0, 10.2], [-20.2, 10.0, 20.2, 30.4, 0.0, 20.2]],
    ["\\node[draw,above=10pt,left=0pt,N] (n) {};", [-40.4, -10.2, 0.0, 10.2, -20.2, 0.0], [-40.4, -0.2, 0.0, 20.2, -20.2, 10.0]],
    ["\\begin{scope}[rotate=30,transform shape]\\node[draw,below left=10pt,N] (n) {};\\end{scope}", [-37.5, -47.45, 7.54, -9.73, -14.98, -28.59], [-38.57, -51.45, 6.47, -13.73, -16.05, -32.59]],
    ["\\begin{scope}[scale=2,transform shape]\\node[draw,above=1,N] (n) {};\\end{scope}", [-40.2, 57.11, 40.2, 97.51, 0.0, 77.31], [-40.2, 2.2, 40.2, 42.6, 0.0, 22.4]],
    ["\\node[draw,xscale=2,rotate=20,below left=10pt,N] (n) {};", [-82.69, -40.0, 6.57, -7.13, -38.06, -23.56], [-87.57, -45.75, 1.69, -12.87, -42.94, -29.31]],
    ["\\path[above=10pt] (0,0) node[draw,N] (n) {};", [-20.2, 0.0, 20.2, 20.4, 0.0, 10.2], [-20.2, 10.0, 20.2, 30.4, 0.0, 20.2]],
  ]) want.forEach((w, k) => {
    const loads = new Set(k ? ["pkg:tikz"] : ["pkg:tikz", "lib:positioning"]), pic = (s) => draw(s, { label, loads });
    const s = src.replace(/N([,\]])/g, "minimum width=40pt,minimum height=20pt$1"), got = [...boxOf(pic(s)), ...lastPoints(pic(s + " \\draw (n.center) -- (500pt,500pt);"))[0]];
    check("side-distance-" + (k ? "no-" : "") + "library " + src, w.every((v, q) => near(v, got[q], 0.03)), [got, w]);
  });
  // (without arrows.meta the default tip and | add nothing to the box, and ->>'s heads are 1.82 pt apart: the document says)
  {
    const doc = (lib, b) => new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}` + lib + String.raw`\begin{document}\begin{tikzpicture}` + b + String.raw`\end{tikzpicture}\end{document}`, { cold: true }).chunks.join("");
    const gap = (h) => +(/translate\(-([\d.]+) 0\)/.exec(h)?.[1] ?? 0), two = String.raw`\draw[->>] (0,0)--(1,0);`;
    for (const [n, b, want] of [
      ["default", String.raw`\draw[->>] (0,0)--(1,0);`, [-0.2, -0.2, 28.65, 0.2]],
      ["bar", String.raw`\draw[|->] (0,0)--(1,0);`, [-0.2, -0.2, 28.65, 0.2]],
      ["thick", String.raw`\draw[line width=1.6pt,<->] (0,0)--(1,0);`, [-0.8, -0.8, 29.25, 0.8]],
    ]) { const got = boxOf(doc(String.raw`\usetikzlibrary{calc,positioning}`, b)); check("no-arrows-meta-" + n, same(got, want), got); }
    // (above=1cm and the like without the positioning library: a shift, a number in it pt)
    for (const [n, b, want] of [
      ["above-1", String.raw`\draw(0,0)--(1,0)node[draw,above=1]{A};`, [-0.2, -0.2, 35.74, 14.9]],
      ["above-right-1cm", String.raw`\draw(0,0)--(1,0)node[draw,above right=1cm]{A};`, [-0.2, -0.2, 71.47, 42.35]],
      ["scope", String.raw`\begin{scope}[above=1cm]\node[draw]{A};\draw(0,0)--(1,0);\end{scope}`, [-7.28, 28.25, 28.65, 42.35]],
      ["scope-1", String.raw`\begin{scope}[above=1]\node[draw]{A};\draw(0,0)--(1,0);\end{scope}`, [-7.28, 0.8, 28.65, 14.9]],
      ["scope-scaled", String.raw`\begin{scope}[scale=2,above=1cm]\node[draw]{A};\draw(0,0)--(1,0);\end{scope}`, [-7.28, 56.71, 57.11, 70.8]],
      ["path", String.raw`\draw[above=1cm](0,0)--(1,0)node[draw]{A};`, [-0.2, 28.25, 35.74, 42.35]],
      ["twice", String.raw`\node[draw,above=1cm,above=1cm]{A};`, [-7.28, 56.91, 7.28, 70.8]],
      ["above-then-right", String.raw`\node[draw,above=1cm,right=1cm]{A};`, [28.45, 21.5, 43.02, 35.4]],
      ["transform-shape", String.raw`[scale=2,transform shape]\node[draw,scale=2,above=1]{A};`, [-28.53, 4.6, 28.53, 59]],
      ["label", String.raw`\node[draw,label={[above=1]right:R}]{A};`, [-7.28, -6.95, 14.3, 14.7]],
      ["label-scaled", String.raw`\node[draw,label={[scale=2,above=1cm]right:R}]{A};`, [-7.28, -6.95, 21.31, 84.3]],
      ["x-vector", String.raw`[x={(1cm,1cm)}]\node[draw,right=1]{B};`, [1, -6.95, 15.15, 6.95]],
    ]) { const got = boxOf(doc(String.raw`\usetikzlibrary{calc}`, b)); check("no-positioning-" + n, same(got, want), got); }
    // (what loads arrows.meta, "m", and positioning, "p": its box's bottom and top)
    for (const [l, want] of [
      ["", ""], ["\\usetikzlibrary" + "[arrows.meta]", "m"], ["\\usepgflibrary" + "{arrows.meta}", "m"], ["\\usepgflibrary" + "[arrows.meta]", "m"], ["\\usetikzlibrary" + "[calc,\n positioning]", "p"],
      ...Object.entries({ calc: "", arrows: "", quotes: "", "ext.arrows": "m", cd: "m", nef: "m", quantikz: "mp", quantikz2: "mp", "zx-calculus": "mp", chains: "p", "calc,cd, positioning": "mp" }).map(([k, w]) => ["\\usetikzlibrary" + "{" + k + "}", w]),
      ...Object.entries({ pgfplots: "", forest: "", "tikz-cd": "m", circuitikz: "m", quantikz: "mp", yquant: "m", "tikz-feynman": "mp", "zx-calculus": "mp", "tkz-euclide": "mp", "tkz-base": "mp", "tkz-fct": "mp", chemfig: "m", "tikz-network": "mp",
        "dynkin-diagrams": "m", witharrows: "m", causets: "m", kinematikz: "mp", "tikz-trackschematic": "m", "tikz-imagelabels": "mp", pgfgantt: "p", "tikz-dependency": "p", quiver: "m", scratch3: "m", istgame: "mp", "rank-2-roots": "mp", todonotes: "p", worldflags: "p" }).map(([k, w]) => ["\\usepackage" + "{" + k + "}", w]),
    ]) {
      const bx = boxOf(doc(l, String.raw`\coordinate[above=1](a);\draw[->] (0,0)--(1,0);\draw (0,0)--(a);`)), got = (bx[1] < -1 ? "m" : "") + (bx[3] > 20 ? "p" : "");
      check("loads-" + (l.replace(/\s+/g, " ") || "nothing"), got === want, bx);
    }
    const gaps = ["", String.raw`\usetikzlibrary{calc, arrows.meta}`, String.raw`\usetikzlibrary{cd}`, String.raw`\usepackage{tikz-cd}`].map((l) => gap(doc(l, two)));
    check("arrows-meta-of-the-document", gaps.join() === "1.82,2.48,2.48,2.48", gaps);
  }
  // (a tip turned round: its wide end at the line's end, the line stopping at its point; bars as they are)
  {
    const h = draw(String.raw`\draw[>->] (0,0)--(3,0);`), line = /<path d="M(\S+),\S+L(\S+),/.exec(h)?.slice(1).map(Number);
    check("reversed-line-stops", Math.abs(line[0] - 2.28) < 0.02 && Math.abs(line[1] - 85.16) < 0.02, line);
// (and where the line stops before or inside a tip that shows it, in the line's coordinates, as pdflatex draws it)
    for (const [n, tip, w, a, want] of [
      ["Stealth", "Stealth", 0.4, ">-<", [4.13, 52.78]], ["Stealth-wide", "Stealth", 1.2, ">-<", [6.39, 50.51]], ["Stealth-forward", "Stealth", 0.4, "->>>", [0, 53.83]], ["Stealth-both", "Stealth", 1.2, "<<->>", [5.18, 51.73]],
      ["Latex", "Latex", 0.4, ">-<", [3.78, 53.13]], ["Latex-wide", "Latex", 1.2, ">->", [5.33, 49.11]], ["Latex-both", "Latex", 0.4, "<<->>", [4.6, 52.31]],
      ["Triangle", "Triangle", 0.4, ">-<", [3.09, 53.82]], ["Triangle-wide", "Triangle", 1.2, "<<->>", [5.78, 51.13]], ["to", "to", 0.4, ">-<", [1.36, 55.55]], ["to-wide", "to", 1.2, "<->", [0.96, 55.95]],
      ["default", ">", 0.4, ">-<", [2.08, 54.83]], ["default-wide", ">", 1.2, "<->", [1.2, 55.71]], ["stealth", "stealth", 1.2, ">-<", [1.92, 54.99]], ["stealth-forward", "stealth", 0.4, "<->", [2, 54.91]],
      ["latex", "latex", 0.4, ">-<", [0.4, 56.51]], ["latex-forward", "latex", 1.2, "<->", [5.76, 51.15]],
    ]) {
      const b = String.raw`\draw[${tip === ">" ? "" : ">=" + tip + ","}fill opacity=0,line width=${w}pt,${a}](0,0)--(2,0);`, [x0, x1] = /<path d="M(\S+),\S+L(\S+),/.exec(draw(b)).slice(1).map(Number), bx = boxOf(draw(b));
      check("shaft-" + n, Math.abs(x0 + bx[0] - want[0]) < 0.03 && Math.abs(x1 + bx[0] - want[1]) < 0.03, [x0 + bx[0], x1 + bx[0]]);
    }
    // (see-through heads as pdflatex paints them: their wide end, point and half width, in pt behind the line's end; the
    //  line, and an outline of its width where there is one, reach into them)
    for (const [tip, w, a, line, want] of [
      ["Latex", 0.4, "->", 4.6, [4.6, 0.82, 1.45]], ["Latex", 1.6, "->", 9.4, [9.4, 3.3, 2.43]], ["Stealth", 0.4, "->", 3.08, [4.15, 0.57, 1.35]], ["Stealth", 1.6, "->", 6.23, [7.62, 2.28, 2.03]], ["Triangle", 0.4, "->", 3.49, [3.38, 0.4, 1.77]], ["Triangle", 1.6, "->", 6.93, [6.53, 1.6, 3.03]],
      ["latex", 0.4, "->", 3.6, [4, 0, 1.5]], ["latex", 1.6, "->", 6.84, [7.6, 0, 2.85]], ["stealth", 0.4, "->", 2, [3.2, 0, 1.6]], ["stealth", 1.6, "->", 3.8, [6.08, 0, 3.04]],
      ["Latex", 0.4, "-<", 3.78, [0.2, 3.97, 1.45]], ["Stealth", 0.4, "-<", 4.13, [0.65, 4.23, 1.35]], ["Triangle", 0.4, "-<", 3.09, [0.2, 3.19, 1.77]], ["latex", 0.4, "-<", 0.4, [0, 4, 1.5]], ["stealth", 0.4, "-<", 1.2, [0, 3.2, 1.6]],
    ]) for (const see of ["opacity=.5", "fill opacity=.5"]) {
      const h = draw(String.raw`\draw[>=${tip},${see},line width=${w}pt,${a}](0,0)--(100pt,0);`), end = +/<path d="M\S+,\S+L(\S+),/.exec(h)[1], tag = /<marker[^>]*>(<path [^>]*>)/.exec(h)[1];
      const p = [.../ d="([^"]*)"/.exec(tag)[1].matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [-m[1], +m[2]]), half = Math.max(...p.map((q) => q[1])), wide = p.find((q) => q[1] === half)[0], got = [wide, p[0][0], half];
      const x0 = end + boxOf(h)[0], outlined = /^[A-Z]/.test(tip), whole = / opacity="0.5"/.test(tag);
      const reach = Math.min(a === "->" ? wide : p[0][0], 99) + (outlined ? w / 2 : 0) + 0.01;
      check("head-" + [tip, w, a, see].join("-"), got.every((v, k) => Math.abs(v - want[k]) < 0.02) && Math.abs(100 - x0 - line) < 0.03 && (tip === "stealth" && a === "-<" ? true : 100 - x0 <= reach) && whole === (outlined && see === "opacity=.5") && !/transform/.test(tag), [got, 100 - x0, tag]);
    }
    // (every tip and where its line stops, as pdflatex draws them, without arrows.meta and with it: the line's end, the tip's
    //  wide end, its point and its half width, in pt behind the path's end)
    for (const [lib, tip, rows] of [
      ["", "", [[0.2, 0.33, 1.35, 0.08, 1.36], [0.4, 0.46, 1.66, 0.16, 1.6], [1.2, 0.96, 2.88, 0.48, 2.56]]], ["", "stealth", [[0.2, 1.7, 2.72, 0, 1.36], [0.4, 2, 3.2, 0, 1.6], [1.2, 3.2, 5.12, 0, 2.56]]],
      ["", "latex", [[0.2, 3.06, 3.4, 0, 1.27], [0.4, 3.6, 4, 0, 1.5], [1.2, 5.76, 6.4, 0, 2.4]]], ["", "|", [[0.2, 0.15, 0.1, 0.1, 2.3], [0.4, 0.3, 0.2, 0.2, 2.6], [1.2, 0.9, 0.6, 0.6, 3.8]]],
      ["m", "", [[0.2, 0.2, 1.94, 0.1, 2.04], [0.4, 0.4, 2.28, 0.2, 2.4], [1.2, 1.2, 3.64, 0.6, 3.85]]], ["m", "Stealth", [[0.2, 2.55, 3.58, 0.28, 1.24], [0.4, 3.08, 4.15, 0.57, 1.35], [1.2, 5.18, 6.46, 1.71, 1.8]]],
      ["m", "Latex", [[0.2, 3.8, 3.8, 0.41, 1.29], [0.4, 4.6, 4.6, 0.82, 1.45], [1.2, 7.8, 7.8, 2.47, 2.11]]], ["m", "Triangle", [[0.2, 2.92, 2.87, 0.21, 1.56], [0.4, 3.49, 3.39, 0.4, 1.77], [1.2, 5.78, 5.48, 1.2, 2.61]]], ["m", "|", [[0.2, 0.15, 0.1, 0.1, 1.8], [0.4, 0.3, 0.2, 0.2, 2.1], [1.2, 0.9, 0.6, 0.6, 3.3]]],
    ]) for (const [w, ...want] of rows) {
      const h = new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}${lib && "\\usetikzlibrary{arrows.meta}"}\begin{document}\begin{tikzpicture}\draw[${tip && ">=" + tip + ","}->,line width=${w}pt] (0,0)--(100pt,0);\end{tikzpicture}\end{document}`, { cold: true }).chunks.join(""), tag = /<marker[^>]*>(<path [^>]*>)/.exec(h)[1];
      const [, by, l] = /refX="(\S+)"[^]*<path d="M\S+L(\S+),\S+" fill="none" stroke="rgb/.exec(h).map(Number), e = 100 - l - boxOf(h)[0], q = [.../ d="([^"]*)"/.exec(tag)[1].matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [-m[1], +m[2]]), half = Math.max(...q.map((x) => x[1]));
      const g = [e, q.find((x) => x[1] === half)[0], Math.min(...q.map((x) => x[0])), half];
      check("tip " + [lib, tip, w].join(" "), Math.abs(e + by) < 0.011 && g.every((v, k) => Math.abs(v - want[k]) < 0.03), [g, want]);
    }
    // (opaque turned heads at thin and thick lines, as pdflatex paints them: their wide end, point and half width, as above)
    for (const [tip, w, want] of [["Stealth", 0.2, [0.32, 3.62, 1.24]], ["Stealth", 1.2, [1.94, 6.69, 1.8]], ["Latex", 0.2, [0.1, 3.49, 1.29]], ["stealth", 0.2, [0, 2.72, 1.36]], ["latex", 0.2, [0, 3.4, 1.27]],
      ["", 0.2, [0.1, 1.94, 2.04]], ["", 1.2, [0.6, 3.64, 3.85]], ["to", 0.2, [0.08, 1.35, 1.36]], ["to", 1.2, [0.48, 2.88, 2.56]]]) {
      const tag = /<marker[^>]*>(<path [^>]*>)/.exec(draw(String.raw`\draw[${tip && ">=" + tip + ","}>-,line width=${w}pt](0,0)--(2,0);`))[1];
      const p = [.../ d="([^"]*)"/.exec(tag)[1].matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((q) => [-q[1], +q[2]]), half = Math.max(...p.map((q) => q[1]));
      const g = [p.find((q) => q[1] === half)[0], Math.max(...p.map((q) => q[0])), half];
      check("reversed-head-" + tip + w, g.every((v, k) => Math.abs(v - want[k]) < 0.03), [g, tag]);
    }
    // (a curve whose first control point is its start, its last one its end, both: as pdflatex shortens them)
    for (const [o, c, want] of [[">-", "(0,0) and (1,1)", [2.92, 2.92, 28.45, 28.45, 28.45, 28.45, 56.91, 0]], ["-<", "(1,1) and (2,0)", [0, 0, 28.45, 28.45, 56.91, 0, 53.99, 2.92]], [">-", "(0,0) and (0,0)", [4.13, 0, 56.91, 0, 0, 0, 56.91, 0]],
      [">-<", "(0,0) and (2,0)", [4.13, 0, 56.91, 0, 56.91, 0, 52.78, 0]], ["->", "(0,0) and (1,1)", [0, 0, 0, 0, 28.45, 28.45, 54.73, 2.18]]]) {
      const hc = draw(String.raw`\draw[>=Stealth,${o}] (0,0) .. controls ${c} .. (2,0);`), bx = boxOf(hc), n = /<path d="(M[^"]*)"/.exec(hc.slice(hc.indexOf("</defs>") + 1))[1].match(/-?[\d.]+/g).map(Number).map((v, k) => (k % 2 ? bx[3] - v : v + bx[0]));
      check("reversed-curve " + o + c, n.length === 8 && n.every((v, k) => Math.abs(v - want[k]) < 0.03), n);
    }
    // (a path that clips with a tip clips where it is written; a plot's tip is on its last piece alone, not the plot again)
    const cl = draw(String.raw`\path[clip,draw,->,>=latex] (0,0)--(20pt,0)--(20pt,20pt);`); check("clip-with-a-tip", /<clipPath[^>]*><path d="M0.2,20.2L20.2,20.2L20.2,0.2"/.test(cl), cl);
    const plot = (a) => draw(String.raw`\draw[${a}domain=0:300,samples=600,smooth] plot (\x/100,{sin(\x)});`).length; check("tip-on-a-plot-is-small", plot("->,") - plot("") < 1200, [plot("->,"), plot("")]);
    // (a tip turned round by name, or as the default tip, is the short form's; twice is not at all: the same pages by pdflatex)
    for (const [a, b] of [["-{Stealth[reversed]}", ">=Stealth,-<"], ["{Latex[reversed]}-", ">=Latex,>-"], ["{Triangle[reversed]}-{Triangle[reversed]}", ">=Triangle,>-<"], ["-{ Latex [ reversed ] }", ">=Latex,-<"], ["arrows={-{Latex[reversed]}}", ">=Latex,-<"], ["-{latex[reversed]}", ">=latex,-<"],
      [">={Stealth[reversed]},->", ">=Stealth,-<"], [">={Stealth[reversed]},-<", ">=Stealth,->"], [">={Latex[reversed]},<<->>", ">=Latex,>>-<<"], ["-{Stealth[reversed,reversed]}", ">=Stealth,->"]]) {
      const [x, y] = [a, b].map((o) => draw(String.raw`\draw[line width=1.2pt,` + o + "] (0,0) .. controls (1,1) and (2,1) .. (3,0);").replace(/tk\d+/g, "T")); check("reversed-by-name " + a, x === y && x.includes("<marker"), [x, y]);
    }
    // (on a curve or a short line the end alone is moved back along its direction, turned or see-through: how far at each end, in pt,
    //  as pdflatex's operators have it)
    const C = " (0,0) .. controls (1,1) and (2,1) .. (3,0);", ends = (o, path) => { const h = draw(String.raw`\draw[line width=1.2pt,` + o + "]" + path).replace(/<marker[^]*?<\/marker>/g, ""), n = / d="(M[^"]*)"/.exec(h)[1].match(/-?[\d.]+/g).map(Number); return n; };
    for (const [o, path, from, to] of [[">=stealth,>-<", C, 1.36, 1.36], [">=latex,>-<", C, 0.45, 0.45], [">=Stealth,>-<", C, 4.52, 4.52], [">=Latex,-<", C, 0, 3.77], [">=Triangle,>-", C, 3.24, 0], [">=stealth,opacity=.5,->", C, 0, 2.26]]) {
      const n = ends(o, path), b = ends("-", path), dx = n[2] - b[2], dy = n[3] - b[3], d = n.map((x, i) => x - b[i] - (i % 2 ? dy : dx));
      check("curve-end " + o, [from, -from, 0, 0, 0, 0, -to, -to].every((x, i) => Math.abs(x - d[i]) < 0.03), d);
    }
    { const n = ends(">=latex,-<", " (0,0)--(0.15,0);"); check("short-end", Math.abs(n[2] - n[0] - 4.268 + 0.64) < 0.03, n); }
    const src = String.raw`\draw[->>>] (0,0)--(3,0);`, three = [...(named(src) ? "" : draw(src)).matchAll(/translate\(-([\d.]+) 0\)/g)].map((m) => m[1]);
    check("tripled-gaps", three.join() === "4.96,2.48", three);
  }
  // (the tips' own lines: up at a last segment of no length, down at its start when both ends have one)
  {
    const tips = (b) => tipsOf(page("", b)).map((t) => (t.to[0] ? "along" : t.to[1] > 0 ? "up" : "down")).join(" ");
    const got = [String.raw`\draw[<->] (0,0)--(1,0) (2,0)--(2,0);`, String.raw`\draw[<-] (0,0)--(0,0);`, String.raw`\draw[<->] (0,0)--(0,0)--(0,0);`, String.raw`\draw[<->] (0,0)--(1,0)--(1,0);`, String.raw`\draw[->] (0,0)--(1,0);`].map(tips);
    check("no-length-tips-direction", got.join() === "down up,up,up up,along up,along", got);
  }
  // (a node's text is as see-through as a filling, or as text opacity says, whichever is written first; its label only as what
  //  is around the node says)
  {
    const text = (b) => [...page("", b).matchAll(/class="tikz-n"[^>]*color:[^;"]*(?:;opacity:([\d.]+))?"/g)].map((m) => m[1] ?? "1").join(" ");
    for (const [n, b, want] of [
      ["every-path", String.raw`[every path/.style={opacity=0}]\node[draw]{A};`, "0"], ["node", String.raw`\node[opacity=.5]{A};\node{B};`, "0.5 1"], ["fill", String.raw`\node[fill opacity=.2]{A};`, "0.2"], ["draw", String.raw`\node[draw opacity=.2,draw]{A};`, "1"], ["text-then", String.raw`\node[text opacity=.7,opacity=.5]{A};`, "0.7"], ["then-text", String.raw`\node[opacity=.5,text opacity=.7]{A};`, "0.7"],
      ["scope", String.raw`\begin{scope}[text opacity=.7]\node[opacity=.5]{A};\node{B};\end{scope}\node{C};`, "0.7 0.7 1"], ["path", String.raw`\draw[opacity=.5] (0,0)--(1,0) node{A} node[opacity=1]{B};`, "0.5 1"], ["label", String.raw`\node[opacity=.5,label=above:L]{A};`, "0.5 1"], ["label-in-path", String.raw`\path[opacity=.5] (0,0) node[label=above:L]{A};`, "0.5 0.5"], ["label-own", String.raw`\node[opacity=.5,label={[opacity=1]above:L}]{A};`, "0.5 1"], ["label-text", String.raw`\node[text opacity=.5,label=above:L]{A};`, "0.5 1"],
    ]) { const got = text(b); check("text-opacity-" + n, got === want, got); }
  }
  // (a node's own opacities aren't its label's box's)
  { const bx = [...page("", String.raw`\node[draw,draw opacity=0,label={[draw]above:L}]{A};`).matchAll(/<path [^>]*stroke="rgb[^>]*>/g)].map((m) => /stroke-opacity="([^"]*)"/.exec(m[0])?.[1] ?? "1"); check("label-border-opacity", bx.join() === "0,1", bx); }
  // (the opacity is still there in what the page shows, after its last pass)
  { const h = safePreviewHtml(page("", String.raw`[every path/.style={opacity=0}]\node[draw]{A};\node[text opacity=.25]{B};`)); check("text-opacity-shown", /;opacity:0"/.test(h) && /;opacity:0?\.25"/.test(h), h.slice(0, 600)); }
  // (>> without arrows.meta: its heads 1.82 pt apart at 0.4 pt, 2.59 at 0.8, 2.48 and 3.36 with it, however it is loaded)
  {
    const doc = (pre, o) => new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}` + pre + String.raw`\begin{document}\begin{tikzpicture}\draw[` + o + String.raw`] (0,0)--(1,0);\end{tikzpicture}\end{document}`, { cold: true }).chunks.join("");
    const gap = (h) => +/<marker .*?translate\(-([\d.]+) 0\)/s.exec(h)?.[1];
    for (const [n, pre, want] of [["none", "", "1.82 2.59"], ["others", String.raw`\usetikzlibrary{calc,positioning}`, "1.82 2.59"], ["tikz", String.raw`\usetikzlibrary{calc, arrows.meta}`, "2.48 3.36"], ["pgf", String.raw`\usepgflibrary{arrows.meta}`, "2.48 3.36"], ["cd", String.raw`\usetikzlibrary[cd]`, "2.48 3.36"], ["tikz-cd", String.raw`\usepackage{tikz-cd}`, "2.48 3.36"],
      ...["quiver", "istgame", "scratch3", "milsymb", "tikz-decofonts", "rank-2-roots"].map((p) => [p, "\\usepackage{" + p + "}", "2.48 3.36"]), ["todonotes", String.raw`\usepackage{todonotes}`, "1.82 2.59"]]) {
      const got = gap(doc(pre, "->>")) + " " + gap(doc(pre, "->>,thick")); check("tip-gap-loaded-" + n, got === want, got);
    }
    // (| widens the box only with arrows.meta)
    const box = (pre) => /data-box="([^"]*)"/.exec(doc(pre, "|-|"))?.[1].split(" ").map((x) => Math.abs(+x).toFixed(1)).slice(1).join(" "), bars = [box(""), box("\\usetikzlibrary" + "{arrows.meta}")];
    check("bar-box-loaded", bars[0]?.startsWith("0.2 ") && bars[0].endsWith(" 0.2") && bars[1] !== undefined && !bars[1].startsWith("0.2 "), bars);
  }
  { const h = page("", String.raw`\draw[<->] (0,0) -- (1,0) (2,0) -- (3,0);`), m = tipsOf(h).map((t) => t.at.concat(t.to).map((v) => +v.toFixed(2)).join(" ")).join(); check("tips-on-the-last-part", m === "56.91 0 -1 0,85.36 0 1 0", m); }
  // (#16390: + is from the last point that wasn't a +, a move's too, and from the origin at a path's start; #16396: a
  //  coordinate named on a path)
  for (const [n, b, want] of [
    ["move", String.raw`\draw (0,0) +(1,0) -- +(0,1);`, "M0.2,28.65M28.65,28.65L0.2,0.2"], ["two-moves", String.raw`\draw (0,0) +(1,0) +(2,0) -- +(0,1);`, "M0.2,28.65M28.65,28.65M57.11,28.65L0.2,0.2"], ["double-move", String.raw`\draw (0,0) ++(1,0) -- +(0,1) -- +(1,1);`, "M0.2,28.65M28.65,28.65L28.65,0.2L57.11,0.2"],
    ["first", String.raw`\draw +(1,0) -- +(0,1);`, "M28.65,28.65L0.2,0.2"], ["line", String.raw`\draw (0,0) -- +(1,0) -- +(0,1);`, "M0.2,28.65L28.65,28.65L0.2,0.2"],
    ["after-rectangle", String.raw`\draw (0,0) +(1,0) rectangle +(2,1) -- +(0,1);`, "M0.2,28.65M28.65,28.65M28.65,28.65L28.65,0.2L57.11,0.2L57.11,28.65ZM57.11,0.2L0.2,0.2"], ["first-control", String.raw`\draw (0,0) -- +(1,0) .. controls +(0,1) and +(0,1) .. +(2,0);`, "M0.2,28.65L28.65,28.65C28.65,0.2 57.11,0.2 57.11,28.65"],
    ["after-grid", String.raw`\draw (0,0) -- +(1,0) grid +(1,1) -- +(0,1);`, "ends L0.2,0.2"],
    ["after-circle", String.raw`\draw (0,0) +(1,0) circle (1pt) -- +(0,1);`, "ends M28.65,28.65L0.2,0.2"],
    ["coordinate-on-a-path", String.raw`\draw (0,0) -- (1,1) coordinate (A);\draw (A) -- (1,0);`, "M0.2,28.65L28.65,0.2 M28.65,0.2L28.65,28.65"],
  ]) { const got = [...page("", b).matchAll(/<path d="([^"]*)"/g)].map((m) => m[1]).join(" "); check("relative-" + n, want.startsWith("ends ") ? got.endsWith(want.slice(5)) : got === want, got); }
  // (#18055: a style set in a \foreach pass, a scope or a path's options ends with it)
  const foo = S("foo/.style={}"), app = "foo/.append style={xshift=1cm}", sq = String.raw`\draw[foo] (0,0) rectangle (1,1);`, after = String.raw`\draw[foo] (0,0) -- (0,2);`;
  for (const [n, b, want] of [["foreach", String.raw`\foreach \x in {1,2}{` + S(app) + sq + "}", "28.86x28.85"], ["foreach-then", String.raw`\foreach \x in {1,2}{` + S(app) + sq + "}" + after, "57.31x57.31"], ["scope", String.raw`\begin{scope}[` + app + "]" + sq + String.raw`\end{scope}` + after, "57.31x57.31"], ["path", String.raw`\draw[` + app + ",foo] (0,0) rectangle (1,1);" + after, "57.31x57.31"], ["picture", S(app) + sq + after, "28.86x57.31"]]) { const got = size(page(foo, b)); check("style-ends-with-" + n, got === want, got); }
}

// ---- arrow tips as pdflatex paints them (tip-vectors.json, read off its PDF): the picture's box, where the line itself starts,
// turns and ends, and each tip's outline and that outline's width, on thin, thick, short, rounded, clipping and curved paths
// and ones with no length
section("tip-vectors", () => {
  for (const [lib, b, box, [[, width, line], ...tips]] of JSON.parse(readFileSync(new URL("./tip-vectors.json", import.meta.url), "utf8")).rows) {
    const h = new Engine().update(String.raw`\documentclass{article}\usepackage{tikz}${lib ? "\\usetikzlibrary{arrows.meta}" : ""}\begin{document}\begin{tikzpicture}${b}\end{tikzpicture}\end{document}`, { cold: true }).chunks.join("");
    const bad = [], got = /class="tikz"/.test(h) ? paintedOf(h) : null, pts = (p) => p.flatMap((s) => s.slice(1)).flat(), near = (x, y, by) => x.length === y.length && x.every((v, k) => Math.abs(v - y[k]) < by);
    if (!got) { check("tip-vector " + lib + b, false, "not drawn"); continue; }
    if (!near(got.box, box, 0.02)) bad.push(["box", got.box, box]);
    if (got.lines.length !== 1 || Math.abs(got.lines[0].w - width) > 0.011 || !near(pts(got.lines[0].p), pts(pathOf(line)), 0.03)) bad.push(["line", got.lines, line]);
    const left = got.tips.flatMap((t) => t.heads);
    if (left.length !== tips.length) bad.push(["tips", left.length, tips.length]);
    for (const [how, w, d] of tips) { const k = left.findIndex((t) => (how === "f" || Math.abs(t.w - w) < 0.02) && apart(t.p, pathOf(d), how !== "") < 0.05); if (k < 0) bad.push(["tip", w, d]); else left.splice(k, 1); }
    check("tip-vector " + lib + b, !bad.length, bad);
  }
});

// ---- where a node's lines start, as align= says: pdflatex's, in pt right of the long line's start (the short one's first)
section("align", () => {
  for (const [a, want] of [["left", 0], ["flush left", 0], ["right", 33.61], ["flush right", 33.61], ["center", 16.81]]) {
    const x = [...draw(String.raw`\node[draw,align=${a}] at (0,0) {A\\WWWW};`).matchAll(/<span style="position:absolute;left:([-\d.]+)pt/g)].map((m) => +m[1]);
    check("align-" + a, x.length === 2 && Math.abs(x[0] - x[1] - want) < 0.05, x);
  }
});

const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}: ${failed.join(", ")}` : `ok: TikZ in the LaTeX preview, ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
