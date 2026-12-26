import { esc, TAGS, DROP, PROPS, DISPLAY, VALUE, VOID, decodeEntities, attributeValue, TAG, ATTR } from "./safe-markup";
import { svgStyle, svgValue } from "./safe-svg-values.js";

// ---- The LaTeX preview's own markup (web/latex: the renderer's HTML, with KaTeX's HTML and MathML, and the SVG of
// TikZ pictures and of KaTeX's stretchy symbols), read the same way as safeHtml reads a fragment: every tag kept is
// written out again from scratch, an allowed name with allowed attributes whose values are checked (entities decoded
// first) and escaped; anything else is dropped. What it allows beyond safeHtml, and only for this: the preview's
// classes and data-* attributes, an id of the renderer's own form, the style properties KaTeX and the slides set,
// presentation MathML inside <math> (no <maction>, <mglyph> or <annotation-xml>), and inside <svg> only the shapes
// the renderer draws, their values checked as safeSvg checks them (web/safe-svg.js: no address but the picture's
// own #id, no event handler). Never a <script>, <style>, frame, object, form, <foreignObject> or event handler, never
// an address but a checked link, a blob: or a data: picture. The renderer escapes what it writes; this is the last
// pass before the page, so a mistake there can't put markup that runs on the page.
const PREVIEW_HTML = new Set(Object.keys(TAGS));
const MATHML = new Set(("math semantics annotation mrow mi mn mo ms mtext mspace msqrt mroot mfrac msub msup msubsup munder mover " +
  "munderover mmultiscripts mprescripts none mtable mtr mtd mlabeledtr mstyle mpadded mphantom menclose merror").split(" "));
const MATHML_ATTRS = new Set(("display mathvariant fence separator stretchy symmetric largeop movablelimits accent accentunder lspace rspace " +
  "minsize maxsize width height depth voffset linethickness displaystyle scriptlevel columnalign rowalign columnspacing rowspacing " +
  "columnlines rowlines frame framespacing equalrows equalcolumns notation encoding class mathcolor mathbackground mathsize").split(" "));
const PREVIEW_SVG = new Set("svg g path line polyline polygon circle ellipse rect defs marker clipPath linearGradient radialGradient stop".split(" "));
// (the data-* attributes the renderer and the slides write, read by the preview's own code: never one it doesn't)
const PREVIEW_DATA = new Set(("data-box data-c data-edges data-name data-frame data-steps data-ov data-ovm data-pause data-ia data-stale " +
  "data-iid data-item data-kind data-labels data-live").split(" "));
// (the style the renderer, KaTeX and the slides set: sizes and offsets in a box, never an image, an address or a value
// read as CSS escapes; position only relative or absolute, inside the preview's own boxes)
const PREVIEW_PROPS = new Set([...PROPS, "top", "left", "right", "bottom", "position", "aspect-ratio", "gap", "align-items", "justify-content",
  "flex", "flex-direction", "flex-wrap", "overflow", "box-sizing", "border-top-width", "border-bottom-width", "border-left-width", "border-right-width",
  "border-top-style", "border-bottom-style", "border-left-style", "border-right-style", "background", "column-count", "--sfs", "--spx"]);
// (a sum of lengths, calc(100.00% + -10.00pt), as the LaTeX renderer writes a width of a share and a fixed part)
const SUM = /^calc\(-?[\d.]+(?:%|pt|em|vh)(?: \+ -?[\d.]+(?:%|pt|em|vh)){1,3}\)$/;
const POSITION = new Set(["relative", "absolute", "static"]);
// (KaTeX repeats a few styles and class lists thousands of times: each checked once, the answers kept. Bounded in
//  what they hold, not only in how many: each cache at most CACHE_LIMITS.entries entries and CACHE_LIMITS.chars UTF-16
//  units of keys and answers together, cleared when either would be passed; an entry over CACHE_LIMITS.entry units is
//  answered but never kept. The answers are the same cached or not)
export const CACHE_LIMITS = { entries: 4096, chars: 1 << 20, entry: 2048 };
type Cache<T> = { m: Map<string, T>; chars: number };
const seenStyles: Cache<string> = { m: new Map(), chars: 0 }, seenClasses: Cache<string | null> = { m: new Map(), chars: 0 }, seenTags: Cache<string | null> = { m: new Map(), chars: 0 };
const remember = <T>(c: Cache<T>, k: string, v: T): T => {
  const n = k.length + (typeof v === "string" ? v.length : 0);
  if (n > CACHE_LIMITS.entry) return v;
  if (c.m.size >= CACHE_LIMITS.entries || c.chars + n > CACHE_LIMITS.chars) { c.m.clear(); c.chars = 0; }
  c.m.set(own(k), (typeof v === "string" ? own(v) : v) as T); c.chars += n;
  return v;
};
// (a string kept as a copy of its own: a key read out of a large reply is a slice of it, and kept as is it would keep the
//  whole reply alive, a replaced 0.5 MiB plot with it, while the cache counts only the key's few units)
const own = (s: string): string => JSON.parse(JSON.stringify(s));
/** The caches' sizes, for the tests of their bounds: entries and UTF-16 units held, each. */
export function cacheSizes(): { entries: number; chars: number }[] {
  return [seenStyles, seenClasses, seenTags].map((c) => ({ entries: c.m.size, chars: c.chars }));
}
function previewStyle(css: string): string {
  const got = seenStyles.m.get(css);
  return got !== undefined ? got : remember(seenStyles, css, checkPreviewStyle(css));
}
function checkPreviewStyle(css: string): string {
  const out: string[] = [];
  for (const decl of css.split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase(), value = decl.slice(i + 1).trim();
    // (two values of their own: a slide's aspect-ratio, 128/96, the one with a slash, and a TikZ node's text's opacity, a
    //  number from 0 to 1 and nothing else)
    if (prop === "aspect-ratio" || prop === "opacity") { if ((prop === "opacity" ? /^([01]|0?\.\d+)$/ : /^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?$/).test(value)) out.push(`${prop}:${value}`); continue; }
    if (!PREVIEW_PROPS.has(prop) || !value || !(VALUE.test(value) || SUM.test(value)) || /url|expression|javascript|image|var\(|attr\(|\\/i.test(value)) continue;
    if (prop === "display" && !DISPLAY.has(value.toLowerCase())) continue;
    if (prop === "position" && !POSITION.has(value.toLowerCase())) continue;
    if (prop.startsWith("--") && !/^-?[\d.]+[a-z%]*$/i.test(value)) continue;
    out.push(`${prop}:${value}`);
  }
  return out.join(";");
}
const CLASS = /^[A-Za-z_][\w-]*$/;
// (the renderer's own ids, a word and a number or name joined by "-": sec-3, eq-12, frame-2; never a bare word, which
// a page script could read as a global through the window: DOM clobbering)
const PREVIEW_ID = /^[a-z][a-z0-9]*-[\w-]+$/;
const BLOB_URL = /^blob:(?:https?:\/\/[^\s"'<>\\\/]+|null)\/[\w-]+$/i;
const DATA_PICTURE = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;
function previewHtmlAttr(tag: string, name: string, value: string): string | null {
  if (name === "class") {
    const got = seenClasses.m.get(value);
    if (got !== undefined) return got;
    const t = value.trim().split(/\s+/).filter(Boolean);
    return remember(seenClasses, value, t.length && t.every((c) => CLASS.test(c)) ? t.join(" ") : null);
  }
  if (name === "id") return PREVIEW_ID.test(value) ? value : null;
  if (name === "style") { const s = previewStyle(value); return s || null; }
  if (PREVIEW_DATA.has(name)) return value;
  if (name === "aria-hidden") return value === "true" || value === "false" ? value : null;
  if (name === "aria-label") return value;
  if (name === "role") return /^(separator|img|note|presentation|button)$/.test(value) ? value : null;
  if (name === "target") return tag === "a" && value === "_blank" ? value : null;
  if (name === "rel") return null; // (written for every outside link, below)
  if (name === "src") return tag === "img" && (BLOB_URL.test(value) || DATA_PICTURE.test(value)) ? value : null;
  return attributeValue(tag, name, value);
}
function mathAttr(name: string, value: string): string | null {
  if (name === "class") return previewHtmlAttr("math", name, value);
  if (name === "encoding") return /^[\w+.\/-]+$/.test(value) ? value : null;
  if (name === "style") { const st = previewStyle(value); return st || null; }
  return MATHML_ATTRS.has(name) && /^[-+\w.%#\s]*$/.test(value) ? value : null;
}
function svgAttr(tag: string, name: string, value: string): string | null {
  if (/^on/i.test(name) || /^(xlink:)?href$/i.test(name) || !/^[a-zA-Z_][\w.-]*$/.test(name)) return null;
  // (the root's own box: where it sits in its line, as an HTML element's)
  if (tag === "svg" && name === "style") { const s = previewStyle(value); return s || null; }
  if (name === "style") return svgStyle(value, "") || null;
  if (name === "class") return previewHtmlAttr(tag, name, value);
  // (the renderer's picture ids, ah, oc3, tk12, or an id of the HTML form: never a word a page script could read as a global)
  if (name === "id") return /^[a-z]{1,3}\d*$/.test(value) || PREVIEW_ID.test(value) ? value : null;
  return svgValue(value, "");
}

/** The LaTeX preview's markup, its own and nothing else (see above). `dropped`, if given, is told of each tag,
 * attribute or style declaration left out: for a test that the renderer's own output loses nothing. */
export function safePreviewHtml(html: string, dropped?: (what: string) => void): string {
  let out = "", last = 0, dropping: string | null = null, svg = 0, math = 0;
  const text = (s: string) => { if (!dropping) out += /[<>]/.test(s) ? s.replace(/</g, "&lt;").replace(/>/g, "&gt;") : s; };
  for (const m of html.matchAll(TAG)) {
    if (m.index! > last) text(html.slice(last, m.index));
    last = m.index! + m[0].length;
    if (m[0].startsWith("<!--")) continue;
    const close = m[1] === "/", raw = m[2], name = raw.toLowerCase(), selfClose = m[4] === "/";
    if (dropping) { if (close && name === dropping) dropping = null; continue; }
    const inSvg = svg > 0 || (name === "svg" && math === 0), inMath = !inSvg && (math > 0 || name === "math");
    const ok = inSvg ? PREVIEW_SVG.has(raw) : inMath ? MATHML.has(name) : PREVIEW_HTML.has(name);
    if (!ok) {
      dropped?.("<" + (close ? "/" : "") + raw + ">");
      // (an unknown element's contents too, when it may hold markup or script: what DROP names, and anything foreign)
      if (!close && !selfClose && (DROP.has(name) || inSvg || inMath || name === "foreignobject")) dropping = name;
      continue;
    }
    if (close) {
      // (a close of <svg> or <math> with none open is dropped, never counted: the depths stay what the page parses)
      if ((name === "svg" && svg === 0) || (name === "math" && math === 0)) { dropped?.("</" + raw + "> unopened"); continue; }
      if (inSvg) { out += `</${raw}>`; if (name === "svg") svg--; continue; }
      if (inMath) { out += `</${name}>`; if (name === "math") math--; continue; }
      if (!VOID.has(name)) out += `</${name}>`;
      continue;
    }
    // (an open tag already rewritten, in the same kind of place: its answer again, the same as reading it would give)
    const ckey = (inSvg ? "s" : inMath ? "m" : "h") + m[0], cached = dropped ? undefined : seenTags.m.get(ckey);
    if (cached !== undefined) { if (cached !== null) { out += cached; if (name === "svg" && inSvg && !selfClose) svg++; if (name === "math" && inMath && !selfClose) math++; } continue; }
    let attrs = "", seen = " ";
    for (const a of (m[3] ? m[3].matchAll(ATTR) : [])) {
      const an = inSvg ? a[1] : a[1].toLowerCase(), key = an.toLowerCase() + " ";
      if (seen.includes(" " + key)) continue;
      seen += key;
      const rv = a[2] === undefined ? "" : a[2][0] === '"' || a[2][0] === "'" ? a[2].slice(1, -1) : a[2], v = rv.includes("&") ? decodeEntities(rv) : rv;
      let kept: string | null;
      if (an === "xmlns") kept = (inSvg && v === "http://www.w3.org/2000/svg") || (inMath && v === "http://www.w3.org/1998/Math/MathML") ? v : null;
      else kept = inSvg ? svgAttr(raw, an, v) : inMath ? mathAttr(an.toLowerCase(), v) : previewHtmlAttr(name, an, v);
      if (kept === null) { if (an !== "rel") dropped?.(raw + "@" + an + (an === "style" ? " " + v : "")); continue; }
      if (an === "style" && kept !== v.trim().replace(/\s*;\s*$/, "") && dropped) {
        const want = v.split(";").map((d) => d.trim()).filter(Boolean).map((d) => d.replace(/\s*:\s*/, ":"));
        for (const d of want) if (!kept.split(";").includes(d)) dropped(raw + "@style " + d);
      }
      attrs += ` ${an}="${/[&<>"]/.test(kept) ? esc(kept) : kept}"`;
    }
    if (name === "a" && /^https?:/i.test(/ href="([^"]*)"/.exec(attrs)?.[1] ?? "")) attrs = attrs.replace(/ target="[^"]*"/, "") + ' target="_blank" rel="noopener noreferrer"';
    if (name === "img" && !/ src="/.test(attrs)) { dropped?.("<img> without a source"); if (!dropped) remember(seenTags, ckey, null); continue; }
    const tag = inSvg ? `<${raw}${attrs}${selfClose ? "/" : ""}>` : inMath ? `<${name}${attrs}${selfClose ? "/" : ""}>` : `<${name}${attrs}>`;
    if (!dropped) remember(seenTags, ckey, tag);
    out += tag;
    if (name === "svg" && inSvg && !selfClose) svg++;
    if (name === "math" && inMath && !selfClose) math++;
  }
  text(html.slice(last));
  return out;
}
