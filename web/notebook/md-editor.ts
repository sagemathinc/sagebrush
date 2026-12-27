// The new Markdown editor (web/mdedit) in a notebook's Markdown cell: a file of its own (sagebrush-mdeditor.js), fetched
// when somebody first writes in such a cell with the option on (notebook.js openBlocks). What it gives back is used as the
// block editor is (web/board/blocks.ts); the cell's textarea keeps the text, as it does there. A board's note is written in
// it too (web/board/inplace.ts).
import { menu, plain } from "../mdedit/buttons.ts";
import { keepSource, mdSource } from "../mdedit/option.ts";
import { Editor } from "../mdedit/editor.ts";
import { fromHtml } from "../mdedit/from-html.ts";
import css from "../mdedit/editor.css" with { type: "text" };

// (its colors are the notebook's, its headings as big as the shown cell's)
const CELL_CSS = `
/* a cell's text laid out as it is shown (notebook.css .mdout), so that nothing moves as the cell is opened or closed */
.sbnb .cell .me { padding: 0 10px; overflow: visible; --dim: var(--muted); --dim2: var(--muted); --line2: var(--line); }
.sbnb .cell .me-c { white-space: pre-line; min-height: 0; line-height: inherit; }
.sbnb .cell .me-c :is(h1, h2, h3, h4, h5, h6) { margin: .6em 0 .3em; line-height: 1.25; } .sbnb .cell .me-c h1 { font-size: 1.7em; } .sbnb .cell .me-c h2 { font-size: 1.4em; } .sbnb .cell .me-c h3 { font-size: 1.2em; }
.sbnb .cell .me-c :is(h5, h6) { line-height: inherit; } .sbnb .cell .me-c h5 { font-size: .83em; margin: 1.67em 0; } .sbnb .cell .me-c h6 { font-size: .67em; margin: 2.33em 0; }
.sbnb .cell .me-c :is(p, ul, ol, blockquote, .me-tb, .me-cb, .me-raw) { margin: .5em 0; } .sbnb .cell .me-c > :first-child { margin-top: .2em; } .sbnb .cell .me-c > :last-child { margin-bottom: .5em; }
.sbnb .cell .me-c :is(ul, ol) { padding-left: 40px; } .sbnb .cell .me-c .me-li > p { margin: 0; } .sbnb .cell .me-c .me-loose > li { margin: 0; } .sbnb .cell .me-c .me-loose > li > .me-li > p, .sbnb .cell .me-c .me-loose > li > .me-li > p:last-child { margin: .5em 0; }
.sbnb .cell .me-c li.me-task { list-style: inherit; } .sbnb .cell .me-c li.me-task > .me-li > p:first-child { text-indent: 20px; } .sbnb .cell .me-c li.me-task > .me-li > p:first-child::before { content: "\\a0"; } .sbnb .cell .me-c .me-ck { left: 4px; top: 1px; margin: 3px 3px 3px 0; width: 13px; height: 13px; }
.sbnb .cell .me-c li.me-done > .me-li > p:first-child { color: inherit; }
.sbnb .cell .me-c :not(pre) > code { font: .92em ui-monospace, Menlo, monospace; background: var(--code); padding: 1px 5px; }
.sbnb .cell .me-c blockquote { padding-left: 12px; }
.sbnb .cell .me-c :is(th, td) { padding: 3px 9px; min-width: 0; } .sbnb .cell .me-c th { background: none; }
.sbnb .cell .me-c .me-cb { position: relative; border: 0; border-radius: 6px; font-size: 13.5px; } .sbnb .cell .me-cb pre { padding: 8px 12px; } .sbnb .cell .me-cb.me-fold pre { max-height: none; } .sbnb .cell .me-cb.me-long { box-shadow: none; } .sbnb .cell .me-cb .me-foldb { display: none; }
/* (a block of code's language and buttons lie over its corner, as the person is in it) */
.sbnb .cell .me-cb .me-ch { position: absolute; top: 2px; right: 4px; z-index: 1; padding: 0 .3em; background: var(--code); border-radius: 5px; opacity: 0; } .sbnb .cell .me-cb .me-ch .me-sp { display: none; } .sbnb .cell .me-cb:is(:hover, :focus-within) .me-ch { opacity: 1; }
.sbnb .cell .me-c .me-hr { height: 1px; margin: .5em 0; } .sbnb .cell .me-c .me-hr hr { top: 0; border-top: 1px solid var(--line); }
.sbnb .cell .me-c .me-mb { margin: .6em 0; } .sbnb .cell .me-c .me-atom.me-m.me-d { padding: 0; } .sbnb .cell .me-mb:not(.me-on) { line-height: 0; } .sbnb .cell .me-mb .me-atom { line-height: 1.5; } .sbnb .cell .me-c .math.display { margin: 0; } .sbnb .cell .me-c .katex-display { margin: 1em 0; }
/* (on the cell's lower edge, as its toolbar is on the upper: a cell of one line has room for both) */
.sbnb .cell .me > .me-corner { position: absolute; bottom: -9px; right: 10px; z-index: 1; display: flex; gap: 4px; opacity: 0; } .sbnb .cell .me-corner button { border: 1px solid var(--line); border-radius: 5px; background: var(--cell); color: var(--muted); font: 12px/1.4 system-ui, sans-serif; padding: 0 6px; cursor: pointer; }
.sbnb .cell .me:is(:hover, :focus-within) > .me-corner, .sbnb .cell .me > .me-corner:has([aria-expanded=true]) { opacity: 1; } .sbnb .cell .me-corner [aria-pressed=true] { color: var(--ink); border-color: var(--muted); }
/* a board's note, laid out as the note shows its text (board.css), in the board's colors */
.board-editing .me { padding: 0; overflow: visible; cursor: text; --fg: var(--board-editor-ink); --dim: var(--board-ink-faint); --dim2: var(--board-ink-soft); --line: var(--board-hairline); --line2: var(--board-border-strong); --accent: var(--board-accent); --code: var(--board-code-bg); --bg: var(--board-surface); }
.board-editing .me-c { line-height: inherit; min-height: 1.45em; }
.board-editing .me-c > :is(p, ul, ol, .me-tb, .me-cb, .me-raw, .me-mb):not(:last-child) { margin: 0 0 6px; } .board-editing .me-c :is(ul, ol) { padding-left: 18px; }
.board-editing .me-c h1 { font-size: 2em; margin: .67em 0; } .board-editing .me-c h2 { font-size: 1.5em; margin: .83em 0; } .board-editing .me-c h3 { font-size: 1.17em; margin: 1em 0; } .board-editing .me-c h4 { margin: 1.33em 0; } .board-editing .me-c h5 { font-size: .83em; margin: 1.67em 0; } .board-editing .me-c h6 { font-size: .67em; margin: 2.33em 0; } .board-editing .me-c :is(h1, h2, h3, h4, h5, h6) { line-height: inherit; }
.board-editing :is(.me-rawt, .me-rawh) { font: 12.5px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; margin: 0; padding: 0; background: none; border-radius: 0; } .board-editing .me-rawh { overflow: visible; } .board-editing .me-rawt { color: transparent; caret-color: var(--fg); }
.board-editing .me > .me-corner { position: absolute; bottom: -5px; right: -7px; z-index: 1; display: flex; gap: 4px; opacity: 0; } .board-editing .me-corner button { border: 1px solid var(--board-border); border-radius: 5px; background: var(--board-surface); color: var(--board-ink-soft); font: 12px/1.4 system-ui, sans-serif; padding: 0 6px; cursor: pointer; }
.board-editing .me:is(:hover, :focus-within) > .me-corner, .board-editing .me > .me-corner:has([aria-expanded=true]) { opacity: 1; } .board-editing .me-corner [aria-pressed=true] { color: var(--board-editor-ink); border-color: var(--board-ink-soft); }
`;
// The text one sees in an element, for a place in it: its letters, each with where it is, no spaces (a shown text and the
// editor have different ones between blocks); a formula or a picture counts as one.
type Seen = { c: string; node: Node; off: number };
function seen(root: Element): Seen[] {
  const out: Seen[] = [], rec = (n: Node) => {
    if (n.nodeType === 3) { const t = (n as Text).data; for (let i = 0; i < t.length; i++) if (!/[\s\u200b]/.test(t[i])) out.push({ c: t[i], node: n, off: i }); return; }
    if (!(n instanceof Element) || n.matches("button, input, style, script")) return;
    if (n.matches(".me-atom, .me-src, .math, .katex, img")) { out.push({ c: "\ufffc", node: n, off: 0 }); return; }
    if ((n as HTMLElement).dataset.ui === undefined) n.childNodes.forEach(rec);
  };
  rec(root);
  return out;
}
const pointAt = (x: number, y: number): [Node, number] | null => { const d = document as any, p = d.caretPositionFromPoint?.(x, y), r = p ? null : d.caretRangeFromPoint?.(x, y), n = p?.offsetNode ?? r?.startContainer; return n ? [n, p ? p.offset : r.startOffset] : null; };
/** A point of a text as it is shown, to have the caret there once the editor is in its place (its blocks may be laid out
 *  otherwise): the letter it is before, or after (and how many spaces are between). null: not on its text. */
export type Spot = { text: string; i: number; before: boolean; more: number };
export function spotIn(shown: Element, x: number, y: number): Spot | null {
  const at = pointAt(x, y);
  if (!at || !shown.contains(at[0])) return null;
  const [n, off] = at, all = seen(shown), text = all.map((t) => t.c).join(""), i = all.findIndex((t) => t.node === n && t.off >= off);
  // (at a space: by the letter on its own side of it, so that a word's end isn't the next word's start)
  if (i > 0 && all[i].off > off && all[i - 1].node === n) return { text, i: i - 1, before: false, more: off - all[i - 1].off - 1 };
  if (i >= 0) return { text, i, before: true, more: all[i].off - off };
  // (only spaces there, as between two bold words)
  if (n.nodeType === 3 && !all.some((t) => t.node === n)) {
    const next = all.findIndex((t) => n.compareDocumentPosition(t.node) & Node.DOCUMENT_POSITION_FOLLOWING), last = (next < 0 ? all.length : next) - 1;
    if (last >= 0 && (off === 0 || next < 0) && !all[last].node.contains(n)) return { text, i: last, before: false, more: 0 };
    if (next >= 0) return { text, i: next, before: true, more: 0 };
  }
  const j = all.findLastIndex((t) => t.node === n || (t.c === "\ufffc" && t.node.contains(n)));
  return j < 0 ? null : { text, i: j, before: false, more: all[j].node === n && n.nodeType === 3 ? Math.max(0, off - all[j].off - 1) : 0 };
}

/** (`refused`: composed by an input method since the text was read-only: not taken, though it may be written again now) */
export type Typed = { e: Event | null; type: string; chars: number; refused?: boolean };
export interface Parts {
  value: string;
  /** what the text was before, oldest first, as it was typed in another editor: Undo goes back through it */
  past?: string[];
  /** read-only now? */
  locked?(): boolean;
  placeholder: string;
  /** what it is, for a screen reader; a notebook's "Markdown cell" without it */
  label?: string;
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
  // (the editor's own styles are the page's one copy; the cell's come after them, whichever place opened an editor first:
  //  on the Agents page the message box may have)
  for (const [k, text] of [["", css], ["cell", CELL_CSS]]) {
    if (document.querySelector(`style[data-me="${k}"]`)) continue;
    const s = document.createElement("style");
    s.dataset.me = k;
    s.textContent = text;
    document.head.append(s);
  }
  const box = document.createElement("div");
  // (the event now under way in the editor: what a change came from. Cleared after it: a change by the page has none)
  let now: Event | null = null, text = o.value, at = -1, setting = false, placing = false, page = false, clip = 0, refused = false, dead = false;
  // (what differs: from s, up to x in one and y in the other)
  const span = (a: string, b: string) => { let s = 0, x = a.length, y = b.length; while (s < x && s < y && a[s] === b[s]) s++; while (x > s && y > s && a[x - 1] === b[y - 1]) { x--; y--; } return [s, x, y]; };
  const how = (to: string): Typed => {
    const e = now as InputEvent & ClipboardEvent & CompositionEvent | null, k = e?.type === "keydown" ? (e as any as KeyboardEvent) : null;
    if (page) return { e, type: "", chars: 0 };
    // (how much went and came: all but what both begin and end with)
    const [s, x, y] = span(text, to), out = x - s, d = y - s || out;
    // (a button of the bar under a paste, which isn't in the editor's element)
    if (!e) return { e, type: "insertReplacementText", chars: d };
    if (e.type === "paste" || e.type === "drop") return { e, type: e.type === "drop" ? "insertFromDrop" : "insertFromPaste", chars: clip };
    if (e.type === "cut") return { e, type: "deleteByCut", chars: out };
    if (e.type === "compositionend") return { e, type: "insertCompositionText", chars: e.data?.length ?? 0, refused };
    const t = e.inputType;
    if (t) return { e, type: t, chars: t === "insertText" && e.data ? e.data.length : t === "insertFromPaste" || t === "insertFromDrop" ? clip || d : t.startsWith("delete") ? out : d };
    if (k && /^[zy]$/i.test(k.key) && (k.ctrlKey || k.metaKey)) return { e, type: k.shiftKey || /y/i.test(k.key) ? "historyRedo" : "historyUndo", chars: d };
    const type = k?.key === "Enter" ? "insertParagraph" : k?.key === "Backspace" ? "deleteContentBackward" : k?.key === "Delete" ? "deleteContentForward" : y > s ? "insertReplacementText" : "deleteContent";
    return { e, type, chars: type.startsWith("delete") ? out : d };
  };
  const moved = () => { if (ed.m.f === at) return; at = ed.m.f; if (ed.focused || ed.ta) o.onCaret(now, at); };
  const ed: Editor = new Editor(box, {
    value: o.past?.[0] ?? o.value, placeholder: o.placeholder, label: o.label ?? "Markdown cell", breaks: false, fromHtml, remote: o.remote, still: true,
    onChange(v) { if (dead) return; const h = how(v); text = v; at = ed.m.f; o.onChange(v, h); },
    onSelect() { if (ed && !setting) moved(); },
    onFocus() { setTimeout(() => { if (el.contains(document.activeElement)) { at = -1; moved(); } }, 0); }, // (back in this cell: said again)
    onKey(e) {
      if (e.key === "Escape" && ed.bar && !e.isComposing) { e.preventDefault(); ed.pasteBar(null); return true; } // (the bar under a paste first, then the cell)
      return o.onKey(e);
    },
    onEdge: (d) => o.onEdge(d < 0),
    onMode: (on: boolean) => { el.append(corner); source.of(ed); if (!placing) keepSource(on); },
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
  // (two small buttons in the corner: the Markdown itself, and the formatting)
  const more = Object.assign(document.createElement("button"), { type: "button", className: "me-more", textContent: "…", title: "Formatting" });
  more.setAttribute("aria-label", "Formatting"); more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-expanded", "false");
  more.onmousedown = (e) => e.preventDefault();
  more.onclick = (e) => menu(ed, more, { byKey: !e.detail });
  const source = plain(), corner = document.createElement("div");
  corner.className = "me-corner"; corner.append(source, more);
  el.append(corner); source.of(ed);
  el.addEventListener("compositionstart", () => { refused = !!o.locked?.(); }, true);
  // (in the source view the change comes after its paste, and no longer says what was pasted)
  for (const t of ["paste", "drop"]) el.addEventListener(t, (e) => { clip = (((e as ClipboardEvent).clipboardData ?? (e as DragEvent).dataTransfer)?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n").length; }, true);
  for (const t of ["beforeinput", "keydown", "paste", "cut", "drop", "compositionend", "input", "pointerdown", "click", "keyup", "mouseup"]) el.addEventListener(t, (e) => { now = e; setTimeout(() => setTimeout(() => { if (now === e) now = null; }, 0), 0); }, true); // (a checkbox is ticked a moment after its click)
  // (a key in a small button, not in the text: Escape leaves as from the text. An open menu has it first)
  corner.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (ed.bar) { e.preventDefault(); e.stopPropagation(); ed.pasteBar(null); ed.focus(); } else if (o.onKey(e)) e.preventDefault();
  });
  for (const t of ["keyup", "mouseup"]) el.addEventListener(t, () => { if (ed.ta) moved(); });
  if (o.past) {
    setting = true;
    for (const v of [...o.past.slice(1), o.value]) {
      const T = v.replace(/\r\n?/g, "\n"), [, x, y] = span(ed.m.T, T);
      if (v === ed.value) continue;
      ed.m.set(x); ed.whole("type", v, true);
      const u = ed.undos.at(-1); if (u) u.a1 = u.f1 = y;
    }
    setting = false; at = ed.m.f;
  }
  /** in its place on the page: the Markdown itself, if that's how the person has it */
  const settled = () => { if (mdSource() && !ed.ta) { placing = true; try { ed.setRaw(true); } finally { placing = false; } } };
  return {
    settled,
    /** where the caret is on the page, while it is in the text */
    caret() { return ed.focused || document.activeElement === ed.ta ? ed.rect() : null; },
    el, editor: ed, field: null as HTMLTextAreaElement | null, fieldOffset: 0,
    get value() { return ed.value; },
    // (changed elsewhere, merged, undone, an agent's: the caret stays at its text)
    set value(v: string) { text = v; setting = true; try { ed.setFromOutside(v); } finally { setting = false; } at = ed.m.f; },
    /** the caret at the text's start or end, where it was clicked, or at places of the text */
    focus(where: "start" | "end" | { x: number; y: number; spot?: Spot | null } | { a: number; f: number } = "end") {
      if (typeof where === "string") return ed.focus(where);
      if ("a" in where) { ed.m.set(where.a, where.f); return ed.focus(); }
      // (a point is one of the text as it's drawn, also where its source is to be shown)
      if (ed.ta) { placing = true; try { ed.turn(false); this.focus(where); ed.setRaw(true); } finally { placing = false; } return; }
      if (where.spot) {
        // (the same letter: as far on if all before it reads the same, else the nearest with the same ones around it)
        const { text: t, i, before, more } = where.spot, all = seen(ed.c), T = all.map((x) => x.c).join("");
        let k = T.slice(0, i + 1) === t.slice(0, i + 1) ? i : -1;
        for (const near of k < 0 ? [12, 4] : []) {
          const s = Math.max(0, i - near), w = t.slice(s, i + near + 1);
          for (let q = T.indexOf(w); q >= 0; q = T.indexOf(w, q + 1)) if (k < 0 || Math.abs(q + i - s - i) < Math.abs(k - i)) k = q + i - s;
          if (k >= 0) break;
        }
        if (k >= 0) { const { node, off } = all[k]; return ed.go(ed.place(node, before ? Math.max(0, off - more) : node.nodeType === 3 ? Math.min(off + 1 + more, (node as Text).length) : 1)); }
      }
      const p = pointAt(where.x, where.y);
      if (p && ed.c.contains(p[0])) ed.go(ed.place(...p)); else ed.focus("end");
    },
    /** a picture's Markdown, in a paragraph of its own */
    insert(md: string) { page = true; try { ed.insert(md, true); } finally { page = false; } },
    /** what an input method has so far goes into the text now */
    settle() { if (ed.comp) (ed.ta ?? ed.c).blur(); },
    /** the text as it is, after a change that isn't taken (read-only): nothing to undo */
    refuse(v: string) { const p = ed.m.f; text = v; setting = true; try { ed.load(v); ed.m.set(Math.min(p, v.length)); ed.draw(); } finally { setting = false; } at = ed.m.f; },
    destroy() { if (el.isConnected) this.settle(); dead = true; ed.destroy(); },
  };
}
