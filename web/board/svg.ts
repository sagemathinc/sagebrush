// A board as one SVG file, without a browser (the CLI's `sagebrush board
// render --svg`): the board's own layout and edge routes (doc.ts), its
// groups and edges as the print view draws them (print.ts backShapes),
// notes as their outlines with their text as SVG text, pen strokes and
// stickers.  Text is measured with DejaVu Sans's widths (Verdana's are
// close), the font the file names, so it is wrapped where it fits; math
// typeset as SVG by the renderer the caller gives (`math`: the CLI's,
// src/board-math.ts), else shown as its TeX; a picture whose bytes are in
// the file (a raster data: URL, or an SVG one) as an <image>, else as a box
// saying so; a code item's outputs as its stored preview has them (text, and
// its one picture), else a line saying they are not stored.
//
// Every text in a board is untrusted: it is only ever character data or a
// quoted attribute, escaped, with characters XML does not allow dropped;
// no element of the document's choosing, no link, no style, no
// foreignObject.  A picture is an <image> whose href is a data: URL only:
// a raster one (PNG, JPEG, GIF or WebP, as image-size.ts reads it) or an
// SVG one in its one form, base64 (pictureUrl), within the board's pixel
// budget.  The SVG's text never enters this file's markup: as an <image>,
// a viewer shows it in its secure mode (no script, nothing loaded from
// elsewhere, SVG 2 section 2.3), so nothing in the file loads from anywhere.  Colors are the document's, which cleanDoc has made
// colors.  Typeset math is the renderer's own paths, which it has checked.

import type { Token, Tokens } from "marked";
import { newLexer } from "../markdown-lexer";
import { cleanDoc, isRound, layout, lookOf, onlyImage, pageView, refLabel, type BoardDoc, type Measure, type MeasuredNote } from "./doc";
import { backShapes, edgeLabelBox, xmlEscape } from "./print";
import { inkPath } from "./ink";
import { iconEmoji } from "./stickers";
import type { Item } from "./board";
import { previewLabel, type Preview } from "./preview";
import { TITLE_MATH, plainTitle } from "./title";
import { PixelBudget, hasPixels, imageSize, pictureKey, pictureSize, pictureUrl, svgAspect, svgDataUrl, svgText } from "../image-size";

// ---- text: its widths ------------------------------------------------------

// advance widths, thousandths of the size, of " " to "~" (DejaVu Sans, and bold)
const REG = [318, 401, 460, 838, 636, 950, 780, 275, 390, 390, 500, 838, 318, 361, 318, 337, 636, 636, 636, 636, 636, 636, 636, 636, 636, 636, 337, 337, 838, 838, 838, 531, 1000, 684, 686, 698, 770, 632, 575, 775, 752, 295, 295, 656, 557, 863, 748, 787, 603, 787, 695, 635, 611, 732, 684, 989, 685, 611, 685, 390, 337, 390, 838, 500, 500, 613, 635, 550, 635, 615, 352, 635, 634, 278, 278, 579, 278, 974, 634, 612, 635, 635, 411, 521, 392, 634, 592, 818, 592, 592, 525, 636, 337, 636, 838];
const BOLD = [348, 456, 521, 838, 696, 1002, 872, 306, 457, 457, 523, 838, 380, 415, 380, 365, 696, 696, 696, 696, 696, 696, 696, 696, 696, 696, 400, 400, 838, 838, 838, 580, 1000, 774, 762, 734, 830, 683, 683, 821, 837, 372, 372, 775, 637, 995, 837, 850, 733, 850, 770, 720, 682, 812, 774, 1103, 771, 724, 725, 457, 365, 457, 838, 500, 500, 675, 716, 593, 716, 678, 435, 716, 712, 343, 343, 665, 343, 1042, 712, 687, 716, 716, 493, 595, 478, 712, 652, 924, 645, 652, 582, 712, 365, 712, 838];
const MONO = 602;
// (wide: East Asian scripts and emoji, a full em)
const wide = (c: number) => (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f000 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd);
const emoji = (c: number) => c >= 0x1f000 && c <= 0x1faff;
// (code's characters a grapheme each, as drawn: a kana and its voicing mark, an emoji and its selector or skin tone, a
//  flag's two letters, a character outside the BMP, one glyph)
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function graphemes(t: string): string[] {
  if (/^[\x00-\x7f]*$/.test(t)) return [...t];
  // Segmenter groups consecutive leading jamo. Without a vowel each consonant
  // has its own advance and can wrap independently.
  return [...GRAPHEMES.segment(t)].flatMap(({ segment: g }) =>
    g.length > 1 && jamoLead(g.codePointAt(0)!) && [...g].every((ch) => jamoLead(ch.codePointAt(0)!)) ? [...g] : [g]);
}
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;
// (a grapheme of code: its width, thousandths of the size, as Chrome draws it in the monospace font and its fallbacks
//  (Noto Sans CJK, Noto Color Emoji): a CJK character a full em, a Hangul syllable 0.92 of one, an emoji 1.248; and
//  whether it is known, ASCII or CJK (an emoji's font differs from system to system); another character a cell each, as before)
//  (an emoji asked for as text, U+FE0E, or a syllable of conjoining jamo: drawn by the monospace font, a cell each, as
//  before; skin tones not after an emoji they modify: each one an emoji of its own)
//  (a conjoining-jamo syllable after a precomposed Hangul syllable on the same line, though: the syllable has already
//  put the run in the Korean fallback font, which composes the jamo into one syllable of 0.92 em, as Chrome draws
//  "한글: " and three such syllables on one line where three cells a syllable wrapped them early, #13963; on their
//  own the jamo stay a cell each, three to a line in a detail, as before. Its width is still not known for the cut
//  check: which font a viewer's monospace stack falls back to is theirs)
const MODIFIER = /\p{Emoji_Modifier}/u, MODIFIED = /\p{Emoji_Modifier_Base}/u;
const jamoLead = (c: number) => (c >= 0x1100 && c <= 0x115f) || (c >= 0xa960 && c <= 0xa97f);
const jamoRest = (c: number) => (c >= 0x1160 && c <= 0x11ff) || (c >= 0xd7b0 && c <= 0xd7ff);
const hangulSyllable = (c: number) => c >= 0xac00 && c <= 0xd7a3;
// (in code a Hangul label ending in a colon keeps the narrower advance through
//  spaces before its first word. Other separators still allow syllable composition)
type Hangul = false | "adjacent" | "label" | "separated";
function hangulAfter(hangul: Hangul, t: string, mono = false): Hangul {
  for (const ch of t) {
    const c = ch.codePointAt(0)!;
    if (hangulSyllable(c)) hangul = "adjacent";
    else if (!hangul) continue;
    else if (mono && ch === ":" && hangul === "adjacent") hangul = "label";
    else if (ch === " " && hangul === "label") continue;
    else if (jamoLead(c) || jamoRest(c)) {
      if (hangul === "label") hangul = "adjacent";
    } else if (EMOJI.test(ch) || /\p{Symbol}/u.test(ch)) hangul = false;
    else if (/\p{Letter}/u.test(ch) && !/\p{Script=Hangul}/u.test(ch)) hangul = false;
    else hangul = "separated";
  }
  return hangul;
}
const leadWidth = (hangul: Hangul) => hangul === "adjacent" || hangul === "label" ? 790 : 1000;
const composedJamo = (g: string) => { const cs = [...g]; return cs.length > 1 && jamoLead(cs[0].codePointAt(0)!) && cs.slice(1).every((ch) => jamoRest(ch.codePointAt(0)!)); };
function monoGlyph(g: string, hangul: Hangul = false): { w: number; known: boolean } {
  const c = g.codePointAt(0)!, cs = [...g];
  if (EMOJI.test(g) && !g.includes("\uFE0E")) return { w: 1248 * Math.max(1, cs.filter((x, k) => MODIFIER.test(x) && !(k && MODIFIED.test(cs[k - 1]))).length + (MODIFIER.test(cs[0]) ? 0 : 1)), known: false };
  if (hangul && composedJamo(g)) return { w: 920, known: false };
  if (jamoLead(c) && cs.length === 1) return { w: leadWidth(hangul), known: true };
  if (wide(c) && !emoji(c) && !jamoLead(c)) return { w: hangulSyllable(c) ? 920 : 1000, known: true };
  return { w: MONO * [...g].length, known: /^[\x20-\x7e]$/.test(g) };
}
// (a run's `h`: the Korean fallback is active in this font on this line)
interface Run { t: string; b?: boolean; i?: boolean; m?: boolean; h?: Hangul; math?: MathSvg }
const sameFont = (a: Run, b: Run) => !a.b === !b.b && !a.i === !b.i && !a.m === !b.m;
/** Math typeset as SVG (src/board-math.ts): its viewBox and inside, and its
 * width, height and depth below the baseline, in pixels. */
export interface MathSvg { viewBox: string; inner: string; w: number; h: number; d: number }
export type MathRenderer = (tex: string, display: boolean, size: number) => MathSvg | null;
// (the renderer of the board being drawn, and its formulas so far, by size
// and TeX; whether one stayed TeX: boardSvg sets them)
let mathOf: MathRenderer | null = null, mathCache = new Map<string, MathSvg | null>(), mathTex = false;
function typeset(m: string, size: number): MathSvg | null {
  if (!mathOf) { mathTex = true; return null; }
  const display = m.startsWith("$$"), tex = m.slice(display ? 2 : 1, display ? -2 : -1), key = `${display ? "D" : "I"}${size}\u0000${tex}`;
  if (!mathCache.has(key)) mathCache.set(key, mathOf(tex, display, size));
  const r = mathCache.get(key)!;
  if (!r) mathTex = true;
  return r;
}
function width(r: Run, size: number): number {
  if (r.math) return r.math.w;
  if (r.m) {
    let w = 0, hangul: Hangul = r.h ?? false;
    for (const g of graphemes(r.t)) { w += monoGlyph(g, hangul).w; hangul = hangulAfter(hangul, g, true); }
    return (w * size) / 1000;
  }
  // (text: a cell a jamo too, unless a precomposed syllable earlier on this line puts them in the
  //  Korean fallback font, above; a composed syllable a full em here)
  let w = 0, hangul: Hangul = r.h ?? false, composing = false;
  const chars = [...r.t];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i].codePointAt(0)!;
    if (jamoRest(c) && composing) { hangul = hangulAfter(hangul, chars[i]); continue; }
    const syllable = jamoLead(c) && jamoRest(chars[i + 1]?.codePointAt(0) ?? 0);
    composing = !!hangul && syllable;
    if (jamoLead(c)) w += syllable ? (composing ? 1000 : MONO) : leadWidth(hangul);
    else if (jamoRest(c)) w += MONO;
    else w += c >= 32 && c <= 126 ? (r.b ? BOLD : REG)[c - 32] : wide(c) ? 1000 : r.b ? 700 : 640;
    hangul = hangulAfter(hangul, chars[i]);
  }
  return (w * size) / 1000;
}
// (a run's glyphs as drawn: its advance, and where its last glyph with ink ends (not a blank's): code a grapheme at a
//  time at its width as measured (monoGlyph), but for the fullwidth signs (U+FFE0 to U+FFE6), drawn a full em by the
//  fallback font where the measure counts them at the monospace advance; an ideograph's, a kana's or a Hangul syllable's
//  ink a twentieth of an em in from its side (a fullwidth letter's or sign's, an emoji's, to its side))
const inset = (c: number) => (c >= 0x3040 && c <= 0x30ff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0x20000 && c <= 0x3fffd);
function inkRun(r: Run, size: number): [number, number] {
  if (r.math) return [r.math.w, r.math.w];
  if (!r.m) return [width(r, size), width({ ...r, t: r.t.trimEnd() }, size)];
  let w = 0, end = 0, hangul: Hangul = r.h ?? false;
  for (const g of graphemes(r.t)) {
    const c = g.codePointAt(0)!, composed = hangul && composedJamo(g);
    w += c >= 0xffe0 && c <= 0xffe6 ? 1000 * [...g].length : monoGlyph(g, hangul).w;
    if (!/^\s+$/u.test(g)) end = w - (inset(c) || composed ? 50 : 0);
    hangul = hangulAfter(hangul, g, true);
  }
  return [(w * size) / 1000, (end * size) / 1000];
}

// ---- text: Markdown as lines -----------------------------------------------

/** A line of text: its runs, size, height, and where it starts (left, or
 * centered); `base`: its baseline from its top, when math makes it taller. */
// (a table's row: its cells at their columns' x, and the grid's columns, xs, from 0 to the table's width)
interface Cell { lines: Line[]; x: number; w: number; align: "left" | "center" | "right" }
interface Line { runs: Run[]; size: number; lh: number; indent: number; gap: number; color?: string; box?: "code"; rule?: boolean; base?: number; cells?: Cell[]; grid?: { xs: number[]; top: boolean; head: boolean }; pic?: { src: string; w: number } }
const FONT = 14, LH = 1.45;
// (a table's cell: its padding; its grid's lines, the header's rule)
const CELL_X = 6, CELL_Y = 3, GRID = "#c8ccd2", GRID_HEAD = "#8a9099";
// (a note's detail: board.css's --board-detail-ink, and its dashed rule's --board-border-strong)
const DETAIL_INK = "#3a4436", DETAIL_RULE = "rgba(0,0,0,.18)";
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
  const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
// (math kept as its TeX: never read as Markdown)
const MATH = /\$\$[\s\S]+?\$\$|\$[^$\n]+\$/g;

function inline(tokens: Token[] | undefined, style: Omit<Run, "t">, math: string[], out: Run[], size = FONT) {
  for (const t of tokens ?? []) {
    const back = (s: string) => s.replace(/\u0000(\d+)\u0000/g, (_, k) => math[Number(k)]);
    // (text with math: the math typeset, a run of its own, if it can be;
    // else its TeX in the text, as before, so wrapped as one word with what touches it)
    const text = (s: string, st: Omit<Run, "t">) => {
      let acc = "";
      for (const [k, piece] of s.split(/\u0000(\d+)\u0000/).entries()) {
        if (k % 2 === 0) { acc += piece; continue; }
        const tex = math[Number(piece)], m = typeset(tex, size);
        if (!m) { acc += tex; continue; }
        if (acc) out.push({ ...st, t: acc });
        acc = "";
        out.push({ ...st, t: tex, math: m });
      }
      if (acc) out.push({ ...st, t: acc });
    };
    switch (t.type) {
      case "strong": inline(t.tokens, { ...style, b: true }, math, out, size); break;
      case "em": inline(t.tokens, { ...style, i: true }, math, out, size); break;
      case "del": case "link": inline(t.tokens, style, math, out, size); break;
      case "codespan": out.push({ ...style, m: true, t: back(t.text) }); break;
      case "image": out.push({ ...style, i: true, t: `[${back(t.text) || "picture"}]` }); break;
      case "br": out.push({ t: "\n" }); break;
      // (HTML: not shown, as on the board)
      case "html": break;
      default:
        if ("tokens" in t && t.tokens?.length) inline(t.tokens, style, math, out, size);
        else text(decode((t as Tokens.Text).text ?? ""), style);
    }
  }
}

/** A title as runs: its math typeset, as on the board (board.ts titleEl), each formula a run of its own; one that can't
 * be, as it is written. */
function titleRuns(title: string, size: number, style: Omit<Run, "t">): Run[] {
  const out: Run[] = [];
  let text = "", last = 0;
  for (const m of title.matchAll(TITLE_MATH)) {
    const math = typeset(`$${(m[1] ?? m[2]).trim()}$`, size);
    text += title.slice(last, m.index) + (math ? "" : m[0]);
    last = m.index + m[0].length;
    if (!math) continue;
    if (text) out.push({ ...style, t: text });
    text = "";
    out.push({ ...style, t: m[0], math });
  }
  text += title.slice(last);
  if (text || !out.length) out.push({ ...style, t: text });
  return out;
}

/** Markdown (a note's text) as lines at most `w` wide; `plain`: a title, text as it is but for its math. */
function lines(md: string, w: number, size = FONT, color?: string, plain?: Omit<Run, "t">): Line[] {
  const math: string[] = [];
  const src = plain ? md : md.replace(MATH, (m) => `\u0000${math.push(m) - 1}\u0000`);
  const restore = (s: string) => s.replace(/\u0000(\d+)\u0000/g, (_, k) => math[Number(k)]);
  const out: Line[] = [];
  const block = (tokens: Token[], indent: number) => {
    for (const t of tokens) {
      const gap = out.length ? 6 : 0;
      if (t.type === "space" || t.type === "hr") continue;
      if (t.type === "heading") { const s = t.depth <= 1 ? size + 4 : t.depth === 2 ? size + 2 : size + 1; flow(runsOf(t.tokens, { b: true }, s), w - indent, s, indent, gap); }
      else if (t.type === "paragraph" || t.type === "text") flow(runsOf(t.tokens ?? [{ type: "text", raw: t.raw, text: t.text } as Token], {}), w - indent, size, indent, gap);
      else if (t.type === "list") {
        t.items.forEach((item: Tokens.ListItem, k: number) => {
          const mark = t.ordered ? `${(Number(t.start) || 1) + k}. ` : "• ";
          const first = out.length;
          block(item.tokens, indent + 18);
          if (out.length > first) { out[first].runs.unshift({ t: mark }); out[first].indent -= width({ t: mark }, size); if (k) out[first].gap = 2; }
        });
      } else if (t.type === "code") {
        const cs = size - 2;
        restore(t.text).replace(/\t/g, "    ").split("\n").forEach((l: string, k: number) => flow([{ t: l || " ", m: true }], w - indent - 12, cs, indent + 6, k ? 0 : gap, "code"));
      } else if (t.type === "blockquote") block(t.tokens ?? [], indent + 12);
      else if (t.type === "table") table(t as Tokens.Table, indent, gap); else if (t.type === "html") continue;
      else if ("tokens" in t && t.tokens) block(t.tokens as Token[], indent);
    }
  };
  const runsOf = (tokens: Token[] | undefined, style: Omit<Run, "t">, s = size) => { const r: Run[] = []; inline(tokens, style, math, r, s); return r; };
  // (a table, as the board draws one: a grid of cells, its header row bold and ruled off, each column as wide as its
  // widest cell, all narrowed together to fit the note, a cell's text then wrapped in it, each cell aligned as its
  // column's :--- / :---: / ---: says; codex friction P10a)
  const table = (t: Tokens.Table, indent: number, gap: number) => {
    const n = t.header.length;
    const cellRuns = (cells: Tokens.TableCell[], b: boolean) => Array.from({ length: n }, (_, k) => runsOf(cells[k]?.tokens, b ? { b: true } : {}));
    const rows = [cellRuns(t.header, true), ...t.rows.map((r) => cellRuns(r, false))];
    const natural = (rs: Run[]) => rs.reduce((a, r) => a + (r.math ? r.math.w : width(r, size)), 0);
    // (the widths as a browser lays out a table on its own: each column at most as wide as its widest cell, and at
    // least as its longest word; when they don't all fit at their widest, the room past the words' share is given
    // out as each column wants more)
    const longest = (rs: Run[]) => Math.max(0, ...rs.flatMap((r) => {
      if (r.math) return [r.math.w];
      return r.t.split(/\s+/).map((t) => width({ ...r, t }, size));
    }));
    const most = Array.from({ length: n }, (_, k) => Math.max(...rows.map((r) => natural(r[k]))) + 2 * CELL_X);
    // A word measured alone can be wider than the cell where its jamo compose.
    const least = most.map((max, k) => Math.min(max, Math.max(...rows.map((r) => longest(r[k]))) + 2 * CELL_X));
    const room = w - indent, sum = (a: number[]) => a.reduce((x, c) => x + c, 0);
    let cw = most;
    if (sum(most) > room) {
      const spare = room - sum(least), want = sum(most) - sum(least);
      cw = spare <= 0 ? least.map((c) => (c * room) / sum(least)) : least.map((c, k) => c + ((most[k] - least[k]) * spare) / want);
    }
    const xs = [0];
    for (const c of cw) xs.push(xs[xs.length - 1] + c);
    rows.forEach((cells, k) => {
      // (each cell's text wrapped at its column's width, as the rest of a note's text is; the row as tall as its tallest)
      const ls = cells.map((runs, j) => { const into: Line[] = []; flow(runs.length ? runs : [{ t: " " }], Math.max(1, cw[j] - 2 * CELL_X + 0.01), size, 0, 0, undefined, into); return into; });
      out.push({ runs: [], size, lh: Math.max(...ls.map(heightOf)) + 2 * CELL_Y, indent, gap: k ? 0 : gap, color,
        cells: ls.map((lines, j) => ({ lines, x: xs[j], w: cw[j], align: t.align[j] ?? "left" })), grid: { xs, top: k === 0, head: k === 0 } });
    });
  };
  // (runs wrapped into lines at width ww: at spaces, a word longer than a line at a character)
  const flow = (runs: Run[], ww: number, s: number, indent: number, gap: number, box?: "code", into: Line[] = out) => {
    let line: Run[] = [], used = 0, first = true, hangul: Hangul = false;
    const end = () => {
      // (math taller than the text: the line as tall as it, its baseline lower)
      const ms = line.filter((r) => r.math).map((r) => r.math!);
      const above = Math.max(s * LH * 0.74, ...ms.map((m) => m.h - m.d + 3)), below = Math.max(s * LH * 0.26, ...ms.map((m) => m.d + 3));
      into.push({ runs: line, size: s, lh: ms.length ? above + below : s * LH, indent, gap: first ? gap : 0, color, ...(box ? { box } : {}), ...(ms.length ? { base: above } : {}) });
      line = []; used = 0; first = false; hangul = false;
    };
    for (const r of runs) {
      if (r.t === "\n") { end(); continue; }
      // (a formula: never broken; displayed math on a line of its own)
      if (r.math) {
        const display = r.t.startsWith("$$");
        if (used && (display || used + r.math.w > ww)) { while (line.length && /^ $/.test(line[line.length - 1].t)) { used -= width(line.pop()!, s); } end(); }
        line.push(r);
        used += r.math.w;
        hangul = false; // (a formula ends the SVG text element)
        if (display) end();
        continue;
      }
      // (code: broken at its spaces only, as pre-wrap does; an ideographic space, U+3000, a character of its own)
      // (a precomposed syllable puts the following jamo in the Korean fallback font, even across
      //  spaces; a word moved to a line of its own measured afresh, its conjoining jamo a cell each)
      if (line.length && !sameFont(line[line.length - 1], r)) hangul = false;
      for (const piece of r.t.split(box === "code" ? /( +)/ : /(\s+)/)) {
        if (!piece) continue;
        const space = box === "code" ? /^ +$/.test(piece) : /^\s+$/.test(piece);
        // (what touches a formula's end, its punctuation: never at the start of the next line)
        const glued = !space && line.length > 0 && !!line[line.length - 1].math;
        // (code keeps its spaces as they are, at a line's start too: its indentation)
        const p: Run = { ...r, t: space && box !== "code" ? " " : piece, ...(hangul ? { h: hangul } : {}) };
        let pw = width(p, s);
        if (space) {
          if ((used || box === "code") && used + pw <= ww) { line.push(p); used += pw; hangul = hangulAfter(hangul, p.t, p.m); }
          continue;
        }
        if (used + pw > ww && used && !glued) {
          while (line.length && /^ $/.test(line[line.length - 1].t)) { used -= width(line.pop()!, s); }
          end();
          if (p.h) { delete p.h; pw = width(p, s); }
        }
        // (a word wider than the line: broken, between graphemes)
        let gs = graphemes(p.t);
        while (pw > ww && gs.length > 1) {
          let k = 1;
          while (k < gs.length && width({ ...p, t: gs.slice(0, k + 1).join("") }, s) <= ww - used) k++;
          const head = gs.slice(0, k).join("");
          line.push({ ...p, t: head });
          end();
          delete p.h;
          gs = gs.slice(k);
          p.t = gs.join("");
          pw = width(p, s);
        }
        line.push(p);
        hangul = hangulAfter(hangul, p.t, p.m);
        used += pw;
      }
    }
    if (line.length || first) end();
  };
  if (plain) flow(titleRuns(md, size, plain), w, size, 0, 0);
  else block(newLexer({ gfm: true }).lex(src), 0);
  return out;
}
// a run's text cut to fit w, with an ellipsis
function ellipsis(r: Run, size: number, w: number): string {
  if (width(r, size) <= w) return r.t;
  const cs = [...r.t];
  while (cs.length && width({ ...r, t: cs.join("") + "…" }, size) > w) cs.pop();
  return cs.join("") + "…";
}
// runs cut to fit w in one line, with an ellipsis; a formula is shown whole or not at all
function ellipsisRuns(runs: Run[], size: number, w: number): Run[] {
  const widths = runs.map((x) => width(x, size)), sum = (k: number) => widths.slice(0, k).reduce((a, x) => a + x, 0);
  if (sum(runs.length) <= w) return runs;
  // (the runs from the start that fit whole with "…" after them, then as much of the next one's text as fits)
  const { math: _, ...style } = runs[0], dots = width({ ...style, t: "…" }, size);
  let k = 0;
  while (k < runs.length - 1 && sum(k + 1) + dots <= w) k++;
  const cut = runs[k], room = w - sum(k);
  const cs = cut.math ? [] : [...cut.t];
  while (cs.length && width({ ...style, t: cs.join("") + "…" }, size) > room) cs.pop();
  return [...runs.slice(0, k), { ...style, t: cs.join("") + "…" }];
}
// a run's text cut to fit w at its start, with an ellipsis: its end kept
function ellipsisStart(r: Run, size: number, w: number): string {
  if (width(r, size) <= w) return r.t;
  const cs = [...r.t];
  while (cs.length && width({ ...r, t: "…" + cs.join("") }, size) > w) cs.shift();
  return "…" + cs.join("");
}
const heightOf = (ls: Line[]) => ls.reduce((h, l) => h + l.lh + l.gap, 0);
const lineWidth = (l: Line) => l.indent + (l.grid ? l.grid.xs[l.grid.xs.length - 1] : l.runs.reduce((w, r) => w + width(r, l.size), 0));

// ---- notes: their boxes ----------------------------------------------------

const PAD_X = 10, PAD_Y = 8, TITLE = 15;
// (an outline other than a rectangle: its side padding, as board.css's)
const sidePad = (shape?: string) => (!shape || shape === "rect" || shape === "round" ? PAD_X : shape === "stadium" || shape === "circle" ? 18 : shape === "subroutine" ? 16 : shape === "cylinder" ? PAD_X : 26);
// a note's content: its title, text, code, picture and link, as lines at width w
function content(n: { title?: string; text?: string; code?: string; hideCode?: boolean; detail?: string; ref?: string; img?: { w: number; h: number }; preview?: Preview }, w: number): { ls: Line[]; pic?: number } {
  const ls: Line[] = [];
  if (n.title) ls.push(...lines(n.title.replace(/\n/g, " "), w, TITLE, undefined, { b: true }));
  let pic: number | undefined;
  if (n.img) pic = Math.round((w * n.img.h) / n.img.w);
  if (n.text) { const t = lines(n.text, w); if (t.length && ls.length) t[0].gap = 4; ls.push(...t); }
  if (n.code !== undefined && !n.hideCode) {
    // (the code, wrapped as the board's pre-wrap does: a fenced block, its fence longer than any run of backticks in it)
    const fence = "`".repeat(Math.max(3, ...[...n.code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    const cl = lines(`${fence}\n${n.code}\n${fence}`, w, 14.5);
    if (cl.length) cl[0].gap = ls.length ? 6 : 0;
    ls.push(...cl);
  }
  if (n.code !== undefined) ls.push(...outputLines(n.preview, w));
  // (its detail, as the board's .board-detail shows it close up: 11 px at line height 1.4, in its ink, under a dashed
  //  rule, 6 px of margin above the rule and 5 px of padding below it)
  if (n.detail) {
    // (its code at board.css's 10 px, .board-detail code and pre: narrower than laid out at 11, so nothing wraps anew)
    const d = lines(n.detail, w, 11, DETAIL_INK).map((l) => (l.base === undefined && !l.cells && !l.pic ? (l.box === "code" ? { ...l, size: 10, lh: 10 * 1.4 } : { ...l, lh: 11 * 1.4 }) : l));
    if (d.length) { d[0].gap = 12; d[0].rule = true; }
    ls.push(...d);
  }
  // (a link: one line, cut with an ellipsis, as on the board; text only)
  // (its words as on the board, and too long, its start cut, not its end: the file's name is the part a reader wants, round 0's 10)
  if (n.ref) ls.push({ runs: [{ t: "↗ " + ellipsisStart({ t: refLabel(n.ref), m: true }, 11, w - width({ t: "↗ ", m: true }, 11)), m: true }], size: 11, lh: 16, indent: 0, gap: 6, color: "#2a6f2f" });
  return { ls, pic };
}
// (a preview's picture: a raster of the types previews keep, its size from its header)
const PREVIEW_IMAGES = ["image/png", "image/jpeg", "image/webp"];
// a code item's outputs as its stored preview has them (preview.ts: text cut, at most one
// picture, cleaned when the file was read): text as code, stderr in the error color, the
// picture at most as wide as the note, and when they were computed; without a preview, a
// line saying they are on the board
function outputLines(p: Preview | undefined, w: number): Line[] {
  if (!p) return [{ runs: [{ t: "(output not stored)", i: true }], size: 11, lh: 16, indent: 0, gap: 4, color: "#667" }];
  const out: Line[] = [];
  const text = (t: string, color?: string) => {
    const body = t.replace(/\n$/, "");
    if (!body) return;
    const fence = "`".repeat(Math.max(3, ...[...body.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    const ls = lines(`${fence}\n${body}\n${fence}`, w, 13);
    if (ls.length) ls[0].gap = 4;
    if (color) for (const l of ls) l.color = color;
    out.push(...ls);
  };
  for (const o of p.outputs) {
    if (o.output_type === "stream") { text(o.text, o.name === "stderr" ? "#b3261e" : undefined); continue; }
    const type = PREVIEW_IMAGES.find((t) => typeof o.data[t] === "string"), size = type ? imageSize(type, o.data[type]) : null;
    if (type && size && size.w > 0 && size.h > 0) {
      const dw = Math.min(w, size.w);
      out.push({ runs: [], size: 11, lh: Math.round((dw * size.h) / size.w), indent: 0, gap: 6, pic: { src: `data:${type};base64,${o.data[type]}`, w: dw } });
      continue;
    }
    // (an SVG picture, as a preview keeps it (its text): as an <image> of its base64 data: URL, never its markup)
    const svg = typeof o.data["image/svg+xml"] === "string" ? svgDataUrl(o.data["image/svg+xml"]) : null, ss = svg ? pictureUrl(svg) : null, sz = ss ? pictureSize(ss.type, ss.base64) : null;
    if (svg && sz) {
      const dw = Math.min(w, sz.w);
      out.push({ runs: [], size: 11, lh: Math.round((dw * sz.h) / sz.w), indent: 0, gap: 6, pic: { src: svg, w: dw } });
      continue;
    }
    const t = o.data["text/plain"] ?? o.data["text/markdown"] ?? o.data["text/latex"];
    if (typeof t === "string") text(t);
  }
  out.push({ runs: [{ t: previewLabel(p).replace(/ Run to update\.$/, ""), i: true }], size: 11, lh: 16, indent: 0, gap: 4, color: "#667" });
  return out;
}
/** The measure layout() asks for: a note's height at a width, and its natural width. */
export const measure: Measure = Object.assign(
  (n: MeasuredNote, w: number) => {
    const inner = w - 2 * sidePad(n.shape) - 2, c = content({ ...n, img: n.img }, inner);
    return heightOf(c.ls) + (c.pic ? c.pic + 8 : 0) + 2 * PAD_Y + 2 + (n.shape === "cylinder" ? 10 : 0);
  },
  { width: (n: MeasuredNote, max: number) => Math.max(0, ...content(n, max - 2 * sidePad(n.shape) - 2).ls.map(lineWidth)) + 2 * sidePad(n.shape) + 2 },
);

// ---- the file --------------------------------------------------------------

// XML's characters only, escaped (text and quoted attributes alike; the print view's too)
const esc = xmlEscape;
// (a number written: finite, a tenth at most; places and sizes are clamped first, HARD-270-2)
const n1 = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : "0");
const LIM = 1e7;
const BG = "#fafaf7", TEXT = "#1d241a";

// (an outline's corners, as the note's polygon's points (x, y from its corner), or its rectangle's corner radii)
function outlineGeometry(it: Item): { pts: [number, number][] } | { rx: number; ry?: number } {
  const { w, h } = it;
  switch (it.shape ?? "rect") {
    case "diamond": return { pts: [[16, 0], [w - 16, 0], [w, h / 2], [w - 16, h], [16, h], [0, h / 2]] };
    case "hexagon": return { pts: [[12, 0], [w - 12, 0], [w, h / 2], [w - 12, h], [12, h], [0, h / 2]] };
    case "lean-right": return { pts: [[14, 0], [w, 0], [w - 14, h], [0, h]] };
    case "lean-left": return { pts: [[0, 0], [w - 14, 0], [w, h], [14, h]] };
    case "trapezoid": return { pts: [[14, 0], [w - 14, 0], [w, h], [0, h]] };
    case "inv-trapezoid": return { pts: [[0, 0], [w, 0], [w - 14, h], [14, h]] };
    case "flag": return { pts: [[0, 0], [w, 0], [w, h], [0, h], [14, h / 2]] };
    case "cylinder": return { rx: w / 2, ry: 14 };
    case "round": return { rx: 16 };
    // (board.css's 999px: half the shorter side)
    case "stadium": case "circle": return { rx: Math.min(w, h) / 2 };
  }
  return { rx: 8 };
}
// (a note's clip, as the board clips its box: its own corners (round, a stadium's or circle's ends, a cylinder's), so
//  nothing it holds shows past them; a polygon's text the board clips to its box of 8 px corners, as here)
function clipShape(it: Item): string {
  // (a picture alone keeps the 8 px clip it had: the board shows it square, whatever its note's outline)
  const g = outlineGeometry(it), c = "pts" in g || onlyImage(it) ? { rx: 8, ry: undefined } : g;
  return `<rect x="${n1(it.x)}" y="${n1(it.y)}" width="${n1(it.w)}" height="${n1(it.h)}" rx="${n1(c.rx)}"${c.ry !== undefined ? ` ry="${n1(c.ry)}"` : ""}/>`;
}
function outline(it: Item, fill: string): string {
  const { x, y, w, h } = it, s = it.shape ?? "rect", X = n1(x), Y = n1(y), W = n1(w), H = n1(h), g = outlineGeometry(it);
  if ("pts" in g) return `<polygon points="${g.pts.map(([a, b]) => `${n1(x + a)},${n1(y + b)}`).join(" ")}" fill="${fill}" stroke="#000" stroke-opacity=".28" stroke-width="1.2"/>`;
  const rx = g.rx;
  const box = `<rect x="${X}" y="${Y}" width="${W}" height="${H}" rx="${n1(rx)}" fill="${fill}" stroke="#000" stroke-opacity=".12"/>`;
  if (s === "cylinder") return `<rect x="${X}" y="${Y}" width="${W}" height="${H}" rx="${n1(w / 2)}" ry="14" fill="${fill}" stroke="#000" stroke-opacity=".12"/><path d="M${X} ${n1(y + 14)}A${n1(w / 2)} 14 0 0 0 ${n1(x + w)} ${n1(y + 14)}" fill="none" stroke="#000" stroke-opacity=".2"/>`;
  if (s === "subroutine") return box + `<path d="M${n1(x + 6)} ${Y}V${n1(y + h)}M${n1(x + w - 6)} ${Y}V${n1(y + h)}" stroke="#000" stroke-opacity=".4"/>`;
  return box;
}

// a run as a tspan (its style as attributes)
const tspan = (r: Run) => (r.b || r.i || r.m ? `<tspan${r.b ? ' font-weight="bold"' : ""}${r.i ? ' font-style="italic"' : ""}${r.m ? ' font-family="DejaVu Sans Mono, Menlo, Consolas, monospace"' : ""}>${esc(r.t)}</tspan>` : esc(r.t));

// (the board's pictures drawn so far, within the pixel budget the board itself keeps: boardSvg sets it)
let pixels = new PixelBudget();
// whether a picture's source may be drawn: a raster data: URL whose header gives a size, or an SVG one in its one
// form whose root does, within the budget, and with something after that header to draw
function picOk(src: string): boolean {
  const u = pictureUrl(src);
  return !!u && hasPixels(u.type, u.base64) && pixels.take(pictureSize(u.type, u.base64), pictureKey(src)) === null;
}
// runs from x on the baseline: runs of one style next to each other, one tspan; a formula, its own SVG, at the place
// the text before it ends, as the file's font measures it
function drawRuns(out: string[], ls: Run[], x: number, base: number, size: number, color?: string) {
  let runs: Run[] = [], rx = x, sx = x;
  const flush = () => { if (runs.length) out.push(`<text x="${n1(sx)}" y="${n1(base)}" font-size="${n1(size)}"${color ? ` fill="${color}"` : ""} xml:space="preserve">${runs.map(tspan).join("")}</text>`); runs = []; };
  for (const r of ls) {
    if (r.math) {
      flush();
      out.push(`<svg x="${n1(rx)}" y="${n1(base - (r.math.h - r.math.d))}" width="${n1(r.math.w)}" height="${n1(r.math.h)}" viewBox="${r.math.viewBox}" overflow="visible" color="${color ?? TEXT}">${r.math.inner}</svg>`);
      rx += r.math.w;
      sx = rx;
      continue;
    }
    const p = runs[runs.length - 1];
    if (p && sameFont(p, r)) p.t += r.t; else runs.push({ ...r });
    rx += width(r, size);
  }
  flush();
}
function textBlock(ls: Line[], x: number, y: number, w: number, center: boolean): string {
  const out: string[] = [];
  let at = y;
  for (const l of ls) {
    at += l.gap;
    // (a detail's rule: dashed, across the text's width, its 5 px of padding above the first line)
    if (l.rule) out.push(`<path d="M${n1(x)} ${n1(at - 5.5)}H${n1(x + w)}" fill="none" stroke="${DETAIL_RULE}" stroke-dasharray="3 3"/>`);
    // (a picture: an <image> of a raster data: URL, the only source a line's picture has)
    if (l.pic) {
      if (picOk(l.pic.src)) out.push(`<image x="${n1(x)}" y="${n1(at)}" width="${n1(l.pic.w)}" height="${n1(l.lh)}" href="${esc(l.pic.src)}"/>`);
      else out.push(`<rect x="${n1(x)}" y="${n1(at)}" width="${n1(l.pic.w)}" height="${n1(l.lh)}" rx="4" fill="#000" fill-opacity=".06"/>`);
      at += l.lh;
      continue;
    }
    if (l.box === "code") out.push(`<rect x="${n1(x)}" y="${n1(at)}" width="${n1(w)}" height="${n1(l.lh)}" fill="#000" fill-opacity=".05"/>`);
    const lw = lineWidth(l) - l.indent;
    const tx = center ? x + (w - lw) / 2 : x + l.indent;
    const base = at + (l.base ?? l.lh * 0.74);
    if (l.cells && l.grid) {
      // (a table's row: its grid's lines, the header's rule darker, then each cell's runs, cut to the cell)
      const { xs } = l.grid, right = tx + xs[xs.length - 1], bottom = at + l.lh;
      // (as paths, the one element the file's lines are: its top if first, its columns' edges, its bottom; the
      // header's bottom its own, darker and heavier)
      const d = (l.grid.top ? `M${n1(tx)} ${n1(at)}H${n1(right)}` : "") + xs.map((gx) => `M${n1(tx + gx)} ${n1(at)}V${n1(bottom)}`).join("") + (l.grid.head ? "" : `M${n1(tx)} ${n1(bottom)}H${n1(right)}`);
      out.push(`<path d="${d}" fill="none" stroke="${GRID}"/>`);
      if (l.grid.head) out.push(`<path d="M${n1(tx)} ${n1(bottom)}H${n1(right)}" fill="none" stroke="${GRID_HEAD}" stroke-width="1.5"/>`);
      for (const c of l.cells) {
        const room = c.w - 2 * CELL_X;
        let cy = at + CELL_Y;
        for (const cl of c.lines) {
          const used = lineWidth(cl);
          const cx = tx + c.x + CELL_X + (c.align === "center" ? (room - used) / 2 : c.align === "right" ? room - used : 0);
          drawRuns(out, cl.runs, cx, cy + (cl.base ?? cl.lh * 0.74), cl.size, l.color);
          cy += cl.lh;
        }
      }
      at += l.lh;
      continue;
    }
    drawRuns(out, l.runs, tx, base, l.size, l.color);
    at += l.lh;
  }
  return out.join("");
}

/** A page of a board (the first, by default) as an SVG file; `left`: what
 * it shows only in part; `overflow`: the notes whose text does not fit
 * their box (one of a given size, cut there as on the board). */
// (an edge's label's plate: its 12 px text as DejaVu Sans sets it, and a margin)
const labelPlate = (label: string) => width({ t: label }, 12) + 10;
export function boardSvg(doc: BoardDoc, o: { page?: number; math?: MathRenderer } = {}): { svg: string; left: string[]; overflow: string[] } {
  mathOf = o.math ?? null;
  mathCache = new Map();
  mathTex = false;
  pixels = new PixelBudget();
  try { return drawBoard(doc, o); } finally { mathOf = null; mathCache = new Map(); pixels = new PixelBudget(); }
}
// (the code items' stored previews, by id: the layout's items don't carry them)
function previewsOf(v: BoardDoc): Map<string, Preview> {
  const previews = new Map<string, Preview>();
  const walk = (ns: readonly any[] | undefined) => { for (const n of ns ?? []) { if (n?.kind === "group") walk(n.children); else if (n?.preview && n.code !== undefined) previews.set(n.id, n.preview); } };
  walk(v.nodes);
  return previews;
}
// (a note's side padding: the layout's for a stadium or circle it sized to fit, else its outline's, as board.css's)
const notePad = (it: Item) => (it.kind === "note" && it.pad ? it.pad : sidePad(it.shape));
// (how far a line's glyphs reach, as drawn from where its measure puts its start: its runs' ink from its indent, or,
//  centered, from half its measured width left of the center, as far as that start at least; as drawRuns draws them,
//  the text after a formula from where the measure puts it; a table's grid, or its cells' glyphs, if further)
// (where a table's cell's line is drawn from, from the table's left, as textBlock draws it)
const cellAt = (c: Cell, cl: Line) => { const room = c.w - 2 * CELL_X, used = lineWidth(cl); return c.x + CELL_X + (c.align === "center" ? (room - used) / 2 : c.align === "right" ? room - used : 0); };
function inkOf(l: Line): number {
  let reach = 0;
  if (l.grid) {
    reach = lineWidth(l) - l.indent;
    for (const c of l.cells ?? []) for (const cl of c.lines) reach = Math.max(reach, cellAt(c, cl) + inkOf(cl));
    return reach;
  }
  let x = 0, sx = 0, p = 0;
  for (const r of l.runs) {
    const [adv, end] = inkRun(r, l.size);
    if (r.math) { x += adv; reach = Math.max(reach, x); sx = x; p = 0; continue; }
    reach = Math.max(reach, sx + p + end);
    p += adv;
    x += width(r, l.size);
  }
  return reach;
}
const inkHalf = (l: Line) => { const lw = lineWidth(l) - l.indent; return Math.max(lw / 2, inkOf(l) - lw / 2); };
const noteContent = (it: Item, preview?: Preview) => content({ title: it.title, text: it.text, code: it.code, hideCode: it.hideCode, detail: it.detail, ref: it.ref, img: it.image, preview }, it.w - 2 * notePad(it) - 2);
// (whether a note's content is cut by its box: too tall or too wide for it, or, a stadium or circle, out past its round
//  ends; a shape's lines are drawn centered, without their indent; a stadium or circle too tall for its box not cut when
//  its lines are all ASCII or CJK code whose glyphs are inside its outline, the rest cut as in a box; or a line's glyphs
//  out past its box's side, where the SVG clips them. A picture alone never: drawn as the picture filling its box,
//  whatever its outline, as board.css's .board-picture)
function noteCut(it: Item, c: { ls: Line[]; pic?: number }): boolean {
  if (onlyImage(it)) return false;
  const sp = notePad(it), t = heightOf(c.ls) + (c.pic ? c.pic + 8 : 0), round = it.kind === "note" && isRound(it.shape);
  const tall = t + 2 * PAD_Y + 2 + (it.shape === "cylinder" ? 10 : 0) > it.h + 0.5;
  return (!round && tall) || c.ls.some((l) => lineWidth(l) - (it.shape ? l.indent : 0) > it.w - 2 * sp - 2 + 0.5) || c.ls.some((l) => (it.shape ? it.w / 2 + inkHalf(l) : sp + 1 + l.indent + inkOf(l)) > it.w + 0.5) || (round && roundCut(it, c, sp, tall));
}
// (a code line of ASCII and CJK only: drawn in the monospace font its measure counts, CJK a full em in its fallback,
//  so its glyphs are where it's measured, centered; a line with any other character is drawn partly in a fallback font
//  of widths not known here)
const knownCode = (l: Line) => l.box === "code" && !l.pic && l.runs.every((r) => r.m && !r.math && graphemes(r.t).every((g) => monoGlyph(g).known));
// (whether a stadium's or circle's content, centered as drawn, has a corner out past its corners of radius half its
//  shorter side (board.css's 999px): each text line its own width, an ASCII or CJK code line its glyphs', a picture or
//  another code line the whole text width; and any line but a picture its glyphs' reach from its drawn start, from above
//  its baseline by more than a capital's height to below it by a descender's (a table's cells' lines, each its own, in its
//  row); and, its content too tall for its box (`tall`), whether it is more than ASCII or CJK code lines whose glyphs are
//  inside the outline, to the pixel (a picture's, a text line's or another fallback font's extent not known here so well,
//  an underscore's ink down to the descender's depth)
function roundCut(it: Item, c: { ls: Line[]; pic?: number }, sp: number, tall: boolean): boolean {
  const w = it.w - 2 * sp - 2, r = Math.min(it.w, it.h) / 2, t = heightOf(c.ls) + (c.pic ? c.pic + 8 : 0);
  const out = (half: number, y0: number, y1: number, tol = 0.5) => {
    const dx = Math.max(0, half - (it.w / 2 - r)), dy = Math.max(0, Math.max(Math.abs(y0), Math.abs(y1)) - (it.h / 2 - r));
    return dx * dx + dy * dy > (r + tol) ** 2;
  };
  // (from the content's top, as the note's center sees it)
  let at = Math.max(PAD_Y + 1, (it.h - t) / 2) - it.h / 2;
  if (c.pic) { if (tall || out(w / 2, at, at + c.pic)) return true; at += c.pic + 8; }
  for (const l of c.ls) {
    at += l.gap;
    // (an ASCII or CJK code line counts its glyphs, not its box's shading: the clip cutting only the shading cuts nothing of
    //  the text; its width as measured, from above its baseline by more than a capital's height to below it by a descender's;
    //  any other code line its box, the whole text width and its line's height)
    if (knownCode(l)) {
      const b = at + (l.base ?? l.lh * 0.74);
      if (out((lineWidth(l) - l.indent) / 2, b - 0.88 * l.size, b + 0.24 * l.size, tall ? 0 : 0.5)) return true;
    } else {
      const b = at + (l.base ?? l.lh * 0.74);
      if (tall || out(l.pic || l.box === "code" ? w / 2 : (lineWidth(l) - l.indent) / 2, at, at + l.lh)) return true;
      if (!l.pic && !l.grid && out(inkHalf(l), b - 0.88 * l.size, b + 0.24 * l.size)) return true;
      // (a table: each cell's line its glyphs' reach from where it's drawn, at its own glyphs' height in its row)
      if (l.grid) {
        const gw = lineWidth(l) - l.indent;
        for (const c of l.cells ?? []) {
          let cy = at + CELL_Y;
          for (const cl of c.lines) {
            const cb = cy + (cl.base ?? cl.lh * 0.74);
            if (out(Math.max(gw / 2, cellAt(c, cl) + inkOf(cl) - gw / 2), cb - 0.88 * cl.size, cb + 0.24 * cl.size)) return true;
            cy += cl.lh;
          }
        }
      }
    }
    at += l.lh;
  }
  return false;
}
/** The notes of page `page` (0-based) of a cleaned board whose content the SVG export would cut (its overflow list),
 * with their sizes: for `board check`, without drawing. */
export function cutNotes(d: BoardDoc, page: number, o: { math?: MathRenderer } = {}): { id: string; shape?: string; w: number; h: number }[] {
  mathOf = o.math ?? null;
  mathCache = new Map();
  try {
    const v = pageView(d, page), previews = previewsOf(v);
    return layout(v, measure, { deferRoutes: true }).items.filter((it) => (it.kind === "note" || it.kind === "shape") && noteCut(it, noteContent(it, it.code !== undefined ? previews.get(it.id) : undefined))).map((it) => ({ id: it.id, shape: it.shape, w: it.w, h: it.h }));
  } finally { mathOf = null; mathCache = new Map(); }
}
function drawBoard(doc: BoardDoc, o: { page?: number }): { svg: string; left: string[]; overflow: string[] } {
  const d = cleanDoc(doc), v = pageView(d, o.page ?? 0), left = new Set<string>(), overflow: string[] = [];
  const { items, edges } = layout(v, measure);
  // (places within ten million, sizes from 1 to ten million: a board's
  // numbers, however large, never make a number SVG cannot use, HARD-270-2)
  let clamped = false;
  const c = (v: number, lo = -LIM, hi = LIM) => { const r = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0; if (r !== v) clamped = true; return r; };
  for (const it of items) {
    it.x = c(it.x); it.y = c(it.y); it.w = c(it.w, 1); it.h = c(it.h, 1);
    if (it.outline) it.outline = it.outline.map((p) => c(p));
  }
  for (const e of edges) {
    if (e.points) e.points = e.points.map((p) => c(p));
    if (e.lx !== undefined) e.lx = c(e.lx);
    if (e.ly !== undefined) e.ly = c(e.ly);
  }
  // the page's look: its slide's card, its background (CORR-270-3)
  const look = lookOf(d, o.page ?? 0), slide = look.slide && { x: c(look.slide.x), y: c(look.slide.y), w: c(look.slide.w, 1), h: c(look.slide.h, 1) }, bg = look.background;
  if (clamped) left.add("places or sizes out of range (brought within it)");
  if (bg?.image) left.add("the page's background picture");
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) { x0 = Math.min(x0, it.x); y0 = Math.min(y0, it.y); x1 = Math.max(x1, it.x + it.w); y1 = Math.max(y1, it.y + it.h); }
  for (const e of edges) for (let i = 0; i < (e.points?.length ?? 0); i += 2) { x0 = Math.min(x0, e.points![i]); x1 = Math.max(x1, e.points![i]); y0 = Math.min(y0, e.points![i + 1]); y1 = Math.max(y1, e.points![i + 1]); }
  // (and the edges' labels' plates, as wide as their text in the font the SVG says: round 0's 13, a label at the page's edge cut off)
  for (const e of edges) { const b = edgeLabelBox(e, labelPlate); if (b) { x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1); } }
  if (slide) { x0 = Math.min(x0, slide.x); y0 = Math.min(y0, slide.y); x1 = Math.max(x1, slide.x + slide.w); y1 = Math.max(y1, slide.y + slide.h); }
  if (!items.length && !slide) { x0 = y0 = 0; x1 = y1 = 100; }
  const M = 24;
  x0 -= M; y0 -= M; x1 += M; y1 += M;
  const box = { x0, y0, x1, y1 }, W = x1 - x0, H = y1 - y0;
  // (the background: behind the whole board, or, with a slide, on its card)
  const out: string[] = [`<rect x="${n1(x0)}" y="${n1(y0)}" width="${n1(W)}" height="${n1(H)}" fill="${slide || !bg?.color ? BG : esc(bg.color)}"/>`];
  if (slide) {
    out.push(`<rect x="${n1(slide.x)}" y="${n1(slide.y)}" width="${n1(slide.w)}" height="${n1(slide.h)}" fill="#fff" stroke="#000" stroke-opacity=".18"/>`);
    if (bg?.color) out.push(`<rect x="${n1(slide.x)}" y="${n1(slide.y)}" width="${n1(slide.w)}" height="${n1(slide.h)}" fill="${esc(bg.color)}"/>`);
  }
  out.push(backShapes(items, edges, box, labelPlate));
  const clips: string[] = [];
  // groups' titles and text, outer first
  for (const g of items.filter((it) => it.kind === "group").sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0))) {
    // (its title one line, cut with "…", as on the board: the layout keeps one line's band for it, friction 10)
    const title: Line[] = g.title ? [{ runs: ellipsisRuns(titleRuns(g.title.replace(/\n/g, " "), 17, { b: true }), 17, Math.max(40, g.w - 48)), size: 17, lh: 17 * LH, indent: 0, gap: 0, color: "#24301f" }] : [];
    const ls = [...title, ...(g.text ? lines(g.text, Math.min(g.w - 48, 600)) : [])];
    // (its whole title kept, as the group's <title>, when the line shows it cut: UI-0CC-2)
    if (ls.length) out.push(g.title ? `<g><title>${xmlEscape(plainTitle(g.title.replace(/\n/g, " ")))}</title>${textBlock(ls, g.x + 24, g.y + 14, g.w - 48, false)}</g>` : textBlock(ls, g.x + 24, g.y + 14, g.w - 48, false));
  }
  // notes, inner last; each clipped to its box, as on the board
  const notes = items.filter((it) => it.kind === "note" || it.kind === "shape").sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0));
  const previews = previewsOf(v);
  notes.forEach((it, k) => {
    const fill = esc(it.color ?? "#fff"), sp = notePad(it), centered = !!it.shape;
    const preview = it.code !== undefined ? previews.get(it.id) : undefined;
    const c = noteContent(it, preview);
    if (it.code !== undefined && !preview) left.add(previews.size ? "code's outputs (of the items with no stored preview)" : "code's outputs");
    clips.push(`<clipPath id="c${k}">${clipShape(it)}</clipPath>`);
    const h = heightOf(c.ls) + (c.pic ? c.pic + 8 : 0);
    if (noteCut(it, c)) overflow.push(it.id);
    let ty = it.y + PAD_Y + 1 + (it.shape === "cylinder" ? 10 : 0);
    if (centered) ty = Math.max(ty, it.y + (it.h - h) / 2);
    let body = "";
    // (the picture itself when its bytes are in the file and within the budget, else a box saying so; a picture alone
    //  the whole box, unpadded, as board.css's .board-picture draws it (its <img> at 100% by 100%): a raster one
    //  stretched to it, an SVG one placed in it by its own root's preserveAspectRatio, as the <img> does, that value
    //  given to the <image> too (Chromium fits an SVG <image> by the root's, Firefox by the <image>'s: svgAspect))
    const src = it.image?.src, alone = onlyImage(it), u = src !== undefined ? pictureUrl(src) : null;
    const fit = !alone ? "xMidYMid meet" : u?.type !== "image/svg+xml" ? "none" : svgAspect(svgText(u.base64) ?? "");
    const px = alone ? it.x : it.x + sp + 1, pw = alone ? it.w : it.w - 2 * sp - 2, ph = alone ? it.h : c.pic ?? 0;
    if (alone) ty = it.y;
    const drawn = !!ph && src !== undefined && picOk(src);
    if (drawn) {
      body += `<image x="${n1(px)}" y="${n1(ty)}" width="${n1(pw)}" height="${n1(ph)}" href="${esc(src!)}" preserveAspectRatio="${fit}"/>`;
      ty += ph + 8;
    } else if (ph) {
      left.add("pictures (shown as a box)");
      body += `<rect x="${n1(px)}" y="${n1(ty)}" width="${n1(pw)}" height="${n1(ph)}" rx="4" fill="#000" fill-opacity=".06"/><text x="${n1(it.x + it.w / 2)}" y="${n1(ty + ph / 2 + 4)}" text-anchor="middle" font-size="11" fill="#667">picture</text>`;
      ty += ph + 8;
    }
    body += textBlock(c.ls, it.x + sp + 1, ty, it.w - 2 * sp - 2, centered);
    // (a picture alone, drawn: no note behind it, as on the board: what is transparent in it shows the board)
    out.push((alone && drawn ? "" : outline(it, fill)) + `<g clip-path="url(#c${k})" fill="${TEXT}">${body}</g>`);
  });
  // stickers: an emoji, as large as the sticker
  for (const s of items.filter((it) => it.kind === "sticker")) {
    const e = s.emoji ?? (s.icon ? iconEmoji(s.icon) : "");
    if (e) out.push(`<text x="${n1(s.x + s.w / 2)}" y="${n1(s.y + s.h * 0.82)}" text-anchor="middle" font-size="${n1(s.w * 0.86)}">${esc(e)}</text>`);
  }
  // pen strokes, over all
  for (const it of items.filter((it) => it.kind === "ink" && it.outline)) out.push(`<path d="${inkPath(it.outline!.map((p, i) => p + (i % 2 ? it.y : it.x)), 1)}" fill="${esc(it.color ?? TEXT)}"${it.opacity !== undefined ? ` fill-opacity="${it.opacity}"` : ""}/>`);
  if (mathTex) left.add("math (shown as its TeX)");
  const title = v.title ?? d.title;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${n1(W)}" height="${n1(H)}" viewBox="${n1(x0)} ${n1(y0)} ${n1(W)} ${n1(H)}" font-family="DejaVu Sans, Verdana, sans-serif" font-size="${FONT}">` +
    (title ? `<title>${esc(plainTitle(title))}</title>` : "") + `<defs>${clips.join("")}</defs>` + out.join("") + "</svg>\n";
  return { svg, left: [...left], overflow };
}
