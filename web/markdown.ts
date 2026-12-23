// Markdown for the notebook's text cells (marked, GitHub flavor), bundled
// into the page script (web/build.ts).  Safe for untrusted notebooks: raw
// HTML is restricted to formatting (web/safe-html.ts: colored spans, bold,
// tables, images with a width, as Jupyter notebooks use), links and images
// keep only harmless URLs, and math ($...$, $$...$$, \(...\), \[...\]) becomes elements the page
// typesets with KaTeX (web/math.ts).  Images may refer to a cell's
// attachments (attachment:name), as in Jupyter.
import type { PixelBudget } from "./image-size";
import { Marked, Tokenizer, type Token, type Tokens } from "marked";
import { cocalcBlobMarkup, cocalcBlobSrc, isCocalcBlob, remotePicture, safeHtml, safeImage, safeLink } from "./safe-html";
import { ATTR, decodeEntities, TAG } from "./safe-markup";
import { textRenderer } from "./markdown-text";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Options {
  // false to omit even formatting HTML in chat messages
  html?: boolean;
  // syntax highlighting of fenced code (Python and Sage), as HTML
  highlight?: (code: string, lang: string) => string | null;
  // a cell's attachments: name -> {mime: base64, or a list of its lines}
  attachments?: Record<string, Record<string, string | string[]>> | null;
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
  // for the headings' text as nbconvert's ids have it (web/notebook/heading-links.js), not to be shown: math as it is
  // written, a picture without its alternative text, ~x~ with its tildes
  headingIds?: boolean;
  // CoCalc's site, on the per-project entry only: a CoCalc notebook's pasted pictures are shown from there (safe-html.ts
  // SafeOptions.cocalcBlobs)
  cocalcBlobs?: string | null;
}

export interface MystHook {
  extension(r: { render(src: string): string; inline(src: string): string; depth: number }): object;
}

function mathExtension(ids = false) {
  // (nbconvert reads \( and \[ as escaped brackets)
  const written = (raw: string) => esc(ids && raw[0] === "\\" ? raw.replace(/\\([!-/:-@[-`{-~])/g, "$1") : raw);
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
    renderer: (t: any) => `<span class="math${display ? " display" : ""}" data-tex="${esc(t.tex.trim())}">${written(t.raw)}</span>`,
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

// (blockquote levels read one by one; Marked recurses per level, so thousands of ">" overflow the stack. A source that
// does is read again with its quotes bounded: a quote this deep or deeper is read with all its lines' markers at once,
// drawn without a box of its own, as Jupyter Book bounds the nesting (so whatever Marked can read is read exactly as it
// reads it). Counted on Marked's tokens, so a ">" in code, in a paragraph or after a list marker is read as Marked
// reads it. Too deep even then (lists in quotes in lists...): the source, escaped)
const MAX_QUOTES = 64;
const quoteMarkers = /^(?: {0,3}>[ \t]?)+/gm;

// A heading's text without the ASCII white space around it, as CommonMark and nbconvert have it, where Marked's trim()
// takes a no-break space too.  (Loops: a regular expression for the end is slow in a long run of spaces.)
const asciiSpace = (c: string | undefined) => c !== undefined && " \t\n\v\f\r".includes(c);
function trimAscii(s: string): string {
  let a = 0, b = s.length;
  while (a < b && asciiSpace(s[a])) a++;
  while (b > a && asciiSpace(s[b - 1])) b--;
  return s.slice(a, b);
}
// ("# text #": closing #s aren't text, alone or after a space or tab.  In nbconvert's ids (`ids`) any of Python's white
// space, a no-break space too, may be before them and after them.)
const pythonSpace = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
function withoutClosing(s: string, ids = false): string {
  const space = (i: number) => (ids ? pythonSpace.test(s[i]!) : s[i] === " " || s[i] === "\t");
  let end = s.length;
  while (ids && end && space(end - 1)) end--;
  let b = end;
  while (b && s[b - 1] === "#") b--;
  if (b === end || (b && !space(b - 1))) return s;
  while (b && space(b - 1)) b--;
  return s.slice(0, b);
}

export function render(src: string, opts: Options = {}): string {
  const md = new Marked({ gfm: true, breaks: false });
  md.use(mathExtension(opts.headingIds));
  let quotes = 0, bounded = false;
  md.use({
    tokenizer: {
      heading(src: string) {
        const t = Tokenizer.prototype.heading.call(this, src);
        if (!t) return t;
        const text = withoutClosing(trimAscii(this.rules.block.heading.exec(src)![2]!), opts.headingIds);
        return text === t.text ? t : { ...t, text, tokens: this.lexer.inline(text) };
      },
      lheading(src: string) {
        const t = Tokenizer.prototype.lheading.call(this, src);
        if (!t) return t;
        const text = trimAscii(this.rules.block.lheading.exec(src)![1]!);
        return text === t.text ? t : { ...t, text, tokens: this.lexer.inline(text) };
      },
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
        const href = safeLink(t.href);
        if (href === null) return text;
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${t.title ? ` title="${esc(t.title)}"` : ""}${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
      },
      del(t: Tokens.Del) {
        return opts.headingIds && !t.raw.startsWith("~~") ? `~${this.parser.parseInline(t.tokens)}~` : false;
      },
      image(t: Tokens.Image) {
        if (opts.headingIds) return "";
        // (Marked leaves references in an image's address as written, for the browser to read as an attribute value:
        // read the same way before the check)
        const href = cocalcBlobSrc(t.href);
        if (isCocalcBlob(href)) return cocalcBlobMarkup(href, t.text, opts, t.title ? ` title="${esc(t.title)}"` : "");
        const src = safeImage(t.href, opts);
        if (src === null) return esc(t.text);
        if (opts.remote === "click" && /^https?:/i.test(src)) return remotePicture(src, t.text);
        return `<img src="${esc(src)}" alt="${esc(t.text)}"${t.title ? ` title="${esc(t.title)}"` : ""}>`;
      },
      // (all text the same way, its character references as they are)
      ...textRenderer,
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

/** A Markdown cell's attachment references renamed (Shift+M on two cells whose attachments share a name, #21933):
 * `renames` maps an old attachment name to its new one. Only the references the page resolves are rewritten, found by
 * the lexer `render` uses (GitHub flavor, math): an image's address (`![..](attachment:name)`, `![..](<attachment:name>
 * "title")`, read as Marked reads it, escapes decoded), the reference definitions images use (`[id]: attachment:name`),
 * and an HTML `<img src>` (entities decoded, as safeHtml reads it). Text in code spans, fenced or indented code, and
 * prose is never touched. null when such a reference can't be placed in the text exactly: the caller then refuses the
 * rename rather than leave an image pointing at the wrong attachment. */
export function renameAttachmentRefs(src: string, renames: Record<string, string>): string | null {
  const md = new Marked({ gfm: true, breaks: false });
  md.use(mathExtension());
  let tokens: Token[];
  try { tokens = md.lexer(src); } catch { return null; }
  const fresh = (href: string | undefined | null) => {
    const m = /^attachment:(.+)$/.exec((href ?? "").trim());
    return m && Object.hasOwn(renames, m[1]) ? renames[m[1]] : null;
  };
  // (a new address, in the form the old one was written in: <...> as <...>, else bare with Markdown's specials escaped)
  const dest = (old: string, name: string) => old.startsWith("<")
    ? `<attachment:${name.replace(/[<>\\]/g, "\\$&")}>`
    : /\s/.test(name) ? `<attachment:${name.replace(/[<>\\]/g, "\\$&")}>` : `attachment:${name.replace(/[\\()<>]/g, "\\$&")}`;
  const DEST = String.raw`(<(?:[^<>\n\\]|\\.)*>|(?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))+)`;
  const IMAGE_END = new RegExp(String.raw`\]\(\s*` + DEST + String.raw`(?:\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?\s*\)$`);
  const DEF = new RegExp(String.raw`^( {0,3}\[(?:[^\]\\]|\\.)+\]:[ \t]*\n?[ \t]*)` + DEST);
  const edits: [number, number, string, string][] = []; // (start, end, the text there now, its replacement)
  let wanted = 0, placed = 0;
  const htmlRefs = (raw: string, at: number | null) => {
    for (const m of raw.matchAll(TAG)) {
      if (m[0].startsWith("<!--") || m[1] === "/" || m[2].toLowerCase() !== "img") continue;
      const attrs = m[3] ?? "", attrsAt = m.index! + m[0].indexOf(attrs, m[2].length + 1);
      for (const a of attrs.matchAll(ATTR)) {
        if (a[1].toLowerCase() !== "src") continue;
        const v = a[2] === undefined ? "" : a[2][0] === '"' || a[2][0] === "'" ? a[2].slice(1, -1) : a[2];
        const name = fresh(decodeEntities(v));
        if (name !== null) {
          wanted++;
          if (at !== null && a[2] !== undefined) {
            const vAt = at + attrsAt + a.index! + a[0].lastIndexOf(a[2]);
            edits.push([vAt, vAt + a[2].length, a[2], `"${esc(`attachment:${name}`)}"`]);
            placed++;
          }
        }
        break; // (the first src only, as safeHtml keeps)
      }
    }
  };
  const leaf = (t: Token, at: number | null) => {
    const raw = t.raw ?? "";
    if (t.type === "image" && raw.endsWith(")")) {
      const name = fresh((t as Tokens.Image).href);
      if (name === null) return;
      wanted++;
      const m = at === null ? null : IMAGE_END.exec(raw);
      if (m) { const s = at! + m.index + m[0].indexOf(m[1], 2); edits.push([s, s + m[1].length, m[1], dest(m[1], name)]); placed++; }
    } else if (t.type === "def") {
      const name = fresh((t as Tokens.Def).href);
      if (name === null) return;
      wanted++;
      const m = at === null ? null : DEF.exec(raw);
      if (m) { const s = at! + m[1].length; edits.push([s, s + m[2].length, m[2], dest(m[2], name)]); placed++; }
    } else if (t.type === "html") htmlRefs(raw, at);
  };
  const kids = (t: any): Token[][] => [t.tokens, ...(t.items ?? []).map((i: any) => [i]), ...(t.header ?? []).map((c: any) => c.tokens), ...(t.rows ?? []).flat().map((c: any) => c.tokens)].filter(Boolean);
  // (in document order, each token found at or after the end of the one before it, within its parent's span: a
  //  container's children (a list's items, a table's cells, row by row) one after another, never each from the
  //  container's start; a container whose text isn't the source's own (a list item's, dedented) is searched through
  //  its children instead)
  const walk = (list: Token[], from: number, to: number): number => {
    let cur = from;
    for (const t of list) {
      const raw = t.raw ?? "";
      let at = raw ? src.indexOf(raw, cur) : -1;
      if (at >= 0 && at + raw.length > to) at = -1;
      if (t.type === "code" || t.type === "codespan") { if (at >= 0) cur = at + raw.length; continue; }
      leaf(t, at >= 0 ? at : null);
      const inner = kids(t);
      if (at >= 0) { let c = at; for (const k of inner) c = walk(k, c, at + raw.length); cur = at + raw.length; }
      else for (const k of inner) cur = walk(k, cur, to);
    }
    return cur;
  };
  walk(tokens, 0, src.length);
  if (placed !== wanted) return null;
  // (applied from the end backwards; each edit's text checked to be the address it replaces, no two overlapping)
  edits.sort((a, b) => b[0] - a[0]);
  let out = src;
  for (let i = 0; i < edits.length; i++) {
    const [s, e, was, r] = edits[i];
    if (src.slice(s, e) !== was || (i > 0 && e > edits[i - 1][0])) return null;
    out = out.slice(0, s) + r + out.slice(e);
  }
  // (and the result read again: every token as it was (code, text, links, other images), except that each renamed
  //  reference now resolves to its new name; anything else refuses)
  let after: Token[];
  try { after = md.lexer(out); } catch { return null; }
  const imgSrcs = (raw: string) => [...raw.matchAll(TAG)].filter((m) => !m[0].startsWith("<!--") && m[1] !== "/" && m[2].toLowerCase() === "img")
    .map((m) => { for (const a of (m[3] ?? "").matchAll(ATTR)) if (a[1].toLowerCase() === "src") return decodeEntities(a[2] === undefined ? "" : a[2][0] === '"' || a[2][0] === "'" ? a[2].slice(1, -1) : a[2]); return null; });
  const shape = (list: Token[], renamed: boolean, acc: string[] = []): string[] => {
    for (const t of list) {
      const href = (t as any).href as string | undefined;
      const to = (h: string | null | undefined) => { const n = renamed ? fresh(h) : null; return n === null ? (h ?? "").trim() : `attachment:${n}`; };
      const inner = kids(t);
      acc.push(JSON.stringify([t.type, t.type === "image" || t.type === "def" ? to(href) : href ?? null,
        t.type === "html" ? imgSrcs(t.raw ?? "").map(to) : inner.length ? null : t.type === "def" ? null : (t as any).text ?? t.raw ?? null,
        (t as any).title ?? null]));
      for (const k of inner) shape(k, renamed, acc);
    }
    return acc;
  };
  const want = shape(tokens, true), got = shape(after, false);
  return want.length === got.length && want.every((x, i) => x === got[i]) ? out : null;
}
