// A picture file's <img>, at a size a person can see, for each place that shows a file as it is (preview.ts,
// file-show.ts, the Agents page's Trash and earlier versions). A picture that says a size keeps it. An SVG that says
// none a page can use (only a viewBox, per cent, the window's units, zero) is drawn as large as a browser takes such a
// one for, 300 × 150 shaped by its viewBox, and a picture of a few pixels is enlarged to LEAST. One the browser can't
// draw is replaced by words. Always an <img> of a blob: URL, never inline: an SVG in one runs no script and loads
// nothing from elsewhere (SVG 2, section 2.3).
import { imageSizeOf, svgRoot } from "../image-size";

/** The longer side a picture is shown at, at least, in CSS pixels. */
export const LEAST = 16;
const UNITS: Record<string, number> = { "": 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, em: 16, rem: 16, ex: 8, ch: 8 };
// (a length in CSS pixels, about, for a font's units; null for none that is a size: absent, per cent, vw, 0, negative)
const length = (v: string | undefined): number | null => {
  const m = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(v ?? ""), x = m ? Number(m[1]) * (UNITS[m[2].toLowerCase()] ?? NaN) : NaN;
  return x > 0 && x < Infinity ? x : null;
};

/** The size to show a picture at, in CSS pixels, or null where its own is right. */
export function shownSize(type: string, bytes: Uint8Array): { w: number; h: number } | null {
  let size: { w: number; h: number } | null;
  if (type === "image/svg+xml") {
    // (a DOCTYPE without entities of its own says nothing about the size)
    const a = svgRoot(new TextDecoder().decode(bytes.subarray(0, 65536)).replace(/<!DOCTYPE[^>[]*>/i, ""));
    if (!a) return null;
    const w = length(a.get("width")), h = length(a.get("height"));
    const box = (a.get("viewBox") ?? "").trim().split(/[\s,]+/).map(Number), ratio = box.length === 4 && box[2] > 0 && box[3] > 0 ? box[2] / box[3] : 0;
    if (w && h) size = { w, h };
    else if (w || h) size = ratio ? (w ? { w, h: w / ratio } : { w: h! * ratio, h: h! }) : { w: w ?? 300, h: h ?? 150 };
    else size = !(ratio > 0 && ratio < Infinity) ? { w: 300, h: 150 } : ratio > 2 ? { w: 300, h: 300 / ratio } : { w: 150 * ratio, h: 150 };
    if (w && h && Math.max(w, h) >= LEAST) return null;
  } else size = imageSizeOf(type, bytes);
  if (!size || !(size.w > 0 && size.h > 0)) return null;
  const k = LEAST / Math.max(size.w, size.h);
  if (k > 1) return { w: size.w * k, h: size.h * k };
  return type === "image/svg+xml" ? size : null;
}

/** The picture, in `img`, from a blob: URL its caller lets go of (`url`); `tallest`: a CSS length it isn't shown
 * higher than. If it can't be drawn, `words` takes its place. */
export function drawPicture(img: HTMLImageElement, type: string, bytes: Uint8Array, words: (why: string) => HTMLElement, tallest = ""): string {
  const size = shownSize(type, bytes);
  if (size) {
    const ratio = size.w / size.h;
    img.style.width = `min(${size.w}px, 100%${tallest ? `, ${tallest} * ${ratio}` : ""})`;
    img.style.aspectRatio = `${size.w} / ${size.h}`;
    img.style.height = "auto";
    img.style.minWidth = img.style.minHeight = "1px";
    if (type !== "image/svg+xml") img.style.imageRendering = "pixelated";
  }
  img.onerror = () => img.replaceWith(words(whyNot(type, bytes)));
  return (img.src = URL.createObjectURL(new Blob([bytes as BlobPart], { type })));
}
function whyNot(type: string, bytes: Uint8Array): string {
  if (!bytes.length) return "the file is empty";
  if (type !== "image/svg+xml") return "the browser can't read it";
  const a = svgRoot(new TextDecoder().decode(bytes.subarray(0, 65536)));
  return a && !a.has("xmlns") ? 'its <svg> has no xmlns="http://www.w3.org/2000/svg"' : "it isn't a well-formed SVG";
}
