// The CLI page's sidecar (#18145): what `sagebrush notebook`'s page needs for the LaTeX editor and the examples gallery,
// as plain files beside the bundle (never inlined in it), and the manifest the bundle embeds (scripts/build-cli.mjs).
// William, Nov 2: "include the latex editor everywhere"; Dec 17, 10:3x PM PST: "the latex editor and examples are always
// available. That's it. I have no idea why one would want to hide either ever."
//
// The security review's conditions, built in here:
//   - each served name is an exact name, checked (no "..", no backslash, no leading "/", nothing a URL would decode or
//     split), and either one of the modules (the editor's sagebrush-latex*.js, the gallery's panel) or inside the examples
//     tree;
//   - the manifest maps each name to its file's sha256, a kind and a type; the file is stored under its sha256 (so no
//     request path ever becomes a file path), and the bundle checks the sha256 again on each read (src/notebook.ts);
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
import { join } from "node:path";
import { FONTS_MARK_RE, SHARED_CSS, sha256 } from "./examples-lib.mjs";

/** The sidecar's folder, beside the bundle (build/cli/, packages/sagebrush/dist/). */
export const SIDE_DIR = "page-sidecar";
/** The modules in web/dist: the LaTeX editor's (web/build.ts names every LaTeX-owned output sagebrush-latex*) and the
 *  examples gallery's panel (File ▸ Examples…, web/examples/panel.ts). */
export const MODULE = /^(?:sagebrush-latex[A-Za-z0-9._-]*|sagebrush-examples-panel)\.js$/;
const ID = /^(notebook|board|latex)\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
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

/** A generated page's bytes as served: self-contained (above); any script but JSON-LD, or anything left that the page
 *  would load from the server, stops the build. `katexCss`: web/dist/katex/katex.min.css's text. */
export function pageBytes(name, html, katexCss = "") {
  let out = html
    .replace(ALPHA, "")
    .replace(/<link rel="preload" href="\/katex\/fonts\/[^"]+" as="font" type="font\/woff2" crossorigin>\n?/g, "")
    .replace(/<link rel="icon" href="\/icons\/[^"]+">\n?/g, "");
  out = out.replace(/<link rel="stylesheet" href="\/katex\/katex\.min\.css">/g, () => (/class="katex/.test(html) ? `<style>${katexInline(katexCss)}</style>` : ""));
  for (const m of out.matchAll(/<script\b([^>]*)>/gi))
    if (!/\btype\s*=\s*["']?application\/ld\+json["']?/i.test(m[1])) throw new Error(`sidecar: ${name}: a script in a generated page: ${m[0].slice(0, 80)}`);
  // (what a page would load: a src, a stylesheet, a preload, a CSS url() not a data: URI. Links to follow (<a href>) and
  //  the canonical <link> load nothing)
  const css = [...out.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|\bstyle\s*=\s*"([^"]*)"/gi)].map((m) => m[1] ?? m[2]).join("\n");
  const loads = [...out.matchAll(/<(?!a\b)[a-z][^>]*\bsrc\s*=\s*["']?(?!data:)[^"'\s>]+|<link\b(?![^>]*\brel="canonical")[^>]*>/gi), ...css.matchAll(/url\(\s*["']?(?!data:)[^)'"]+|@import\b[^;]*/gi)].map((m) => m[0]);
  if (loads.length) throw new Error(`sidecar: ${name}: the page would load ${loads[0].slice(0, 100)} (a page on this computer is sandboxed: it can load nothing)`);
  return Buffer.from(out, "utf8");
}

/** The sidecar from a web dist (`webDir`: web/dist) and the examples corpus (`corpusDir`: examples/):
 *  { files: {name: {sha256, kind: "module" | "page" | "data", type}}, blobs: Map(sha256 -> bytes) }. */
export function sidecarFrom(webDir, corpusDir) {
  const files = {}, blobs = new Map();
  // (`join`: the file stored as two parts the server puts together, [a LaTeX preview as committed, the stylesheet its
  //  marker names], each checked by its own sha256 and the whole by the entry's: the corpus's one 369 KB copy of KaTeX's
  //  fonts, not one in each preview)
  const add = (name, bytes, kind, type, join) => {
    checkName(name);
    if (Object.hasOwn(files, name)) throw new Error(`sidecar: ${name} twice`);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (join) {
      for (const b of join) blobs.set(createHash("sha256").update(b).digest("hex"), b);
      if (!joinPreview(join[0], join[1]).equals(bytes)) throw new Error(`sidecar: ${name}: its parts don't make it`);
      files[name] = { sha256, kind, type, join: join.map((b) => createHash("sha256").update(b).digest("hex")) };
    } else {
      files[name] = { sha256, kind, type };
      blobs.set(sha256, bytes);
    }
  };
  for (const f of existsSync(webDir) ? readdirSync(webDir).sort() : []) if (MODULE.test(f)) add(f, readFileSync(join(webDir, f)), "module", "text/javascript; charset=utf-8");
  const ex = join(webDir, "examples");
  if (existsSync(join(ex, "index.json"))) {
    const catBytes = readFileSync(join(ex, "index.json"));
    const cat = JSON.parse(catBytes.toString("utf8"));
    if (!Array.isArray(cat?.examples)) throw new Error("sidecar: examples/index.json has no examples");
    add("examples/index.json", catBytes, "data", "application/json");
    const katexFile = join(webDir, "katex", "katex.min.css");
    if (!existsSync(katexFile)) throw new Error(`sidecar: no ${katexFile}: the pages with math need KaTeX's stylesheet`);
    const katexCss = readFileSync(katexFile, "utf8");
    for (const e of cat.examples) {
      if (typeof e?.id !== "string" || !ID.test(e.id)) throw new Error(`sidecar: refused example id ${JSON.stringify(e?.id)}`);
      const d = join(ex, ...e.id.split("/")), slug = e.id.split("/")[1];
      // (a generated page must be the generator's, never a corpus file of the same name; a LaTeX document's preview is
      //  the one exception, as the generator makes it from the committed preview.html (web/build-examples.ts
      //  latexPreview): it is served only if it is exactly that, the marker replaced by the corpus's KaTeX stylesheet)
      const page = (file, name) => {
        const html = readFileSync(join(d, file), "utf8");
        const corpusFile = corpusDir ? join(corpusDir, ...e.id.split("/"), file) : null;
        if (corpusFile && existsSync(corpusFile)) {
          if (!(file === "preview.html" && e.id.startsWith("latex/") && html === latexPreviewOf(readFileSync(corpusFile, "utf8"), corpusDir)))
            throw new Error(`sidecar: ${name} is also a corpus file (${e.id}/${file})`);
        }
        const bytes = pageBytes(name, html, katexCss);
        if (file === "preview.html" && corpusFile && existsSync(corpusFile)) {
          // (a LaTeX preview: stored as committed, and the corpus's stylesheet once; as served, exactly the page above)
          if (!bytes.equals(Buffer.from(html, "utf8"))) throw new Error(`sidecar: ${name}: a LaTeX preview the page checks changed`);
          add(name, bytes, "page", "text/html; charset=utf-8", [readFileSync(corpusFile), readFileSync(join(corpusDir, ...SHARED_CSS.split("/")))]);
        } else add(name, bytes, "page", "text/html; charset=utf-8");
      };
      // (what the panel frames: a LaTeX document's preview, not its page (which frames it), panel.ts choose)
      if (e.id.startsWith("latex/")) page("preview.html", `examples/${e.id}/preview.html`);
      else page("index.html", `examples/${e.id}/`);
      add(`examples/${e.id}/files.json`, readFileSync(join(d, "files.json")), "data", "application/json");
      add(`examples/${e.id}/${slug}.zip`, readFileSync(join(d, `${slug}.zip`)), "data", "application/octet-stream");
    }
  }
  return { files, blobs };
}

/** The sidecar's files written to `dir` (each under its sha256), the folder emptied first. */
export function writeSidecar(dir, side) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [sha256, bytes] of side.blobs) writeFileSync(join(dir, sha256), bytes);
}
