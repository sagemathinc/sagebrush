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

import { decodeHTMLAttribute } from "entities/decode";
import { PixelBudget, dataUrl, imageSize, pictureKey } from "./image-size";
import { filePathOf, isFileEntry } from "./workspace/image-store";
import type { Shown } from "./workspace/image-urls";
import { esc, TAGS, GLOBAL, VOID, DROP, VALUE, decodeEntities, safeLink, attributeValue, INTEGER_ATTRS, TAG, ATTR } from "./safe-markup";
export { decodeEntities, markdownLink, safeLink } from "./safe-markup";



export interface SafeOptions {
  /** a cell's attachments (`attachment:name` images), name -> {mime: base64, or a list of its lines} */
  attachments?: Record<string, Record<string, string | string[]>> | null;
  /** whether images may come from other sites (https:); false for what code
   * produced, which could otherwise send data away in an image's address;
   * "click": each shown only when clicked (a document not written in this
   * browser: a remote picture can't be measured before it is decoded) */
  remote?: boolean | "click";
  /** a picture with an address of the page's own (a file's path): its blob: URL and size if the page has it, else null
   * (its alt text instead). Asked only for an address no rule here shows. */
  picture?: (src: string) => Shown | null;
  /** the document's pictures' pixels (image-size.ts): the data: pictures shown here are counted in it; none, each on its own */
  pixels?: PixelBudget;
  /** an attachment that refers to a workspace image file ({"sagebrush/file": path}, image-store.ts): its blob: URL and
   * size once loaded, or null (not loaded yet, missing, or not an image). Without it, such attachments aren't shown. */
  fileImage?: (path: string) => Shown | null;
  /** the folder of the document these attachments belong to (image-store.ts imageFolder of its owner): only references
   * into it are followed. Without it, no file attachment is shown. */
  fileFolder?: string | null;
  /** CoCalc's site, on the per-project entry inside cocalc.ai only (plan v3.24 §7, "https://cocalc.ai"): a CoCalc
   * notebook's pasted picture (`/blobs/<name>?uuid=<uuid>`) is shown from there, fetched without credentials. Without
   * it (any other page), such a picture is a placeholder naming CoCalc. */
  cocalcBlobs?: string | null;
}

// A CoCalc notebook's pasted picture (plan v3.24 §7, sagebrush#4192): `/blobs/<name>?uuid=<uuid>`, served by CoCalc
// without auth (the uuid is the capability). Only that exact form: a file name, then the uuid and nothing else, in that
// case (CoCalc writes them lower case; `/BLOBS/`, `UUID=` or an upper-case uuid is not one). The name is what
// encodeURIComponent writes: letters, digits, `_.-!~*'()` and percent escapes (`My%20plot.png`, sagebrush#5398), read
// once as UTF-8 (cocalcBlob; written again with encodeURIComponent): not only dots, `.%2E` included (`..` would climb
// to the site's root), and no `/`, `\` or control character (C0, DEL or C1) in it. An address is read as the browser
// reads an attribute value (cocalcBlobSrc), and only then checked.
const COCALC_BLOB = /^\/blobs\/((?:[\w.!~*'()-]|%[0-9A-Fa-f]{2}){1,200})\?uuid=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
// (a CoCalc pasted picture's name, its escapes decoded once, and uuid; null if not one: a malformed escape or one
// that isn't UTF-8, or a name that is only dots or has a `/`, `\` or control character, \p{Cc})
function cocalcBlob(src: string): { name: string; uuid: string } | null {
  const m = COCALC_BLOB.exec(src.trim());
  if (!m) return null;
  let name: string;
  try { name = decodeURIComponent(m[1]); } catch { return null; }
  if (/^\.+$/.test(name) || /[/\\\p{Cc}]/u.test(name)) return null;
  return { name, uuid: m[2] };
}
const COCALC_ORIGIN = /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i;
// (whether `origin` is this page's own, as the browser compares them: by its parsed origin, so a case or default-port
// spelling of the same one is the same; false outside a page; true for one that doesn't parse, a port over 65535, so
// it is never used. "This page's own" is the document's actual origin, self.origin, not its URL's: an about:blank or
// srcdoc frame has its parent's origin, and a document sandboxed by its own CSP an opaque one, "null", whatever its
// URL says; location.origin only where there is no self.origin)
const sameOrigin = (origin: string) => {
  let parsed: string;
  try { parsed = new URL(origin).origin; } catch { return true; }
  const own = (globalThis as { origin?: unknown }).origin;
  const here = typeof own === "string" ? own : globalThis.location?.origin;
  return typeof here === "string" && here !== "null" && parsed === here;
};
/** A CoCalc pasted picture's address on CoCalc's site (`cocalcBlobs`), or null: not such a picture, or not on the entry,
 * or CoCalc's site given as this page's own origin. (crossorigin="anonymous" is the "same-origin" credentials mode: a
 * picture from the page's own origin would carry its cookies, so it is never fetched from there; on the entry the page,
 * p-<k>.sagebrushusercontent.com, and CoCalc's site are always different origins.) */
export function cocalcBlobUrl(src: string, origin: string | null | undefined): string | null {
  const b = cocalcBlob(src);
  if (!b || !origin || !COCALC_ORIGIN.test(origin) || sameOrigin(origin)) return null;
  return `${origin}/blobs/${encodeURIComponent(b.name)}?uuid=${b.uuid}`;
}
/** Whether an address is a CoCalc pasted picture's (`/blobs/<name>?uuid=<uuid>`). */
export const isCocalcBlob = (src: string) => cocalcBlob(src) !== null;
/** An attribute value as the browser reads it (the HTML spec's attribute decoding, by the entities package: a
 * reference without its semicolon is left as written before `=` or a letter or digit), for the picture check. Never
 * used for anything written out: only to see whether a source is CoCalc's form. */
export const cocalcBlobSrc = (raw: string) => decodeHTMLAttribute(raw);
/** A CoCalc pasted picture, as markup: on the entry, the picture from CoCalc's site, with no credentials (CORS
 * anonymous) and no referrer; elsewhere, a placeholder. */
export function cocalcBlobMarkup(src: string, alt: string, o: SafeOptions, attrs = ""): string {
  const url = cocalcBlobUrl(src, o.cocalcBlobs);
  if (url === null) return `<span class="cocalc-blob" title="A picture pasted in CoCalc: open this notebook in CoCalc to see it">[picture in CoCalc${alt ? `: ${esc(alt)}` : ""}]</span>`;
  return `<img src="${esc(url)}" alt="${esc(alt)}" crossorigin="anonymous" referrerpolicy="no-referrer"${attrs}>`;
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
  // (asked for with CORS first: on a cross-origin isolated page that is how a picture whose site lets every other one
  //  read it is shown; then without, which shows one whose site only says Cross-Origin-Resource-Policy)
  const img = Object.assign(document.createElement("img"), { alt: b.dataset.alt ?? "" });
  img.dataset.loadSrc = src;
  if (new URL(src).origin !== location.origin) {
    img.crossOrigin = "anonymous";
    img.addEventListener("error", () => { img.removeAttribute("crossorigin"); img.src = src; }, { once: true });
  }
  img.src = src;
  b.replaceWith(img);
}
/** The remote pictures of `root`, buttons and loaded ones, each by its address and which of that address's it is. */
const remotePictures = (root: ParentNode): Map<string, HTMLElement> => {
  const n = new Map<string, number>(), all = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-load-src]")) {
    const src = el.dataset.loadSrc!, i = n.get(src) ?? 0;
    n.set(src, i + 1);
    all.set(`${i} ${src}`, el);
  }
  return all;
};
/** `from` drawn again as `to`: the pictures loaded in it stay, instead of their buttons. */
export function keepRemotePictures(from: ParentNode, to: ParentNode): void {
  const loaded = [...remotePictures(from)].filter(([, el]) => el instanceof HTMLImageElement);
  if (!loaded.length) return;
  const now = remotePictures(to);
  for (const [k, img] of loaded) now.get(k)?.replaceWith(img);
}

/** The type of an attachment's picture that is shown, wherever it is in the bundle: PNG and then JPEG before the rest, as
 * nbconvert's. */
export function pictureOf(att: object): string | undefined {
  const pictures = Object.keys(att).filter((mime) => DATA_IMG.test(`data:${mime};`));
  return ["image/png", "image/jpeg"].find((m) => pictures.includes(m)) ?? pictures[0];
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
    // (its base64 maybe split into lines, as nbformat allows)
    const mime = pictureOf(att);
    if (mime === undefined) return null;
    const data: unknown = att[mime], b64 = Array.isArray(data) ? data.join("") : data;
    if (typeof b64 !== "string") return null;
    const url = `data:${mime};base64,${b64.replace(/\s+/g, "")}`;
    return shownSize(url, o) ? url : null;
  }
  if (DATA_IMG.test(s)) return shownSize(s, o) ? s : null;
  if (o.remote !== false && /^https?:\/\/[^\s"'<>\\]+$/i.test(s)) return s;
  if (/^https?:/i.test(s)) return null;
  const own = o.picture?.(s);
  return own && /^blob:/.test(own.url) && (o.pixels ?? new PixelBudget(Infinity)).take(own, "own\n" + s) === null ? own.url : null;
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
    src = safeLink(decodeHTMLAttribute(raw));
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
    let attrs = "", src = "", alt = "", rawSrc = "";
    const seen = new Set<string>();
    for (const a of (m[3] ?? "").matchAll(ATTR)) {
      const an = a[1].toLowerCase();
      if (seen.has(an) || (!GLOBAL.includes(an) && !allowed.includes(an))) continue;
      seen.add(an);
      const raw = a[2] === undefined ? "" : a[2][0] === '"' || a[2][0] === "'" ? a[2].slice(1, -1) : a[2];
      if (an === "src") rawSrc = cocalcBlobSrc(raw);
      // (a CoCalc pasted picture: written below, from its own checked form)
      if (an === "src" && name === "img" && isCocalcBlob(rawSrc)) continue;
      const v = attribute(name, an, INTEGER_ATTRS.has(an) || an === "href" ? decodeHTMLAttribute(raw) : decodeEntities(raw), o);
      if (v === null) continue;
      if (an === "src") src = v;
      if (an === "alt") alt = v;
      attrs += v === "" && (an === "reversed" || an === "open") ? ` ${an}` : ` ${an}="${esc(v)}"`;
    }
    // (an outside link opens in another tab, without a handle on this one)
    if (name === "a" && /^https?:/i.test(/ href="([^"]*)"/.exec(attrs)?.[1] ?? "")) attrs += ' target="_blank" rel="noopener noreferrer"';
    if (name === "img" && isCocalcBlob(rawSrc)) {
      out += cocalcBlobMarkup(rawSrc, alt, o, attrs.replace(/ alt="[^"]*"/, ""));
      continue;
    }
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

