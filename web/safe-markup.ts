// The rules a fragment of HTML is read and written again by, shared by the site's sanitizers: safe-html.ts (notebooks'
// Markdown and HTML outputs) and safe-preview.ts (the LaTeX preview's own markup). Nothing here reads an image or the
// workspace: what may hold an address is checked by its caller.

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// tags kept, with the attributes each may have (besides the global ones)
export const TAGS: Record<string, string[]> = {
  b: [], strong: [], i: [], em: [], u: [], s: [], strike: [], del: [], ins: [], sub: [], sup: [], small: [], big: [], mark: [],
  code: [], kbd: [], samp: [], var: [], abbr: [], cite: [], q: [], dfn: [], tt: [],
  br: [], hr: [], wbr: [], p: [], div: [], span: [], center: [], blockquote: [], pre: [], address: [],
  h1: [], h2: [], h3: [], h4: [], h5: [], h6: [],
  ul: [], ol: ["start", "type", "reversed"], li: ["value"], dl: [], dt: [], dd: [],
  table: ["border", "cellpadding", "cellspacing", "width"], caption: [], thead: [], tbody: [], tfoot: [], tr: ["valign"],
  th: ["colspan", "rowspan", "width", "valign", "scope"], td: ["colspan", "rowspan", "width", "valign"], colgroup: ["span", "width"], col: ["span", "width"],
  font: ["color", "size", "face"], img: ["src", "alt", "width", "height"], a: ["href"], details: ["open"], summary: [],
  figure: [], figcaption: [], section: [], article: [], header: [], footer: [], nav: [], aside: [], main: [],
};
export const GLOBAL = ["style", "title", "align", "dir", "lang"];
export const VOID = new Set(["br", "hr", "wbr", "img", "col"]);
// (their contents dropped too, not shown as text)
export const DROP = new Set(["script", "style", "template", "noscript", "iframe", "object", "embed", "svg", "math", "textarea", "title", "xmp", "noembed", "noframes", "plaintext", "select"]);

// style properties kept (values checked below)
export const PROPS = new Set([
  "color", "background-color", "text-align", "vertical-align", "font-weight", "font-style", "font-size", "font-family", "font-variant",
  "text-decoration", "text-decoration-line", "text-decoration-color", "text-transform", "text-indent", "letter-spacing", "word-spacing", "line-height",
  "white-space", "width", "height", "max-width", "max-height", "min-width", "min-height",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border", "border-top", "border-right", "border-bottom", "border-left", "border-color", "border-width", "border-style", "border-collapse", "border-spacing", "border-radius",
  "list-style-type", "display", "float", "clear",
]);
export const DISPLAY = new Set(["inline", "block", "inline-block", "none", "table", "table-row", "table-cell", "list-item", "flex", "inline-flex"]);
// a value: words, numbers, units, #hex, commas, parentheses (rgb(), hsl()), spaces, quotes for font names; nothing else
export const VALUE = /^[-#.,%()\w\s'"]*$/;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", tab: "\t", newline: "\n", colon: ":" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return Object.hasOwn(NAMED, e.toLowerCase()) ? NAMED[e.toLowerCase()] : m;
  });
}

// (each run of characters a browser percent-encodes wherever they stand in an address (a space, a control character,
// anything outside ASCII), as its UTF-8 percent-encoding; a lone surrogate, which has none, as U+FFFD's)
const encodeRuns = (s: string) => s.replace(/[^\x21-\x7e]+/g, (r) => encodeURIComponent(r.replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (c) => (c.length === 2 ? c : "\ufffd"))));

/** A link's address as it may be written out, or null (not a link). `href` is the attribute's value, its character
 * references already read, once, as the browser reads them. It is read here as the browser's URL parser reads it
 * (control characters and spaces around it dropped, tabs and newlines dropped anywhere, a space or a character outside
 * ASCII percent-encoded), and what was checked is exactly what is returned, printable ASCII only, so the browser has
 * nothing left to drop or read differently. A percent-encoding is never decoded: it can't form a scheme or a host.
 * - With a scheme: http, https and mailto only.
 * - Else a fragment, or a path in this site. A backslash in the path is written as the slash the browser reads it as
 *   (not one in a query or a fragment). Not one starting with two slashes, in either direction (`//`, `/\`, `\/`, `\\`:
 *   each names another host), nor with one backslash, nor one with a colon in its first part, which could be taken for a
 *   scheme. */
export function safeLink(href: string): string | null {
  let from = 0, to = href.length;
  while (from < to && href.charCodeAt(from) <= 0x20) from++;
  while (to > from && href.charCodeAt(to - 1) <= 0x20) to--;
  const h = encodeRuns(href.slice(from, to).replace(/[\t\n\r]+/g, ""));
  const scheme = /^(?:https?|mailto):/i.exec(h);
  if (scheme) return /^[\w.~%-]*:/.test(h.slice(scheme[0].length)) ? null : h;
  if (h.startsWith("#")) return h;
  const path = /^[^?#]*/.exec(h)![0], slashed = path.replace(/\\/g, "/");
  if (!path || path[0] === "\\" || slashed.startsWith("//") || /^[^/]*:/.test(slashed)) return null;
  return slashed + h.slice(path.length);
}
/** A Markdown link's address (its character references read), as safeLink has it: but the spaces at the ends of a relative
 * one (`[x](< a b >)`) are its name's, `%20`, where a browser would drop an attribute's. */
export function markdownLink(href: string): string | null {
  const h = safeLink(href);
  if (/^[\0- ]*(?:https?|mailto):/i.test(href) || (h === null && /[^ ]/.test(href))) return h;
  return safeLink(href.replace(/^ +| +$/g, (r) => "%20".repeat(r.length)));
}

export function safeStyle(css: string): string {
  const out: string[] = [];
  for (const decl of css.split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase(), value = decl.slice(i + 1).trim();
    if (!PROPS.has(prop) || !value || !VALUE.test(value) || /url|expression|javascript|image|var\(|attr\(|\\/i.test(value)) continue;
    if (prop === "display" && !DISPLAY.has(value.toLowerCase())) continue;
    out.push(`${prop}: ${value}`);
  }
  return out.join("; ");
}

export const SIZE = /^\d+(?:\.\d+)?(?:px|%|em|rem)?$/i;
// the attributes read as integers: their values are decoded as the browser decodes an attribute (safe-html.ts), since a
// reference our own decoder reads more loosely (a "&Tab" without its ";", "&#0;") would otherwise make a number of text
export const INTEGER_ATTRS = new Set(["colspan", "rowspan", "span", "start", "value", "size"]);
// an integer's start as HTML reads one: only ASCII whitespace before it (not a no-break space, a vertical tab or
// U+FEFF), an optional sign, then digits; whatever follows the digits is ignored ("5&nbsp;", "7junk" are 5 and 7)
const INTEGER_PREFIX = /^[\t\n\f\r ]*([-+]?)(\d+)/;
/** An integer as HTML reads one (INTEGER_PREFIX), leading zeros allowed. Without a cap it is kept only within a 32-bit
 * signed long, as browsers read start and value, and written without leading zeros; with one (colspan, rowspan, span)
 * a larger one is written as the cap the browser clamps it to, not dropped. */
function integer(value: string, cap?: number): string | null {
  const m = INTEGER_PREFIX.exec(value);
  if (!m) return null;
  const digits = m[2].replace(/^0+(?=\d)/, "");
  if (cap !== undefined && m[1] !== "-") return String(Math.min(Number(digits), cap));
  return digits.length <= 10 && Number(digits) <= (m[1] === "-" ? 2147483648 : 2147483647) ? String(Number(m[1] + digits)) : null;
}
/** An attribute's value as kept, checked by its name (and tag), or null: every attribute but an image's src, which
 * its caller checks (safe-html.ts safeImage, safe-preview.ts its own addresses). */
export function attributeValue(tag: string, name: string, value: string): string | null {
  switch (name) {
    case "style": { const s = safeStyle(value); return s || null; }
    case "href": return tag === "a" ? safeLink(value) : null;
    case "width": case "height": case "border": case "cellpadding": case "cellspacing": return SIZE.test(value.trim()) ? value.trim() : null;
    case "start": case "value": return integer(value);
    // (as the browser clamps them: a column span to 1000, a row span to 65534)
    case "colspan": case "span": return integer(value, 1000);
    case "rowspan": return integer(value, 65534);
    // (a font's size as written, its sign kept: "+1" and "-1" are relative to the base size, "1" is not; the browser
    //  clamps it to 1 to 7 itself)
    case "size": { const m = INTEGER_PREFIX.exec(value); return m ? m[1] + m[2] : null; }
    case "align": return /^(left|right|center|justify)$/i.test(value.trim()) ? value.trim() : null;
    case "valign": return /^(top|middle|bottom|baseline)$/i.test(value.trim()) ? value.trim() : null;
    case "dir": return /^(ltr|rtl|auto)$/i.test(value.trim()) ? value.trim() : null;
    case "type": return /^[1aAiI]$/.test(value.trim()) ? value.trim() : null;
    case "scope": return /^(row|col|rowgroup|colgroup)$/i.test(value.trim()) ? value.trim() : null;
    case "color": return VALUE.test(value) && !/[()'"]/.test(value) ? value.trim() : null;
    case "face": return /^[-\w\s,'"]+$/.test(value) ? value : null;
    case "reversed": case "open": return "";
    case "title": case "alt": case "lang": return value;
    default: return null;
  }
}

export const TAG = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
export const ATTR = /([^\s"'>\/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
