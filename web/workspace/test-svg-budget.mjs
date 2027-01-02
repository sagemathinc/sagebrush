// ci: web-runner order=492 runner=bun
// An SVG file's preview budget (web/workspace/svg-budget.ts), in Bun: what drawing it costs, counted from its text
// before it is shown.  Small files that keep a renderer busy for minutes (nested <use>, large blurs, many filters) and
// what can't be counted (HTML inside, animation, entities, an oversized picture inside) aren't previewed; real plots
// (matplotlib's and Sage's, every marker a <use>) are, and the budget's edges are exact.  (In the page, with the
// draw time measured: web/workspace/test-workspace-preview.mjs.)
//   bun web/workspace/test-svg-budget.mjs
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { svgPreviewWhy, SVG_PREVIEW, SVG_PAINTED, SVG_PAINTED_HEAVY } from "./svg-budget.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const enc = (s) => new TextEncoder().encode(s);
const why = (s) => svgPreviewWhy(typeof s === "string" ? enc(s) : s);
const H = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="800" height="600">';

// ---- a CSS custom property carries paint to where var() names it, maybe on every element beneath: not counted there,
//      so var(), or an escape that could spell it, isn't previewed
{
  const brush = '<defs><pattern id="brush" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="3" height="3"/></pattern></defs>';
  const u = "it uses a reference that can't be counted";
  ok(why(H + brush + '<g style="--brush: url(#brush)"><rect width="9" height="9" style="fill: var(--brush)"/><rect width="9" height="9" style="fill: var(--brush)"/><rect width="9" height="9" style="fill: var(--brush)"/></g></svg>') === u, "a group's pattern through a custom property, used with var(): not previewed");
  ok(why(H + brush + '<g style="--brush: url(#brush)"><rect width="9" height="9" fill="var(--brush)"/></g></svg>') === u, "...nor var() in a presentation attribute");
  // (var() in an attribute alone, no custom property declared anywhere: only the attribute var() rule refuses it)
  ok(why(H + '<rect width="9" height="9" fill="var(--x)"/></svg>') === u, "var() in a presentation attribute with nothing declared: not previewed (the attribute rule alone)");
  ok(why(H + '<rect width="9" height="9" style="fill: var(--x)"/></svg>') === u, "...nor in a style attribute with nothing declared");
  ok(why(H + brush + '<g style="--brush: url(#brush)"><rect width="9" height="9" fill="VAR ( --brush )"/></g></svg>') === u, "...nor VAR ( spelled with spaces and capitals");
  ok(why(H + brush + '<g style="--brush: url(#brush)"><rect width="9" height="9" fill="v\\61r(--brush)"/></g></svg>') === u, "...nor var( spelled with a CSS escape");
  ok(why(H + brush + '<g style="--brush: url(#brush)"><rect width="9" height="9" fill="v&#97;r(--brush)"/></g></svg>') === u, "...nor var( spelled with a character reference");
  ok(why(H + brush + '<style>rect { fill: var(--brush) }</style><g style="--brush: url(#brush)"><rect width="9" height="9"/><rect width="9" height="9"/></g></svg>') === "its style rules aren't previewed", "...nor var() in a <style> rule (the custom property declared in an attribute)");
  ok(why(H + brush + '<style><![CDATA[rect { fill: VAR (--brush) }]]></style><g style="--brush: url(#brush)"><rect width="9" height="9"/></g></svg>') === "its style rules aren't previewed", "...nor in a <style> rule spelled in capitals inside CDATA");
  ok(why(H + brush + '<style>rect { fill: v&#97;r(--brush) }</style><g style="--brush: url(#brush)"><rect width="9" height="9"/></g></svg>') === "its style rules aren't previewed", "...nor with a character reference in a <style> rule");
  // (SEC's probe: the rule in a <style>, the custom property declared on the group; 2,000 pattern-filled full-picture
  // rects, past the budget's 1,199)
  const probe = (decl) => H + '<style>rect{fill:var(--p)}</style>' + brush.replace('id="brush"', 'id="pat"') + `<g style="${decl}">` + '<rect width="800" height="600"/>'.repeat(2000) + "</g></svg>";
  ok(why(probe("--p:url(#pat)")) !== null, "SEC probe: var() in a <style> rule, --p:url(#pat) on the group, 2,000 rects: not previewed", why(probe("--p:url(#pat)")));
  ok(why(probe("--p: url(#pat)")) !== null, "...nor with a space in the declaration");
  ok(why(H + '<g style="--p: red"><rect width="9" height="9"/></g></svg>') === u, "a custom property declared in a style attribute, even without url(): not previewed");
  ok(why(H + '<style>g { --p: red }</style><g><rect width="9" height="9"/></g></svg>') === "its style rules aren't previewed", "...nor declared in a <style> rule");
  ok(why(H + '<style>rect{fill:v\\61r(--p)}</style><rect width="9" height="9"/></svg>') === "its style rules aren't previewed", "...nor var( spelled with a CSS escape in a <style> rule");
  ok(why(H + '<style>rect { fill : red ; stroke-width:2 }</style><rect width="9" height="9"/></svg>') === null, "an ordinary <style> rule: still previewed");
  // (var( in text that is no CSS value, an attribute that takes none or a string in a <style>: previewed, #3625)
  ok(why(H + '<rect width="9" height="9" aria-label="Sample var(x)" data-note="v\\61r(x) url(#none)" role="img"/></svg>') === null, "var(, an escape or url( in an aria-label or a data- attribute (neither takes CSS): previewed");
  // (an attribute in a namespace is no aria- or data- attribute, whatever its prefix: still checked)
  ok(why(H.replace("<svg ", '<svg xmlns:data-test="urn:example" xmlns:aria-test="urn:example" ') + '<rect width="9" height="9" data-test:note="var(x)"/></svg>') === u, "var( in a namespaced attribute whose prefix starts data-: not previewed");
  ok(why(H.replace("<svg ", '<svg xmlns:aria-test="urn:example" ') + '<rect width="9" height="9" aria-test:note="url(#missing)"/></svg>') === u, "...nor url(#missing) in one whose prefix starts aria-");
  ok(why(H + '<style>rect:not([id^="var("]) { fill: red } text::after { content: \'var(x)\' }</style><rect width="9" height="9"/></svg>') === null, "var( inside quoted strings in a <style>: previewed");
  ok(why(H + brush + '<style>rect { fill: "x" var(--brush) }</style><g style="--brush: url(#brush)"><rect width="9" height="9"/></g></svg>') === "its style rules aren't previewed", "...but var() after a string: not previewed");
  ok(why(H + '<style>rect { content: "x\n; fill: var(--b) }</style><rect width="9" height="9"/></svg>') === "its style rules aren't previewed", "...nor after a string a line end ends (a bad string)");
  ok(why(H + '<rect width="9" height="9" title="var(x)" fill="var(--x)"/></svg>') === u, "...and var() in a presentation attribute beside one that takes none: not previewed");
  ok(why(H + '<rect width="9" height="9" fill="red" class="variant"/><text>var(x)</text></svg>') === null, "a value that only contains the letters var, and var( in text: still previewed");
}

// ---- the probes that kept headless Chromium busy (7 and 9 levels and the filters: past 90 s; 5 levels: 7 s)
const nested = (levels, fan = 10) => {
  let s = H + '<defs><rect id="l0" width="1" height="1" fill="red"/>';
  for (let k = 1; k <= levels; k++) s += `<g id="l${k}">` + Array.from({ length: fan }, (_, i) => `<use xlink:href="#l${k - 1}" x="${i % 5}" y="${(i / 5) | 0}"/>`).join("") + "</g>";
  return s + `</defs><use xlink:href="#l${levels}"/></svg>`;
};
for (const levels of [5, 7, 9]) {
  const s = nested(levels);
  ok(why(s) === "it is too complex to preview", `nested <use>, ${levels} levels of 10 (${s.length} bytes): too complex to preview`, why(s));
}
const blurs = H + '<defs><filter id="f" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="300"/><feMorphology radius="400" operator="dilate"/><feGaussianBlur stdDeviation="300"/></filter></defs>' + Array.from({ length: 200 }, (_, i) => `<rect filter="url(#f)" x="${i}" width="800" height="600" fill="blue"/>`).join("") + "</svg>";
ok(why(blurs) === "it uses a filter that isn't previewed", "200 rectangles under large blurs (14 KB): a filter that isn't previewed", why(blurs));
ok(why(H + '<defs><filter id="b"><feGaussianBlur stdDeviation="5"/></filter></defs><rect filter="url(#b)" width="10" height="10"/></svg>') === "it uses a filter that isn't previewed", "one small blur: not previewed (a blur's cost grows with its deviation)");

// ---- filters: up to SVG_PREVIEW.filters cheap primitives applied, in all
const cheap = '<filter id="f"><feOffset dx="3" dy="3"/><feFlood flood-color="#000"/><feComposite operator="in" in2="SourceAlpha"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
ok(why(H + `<defs>${cheap}</defs><rect filter="url(#f)" width="10" height="10"/></svg>`) === null, `a drop shadow of ${SVG_PREVIEW.filters} cheap primitives, applied once: previewed`);
ok(why(H + `<defs>${cheap}</defs><rect filter="url(#f)" width="10" height="10"/><rect filter="url(#f)" width="10" height="10"/></svg>`) === "it uses more filters than a preview draws", "…applied twice: more filters than a preview draws");
ok(why(H + `<defs>${cheap}<rect id="r" filter="url(#f)" width="10" height="10"/></defs><use href="#r"/><use href="#r"/></svg>`) === "it uses more filters than a preview draws", "…once, drawn twice through <use>: counted twice");
ok(why(H + `<defs>${cheap}</defs><rect style="fill: red; filter: url(#f)" width="10" height="10"/><g style="filter:url(#f)"><rect/></g></svg>`) === "it uses more filters than a preview draws", "…applied in style attributes: counted too");
ok(why(H + '<rect style="filter: blur(40px)" width="10" height="10"/></svg>') === "it uses a filter that isn't previewed", "a CSS filter function (blur()) in a style attribute: not previewed");
ok(why(H + '<rect filter="drop-shadow(1px 1px 30px)" width="10" height="10"/></svg>') === "it uses a filter that isn't previewed", "…as a filter attribute: not previewed");
ok(why(H + "<style>rect { backdrop-filter: blur(9px) }</style><rect/></svg>") === "its style rules aren't previewed", "…in a <style>: not previewed");
ok(why(H + "<style><![CDATA[* { mask: url(#m) }]]></style><rect/></svg>") === "its style rules aren't previewed", "a <style> putting a url(#...) on elements (a CDATA section): not previewed (it can't be counted per element)");
// (a <style>'s text as the browser reads it: character references decoded, CDATA sections and text together)
ok(why(H + "<style>* { mask: &#117;rl(#m) }</style><rect/></svg>") === "its style rules aren't previewed", "a <style>'s url( spelled with a character reference: not previewed");
ok(why(H + "<style>* { mask: ur<![CDATA[l(#m) }]]></style><rect/></svg>") === "its style rules aren't previewed", "…split between text and a CDATA section: not previewed");
ok(why(H + "<style><![CDATA[* { mask: ur]]><![CDATA[l(#m) }]]></style><rect/></svg>") === "its style rules aren't previewed", "…split between two CDATA sections: not previewed");
ok(why(H + "<style>* { fill: red }<!-- a note --></style><rect/></svg>") === "its style rules aren't previewed", "a comment inside a <style> (its text read around it): not previewed");
ok(why(H + "<style>* { fill: red }<x/></style><rect/></svg>") === "its style rules aren't previewed", "an element inside a <style>: not previewed");
ok(why(H + "<style>* { fill: red } &bogus;</style><rect/></svg>") === "its style rules aren't previewed", "an unknown entity in a <style>: not previewed");
ok(why(H + "<style>* { stroke-linejoin: round; fill: &#35;123 }</style><rect/></svg>") === null, "a plain <style>, a character reference in it decoded: previewed");
ok(why(H + "<style>@import url(x.css);</style><rect/></svg>") === "its style rules aren't previewed", "a <style> @import: not previewed");

// ---- what can't be counted
ok(why(H + "<foreignObject><div xmlns='http://www.w3.org/1999/xhtml'>hi</div></foreignObject></svg>") === "it holds HTML (a foreignObject)", "a foreignObject: never previewed");
for (const a of ["animate", "animateTransform", "animateMotion", "set"]) ok(why(H + `<rect width="9" height="9"><${a} attributeName="x" to="5" dur="1s"/></rect></svg>`) === "it is animated", `an <${a}>: animated, not previewed`);
ok(why('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaa">]>' + H + "<text>&a;</text></svg>") === "it defines its own entities", "a DOCTYPE with its own entities: not previewed");
ok(why(H + '<path d="M0 0 L9 9 L0 9" marker-mid="url(#m)"/></svg>') === "it is too complex to preview", "marker-mid (a marker at every vertex): not counted, not previewed");
ok(why(H + '<path d="M0 0 L9 9" style="marker: url(#m)"/></svg>') === "it is too complex to preview", "…nor the marker shorthand");
ok(why(H + '<defs><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g></defs><use href="#a"/></svg>') === "it is too complex to preview", "<use> in a cycle: not previewed");
ok(why(H + "<g>".repeat(SVG_PREVIEW.depth) + "</g>".repeat(SVG_PREVIEW.depth) + "</svg>") === "it is too complex to preview", `elements ${SVG_PREVIEW.depth} deep: not previewed`);
{
  let s = H + '<defs><rect id="u0" width="1" height="1"/>';
  for (let k = 1; k <= SVG_PREVIEW.depth * 2 + 2; k++) s += `<use id="u${k}" href="#u${k - 1}"/>`;
  ok(why(s + `</defs><use href="#u${SVG_PREVIEW.depth * 2 + 2}"/></svg>`) === "it is too complex to preview", "a chain of <use> past the reference depth: not previewed (and no deep recursion)");
}
ok(why(H + "<g><rect></g></rect></svg>") === "it isn't well-formed", "crossed tags: not well-formed, not previewed");
ok(why(H + '<rect width="9"></svg>') === "it isn't well-formed" && why(H + "<rect/>") === "it isn't well-formed" && why(H + "</svg><rect/>") === "it isn't well-formed", "not well-formed: not previewed");
ok(why('<html><svg xmlns="http://www.w3.org/2000/svg"/></html>') === "it isn't an SVG", "a root that isn't <svg>: not previewed");
ok(why(new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0xff, 0x3e])) === "it isn't UTF-8", "not UTF-8: not previewed");

// ---- pictures inside
const crc32 = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
const png = (w, h) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.alloc(3 * w + 1))), chunk("IEND", Buffer.alloc(0))]).toString("base64"); };
ok(why(H + `<image width="80" height="40" xlink:href="data:image/png;base64,${png(80, 40)}"/></svg>`) === null, "a picture inside within the pixel bounds (as matplotlib's imshow writes): previewed");
ok(why(H + `<image width="800" height="600" xlink:href="data:image/png;base64,${png(10000, 10000)}"/></svg>`) === "it holds a picture that is too large", "a 10000 x 10000 picture inside (a small file): not previewed");
ok(why(H + `<image width="8" height="8" href="data:image/png;base64,${png(6000, 6000)}"/><image width="8" height="8" href="data:image/png;base64,${png(6001, 6000)}"/><image width="8" height="8" href="data:image/png;base64,${png(6002, 6000)}"/></svg>`) === "it holds a picture that is too large", "three 6000 x 6000 pictures inside: past the pixels of all pictures together");
ok(why(H + `<image href="data:image/svg+xml;base64,${Buffer.from(nested(7)).toString("base64")}"/></svg>`) === "it holds a picture that can't be counted", "an SVG inside, as a data: picture: not previewed");
ok(why(H + '<image href="https://example.org/x.png" width="9" height="9"/><use href="https://example.org/s.svg#a"/></svg>') === null, "a picture or a <use> from elsewhere (never loaded by an <img>): previewed");
ok(why(H + '<script>alert(1)</script><rect onload="alert(2)" width="9" height="9"/><a href="javascript:alert(3)"><rect/></a></svg>') === null, "a <script>, an onload and a javascript: link (inert in an <img>, the page's rows): previewed");

// ---- a pattern, a mask, a clip path or a gradient: its contents counted each time it is drawn, as a <use>'s target is
{
  const kids = (n) => '<rect width="1" height="1"/>'.repeat(n);
  const fills = (n, attr) => Array.from({ length: n }, () => `<rect width="9" height="9" ${attr}/>`).join("");
  ok(why(H + `<defs><pattern id="p" width="4" height="4">${kids(100)}</pattern></defs>${fills(150, 'fill="url(#p)"')}</svg>`) === null, "a pattern of 100 shapes filling 150 shapes (each 10 painted + 101: about 16,700): previewed");
  ok(why(H + `<defs><pattern id="p" width="4" height="4">${kids(100)}</pattern></defs>${fills(300, 'fill="url(#p)"')}</svg>`) === "it is too complex to preview", "…filling 300 (about 33,300): too complex to preview");
  ok(why(H + `<defs><mask id="m">${kids(100)}</mask></defs>${fills(300, 'style="mask: url(#m)"')}</svg>`) === "it is too complex to preview", "a mask of 100 shapes on 300, in style attributes: too complex to preview");
  ok(why(H + `<defs><clipPath id="c">${kids(100)}</clipPath></defs>${fills(300, 'clip-path="url(#c)"')}</svg>`) === "it is too complex to preview", "a clip path of 100 shapes on 300: too complex to preview");
}

// ---- painted elements: one drawn with a paint server, a clip path or a mask counts SVG_PAINTED, besides its target's own
// work (a gradient of 2 stops: 1 + 9 + 3 = 13 a shape; a clip path of 1 rect: 1 + 9 + 2 = 12)
{
  const grad = (n) => H + '<defs><linearGradient id="g"><stop offset="0"/><stop offset="1"/></linearGradient></defs>' + '<rect width="9" height="9" fill="url(#g)"/>'.repeat(n) + "</svg>";
  ok(SVG_PAINTED === 10 && why(grad(2000)) === null, "2000 shapes with a gradient fill (about 26,000): previewed");
  ok(why(grad(2400)) === "it is too complex to preview", "2400 (about 31,200, though about 9,600 unweighted): too complex to preview");
  const clip = (n) => H + '<defs><clipPath id="k"><rect width="5" height="5"/></clipPath></defs>' + '<rect width="9" height="9" clip-path="url(#k)"/>'.repeat(n) + "</svg>";
  ok(why(clip(2400)) === null, "2400 clipped shapes (about 28,800): previewed");
  ok(why(clip(2600)) === "it is too complex to preview", "2600 (about 31,200, though about 7,800 unweighted): too complex to preview");
  // (a pattern or a mask: SVG_PAINTED_HEAVY, the dearest to draw; with 1 rect, 1 + 21 + 2 = 24 a shape)
  const pat1 = (n) => H + '<defs><pattern id="p" width="4" height="4"><rect width="1" height="1"/></pattern></defs>' + '<rect width="9" height="9" fill="url(#p)"/>'.repeat(n) + "</svg>";
  ok(SVG_PAINTED_HEAVY === 22 && why(pat1(1200)) === null, "1200 shapes with a pattern fill (about 28,800): previewed");
  ok(why(pat1(1300)) === "it is too complex to preview", "1300 (about 31,200, though about 15,600 weighted as a gradient): too complex to preview");
  const mask1 = (n) => H + '<defs><mask id="q"><rect width="1" height="1"/></mask></defs>' + '<rect width="9" height="9" mask="url(#q)"/>'.repeat(n) + "</svg>";
  ok(why(mask1(1200)) === null && why(mask1(1300)) === "it is too complex to preview", "masked shapes: 1200 previewed, 1300 too complex to preview");
  // (a mask and a clip path on one shape: its dearest weight once, 1 + 21 + 3 + 2 = 27, not both weights, 36; a fill is
  // paint, inherited, and charged on its own: a masked shape with a gradient fill, 1 + 21 + 3 + 11 = 36)
  const both = (n, attrs) => H + '<defs><mask id="q"><rect width="1" height="1"/></mask><clipPath id="k"><rect width="1" height="1"/></clipPath><linearGradient id="g"><stop/></linearGradient></defs>' + `<rect width="9" height="9" ${attrs}/>`.repeat(n) + "</svg>";
  ok(why(both(1000, 'mask="url(#q)" clip-path="url(#k)"')) === null, "1000 shapes both masked and clipped (about 27,000, its dearest weight once): previewed");
  ok(why(both(1000, 'mask="url(#q)" fill="url(#g)"')) === "it is too complex to preview" && why(both(700, 'mask="url(#q)" fill="url(#g)"')) === null, "masked shapes with a gradient fill (about 36 each): 700 previewed, 1000 too complex");
}

// ---- a reference spelled as the browser reads it: XML character references and entities decoded first, so the count
// follows the same element; spellings it can't follow (a "%" or CSS escape, a CSS comment, an unknown entity, a url(
// written otherwise, a name no element has) aren't previewed rather than counted as nothing
{
  // (a group of 1000 shapes, counted once where it is defined; drawn 30 times only through the <use>s naming it: 30,000
  // drawn when each reference is followed, about 1,000 when one is missed)
  const heavy = (href, idAttr = 'id="h1"', decoy = "") => H + `<defs><g ${idAttr}>${'<rect width="1" height="1"/>'.repeat(1000)}</g>${decoy}</defs>` + `<use href="${href}"/>`.repeat(30) + "</svg>";
  ok(why(heavy("#h1")) === "it is too complex to preview", "1000 shapes drawn 30 times through <use>, plainly spelled: too complex");
  ok(why(heavy("#&#104;1")) === "it is too complex to preview", "…the <use>s naming it with a decimal character reference (&#104;): the same element, too complex");
  ok(why(heavy("#&#x68;1")) === "it is too complex to preview", "…with a hex character reference: too complex");
  ok(why(heavy("#q", 'id="&#113;"')) === "it is too complex to preview", "…the group's id itself a character reference: too complex");
  ok(why(heavy(" #h1 ")) === "it is too complex to preview", "…with spaces around the href: too complex");
  ok(why(heavy("#h%31", 'id="h1"', '<g id="h%31"/>')) === "it uses a reference that can't be counted", "…as #h%31, beside an empty element whose id is h%31: a reference that can't be counted (a browser may decode it)");
  // (href wins over xlink:href, as SVG 2 says and Chromium draws; a character reference for a tab or line end is dropped
  // from the fragment, as URL parsing does: #3625)
  const D = '<defs><rect id="shape" width="9" height="9"/></defs>';
  ok(why(H + D + '<use href="#shape" xlink:href="#retired"/></svg>') === null, "href and xlink:href both, only href's target defined: previewed (href wins)");
  ok(why(H + D + '<use xlink:href="#retired" href="#shape"/></svg>') === null, "...in the other order too");
  ok(why(heavy('#h1" xlink:href="#nothing')) === "it is too complex to preview", "...and href's target is the one counted: too complex");
  ok(why(H + `<defs><g id="h1">${'<rect width="1" height="1"/>'.repeat(1000)}</g><g id="c"/></defs>` + '<use href="#c" xlink:href="#h1"/>'.repeat(30) + "</svg>") === null, "...not xlink:href's");
  ok(why(H + `<defs><g id="h1">${'<rect width="1" height="1"/>'.repeat(1000)}</g><g id="c"/></defs>` + '<use HREF="#c" xlink:href="#h1"/>'.repeat(30) + "</svg>") === "it uses a reference that can't be counted", "...but an HREF in capitals (not href in XML) beside xlink:href: not counted");
  // (href wins in either order even when xlink:href is one the count can't follow, as Chromium draws href's target)
  ok(why(H + D + '<rect id="old" width="9" height="9"/><use xlink:href="#o%6Cd" href="#shape"/><use href="#shape" xlink:href="#o%6Cd"/></svg>') === null, "href beside an xlink:href with a %: previewed in either order (href wins)");
  ok(why(H + D + '<use xlink:href="#o%6Cd"/></svg>') === "it uses a reference that can't be counted" && why(H + D + '<use href="#o%6Cd" xlink:href="#shape"/></svg>') === "it uses a reference that can't be counted", "...but such an xlink:href alone, or such an href: not counted");
  ok(why(heavy('#h1" xlink:href="#h%31')) === "it is too complex to preview", "...and href's target still counted: too complex");
  ok(why(H + `<defs><g id="h1">${'<rect width="1" height="1"/>'.repeat(1000)}</g><g id="c"/></defs>` + '<use xlink:href="#h1" foo:href="#c%00"/>'.repeat(30) + "</svg>") === "it uses a reference that can't be counted", "...two prefixed ones, one with a %, no href: not counted");
  ok(why(heavy('#h1" xlink:href="#h1')) === "it is too complex to preview", "href and xlink:href naming the same element: too complex");
  ok(why(H + D + '<use href="#sh&#10;ape"/><use href="#sh&#9;ap&#13;e&#10;"/></svg>') === null, "a line end or tab as a character reference inside the fragment: dropped, previewed");
  ok(why(heavy("#h&#10;1")) === "it is too complex to preview", "...and the element so named counted: too complex");
  ok(why(H + D + '<use href="#sh\nape"/></svg>') === "it uses a reference that can't be counted", "a line end written as such (a space to XML): no element so named, not counted");
  ok(why(heavy("#h1&bogus;")) === "it uses a reference that can't be counted", "…with an unknown entity: not counted");
  ok(why(heavy("#nothing")) === "it uses a reference that can't be counted", "a <use> naming no element: a reference that can't be counted");
  const pat = (fillAttr) => H + `<defs><pattern id="p" width="4" height="4">${'<rect width="1" height="1"/>'.repeat(100)}</pattern></defs>` + `<rect width="9" height="9" ${fillAttr}/>`.repeat(300) + "</svg>";
  ok(why(pat('fill="URL(#p)"')) === "it is too complex to preview", "url( in capitals: counted, too complex");
  ok(why(pat('fill="url(&#35;p)"')) === "it is too complex to preview", "url(#...) with the # a character reference: counted, too complex");
  ok(why(pat('style="fill:url(&quot;#p&quot;)"')) === "it is too complex to preview", "url(\"#p\") quoted, through entities in a style: counted, too complex");
  ok(why(pat('fill="url(#\\70)"')) === "it uses a reference that can't be counted", "url(#\\70), a CSS escape: not counted");
  ok(why(H + `<defs><pattern id="p" width="4" height="4">${'<rect width="1" height="1"/>'.repeat(100)}</pattern><pattern id="\\70" width="4" height="4"/></defs>` + '<rect width="9" height="9" fill="url(#\\70)"/>'.repeat(300) + "</svg>") === "it uses a reference that can't be counted", "url(#\\70) beside an empty pattern whose id is \\70 (CSS reads it as #p): not counted");
  ok(why(pat('fill="url(#p"')) === "it uses a reference that can't be counted", "url(#p with no closing parenthesis: not counted");
  ok(why(pat('fill="url( \' #p\')"')) === "it uses a reference that can't be counted", "url(' #p'), a space inside the quotes: not counted");
  ok(why(pat('style="fill/**/:url(#p)"')) === "it uses a reference that can't be counted", "a CSS comment in a style: not counted");
  ok(why(H + '<rect style="filter/**/: blur(9px)" width="9" height="9"/></svg>') === "it uses a reference that can't be counted", "a CSS comment hiding a filter property: not counted");
  ok(why(H + "<style>rect { fil\\74er: blur(9px) }</style><rect/></svg>") === "its style rules aren't previewed", "a CSS escape in a <style>: not previewed");
  ok(why(H + '<path d="M0 0 L9 9" style="marker&#45;mid: url(#m)"/><marker id="m"/></svg>') === "it is too complex to preview", "marker-mid spelled with a character reference: still refused");
}

// ---- paint and end markers are inherited: a container's applies to every element drawn in it, so it is counted for each
{
  const P100 = `<defs><pattern id="p" width="4" height="4">${'<rect width="1" height="1"/>'.repeat(100)}</pattern></defs>`;
  ok(why(H + P100 + '<g fill="url(#p)">' + '<rect width="9" height="9"/>'.repeat(300) + "</g></svg>") === "it is too complex to preview", "a group's pattern fill over 300 shapes (110 each): too complex, though the group names it once");
  ok(why(H + P100 + '<g style="stroke: url(#p)">' + '<rect width="9" height="9"/>'.repeat(300) + "</g></svg>") === "it is too complex to preview", "…a stroke, in a style: too complex");
  ok(why(H + P100 + '<defs><g id="many">' + '<rect width="9" height="9"/>'.repeat(300) + '</g></defs><use href="#many" fill="url(#p)"/></svg>') === "it is too complex to preview", "…a <use>'s fill, inherited by the 300 shapes it draws: too complex");
  ok(why(H + P100 + '<g fill="url(#p)">' + '<rect width="9" height="9"/>'.repeat(100) + "</g></svg>") === null, "…over 100 shapes (about 11,000): previewed");
  ok(why(H + '<defs><marker id="m">' + "<circle r='1'/>".repeat(100) + '</marker></defs><g marker-start="url(#m)">' + '<path d="M0 0 L9 9"/>'.repeat(300) + "</g></svg>") === "it is too complex to preview", "a group's start marker of 100 shapes over 300 paths: too complex");
  ok(why(H + `<defs><clipPath id="k">${'<rect width="1" height="1"/>'.repeat(100)}</clipPath></defs>` + '<g clip-path="url(#k)">' + '<rect width="9" height="9"/>'.repeat(250) + "</g></svg>") === null, "a group's clip path (not inherited: one clip for the group): counted once, previewed");
}

// ---- real plots: every marker a <use>, a clip path on each group (as matplotlib 3.11 and Sage wrote them, trailing
// spaces trimmed)
const fixture = (n) => readFileSync(new URL(`./fixtures/svg/${n}`, import.meta.url));
const mpl = fixture("matplotlib-line-markers.svg"), sage = fixture("sage-plot.svg");
ok(why(mpl) === null && (mpl.toString().match(/<use/g) ?? []).length > 500, "a matplotlib plot (565 markers, each a <use>): previewed", why(mpl));
ok(why(sage) === null && /<use/.test(sage.toString()), "a Sage plot: previewed", why(sage));
// (matplotlib's scatter, as it writes one: a marker path in defs, each point a <use> in a clipped group)
const scatter = (n) => '<?xml version="1.0" encoding="utf-8" standalone="no"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN"\n  "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' + H.replace("<svg ", '<svg version="1.1" ') + '<defs><style type="text/css">*{stroke-linejoin: round; stroke-linecap: butt}</style><clipPath id="p1"><rect x="57" y="41" width="357" height="266"/></clipPath><path id="m1" d="M 0 1 C 0.3 1 0.5 0.9 0.7 0.7 C 0.9 0.5 1 0.3 1 0 z" style="stroke: #1f77b4"/></defs><g clip-path="url(#p1)">' + Array.from({ length: n }, (_, i) => `<use xlink:href="#m1" x="${(i * 37) % 357}" y="${(i * 53) % 266}" style="fill: #1f77b4; stroke: #1f77b4"/>`).join("") + "</g></svg>";
ok(why(scatter(10000)) === null, "a matplotlib-style scatter of 10000 markers: previewed");
ok(why(scatter(15000)) === "it is too complex to preview", "…of 15000 markers (30,004 drawn): too complex to preview");

// ---- the budget's edges
// (svg, defs, path, then each <use> its own and its target's: 3 + 2n)
const flat = (n) => H + '<defs><path id="m" d="M0 0 L4 4 L0 4 Z"/></defs>' + '<use href="#m"/>'.repeat(n) + "</svg>";
const atBudget = (SVG_PREVIEW.work - 3) >> 1;
ok(why(flat(atBudget)) === null, `${3 + 2 * atBudget} elements drawn (at the budget, ${SVG_PREVIEW.work}): previewed`);
ok(why(flat(atBudget + 1)) === "it is too complex to preview", `${3 + 2 * (atBudget + 1)}: too complex to preview`);
ok(why(H + "<rect/>".repeat(SVG_PREVIEW.work)) === "it is too complex to preview", `${SVG_PREVIEW.work} elements as written: too complex to preview (counted while read)`);
const pad = (total) => { const head = H + "<!--", tail = "--></svg>"; return head + "x".repeat(total - head.length - tail.length) + tail; };
ok(why(pad(SVG_PREVIEW.bytes)) === null, `a file of ${SVG_PREVIEW.bytes} bytes: previewed`);
ok(why(pad(SVG_PREVIEW.bytes + 1)) === "it is larger than a preview's 2 MB", "one byte more: larger than a preview's 2 MB");
{
  const t = performance.now();
  svgPreviewWhy(enc(scatter(5000)));
  const ms = performance.now() - t;
  ok(ms < 1000, `counting a 5000-marker scatter takes well under a second here (${ms.toFixed(0)} ms)`);
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
