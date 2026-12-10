// Whether an SVG file's preview may draw it (web/workspace/preview.ts).  An SVG is shown only in an <img>, so no
// script, handler or load from elsewhere runs (SVG 2, section 2.3), but what drawing it costs isn't bounded by its
// size: a few KB of nested <use> (10 copies of 10 copies of ...) or of large blurs keep the page's renderer busy for
// minutes.  So its work is counted before it is shown, from its text, in one pass with no DOM: every element, each
// <use> and each url(#...) reference (a pattern, a mask, a clip path, a marker, a gradient) as many times as it is
// drawn, its target's own work again each time (memoized, stopping once past the budget), an element drawn with a
// paint server, a clip path or a mask counting SVG_PAINTED, and every filter primitive applied.  Past SVG_PREVIEW, or
// with what can't be counted so (a foreignObject, a script-free but unbounded filter, an animation, an internal DTD, a
// nested SVG picture, a reference spelled in a way the count can't follow), it isn't previewed: it is downloaded (the
// file itself always can be).
//
// The budget, measured: each probe shape at the largest size this count still previews, drawn as an <img> at 800 x 600
// in headless Chrome 157 on an idle 16-vCPU machine (n2-standard-16), from its Blob URL to two frames after it is in
// the page, the median of 5, two runs within 3% (Dec 3 2026, patterns and masks weighing SVG_PAINTED_HEAVY):
//   shape (each element covering the whole picture but the markers)   count at budget   file     draw
//   small plot markers, each a <use> of one path                       14,998            464 KB   210 ms
//   translucent rects, each a <use>                                    14,998            234 KB   550 ms
//   thick translucent strokes, each a <use>                            14,998            234 KB   ~0.7 s*
//   large text                                                         14,999            888 KB   330 ms
//   rects clipped by a circle                                           2,499            192 KB   610 ms
//   rects filled with a radial gradient                                 2,142            127 KB   1.0 s
//   rects filled with a pattern of 2 shapes                             1,199             71 KB   650 ms
//   rects masked by a mask of 2 shapes                                  1,199             85 KB   1.04 s
//   real plots: matplotlib's 10,000-point scatter (1.05 MB) 216 ms, its 5,000-point one 108 ms, histograms, line
//   plots, an imshow and Sage's plots 23-57 ms
// * Estimated: the first strokes probe painted only the picture's corners.  Remade covering it all, it drew 1.3 times as
//   long as the translucent rects on the same (loaded) machine, so about 0.7 s idle; to be remeasured idle.
// (With patterns and masks at SVG_PAINTED, 10, they were 2,307 shapes at the budget: 1.24 s and 2.0 s.)
// So drawing follows the area each element covers more than their number: a count can't be both generous for plots
// and tight for full-picture shapes.  Counting by covered area is the follow-up (issue #3614).  To retune from data,
// web/workspace/svg-budget-timing.mjs remakes this table (on an idle machine).

import { PixelBudget, imageSize } from "../image-size";

/** An SVG preview's budget: bytes of its file, elements drawn (each <use> and reference expanded), and filter
 * primitives applied (from FILTER_OK only). */
export const SVG_PREVIEW = { bytes: 2 * 2 ** 20, work: 30_000, filters: 4, depth: 256 };
/** What an element drawn with a paint server (a pattern, a gradient), a clip path or a mask counts, against a plain
 * element's 1: in the table above, such an element covering the picture costs about 7 to 25 times a small marker
 * (a mask the most). */
export const SVG_PAINTED = 10;
/** What an element drawn with a pattern or a mask counts: the dearest in the table above, set so that a full-picture
 * masked shape at the budget draws in about a second. */
export const SVG_PAINTED_HEAVY = 22;
// (the elements whose use makes an element "painted", and what it then counts, not 1)
const PAINTED = new Map([["pattern", SVG_PAINTED_HEAVY], ["mask", SVG_PAINTED_HEAVY], ["lineargradient", SVG_PAINTED], ["radialgradient", SVG_PAINTED], ["clippath", SVG_PAINTED]]);
// (filter primitives whose cost is a pass over the filter region; blur, morphology, convolution, lighting, turbulence,
// displacement and images aren't previewed: their cost grows with their parameters)
const FILTER_OK = new Set(["feoffset", "feflood", "fecomposite", "femerge", "femergenode", "fecolormatrix", "feblend", "fecomponenttransfer", "fefunca", "fefuncr", "fefuncg", "fefuncb"]);
// (never previewed: HTML inside, or drawing that changes with time)
const NEVER = new Set(["foreignobject", "animate", "animatemotion", "animatetransform", "set", "discard"]);
const OVER = Number.MAX_SAFE_INTEGER;

type El = { name: string; id?: string; kids: number[]; refs: string[]; paintRefs: string[]; href?: string; filterRefs: string[]; text: number };
// (references a container's elements inherit, each drawing them again: paint and the end markers)
const INHERITED = new Set(["fill", "stroke", "marker-start", "marker-end"]);

const tagRe = /<([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/y;
const attrRe = /([^\s=/>"']+)\s*=\s*("[^"]*"|'[^']*')/g;
const urlRe = /url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/gi;
// An attribute's value as the XML parser hands it to the browser: character references and the five predefined
// entities decoded, tab and line ends as spaces (but one written as a character reference as itself); null for
// anything else (another entity, a bare "&"), which isn't counted.  References are then read from that value only: a
// fragment with a "%" (it may be decoded), a CSS escape or comment, a url( spelled otherwise than url(#id), or one
// naming no element isn't counted either, so a reference the browser would resolve is never one the count misses.
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// (character data, as a <style>'s, keeps its tab and line ends)
function xmlValue(raw: string, text = false): string | null {
  const ws = (s: string) => (text ? s : s.replace(/[\t\n\r]/g, " "));
  let out = "", i = 0;
  for (;;) {
    const a = raw.indexOf("&", i);
    if (a < 0) return out + ws(raw.slice(i));
    const b = raw.indexOf(";", a), e = b < 0 ? "" : raw.slice(a + 1, b);
    const code = /^#x[0-9a-f]{1,6}$/i.test(e) ? parseInt(e.slice(2), 16) : /^#[0-9]{1,7}$/.test(e) ? Number(e.slice(1)) : -1;
    let c: string;
    if (code >= 0) { if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) || code === 0) return null; c = String.fromCodePoint(code); }
    else if (Object.hasOwn(ENT, e)) c = ENT[e];
    else return null;
    out += ws(raw.slice(i, a)) + c;
    i = b + 1;
  }
}
// (a value's url(#id) references, all of them, or null if one is spelled any other way)
function urlRefs(v: string): string[] | null {
  if (/[\\%]|\/\*/.test(v) && /url\(|\\|\/\*/i.test(v)) return null;
  const all = (v.match(/url\(/gi) ?? []).length, refs = [...v.matchAll(urlRe)].map((m) => m[1]);
  return refs.length === all ? refs : null;
}
// (a CSS filter that isn't none or one url(#...): a filter function such as blur(), uncounted)
const cssFilterRe = /(?:^|[\s;{])(?:-webkit-)?(?:backdrop-)?filter\s*:\s*([^;}]*)/gi;
const filterValueOk = (v: string) => /^\s*(none|url\(\s*['"]?#[^)'"\s]+['"]?\s*\))?\s*(!important)?\s*$/i.test(v);
// (CSS strings, as CSS reads them: to the same quote, or up to a line end (a bad string) or the end; a <style> with an
// escape or a comment isn't previewed, so nothing else holds a quote)
const cssStringRe = /"[^"\n\r\f]*"?|'[^'\n\r\f]*'?/g;
// (attributes that never take a CSS value, so hold no var() or url(#...) drawn: text and names, not in a namespace)
const notCss = (k: string) => !k.includes(":") && /^(?:aria-|data-)|^(?:id|class|role|lang|tabindex)$/.test(k);

/** Why this SVG file isn't previewed, or null if it may be: its bytes, then its work as counted above. */
export function svgPreviewWhy(bytes: Uint8Array): string | null {
  if (bytes.length > SVG_PREVIEW.bytes) return "it is larger than a preview's 2 MB";
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return "it isn't UTF-8"; }
  const els: El[] = [], stack: number[] = [], byId = new Map<string, number>(), pixels = new PixelBudget();
  // (a <style>'s rules as the browser reads them: its character data, references decoded and CDATA sections as they
  // are, all of it together, checked when it closes; a comment, an instruction or an element inside one isn't read so,
  // and refused)
  let i = 0, root = -1, styleDepth = -1, styleText = "";
  const styleOk = (css: string) => !/var\s*\(/i.test(css.replace(cssStringRe, '""')) && !/url\(|[{;]\s*--[^:;{}]*:|@import|\\|\/\*/i.test(css) && [...css.matchAll(cssFilterRe)].every((m) => filterValueOk(m[1]));
  const tooComplex = "it is too complex to preview", uncounted = "it uses a reference that can't be counted", styleRefused = "its style rules aren't previewed";
  while (i < text.length) {
    const lt = text.indexOf("<", i);
    const chunk = lt < 0 ? text.slice(i) : text.slice(i, lt);
    if (styleDepth >= 0) { const v = xmlValue(chunk, true); if (v === null) return styleRefused; styleText += v; }
    // (a text's characters, counted as work, a line of 64 an element)
    if (stack.length && chunk.trim()) els[stack[stack.length - 1]].text += chunk.length;
    if (lt < 0) break;
    if (styleDepth >= 0 && !text.startsWith("</", lt) && !text.startsWith("<![CDATA[", lt)) return styleRefused;
    if (text.startsWith("<!--", lt)) { const e = text.indexOf("-->", lt + 4); if (e < 0) return "it isn't well-formed"; i = e + 3; continue; }
    if (text.startsWith("<?", lt)) { const e = text.indexOf("?>", lt + 2); if (e < 0) return "it isn't well-formed"; i = e + 2; continue; }
    if (text.startsWith("<![CDATA[", lt)) {
      const e = text.indexOf("]]>", lt + 9);
      if (e < 0) return "it isn't well-formed";
      if (styleDepth >= 0) styleText += text.slice(lt + 9, e);
      if (stack.length) els[stack[stack.length - 1]].text += e - lt - 9;
      i = e + 3; continue;
    }
    if (text.startsWith("<!DOCTYPE", lt) || text.startsWith("<!doctype", lt)) {
      // (a DOCTYPE naming an external DTD, as plotting tools write, is never fetched; one with its own entities is not
      // previewed: an entity can stand for any amount of text)
      if (root >= 0) return "it isn't well-formed";
      const e = text.indexOf(">", lt);
      if (e < 0) return "it isn't well-formed";
      if (text.slice(lt, e).includes("[")) return "it defines its own entities";
      i = e + 1; continue;
    }
    if (text.startsWith("<!", lt)) return "it isn't well-formed";
    if (text.startsWith("</", lt)) {
      const e = text.indexOf(">", lt);
      if (e < 0 || !stack.length) return "it isn't well-formed";
      const name = text.slice(lt + 2, e).trim().replace(/^.*:/, "").toLowerCase();
      const top = stack.pop()!;
      if (els[top].name !== name) return "it isn't well-formed";
      // (a <style>'s rules: no url(), var() or custom property declarations (a rule can put a mask, a pattern or a
  // filter, or a custom property carrying one, on every element), no @import, no
      // filter function, no CSS escape or comment)
      if (styleDepth === stack.length) { if (!styleOk(styleText)) return styleRefused; styleDepth = -1; styleText = ""; }
      i = e + 1; continue;
    }
    // (a start tag: its name, then attributes, quoted values may hold ">")
    tagRe.lastIndex = lt;
    const m = tagRe.exec(text);
    if (!m) return "it isn't well-formed";
    const name = m[1].replace(/^.*:/, "").toLowerCase(), attrs = m[2], selfClose = attrs.endsWith("/");
    if (NEVER.has(name)) return name === "foreignobject" ? "it holds HTML (a foreignObject)" : "it is animated";
    if (els.length >= SVG_PREVIEW.work || stack.length >= SVG_PREVIEW.depth) return tooComplex;
    if (root >= 0 && !stack.length) return "it isn't well-formed";
    const el: El = { name, kids: [], refs: [], paintRefs: [], filterRefs: [], text: 0 };
    // (a <use>'s href without a namespace wins over xlink:href, SVG 2 section 5.6.3; "href" exactly, as XML names are)
    let plainHref = false, prefixedTwice = false, prefixedUncounted = false;
    for (const [, k0, q] of attrs.matchAll(attrRe)) {
      const k = k0.toLowerCase(), v = xmlValue(q.slice(1, -1));
      if (v === null) return uncounted;
      if (k === "id") el.id = v;
      else if ((k === "href" || k.endsWith(":href")) && name === "use") {
        // (as a URL is parsed: C0 controls and spaces around it dropped, then every tab and line end)
        const t = v.replace(/^[\0- ]+|[\0- ]+$/g, "").replace(/[\t\n\r]/g, "");
        if (t.startsWith("#") && !plainHref) {
          // (a prefixed one this can't follow, or two naming different elements (which is XLink's isn't known here):
          // not counted, unless an href without a namespace, written before or after, wins over them)
          if (/[%\\]/.test(t)) { if (k0 === "href") return uncounted; prefixedUncounted = true; }
          else {
            if (k0 === "href") plainHref = true;
            else if (el.href !== undefined && el.href !== t.slice(1)) prefixedTwice = true;
            el.href = t.slice(1);
          }
        }
      }
      else if ((k === "href" || k.endsWith(":href")) && (name === "image" || name === "feimage")) {
        // (a picture inside, in the file: within the same pixel bounds as a document's, all of them; an SVG inside, or
        // any other data: URL, isn't counted, so not previewed.  One from elsewhere is never loaded by an <img>)
        if (!/^\s*data:/i.test(v)) continue;
        const d = /^\s*data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]*)$/i.exec(v);
        if (!d) return "it holds a picture that can't be counted";
        const why = pixels.take(imageSize(d[1].toLowerCase(), d[2].replace(/\s+/g, "")));
        if (why) return `it holds a picture that ${why === "its size can't be read" ? "can't be counted" : "is too large"}`;
      }
      if (k === "filter") { if (!filterValueOk(v)) return "it uses a filter that isn't previewed"; }
      if (k.startsWith("on") || notCss(k)) continue;
      // (a CSS custom property's value is used where var() names it, maybe on every element beneath: a url(#...) carried
      // that way isn't counted where it is drawn, so var(), or any escape that could spell it, isn't previewed)
      if (/var\s*\(/i.test(v) || (/\\/.test(v) && /\(/.test(v))) return uncounted;
      // (marker-mid, and the marker shorthand, draw a marker at every vertex: not counted, so not previewed)
      if (k === "marker" || k === "marker-mid") return tooComplex;
      if (k === "style") {
        if (/\\|\/\*/.test(v)) return uncounted;
        // (each declaration: a filter's url(#...) is a filter applied; any other url(#...) is drawn, as a pattern, a
        // mask, a clip path, a marker or a gradient is)
        for (const d of v.split(";")) {
          const c = d.indexOf(":"), prop = c < 0 ? "" : d.slice(0, c).trim().toLowerCase(), val = d.slice(c + 1);
          if (prop === "marker" || prop === "marker-mid") return tooComplex;
          // (a custom property: its value goes wherever a var() names it, uncounted; plotting tools don't declare them)
          if (prop.startsWith("--")) return uncounted;
          const refs = urlRefs(val);
          if (!refs) return uncounted;
          if (prop.endsWith("filter")) { if (!filterValueOk(val)) return "it uses a filter that isn't previewed"; el.filterRefs.push(...refs); }
          else (INHERITED.has(prop) ? el.paintRefs : el.refs).push(...refs);
        }
      } else {
        const refs = urlRefs(v);
        if (!refs) return uncounted;
        (k === "filter" ? el.filterRefs : INHERITED.has(k) ? el.paintRefs : el.refs).push(...refs);
      }
    }
    if ((prefixedTwice || prefixedUncounted) && !plainHref) return uncounted;
    const at = els.length;
    els.push(el);
    if (el.id !== undefined && !byId.has(el.id)) byId.set(el.id, at);
    if (stack.length) els[stack[stack.length - 1]].kids.push(at);
    else if (root < 0) { if (name !== "svg") return "it isn't an SVG"; root = at; }
    if (!selfClose) { if (name === "style" && styleDepth < 0) styleDepth = stack.length; stack.push(at); }
    i = lt + m[0].length;
  }
  if (root < 0 || stack.length) return "it isn't well-formed";

  // The work, each element's own and its references' (a <use>'s target, url(#...)'s targets) again each time it is
  // drawn: memoized by element, saturating past the budget; a reference into itself is never done (refused).
  const work = new Map<number, number>(), fx = new Map<number, number>(), busy = new Set<number>();
  const add = (a: number, b: number) => (a >= OVER - b ? OVER : a + b);
  const mul = (a: number, b: number) => (a && b > OVER / a ? OVER : a * b);
  // (every reference names an element of the file: one that doesn't isn't counted, so not previewed)
  for (const el of els) for (const id of [...el.refs, ...el.paintRefs, ...el.filterRefs, ...(el.href === undefined ? [] : [el.href])]) if (!byId.has(id)) return uncounted;
  const filterOf = (id: string): number => {
    const t = byId.get(id);
    if (t === undefined) return OVER;
    const f = els[t];
    if (f.name !== "filter") return OVER;
    let n = 0;
    // (its primitives, each a pass over the region; a merge's nodes and a transfer's functions are part of theirs)
    for (const k of f.kids) { if (!FILTER_OK.has(els[k].name) || els[k].kids.some((c) => !FILTER_OK.has(els[c].name))) return OVER; n++; }
    return n;
  };
  // (references within references at most SVG_PREVIEW.depth deep, as elements within elements are)
  const cost = (at: number): [number, number] => {
    const memo = work.get(at);
    if (memo !== undefined) return [memo, fx.get(at)!];
    if (busy.has(at) || busy.size >= SVG_PREVIEW.depth * 2) return [OVER, OVER];
    busy.add(at);
    const el = els[at];
    let w = 1 + Math.ceil(el.text / 64), f = 0;
    const take = (t: number | undefined) => { if (t === undefined) return; const [a, b] = cost(t); w = add(w, a); f = add(f, b); };
    // (a filter's own primitives are counted where it is applied, not where it is defined)
    if (el.name !== "filter") for (const k of el.kids) { take(k); if (w > SVG_PREVIEW.work) break; }
    if (el.href !== undefined) take(byId.get(el.href));
    // (paint and end markers are inherited: charged once for every element drawn here, its own and those it holds or
    // draws through a <use>, at most (not its own clip path's or mask's elements, which aren't painted with it); one
    // shape, once)
    const drawn = w;
    // (drawn with a paint server, a clip path or a mask: SVG_PAINTED, not 1, besides its target's own work)
    // (the dearest of its references, once)
    const painted = (id: string) => (PAINTED.get(els[byId.get(id)!].name) ?? 1) - 1;
    w = add(w, Math.max(0, ...el.refs.map(painted)));
    for (const id of el.refs) take(byId.get(id));
    for (const id of el.paintRefs) { const [a, b] = cost(byId.get(id)!); w = add(w, mul(drawn, add(a, painted(id)))); f = add(f, mul(drawn, b)); }
    for (const id of el.filterRefs) f = add(f, filterOf(id));
    busy.delete(at);
    work.set(at, w); fx.set(at, f);
    return [w, f];
  };
  const [w, f] = cost(root);
  if (w > SVG_PREVIEW.work) return tooComplex;
  if (f === OVER) return "it uses a filter that isn't previewed";
  if (f > SVG_PREVIEW.filters) return "it uses more filters than a preview draws";
  return null;
}
