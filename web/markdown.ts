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
// (c) 2015-2026 Project Jupyter Contributors (NOTICE.md): the same splitting, pairing, brace counting (a formula left
// open with its braces unbalanced ends at its last possible close, and the search goes on after it) and protection
// of code. Here, more is protected from the search than code's dollars, as master's renderer never read math there:
// a backslash too, so \( in code is no delimiter; fences indented up to three spaces and code spans across lines; HTML
// code, pre, kbd and samp; a tag's attributes; a link's destination and title, an image's alt, a reference's label.
// A held formula is a marker @<c1>n<c2>@, its two characters private-use ones the cell doesn't hold (as characters or
// as character references), the @ punctuation so that emphasis around it is read as around JupyterLab's @@n@@.
// One-backslash \( \[ delimiters are kept, as before.
type Held = { src: string; display: boolean };
const MATHSPLIT = /(\$\$?|\\(?:begin|end)\{[a-z]*\*?\}|\\[{}$]|[{}]|(?:\n\s*)+|\\\\(?:\(|\)|\[|\])|\\(?:\(|\)|\[|\]))/i;
// (a protected stretch: ~D for $, ~B for \, ~L for <, ~T for a tilde of the text, while the math is found)
const guard = (s: string, lt = false) => s.replace(/\$/g, "~D").replace(/\\/g, "~B").replace(lt ? /</g : /(?!)/g, "~L");
const unguard = (s: string) => s.replace(/~([TDBL])/g, (_w, c) => ({ T: "~", D: "$", B: "\\", L: "<" })[c as "T"]);
function markers(text: string): [string, string] {
  const used = new Set<number>();
  for (const c of text) { const n = c.codePointAt(0)!; if (n >= 0xe000 && n <= 0xf8ff) used.add(n); }
  for (const m of text.matchAll(/&#(x[0-9a-f]+|\d+);?/gi)) used.add(m[1][0] === "x" || m[1][0] === "X" ? parseInt(m[1].slice(1), 16) : +m[1]);
  const free: string[] = [];
  for (let n = 0xe000; n <= 0xf8ff && free.length < 2; n++) if (!used.has(n)) free.push(String.fromCharCode(n));
  return [free[0], free[1]];
}
function holdMath(text: string): { text: string; held: Held[]; open: string; close: string } {
  const held: Held[] = [];
  text = text.replace(/\r\n?/g, "\n");
  const [c1, c2] = markers(text), open = "@" + c1, close = c2 + "@";
  // (what math is never read in)
  text = text.replace(/~/g, "~T")
    .replace(/^( {0,3})(`{3,}|(?:~T){3,})([^`\n]*\n[\s\S]*?)(?:^ {0,3}\2(?:`|~T)*[ \t]*$|(?![\s\S]))/gm, (w) => guard(w, true))
    .replace(/(^|[^\\`])(`+)((?:[^`\n]|\n(?![ \t]*\n))*?[^`\n])\2(?!`)/gm, (w) => guard(w, true))
    .replace(/<(code|pre|kbd|samp)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (w) => w.replace(/^(<[^>]*>)([\s\S]*?)(<\/[^>]*>)$/, (_m, a, b, c) => guard(a) + guard(b) + c))
    .replace(/<[a-zA-Z][^<>]*>/g, (w) => guard(w))
    .replace(/!\[([^\]\n]*)\]/g, (w) => guard(w))
    .replace(/\]\(((?:[^()\n]|\([^()\n]*\))*)\)/g, (w) => guard(w))
    .replace(/\]\[([^\]\n]+)\]/g, (w) => guard(w))
    .replace(/^( {0,3}\[)([^\]\n]+)(\]:)/gm, (w) => guard(w));
  // (a blank line written inside a <pre> would end the HTML block it is in: a line break of its own instead)
  text = text.replace(/<pre\b[^>]*>[\s\S]*?<\/pre\s*>/gi, (w) => w.replace(/\n[ \t]*\n/g, "\n&#10;"));
  const blocks = text.split(MATHSPLIT);
  const take = (i: number, j: number) => {
    let src = unguard(blocks.slice(i, j + 1).join(""));
    // (a formula across lines of a quote: the quote's > are the quote's, not the formula's)
    const before = blocks.slice(0, i).join(""), line = before.slice(before.lastIndexOf("\n") + 1);
    if (/^[ \t]*(?:>[ \t]?)+[ \t]*$/.test(line)) src = src.replace(/\n[ \t]*(?:>[ \t]?)+/g, "\n");
    const display = /^(?:\$\$|\\\\?\[|\\begin)/.test(src);
    held.push({ src, display });
    for (let k = j; k > i; k--) blocks[k] = "";
    blocks[i] = open + (held.length - 1) + close;
  };
  let start: number | null = null, end: string | null = null, last: number | null = null, braces = 0;
  for (let i = 1; i < blocks.length; i += 2) {
    const b = blocks[i];
    if (start !== null) {
      if (b === end) {
        if (braces) last = i;
        else { take(start, i); start = end = last = null; }
      } else if (/\n.*\n/.test(b)) {
        if (last !== null) { i = last; take(start, last); }
        start = end = last = null; braces = 0;
      } else if (b === "{") braces++;
      else if (b === "}" && braces) braces--;
    } else if (b === "$" || b === "$$") { start = i; end = b; braces = 0; }
    else if (b === "\\\\(" || b === "\\\\[") { start = i; end = b[2] === "(" ? "\\\\)" : "\\\\]"; braces = 0; }
    else if (b === "\\(" || b === "\\[") { start = i; end = b[1] === "(" ? "\\)" : "\\]"; braces = 0; }
    else if (b.slice(1, 6) === "begin") { start = i; end = "\\end" + b.slice(6); braces = 0; }
    // (the end, with a formula left open after one that could close: it ends there, and the search goes on after it)
    if (i + 2 >= blocks.length && start !== null && last !== null) { i = last; take(start, last); start = end = last = null; braces = 0; }
  }
  // (a displayed formula on a line of its own, outside any quote, list or HTML: a block of its own, as before)
  const own = new RegExp(`^${open}(\\d+)${close}$`, "gm");
  text = blocks.join("").replace(own, (w, k, at, all) => {
    if (!held[+k]?.display) return w;
    const prev = all.slice(0, at).replace(/\n$/, "");
    return /(^|\n)[ \t]*<[^\n]*$/.test(prev) ? w : `\n${w}\n`;
  });
  return { text: unguard(text), held, open, close };
}
// A held formula's TeX: $$ and \[ (one backslash or two) and environments are displayed.
function texOf(src: string): string {
  if (src.startsWith("$$")) return src.slice(2, -2);
  if (src.startsWith("$")) return src.slice(1, -1);
  if (src.startsWith("\\\\")) return src.slice(3, -3);
  if (src.startsWith("\\(") || src.startsWith("\\[")) return src.slice(2, -2);
  return src;
}
// The rendered HTML with the held formulas back: an element the page typesets (web/math.ts), but their text where
// they aren't read as math: in code or preformatted text, or inside a tag (an attribute's value).
function putBack(html: string, held: Held[], open: string, close: string): string {
  const M = new RegExp(`${open}(\\d+)${close}`, "g");
  const textOf = (s: string) => s.replace(M, (_w, k) => esc(held[+k]?.src ?? ""));
  const math = (h: Held) => `<span class="math${h.display ? " display" : ""}" data-tex="${esc(texOf(h.src).trim())}">${esc(h.src)}</span>`;
  // (a paragraph that is only a displayed formula: a block of its own, as a $$ line was)
  html = html.replace(new RegExp(`<p>${open}(\\d+)${close}</p>`, "g"), (w, k) => {
    const h = held[+k];
    return h?.display ? math(h).replace(/^<span/, "<div").replace(/<\/span>$/, "</div>") : w;
  });
  let code = 0;
  return html.replace(new RegExp(`<(\\/?)(code|pre)\\b[^>]*>|<[^>]*>|${open}(\\d+)${close}`, "gi"), (w, slash, tag, k) => {
    if (tag) { code = Math.max(0, code + (slash ? -1 : 1)); return textOf(w); }
    if (k === undefined) return textOf(w);
    const h = held[+k];
    if (!h) return "";
    return code ? esc(h.src) : math(h);
  });
}
function withMath(src: string, parse: (s: string) => string): string {
  const { text, held, open, close } = holdMath(src);
  return held.length ? putBack(parse(text), held, open, close) : parse(text);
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
      inline: (s) => withMath(s, (t) => md.parseInline(t, { async: false }) as string),
      depth,
    }) as any);
  }
  return withMath(src, (t) => md.parse(t, { async: false }) as string);
}
