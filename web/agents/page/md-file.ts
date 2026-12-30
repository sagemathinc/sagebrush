// The next UI: a Markdown file being edited in the pane, this browser's files and every other place's alike. With a mouse
// or trackpad it's the new Markdown editor (web/agents/md-editor.ts, fetched as such a file opens); a touch screen, one who
// turned it off, or a page that couldn't fetch it has the plain one, a block at a time. Either way what's saved is the Markdown source, and
// what wasn't edited stays as it was in it.
import { BlockEditor } from "../../board/blocks";
import { fetchEditor, mdWanted } from "../../mdedit/option";
import { headOf, placesIn, tailOf } from "../../workspace/text-place";
import { addressOf } from "../../workspace/address";
import type { FileLocation } from "../../workspace/locations";
import { openAddress } from "./addresses";
import { toast } from "./dom";
import { besideFile, elsewhere, inText } from "./pictures";
import { md, typeset } from "./render";
import { uiNext } from "./ui-flag";

export type MdFile = {
  el: HTMLElement;
  /** the file's text as it is now */
  readonly value: string;
  /** the file's text changed elsewhere: the caret, the selection and what's being written stay at their words */
  follow(t: string): void;
  /** a picture of it has come */
  refresh(): void;
  /** done once the pictures on their way to its place are in the text; null: none is (none: the plain editor, which takes none) */
  added?(): Promise<void> | null;
  /** written in, from its start, or from what's at the top of `box`, scrolled, so nothing moves */
  focus(box: HTMLElement): void;
  /** about to be read again: as it looks, if its Markdown was shown, what is read staying where it is */
  looks?(): void;
  /** in its place on the page: its Markdown itself is shown, if that's how the person has it */
  settled?(): void;
  /** whether its Markdown itself is shown, as plain text, and the other way (none: the plain editor, which shows that) */
  source?: { readonly on: boolean; turn(): void };
  /** the menu of what can be done to the text, at that button (none: the plain editor) */
  menu?(at: HTMLElement, byKey: boolean): void;
  destroy(): void;
};
type Editors = typeof import("../md-editor");
let editors: Editors | null = null, coming: Promise<void> | null = null;
/** Fetches the editor, where it's used: null once it's here, or won't be. Done when it's here, or couldn't be fetched, or
 *  takes too long: the file then opens in the plain one, and asks again only when Edit is pressed again. */
export function mdComing(): Promise<void> | null {
  if (editors || !uiNext() || !mdWanted()) return null;
  return (coming ??= Promise.race([
    fetchEditor<Editors>(new URL("./md-editor.js", import.meta.url).href).then((m) => { editors = m; }, () => {}),
    new Promise<void>((ok) => setTimeout(ok, WAIT_MS)),
  ]).finally(() => { coming = null; }));
}
const WAIT_MS = 5000;
/** Asked now, for when the editor has come: whether the keyboard is still where it was, or nowhere, or in `box`. Whoever went
 *  to write elsewhere meanwhile keeps it. */
export function keysStay(box: HTMLElement): () => boolean {
  const at = document.activeElement;
  return () => { const now = document.activeElement; return now === at || now === document.body || box.contains(now); };
}

/** The file's pictures (pictures.ts picturesOf). */
export type MdPictures = { get(src: string): { url: string; w: number; h: number } | null; few(n: number): boolean; add(f: File, width?: number): Promise<string | null>; late(md: string): void };
export function mdFile(text: string, o: { label: string; scroller: HTMLElement; pictures: MdPictures; changed(t: string): void; turned(): void }): MdFile {
  if (editors && mdWanted()) return editors.openFile(text, { ...o, typeset, picture(src) { const own = inText(src); return own !== undefined ? own : o.pictures.get(src)?.url ?? null; } });
  // (the plain editor leaves out the blank lines around the text, and a line's end typed at the end is the text's last one
  //  until something follows it: both kept here)
  let from = text, head = headOf(text), tail = tailOf(text), first = "";
  const whole = (v: string) => head + v + (tailOf(v) ? "" : tail);
  // (`from`: the text it began with, what an undo back to its start is)
  const value = () => (ed.value === first ? from : whole(ed.value));
  const ed: BlockEditor = new BlockEditor(text, { render: (t) => md(t, { picture: o.pictures.get }), typeset: (e) => typeset(e), onChange: () => o.changed(value()) });
  first = ed.value;
  ed.el.classList.add("doc");
  return {
    el: ed.el,
    get value() { return value(); },
    follow(t) {
      if (value() === t) return;
      const was = whole(ed.value), p = placesIn(was, t), k = head.length;
      ed.follow(t, { at: (x) => p.at(x + k), near: (x) => p.near(x + k), range: (s, e) => p.range(s + k, e + k) });
      // (the blank lines around it, as they are there now; theirs unchanged: as they were before what's being typed)
      if (headOf(t) !== headOf(was)) head = headOf(t);
      if (tailOf(t) !== tailOf(was)) tail = tailOf(t);
      from = t;
      first = ed.value;
    },
    focus(box) { const r = box.getBoundingClientRect(); ed.focus(box.scrollTop > 0 ? { x: r.x, y: r.y } : "start"); },
    refresh() { ed.redraw(); },
    destroy() {},
  };
}
/** The links in a Markdown file, shown in `box`: one to a file beside it opens that file, as the Files tree does, and one to
 *  a heading goes there; never this page itself. As it's written in, with Ctrl or Command, as the editor's links. */
export function fileLinks(box: HTMLElement, loc: () => FileLocation | undefined, path: () => string) {
  box.addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.("a[href]"), href = a?.getAttribute("href") ?? "", l = loc();
    if (!a || (a.closest(".me, .mb-edit") && !e.ctrlKey && !e.metaKey)) return;
    const hash = /^#(.*)/.exec(href)?.[1], to = hash === undefined ? besideFile(path(), href) : null;
    if (hash === undefined && elsewhere(href)) return;
    e.preventDefault(); e.stopPropagation();
    const slug = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    if (hash !== undefined) { let h = hash; try { h = decodeURIComponent(hash); } catch {} [...box.querySelectorAll("h1, h2, h3, h4, h5, h6")].find((x) => slug(x.textContent ?? "") === h.toLowerCase())?.scrollIntoView({ block: "start" }); return; }
    // (above the place's top folder: no file of it, and never the site's page of that name)
    const at = l && to !== null && addressOf(l, to);
    if (at) void openAddress(at); else toast(`Can't open ${to ?? href}`, 4000);
  }, true);
}
/** ✎ Edit or View pressed (`turn`) while `ed` is written in: at once, or, a picture pasted a moment ago still being saved,
 *  once that's in the text. */
export function turned(ed: () => MdFile | null, turn: () => void) {
  const f = ed(), wait = f?.added?.();
  if (wait) void wait.then(() => { if (ed() === f) turn(); }); else turn();
}
/** `el` in `box`, which scrolls it, in place of what was there (`was`: its editor, which is let go); `f`: the editor it is
 *  of, written in if `focus` ("blank": only while nothing else has the keyboard): what is read stays where it is. */
export function inPlace(box: HTMLElement, el: HTMLElement, was: MdFile | null, f: MdFile | null = null, focus: boolean | "blank" = false) {
  if (!f) was?.looks?.();
  const y = box.scrollTop;
  box.replaceChildren(el);
  box.scrollTop = y;
  // (an empty file may have waited for its text or the editor: whoever writes elsewhere by then keeps the keyboard)
  const idle = document.activeElement === document.body;
  was?.destroy();
  if (focus === true || (focus === "blank" && idle && box.getClientRects().length)) f?.focus(box);
  f?.settled?.();
}
/** The buttons beside `toggle` (Edit, View) while it's edited: its Markdown itself, one click either way, and its menu of
 *  formatting. `show`: as the editor is now; false: none. */
export function mdButtons(toggle: HTMLElement, ed: () => MdFile | null): { show(on?: boolean): void } {
  const make = (className: string, textContent: string, title: string) => {
    const b = Object.assign(document.createElement("button"), { type: "button", className: `mode-toggle ${className}`, textContent, title, hidden: true });
    b.onmousedown = (e) => e.preventDefault(); // (the caret stays in the text)
    return b;
  };
  const plain = make("md-plain", "Markdown", ""), format = make("md-format", "…", "Formatting");
  plain.onclick = () => ed()?.source?.turn();
  format.setAttribute("aria-label", "Formatting"); format.setAttribute("aria-haspopup", "menu"); format.setAttribute("aria-expanded", "false");
  format.onclick = (e) => ed()?.menu?.(format, e.detail === 0);
  toggle.after(plain, format);
  return {
    show(on = true) {
      const e = on ? ed() : null, raw = !!e?.source?.on;
      plain.hidden = !e?.source; format.hidden = !e?.menu;
      plain.setAttribute("aria-pressed", String(raw));
      plain.title = raw ? "Show it as it looks" : "Show the Markdown";
    },
  };
}
