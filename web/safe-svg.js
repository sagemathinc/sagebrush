// The SVG checker, moved here from web/notebook/notebook.js (OUT-ISO phase 1) so
// that the isolated output renderer (web/output-shell/shell.js) re-checks an SVG
// with the same code the host uses, without bundling the notebook.
import { PixelBudget, imageSize, pictureKey } from "./image-size.ts";
import { SVG_NO_PROPS, VIEWPORT_UNIT, svgStyle, svgValue } from "./safe-svg-values.js";

// SVG from Python code is put in the page only after removing anything
// active (scripts, event handlers) and every address off the picture itself,
// with its ids made unique so that several plots' clip paths cannot collide.
// Elements and attributes are judged by namespace and local name, never by
// the prefix the text chose (x:href is an XLink href).  An attribute value
// (or style declaration) may name the picture's own ids, url(#id), and
// otherwise contains no backslash (CSS escapes), slash or colon: so nothing in
// it can load from anywhere else (design/security.md); and the only CSS
// functions are transforms, colors and arithmetic.  Only aria-* and data-*
// attributes, which are text, may hold anything.
export const SVG_NS = "http://www.w3.org/2000/svg", XLINK_NS = "http://www.w3.org/1999/xlink", XML_NS = "http://www.w3.org/XML/1998/namespace";
const SVG_TAGS = new Set("svg g path line polyline polygon circle ellipse rect text tspan title desc defs clipPath linearGradient radialGradient stop use marker symbol mask pattern image".split(" "));
// (an <image>'s only allowed source: an inline raster picture, e.g. contourf's bands)
export const RASTER_URL = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]*$/;
let svgCount = 0;
export function safeSvg(text, pixels = new PixelBudget(Infinity)) {
  const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  if (root.namespaceURI !== SVG_NS || root.localName !== "svg") return null;
  const pre = `s${++svgCount}-`;
  const isHref = (a) => a.localName === "href" && (a.namespaceURI === null || a.namespaceURI === XLINK_NS);
  const clean = (el) => {
    for (const child of [...el.children]) {
      if (child.namespaceURI === SVG_NS && SVG_TAGS.has(child.localName)) clean(child); else child.remove();
    }
    for (const a of [...el.attributes]) {
      const { localName: n, value } = a;
      let keep = null;
      if (isHref(a)) {
        // (an inline raster within the bounds its header gives, counted in the document's pixels: image-size.ts, SEC-89C-3)
        if (el.localName === "image") { const m = RASTER_URL.exec(value); keep = m && pixels.take(imageSize("image/" + m[1], value.slice(value.indexOf(",") + 1)), "image/" + m[1] + "\n" + pictureKey(value)) === null ? value : null; }
        else keep = /^#[\w.-]+$/.test(value) ? "#" + pre + value.slice(1) : null;
      } else if (a.namespaceURI === XML_NS) keep = n === "space" || n === "lang" ? svgValue(value, pre) : null;
      else if (a.namespaceURI === null && /^[a-z_][\w.-]*$/i.test(n) && !/^on/i.test(n) && !SVG_NO_PROPS.test(n)) {
        // (text for people and the page's script, never read as CSS or an address)
        if (/^(aria|data)-/i.test(n)) keep = value;
        else keep = n === "style" ? svgStyle(value, pre) : svgValue(value, pre);
        if (keep !== null && n === "id") keep = pre + keep;
        if (keep !== null && !/^(aria|data)-/i.test(n) && VIEWPORT_UNIT.test(keep)) keep = null;
      }
      if (keep === null) el.removeAttributeNode(a);
      else if (keep !== value) a.value = keep;
    }
    if (el.localName === "image" && ![...el.attributes].some(isHref)) el.remove();
  };
  clean(root);
  return document.importNode(root, true);
}
