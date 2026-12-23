// The new Markdown editor (web/mdedit) in a notebook's Markdown cell: a file of its own (sagebrush-mdeditor.js), fetched
// when somebody first writes in such a cell with the option on (notebook.js openBlocks). What it gives back is used as the
// block editor is (web/board/blocks.ts); the cell's textarea keeps the text, as it does there.
import { buttons } from "../mdedit/buttons.ts";
import { Editor } from "../mdedit/editor.ts";
import { fromHtml } from "../mdedit/from-html.ts";
import css from "../mdedit/editor.css" with { type: "text" };

// (its colors are the notebook's, its headings as big as the shown cell's)
const CELL_CSS = `
.sbnb .cell .me { padding: 2px 10px; overflow: visible; --dim: var(--muted); --dim2: var(--muted); --line2: var(--line); }
.sbnb .cell .me-c :is(h1, h2, h3, h4, h5, h6) { margin: .6em 0 .3em; line-height: 1.25; } .sbnb .cell .me-c h1 { font-size: 1.7em; } .sbnb .cell .me-c h2 { font-size: 1.4em; } .sbnb .cell .me-c h3 { font-size: 1.2em; }
.sbnb .cell .me-c > :is(p, ul, ol, blockquote, .me-tb, .me-cb, .me-raw), .sbnb .cell .me-c blockquote > :not(:last-child) { margin: .5em 0; } .sbnb .cell .me-c > :first-child { margin-top: .2em; } .sbnb .cell .me-c .me-mb { margin: 1.3em 0; } .sbnb .cell .me-mb:not(.me-on) { line-height: 0; } .sbnb .cell .me-mb .me-atom { line-height: 1.5; } .sbnb .cell .me-c :is(.math.display, .katex-display) { margin: 0; }
.sbnb .cell .me-foot { display: flex; align-items: center; gap: 4px; margin: 4px -6px 0; border-top: 1px solid var(--line); padding-top: 3px; } .sbnb .cell .me-foot .me-tools { flex: 1; } .sbnb .cell .me-foot [data-k=file] { display: none; }
.sbnb .cell .me-foot > button { border: 1px solid var(--line); border-radius: 5px; background: var(--cell); color: var(--muted); font: 11px/1.5 ui-monospace, Menlo, monospace; padding: 0 5px; cursor: pointer; } .sbnb .cell .me-foot > button[aria-pressed=true] { background: var(--code); color: var(--fg); }
.sbnb .cell .me-foot:not(.me-slim) > .me-md, .sbnb .cell .me-foot.me-slim > .me-tools { display: none; } .sbnb .cell .me-foot.me-slim { position: absolute; bottom: 2px; right: 4px; z-index: 1; margin: 0; padding: 0; border: 0; opacity: 0; } .sbnb .cell .me:is(:hover, :focus-within) > .me-foot.me-slim { opacity: 1; }
`;
// (the row of buttons under the text, or only the two small ones that bring it back and show the source: for all cells,
// kept for this browser)
const BUTTONS = "sagebrush-md-buttons", feet = new Set<() => void>();
let full = true;
try { full = localStorage.getItem(BUTTONS) !== "0"; } catch {}
function toggleButtons() {
  full = !full;
  try { localStorage.setItem(BUTTONS, full ? "1" : "0"); } catch {}
  for (const f of feet) f();
}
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
  let now: Event | null = null, text = o.value, at = -1, setting = false, page = false, composed = false;
  const how = (to: string): Typed => {
    const e = now as InputEvent & ClipboardEvent & CompositionEvent | null, k = e?.type === "keydown" ? (e as any as KeyboardEvent) : null;
    if (page) return { e, type: "", chars: 0 };
    // (how much went and came: all but what both begin and end with)
    let s = 0, x = text.length, y = to.length;
    while (s < x && s < y && text[s] === to[s]) s++;
    while (x > s && y > s && text[x - 1] === to[y - 1]) { x--; y--; }
    const out = x - s, d = y - s || out;
    // (a button of the bar under a paste, which isn't in the editor's element)
    if (!e) return { e, type: "insertReplacementText", chars: d };
    // (the source while an input method is at work: once, when it is done, below)
    if (ed.ta && (e.isComposing || (composed && /Composition/.test(e.inputType ?? "")))) return { e, type: "", chars: 0 };
    if (e.type === "paste" || e.type === "drop") return { e, type: e.type === "drop" ? "insertFromDrop" : "insertFromPaste", chars: ((e.clipboardData ?? (e as any as DragEvent).dataTransfer)?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n").length };
    if (e.type === "cut") return { e, type: "deleteByCut", chars: out };
    if (e.type === "compositionend") return { e, type: "insertCompositionText", chars: e.data?.length ?? 0 };
    const t = e.inputType;
    if (t) return { e, type: t, chars: t === "insertText" && e.data ? e.data.length : t.startsWith("delete") ? out : d };
    if (k && /^[zy]$/i.test(k.key) && (k.ctrlKey || k.metaKey)) return { e, type: k.shiftKey || /y/i.test(k.key) ? "historyRedo" : "historyUndo", chars: d };
    const type = k?.key === "Enter" ? "insertParagraph" : k?.key === "Backspace" ? "deleteContentBackward" : k?.key === "Delete" ? "deleteContentForward" : y > s ? "insertReplacementText" : "deleteContent";
    return { e, type, chars: type.startsWith("delete") ? out : d };
  };
  let tools: ReturnType<typeof buttons> | null = null;
  const moved = () => { if (ed.m.f === at) return; at = ed.m.f; if (ed.focused || ed.ta) o.onCaret(now, at); };
  const ed: Editor = new Editor(box, {
    value: o.value, placeholder: o.placeholder, label: "Markdown cell", breaks: false, fromHtml, remote: o.remote,
    onChange(v) { const h = how(v); text = v; at = ed.m.f; o.onChange(v, h); },
    onSelect() { if (ed && !setting) moved(); tools?.refresh(); },
    onFocus() { setTimeout(() => { if (el.contains(document.activeElement)) { at = -1; moved(); } }, 0); }, // (back in this cell: said again)
    onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") { toggleButtons(); return true; }
      return o.onKey(e);
    },
    onEdge: (d) => o.onEdge(d < 0),
    onMode: (on) => { source.setAttribute("aria-pressed", String(on)); el.append(foot); tools?.refresh(); },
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
  tools = buttons(() => ed);
  const aa = Object.assign(document.createElement("button"), { type: "button", className: "me-aa", textContent: "Aa" }), foot = document.createElement("div");
  aa.setAttribute("aria-label", "Formatting buttons");
  aa.onmousedown = (e) => e.preventDefault();
  aa.onclick = toggleButtons;
  const show = () => { foot.className = full ? "me-foot" : "me-foot me-slim"; aa.title = (full ? "Hide" : "Show") + " the formatting buttons (Ctrl+Shift+F)"; aa.setAttribute("aria-expanded", String(full)); };
  show(); feet.add(show);
  foot.append(tools.el, source, aa);
  el.append(foot);
  tools.refresh();
  for (const t of ["beforeinput", "keydown", "paste", "cut", "drop", "compositionend", "input", "pointerdown", "click", "keyup", "mouseup"]) el.addEventListener(t, (e) => { now = e; setTimeout(() => setTimeout(() => { if (now === e) now = null; }, 0), 0); }, true); // (a checkbox is ticked a moment after its click)
  for (const t of ["keyup", "mouseup"]) el.addEventListener(t, () => { if (ed.ta) moved(); });
  el.addEventListener("compositionstart", () => { composed = false; });
  el.addEventListener("compositionend", (e) => { if (ed.ta && e.data) { composed = true; setTimeout(() => { composed = false; }, 0); o.onChange(ed.value, { e, type: "insertCompositionText", chars: e.data.length }); } });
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
    insert(md: string) { page = true; try { ed.insert(md); } finally { page = false; } },
    /** what an input method has so far goes into the text now */
    settle() { if (ed.comp) ed.c.blur(); },
    /** the text as it is, after a change that isn't taken (read-only): nothing to undo */
    refuse(v: string) { const p = ed.m.f; text = v; setting = true; try { ed.load(v); ed.m.set(Math.min(p, v.length)); ed.draw(); } finally { setting = false; } at = ed.m.f; },
    destroy() { this.settle(); feet.delete(show); ed.destroy(); },
  };
}
