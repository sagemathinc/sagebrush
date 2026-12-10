// Markdown for the notebook's text cells (marked, GitHub flavor), bundled
// into the page script (web/build.ts).  Safe for untrusted notebooks: raw
// HTML is restricted to formatting (web/safe-html.ts: colored spans, bold,
// tables, images with a width, as Jupyter notebooks use), links and images
// keep only harmless URLs, and math ($...$, $$...$$, \(...\), \[...\]) becomes elements the page
// typesets with KaTeX (web/math.ts).  Images may refer to a cell's
// attachments (attachment:name), as in Jupyter.
import type { PixelBudget } from "./image-size";
import { decodeHTML } from "entities/decode";
import { Marked, type Tokens } from "marked";
import { cocalcBlobMarkup, cocalcBlobSrc, isCocalcBlob, remotePicture, safeHtml, safeImage, safeLink } from "./safe-html";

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
  // CoCalc's site, on the per-project entry only: a CoCalc notebook's pasted pictures are shown from there (safe-html.ts
  // SafeOptions.cocalcBlobs)
  cocalcBlobs?: string | null;
}

export interface MystHook {
  extension(r: { render(src: string): string; inline(src: string): string; depth: number }): object;
}

function mathExtension() {
  const inline = (re: RegExp, display: boolean) => ({
    name: display ? "mathDisplayInline" : "mathInline",
    level: "inline" as const,
    start: (src: string) => {
      const i = src.search(/\$|\\\(|\\\[/);
      return i < 0 ? undefined : i;
    },
    tokenizer(src: string) {
      const m = re.exec(src);
      if (m) return { type: display ? "mathDisplayInline" : "mathInline", raw: m[0], tex: m[1] ?? m[2] };
      return undefined;
    },
    renderer: (t: any) => `<span class="math${display ? " display" : ""}" data-tex="${esc(t.tex.trim())}">${esc(t.raw)}</span>`,
  });
  return {
    extensions: [
      {
        name: "mathBlock",
        level: "block" as const,
        start: (src: string) => {
          const i = src.search(/^ {0,3}(\$\$|\\\[)/m);
          return i < 0 ? undefined : i;
        },
        tokenizer(src: string) {
          const m = /^ {0,3}(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n|$)/.exec(src);
          if (m) return { type: "mathBlock", raw: m[0], tex: m[1] ?? m[2] };
          return undefined;
        },
        renderer: (t: any) => `<div class="math display" data-tex="${esc(t.tex.trim())}">${esc(t.raw.trim())}</div>\n`,
      },
      inline(/^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])/, true),
      // $x$: no space just inside the dollars, and no digit right after (prices)
      inline(/^(?:\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)|\\\(([\s\S]+?)\\\))/, false),
    ],
  };
}

// A dollar sign written as a character reference (&#36;, &#x24;, &dollar;) is a "$" in the page's text, where
// JupyterLab's MathJax finds math (#5538), but marked decodes it only on output, after mathExtension's tokenizers.  So
// math with such a delimiter is found as MathJax would: in a run of plain text (not across code, links, emphasis or
// tags), by the same rules as $...$ and $$...$$, its TeX the text as shown (&lt; is "<").  Math written with "$" itself
// is the tokenizers', its source as written.
const DOLLAR_REF = String.raw`&(?:#0*36|#[xX]0*24|dollar);`;
const D = String.raw`(?:\$|${DOLLAR_REF})`;
const REF_MATH = new RegExp(String.raw`${D}${D}([\s\S]+?)${D}${D}|${D}(?!\s)((?:(?!${DOLLAR_REF})[^$\n])+?)(?<!\s)${D}(?!\d)`, "g");
const HAS_REF = new RegExp(DOLLAR_REF);
// (text as marked writes it: a reference kept, for the browser to read)
const keep = (s: string) => s.replace(/&(?!#?\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function refMath(raw: string): string | false {
  if (!HAS_REF.test(raw)) return false;
  let out = "", at = 0, found = false;
  for (const m of raw.matchAll(REF_MATH)) {
    if (!HAS_REF.test(m[0])) continue;
    found = true;
    const display = m[1] !== undefined;
    out += keep(raw.slice(at, m.index)) + `<span class="math${display ? " display" : ""}" data-tex="${esc(decodeHTML((m[1] ?? m[2]).trim()))}">${keep(m[0])}</span>`;
    at = m.index + m[0].length;
  }
  return found ? out + keep(raw.slice(at)) : false;
}

export function render(src: string, opts: Options = {}): string {
  const md = new Marked({ gfm: true, breaks: false });
  md.use(mathExtension());
  md.use({
    renderer: {
      text(t: Tokens.Text | Tokens.Escape) {
        // (a run of inline text; a list item's text holds its own tokens, and a raw block's is left as it is)
        return t.type === "text" && !t.tokens && !t.escaped ? refMath(t.raw) : false;
      },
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
  return md.parse(src, { async: false }) as string;
}
