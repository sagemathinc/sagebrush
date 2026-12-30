// The new Markdown editor (web/mdedit) as the Agents page's message box, and for a Markdown file in its pane: a file of its
// own (dist/agents/md-editor.js), fetched when the person starts to write (page/md-composer.ts) or opens such a file
// (page/md-file.ts), never with the page. The page's own @ menu, send keys, drafts and attached files stay the page's; this
// file joins them to the editor.
import { Editor, type Batch } from "../mdedit/editor";
import { menu } from "../mdedit/buttons";
import { fromHtml } from "../mdedit/from-html";
import css from "../mdedit/editor.css" with { type: "text" };
import { keepSource, mdSource } from "../mdedit/option";
import { placesIn } from "../workspace/text-place";
import type { AtField } from "./at-menu";
import type { BoxParts, MessageBox } from "../workspace/agent-chat/composer";
import type { MdFile, MdPictures } from "./page/md-file";

// (its colours are the page's: index.html's)
const PAGE_CSS = `
#editor:has(> .me) { padding-inline: 5px; margin-inline: -5px; } /* (a picture's outline and grip) */
#editor .me, .me.doc { max-height: none; overflow: visible; --fg: var(--ink); --dim: var(--muted); --dim2: var(--muted); --line2: light-dark(#d5d1c4, #444b45); --shade: light-dark(#0002, #0006); --mono: ui-monospace, Menlo, Consolas, monospace; --sans: inherit;
  --hk: light-dark(#7a3e9d, #d49ad6); --hb: light-dark(#1f5fa8, #7cc4dc); --hs: light-dark(#3b7a3a, #8fd3a6); --hn: light-dark(#a8571f, #e6b673); --hc: light-dark(#7d7a70, #8f988f); --hd: light-dark(#1f5fa8, #e3c26b); --hf: light-dark(#1f5fa8, #8fb5f2); }
/* (as high as the plain box, and its words where they were in it, so nothing moves as it takes over) */
#editor .me { padding-block: .375px; min-height: 28px; box-sizing: border-box; }
#editor .me-c code.me-addr { background: light-dark(#e1eaf8, #252d39); box-shadow: 0 0 0 1px light-dark(#c9d7ee, #3f4857); }
/* (a file: every block has the size and the room it has where it's read, so nothing moves as Edit is pressed) */
.me.doc .me-c { line-height: inherit; overflow-wrap: anywhere; /* (Chrome has another for what is edited, and columns as wide as their longest word) */ } .me.doc .me-c > :is(p, ul, ol, .me-cb, .me-raw) { margin: 1em 0; }
.me.doc .me-c > .me-tb { margin: 8px 0; } .me.doc .me-tb table { margin: 0; } .me.doc .me-tb :is(th, td) { padding: 4px 10px; min-width: 0; } .me.doc .me-tb th { background: none; }
.me.doc .me-c .me-hr { height: 2px; margin: .5em 0; } .me.doc .me-c .me-hr hr { top: 0; border: 1px inset; }
.me.doc .me-c > .me-mb { margin: 8px 0; } .me.doc .me-mb:not(.me-on) { line-height: 0; } .me.doc .me-mb > .me-atom { line-height: 1.55; } /* (the caret's place beside it takes no line) */
.me.doc .me-im { vertical-align: baseline; max-width: 100%; } .me.doc .me-im:not(.me-lost, .me-held) { font-size: 0; } .me.doc .me-im img { border-radius: 0; } .me.doc .me-im img:not([style*="width"]) { max-height: none; } .me.doc .me-mb .math.display { margin: 0; } .me.doc .me-mb .me-tex { display: block; } .me.doc .me-c a { color: LinkText; text-underline-offset: auto; } .me.doc .me-mb:not(.me-on) > .me-atom { padding: 0; } .me.doc .me-c :not(pre) > code { font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; padding: 1px 4px; }
.me.doc .me-c :is(h1, h2, h3, h4, h5, h6) { line-height: inherit; font-size: 1em; margin: 1.33em 0; } .me.doc .me-c h1 { font-size: 2em; margin: .67em 0; } .me.doc .me-c h2 { font-size: 1.5em; margin: .83em 0; }
.me.doc .me-c h3 { font-size: 1.17em; margin: 1em 0; } .me.doc .me-c h5 { font-size: .83em; margin: 1.67em 0; } .me.doc .me-c h6 { font-size: .67em; margin: 2.33em 0; }
.me.doc .me-c blockquote { border: 0; padding: 0; color: inherit; margin: 1em 40px; } .me.doc .me-c :is(ul, ol) { padding-left: 40px; } .me.doc .me-c li :is(p, ul, ol) { margin: 0; }
.me.doc .me-c .me-loose > li { margin: 0; } .me.doc .me-c .me-loose > li > .me-li > :is(p, ul, ol) { margin: 1em 0; }
.me.doc .me-rawh { background: none; padding: 0; border-radius: 0; overflow: visible; } /* (over the field, letter by letter: not as a block of code) */
.me.doc .me-cb { position: relative; border: 0; } .me.doc .me-cb pre { padding: 16px 18px; } .me.doc .me-cb pre, .me.doc .me-cb pre code { font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: none; }
.me.doc .me-cb .me-ch { position: absolute; z-index: 1; top: 0; right: 0; opacity: 0; background: var(--code); border-radius: 8px; } .me.doc .me-cb:is(:hover, :focus-within) .me-ch { opacity: 1; }
`;
/** The editor's own styles, once; and the page's for it (by themselves: a notebook's cell in the page has its own,
 *  md-editor.ts there). */
function styled() {
  for (const [k, text] of [["", css], ["box", PAGE_CSS]]) {
    if (document.querySelector(`style[data-me="${k}"]`)) continue;
    const s = document.createElement("style");
    s.dataset.me = k;
    s.textContent = text;
    document.head.append(s);
  }
}
/** A formula's place in `into`: what typesets it finds it there. */
function formula(tex: string, display: boolean, into: HTMLElement) {
  const m = document.createElement("span");
  m.className = display ? "math display" : "math";
  m.dataset.tex = tex;
  m.textContent = tex;
  into.append(m);
}
/** Whether Tab does something to the text where the caret is (code, a table, a list). */
const tabs = (ed: Editor) => /^(code|cell|math)$/.test(ed.m.leafAt(ed.m.f).type) || ed.m.items().length > 0;

/** A Markdown file's text, edited where it's read. */
export function openFile(text: string, o: { label: string; scroller: HTMLElement; pictures: MdPictures; picture(src: string): string | null; changed(t: string): void; turned(): void; typeset(el: Element): void }): MdFile {
  styled();
  // (formulas drawn together are typeset together; all of them where the text defines commands, which the others may use)
  let drawn: HTMLElement[] = [];
  const typeset = () => { const l = drawn; drawn = []; if (/\\(?:(?:re)?new|provide)command|\\[gx]?def\b/.test(ed.value)) o.typeset(ed.c); else for (const e of l) o.typeset(e); };
  let ed: Editor = null as unknown as Editor, leaving = false;
  ed = new Editor(document.createDocumentFragment() as unknown as Element, {
    value: text, label: o.label, breaks: false, fromHtml, still: true, scroller: o.scroller, onChange: o.changed, onMode: (on: boolean) => { if (leaving) return; keepSource(on); o.turned(); }, picture: o.picture,
    // (a picture pasted or dropped goes beside the file; where its place in the text is gone meanwhile, it goes where the caret is)
    addFile: (f: Blob, about: { width?: number }) => o.pictures.add(f as File, about.width), asFile: () => false, late: o.pictures.late,
    batch: (n: number) => (o.pictures.few(n) ? { stray: (md: string) => ed.insert(md, true), end() {} } : null),
    // (Tab leaves the text, but where it means something there; the way out from that is Escape, then Tab)
    onKey: (e: KeyboardEvent) => {
      if (ed.ta || ed.leave) return false;
      if (e.key === "Tab" && !tabs(ed)) ed.leave = true;
      return e.key === "Escape" && tabs(ed) && (ed.leave = true);
    },
    math(tex: string, display: boolean, into: HTMLElement) { formula(tex, display, into); if (drawn.push(into) === 1 && ed) queueMicrotask(typeset); },
  });
  typeset();
  ed.el.classList.add("doc");
  return {
    el: ed.el,
    get value() { return ed.later ?? ed.value; },
    follow(t) {
      const { a, f, lo, hi, T } = ed.m, places = placesIn(T, t.replace(/\r\n?/g, "\n"));
      ed.setFromOutside(t);
      // (an input method at work: it's shown once that's done)
      if (ed.comp) return;
      const [s, e] = places.range(lo, hi);
      ed.m.set(f < a ? e : s, f < a ? s : e);
      if (ed.ta) ed.ta.setSelectionRange(s, e, f < a ? "backward" : "forward"); else ed.select();
    },
    refresh: () => ed.refresh(),
    added: () => ed.added(),
    focus(box) {
      // (the first line in sight, which may be far down a long paragraph; what follows the text's last picture, say, may be
      //  out of sight: seen once something is typed there)
      const y = box.scrollTop, at = y > 0 ? ed.first(box.getBoundingClientRect().top)?.[0] ?? 0 : 0;
      ed.m.set(Math.max(at, ed.m.cs(ed.m.leafAt(at))));
      ed.focus();
      box.scrollTop = y;
    },
    looks() { if (ed.ta) { leaving = true; ed.setRaw(false); } },
    settled() { if (mdSource()) ed.setRaw(true); },
    source: { get on() { return !!ed.ta; }, turn() { ed.focus(); ed.setRaw(!ed.ta); } },
    menu: (at, byKey) => menu(ed, at, { byKey, file: "Picture…" }),
    destroy: () => ed.destroy(),
  };
}
export type Parts = {
  value: string; caret: BoxParts["caret"]; placeholder: string;
  /** an empty paragraph there is to write in, no part of the text: where it is, and whether the caret is in it */
  room?: { at: number; on: boolean } | null;
  /** the chat whose text this is, and what a chat is called now (one made on a computer meanwhile has another name) */
  chat(): string; nowId(chat: string): string;
  /** the person changed the text (never what the page set) */
  typed(v: string): void;
  key(e: KeyboardEvent): boolean;
  /** saves a file: the text for it, or null (said why); `batch`: the paste or drop it came with */
  addFile(f: File, width?: number, batch?: Batch): Promise<string | null>;
  batch(n: number): Batch | null;
  asFile(): boolean;
  /** a picture's address to show it from, if it's at hand; else null, and `ready` once it is */
  picture(src: string, ready: () => void): string | null;
  /** typesets the formula in `el` as the message sent will show it, `draft` being the text now; null: only the text
   *  changed, and with it maybe what it defines */
  typeset(box: () => Element | null, el: Element | null, draft: () => string): void;
  /** whether `code` is a file's address here (shown as one) */
  address(code: string): boolean;
  source: boolean;
  onSource(on: boolean): void;
};

export function open(at: HTMLElement, o: Parts): MessageBox & { source(on?: boolean): boolean; menu(at: HTMLElement, byKey: boolean): void } {
  styled();
  let setting = false;
  const tell = (name: string) => { if (ed?.el.isConnected) ed.el.dispatchEvent(new CustomEvent<AtField>(name, { bubbles: true, detail: field })); };
  // (an address in `code` is marked, as the box did before: the class only, the text untouched)
  const mark = () => { for (const c of ed.c.querySelectorAll<HTMLElement>("code")) if (!c.closest("pre")) c.classList.toggle("me-addr", o.address(c.textContent ?? "")); };
  let ed: Editor = null as unknown as Editor;
  const box = () => ed && ed.c, text = () => (ed ? ed.value : o.value), macros = () => o.typeset(box, null, text);
  /** Where Tab indents, the way out by keyboard is Escape, then Tab: that Escape is the box's, not the page's, which would
   *  stop the agent's turn (a second one does). */
  const leaving = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || ed.leave || ed.ta || ed.bar) return false;
    if (!/^(code|cell)$/.test(ed.m.leafAt(ed.m.f).type) && !ed.m.items().length) return false;
    return (ed.leave = true);
  };
  ed = new Editor(at, {
    placeholder: o.placeholder, label: "Message", breaks: true,
    onChange: (v: string) => { if (setting) return; o.typed(v); tell("md-typed"); macros(); },
    onSelect: () => { if (!ed) return; mark(); tell("md-moved"); },
    onKey: (e: KeyboardEvent) => o.key(e) || leaving(e),
    onMode: o.onSource,
    picture: (src: string) => o.picture(src, () => ed.refresh()),
    addFile: (blob: Blob, about: { language?: string; width?: number; batch?: Batch }) => o.addFile(blob instanceof File ? blob : new File([blob], `pasted.${EXT[about.language ?? ""] ?? "txt"}`, { type: blob.type }), about.width, about.batch),
    batch: o.batch, asFile: o.asFile,
    math(tex: string, display: boolean, into: HTMLElement) {
      formula(tex, display, into);
      o.typeset(box, into, text);
    },
    fromHtml,
    scroller: at,
  });
  // (what the @ menu reads and changes: the caret's line, and where that starts in the text)
  const field: AtField = {
    el: ed.el,
    text: () => { const c = ed.caret(); return c ? c.before + c.after : ""; },
    caret: () => ed.caret()?.before.length ?? null,
    put(start, end, text) { const c = ed.caret(); if (!c) return; const base = c.at - c.before.length; ed.replace(base + start, base + end, text); ed.focus(); },
  };
  // (words added while an input method is at work are held until it's done: they're the text's already)
  const value = () => ed.next;
  let chat = o.chat(), asFile = o.asFile();
  /** The text as the page sets it: not typed, so nothing is told of it. Another text (an empty box after a send), or
   *  another chat's though it reads the same, has none of the last one's to undo, nor its files still on their way.
   *  `more`: this chat's, with words added at its end (heard, a file's line): the caret and undo stay as they are. */
  const set = (v: string, more = false) => {
    const same = o.nowId(chat) === o.chat();
    chat = o.chat();
    // (a code block's own buttons, by what this chat takes)
    if (asFile !== o.asFile()) { asFile = !asFile; ed.refresh(); }
    if (same && v === value()) return;
    setting = true;
    try {
      const atEnd = !ed.comp && ed.m.a === ed.m.f && ed.m.f === ed.m.T.length;
      if (!same || !more) ed.load(v);
      else { ed.setFromOutside(v); if (atEnd) { ed.m.set(ed.m.T.length); if (ed.ta ? document.activeElement === ed.ta : ed.focused) ed.focus(); } }
    } finally { setting = false; }
    mark();
    macros();
  };
  ed.load(o.value);
  mark();
  // (a press in the strip above or below the text is in the box too: the caret stays, or comes back)
  ed.el.addEventListener("mousedown", (e) => { if (e.target === ed.el) { e.preventDefault(); ed.focus(); } });
  if (o.source) ed.setRaw(true);
  const focusAt = (a: number, f = a, away = false) => {
    // Source can select the markers too. Only the rich view needs a nearby place to write.
    const m = ed.m, bound = (p: number) => Math.max(0, Math.min(p, m.T.length));
    if (ed.ta) { m.a = bound(a); m.f = bound(f); }
    else m.set(a, f);
    if (!away) ed.focus();
  };
  if (o.caret) focusAt(o.caret.a, o.caret.f, o.caret.away);
  if (o.room) ed.makeRoom(o.room.at, o.room.on);
  // (the @ menu, if it's open from the box this one is in place of, is this one's now)
  if (o.caret) tell("md-moved");
  return {
    get value() { return value(); },
    set value(v: string) { set(v); },
    add: (v: string) => set(v, true),
    putBeside(at: number, gone: number, words: string) {
      setting = true;
      try { ed.beside(at, gone, words); } finally { setting = false; }
      mark();
      macros();
    },
    get field() { return ed.ta ?? (ed.focused ? ed.c : null); },
    focus: () => ed.focus("end"), resume: () => ed.focus(), focusAt,
    setPlaceholder(t: string) { ed.o.placeholder = t; ed.c.dataset.ph = t; if (ed.ta) ed.ta.placeholder = t; },
    addFiles(files: File[]) { void ed.pasted({ files, getData: () => "" }); ed.focus(); },
    source(on?: boolean) { if (on !== undefined) { ed.setRaw(on); ed.focus(); } return !!ed.ta; },
    // (files are attached with the page's own +)
    menu: (at, byKey) => menu(ed, at, { byKey, file: false }),
  };
}
const EXT: Record<string, string> = { python: "py", javascript: "js", typescript: "ts", markdown: "md", json: "json", latex: "tex", shellscript: "sh", rust: "rs" };
