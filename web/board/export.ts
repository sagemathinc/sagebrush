// A board as one HTML file (Download as HTML): the board page, its script,
// and the document, inline, so it opens anywhere, offline, from a file or an
// email attachment, and can be put on any web server as it is.  Its code
// items show their code but don't run: the file carries no interpreter, and
// says so (page.ts).  With math,
// KaTeX comes too (its module as text, imported from a Blob, and its
// stylesheet with the fonts as data: URLs), about 0.7 MB more.  It is the
// whole board: pages, the tour, printing, even editing (kept in that
// browser) and exporting again.
//
// The file states its own page policy (../csp-policy.mts boardFilePolicy).
//
// The parts are fetched from the site (/board/index.html, board.js,
// ../sagebrush-math.js, ../katex/), or, in an exported file, taken from its
// own copies (#sb-template, #sb-board, #sb-math, #sb-katex).

import { getOwn, type BoardDoc } from "./doc";
import type { CachedOutputs } from "./outcache";
import { sha256Hex } from "../../src/runtime/sha256";
import { render as markdown } from "../markdown";
import { boardFilePolicy, inlineScripts, policyOrigins } from "../csp-policy.mts";
import { FILES_RUNNER_SCRIPT } from "../notebook/files-runner.js";
import { OWN_ENGINE, checked, embeddedText, engineFiles, fetched, pack, type EngineRef } from "./engine";

/** Where a file exported from the desktop app finds its engine: the public site, by the engine's id.  The app's own
 * page is a local server (http://127.0.0.1:<a port>/) that a downloaded file can't reach, and that goes when the app
 * quits. */
export const PUBLIC_ENGINE_SITE = "https://sagebrush.space/";
const inDesktopApp = () => (globalThis as { __SB_DESKTOP_APP__?: unknown }).__SB_DESKTOP_APP__ === true;

/** Whether the public site is known to have engine `id` (its manifest answers), so that a file naming it can fetch it
 * there.  False for a 404 and for any failure to tell (no network, another error) alike. */
async function published(id: string): Promise<boolean> {
  try {
    return (await fetch(new URL(`engine/${id}/manifest.json`, PUBLIC_ENGINE_SITE), { cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

/** Whether a downloaded file can fetch its engine from `site`, in every browser: its policy can name it (a host with a "."
 * at its end, Firefox doesn't take). */
const nameable = (site: string) => policyOrigins([site]).some((o) => !/\.(:\d+)?$/.test(o));

/** Whether this page is an exported file (its document embedded). */
export const embedded = () => document.getElementById("sb-doc");

/** An exported file's engine: the site it came from, and the engine's id (engine.ts). */
export function engineRef(): EngineRef | null {
  try {
    const r = JSON.parse(document.getElementById("sb-engine-ref")?.textContent ?? "null");
    return r && typeof r.site === "string" && typeof r.id === "string" && /^https?:/.test(r.site) ? { site: r.site, id: r.id } : null;
  } catch {
    return null;
  }
}

/** The outputs an exported file carries (#sb-outputs), as they are: outcache.ts carriedOutputs() checks them. */
export function fileOutputs(): unknown {
  try {
    return JSON.parse(document.getElementById("sb-outputs")?.textContent ?? "null");
  } catch {
    return null;
  }
}

// text for a <script> or <style>: nothing that ends it early, and no "<!--"
// (after which the parser takes a "<script" as nested, and the script's own
// end as that one's: the page stops loading); undone by unescapeInline
const inline = (s: string) => s.replace(/<\/(script|style)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
// JavaScript for a <script>: the same, written \x3C, which is "<" in a string,
// a template and a regular expression alike (where "\!" may not be), and
// stays as it is when exported again
const inlineJs = (s: string) => s.replace(/<(\/script|!--)/gi, "\\x3C$1");

// a script's hash, as a page policy names it (of its UTF-8; in step, and where there is no crypto.subtle, a page on plain http)
const scriptHash = (s: string) => `'sha256-${btoa(sha256Hex(new TextEncoder().encode(s)).replace(/../g, (x) => String.fromCharCode(parseInt(x, 16))))}'`;

async function text(url: URL): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url.pathname}: ${r.status} ${r.statusText}`);
  return r.text();
}

function base64(bytes: ArrayBuffer): string {
  let s = "";
  const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

// KaTeX's stylesheet with its woff2 fonts inline (the woff and ttf
// alternatives dropped: every browser that runs the board reads woff2)
async function katexCss(base: URL): Promise<string> {
  const css = await text(new URL("katex/katex.min.css", base));
  const fonts = new Map<string, string>();
  for (const m of css.matchAll(/url\((fonts\/[^)]+\.woff2)\)/g)) {
    if (fonts.has(m[1])) continue;
    const r = await fetch(new URL("katex/" + m[1], base));
    if (!r.ok) throw new Error(`katex/${m[1]}: ${r.status}`);
    fonts.set(m[1], "data:font/woff2;base64," + base64(await r.arrayBuffer()));
  }
  return katexFontsInline(css, (f) => fonts.get(f)!);
}

/** KaTeX's stylesheet with each font's woff2 as `font(its path)` gives it, a data: URL (web/build.ts too). */
export function katexFontsInline(css: string, font: (path: string) => string): string {
  return css.replace(/src:([^;}]*)/g, (_, list: string) => {
    const w = /url\((fonts\/[^)]+\.woff2)\)\s*format\("woff2"\)/.exec(list);
    return w ? `src:url(${font(w[1])}) format("woff2")` : "src:" + list;
  });
}

// the texts a board shows as Markdown (doc.ts), on every page, drawn yet or not (a hint as its question shows it), and the
// names of its notes' pictures (a page's background shows only a picture the board carries)
const MARKDOWN = new Set(["text", "detail", "intro", "say", "about"]);
function shownIn(x: any, texts: string[] = [], names = new Set<string>()): { texts: string[]; names: Set<string> } {
  for (const [k, v] of Object.entries(x ?? {}) as [string, any][]) {
    if (typeof v === "string") { if (MARKDOWN.has(k)) texts.push(v); else if (k === "image") names.add(v); }
    else if (k === "options" && Array.isArray(v)) texts.push(...v.map((o) => (typeof o === "string" ? o : o?.label ?? o?.value)).filter((s) => typeof s === "string"));
    else if (k === "hints" && Array.isArray(v)) texts.push(...v.filter((h) => typeof h === "string").map((h) => `**Hint 1.** ${h}`));
    else if (v && typeof v === "object" && k !== "background" && k !== "points") shownIn(v, texts, names);
  }
  return { texts, names };
}
/** Whether a text can show a picture at all: each form of one, in Markdown and in HTML, has one of these in it. */
export const canShowPicture = (s: string) => /!\[|<img/i.test(s);
/** The addresses of a board's pictures at other sites: those in its texts, as they are shown (rendered and cleaned, then
 * read in a document of their own, which loads nothing), and its notes' own.  `doc` is read at once, its texts rendered
 * one by one, the page having its turn between them. */
export async function pictureUrls(doc: BoardDoc): Promise<string[]> {
  const { texts, names } = shownIn(doc);
  const urls = [...names].map((n) => getOwn(doc.images, n)?.src ?? "");
  let since = performance.now();
  for (const s of texts) {
    if (!canShowPicture(s)) continue;
    if (performance.now() - since > 30) { await new Promise((r) => setTimeout(r)); since = performance.now(); }
    const read = new DOMParser().parseFromString(markdown(s, { remote: true }), "text/html");
    for (const i of read.images) urls.push(i.getAttribute("src") ?? "");
  }
  return urls.filter((u) => /^https:/i.test(u));
}

/** The board page as one HTML file holding `doc`; with `python`, the code's
 * engine too (engine.ts), compressed, so its code runs without the network. */
export async function exportHtml(doc: BoardDoc, o: { python?: boolean; outputs?: CachedOutputs[]; carried?: (site?: string) => void } = {}): Promise<string> {
  const own = (id: string) => document.getElementById(id)?.textContent ?? null;
  const here = new URL(".", location.href); // (the board's directory: /board/)
  const site = new URL("..", here);
  const math = /\$|\\\(|\\\[/.test(JSON.stringify(doc));
  const ex = !!embedded();
  const template = ex ? unescapeInline(own("sb-template")!) : await text(new URL("index.html", here));
  // (the page without sync: board-nosync.js, built beside board.js with the frame's inlined copy, never the site's own
  // board.js, which carries the sync owner; fetched as itself, smaller than board.js, not out of the frame page)
  const board = ex ? own("sb-board")! : await text(new URL("board-nosync.js", here));
  const mathJs = !math ? null : ex && own("sb-math") ? own("sb-math")! : await text(new URL("sagebrush-math.js", site));
  const mathCss = !math ? null : ex && own("sb-katex") ? own("sb-katex")! : await katexCss(site);
  // the engine: where it comes from (this site, or the file's), and with
  // python its parts, each checked (or carried as they are from a file that has them)
  // (an exported file's own; a page that names its engine's site (the frame, `sagebrush board open`'s page) that one;
  // the desktop app the public site; else this page's site, the engine beside it)
  const named = engineRef();
  const ref: EngineRef | null = ex ? named : named ?? (OWN_ENGINE ? { site: inDesktopApp() ? PUBLIC_ENGINE_SITE : site.href, id: OWN_ENGINE.id } : null);
  // (the desktop app's engine not known to be on the public site, unpublished or not checkable: a board with code
  // carries it, so that its code runs, and the caller says so (`carried`); and so does one from a site a downloaded file
  // can't fetch from (`carried` given its host), a file's or the frame's own page there too)
  const engine: string[] = [];
  let unasked = false, far = false;
  if (!o.python && ref && OWN_ENGINE && /"code"\s*:/.test(JSON.stringify(doc))) {
    far = !nameable(ref.site);
    unasked = far || (!ex && ref.site === PUBLIC_ENGINE_SITE && inDesktopApp() && !(await published(OWN_ENGINE.id)));
  }
  if (ref) engine.push(`<script type="application/json" id="sb-engine-ref">${JSON.stringify(ref).replace(/</g, "\\u003c")}</script>`);
  if (ref && (o.python || unasked) && OWN_ENGINE) {
    // (from the files beside this page, this build's, each checked against
    // its SHA-256; else, a page older than the site's files, from the engine's
    // own address: an engine not published there can still be carried)
    const local = checked(fetched(site.href), OWN_ENGINE.files), published = checked(fetched(new URL(`engine/${OWN_ENGINE.id}/`, ref.site).href), OWN_ENGINE.files);
    const have = embeddedText(), get = (name: string) => (ex ? published(name) : local(name).catch(() => published(name)));
    // (every part, the Sage library too: a file's board may change its language, William)
    const parts: string[] = [];
    try {
      for (const name of engineFiles(true, Object.keys(OWN_ENGINE.files))) parts.push(`<script type="application/octet-stream" data-sb-engine="${name}">${have.get(name) ?? (await pack(await get(name)))}</script>`);
      engine.push(...parts);
      if (unasked) o.carried?.(far ? new URL(ref.site).host : undefined);
    } catch (e) {
      // (a file that has no engine and may not fetch one is still exported, and says why its code can't run)
      if (!(unasked && ex)) throw e;
    }
  }
  // (the slow items' outputs, keyed by what produced them: outcache.ts, carriedOutputs())
  const outputs = o.outputs?.length ? JSON.stringify(o.outputs.map(({ where: _w, ...e }) => e)).replace(/</g, "\\u003c") : null;
  const json = JSON.stringify(doc).replace(/</g, "\\u003c"), pictures = await pictureUrls(doc);
  return assemble(template, { doc: json, outputs, mathJs, mathCss, engine, site: ref?.site, pictures, board, title: doc.title ?? "Board", generator: `exported ${new Date().toISOString().slice(0, 10)}` });
}

/** The board page's template with its parts inline in place of its script:
 * an exported file (exportHtml), or the frame other sites show a board in
 * (frameHtml).  `doc` is the document's JSON, its "<"s escaped; `site`, its
 * engine's; `pictures`, its pictures' addresses.  A file states its page policy, for the scripts it has; the
 * frame's (`from`) is its server's to state. */
/** The site's early-alpha notice, as web/build.ts puts it in the site's own board page (web/alpha-banner.js). */
export const ALPHA_BANNER_TAG = '<script src="/alpha-banner.js" defer></script>\n';
export function assemble(template: string, p: { doc: string; from?: "parent"; outputs?: string | null; mathJs?: string | null; mathCss?: string | null; engine?: string[]; site?: string; pictures?: string[]; board: string; title: string; generator: string }): string {
  // (never the site's early-alpha notice: a downloaded board, the frame other sites embed and a file
  // exported again from either are not the site's pages, whichever copy of the page they were made from)
  template = template.split(ALPHA_BANNER_TAG).join("");
  const script = `<script type="module" id="sb-board">${inlineJs(p.board)}</script>`;
  const policy = p.from ? "" : boardFilePolicy(
    [...inlineScripts(template + script), FILES_RUNNER_SCRIPT].map(scriptHash),
    p.site ? policyOrigins([p.site, PUBLIC_ENGINE_SITE]) : [],
    policyOrigins(p.pictures ?? []),
  );
  // (the template rides along for exporting again, its scripts' ends escaped
  // as everything inline is, and unescaped when used)
  const parts = [
    `<script type="application/json" id="sb-doc"${p.from ? ` data-sb-from="${p.from}"` : ""}>${p.doc}</script>`,
    p.outputs ? `<script type="application/json" id="sb-outputs">${p.outputs}</script>` : "",
    `<script type="text/plain" id="sb-template">${inline(template)}</script>`,
    p.mathJs ? `<script type="text/plain" id="sb-math">${inlineJs(p.mathJs)}</script>` : "",
    p.mathCss ? `<style id="sb-katex">${inline(p.mathCss)}</style>` : "",
    ...(p.engine ?? []),
    script,
  ].join("\n");
  const title = p.title.replace(/[<&]/g, (c) => (c === "<" ? "&lt;" : "&amp;"));
  return template
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace(/<link rel="canonical"[^>]*>\n?/, "")
    .replace(/<meta name="generator"[^>]*>\n?/, "")
    // (the encoding first: a browser looks for it in the first 1024 bytes only, and the policy can be long)
    .replace(/<meta charset="utf-8">\n?/, "")
    .replace(/<head>/, () => `<head>\n<meta charset="utf-8">\n<meta name="generator" content="Sagebrush boards (sagebrush.space/board), ${p.generator}">${policy && `\n<meta http-equiv="Content-Security-Policy" content="${policy}">`}`)
    .replace(/<script type="module" src="[^"]*board\.js"><\/script>/, () => parts);
}

/** The frame another site shows a board in (/frame/board/; design/frame.md):
 * the exported page with every part but the document, which its parent posts
 * (page.ts).  Its engine is the one it was built with, from the site it is
 * served from.  Made by web/build.ts. */
export function frameHtml(template: string, board: string, mathJs: string, mathCss: string): string {
  return assemble(template, { doc: "null", from: "parent", mathJs, mathCss, board, title: "Board — Sagebrush", generator: "a frame for other sites' pages" });
}

/** The text of an embedded part an exported page carries (#sb-template has its scripts' ends escaped). */
export function unescapeInline(s: string): string {
  return s.replace(/<\\\/(script|style)/gi, "</$1").replace(/<\\!--/g, "<!--");
}
