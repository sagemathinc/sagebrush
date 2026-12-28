// The CLI page's sidecar (#18145): what `sagebrush notebook`'s page needs for the LaTeX editor and the examples gallery,
// as plain files beside the bundle (never inlined in it), and the manifest the bundle embeds (scripts/build-cli.mjs).
// William, Nov 2: "include the latex editor everywhere"; Dec 17, 10:3x PM PST: "the latex editor and examples are always
// available. That's it. I have no idea why one would want to hide either ever."
//
// The security review's conditions, built in here:
//   - each served name is an exact name, checked (no "..", no backslash, no leading "/", nothing a URL would decode or
//     split), and either one of the modules (the editor's sagebrush-latex*.js, the gallery's panel) or inside the examples
//     tree;
//   - the manifest maps each name to its file's sha256, a kind, a type and its parts' offsets, lengths and sha256s in
//     the one sidecar file (so no request path ever becomes a file path), and the bundle checks each part's sha256 and
//     the whole's again on each read (src/notebook.ts);
//   - only the generator's own output is served, and only what File ▸ Examples… reaches (web/examples/panel.ts,
//     copy.ts): the catalog; per example the preview the panel frames (a notebook's or a board's page, a LaTeX
//     document's preview.html), its files.json and its ZIP. Never the corpus's own files one by one; a page whose name is
//     also a corpus file is refused (a LaTeX preview only if it is exactly the generator's transform of the committed one);
//   - a generated page may have no script but JSON-LD (type="application/ld+json"): any other refuses the build.
//
// A page is served sandboxed (src/notebook.ts examplePageCsp): an opaque origin, whose every request the server's gate
// refuses (its SameSite=Strict cookie isn't sent, Sec-Fetch-Site is cross-site). So each page is made self-contained
// here: the site's early-alpha notice, its icon and its font preloads taken out, and KaTeX's stylesheet put in where a
// page has math (without its @font-face: the math in the system's fonts). A LaTeX preview carries its own (fonts as
// data: URIs, examples/shared/katex-preview.css). Any other reference to a file of the server refuses the build.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FONTS_MARK_RE, SHARED_CSS, sha256 } from "./examples-lib.mjs";

/** The sidecar: one file beside the bundle (build/cli/, packages/sagebrush/dist/), each served file's parts at the
 *  offsets the manifest gives (the npm package stays a handful of files: scripts/test-install-timing.mjs). */
export const SIDE_FILE = "page-sidecar.bin";
/** The modules in web/dist: the LaTeX editor's (web/build.ts names every LaTeX-owned output sagebrush-latex*), the panel its
 *  TimeTravel shows (sagebrush-tt.js), and the examples gallery's panel (File ▸ Examples…, web/examples/panel.ts). */
// (not the editor's own page in a frame, nor that frame's sandbox (web/latex/frame.ts): the Agents page's, which the CLI
//  doesn't serve)
export const MODULE = /^(?:sagebrush-latex(?!-(?:frame|sandbox)\.js$)[A-Za-z0-9._-]*|sagebrush-examples-panel|sagebrush-tt)\.js$/;
// (no boards: the CLI's server doesn't serve the board page, so a board's copy would have nowhere to open)
const ID = /^(notebook|latex)\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
// (the site's early-alpha notice, web/alpha-banner.js: its comment and tag, as scripts/build-cli.mjs takes it out of
//  index.html)
const ALPHA = /(?:<!-- the early-alpha notice[^\n]*-->\n?)?<script src="\/alpha-banner\.js" defer><\/script>\n?/g;

/** What the generator makes of a committed LaTeX preview (web/build-examples.ts latexPreview): its one stylesheet
 *  marker, naming the corpus's KaTeX stylesheet by sha256, replaced by that stylesheet; null if it isn't one. */
export function latexPreviewOf(committed, corpusDir) {
  const cssFile = join(corpusDir, ...SHARED_CSS.split("/"));
  if (!existsSync(cssFile) || /<script/i.test(committed)) return null;
  const css = readFileSync(cssFile, "utf8");
  const marks = [...committed.matchAll(FONTS_MARK_RE)];
  if (marks.length !== 1 || marks[0][1] !== sha256(css)) return null;
  return committed.replace(marks[0][0], () => `<style>${css}</style>`);
}

/** A LaTeX preview put together from its stored parts, as src/notebook.ts does: the committed preview's one marker
 *  naming the stylesheet's sha256, replaced by the stylesheet. Bytes in, bytes out. */
export function joinPreview(committed, css) {
  const mark = Buffer.from(`<style data-sagebrush-shared="katex" data-sha256="${createHash("sha256").update(css).digest("hex")}"></style>`);
  const at = committed.indexOf(mark);
  if (at < 0 || committed.indexOf(mark, at + 1) >= 0) throw new Error("sidecar: a LaTeX preview without exactly one marker for its stylesheet");
  return Buffer.concat([committed.subarray(0, at), Buffer.from("<style>"), css, Buffer.from("</style>"), committed.subarray(at + mark.length)]);
}

/** A served name, or the build stops. */
export function checkName(name) {
  if (typeof name !== "string" || !name || name.includes("..") || name.includes("\\") || name.startsWith("/") || /[\0-\x20%?#"'<>]/.test(name))
    throw new Error(`sidecar: refused name ${JSON.stringify(name)}`);
  if (!(MODULE.test(name) || (name.startsWith("examples/") && !name.includes("//"))))
    throw new Error(`sidecar: ${JSON.stringify(name)} is neither one of the editor's modules nor in the examples tree`);
  return name;
}

/** KaTeX's stylesheet as a page on this computer has it inline: without its @font-face rules (no font is fetched). */
export const katexInline = (css) => css.replace(/@font-face\{[^}]*\}/g, "").replace(/<\/style/gi, "");

// (the attributes by which an element loads or goes to something; an <a>'s or <area>'s href only goes when followed,
//  and the canonical <link> loads nothing)
const LOADS = new Set(["src", "srcset", "imagesrcset", "poster", "background", "data", "href", "xlink:href", "action", "formaction", "ping", "codebase", "archive", "longdesc", "lowsrc", "dynsrc", "manifest", "icon"]);
const TAG = /<([a-zA-Z][\w:-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/g;
const ATTR = /([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** A generated page's bytes as served: self-contained (above); any script but JSON-LD, or anything left that the page
 *  would load from the server, stops the build. `katexCss`: web/dist/katex/katex.min.css's text. */
export function pageBytes(name, html, katexCss = "") {
  let out = html
    .replace(ALPHA, "")
    .replace(/<link rel="preload" href="\/katex\/fonts\/[^"]+" as="font" type="font\/woff2" crossorigin>\n?/g, "")
    .replace(/<link rel="icon" href="\/icons\/[^"]+">\n?/g, "");
  out = out.replace(/<link rel="stylesheet" href="\/katex\/katex\.min\.css">/g, () => (/class="katex/.test(html) ? `<style>${katexInline(katexCss)}</style>` : ""));
  const loads = [], css = [...out.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  // (every tag read: one this check can't parse stops the build rather than go unchecked; the text of <style> and
  //  <script> blocks isn't markup)
  const markup = out.replace(/(<(style|script)\b[^>]*>)[\s\S]*?(<\/\2>)/gi, "$1$3");
  const opened = (markup.match(/<[a-zA-Z]/g) ?? []).length, read = [...markup.matchAll(TAG)].length;
  if (opened !== read) throw new Error(`sidecar: ${name}: a tag the page check can't read (${opened} opened, ${read} read)`);
  for (const t of markup.matchAll(TAG)) {
    const tag = t[1].toLowerCase(), attrs = [...t[2].matchAll(ATTR)].map((a) => [a[1].toLowerCase(), (a[2] ?? a[3] ?? a[4] ?? "").trim()]);
    // (a script: JSON-LD's type exactly, a data block that never runs; any other stops the build)
    if (tag === "script" && !attrs.some(([n, v]) => n === "type" && v.toLowerCase() === "application/ld+json")) throw new Error(`sidecar: ${name}: a script in a generated page: ${t[0].slice(0, 80)}`);
    if (tag === "script" && attrs.some(([n]) => n === "src")) throw new Error(`sidecar: ${name}: a script in a generated page: ${t[0].slice(0, 80)}`);
    const canonical = tag === "link" && attrs.some(([n, v]) => n === "rel" && v.toLowerCase() === "canonical");
    for (const [n, v] of attrs) {
      if (n === "style") css.push(v);
      else if (n === "http-equiv" && /refresh/i.test(v)) loads.push(t[0]);
      else if (n === "srcset" || n === "imagesrcset") loads.push(t[0]);
      else if (LOADS.has(n) && !(n === "href" && (tag === "a" || tag === "area" || canonical)) && !/^(data:|#)/i.test(v)) loads.push(t[0]);
    }
  }
  for (const c of css) for (const m of c.matchAll(/url\(\s*["']?(?!data:)[^)'"]*|@import\b[^;]*|image-set\(\s*["'](?!data:)[^'"]*/gi)) loads.push(m[0]);
  if (loads.length) throw new Error(`sidecar: ${name}: the page would load ${loads[0].slice(0, 100)} (a page on this computer is sandboxed: it can load nothing)`);
  return Buffer.from(out, "utf8");
}

/** The sidecar from a web dist (`webDir`: web/dist) and the examples corpus (`corpusDir`: examples/): { files: {name:
 *  {sha256, kind: "module" | "page" | "data", type, parts: [[offset, length, sha256], ...]}}, blob }. A file is one part,
 *  or a LaTeX preview two (joinPreview): the preview as committed and the corpus's stylesheet, stored once for all. */
export function sidecarFrom(webDir, corpusDir) {
  const files = {}, chunks = [], at = new Map();
  let size = 0;
  const part = (bytes) => {
    const h = createHash("sha256").update(bytes).digest("hex");
    if (!at.has(h)) { at.set(h, [size, bytes.length, h]); chunks.push(bytes); size += bytes.length; }
    return at.get(h);
  };
  const add = (name, bytes, kind, type, join) => {
    checkName(name);
    if (Object.hasOwn(files, name)) throw new Error(`sidecar: ${name} twice`);
    if (join && !joinPreview(join[0], join[1]).equals(bytes)) throw new Error(`sidecar: ${name}: its parts don't make it`);
    files[name] = { sha256: createHash("sha256").update(bytes).digest("hex"), kind, type, parts: (join ?? [bytes]).map(part) };
  };
  for (const f of existsSync(webDir) ? readdirSync(webDir).sort() : []) if (MODULE.test(f)) add(f, readFileSync(join(webDir, f)), "module", "text/javascript; charset=utf-8");
  const ex = join(webDir, "examples");
  if (existsSync(join(ex, "index.json"))) {
    const cat = JSON.parse(readFileSync(join(ex, "index.json"), "utf8"));
    if (!Array.isArray(cat?.examples)) throw new Error("sidecar: examples/index.json has no examples");
    // (the catalog without the boards, which the CLI's page can't open: ID)
    const shown = cat.examples.filter((e) => e?.kind !== "board");
    add("examples/index.json", Buffer.from(JSON.stringify({ ...cat, examples: shown })), "data", "application/json");
    const katexFile = join(webDir, "katex", "katex.min.css");
    if (!existsSync(katexFile)) throw new Error(`sidecar: no ${katexFile}: the pages with math need KaTeX's stylesheet`);
    const katexCss = readFileSync(katexFile, "utf8");
    for (const e of shown) {
      if (typeof e?.id !== "string" || !ID.test(e.id)) throw new Error(`sidecar: refused example id ${JSON.stringify(e?.id)}`);
      const d = join(ex, ...e.id.split("/")), slug = e.id.split("/")[1];
      // (what the panel frames: a LaTeX document's preview, not its page (which frames it), panel.ts choose. A generated
      //  page must be the generator's, never a corpus file of the same name; a LaTeX preview is the one exception, made
      //  by the generator from the committed preview.html (web/build-examples.ts latexPreview): served only if it is
      //  exactly that, which needs the committed one)
      if (e.id.startsWith("latex/")) {
        const name = `examples/${e.id}/preview.html`, html = readFileSync(join(d, "preview.html"), "utf8");
        const committed = corpusDir ? join(corpusDir, ...e.id.split("/"), "preview.html") : null;
        if (!committed || !existsSync(committed)) throw new Error(`sidecar: ${name}: no committed preview.html in the corpus to check it against`);
        if (html !== latexPreviewOf(readFileSync(committed, "utf8"), corpusDir)) throw new Error(`sidecar: ${name} is also a corpus file (${e.id}/preview.html), and not the generator's transform of it`);
        const bytes = pageBytes(name, html, katexCss);
        if (!bytes.equals(Buffer.from(html, "utf8"))) throw new Error(`sidecar: ${name}: a LaTeX preview the page check changed`);
        add(name, bytes, "page", "text/html; charset=utf-8", [readFileSync(committed), readFileSync(join(corpusDir, ...SHARED_CSS.split("/")))]);
      } else {
        const name = `examples/${e.id}/`;
        if (corpusDir && existsSync(join(corpusDir, ...e.id.split("/"), "index.html"))) throw new Error(`sidecar: ${name} is also a corpus file (${e.id}/index.html)`);
        add(name, pageBytes(name, readFileSync(join(d, "index.html"), "utf8"), katexCss), "page", "text/html; charset=utf-8");
      }
      add(`examples/${e.id}/files.json`, readFileSync(join(d, "files.json")), "data", "application/json");
      add(`examples/${e.id}/${slug}.zip`, readFileSync(join(d, `${slug}.zip`)), "data", "application/octet-stream");
    }
  }
  return { files, blob: Buffer.concat(chunks) };
}

/** A served file's bytes from a sidecar's blob, as src/notebook.ts reads them (the tests' own copy). */
export function bytesOf(side, name, blob = side.blob) {
  const ps = side.files[name].parts.map(([o, n]) => blob.subarray(o, o + n));
  return ps.length === 2 ? joinPreview(ps[0], ps[1]) : ps[0];
}

/** The sidecar written to `file` (an older layout's folder beside it removed). */
export function writeSidecar(file, side) {
  rmSync(join(dirname(file), "page-sidecar"), { recursive: true, force: true });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, side.blob);
}
