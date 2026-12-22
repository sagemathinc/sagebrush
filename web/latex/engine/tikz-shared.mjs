// What render.mjs needs of TikZ without TikZ's drawing: the limits (TIKZ_LIMITS.TIKZSET for \tikzset), the named failure
// (TikzError, caught at a picture), a UTF-8 length and the design-size width ratio. In the main group; tikz.mjs (the
// lazy figures' chunk, figures.mjs) imports them from here and re-exports them.

export const TIKZ_LIMITS = {
  ITEMS: 20000,            // path segments in one picture
  EXPAND: 10000,           // \foreach body expansions in one picture, all loops together
  FOREACH_DEPTH: 4,        // \foreach inside \foreach
  LEX_TEXT: 4 * 2 ** 20,   // UTF-8 bytes read in one picture, all together: its source, and each \foreach body as it is
                           // scanned for each variable and then read
  SCOPE_DEPTH: 32,         // a scope inside a scope
  OPTION_TEXT: 1000000,    // options and styles applied in one picture, all together: their UTF-8 bytes, and 32 for
                           // each list (a style naming styles many times over is work that grows with each level, not
                           // only with the depth)
  STYLE_DEPTH: 8,          // a .style naming another style, naming another...
  GRID_LINES: 2000,        // lines one grid draws
  EXPR_LEN: 400,           // characters of one math expression
  EXPR_DEPTH: 40,          // nesting of one math expression
  COORD_MAX: 2845275.6,    // |x|, |y| in pt (1000 m): past it, a named problem, not an SVG of that size
  SVG_BYTES: 2 * 2 ** 20,  // the picture's SVG
  SRC_MAX: 256 * 1024,     // a picture's source, and one \foreach body once its variables are replaced: UTF-8 bytes
  NODES: 2000,             // nodes in one picture, labels included (each one's text typeset by KaTeX)
  NODE_TEXT: 256 * 1024,   // UTF-8 bytes of node text typeset in one picture, all nodes together (typesetting costs far
                           // more per byte than reading)
  LABEL_TEXT: 8 * 1024,    // UTF-8 bytes of one line of a node's text, before it is typeset (so one render is small)
  LABEL_HTML: 2 ** 20,     // UTF-8 bytes of the HTML of a picture's node text, all together, metered as each is made
  TIKZSET: 64 * 1024,      // the document's \tikzset styles, all together (kept by render.mjs): UTF-8 bytes
};

/** A named failure: what the picture uses that the preview doesn't draw (or can't), shown in its placeholder. */
export class TikzError extends Error { constructor(why) { super(why); this.why = why; this.tikzError = true; } }
/** Whether e is a TikzError, by its mark, not its class: the worker and the figures' chunk are bundled apart, each with
 *  its own copy of this module, so one's TikzError isn't an instance of the other's (Codex on #18025). */
export const isTikzError = (e) => e != null && e.tikzError === true && typeof e.why === "string";

/** A string's length in UTF-8 bytes, counted (never encoded): an unpaired surrogate as U+FFFD's 3. */
export function utf8Len(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

/** TeX's smaller fonts are drawn wider than 10pt scaled down (cmr9, cmr7, cmr5: their own design sizes): the width ratio,
 *  from the digits' widths, for a font of `f` times 10pt. KaTeX draws 10pt scaled, so its widths are the narrower ones. */
export function designWidth(f) { return f >= 1 ? 1 : f >= 0.9 ? 1.028 : f >= 0.8 ? 1.063 : f >= 0.7 ? 1.163 : f >= 0.6 ? 1.25 : 1.39; }
