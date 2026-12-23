// Markdown for the notebook's text cells (marked, GitHub flavor), bundled
// into the page script (web/build.ts).  Safe for untrusted notebooks: raw
// HTML is restricted to formatting (web/safe-html.ts: colored spans, bold,
// tables, images with a width, as Jupyter notebooks use), links and images
// keep only harmless URLs, and math ($...$, $$...$$, \\(...\\), \\[...\\], as Jupyter reads them:
// web/markdown-scan.ts) becomes elements the page typesets with KaTeX (web/math.ts).  Images may refer to a cell's
// attachments (attachment:name), as in Jupyter.
import { decodeHTMLAttribute } from "entities/decode";
import type { PixelBudget } from "./image-size";
import { masked } from "./markdown-scan";
import { Marked, Tokenizer, type Tokens } from "marked";
import { cocalcBlobMarkup, cocalcBlobSrc, isCocalcBlob, markdownLink, remotePicture, safeHtml, safeImage } from "./safe-html";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Options {
  // false to omit even formatting HTML in chat messages
  html?: boolean;
  // syntax highlighting of fenced code (Python and Sage), as HTML
  highlight?: (code: string, lang: string) => string | null;
  // true where text isn't a notebook's (a chat's, a board's): \(...\) and \[...\] are math too, as language models and
  // LaTeX write it. In Jupyter's Markdown, and so by default, they are escaped punctuation, and \\(...\\) is math
  texParens?: boolean;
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
  // CoCalc's site, on the per-project entry only: a CoCalc notebook's pasted pictures are shown from there (safe-html.ts
  // SafeOptions.cocalcBlobs)
  cocalcBlobs?: string | null;
}

export interface MystHook {
  extension(r: { render(src: string): string; inline(src: string): string; depth: number }): object;
}

/** What an extension's tokenizer read, as it was written: its strings but `raw` (what Marked goes on after). */
function asWritten(token: any, written: (s: string) => string): any {
  const of = (v: any): any => (typeof v === "string" ? written(v) : Array.isArray(v) ? v.map(of) : v instanceof Map ? new Map([...v].map(([k, x]) => [of(k), of(x)]))
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, of(x)])) : v);
  return token && { ...of(token), raw: token.raw };
}

// (blockquote levels read one by one; Marked recurses per level, so thousands of ">" overflow the stack. A source that
// does is read again with its quotes bounded: a quote this deep or deeper is read with all its lines' markers at once,
// drawn without a box of its own, as Jupyter Book bounds the nesting (so whatever Marked can read is read exactly as it
// reads it). Counted on Marked's tokens, so a ">" in code, in a paragraph or after a list marker is read as Marked
// reads it. Too deep even then (lists in quotes in lists...): the source, escaped)
const MAX_QUOTES = 64;
const quoteMarkers = /^(?: {0,3}>[ \t]?)+/gm;

export function render(src: string, opts: Options = {}): string {
  const md = new Marked({ gfm: true, breaks: false });
  // (the equations of the text being read, out of Marked's way (markdown-scan.ts), and put back: `written` in what isn't
  // shown as Markdown, before any check of it, and in the page's HTML at the end)
  const reading = { texParens: opts.texParens, colons: !!opts.myst };
  let math = masked(src, reading);
  const written = (s: string) => (math ? math.written(s) : s);
  let quotes = 0, bounded = false;
  md.use({
    tokenizer: {
      blockquote(src: string) {
        quotes++;
        try {
          if (!bounded || quotes <= MAX_QUOTES) return Tokenizer.prototype.blockquote.call(this, src);
          const m = this.rules.block.blockquote.exec(src);
          if (!m) return undefined;
          const text = m[0].replace(quoteMarkers, "");
          const top = this.lexer.state.top;
          this.lexer.state.top = true;
          const tokens = this.lexer.blockTokens(text, []);
          this.lexer.state.top = top;
          return { type: "blockquote", raw: m[0], text, tokens, flat: true } as Tokens.Blockquote;
        } finally {
          quotes--;
        }
      },
    },
    renderer: {
      blockquote(t: Tokens.Blockquote) {
        return (t as { flat?: boolean }).flat ? this.parser.parse(t.tokens) : false;
      },
      html(t: Tokens.HTML | Tokens.Tag) {
        return opts.html === false ? "" : safeHtml(written(t.text), opts);
      },
      paragraph(t: Tokens.Paragraph) {
        return math ? math.paragraph(this.parser.parseInline(t.tokens), true) : false;
      },
      // (a block's text, as a list's item has it, or a piece of a line)
      text(t: Tokens.Text | Tokens.Escape) {
        return math && "tokens" in t && t.tokens ? math.paragraph(this.parser.parseInline(t.tokens), false) : false;
      },
      codespan(t: Tokens.Codespan) {
        t.text = written(t.text);
        return false;
      },
      link(t: Tokens.Link) {
        const text = this.parser.parseInline(t.tokens);
        // (Marked leaves character references in a link's address as written: read once, as a browser reads an
        // attribute value, before the check (`#a&amp;b` is `#a&b`, and a reference spelling a scheme is caught))
        const href = markdownLink(decodeHTMLAttribute(written(t.href)));
        if (href === null) return text;
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${t.title ? ` title="${esc(written(t.title))}"` : ""}${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
      },
      image(t: Tokens.Image) {
        // (Marked leaves references in an image's address as written, for the browser to read as an attribute value:
        // read the same way before the check)
        const at = written(t.href), alt = written(t.text), title = t.title ? ` title="${esc(written(t.title))}"` : "";
        const href = cocalcBlobSrc(at);
        if (isCocalcBlob(href)) return cocalcBlobMarkup(href, alt, opts, title);
        const src = safeImage(at, opts);
        if (src === null) return esc(alt);
        if (opts.remote === "click" && /^https?:/i.test(src)) return remotePicture(src, alt);
        return `<img src="${esc(src)}" alt="${esc(alt)}"${title}>`;
      },
      code(t: Tokens.Code) {
        const lang = written(t.lang ?? "").trim().split(/\s/)[0], text = written(t.text);
        const hl = opts.highlight?.(text, lang) ?? null;
        return `<pre class="code"><code${lang ? ` data-lang="${esc(lang)}"` : ""}>${hl ?? esc(text)}</code></pre>\n`;
      },
    },
  });
  if (opts.myst) {
    const depth = opts.depth ?? 0;
    const myst = opts.myst.extension({
      render: (s) => render(s, { ...opts, depth: depth + 1 }),
      inline(s) {
        const was = math;
        math = masked(s, reading);
        try { return shown(md.parseInline(math?.text ?? s, { async: false }) as string); } finally { math = was; }
      },
      depth,
    }) as { extensions: any[] };
    md.use({ ...myst, extensions: myst.extensions.map((e) => ({ ...e, tokenizer(this: any, ...a: any[]) { return asWritten(e.tokenizer.apply(this, a), written); } })) });
  }
  // (a stack overflow: RangeError in V8 and JavaScriptCore, InternalError in SpiderMonkey)
  const tooDeep = (e: unknown) => e instanceof RangeError || (e as Error)?.name === "InternalError";
  const refused = () => `<p><em>This Markdown is nested too deeply to show.</em></p>\n<pre><code>${esc(src)}</code></pre>\n`;
  const shown = (html: string) => (math ? math.page(html) : html), text = math?.text ?? src;
  let tokens;
  try {
    tokens = md.lexer(text);
  } catch (e) {
    if (!tooDeep(e)) throw e;
    bounded = true;
    quotes = 0;
    try {
      tokens = md.lexer(text);
    } catch (e2) {
      if (!tooDeep(e2)) throw e2;
      return refused();
    }
  }
  try {
    return shown(md.parser(tokens));
  } catch (e) {
    if (!tooDeep(e)) throw e;
    return refused();
  }
}
