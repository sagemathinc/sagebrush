// The values an SVG's attributes and style may have (safe-svg.js's rules, used by safe-preview.ts too): no address but the
// picture's own #id, no CSS function but transforms, colors and arithmetic, no property that takes an image.
export const LOCAL_URL = /url\(\s*(['"]?)#([\w.-]+)\1\s*\)/gi;
// (the CSS functions a value may use: transforms, colors, arithmetic; never
// one that loads, as image-set(), image(), cross-fade(), even from this site)
export const SVG_FUNCS = new Set("matrix translate translatex translatey rotate scale scalex scaley skewx skewy rgb rgba hsl hsla var calc min max clamp".split(" "));
// (and no property that takes an image or other content, as a style or an attribute)
export const SVG_NO_PROPS = /^(background|cursor|list-style|content|border-image|mask-image|shape-outside|-webkit-)/i;
export function svgValue(v, pre) {
  const rest = v.replace(LOCAL_URL, "");
  if (/[\\/:\u0000]|url\(|@import|expression\(/i.test(rest)) return null;
  for (const m of rest.matchAll(/([\w-]*)\s*\(/g)) if (!SVG_FUNCS.has(m[1].toLowerCase())) return null;
  return v.replace(LOCAL_URL, (_, q, id) => `url(#${pre}${id})`);
}

// (the properties a style may set: how the picture's own shapes and text are painted, never where the picture
// sits on the page, how big it is or what it stacks over (position, inset, z-index, width, margin, ...), so a
// picture stays within its place in the output)
export const SVG_STYLE_PROPS = new Set(("fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-dasharray stroke-dashoffset " +
  "stroke-linecap stroke-linejoin stroke-miterlimit opacity color font font-family font-size font-style font-weight " +
  "font-variant font-stretch text-anchor dominant-baseline alignment-baseline baseline-shift letter-spacing word-spacing " +
  "text-decoration writing-mode transform transform-origin transform-box visibility clip-path clip-rule mask marker " +
  "marker-start marker-mid marker-end stop-color stop-opacity flood-color flood-opacity lighting-color vector-effect " +
  "shape-rendering text-rendering image-rendering color-interpolation paint-order animation-delay").split(" "));
// (and no viewport unit in a value: a length relative to the page, not the picture)
export const VIEWPORT_UNIT = /\d(vw|vh|vmin|vmax|svw|svh|lvw|lvh|dvw|dvh)\b/i;
export function svgStyle(v, pre) {
  const out = [];
  for (const decl of v.split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) continue;
    const p = decl.slice(0, i).trim().toLowerCase(), val = svgValue(decl.slice(i + 1), pre);
    if (SVG_STYLE_PROPS.has(p) && val !== null && !VIEWPORT_UNIT.test(val)) out.push(`${p}:${val.trim()}`);
  }
  return out.join(";");
}
