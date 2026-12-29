// Markdown for the notebook's text cells (marked, GitHub flavor), bundled
// into the page script (web/build.ts).  Safe for untrusted notebooks: raw
// HTML is restricted to formatting (web/safe-html.ts: colored spans, bold,
// tables, images with a width, as Jupyter notebooks use), links and images
// keep only harmless URLs, and math ($...$, $$...$$, \\(...\\), \\[...\\], as Jupyter reads them:
// web/markdown-scan.ts) becomes elements the page typesets with KaTeX (web/math.ts).  Images may refer to a cell's
// attachments (attachment:name), as in Jupyter.
import { decodeHTMLAttribute } from "entities/decode";
import type { PixelBudget } from "./image-size";
import { del, emStrong, lheading, newLexer, sealed, underlinedRule } from "./markdown-lexer";
import { masked } from "./markdown-scan";
import { Marked, Tokenizer, type Token, type Tokens } from "marked";
import { cocalcBlobMarkup, cocalcBlobSrc, isCocalcBlob, markdownLink, remotePicture, safeHtml, safeImage } from "./safe-html";
import { ATTR, decodeEntities, TAG } from "./safe-markup";
import { textRenderer } from "./markdown-text";

/** The tags kept as such in a person's message. */
const BOX_TAG = /^<(?:\/?u|br|img)(?=[\s/>])/i, U_TAG = /^<\/?u(?=[\s/>])/i;
/** …but words where they can't be the box's: a picture without its address, and a <u> or </u> without its other half in the
 *  same paragraph (`rate_<u>.txt`). */
type Typed = Token & { asWords?: boolean };
const isWords = (t: Typed) => !!t.asWords || (/^<img/i.test(t.raw) && ![...t.raw.matchAll(ATTR)].some((a) => a[1].toLowerCase() === "src" && a[2] !== undefined));
/** Every token there and in it (Marked's own walk takes time by the square of a paragraph's pieces). */
function eachOf(tokens: Token[], f: (t: Token) => void): void {
  for (const t of tokens) {
    f(t);
    const g = t as Tokens.Generic;
    if (t.type === "table") for (const c of [g.header, ...g.rows].flat()) eachOf(c.tokens, f);
    else eachOf((t.type === "list" ? g.items : g.tokens) ?? [], f);
  }
}
function halfTags(block: Token): void {
  const t = block as Tokens.Table & Tokens.Generic;
  for (const line of t.type === "table" ? [t.header, ...t.rows].flat().map((c) => c.tokens) : /^(?:paragraph|heading|text)$/.test(t.type) && t.tokens ? [t.tokens] : []) {
    const open: Typed[] = [];
    const read = (list: Token[]) => { for (const x of list as Typed[]) {
      if (x.type === "html" && U_TAG.test(x.raw)) { if (x.raw[1] !== "/") open.push(x); else if (!open.pop()) x.asWords = true; }
      else if ("tokens" in x && x.tokens) read(x.tokens);
    } };
    read(line);
    for (const x of open) x.asWords = true;
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Options {
  // false to omit even formatting HTML in chat messages. "typed": a person's message, which shows its tags as they were
  // typed (`f_<d>.txt`, "<b>"), but those the message box writes itself: <u>…</u>, <br> and a picture's <img src=…>
  html?: boolean | "typed";
  // true for what an agent says: a tag that isn't HTML's (`f_<n>.txt`) is shown as written, not left out (safe-html.ts)
  unknown?: boolean;
  // syntax highlighting of fenced code (Python and Sage), as HTML
  highlight?: (code: string, lang: string) => string | null;
  // true where text isn't a notebook's (a chat's, a board's): \(...\) and \[...\] are math too, as language models and
  // LaTeX write it. In Jupyter's Markdown, and so by default, they are escaped punctuation, and \\(...\\) is math
  texParens?: boolean;
  // true for a person's message: its lines are kept as written, where Markdown runs a paragraph's together
  lines?: boolean;
  // a chat's: a link's address the page has a use of its own for (a message's, workspace/message-link.ts), as the HTML to
  // show; null: any other, whose rule is below. `text`: the link's words alone, escaped (no markup of theirs)
  link?: (href: string, text: string) => string | null;
  // a cell's attachments: name -> {mime: base64, or a list of its lines}
  attachments?: Record<string, Record<string, string | string[]>> | null;
  // false for what code produced: no images from other sites (an image's
  // address could carry away what the code read)
  remote?: boolean | "click";
  // the document's pictures' pixels (image-size.ts), counting its data: pictures
  pixels?: PixelBudget;
  // a cell attachment that refers to a workspace image file: its blob: URL and size once loaded (safe-html.ts)
  fileImage?: (path: string) => { url: string; w: number; h: number } | null;
  // where a word that Markdown is to leave as it's written, *s and _s in it too (a file's address), ends in `text`, a
  // word begun and what follows it (its first 5000 characters): 0 where there's none
  verbatim?: (text: string) => number;
  // the folder of the document those attachments belong to (its owner's, image-store.ts imageFolder): only it is read
  fileFolder?: string | null;
  // a Jupytext MyST notebook's directives and roles (web/myst, loaded only for one): an extension given render()
  // itself for its bodies, with these same options one level deeper (`depth`), and the inline renderer for titles
  myst?: MystHook;
  depth?: number;
  // for the headings' text as nbconvert's ids have it (web/notebook/heading-links.js), not to be shown: math as it is
  // written, a picture without its alternative text, ~x~ with its tildes, a line break as a line end
  headingIds?: boolean;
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

// A heading's text without the ASCII white space around it, as CommonMark and nbconvert have it, where Marked's trim()
// takes a no-break space too.  (Loops: a regular expression for the end is slow in a long run of spaces.)
// (by code, not as a string of them: the minifier writes its \n as a real line end, after the space and the tab, and an
// exported board whose lines an editor trims would lose those two)
const asciiSpace = (c: number) => c === 32 || (c >= 9 && c <= 13);
function trimAscii(s: string): string {
  let a = 0, b = s.length;
  while (a < b && asciiSpace(s.charCodeAt(a))) a++;
  while (b > a && asciiSpace(s.charCodeAt(b - 1))) b--;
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

// The white space around the line ends in a heading's text, not in its code: none, as CommonMark has it. In nbconvert's ids
// (`ids`) any of Python's white space after a line end or a line break goes, and before one only spaces.
function trimLines(tokens: Token[], ids = false, after = false): boolean {
  for (const t of tokens) {
    if (t.type === "text" && !("tokens" in t && t.tokens)) {
      const lines = t.text.split("\n");
      t.text = lines.map((s: string, i: number) => {
        let a = 0, b = s.length;
        if (i || after) while (a < b && (ids ? pythonSpace.test(s[a]!) : s[a] === " " || s[a] === "\t")) a++;
        if (i < lines.length - 1) while (b > a && (s[b - 1] === " " || (!ids && s[b - 1] === "\t"))) b--;
        return s.slice(a, b);
      }).join("\n");
      after = false;
    } else after = "tokens" in t && t.tokens ? trimLines(t.tokens, ids, after) : t.type === "br";
  }
  return after;
}

export function render(src: string, opts: Options = {}): string {
  const md = new Marked({ gfm: true, breaks: !!opts.lines });
  // (the equations of the text being read, out of Marked's way (markdown-scan.ts), and put back: `written` in what isn't
  // shown as Markdown, before any check of it, and in the page's HTML at the end)
  const reading = { texParens: opts.texParens, colons: !!opts.myst, dollars: opts.headingIds };
  let math = masked(src, reading);
  // (and the marks that keep a line's last no-break space from Marked's trimEnd())
  let marks = sealed(math?.text ?? src);
  const written = (s: string) => ((s = marks.open(s)), math ? math.written(s) : s);
  let quotes = 0, bounded = false;
  md.use({
    tokenizer: {
      heading(src: string) {
        const t = Tokenizer.prototype.heading.call(this, src);
        if (!t) return t;
        const text = withoutClosing(trimAscii(marks.open(this.rules.block.heading.exec(src)![2]!)), opts.headingIds);
        return text === t.text ? t : { ...t, text, tokens: this.lexer.inline(text) };
      },
      lheading(src: string) {
        const t = lheading.call(this, src);
        if (!t) return t;
        const text = trimAscii(marks.open(underlinedRule(this).exec(src)![1]!));
        return text === t.text ? t : { ...t, text, tokens: this.lexer.inline(text) };
      },
      ...(opts.html !== "typed" ? {} : {
        // (a block of HTML: a paragraph, as its Markdown and its pictures are the person's too)
        html: () => undefined,
        tag(this: Tokenizer, src: string) { return BOX_TAG.test(src) ? Tokenizer.prototype.tag.call(this, src) : undefined; },
      }),
      // (text ends where Markdown may begin: where that's within such a word, it goes on to the word's end)
      inlineText(src: string) {
        const t = Tokenizer.prototype.inlineText.call(this, src);
        if (!t || !opts.verbatim) return t;
        let from = t.raw.length;
        while (from && !/\s/.test(t.raw[from - 1]!)) from--;
        // (every such word has a ":" before anything Markdown may begin at)
        if (!t.raw.includes(":", from)) return t;
        const end = from + opts.verbatim(/^\S{0,5000}/.exec(src.slice(from))![0]);
        if (end <= t.raw.length) return t;
        const raw = src.slice(0, end);
        return { ...t, raw, text: raw };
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
      heading(t: Tokens.Heading) {
        trimLines(t.tokens, opts.headingIds);
        return false;
      },
      blockquote(t: Tokens.Blockquote) {
        return (t as { flat?: boolean }).flat ? this.parser.parse(t.tokens) : false;
      },
      html(t: Tokens.HTML | Tokens.Tag) {
        return opts.html === false ? "" : opts.html === "typed" && isWords(t) ? esc(written(t.raw)) : safeHtml(written(t.text), opts);
      },
      paragraph(t: Tokens.Paragraph) {
        return math ? math.paragraph(this.parser.parseInline(t.tokens), true) : false;
      },
      codespan(t: Tokens.Codespan) {
        t.text = written(t.text);
        return false;
      },
      link(t: Tokens.Link) {
        const text = this.parser.parseInline(t.tokens);
        // (Marked leaves character references in a link's address as written: read once, as a browser reads an
        // attribute value, before the check (`#a&amp;b` is `#a&b`, and a reference spelling a scheme is caught))
        const at = decodeHTMLAttribute(written(t.href)), own = opts.link?.(at, text.replace(/<[^>]*>/g, "").replace(/</g, "&lt;"));
        if (own) return own;
        const href = markdownLink(at);
        // (a chat's `<xsl:text>`, which Markdown takes for an address: as written)
        if (href === null) return (opts.unknown || opts.html === "typed") && t.raw.startsWith("<") ? esc(written(t.raw)) : text;
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${t.title ? ` title="${esc(written(t.title))}"` : ""}${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
      },
      br() {
        return opts.headingIds ? "\n" : false;
      },
      del(t: Tokens.Del) {
        return opts.headingIds && !t.raw.startsWith("~~") ? `~${this.parser.parseInline(t.tokens)}~` : false;
      },
      image(t: Tokens.Image) {
        if (opts.headingIds) return "";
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
      // (all text the same way, its character references as they are)
      ...textRenderer,
      code(t: Tokens.Code) {
        const lang = written(t.lang ?? "").trim().split(/\s/)[0], text = written(t.text);
        const hl = opts.highlight?.(text, lang) ?? null;
        return `<pre class="code"><code${lang ? ` data-lang="${esc(lang)}"` : ""}>${hl ?? esc(text)}</code></pre>\n`;
      },
    },
  });
  // (as they are: a method given to `use` is called through one of Marked's, which takes room on the stack at each level)
  Object.assign(md.defaults.tokenizer!, { del, emStrong });
  // (a list item's text is a paragraph's; all other text is left to the renderer above)
  md.use({ renderer: { text(t: Tokens.Text | Tokens.Escape) { return math && "tokens" in t && t.tokens ? math.paragraph(this.parser.parseInline(t.tokens), false) : false; } } });
  if (opts.myst) {
    const depth = opts.depth ?? 0;
    const myst = opts.myst.extension({
      render: (s) => render(s, { ...opts, depth: depth + 1 }),
      inline(s) {
        const was = math, wasMarks = marks;
        math = masked(s, reading);
        marks = sealed(math?.text ?? s);
        try { return shown(md.parseInline(marks.text, { async: false }) as string); } finally { math = was; marks = wasMarks; }
      },
      depth,
    }) as { extensions: any[] };
    md.use({ ...myst, extensions: myst.extensions.map((e) => ({ ...e, tokenizer(this: any, ...a: any[]) { return asWritten(e.tokenizer.apply(this, a), written); } })) });
  }
  // (a stack overflow: RangeError in V8 and JavaScriptCore, InternalError in SpiderMonkey)
  const tooDeep = (e: unknown) => e instanceof RangeError || (e as Error)?.name === "InternalError";
  const refused = () => `<p><em>This Markdown is nested too deeply to show.</em></p>\n<pre><code>${esc(src)}</code></pre>\n`;
  const shown = (html: string) => ((html = marks.open(html)), math ? math.page(html) : html), text = marks.text;
  let tokens;
  try {
    tokens = newLexer(md.defaults).lex(text);
  } catch (e) {
    if (!tooDeep(e)) throw e;
    bounded = true;
    quotes = 0;
    try {
      tokens = newLexer(md.defaults).lex(text);
    } catch (e2) {
      if (!tooDeep(e2)) throw e2;
      return refused();
    }
  }
  try {
    // (a line that ends in a <br> of its own is broken once)
    if (opts.lines) eachOf(tokens, (t) => { const l = (t as { tokens?: Token[] }).tokens; if (l) for (let i = l.length; --i > 0; ) if (l[i]!.type === "br" && l[i - 1]!.type === "html" && /^<br\s*\/?>$/i.test(l[i - 1]!.raw)) l.splice(i, 1); });
    if (opts.html === "typed") eachOf(tokens, halfTags);
    return shown(md.parser(tokens));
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
  md.use({ tokenizer: { lheading, del } });
  // (the text as render has Marked read it, its equations hidden; `origin`: a place in it, in `src`)
  const math = masked(src, {}), text = math?.text ?? src;
  const written = (s: string) => (math ? math.written(s) : s), origin = (p: number) => (math ? math.origin(p) : p);
  let tokens: Token[];
  try { tokens = newLexer(md.defaults).lex(text); } catch { return null; }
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
  // (raw HTML is shown as written, an <img> between two dollars too: read, and placed, in `src` itself)
  const htmlRefs = (hidden: string, place: number | null) => {
    const raw = written(hidden), start = place === null ? -1 : origin(place), at = start >= 0 && src.startsWith(raw, start) ? start : null;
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
      const name = fresh(written((t as Tokens.Image).href));
      if (name === null) return;
      wanted++;
      const m = at === null ? null : IMAGE_END.exec(raw);
      if (m) { const s = at! + m.index + m[0].indexOf(m[1], 2); edits.push([origin(s), origin(s + m[1].length), written(m[1]), dest(m[1], name)]); placed++; }
    } else if (t.type === "def") {
      const name = fresh(written((t as Tokens.Def).href));
      if (name === null) return;
      wanted++;
      const m = at === null ? null : DEF.exec(raw);
      if (m) { const s = at! + m[1].length; edits.push([origin(s), origin(s + m[2].length), written(m[2]), dest(m[2], name)]); placed++; }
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
      let at = raw ? text.indexOf(raw, cur) : -1;
      if (at >= 0 && at + raw.length > to) at = -1;
      if (t.type === "code" || t.type === "codespan") { if (at >= 0) cur = at + raw.length; continue; }
      leaf(t, at >= 0 ? at : null);
      const inner = kids(t);
      if (at >= 0) { let c = at; for (const k of inner) c = walk(k, c, at + raw.length); cur = at + raw.length; }
      else for (const k of inner) cur = walk(k, cur, to);
    }
    return cur;
  };
  walk(tokens, 0, text.length);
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
  const mathAfter = masked(out, {}), writtenAfter = (s: string) => (mathAfter ? mathAfter.written(s) : s);
  try { after = newLexer(md.defaults).lex(mathAfter?.text ?? out); } catch { return null; }
  const imgSrcs = (raw: string) => [...raw.matchAll(TAG)].filter((m) => !m[0].startsWith("<!--") && m[1] !== "/" && m[2].toLowerCase() === "img")
    .map((m) => { for (const a of (m[3] ?? "").matchAll(ATTR)) if (a[1].toLowerCase() === "src") return decodeEntities(a[2] === undefined ? "" : a[2][0] === '"' || a[2][0] === "'" ? a[2].slice(1, -1) : a[2]); return null; });
  const shape = (list: Token[], renamed: boolean, acc: string[] = []): string[] => {
    const read = <T>(s: T) => (typeof s === "string" ? (renamed ? written : writtenAfter)(s) : s);
    for (const t of list) {
      const href = read((t as any).href as string | undefined);
      const to = (h: string | null | undefined) => { const n = renamed ? fresh(h) : null; return n === null ? (h ?? "").trim() : `attachment:${n}`; };
      const inner = kids(t);
      acc.push(JSON.stringify([t.type, t.type === "image" || t.type === "def" ? to(href) : href ?? null,
        t.type === "html" ? imgSrcs(read(t.raw ?? "")).map(to) : inner.length ? null : t.type === "def" ? null : read((t as any).text ?? t.raw ?? null),
        read((t as any).title ?? null)]));
      for (const k of inner) shape(k, renamed, acc);
    }
    return acc;
  };
  const want = shape(tokens, true), got = shape(after, false);
  return want.length === got.length && want.every((x, i) => x === got[i]) ? out : null;
}
