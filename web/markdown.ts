// Markdown for the notebook's text cells (marked, GitHub flavor), bundled
// into the page script (web/build.ts).  Safe for untrusted notebooks: raw
// HTML is restricted to formatting (web/safe-html.ts: colored spans, bold,
// tables, images with a width, as Jupyter notebooks use), links and images
// keep only harmless URLs, and math ($...$, $$...$$, \(...\), \[...\]) becomes elements the page
// typesets with KaTeX (web/math.ts).  Images may refer to a cell's
// attachments (attachment:name), as in Jupyter.
import { decodeHTMLAttribute } from "entities/decode";
import type { PixelBudget } from "./image-size";
import { hasMath, scans, type Source } from "./markdown-scan";
import { Marked, Tokenizer, type Tokens } from "marked";
import { cocalcBlobMarkup, cocalcBlobSrc, isCocalcBlob, remotePicture, safeHtml, safeImage, safeLink } from "./safe-html";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Options {
  // false to omit even formatting HTML in chat messages
  html?: boolean;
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
  // CoCalc's site, on the per-project entry only: a CoCalc notebook's pasted pictures are shown from there (safe-html.ts
  // SafeOptions.cocalcBlobs)
  cocalcBlobs?: string | null;
}

export interface MystHook {
  extension(r: { render(src: string): string; inline(src: string): string; depth: number }): object;
}

/** The equations, as Marked extensions: `$$...$$` and `\[...\]` displayed, `$...$` and `\(...\)` in the line. Where they
 * are is read in one pass over each text (markdown-scan.ts). (`source`: what the pass reads, counted by the tests) */
export function mathExtension(source?: (s: string) => Source) {
  const scanOf = scans(source);
  const inline = (display: boolean) => {
    const type = display ? "mathDisplayInline" : "mathInline";
    return {
      name: type,
      level: "inline" as const,
      start(this: any, src: string) {
        const s = scanOf(this.lexer, src), i = s ? s.scan.nextOpening(s.at) : -1;
        return i < 0 ? undefined : i - s!.at;
      },
      tokenizer(this: any, src: string) {
        const s = scanOf(this.lexer, src, true), m = s && (display ? s.scan.display(s.at) : s.scan.inline(s.at));
        return m ? { type, raw: src.slice(0, m.end - s!.at), tex: src.slice(m.from - s!.at, m.to - s!.at) } : undefined;
      },
      renderer: (t: any) => `<span class="math${display ? " display" : ""}" data-tex="${esc(t.tex.trim())}">${esc(t.raw)}</span>`,
    };
  };
  return {
    extensions: [
      {
        name: "mathBlock",
        level: "block" as const,
        // (where a paragraph is cut for a block: the next of its lines with an equation alone on it. `src` is its text
        //  from its second character on, whose start is no line's)
        start(this: any, src: string) {
          const s = scanOf(this.lexer, src), i = s ? s.scan.nextBlock(s.at) : -1;
          return i < 0 ? undefined : i - s!.at;
        },
        // (an equation alone on its lines: a line holding more than one is left to the inline rule, which takes them
        //  one at a time)
        tokenizer(this: any, src: string) {
          const s = scanOf(this.lexer, src, true), m = s && s.scan.block(s.at);
          return m ? { type: "mathBlock", raw: src.slice(0, m.end - s!.at), tex: src.slice(m.from - s!.at, m.to - s!.at) } : undefined;
        },
        renderer: (t: any) => `<div class="math display" data-tex="${esc(t.tex.trim())}">${esc(t.raw.trim())}</div>\n`,
      },
      inline(true),
      inline(false),
    ],
  };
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
  // (with no equation, Marked's lexer is left as it is, and nests as deep. MyST may show a title from another cell)
  if (opts.myst || hasMath(src)) md.use(mathExtension());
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
        return opts.html === false ? "" : safeHtml(t.text, opts);
      },
      link(t: Tokens.Link) {
        const text = this.parser.parseInline(t.tokens);
        // (Marked leaves character references in a link's address as written: read once, as a browser reads an
        // attribute value, before the check (`#a&amp;b` is `#a&b`, and a reference spelling a scheme is caught))
        const href = safeLink(decodeHTMLAttribute(t.href));
        if (href === null) return text;
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${t.title ? ` title="${esc(t.title)}"` : ""}${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
      },
      image(t: Tokens.Image) {
        // (Marked leaves references in an image's address as written, for the browser to read as an attribute value:
        // read the same way before the check)
        const href = cocalcBlobSrc(t.href);
        if (isCocalcBlob(href)) return cocalcBlobMarkup(href, t.text, opts, t.title ? ` title="${esc(t.title)}"` : "");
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
      inline: (s) => md.parseInline(s, { async: false }) as string,
      depth,
    }) as any);
  }
  // (a stack overflow: RangeError in V8 and JavaScriptCore, InternalError in SpiderMonkey)
  const tooDeep = (e: unknown) => e instanceof RangeError || (e as Error)?.name === "InternalError";
  const refused = () => `<p><em>This Markdown is nested too deeply to show.</em></p>\n<pre><code>${esc(src)}</code></pre>\n`;
  let tokens;
  try {
    tokens = md.lexer(src);
  } catch (e) {
    if (!tooDeep(e)) throw e;
    bounded = true;
    quotes = 0;
    try {
      tokens = md.lexer(src);
    } catch (e2) {
      if (!tooDeep(e2)) throw e2;
      return refused();
    }
  }
  try {
    return md.parser(tokens);
  } catch (e) {
    if (!tooDeep(e)) throw e;
    return refused();
  }
}
