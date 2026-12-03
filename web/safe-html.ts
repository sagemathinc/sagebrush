// A small, restricted HTML: the formatting Jupyter notebooks use in their
// Markdown (colored spans, bold and underline, tables, images with a width,
// <br>), and the HTML outputs of code, shown without any way to run script.
//
// Not a parser that trusts the browser to agree with it: the fragment is
// read as a sequence of tags and text, and every tag kept is written out
// again from scratch: an allowed name, allowed attributes whose values are
// checked (entities decoded first, so `&#106;avascript:` is seen as what it
// is) and escaped.  Everything else is dropped (a comment, <script> and
// <style> with their contents), or shown as text (a stray `<`).  No id or
// name attribute (DOM clobbering), no class, no event handlers, no
// url() or expression() in a style, no SVG, MathML, forms, frames or
// objects: nothing a browser could be talked into running.  An <iframe>
// with an https address becomes a link to it, opened in a new tab: nothing
// is embedded or fetched until a person clicks it.

import { PixelBudget, dataUrl, imageSize, pictureKey } from "./image-size";
import { filePathOf, isFileEntry } from "./workspace/image-store";
import type { Shown } from "./workspace/image-urls";
import { esc, TAGS, GLOBAL, VOID, DROP, VALUE, decodeEntities, SAFE_LINK, safeLink, attributeValue, TAG, ATTR } from "./safe-markup";
export { decodeEntities, safeLink } from "./safe-markup";



export interface SafeOptions {
  /** a cell's attachments (`attachment:name` images), name -> {mime: base64} */
  attachments?: Record<string, Record<string, string>> | null;
  /** whether images may come from other sites (https:); false for what code
   * produced, which could otherwise send data away in an image's address;
   * "click": each shown only when clicked (a document not written in this
   * browser: a remote picture can't be measured before it is decoded) */
  remote?: boolean | "click";
  /** the document's pictures' pixels (image-size.ts): the data: pictures shown here are counted in it; none, each on its own */
  pixels?: PixelBudget;
  /** an attachment that refers to a workspace image file ({"sagebrush/file": path}, image-store.ts): its blob: URL and
   * size once loaded, or null (not loaded yet, missing, or not an image). Without it, such attachments aren't shown. */
  fileImage?: (path: string) => Shown | null;
  /** the folder of the document these attachments belong to (image-store.ts imageFolder of its owner): only references
   * into it are followed. Without it, no file attachment is shown. */
  fileFolder?: string | null;
}

// (raster pictures only: an SVG picture can carry rasters that can't be
// measured without parsing it as XML, namespaces and entities and all,
// SEC-71A-3; an SVG output goes through the notebook's safeSvg instead)
const DATA_IMG = /^data:image\/(?:png|jpe?g|gif|webp)[;,]/i;
// (a raster data: image within image-size.ts's bounds by its header: a small
// file can say it is huge; else not shown, its alt text instead)
function shownSize(url: string, o: SafeOptions): boolean {
  const d = dataUrl(url);
  if (!d) return false;
  return (o.pixels ?? new PixelBudget(Infinity)).take(imageSize(d.type, d.base64), d.type + "\n" + pictureKey(url)) === null;
}
/** A remote picture shown only when clicked (SafeOptions.remote "click"): a
 * button naming its site; loadRemotePicture() shows it. */
export function remotePicture(src: string, alt: string): string {
  let host = "";
  try { host = new URL(src).host; } catch {}
  return `<button type="button" class="remote-picture" data-load-src="${esc(src)}" data-alt="${esc(alt)}" title="${esc(src)}">Load picture from ${esc(host || "another site")}</button>`;
}
/** A click on a remote picture's button (remotePicture): the picture, in its place. */
export function loadRemotePicture(e: Event): void {
  const b = (e.target as Element | null)?.closest?.("button.remote-picture[data-load-src]") as HTMLButtonElement | null;
  const src = b?.dataset.loadSrc ?? "";
  // (only one inside the element listening: closest() can climb above it)
  if (!b || !(e.currentTarget as Node | null)?.contains?.(b) || !/^https?:\/\/[^\s"'<>\\]+$/i.test(src)) return;
  e.preventDefault();
  e.stopPropagation();
  b.replaceWith(Object.assign(document.createElement("img"), { src, alt: b.dataset.alt ?? "" }));
}

export function safeImage(src: string, o: SafeOptions = {}): string | null {
  const s = src.trim();
  const a = /^attachment:(.+)$/.exec(s);
  if (a) {
    const att = o.attachments?.[a[1]];
    if (!att) return null;
    // (one of ours, referring to a workspace file: only a well-formed path in this document's own folder, only as the
    //  page loaded and checked it, and counted in the pixel budget like any picture; anything else of our key, another
    //  notebook's or chat's folder included: missing)
    if (isFileEntry(att)) {
      const p = filePathOf(att, o.fileFolder ?? null), got = p && o.fileImage ? o.fileImage(p) : null;
      return got && /^blob:/.test(got.url) && (o.pixels ?? new PixelBudget(Infinity)).take(got, "file\n" + p) === null ? got.url : null;
    }
    const [mime, b64] = Object.entries(att)[0] ?? [];
    const url = `data:${mime};base64,${b64}`;
    return DATA_IMG.test(url) && shownSize(url, o) ? url : null;
  }
  if (DATA_IMG.test(s)) return shownSize(s, o) ? s : null;
  if (o.remote !== false && /^https?:\/\/[^\s"'<>\\]+$/i.test(s)) return s;
  return null;
}


function attribute(tag: string, name: string, value: string, o: SafeOptions): string | null {
  return name === "src" ? (tag === "img" ? safeImage(value, o) : null) : attributeValue(tag, name, value);
}

// An <iframe>'s src, when it is an https address safe as a link: a link
// that opens it in a new tab, naming its site; else nothing
function frameLink(attrs: string): string {
  let src: string | null = null;
  for (const a of attrs.matchAll(ATTR)) {
    if (a[1].toLowerCase() !== "src") continue;
    const raw = a[2] === undefined ? "" : a[2][0] === '"' || a[2][0] === "'" ? a[2].slice(1, -1) : a[2];
    src = safeLink(decodeEntities(raw));
    break;
  }
  if (src === null || !/^https:\/\//i.test(src)) return "";
  let host = "";
  try { host = new URL(src).host; } catch { return ""; }
  if (!host) return "";
  return `<a href="${esc(src)}" target="_blank" rel="noopener noreferrer">Open ${esc(host)} in a new tab</a>`;
}


/** The fragment with only the restricted HTML left (see above). */
export function safeHtml(html: string, o: SafeOptions = {}): string {
  let out = "", last = 0, dropping: string | null = null;
  const text = (s: string) => { if (!dropping) out += s.replace(/</g, "&lt;").replace(/>/g, "&gt;"); };
  for (const m of html.matchAll(TAG)) {
    text(html.slice(last, m.index));
    last = m.index! + m[0].length;
    if (m[0].startsWith("<!--")) continue;
    const close = m[1] === "/", name = m[2].toLowerCase();
    if (dropping) {
      if (close && name === dropping) dropping = null;
      continue;
    }
    if (DROP.has(name)) {
      // (an embedded page, IPython's IFrame or YouTubeVideo: not embedded,
      // a link to it instead, checked as <a href> is, https only; its
      // contents dropped all the same)
      if (name === "iframe" && !close) out += frameLink(m[3] ?? "");
      if (!close && !m[4]) dropping = name;
      continue;
    }
    // (its own entries only: not "constructor", "__proto__" or the like)
    const allowed = Object.hasOwn(TAGS, name) ? TAGS[name] : undefined;
    if (!allowed) continue;
    if (close) {
      if (!VOID.has(name)) out += `</${name}>`;
      continue;
    }
    let attrs = "", src = "", alt = "";
    const seen = new Set<string>();
    for (const a of (m[3] ?? "").matchAll(ATTR)) {
      const an = a[1].toLowerCase();
      if (seen.has(an) || (!GLOBAL.includes(an) && !allowed.includes(an))) continue;
      seen.add(an);
      const raw = a[2] === undefined ? "" : a[2][0] === '"' || a[2][0] === "'" ? a[2].slice(1, -1) : a[2];
      const v = attribute(name, an, decodeEntities(raw), o);
      if (v === null) continue;
      if (an === "src") src = v;
      if (an === "alt") alt = v;
      attrs += v === "" && (an === "reversed" || an === "open") ? ` ${an}` : ` ${an}="${esc(v)}"`;
    }
    // (an outside link opens in another tab, without a handle on this one)
    if (name === "a" && /^https?:/i.test(/ href="([^"]*)"/.exec(attrs)?.[1] ?? "")) attrs += ' target="_blank" rel="noopener noreferrer"';
    if (name === "img" && !/ src="/.test(attrs)) continue;
    // (the address as checked, any case of its scheme: SEC-3BC-1)
    if (name === "img" && o.remote === "click" && /^https?:/i.test(src)) {
      out += remotePicture(src, alt);
      continue;
    }
    out += `<${name}${attrs}>`;
  }
  text(html.slice(last));
  return out;
}

