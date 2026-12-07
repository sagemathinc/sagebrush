// Markdown for the notebook's text cells (marked, GitHub flavor), bundled
// into the page script (web/build.ts).  Safe for untrusted notebooks: raw
// HTML is restricted to formatting (web/safe-html.ts: colored spans, bold,
// tables, images with a width, as Jupyter notebooks use), links and images
// keep only harmless URLs, and math ($...$, $$...$$, \(...\), \[...\]) becomes elements the page
// typesets with KaTeX (web/math.ts).  Images may refer to a cell's
// attachments (attachment:name), as in Jupyter.
import type { PixelBudget } from "./image-size";
import { Marked, type Tokens } from "marked";
import { remotePicture, safeHtml, safeImage, safeLink } from "./safe-html";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Options {
  // syntax highlighting of fenced code (Python and Sage), as HTML
  highlight?: (code: string, lang: string) => string | null;
  // a cell's attachments: name -> {mime: base64}
  attachments?: Record<string, Record<string, string>> | null;
  // false for what code produced: no images from other sites (an image's
  // address could carry away what the code read)
  remote?: boolean | "click";
  // the document's pictures' pixels (image-size.ts), counting its data: pictures
  pixels?: PixelBudget;
  // a cell attachment that refers to a workspace image file: its blob: URL and size once loaded (safe-html.ts)
  fileImage?: (path: string) => { url: string; w: number; h: number } | null;
  // the folder of the document those attachments belong to (its owner's, image-store.ts imageFolder): only it is read
  fileFolder?: string | null;
  // a Jupytext MyST notebook's directives and roles (web/myst, loaded only for one): an extension given render()
  // itself for its bodies, with these same options one level deeper (`depth`), and the inline renderer for titles
  myst?: MystHook;
  depth?: number;
}

export interface MystHook {
  extension(r: { render(src: string): string; inline(src: string): string; depth: number }): object;
}

// ---- math is taken out before the Markdown is read and put back after, as JupyterLab does, so that nothing in a
// formula is read as Markdown (a table's |, an emphasis's *, a link's ]) and nothing of the Markdown splits a formula.
// Ported from JupyterLab 4.6 (packages/rendermime/src/latex.ts, removeMath and processMath), BSD-3-Clause, Copyright
// (c) 2015-2026 Project Jupyter Contributors (NOTICE.md): the same splitting, pairing, brace counting and code-span protection. Here, a held
// piece is a private-use marker \uE000n\uE001 (never in a notebook's text: any already there are held as text first),
// single-backslash \( \[ delimiters are kept as before, and a <pre> written in the cell is held whole, so its blank
// lines don't end it.
type Held = { kind: "math" | "text" | "pre"; src: string };
const MATHSPLIT = /(\$\$?|\\(?:begin|end)\{[a-z]*\*?\}|\\[{}$]|[{}]|(?:\n\s*)+|\\\\(?:\(|\)|\[|\])|\\(?:\(|\)|\[|\]))/i;
const mark = (n: number) => "\uE000" + n + "\uE001";
function holdMath(text: string): { text: string; held: Held[] } {
  const held: Held[] = [];
  text = text.replace(/\r\n?/g, "\n").replace(/[\uE000\uE001]/g, (c) => (held.push({ kind: "text", src: c }), mark(held.length - 1)));
  // (a dollar in code, fenced or inline, is never math: ~D while the math is found, ~T for a tilde of the text)
  let unTilde = (t: string) => t;
  if (text.includes("`") || text.includes("~")) {
    text = text.replace(/~/g, "~T")
      .replace(/^(?<fence>`{3,}|(~T){3,})[^`\n]*\n([\s\S]*?)^\k<fence>`*$/gm, (w) => w.replace(/\$/g, "~D"))
      .replace(/(^|[^\\])(`+)([^\n]*?[^`\n])\2(?!`)/gm, (w) => w.replace(/\$/g, "~D"));
    unTilde = (t) => t.replace(/~([TD])/g, (_w, c) => (c === "T" ? "~" : "$"));
  }
  // (a <pre> written in the cell: whole, its blank lines and dollars its own)
  text = text.replace(/<pre\b[^>]*>[\s\S]*?<\/pre\s*>/gi, (w) => (held.push({ kind: "pre", src: unTilde(w) }), mark(held.length - 1)));
  const blocks = text.split(MATHSPLIT);
  const take = (i: number, j: number) => {
    held.push({ kind: "math", src: unTilde(blocks.slice(i, j + 1).join("")) });
    for (let k = j; k > i; k--) blocks[k] = "";
    blocks[i] = mark(held.length - 1);
  };
  let start: number | null = null, end: string | null = null, last: number | null = null, braces = 0;
  for (let i = 1; i < blocks.length; i += 2) {
    const b = blocks[i];
    if (start !== null) {
      if (b === end) {
        if (braces) last = i;
        else { take(start, i); start = end = last = null; }
      } else if (/\n.*\n/.test(b)) {
        if (last !== null) take(start, last);
        start = end = last = null; braces = 0;
      } else if (b === "{") braces++;
      else if (b === "}" && braces) braces--;
    } else if (b === "$" || b === "$$") { start = i; end = b; braces = 0; }
    else if (b === "\\\\(" || b === "\\\\[") { start = i; end = b[2] === "(" ? "\\\\)" : "\\\\]"; braces = 0; }
    else if (b === "\\(" || b === "\\[") { start = i; end = b[1] === "(" ? "\\)" : "\\]"; braces = 0; }
    else if (b.slice(1, 6) === "begin") { start = i; end = "\\end" + b.slice(6); braces = 0; }
  }
  if (start !== null && last !== null) take(start, last);
  return { text: unTilde(blocks.join("")), held };
}
// A held formula's TeX and whether it is displayed: $$ and \[ (one backslash or two) and environments are.
function texOf(src: string): { tex: string; display: boolean } {
  if (src.startsWith("$$")) return { tex: src.slice(2, -2), display: true };
  if (src.startsWith("$")) return { tex: src.slice(1, -1), display: false };
  if (src.startsWith("\\\\")) return { tex: src.slice(3, -3), display: src[2] === "[" };
  if (src.startsWith("\\(") || src.startsWith("\\[")) return { tex: src.slice(2, -2), display: src[1] === "[" };
  return { tex: src, display: true };
}
// The rendered HTML with the held pieces back: a formula as an element the page typesets (web/math.ts), but as its
// text where it isn't read as math: in code or preformatted text, or inside a tag (an attribute's value).
function putBack(html: string, held: Held[], opts: Options): string {
  const textOf = (s: string) => s.replace(/\uE000(\d+)\uE001/g, (_w, k) => esc(held[+k]?.src ?? ""));
  const math = (h: Held) => { const { tex, display } = texOf(h.src); return `<span class="math${display ? " display" : ""}" data-tex="${esc(tex.trim())}">${esc(h.src)}</span>`; };
  // (a paragraph that is only a displayed formula: a block of its own, as a $$ line was)
  html = html.replace(/<p>\uE000(\d+)\uE001<\/p>/g, (w, k) => {
    const h = held[+k];
    if (h?.kind !== "math" || !texOf(h.src).display) return w;
    return math(h).replace(/^<span/, "<div").replace(/<\/span>$/, "</div>");
  });
  let code = 0;
  return html.replace(/<(\/?)(code|pre)\b[^>]*>|<[^>]*>|\uE000(\d+)\uE001/gi, (w, close, tag, k) => {
    if (tag) { code = Math.max(0, code + (close ? -1 : 1)); return textOf(w); }
    if (k === undefined) return textOf(w);
    const h = held[+k];
    if (!h) return "";
    if (h.kind === "pre") return textOf(safeHtml(h.src, opts));
    return h.kind === "math" && !code ? math(h) : esc(h.src);
  });
}
function withMath(src: string, opts: Options, parse: (s: string) => string): string {
  const { text, held } = holdMath(src);
  return held.length ? putBack(parse(text), held, opts) : parse(text);
}

export function render(src: string, opts: Options = {}): string {
  const md = new Marked({ gfm: true, breaks: false });
  md.use({
    renderer: {
      html(t: Tokens.HTML | Tokens.Tag) {
        return safeHtml(t.text, opts);
      },
      link(t: Tokens.Link) {
        const text = this.parser.parseInline(t.tokens);
        const href = safeLink(t.href);
        if (href === null) return text;
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${t.title ? ` title="${esc(t.title)}"` : ""}${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
      },
      image(t: Tokens.Image) {
        const src = safeImage(t.href, opts);
        if (src === null) return esc(t.text);
        if (opts.remote === "click" && /^https?:/i.test(src)) return remotePicture(src, t.text);
        return `<img src="${esc(src)}" alt="${esc(t.text)}"${t.title ? ` title="${esc(t.title)}"` : ""}>`;
      },
      code(t: Tokens.Code) {
        const lang = (t.lang ?? "").trim().split(/\s/)[0];
        const hl = opts.highlight?.(t.text, lang) ?? null;
        return `<pre class="code"><code${lang ? ` data-lang="${esc(lang)}"` : ""}>${hl ?? esc(t.text)}</code></pre>\n`;
      },
    },
  });
  if (opts.myst) {
    const depth = opts.depth ?? 0;
    md.use(opts.myst.extension({
      render: (s) => render(s, { ...opts, depth: depth + 1 }),
      inline: (s) => withMath(s, opts, (t) => md.parseInline(t, { async: false }) as string),
      depth,
    }) as any);
  }
  return withMath(src, opts, (t) => md.parse(t, { async: false }) as string);
}
