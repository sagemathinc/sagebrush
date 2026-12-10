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

// whether a link or an image address is harmless (control characters and spaces, which browsers ignore inside a scheme, are taken out first)
export const SAFE_LINK = /^(https?:|mailto:|#|\/(?!\/)|\.{1,2}\/|[\w.~-]+(?:[/?#]|$))/i;
export function safeLink(href: string): string | null {
  const h = href.replace(/[\u0000- \u007f-\u009f]/g, "");
  return SAFE_LINK.test(h) && !/^[\w.~-]*:/.test(h.replace(/^(https?|mailto):/i, "")) ? h : null;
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
/** An integer as HTML reads one (an optional sign, then digits; leading zeros allowed), kept only within a 32-bit
 * signed long, as browsers read it, and written without leading zeros (and without its sign unless keepSign). */
function integer(value: string, keepSign: boolean): string | null {
  const m = /^([-+]?)0*(\d{1,10})$/.exec(value.trim());
  if (!m || Number(m[2]) > (m[1] === "-" ? 2147483648 : 2147483647)) return null;
  return keepSign ? m[1] + m[2] : String(Number(m[1] + m[2]));
}
/** An attribute's value as kept, checked by its name (and tag), or null: every attribute but an image's src, which
 * its caller checks (safe-html.ts safeImage, safe-preview.ts its own addresses). */
export function attributeValue(tag: string, name: string, value: string): string | null {
  switch (name) {
    case "style": { const s = safeStyle(value); return s || null; }
    case "href": return tag === "a" ? safeLink(value) : null;
    case "width": case "height": case "border": case "cellpadding": case "cellspacing": return SIZE.test(value.trim()) ? value.trim() : null;
    case "colspan": case "rowspan": case "span": case "start": case "value": return integer(value, false);
    // (a font's size keeps its sign: "+1" and "-1" are relative to the base size, "1" is not)
    case "size": return integer(value, true);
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
