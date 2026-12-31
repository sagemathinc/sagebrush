// ci: web-browser/board-unit.2 order=40 runner=bun
// A board as an SVG file without a browser (svg.ts, `sagebrush board render
// --svg`): every example board's pages render, the same bytes each time
// (their hashes below: a change meant to change the look updates them);
// no measured note's text overflows its box; and test-xss's hostile boards
// (markup, scripts, javascript: links and CSS in every text, color, size
// and id) give well-formed XML of only the expected elements and
// attributes, every value a number, a color or a path, the hostile text
// shown as text.
//   bun web/board/test-svg.mjs        (UPDATE=1: print the hashes)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { cleanDoc, pageCount } from "./doc.ts";
import { boardSvg, cutNotes } from "./svg.ts";
import { texSvg } from "../../src/board-math.ts";
// (the example boards are the corpus's, examples/board/<slug>/: file name -> path)
import { boardFiles } from "../examples/boards.ts";
const EXAMPLES = new Map(boardFiles());

const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const here = new URL(".", import.meta.url).pathname;

// ---- XML: well formed, and only what the renderer writes --------------------
const ELEMENTS = new Set(["svg", "title", "defs", "clipPath", "rect", "g", "text", "tspan", "path", "polygon"]);
const NUM = /^-?(\d+(\.\d+)?|\.\d+)$/;
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\))$/i;
const ATTRS = {
  xmlns: (v) => v === "http://www.w3.org/2000/svg", width: NUM, height: NUM, x: NUM, y: NUM, rx: NUM, ry: NUM, "font-size": NUM,
  viewBox: /^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/, "font-family": /^[A-Za-z ,-]+$/, fill: COLOR, stroke: COLOR, "stroke-opacity": NUM, "fill-opacity": NUM, "stroke-width": NUM,
  "stroke-dasharray": /^[\d. ]+$/, d: /^[MLQTCAVHZ0-9 .,-]*$/,   // (empty: MathJax's glyph of no width after \sin)
  // (typeset math: MathJax's own paths, placed and scaled)
  transform: /^((translate|scale|matrix)\([-\d., e]+\) ?)+$/, color: COLOR, overflow: /^visible$/, points: /^[0-9 .,-]+$/, id: /^c\d+$/, "clip-path": /^url\(#c\d+\)$/, "font-weight": /^(bold|600)$/,
  "font-style": /^italic$/, "text-anchor": /^middle$/, "dominant-baseline": /^middle$/, "xml:space": /^preserve$/,
};
function inspect(svg) {
  const bad = [], texts = [], stack = [];
  const s = svg.replace(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n/, "");
  const entityOk = (t) => !/&(?!(amp|lt|gt|quot|apos);)/.test(t);
  const re = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>|([^<]+)|(<)/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[6]) { bad.push("a < that opens nothing at " + m.index); break; }
    if (m[5] !== undefined) {
      if (/^\s*$/.test(m[5]) && !stack.length) continue;
      if (!entityOk(m[5])) bad.push("a bare & in text");
      if (/[>]/.test(m[5])) bad.push("a > in text");
      texts.push(m[5].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
      continue;
    }
    const [, close, name, attrs, self] = m;
    if (!ELEMENTS.has(name)) bad.push("element " + name);
    if (close) { if (stack.pop() !== name) bad.push("unbalanced </" + name + ">"); continue; }
    for (const a of attrs.matchAll(/([\w:-]+)="([^"]*)"/g)) {
      const rule = ATTRS[a[1]];
      if (!rule) bad.push(`attribute ${a[1]} on ${name}`);
      else if (!(typeof rule === "function" ? rule(a[2]) : rule.test(a[2]))) bad.push(`${a[1]}="${a[2].slice(0, 60)}" on ${name}`);
      if (!entityOk(a[2])) bad.push("a bare & in an attribute");
    }
    if (!self) stack.push(name);
  }
  if (stack.length) bad.push("unclosed " + stack.join(","));
  return { bad, texts };
}

// ---- math, typeset (the CLI's renderer, src/board-math.ts) -----------------
{
  const doc = { nodes: [{ id: "a", title: "Area", text: "The area is $\\pi r^2$, and\n\n$$\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$\n\n- [x] $p \\equiv 1 \\pmod 4$" }] };
  const r = boardSvg(doc, { math: texSvg }), { bad, texts } = inspect(r.svg);
  check(!bad.length, "math typeset: only what the renderer writes: " + bad.slice(0, 3).join("; "));
  check((r.svg.match(/<svg x=/g) ?? []).length === 3 && /<path d="M/.test(r.svg), "math typeset: three formulas, each its own SVG of paths: " + (r.svg.match(/<svg x=/g) ?? []).length);
  check(!texts.some((t) => /\\pi|\\frac|\\pmod|\$/.test(t)) && !r.left.includes("math (shown as its TeX)"), "math typeset: no TeX left as text: " + JSON.stringify(texts.filter((t) => /\\|\$/.test(t))));
  check(!r.overflow.length, "math typeset: it fits its note: " + r.overflow.join(","));
  // (the same board without a renderer: TeX, and said)
  check(boardSvg(doc).left.includes("math (shown as its TeX)"), "no renderer: math shown as TeX, and said");
  // (a TeX error, and TeX the renderer won't load (links, styles): its TeX, said; nothing of theirs in the file)
  const hostile = boardSvg({ nodes: [{ id: "h", text: "$\\frac{1$ and $\\href{javascript:alert(1)}{x}$ and $\\style{color:red}{y}$ and $\\class{a}{z}$" }] }, { math: texSvg });
  const hb = inspect(hostile.svg).bad;
  check(!hb.length && !/href=|style=|class=/.test(hostile.svg) && hostile.left.includes("math (shown as its TeX)"), "hostile or broken TeX: shown as text, nothing of theirs in the file: " + JSON.stringify({ bad: hb.slice(0, 3), left: hostile.left }));
  check(texSvg("x".repeat(5000), false, 14) === null && texSvg("  ", false, 14) === null, "a formula too long, or empty: left as its TeX");
  const m = texSvg("x^2", false, 14);
  check(m && m.w > 5 && m.w < 40 && m.h > 8 && m.h < 30 && m.d >= 0, "a formula's size in pixels: " + JSON.stringify(m && { w: m.w, h: m.h, d: m.d }));
}

// ---- titles: their formulas typeset as on the board (board.ts titleEl), the file's and a group's <title> plain words
{
  const T = "$\\sin x$ against \\(x - \\frac{x^3}{6}\\), $5 a piece";
  const doc = { title: "The curve $y^2 = x^3$", nodes: [{ id: "g", kind: "group", title: "Near $\\pi$", children: [{ id: "a", title: T, text: "a note" }, { id: "b", title: "Costs $3 or $4", text: "no formula" }] }] };
  const r = boardSvg(doc, { math: texSvg }), { bad, texts } = inspect(r.svg), n = (s) => (s.match(/<svg x=/g) ?? []).length;
  check(!bad.length && !r.overflow.length, "titles with formulas: only what the renderer writes, nothing overflows: " + JSON.stringify([bad.slice(0, 3), r.overflow]));
  check(n(r.svg) === 3, "titles: three formulas typeset, the group's too: " + n(r.svg));
  const said = texts.join(" ").replace(/\s+/g, " ");
  check(said.includes("against") && said.includes("$5 a piece") && said.includes("Costs $3 or $4") && !/\\sin|\\frac|\$\\/.test(said), "titles: the words and prices as text, no TeX beside them: " + said);
  check(r.svg.includes("<title>The curve y^2 = x^3</title>") && r.svg.includes("<title>Near \\pi</title>"), "the file's title and the group's: plain words, without dollar signs: " + (r.svg.match(/<title>[^<]*/g) ?? []).join(" "));
  check(!r.left.includes("math (shown as its TeX)"), "titles typeset: nothing left as TeX: " + r.left.join(", "));
  // (no renderer, or a formula it refuses: the title as it is written, and said)
  const none = boardSvg(doc);
  check(none.left.includes("math (shown as its TeX)") && inspect(none.svg).texts.join("").replace(/\s+/g, "").includes(T.replace(/\s+/g, "")), "no renderer: a title as written, and said: " + inspect(none.svg).texts.join("|"));
  const broken = boardSvg({ nodes: [{ id: "h", title: "$\\frac{1$ and $\\href{javascript:alert(1)}{x}$" }] }, { math: texSvg });
  check(!inspect(broken.svg).bad.length && !/href=/.test(broken.svg) && broken.left.includes("math (shown as its TeX)"), "a title with TeX that can't be set: as text; a link's TeX makes none: " + JSON.stringify([broken.left, inspect(broken.svg).bad]));
  // (a group's title stays one line: cut between words or before a formula, never inside one)
  for (const title of ["$x^2$ " + "and more ".repeat(40), "long ".repeat(12) + "$\\sum_{k=1}^{n} \\frac{k^2 + k + 1}{k^3 + 1}$ and more", "$" + "a + ".repeat(80) + "a$"]) {
    const c = boardSvg({ nodes: [{ id: "g", kind: "group", title, children: [{ id: "k", title: "k", w: 200 }] }] }, { math: texSvg }), t = inspect(c.svg);
    check(!t.bad.length && t.texts.some((x) => x.endsWith("…")) && !t.texts.some((x) => x !== t.texts[0] && /\\(sum|frac)/.test(x)), "a group's long title: cut with …, no formula in pieces: " + t.texts.join("|").slice(0, 200));
    check((c.svg.match(/font-size="17"/g) ?? []).length === 1 || title.startsWith("$x"), "...on one line: " + (c.svg.match(/font-size="17"/g) ?? []).length);
  }
}

// ---- the example boards: every page; the same each time; nothing overflows --
const HASHES = {
  "sagebrush-0": "75c71c0f01c99fc9", "live-0": "681e65134b369a1d", "primes-0": "cc55a69541ebf71b", "primes-1": "b28ecab2f40d1580", "primes-2": "46878d0ce810f1f7", "polynomials-0": "8826aacc7faa972e", "museum-tour-0": "826ae5f9017a009a",
};
const got = {};
for (const f of ["sagebrush", "live", "primes", "polynomials", "museum-tour"]) {
  const d = JSON.parse(readFileSync(EXAMPLES.get(f + ".board.json"), "utf8"));
  for (let p = 0; p < pageCount(cleanDoc(d)); p++) {
    const a = boardSvg(d, { page: p }), b = boardSvg(d, { page: p });
    const h = createHash("sha256").update(a.svg).digest("hex").slice(0, 16);
    got[`${f}-${p}`] = h;
    const { bad } = inspect(a.svg);
    check(a.svg === b.svg, `${f} page ${p}: the same bytes each time`);
    check(!bad.length, `${f} page ${p}: only what the renderer writes: ${bad.slice(0, 5).join("; ")}`);
    check(!a.overflow.length, `${f} page ${p}: no note's text overflows its box: ${a.overflow.join(", ")}`);
    if (HASHES[`${f}-${p}`] !== undefined && !process.env.UPDATE) check(HASHES[`${f}-${p}`] === h, `${f} page ${p}: the look as it was (hash ${h}; UPDATE=1 for all)`);
  }
}
if (process.env.UPDATE) console.log(JSON.stringify(got));

// ---- text that is hard to fit: long words, wide scripts, lists, code, tables -
{
  const long = "x".repeat(200), doc = { layout: "graph", nodes: [
    { id: "a", title: "A title that is long enough to wrap onto more than one line, surely", text: `${long}\n\n- one\n- two **bold** and *it*\n\n1. first\n2. second\n\n\`\`\`\ncode ${long}\n\`\`\`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> quoted $x^2 + y^2$` },
    { id: "b", text: "漢字とかなの文章がここに続きます。漢字とかなの文章がここに続きます。🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂", w: 160 },
    { id: "c", title: "fit", text: "A short one", fit: true, shape: "diamond" },
    { id: "d", code: "print('hello')\n" + "y = " + "1 + ".repeat(60) + "1", ref: "https://example.org/" + "deep/".repeat(30) },
  ], edges: [{ from: "a", to: "b", label: "wraps" }] };
  const r = boardSvg(doc);
  check(!r.overflow.length && !inspect(r.svg).bad.length, "long words, wide scripts, lists, code, tables, a link: nothing overflows, only what the renderer writes: " + JSON.stringify({ overflow: r.overflow, bad: inspect(r.svg).bad.slice(0, 3) }));
  check(r.left.includes("math (shown as its TeX)") && r.left.includes("code's outputs"), "what is shown only in part, said: " + r.left.join(", "));
  // (code keeps its indentation and its spaces)
  const code = boardSvg({ nodes: [{ id: "k", code: "def f(x):\n    if x:\n\treturn  x" }] }).svg;
  check(code.includes(">    if x:<") && code.includes(">    return  x<") && code.includes('xml:space="preserve"'), "code keeps its indentation, tabs as four spaces, and its spaces: " + (code.match(/<tspan[^>]*>[^<]*if x[^<]*</) ?? [""])[0]);
}

// ---- a note's detail, and each note clipped to its own outline (issue #5937) ---
{
  const doc = { nodes: [
    { id: "d", shape: "stadium", w: 180, h: 85, text: "Hi", detail: "Longer detail here for the reader." },
    { id: "m", shape: "stadium", w: 200, h: 223, text: Array(10).fill("MMMMMMMMMMM").join("  \n") },
    { id: "r", text: "plain", detail: "a detail" }, { id: "dia", shape: "diamond", text: "x" }, { id: "cyl", shape: "cylinder", text: "c" },
  ] };
  const r = boardSvg(doc), clips = [...r.svg.matchAll(/<clipPath id="c\d+">(.*?)<\/clipPath>/g)].map((m) => m[1]);
  // (the detail drawn, in its ink, under its dashed rule, as the board shows it close up)
  check(r.svg.includes(">Longer detail here for the<") && r.svg.includes(">reader.<") && r.svg.includes(">a detail<") && (r.svg.match(/stroke-dasharray="3 3"/g) ?? []).length === 2, "a note's detail drawn, under a dashed rule each");
  check(!r.overflow.includes("d"), "the stadium with a detail fits its 180 × 85: " + r.overflow.join(", "));
  // (clipped as the board clips: a stadium's ends half its shorter side, a cylinder's ends, a polygon's text to its
  //  box of 8 px corners; text past a stadium's round ends is cut there and said)
  const rx = (c) => (c.match(/ rx="([\d.]+)"/) ?? [])[1] + (c.includes(" ry=") ? "/" + c.match(/ ry="([\d.]+)"/)[1] : "");
  check(JSON.stringify(clips.map(rx)) === JSON.stringify(["42.5", "100", "8", "8", "130/14"]), "each note clipped to its own corners: " + JSON.stringify(clips.map(rx)));
  check(r.overflow.includes("m"), "text past a stadium's round ends said: " + r.overflow.join(", "));
  // (a picture alone in a circle keeps the 8 px clip, the board showing it square; a stadium's detail of code, at
  //  board.css's 10 px, fits its 240 x 75 and isn't said to be cut)
  const chunk = (kind, data) => { const n = Buffer.alloc(4), c = Buffer.alloc(4), d = Buffer.concat([Buffer.from(kind), Buffer.from(data)]); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(d)); return Buffer.concat([n, d, c]); };
  const head = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", [0, 0, 1, 44, 0, 0, 1, 44, 8, 6, 0, 0, 0])]);
  const url = (b) => "data:image/png;base64," + b.toString("base64"), png = url(Buffer.concat([head, chunk("IDAT", deflateSync(Buffer.alloc(300 * 1201, 200))), chunk("IEND", [])]));
  const q = boardSvg({ images: { tile: { w: 300, h: 300, src: png } }, nodes: [{ id: "pic", shape: "circle", w: 300, image: "tile" }, { id: "code", shape: "stadium", w: 240, h: 75, detail: "```\na\nb\nc\n```" }] });
  const qclips = [...q.svg.matchAll(/<clipPath id="c\d+">(.*?)<\/clipPath>/g)].map((m) => rx(m[1]));
  check(qclips[0] === "8" && !q.overflow.includes("code"), "a picture alone keeps the 8 px clip; a detail of code that fits isn't said to be cut: " + JSON.stringify({ qclips, overflow: q.overflow }));
  // (a picture alone drawn as the board's .board-picture draws it: the whole box, unpadded, stretched to a given
  //  height, whatever its outline, and never said to be cut (#6157); its box when its bytes aren't in the file)
  const alone = [undefined, "circle", "stadium", "cylinder", "diamond"].flatMap((shape) => [undefined, 200].map((h) => ({ id: `${shape ?? "rect"}-${h ?? "auto"}`, x: 0, y: 0, ...(shape ? { shape } : {}), w: 300, ...(h ? { h } : {}), image: "tile" })));
  for (const n of alone) {
    const a = boardSvg({ images: { tile: { w: 300, h: 300, src: png } }, nodes: [n] }), im = a.svg.match(/<image [^>]*\/>/)?.[0] ?? "";
    const at = ["x", "y", "width", "height", "preserveAspectRatio"].map((k) => (im.match(new RegExp(` ${k}="([^"]*)"`)) ?? [])[1]).join(" ");
    check(at === `0 0 300 ${n.h ?? 300} none` && !a.overflow.length, `a picture alone (${n.id}) fills its box and isn't said to be cut: ` + JSON.stringify({ at, overflow: a.overflow }));
  }
  // (an SVG picture alone, its box another shape than it: placed by its own root's preserveAspectRatio as the board's
  //  <img> places it, the <image> given that value (Firefox fits an SVG <image> by the <image>'s, Chromium by the
  //  root's): its default, slice, none, an alignment alone; with no viewBox or a value it can't be, the default; a
  //  raster one stretched, as the <img>)
  const halves = (par, vb = ' viewBox="0 0 200 100"') => "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"${vb}${par}><rect width="100" height="100" fill="red"/><rect x="100" width="100" height="100" fill="blue"/></svg>`).toString("base64");
  const par = (v) => ` preserveAspectRatio="${v}"`;
  for (const [name, src, want] of [["svg", halves(""), "xMidYMid meet"], ["slice", halves(par("xMidYMid slice")), "xMidYMid slice"], ["none", halves(par(" none ")), "none"],
    ["xMinYMin", halves(par("xMinYMin")), "xMinYMin meet"], ["none, no viewBox", halves(par("none"), ""), "xMidYMid meet"], ["junk", halves(par("xMidYMid fill")), "xMidYMid meet"], ["png", png, "none"]]) {
    const s = boardSvg({ images: { p: { w: 200, h: 100, src } }, nodes: [{ id: "p", x: 0, y: 0, w: 120, h: 90, image: "p" }] }), im = s.svg.match(/<image [^>]*\/>/)?.[0] ?? "";
    const at = ["x", "y", "width", "height", "preserveAspectRatio"].map((k) => (im.match(new RegExp(` ${k}="([^"]*)"`)) ?? [])[1]).join(" ");
    // (no note behind it, whose white what is transparent in it would show, #10502: the page's own background alone)
    check((s.svg.match(/<rect /g) ?? []).length === (boardSvg({ nodes: [{ id: "p", x: 0, y: 0, w: 120, h: 90, text: "" }] }).svg.match(/<rect /g) ?? []).length - 1, `a picture alone (${name}): no box drawn behind it`);
    check(at === `0 0 120 90 ${want}` && !s.overflow.length, `a picture alone (${name}) in a box of another shape: placed as the board's <img> places it: ` + JSON.stringify({ at, overflow: s.overflow }));
  }
  const nobytes = boardSvg({ images: { tile: { w: 300, h: 300 } }, nodes: [{ id: "p", x: 0, y: 0, w: 300, image: "tile" }] });
  check(/<rect x="0" y="0" width="300" height="300" rx="4"/.test(nobytes.svg) && !nobytes.overflow.length, "a picture alone with no bytes: its box the whole note's: " + nobytes.overflow.join(", "));
  // (and one whose file ends right after its header, of which a browser shows nothing: the same box, not an empty place)
  const cut = boardSvg({ images: { tile: { w: 300, h: 300, src: url(head) } }, nodes: [{ id: "p", x: 0, y: 0, w: 300, image: "tile" }] });
  check(cut.svg === nobytes.svg && !cut.svg.includes("<image"), "a picture alone cut off after its header: its box shown, as with no bytes");
  // (a circle's code block with a line of wide (CJK) characters reaching its round ends: said to be cut, a wide
  //  character counting a full em)
  const cjk = boardSvg({ nodes: [{ id: "cjk", shape: "circle", w: 140, h: 140, text: "```\nfirst\n2\n3\n4\n5\n6\n日本語の表示例\n```" }] });
  check(cjk.overflow.includes("cjk"), "a circle's code with a wide-character line past its round ends: said to be cut: " + cjk.overflow.join(", "));
  // (code whose glyphs all fit inside the round ends, only its shading's corners clipped: not said to be cut, a short
  //  line a letter each in a circle's detail, a 33-character line in a stadium's)
  const fit = boardSvg({ nodes: [{ id: "letters", shape: "circle", w: 130, h: 130, detail: "```\na\nb\nc\nd\ne\nf\n```" }, { id: "digits", shape: "stadium", w: 240, h: 75, detail: "```\n012345678901234567890123456789012\n```" }] });
  check(!fit.overflow.length, "code whose glyphs fit a circle's or stadium's round ends isn't said to be cut: " + fit.overflow.join(", "));
  // (an ASCII code line counts its glyphs' own height, so a line of digits or a spaced x low in a circle, drawn whole,
  //  isn't said to be cut; a code line of other characters, drawn partly in a fallback font, counts its box as on
  //  master: a flag or Arabic line low in a circle said to be cut; CJK, wrapped at a full em a character,
  //  in text or a detail, and emoji lines that fit, not)
  const fenced = (n, last) => "```\n" + "x\n".repeat(n) + last + "\n```";
  const low = boardSvg({ nodes: [{ id: "zeros", shape: "circle", w: 130, h: 130, text: fenced(5, "00000000000") }, { id: "spaced", shape: "circle", w: 130, h: 130, text: fenced(5, "     x     ") }] });
  check(!low.overflow.length, "an ASCII code line low in a circle, drawn whole (11 digits, a spaced x): not said to be cut: " + low.overflow.join(", "));
  // (a circle's content taller than its box less its padding, its last line wrapped into the bottom padding and drawn
  //  whole there: counted where its glyphs are, not as the content's height plus padding; 12 or 13 digits wrap to 11
  //  and the rest, not said to be cut, in render or check; 23 digits' third line below the circle, still said)
  const wrap = { nodes: [12, 13, 23].map((k) => ({ id: "z" + k, shape: "circle", w: 130, h: 130, text: fenced(5, "0".repeat(k)) })) };
  const wr = boardSvg(wrap), wc = cutNotes(cleanDoc(wrap), 0).map((n) => n.id);
  check(JSON.stringify(wr.overflow) === '["z23"]' && JSON.stringify(wc) === '["z23"]' && wr.svg.includes(">00<"), "a circle's code wrapped into its bottom padding, drawn whole: not said to be cut (render and check); one past it, said: " + JSON.stringify({ render: wr.overflow, check: wc }));
  // (but in the bottom padding only an ASCII code line's glyphs inside the outline, to the pixel, aren't cut: a text
  //  line of squares, widths not known here, in a 138 x 138 circle, and 16 underscores, down to the descender's depth,
  //  in a 300 x 128.7 stadium, both clipped there: said to be cut, in render and check)
  const low2 = { nodes: [{ id: "squares", shape: "circle", w: 138, h: 138, text: "x  \n".repeat(5) + "■■■■■■■" }, { id: "under", shape: "stadium", w: 300, h: 128.7, text: fenced(6, "_".repeat(16)) }] };
  const lr = boardSvg(low2), lc = cutNotes(cleanDoc(low2), 0).map((n) => n.id);
  check(JSON.stringify(lr.overflow) === '["squares","under"]' && JSON.stringify(lc) === '["squares","under"]', "a text line or underscores clipped in a round note's bottom padding: said to be cut (render and check): " + JSON.stringify({ render: lr.overflow, check: lc }));
  // (and only content too tall for its box is held to that: an "x" that fits a 200 x 37.8 stadium isn't said to be cut;
  //  too tall, every line counts, a text line of squares above a low ASCII code line said to be cut)
  const low3 = { nodes: [{ id: "fits", shape: "stadium", w: 200, h: 37.8, text: "x" }, { id: "above", shape: "circle", w: 130, h: 130, text: "■■■■■■■\n\n" + fenced(4, "0") }] };
  const l3r = boardSvg(low3), l3c = cutNotes(cleanDoc(low3), 0).map((n) => n.id);
  check(JSON.stringify(l3r.overflow) === '["above"]' && JSON.stringify(l3c) === '["above"]', "a round note that fits isn't said to be cut; a too-tall one's clipped text above a low code line is: " + JSON.stringify({ render: l3r.overflow, check: l3c }));
  const other = boardSvg({ nodes: [
    { id: "t300", shape: "circle", w: 300, h: 300, text: fenced(8, "日本語の表示例文を確認するために書") }, { id: "d250", shape: "circle", w: 250, h: 250, detail: fenced(8, "日本語の表示例文を確認するために書") },
    { id: "flags", shape: "circle", w: 200, h: 200, detail: fenced(8, "🇺🇸".repeat(12)) }, { id: "arabic", shape: "circle", w: 146, h: 146, text: fenced(6, "شُ".repeat(6)) },
    { id: "c106", shape: "circle", w: 106, h: 106, text: "```\n日日日日日\n```" }, { id: "s150", shape: "stadium", w: 150, h: 90, text: "```\n日日日日日日日\n```" }, { id: "emoji", shape: "circle", w: 120, h: 120, text: fenced(4, "👍🏽👍🏽👍🏽") },
  ] });
  check(JSON.stringify(other.overflow) === JSON.stringify(["flags", "arabic"]), "code lines of other characters past a circle's round ends said to be cut (flags, Arabic); ones that fit not (CJK, emoji): " + other.overflow.join(", "));
  // (#6233, as Chrome draws the SVG: monospace CJK, now measured and wrapped a full em each (#6262), drawn whole: one
  //  line of seven in a 110 circle, a square's twelve, inline code of seven in a circle's text, seven in a square, four
  //  inline in a circle and joined emoji (a zero-width joiner's), none said to be cut; fullwidth yen signs (U+FFE5),
  //  measured at the monospace advance but drawn a full em by the fallback font: seven on a 110 circle's code line and
  //  six of inline code in its text, past its round ends, said to be cut, by the export and by board check)
  const ink = [
    { id: "j7", shape: "circle", w: 110, h: 110, text: "```text\n日日日日日日日\n```" }, { id: "sq12", w: 110, h: 110, text: "```text\n" + "日".repeat(12) + "\n```" },
    { id: "span7", shape: "circle", w: 110, h: 110, text: "`日日日日日日日`" }, { id: "sq7", w: 110, h: 110, text: "```text\n日日日日日日日\n```" },
    { id: "span4", shape: "circle", w: 110, h: 110, text: "`日日日日`" }, { id: "zwj", shape: "circle", w: 120, h: 120, text: "```\n" + "👩‍💻".repeat(3) + "\n```" },
    { id: "yenC7", shape: "circle", w: 110, h: 110, text: "```\n" + "￥".repeat(7) + "\n```" }, { id: "yenS6", shape: "circle", w: 110, h: 110, text: "`" + "￥".repeat(6) + "`" },
  ];
  const wideInk = boardSvg({ nodes: ink }), wideCut = cutNotes(cleanDoc({ nodes: ink }), 0).map((n) => n.id);
  check(JSON.stringify(wideInk.overflow) === JSON.stringify(["yenC7", "yenS6"]) && JSON.stringify(wideCut) === JSON.stringify(["yenC7", "yenS6"]), "monospace CJK drawn whole not said to be cut; fullwidth yen signs past a circle's ends said (#6233): " + JSON.stringify({ overflow: wideInk.overflow, check: wideCut }));
  // (the fullwidth signs' range at both its ends, as Chrome draws them: eight cent signs (U+FFE0) and eight won signs
  //  (U+FFE6) on a 110 circle's code line, past its round ends; and seven yen signs of inline code on the first or the
  //  last of four lines in a 140 circle, their line's box inside the round end but their glyphs past it, all said to be
  //  cut, by the export and by board check)
  const ends = [
    { id: "centC8", shape: "circle", w: 110, h: 110, text: "```\n" + "￠".repeat(8) + "\n```" }, { id: "wonC8", shape: "circle", w: 110, h: 110, text: "```\n" + "￦".repeat(8) + "\n```" },
    { id: "yenTop7", shape: "circle", w: 140, h: 140, text: "`" + "￥".repeat(7) + "`\n\nx\n\nx\n\nx" }, { id: "yenLow7", shape: "circle", w: 140, h: 140, text: "x\n\nx\n\nx\n\n`" + "￥".repeat(7) + "`" },
  ];
  const endsInk = boardSvg({ nodes: ends }), endsCut = cutNotes(cleanDoc({ nodes: ends }), 0).map((n) => n.id), endsIds = ["centC8", "wonC8", "yenTop7", "yenLow7"];
  check(JSON.stringify(endsInk.overflow) === JSON.stringify(endsIds) && JSON.stringify(endsCut) === JSON.stringify(endsIds), "fullwidth cent and won signs past a circle's round ends, and inline yen signs past one high or low in a circle, said to be cut (#6233): " + JSON.stringify({ overflow: endsInk.overflow, check: endsCut }));
  // (the PR's review, as Chrome draws them: nine fullwidth yen signs in a square's code, and six of inline code in a
  //  110 circle's table cell, cut and said to be; seven CJK of inline code in that cell, wrapped a full em each (#6262),
  //  text after a formula drawn from where the measure puts it, a dakuten (a combining mark), trailing blanks, and six
  //  CJK whose glyphs' ink stays inside a 100 circle's round ends, not)
  const review = [
    { id: "table", shape: "circle", w: 110, h: 110, text: "| `" + "日".repeat(7) + "` |\n|---|\n| a |" }, { id: "yen", w: 110, h: 110, text: "```\n" + "￥".repeat(9) + "\n```" },
    { id: "math", shape: "circle", w: 168, h: 168, text: "`" + "日".repeat(8) + "` $x$ WWW" }, { id: "kana", shape: "circle", w: 140, h: 140, text: "```\n" + "か\u3099".repeat(6) + "\n```" },
    { id: "blank", shape: "circle", w: 145, h: 145, text: "```\n" + "日".repeat(6) + "       \n```" }, { id: "six", shape: "circle", w: 100, h: 100, text: "```\n" + "日".repeat(6) + "\n```" },
  ];
  // (round 2: eight fullwidth W or low lines in a 112 square, now measured and wrapped a full em each (#6262), drawn
  //  whole, not; five CJK of inline code in a 108 circle's table header, its glyphs inside the round end though the
  //  row's top corner isn't, not)
  review.push({ id: "yenT6", shape: "circle", w: 110, h: 110, text: "| `" + "￥".repeat(6) + "` |\n|---|\n| a |" }, { id: "W8", w: 112, h: 110, text: "```\n" + "Ｗ".repeat(8) + "\n```" }, { id: "low8", w: 112, h: 110, text: "```\n" + "＿".repeat(8) + "\n```" }, { id: "table5", shape: "circle", w: 108, h: 108, text: "| `" + "日".repeat(5) + "` |\n|---|\n| a |" });
  const reviewInk = boardSvg({ nodes: review }, { math: texSvg }), reviewCut = cutNotes(cleanDoc({ nodes: review }), 0, { math: texSvg }).map((n) => n.id);
  check(JSON.stringify(reviewInk.overflow) === JSON.stringify(["yen", "yenT6"]) && JSON.stringify(reviewCut) === JSON.stringify(["yen", "yenT6"]), "fullwidth yen signs in a square's code and a table cell said to be cut; wrapped CJK and fullwidth letters, text after a formula, a dakuten, trailing blanks and glyphs inside a round end (in a table's cell too) not (#6233): " + JSON.stringify({ overflow: reviewInk.overflow, check: reviewCut }));
  // (#6262, as Chrome draws the SVG: a code line of ASCII and CJK wrapped where its CJK, a full em each in the
  //  monospace font's fallback, fills the line, so x and seven 日 in a 110 circle drawn whole on two lines, not said
  //  to be cut; such a line low in a circle, past its round end, said to be cut; and a stadium's or circle's content
  //  judged by its round ends only, not its box's padding, so thirteen zeros wrapped low in a 130 circle, drawn
  //  whole, aren't said to be cut)
  const mixed = boardSvg({ nodes: [
    { id: "mixed", shape: "circle", w: 110, h: 110, text: "```\nx" + "日".repeat(7) + "\n```" }, { id: "zeros13", shape: "circle", w: 130, h: 130, text: fenced(5, "0".repeat(13)) },
    { id: "low", shape: "circle", w: 130, h: 130, text: fenced(6, "x" + "日".repeat(5)) }, { id: "tall", shape: "circle", w: 130, h: 130, text: fenced(9, "0") },
  ] });
  check(mixed.svg.includes(">x日日日日<") && mixed.svg.includes(">日日日<") && mixed.svg.includes(">00000000000<"), "a code line of ASCII and CJK wrapped at a full em a CJK character; thirteen zeros on two lines");
  check(JSON.stringify(mixed.overflow) === JSON.stringify(["low", "tall"]), "ASCII and CJK code drawn whole in a circle not said to be cut (wrapped, or low in its padding); past its round end or its bottom, said: " + mixed.overflow.join(", "));
  // (PR #10782's review, as Chrome draws the SVG: code measured and broken a grapheme at a time, at its widths there
  //  (a Hangul syllable 0.92 em, an emoji 1.248), wrapped at its spaces only: a character outside the BMP, a kana and
  //  its voicing mark, an emoji and its selector never split; ideographic spaces kept; five Hangul syllables that fit
  //  a short stadium on one line; twelve emoji wrapped into a stadium's bottom said to be cut, eight ⭕ wrapped whole not)
  const g = boardSvg({ nodes: [
    { id: "sip", shape: "circle", w: 118, h: 118, text: "```\n" + "𠮷".repeat(6) + "\n```" }, { id: "ideo", shape: "circle", w: 133, h: 133, text: "```\n日" + "\u3000".repeat(6) + "日\n```" },
    { id: "ga", shape: "circle", w: 110, h: 110, text: "```\n" + "\u304B\u3099".repeat(5) + "\n```" }, { id: "han", shape: "stadium", w: 108, h: 37, text: "```\n한한한한한\n```" },
    { id: "shuku", shape: "circle", w: 123, h: 123, text: "```\n" + "\u3297\uFE0F".repeat(4) + "\n```" }, { id: "smile", shape: "stadium", w: 150, h: 86, text: fenced(3, "😀".repeat(12)) },
    { id: "rings", shape: "circle", w: 110, h: 110, text: "```\n" + "⭕".repeat(8) + "\n```" },
  ] });
  const drawn = [...g.svg.matchAll(/monospace">(.*?)<\/tspan>/g)].map((m) => m[1]).filter((t) => t !== "x");
  check(JSON.stringify(drawn) === JSON.stringify(["𠮷𠮷𠮷𠮷𠮷", "𠮷", "日" + "\u3000".repeat(5), "\u3000日", "\u304B\u3099".repeat(5), "한한한한한", "\u3297\uFE0F".repeat(4), "😀".repeat(6), "😀".repeat(6), "⭕⭕⭕⭕", "⭕⭕⭕⭕"]), "code broken between graphemes, at its spaces only, at Chrome's widths: " + JSON.stringify(drawn));
  check(JSON.stringify(g.overflow) === JSON.stringify(["smile"]), "wide code drawn whole not said to be cut; emoji wrapped past a stadium's bottom, said: " + g.overflow.join(", "));
  // (its second review, as Chrome draws them: Hangul syllables of conjoining jamo, a cell a jamo in the monospace font,
  //  three to a line in a stadium's detail; watches asked for as text, U+FE0E, a cell each, four on a line; four skin
  //  tones on their own, one grapheme drawn as four emoji, measured so, centered: all drawn whole, none said to be cut)
  const h = boardSvg({ nodes: [
    { id: "jamo", shape: "stadium", w: 108, h: 62, detail: "```\n" + "\u1112\u1161\u11AB".repeat(6) + "\n```" }, { id: "watch", shape: "stadium", w: 109, h: 38, text: "```\n" + "\u231A\uFE0E".repeat(4) + "\n```" },
    { id: "tones", shape: "stadium", w: 104, h: 38, text: "```\n" + "\u{1F3FF}".repeat(4) + "\n```" },
  ] });
  const hd = [...h.svg.matchAll(/monospace">(.*?)<\/tspan>|<text x="([\d.]+)"/g)].map((m) => m[1] ?? m[2]);
  check(JSON.stringify(hd.filter((t, k) => k % 2)) === JSON.stringify(["\u1112\u1161\u11AB".repeat(3), "\u1112\u1161\u11AB".repeat(3), "\u231A\uFE0E".repeat(4), "\u{1F3FF}".repeat(4)]) && !h.overflow.length, "conjoining jamo, text-style watches and lone skin tones wrapped as Chrome draws them, not said to be cut: " + JSON.stringify({ hd, overflow: h.overflow }));
  // (the skin tones centered: their line starts where four emoji, 59.9 px, centered in the stadium's 104 start)
  const tx = boardSvg({ nodes: [{ id: "tones", shape: "stadium", w: 104, h: 38, text: "```\n" + "\u{1F3FF}".repeat(4) + "\n```" }] }).svg.match(/<text x="([\d.]+)"/)[1];
  check(Math.abs(Number(tx) - (52 - 59.9 / 2)) < 0.2, "four lone skin tones centered at their drawn width: " + tx);
  // (#13963: mixed Hangul, as Chrome draws it: a precomposed syllable puts the run in the Korean fallback font,
  //  which composes the conjoining jamo after it into syllables of 0.92 em, so "한글: " and three of them fit one
  //  line of a 147 × 62 stadium, in code and in text alike; at a cell a jamo both wrapped early. Jamo on their
  //  own, above, stay a cell each)
  const mixedHangul = "한글: " + "\u1112\u1161\u11AB".repeat(3);
  const mh = boardSvg({ nodes: [
    { id: "code", shape: "stadium", w: 147, h: 62, text: "```\n" + mixedHangul + "\n```" },
    { id: "text", shape: "stadium", w: 147, h: 62, text: mixedHangul },
  ] });
  const drawnLines = (svg) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
  const mhd = drawnLines(mh.svg);
  check(JSON.stringify(mhd) === JSON.stringify([mixedHangul, mixedHangul]) && !mh.overflow.length, "mixed precomposed and conjoining-jamo Hangul on one line, not said to be cut: " + JSON.stringify({ mhd, overflow: mh.overflow }));

  // (without a precomposed syllable on their line, a cell a jamo in text too; the filename, once wrapped
  //  away from "파일: ", needs two lines of its own for the extension to show)
  const korean = "한국어입니다".normalize("NFD"), filename = "졸업증명서.pdf".normalize("NFD");
  const plain = boardSvg({ nodes: [{ id: "plain", shape: "stadium", w: 130, h: 85, text: korean }] });
  const words = drawnLines(plain.svg);
  check(words.length > 1 && words.join("") === korean && !plain.overflow.length, "jamo alone wrap in text: " + JSON.stringify({ words, overflow: plain.overflow }));
  const file = boardSvg({ nodes: [{ id: "file", shape: "stadium", w: 147, h: 85, text: "```\n파일: " + filename + "\n```" }] });
  const parts = drawnLines(file.svg);
  check(parts.length > 2 && parts[0] === "파일:" && parts.slice(1).join("") === filename && parts.at(-1).endsWith(".pdf") && !file.overflow.length, "wrapped jamo filename keeps its extension: " + JSON.stringify({ parts, overflow: file.overflow }));

  const stadium = (text, w, h = 85) => {
    const { svg, overflow } = boardSvg({ nodes: [{ id: "jamo", shape: "stadium", w, h, text }] });
    return { lines: drawnLines(svg), overflow };
  };
  const inlineFile = stadium("파일: `" + filename + "`", 195);
  check(inlineFile.lines.length === 2 && inlineFile.lines[0] === "파일:" && inlineFile.lines[1] === filename && !inlineFile.overflow.length, "inline code starts a new font run: " + JSON.stringify(inlineFile));

  const spaced = Array.from("ᄀᄂᄃᄅᄆᄇᄉᄋ").join(" ");
  for (const text of [spaced, "```\n" + spaced + "\n```"]) {
    const result = stadium(text, 147);
    check(result.lines.length === 2 && result.lines.join(" ") === spaced && result.lines.every((l) => l.split(" ").length <= 6) && !result.overflow.length, "standalone consonants wrap within the note: " + JSON.stringify(result));
  }
  const leads = "ᄀᄂᄃᄅᄆᄇᄉᄋᄌᄎᄏᄐᄑᄒ";
  const consecutive = stadium("```\n" + leads + "\n```", 165);
  check(consecutive.lines.length === 2 && consecutive.lines.join("") === leads && !consecutive.overflow.length, "consecutive leading jamo wrap in code: " + JSON.stringify(consecutive));

  // (Chrome measures each code row at 102.78px in the 110px available)
  const rows = ["자음: ᄀᄂᄃᄅᄆᄇᄉ", "자음: ᄋᄌᄎᄏᄐᄑᄒ"];
  const mixedLists = stadium("```\n" + rows.join("\n") + "\n```", 160, 62);
  check(JSON.stringify(mixedLists.lines) === JSON.stringify(rows) && !mixedLists.overflow.length, "each Hangul consonant list fits on its own line: " + JSON.stringify(mixedLists));

  const dotted = stadium("```\n자음· ᄀᄂᄃᄅᄆᄇᄉ\n```", 160, 62);
  check(dotted.lines.length === 2 && dotted.lines[0] === "자음·" && dotted.lines[1] === "ᄀᄂᄃᄅᄆᄇᄉ" && !dotted.overflow.length, "a middle dot still separates consonants in code: " + JSON.stringify(dotted));

  const consonants = "ᄀᄁᄂᄃᄄᄅᄆᄇᄈᄉᄊᄋᄌᄍᄎᄏᄐᄑᄒ";
  const note = boardSvg({ nodes: [{ id: "alphabet", w: 300, h: 85, text: consonants + " (19)" }] });
  const annotated = drawnLines(note.svg);
  check(annotated.length === 2 && annotated[0] === consonants && annotated[1] === "(19)" && !note.overflow.length, "standalone consonants wrap their annotation: " + JSON.stringify(annotated));

  for (const label of ["자음 ·", "자음 •", "자음 /", "자음:"]) {
    const { svg, overflow } = boardSvg({ nodes: [{ id: "alphabet", w: 300, h: 85, text: label + " " + consonants }] });
    const lines = drawnLines(svg);
    check(lines.length === 2 && lines[0] === label && lines[1] === consonants && !overflow.length, "19 consonants wrap whole after " + label + " " + JSON.stringify({ lines, overflow }));
  }

  // (without a space next to the jamo, the separator itself must end the narrower advance)
  for (const separator of ["", "·", "7"]) {
    const word = "자음" + separator + consonants;
    const { svg, overflow } = boardSvg({ nodes: [{ id: "alphabet", w: 300, h: 85, text: word }] });
    const lines = drawnLines(svg);
    check(lines.length === (separator ? 2 : 1) && lines.join("") === word && !overflow.length, "only adjacent consonants fit after 자음" + separator + " " + JSON.stringify({ lines, overflow }));
  }

  const alphabet = "자음: ᄀ ᄁ ᄂ ᄃ ᄄ ᄅ ᄆ ᄇ ᄈ ᄉ ᄊ ᄋ ᄌ ᄍ ᄎ ᄏ ᄐ ᄑ ᄒ";
  const list = stadium(alphabet, 366);
  check(list.lines.length === 2 && list.lines[0].endsWith("ᄏ") && list.lines.join(" ") === alphabet && !list.overflow.length, "spaced consonants after a Hangul label wrap after ᄏ: " + JSON.stringify(list));

  for (const [label, w] of [["자음 (Consonants):", 330], ["자음 A:", 250], ["자음 (子音):", 275]]) {
    const result = stadium(label + " " + leads, w);
    check(result.lines.length === 2 && result.lines[0] === label && result.lines[1] === leads && !result.overflow.length, "consonants after Latin or Han text wrap whole inside the note: " + JSON.stringify(result));
  }

  for (const label of ["자음 🔊", "자음 ➡️"]) {
    const result = stadium(label + " " + leads, 250);
    check(result.lines.length === 2 && result.lines[0] === label && result.lines[1] === leads && !result.overflow.length, "consonants after an emoji wrap whole inside the note: " + JSON.stringify(result));
  }

  const input = "한국어입력방법".normalize("NFD");
  const table = stadium("|A|B|\n|---|---|\n|한 " + input + "|A good book for you|", 270, 125);
  check(table.lines.length <= 6 && table.lines.slice(2, -2).join("").replaceAll(" ", "") === "한" + input && table.lines.slice(-2).join(" ") === "A good book for you" && !table.overflow.length, "mixed Hangul leaves room for the second column: " + JSON.stringify(table));
}

// ---- test-xss's hostile boards ------------------------------------------------
{
  const X = (k) => `<img src=x onerror="window.__xss.push('${k}')"><script>window.__xss.push('${k}s')</script><svg onload="window.__xss.push('${k}v')">`;
  const hostile = {
    title: X("title"), intro: X("intro") + " [l](javascript:window.__xss.push('introlink'))", refBase: "javascript:window.__xss.push('refbase')//",
    nodes: [
      { id: "a", title: X("a-title"), text: X("a-text") + " <a href='javascript:window.__xss.push(1)'>x</a> [l](javascript:alert(1)) ![i](javascript:alert(2))", detail: X("a-detail"), ref: "javascript:window.__xss.push('ref')", color: "red;background:url(javascript:window.__xss.push('css'))", shape: "rect\" onmouseover=\"window.__xss.push('shape')", x: "1\"><img src=x onerror=\"window.__xss.push('x')\">", y: 0 },
      { id: "g", kind: "group", title: X("g"), text: X("g-text"), color: "url(javascript:1)", x: "0\"/><image href=x onerror=\"window.__xss.push('gx')\"/><rect x=\"0", y: 300, children: [{ id: "b", text: "**fine** <span style=\"color:green\">green</span>", w: "300\"><img src=x onerror=\"window.__xss.push('w')\">" }] },
      { id: "c", kind: "code", code: "print('<img src=x onerror=1>')\ndisplay(HTML('<b>bold</b><script>window.__xss.push(\\'htmls\\')</script>'))" },
      { id: "\"><script>alert('id')</script>", title: "an id", text: "]]><!-- --><![CDATA[ x ]]> & &amp; &#0; \u0000\u0008 \ud800 lone" },
    ],
    edges: [{ from: "a", to: "b", label: X("edge") }, { from: "b", to: "c", label: "</text><script>window.__xss.push('svg')</script>" }],
    steps: [{ focus: "a", say: X("step") }],
  };
  const deck = { title: X("deck"), pages: [
    { title: X("page-title"), slide: { x: 0, y: 0, w: "1280\"><img src=x onerror=\"window.__xss.push('slide')\">", h: 720 }, background: { color: "red;background:url(javascript:window.__xss.push('bg'))" }, nodes: [{ id: "p", title: X("p") },
      { id: "s1", kind: "sticker", emoji: X("emoji"), x: 300, y: 0 }, { id: "s2", kind: "sticker", icon: X("icon"), x: 400, y: 0 },
      { id: "s3", kind: "sticker", emoji: "⭐", color: "red;background:url(javascript:window.__xss.push('sticker'))", x: 500, y: 0 },
      { id: "s4", kind: "sticker", icon: "star", color: "#0f0\"><img src=x onerror=\"window.__xss.push('scolor')\">", x: 600, y: 0 }] },
    { title: X("page-two"), nodes: [{ id: "q", title: "Q" }] },
  ] };
  for (const [name, doc, page] of [["hostile", hostile, 0], ["deck", deck, 0], ["deck page 2", deck, 1]]) {
    const { svg } = boardSvg(doc, { page }), { bad, texts } = inspect(svg);
    check(!bad.length, `${name}: well-formed, only the renderer's elements and attributes, every value a number, color or path: ${bad.slice(0, 6).join("; ")}`);
    // (in markup: the text's are escaped; attributes are inspect()'s, each allowed by name and value)
    check(!/<script|<foreignObject|<image|<a[\s>]|<!\[CDATA\[|<!--/i.test(svg), `${name}: no script, foreignObject, image, link, CDATA or comment: ` + (svg.match(/<script|<foreignObject|<image|<a[\s>]|<!\[CDATA\[|<!--/i) ?? [""])[0]);
    if (name === "hostile") {
      // (wrapped at spaces, and a word longer than a line at a character: compared without spaces)
      const all = texts.join("").replace(/\s+/g, "");
      // (a link's words too long for its note are cut at their start, round 0's 10: its end shown)
      const shown = ["onerror=\"window.__xss.push('a-title')\"><script>window.__xss.push('a-titles')</script><svg", "script:window.__xss.push('ref')", "</text><script>window.__xss.push('svg')</script>", "\"><script>alert('id')</script>"];
      check(shown.slice(0, 3).every((t) => all.includes(t.replace(/\s+/g, ""))), "the hostile title, link and edge label shown as text: " + shown.slice(0, 3).filter((t) => !all.includes(t)).join(" | "));
      check(!/[\u0000-\u0008]/.test(svg) && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(svg), "no character XML does not allow");
    }
  }
}

// SEC-270-1: an edge's label (the print view's writer) with a NUL and a lone surrogate: still XML
{
  const { svg } = boardSvg({ layout: "graph", nodes: [{ id: "a", title: "A" }, { id: "b", title: "B" }], edges: [{ from: "a", to: "b", label: "pre\u0000mid\ud800post" }] });
  const { bad, texts } = inspect(svg);
  check(!bad.length && !/[\u0000-\u0008]/.test(svg) && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(svg) && texts.join("").includes("premid\ufffdpost"), "an edge's label with a NUL and a lone surrogate: well-formed, the NUL dropped, the surrogate replaced: " + bad.join("; "));
}
// HARD-270-2: places and sizes at the edge of what a number is, sizes below zero: every number written finite, sizes positive; said
{
  const cases = [
    { nodes: [{ id: "a", text: "x", x: 1e308, y: 0, w: 1e308, h: 100 }] },
    { nodes: [{ id: "a", text: "x", x: -1.7e308, y: 1.7e308, w: 200 }, { id: "b", text: "y", x: 0, y: 0 }], edges: [{ from: "a", to: "b", label: "far" }] },
    { nodes: [{ id: "a", text: "x", x: 10, y: 10, w: -50, h: -10 }, { id: "s", kind: "sticker", emoji: "⭐", x: 1e300, y: -1e300, w: 1e300 }] },
  ];
  cases.forEach((doc, k) => {
    const r = boardSvg(doc), { bad } = inspect(r.svg);
    const dims = [...r.svg.matchAll(/\s(width|height)="([^"]*)"/g)].map((m) => Number(m[2]));
    check(!bad.length && !/Infinity|NaN|\de[+-]?\d/.test(r.svg) && dims.every((v) => Number.isFinite(v) && v > 0) && r.left.includes("places or sizes out of range (brought within it)"), `geometry case ${k}: every number finite, every size positive, and said: ` + JSON.stringify({ bad: bad.slice(0, 3), left: r.left, dims: dims.filter((v) => !(v > 0)).slice(0, 3) }));
  });
}
// CORR-270-3: a slide's card and the page's background: drawn (the picture said)
{
  const r = boardSvg({ slide: { x: 0, y: 0, w: 800, h: 450 }, background: { color: "#ff0000", image: "bg" }, images: { bg: { w: 640, h: 480 } }, nodes: [{ id: "a", x: 20, y: 20, w: 100, h: 80, text: "A" }] });
  const vb = /viewBox="([^"]*)"/.exec(r.svg)[1].split(" ").map(Number);
  check(r.svg.includes('fill="#ff0000"') && /<rect x="0" y="0" width="800" height="450" fill="#fff"/.test(r.svg) && vb[0] <= 0 && vb[1] <= 0 && vb[0] + vb[2] >= 800 && vb[1] + vb[3] >= 450 && r.left.includes("the page's background picture") && !inspect(r.svg).bad.length, "a slide's card and the page's background color, drawn, the whole slide shown, the picture said: " + JSON.stringify({ vb, left: r.left }));
  const plain = boardSvg({ background: { color: "#123456" }, nodes: [{ id: "a", x: 0, y: 0, text: "A" }] });
  check(/^<\?xml[^\n]*\n<svg[^>]*>(<title>[^<]*<\/title>)?<defs>.*?<\/defs><rect [^>]*fill="#123456"\/>/.test(plain.svg), "without a slide, the background's color behind the whole board");
}

// friction 10: a group's title one line, cut with "…" to its width (the
// layout keeps one line's band for it), not wrapped over its members
{
  const long = "Workbench, browser and tools, and a great deal more besides (8)";
  const r = boardSvg({ nodes: [{ id: "g", kind: "group", title: long, x: 0, y: 0, children: [{ id: "a", x: 0, y: 0, w: 200, title: "A" }] }] });
  const t = [...r.svg.matchAll(/<text[^>]*>([^<]*(?:<tspan[^>]*>[^<]*<\/tspan>[^<]*)*)<\/text>/g)].map((m) => m[1].replace(/<[^>]*>/g, "")).filter((x) => x.startsWith("Workbench"));
  check(t.length === 1 && t[0].endsWith("…") && long.startsWith(t[0].slice(0, -1)), "a long group title, one line cut with …: " + JSON.stringify(t));
  check(r.svg.includes(`<g><title>${long}</title>`), "...its whole title kept, as the group's <title> (UI-0CC-2)");
}
// round 0's 13: an edge's label wider than its notes is inside the SVG, not
// cut at its edge; and its plate is as wide as its text in the SVG's font
// (wide letters: wider than the estimate of 6.8 a character)
{
  const label = "WWWW MMMM a label much longer than the notes are wide";
  const r = boardSvg({ nodes: [{ id: "a", title: "A", w: 120 }, { id: "b", title: "B", w: 120 }], edges: [{ from: "a", to: "b", label }] });
  const vb = /viewBox="([^"]*)"/.exec(r.svg)[1].split(" ").map(Number);
  const m = new RegExp(`<rect x="([-\\d.]+)" y="[-\\d.]+" width="([\\d.]+)" height="18"[^>]*/><text[^>]*>${label}</text>`).exec(r.svg);
  check(m && Number(m[1]) >= vb[0] && Number(m[1]) + Number(m[2]) <= vb[0] + vb[2], "a label wider than its notes: inside the SVG's view: " + JSON.stringify([m?.slice(1), vb]));
  check(m && Number(m[2]) > label.length * 6.8 + 10, "...its plate as wide as its text in DejaVu Sans, not the estimate: " + m?.[2]);
}
// round 0's 10: a link shown as its words on the board are (a GitHub file's
// path; else the address without its scheme), and when too long for its
// note, cut at its start, its end (the file's name) kept
{
  const r = boardSvg({ refBase: "https://github.com/sagemathinc/sagebrush/blob/master/", nodes: [{ id: "a", title: "A", ref: "lib/_special.py" }, { id: "b", title: "B", ref: "web/board/some/very/deep/directory/structure/with/a-long-file-name.ts" }, { id: "c", title: "C", ref: "https://example.com/docs/page%20one.html" }] });
  const refs = [...r.svg.matchAll(/>(↗[^<]*)</g)].map((m) => m[1]);
  check(refs[0] === "↗ lib/_special.py", "a ref under a GitHub refBase: its path as written: " + refs[0]);
  check(refs[1]?.startsWith("↗ …") && refs[1].endsWith("a-long-file-name.ts"), "a long one: cut at its start, its file's name kept: " + refs[1]);
  check(refs[2] === "↗ example.com/docs/page one.html", "another address: without its scheme, decoded: " + refs[2]);
}

console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL", f.slice(0, 600));
process.exit(fails.length ? 1 : 0);
