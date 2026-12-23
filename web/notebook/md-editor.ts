// The new Markdown editor (web/mdedit) in a notebook's Markdown cell: a file of its own (sagebrush-mdeditor.js), fetched
// when somebody first writes in such a cell with the option on (notebook.js openBlocks). What it gives back is used as the
// block editor is (web/board/blocks.ts); the cell's textarea keeps the text, as it does there.
import { Editor } from "../mdedit/editor.ts";
import { fromHtml } from "../mdedit/from-html.ts";
import css from "../mdedit/editor.css" with { type: "text" };

// (its colors are the notebook's, its headings as big as the shown cell's)
const CELL_CSS = `
.sbnb .cell .me { padding: 2px 10px; overflow: visible; --dim: var(--muted); --dim2: var(--muted); --line2: var(--line); }
.sbnb .cell .me-c :is(h1, h2, h3, h4, h5, h6) { margin: .6em 0 .3em; line-height: 1.25; } .sbnb .cell .me-c h1 { font-size: 1.7em; } .sbnb .cell .me-c h2 { font-size: 1.4em; } .sbnb .cell .me-c h3 { font-size: 1.2em; }
.sbnb .cell .me-c > :is(p, ul, ol, blockquote, .me-tb, .me-cb, .me-raw), .sbnb .cell .me-c blockquote > :not(:last-child) { margin: .5em 0; } .sbnb .cell .me-c > :first-child { margin-top: .2em; } .sbnb .cell .me-c .me-mb { margin: 1.3em 0; } .sbnb .cell .me-mb:not(.me-on) { line-height: 0; } .sbnb .cell .me-mb .me-atom { line-height: 1.5; } .sbnb .cell .me-c :is(.math.display, .katex-display) { margin: 0; }
.sbnb .cell .me-md { position: absolute; bottom: 2px; right: 4px; z-index: 1; border: 1px solid var(--line); border-radius: 5px; background: var(--cell); color: var(--muted); font: 11px/1.5 ui-monospace, Menlo, monospace; padding: 0 5px; opacity: 0; }
.sbnb .cell .me:is(:hover, :focus-within) > .me-md { opacity: 1; } .sbnb .cell .me-md[aria-pressed=true] { background: var(--code); color: var(--fg); }
`;
export type Typed = { e: Event | null; type: string; chars: number };
export interface Parts {
  value: string;
  placeholder: string;
  /** the person changed the text; `how`: what the input journal keeps of it */
  onChange(text: string, how: Typed): void;
  onCaret(e: Event | null, at: number): void;
  onKey(e: KeyboardEvent): boolean | void;
  onEdge(up: boolean): boolean | void;
  /** a picture's address as the notebook shows it (safe-html.ts safeImage), never another site's; null: not shown */
  picture(src: string): string | null;
  remote: boolean;
  typeset(el: Element): void;
}
export type Cell = ReturnType<typeof open>;

export function open(o: Parts) {
  if (!document.querySelector("style[data-me]")) {
    const s = document.createElement("style");
    s.dataset.me = "";
    s.textContent = css + CELL_CSS;
    document.head.append(s);
  }
  const box = document.createElement("div");
  // (the event now under way in the editor: what a change came from. Cleared after it: a change by the page has none)
  let now: Event | null = null, text = o.value, at = -1, setting = false;
  const how = (to: string): Typed => {
    const e = now as InputEvent & ClipboardEvent & CompositionEvent | null, d = Math.abs(to.length - text.length), grown = to.length >= text.length;
    if (!e) return { e, type: "", chars: 0 };
    if (e.type === "paste" || e.type === "drop") return { e, type: e.type === "drop" ? "insertFromDrop" : "insertFromPaste", chars: ((e.clipboardData ?? (e as any as DragEvent).dataTransfer)?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n").length };
    if (e.type === "cut") return { e, type: "deleteByCut", chars: d };
    if (e.type === "compositionend") return { e, type: "insertCompositionText", chars: e.data?.length ?? 0 };
    const t = e.inputType;
    if (t) return { e, type: t, chars: t === "insertText" && e.data ? e.data.length : d };
    const undo = e.type === "keydown" && /^[zy]$/i.test((e as any as KeyboardEvent).key) && ((e as any as KeyboardEvent).ctrlKey || (e as any as KeyboardEvent).metaKey);
    return { e, type: undo ? "historyUndo" : grown ? "insertReplacementText" : "deleteContent", chars: d };
  };
  const ed: Editor = new Editor(box, {
    value: o.value, placeholder: o.placeholder, label: "Markdown cell", breaks: false, fromHtml, remote: o.remote,
    onChange(v) { const h = how(v); text = v; at = ed.m.f; o.onChange(v, h); },
    onSelect() { if (!ed || setting || ed.m.f === at) return; at = ed.m.f; if (ed.focused || ed.ta) o.onCaret(now, at); },
    onKey: o.onKey,
    onEdge: (d) => o.onEdge(d < 0),
    onMode: (on) => { source.setAttribute("aria-pressed", String(on)); el.append(source); },
    file: (name) => { const url = o.picture("attachment:" + name); return url ? { url } : undefined; },
    picture: o.picture,
    math(tex, display, into) {
      const m = document.createElement("span");
      m.className = display ? "math display" : "math";
      m.dataset.tex = m.textContent = tex;
      into.append(m);
      o.typeset(into);
    },
  });
  const el = ed.el;
  const source = Object.assign(document.createElement("button"), { type: "button", className: "me-md", textContent: "M↓", title: "Show the Markdown source (Ctrl+Shift+M)" });
  source.setAttribute("aria-label", "Markdown source"); source.setAttribute("aria-pressed", "false");
  source.onmousedown = (e) => e.preventDefault();
  source.onclick = () => { ed.setRaw(!ed.ta); ed.focus(); };
  el.append(source);
  for (const t of ["beforeinput", "keydown", "paste", "cut", "drop", "compositionend", "input", "pointerdown", "click"]) el.addEventListener(t, (e) => { now = e; setTimeout(() => { if (now === e) now = null; }, 0); }, true);
  return {
    el, editor: ed, field: null as HTMLTextAreaElement | null, fieldOffset: 0,
    get value() { return ed.value; },
    // (changed elsewhere, merged, undone, an agent's: the caret stays at its text)
    set value(v: string) { text = v; setting = true; try { ed.setFromOutside(v); } finally { setting = false; } at = ed.m.f; },
    /** the caret at the text's start or end, where it was clicked, or at places of the text */
    focus(where: "start" | "end" | { x: number; y: number } | { a: number; f: number } = "end") {
      if (typeof where === "string") return ed.focus(where);
      if ("a" in where) { ed.m.set(where.a, where.f); return ed.focus(); }
      const d = document as any, p = d.caretPositionFromPoint?.(where.x, where.y), r = p ? null : d.caretRangeFromPoint?.(where.x, where.y), n = p?.offsetNode ?? r?.startContainer;
      if (n && ed.c.contains(n)) ed.go(ed.place(n, p ? p.offset : r.startOffset)); else ed.focus("end");
    },
    insert(md: string) { ed.insert(md); },
    destroy() { ed.destroy(); },
  };
}
