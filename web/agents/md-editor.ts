// The new Markdown editor (web/mdedit) as the Agents page's message box: a file of its own (dist/agents/md-editor.js),
// fetched when the person starts to write (page/md-composer.ts), never with the page. The page's own @ menu, send keys,
// drafts and attached files stay the page's; this file joins them to the editor.
import { Editor, type Batch } from "../mdedit/editor";
import { menu } from "../mdedit/buttons";
import { fromHtml } from "../mdedit/from-html";
import css from "../mdedit/editor.css" with { type: "text" };
import type { AtField } from "./at-menu";
import type { MessageBox } from "../workspace/agent-chat/composer";

// (its colours are the page's: index.html's)
const PAGE_CSS = `
#editor:has(> .me) { padding-inline: 5px; margin-inline: -5px; } /* (a picture's outline and grip) */
#editor .me { max-height: none; overflow: visible; --fg: var(--ink); --dim: var(--muted); --dim2: var(--muted); --line2: #d5d1c4; --shade: #0002; --mono: ui-monospace, Menlo, Consolas, monospace; --sans: inherit;
  --hk: #7a3e9d; --hb: #1f5fa8; --hs: #3b7a3a; --hn: #a8571f; --hc: #7d7a70; --hd: #1f5fa8; --hf: #1f5fa8; }
#editor .me-c code.me-addr { background: #e1eaf8; box-shadow: 0 0 0 1px #c9d7ee; }
`;
export type Parts = {
  value: string; caret: { a: number; f: number } | null; placeholder: string;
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
  if (!document.querySelector("style[data-me]")) {
    const s = document.createElement("style");
    s.dataset.me = "";
    s.textContent = css + PAGE_CSS;
    document.head.append(s);
  }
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
      const m = document.createElement("span");
      m.className = display ? "math display" : "math";
      m.dataset.tex = tex;
      m.textContent = tex;
      into.append(m);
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
  const value = () => ed.later ?? ed.value;
  let chat = o.chat(), asFile = o.asFile();
  /** The text as the page sets it: not typed, so nothing is told of it. Another text (an empty box after a send), or
   *  another chat's though it reads the same, has none of the last one's to undo, nor its files still on their way.
   *  `more`: this chat's, with words added at its end (heard, a file's line): the caret and undo stay as they are.
   *  `beside`: …with words of others' beside what is being written, which the caret stays in (in an empty box: below them). */
  const set = (v: string, more = false, beside?: "before" | "after") => {
    const same = o.nowId(chat) === o.chat();
    chat = o.chat();
    // (a code block's own buttons, by what this chat takes)
    if (asFile !== o.asFile()) { asFile = !asFile; ed.refresh(); }
    if (same && v === value()) return;
    setting = true;
    try {
      const { a, f, lo, T } = ed.m, atEnd = !ed.comp && a === f && f === T.length && !(beside && T.trim());
      if (!same || !more) ed.load(v);
      else {
        ed.setFromOutside(v);
        const n = ed.m.T.length, back = n - T.length, put = atEnd ? [n, n] : beside === "before" && !ed.comp && n + lo >= T.length && ed.m.T.endsWith(T.slice(lo)) ? [a + back, f + back] : null;
        if (put) { ed.m.set(put[0], put[1]); if (ed.ta ? document.activeElement === ed.ta : ed.focused) ed.focus(); }
      }
    } finally { setting = false; }
    mark();
    macros();
  };
  ed.load(o.value);
  mark();
  if (o.source) ed.setRaw(true);
  const focusAt = (a: number, f = a) => { const n = ed.m.T.length; ed.m.set(Math.max(0, Math.min(a, n)), Math.max(0, Math.min(f, n))); ed.focus(); };
  if (o.caret) focusAt(o.caret.a, o.caret.f);
  return {
    get value() { return value(); },
    set value(v: string) { set(v); },
    add: (v: string) => set(v, true),
    putBeside: (v: string, at: "before" | "after" = "after") => set(v, true, at),
    get field() { return ed.ta ?? (ed.focused ? ed.c : null); },
    focus: () => ed.focus("end"), focusAt,
    setPlaceholder(t: string) { ed.o.placeholder = t; ed.c.dataset.ph = t; if (ed.ta) ed.ta.placeholder = t; },
    addFiles(files: File[]) { void ed.pasted({ files, getData: () => "" }); ed.focus(); },
    source(on?: boolean) { if (on !== undefined) { ed.setRaw(on); ed.focus(); } return !!ed.ta; },
    // (files are attached with the page's own +)
    menu: (at, byKey) => menu(ed, at, { byKey, file: false }),
  };
}
const EXT: Record<string, string> = { python: "py", javascript: "js", typescript: "ts", markdown: "md", json: "json", latex: "tex", shellscript: "sh", rust: "rs" };
