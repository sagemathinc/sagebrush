// What is typed in a notebook of this browser and isn't saved yet (a save comes half a second after the last key, and can't
// end once its page is gone): its cells' texts, kept by the one keeper of typed text (agents/page/kept-files.ts, its rules on
// whose it is, how long and how much) and put back when the notebook is opened again, on its own page or beside a chat.
// Cell by cell, as the notebook itself takes in a change made elsewhere: a cell the store still has as it was gets the text;
// one changed or removed there since keeps what it has, and the text typed is put in a cell of its own beside it.
// One that isn't the last text typed (that didn't fit) is never put in by itself: it's offered, and stays kept till that is
// answered.
// Only text: a cell deleted or moved just before the page went is as it was, and what a run gave is not kept here.
import { inTab, keepFile, leaveTab, leftFor, mayBeLeft, settling, tabText, takeLeft, takeTab } from "../agents/page/kept-files";
import type { Kept } from "../agents/page/location-file";
import { UNSAVED_PREFIX } from "../workspace/hostlink/sign-out";

type Cell = { id: string; type?: string; code: string };
type Typed = { cells: Cell[]; /** as last saved */ was: Cell[]; /** of a save on its way as the page went */ sent?: Cell[] };
/** the notebook component's part used here (notebook/notebook.js) */
type Nb = {
  cells(): { id: string; type: string; ta: { value: string } }[];
  /** as its store has them, as far as this page knows; null: not known */
  readonly savedCells: Cell[] | null;
  readonly readOnly?: boolean;
  on(e: string, f: (...a: any[]) => void): unknown;
  applyEdits(c: { set?: Cell[]; insert?: { id?: string; type?: string; code: string; after: string | null }[] }, o: { run: false }): Promise<unknown>;
};
const only = (l: { id: string; type?: string; code?: string }[]): Cell[] => l.map((c) => ({ id: c.id, ...(c.type && c.type !== "code" ? { type: c.type } : {}), code: c.code ?? "" }));
const byId = (l: Cell[] = []) => new Map(l.map((c) => [c.id, c]));

/** What to do so that a notebook with the cells `now` has the texts of `t`: null, nothing (it has them all). Pure. */
export function backIn(t: Typed, now: Cell[]): { set: Cell[]; insert: { type?: string; code: string; after: string | null; id?: string }[] } | null {
  const was = byId(t.was), sent = byId(t.sent), here = byId(now), set: Cell[] = [], insert: { type?: string; code: string; after: string | null; id?: string }[] = [];
  let before: string | null = null; // (the last cell of the typed ones that's here, or will be)
  for (const c of t.cells) {
    const w = was.get(c.id), h = here.get(c.id);
    if (w?.code === c.code || h?.code === c.code) { if (h) before = c.id; continue; }
    if (h && (h.code === w?.code || h.code === sent.get(c.id)?.code)) { set.push({ id: c.id, code: c.code }); before = c.id; continue; }
    if (h) { insert.push({ ...(c.type ? { type: c.type } : {}), code: c.code, after: c.id }); before = c.id; continue; }
    // (a new one, or one removed there since; an empty one says nothing)
    if (!c.code.trim()) continue;
    insert.push({ id: c.id, ...(c.type ? { type: c.type } : {}), code: c.code, after: before });
    before = c.id;
  }
  return set.length || insert.length ? { set, insert } : null;
}

/** An earlier text, offered over the notebook: put in, or let go of. */
export function askBar(name: string, answer: (put: boolean) => void): HTMLElement {
  const el = document.createElement("div"), say = document.createElement("span");
  el.className = "cells-kept";
  el.setAttribute("role", "status");
  say.textContent = `There is an earlier text of yours of ${name} that isn't saved: what you typed after it couldn't be kept.`;
  const button = (label: string, put: boolean) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = () => { el.remove(); answer(put); }; return b; };
  el.append(say, " ", button("Put it back", true), " ", button("Drop it", false));
  return el;
}
/** Keeps what's typed in `nb` while it shows the notebook `ref` of this browser's (`shown()`: still), named `name()` to the
 *  person, and puts back what a page gone before this one left of it. `end(true)`: nothing of it is kept any more. */
export function keepCells(nb: Nb, o: { ref: string; name: () => string; shown: () => boolean; back: () => void; /** shows askBar's */ ask: (bar: HTMLElement) => void }): { ref: string; end: (drop: boolean) => void } {
  const k = UNSAVED_PREFIX + JSON.stringify(["browser", `notebook:${o.ref}`]);
  let on = true, sent: Cell[] | undefined, last: Kept | null = null, asking: HTMLElement | null = null;
  const typed = (): Kept | null => {
    if (!on) return null;
    // (left for another notebook: as it was then, till the saves made as it was left are done)
    if (!o.shown()) return last;
    return (last = differs());
  };
  const differs = (): Kept | null => {
    const was = nb.savedCells, cells = only(nb.cells().map((c) => ({ id: c.id, type: c.type, code: c.ta.value })));
    if (!was || !backIn({ cells, was }, was)) return null;
    // (only what differs, and where it is: a long notebook's other cells by their ids)
    const w = byId(was), same = new Set(cells.filter((c) => w.get(c.id)?.code === c.code).map((c) => c.id));
    const few = (l?: Cell[]) => l?.map((c) => (same.has(c.id) ? { id: c.id, code: "" } : c));
    const t: Typed = { cells: few(cells)!, was: few(only(was))!, ...(sent ? { sent: few(sent) } : {}) };
    return { text: JSON.stringify(t), base: null, as: "notebook" as const, name: o.name() };
  };
  const keep = () => { if (on && o.shown()) keepFile(k, typed); };
  nb.on("dirty", keep);
  nb.on("change", (doc: { cells?: Cell[] }) => { if (on && o.shown()) { sent = only(doc.cells ?? []); last = differs(); keep(); } });
  nb.on("saved", (t: unknown, of?: { left?: boolean }) => { if (!of?.left && on && o.shown()) { if (!/^not saved/.test(String(t))) sent = undefined; keep(); } });
  void (async () => {
    await settling();
    if (!on || (!mayBeLeft(k) && !inTab(k, "notebook"))) return;
    // (shown before it can be written, or while another tab writes it: once it can)
    await new Promise<void>((ok) => { const look = () => { if (!nb.readOnly) ok(); }; nb.on("readonly", look); look(); });
    if (!on || !o.shown()) return;
    const put = async (text: string) => {
      let t: Typed | null = null;
      try { t = JSON.parse(text); } catch {}
      if (!on || !o.shown() || !Array.isArray(t?.cells) || !Array.isArray(t.was)) return false;
      const edits = backIn(t, only(nb.cells().map((c) => ({ id: c.id, type: c.type, code: c.ta.value }))));
      if (edits) { await nb.applyEdits(edits, { run: false }); o.back(); }
      return true;
    };
    // (an earlier text: a closed page's still, till it's answered; what is typed meanwhile is apart from it)
    const tab = tabText(k), alone = tab?.old && !leaveTab(k) ? { text: tab.text, old: true, drop: () => void takeTab(k, "notebook") } : null;
    const left = alone ?? (inTab(k, "notebook") ? null : await leftFor(k, "text"));
    if (left?.old) {
      if (!on || !o.shown()) return;
      o.ask((asking = askBar(o.name(), (yes) => void (async () => { if (!yes || await put(left.text)) left.drop(); })().catch((e) => console.warn("typed text:", e)))));
      return;
    }
    const its = takeTab(k, "notebook") ?? await takeLeft(k, "notebook");
    if (its && await put(its.text)) keep();
  })().catch((e) => console.warn("typed text:", e));
  return { ref: o.ref, end(drop) { if (on && drop) keepFile(k, null); on = false; asking?.remove(); } };
}
