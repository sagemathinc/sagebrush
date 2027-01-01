// What is typed in a notebook of this browser and isn't saved yet (a save comes half a second after the last key, and can't
// end once its page is gone): its cells' texts, kept by the one keeper of typed text (agents/page/kept-files.ts, its rules on
// whose it is, how long and how much) and put back when the notebook is opened again, on its own page or beside a chat.
// Cell by cell, as the notebook itself takes in a change made elsewhere: a cell the store still has as it was gets the text;
// one changed or removed there since keeps what it has, and the text typed is put in a cell of its own beside it.
// One that isn't the last text typed (that didn't fit) is never put in by itself: it's offered, and stays kept till that is
// answered.
// Only text, and a cell's kind (Markdown, code): a cell deleted or moved just before the page went is as it was, and what a run gave is not kept here.
import { type DraftRef, draftsOf, flush, inTab, isKept, keepFile, keepInTab, leaveTab, leftFor, mayBeLeft, settling, signedOutOf, tabText, takeLeft, takeTab, whose } from "../agents/page/kept-files";
import type { Kept } from "../agents/page/location-file";
import { typedOf, typedMade } from "./typed-kept";
import { UNSAVED_PREFIX } from "../workspace/hostlink/sign-out";

type Cell = { id: string; type?: string; code: string };
type Typed = { cells: Cell[]; /** as last saved */ was: Cell[]; /** what saves on their way as the page went have of them, where that's another text: a cell of each */ sent?: Cell[] };
/** the notebook component's part used here (notebook/notebook.js) */
type Nb = {
  cells(): { id: string; type: string; ta: { value: string } }[];
  /** as its store has them, as far as this page knows; null: not known */
  readonly savedCells: Cell[] | null;
  /** opened with all this page had of it as another tab came to write it, merged: its text needs no putting back */
  readonly broughtBack?: boolean;
  readonly readOnly?: boolean;
  on(e: string, f: (...a: any[]) => void): () => void;
  applyEdits(c: { set?: Cell[]; insert?: { id?: string; type?: string; code: string; after: string | null }[] }, o: { run: false }): Promise<unknown>;
};
const only = (l: { id: string; type?: string; code?: string }[]): Cell[] => l.map((c) => ({ id: c.id, ...(c.type && c.type !== "code" ? { type: c.type } : {}), code: c.code ?? "" }));
const byId = (l: Cell[] = []) => new Map(l.map((c) => [c.id, c]));
const eq = (a?: Cell, b?: Cell) => !!a && !!b && a.code === b.code && (a.type ?? "code") === (b.type ?? "code");

/** What to do so that a notebook with the cells `now` has the texts of `t`: null, nothing (it has them all). Pure. */
export function backIn(t: Typed, now: Cell[]): { set: Cell[]; insert: { type?: string; code: string; after: string | null; id?: string }[] } | null {
  const was = byId(t.was), here = byId(now), set: Cell[] = [], insert: { type?: string; code: string; after: string | null; id?: string }[] = [];
  let before: string | null = null; // (the last cell of the typed ones that's here, or will be)
  for (const c of t.cells) {
    const w = was.get(c.id), h = here.get(c.id), ours = !!h && !!t.sent?.some((s) => s.id === c.id && eq(s, h));
    // (what is as it was is no text of this page's, unless a save of it as it was in between landed: undone since)
    if (eq(h, c) || (eq(w, c) && !ours)) { if (h) before = c.id; continue; }
    if (h && (eq(h, w) || ours)) { set.push({ id: c.id, code: c.code, ...(eq({ ...h, code: c.code }, c) ? {} : { type: c.type ?? "code" }) }); before = c.id; continue; }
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
// (texts a keeper of this page waits with (`wait`) that the tab's storage had no room for: by notebook, each with whose it is;
// `alone`: the browser had none either)
const noRoom = new Map<string, { text: string; of: string; alone: boolean; name: string }>();
// (the text last kept by `wait`, by notebook: what the notebook itself brings back, `broughtBack`)
const laid = new Map<string, string>();
const ownerOf = (k: string) => { const w = signedOutOf(k) ? null : whose(k); return w && JSON.stringify(w); };
const unstored = (k: string) => { const v = noRoom.get(k); return v && v.of === ownerOf(k) ? v.text : null; };
/** The notebooks, by name, whose last typed text is on this page alone, as the browser has no room for it: till it is put back. */
export const onlyHere = (): string[] => [...noRoom].filter(([k, v]) => v.alone && unstored(k) !== null).map(([, v]) => v.name);
/** Keeps what's typed in `nb` while it shows the notebook `ref` of this browser's (`shown()`: still), named `name()` to the
 *  person, and puts back what a page gone before this one left of it. `end(true)`: nothing of it is kept any more; `wait()`: over, and what isn't
 *  saved is for the notebook's next view, in this page or a later one. `drafts()`: the page goes and its text is kept for a notebook of its
 *  own too (typed-kept.ts): what is kept here of it, to be let go of once that notebook is stored; `again()`: that was taken back. */
export function keepCells(nb: Nb, o: { ref: string; name: () => string; shown: () => boolean; back: () => void; /** shows askBar's */ ask: (bar: HTMLElement) => void }): { ref: string; end: (drop: boolean) => void; wait: () => void; drafts: () => DraftRef[]; again: () => void } {
  const k = UNSAVED_PREFIX + JSON.stringify(["browser", `notebook:${o.ref}`]);
  // (`owed`: this tab's own text of it from before isn't put back yet. Till it is, nothing of it is let go, whatever ends or is
  //  saved here: it goes only once the notebook saved has it)
  let owed = inTab(k, "notebook") || unstored(k) !== null;
  let on = true, sent: Cell[][] = [], last: Kept | null = null, asking: HTMLElement | null = null, seen = nb.savedCells;
  const typed = (): Kept | null => {
    if (!on) return null;
    // (left for another notebook: as it was then, till the saves made as it was left are done)
    if (!o.shown()) return last;
    return (last = differs());
  };
  const differs = (): Kept | null => {
    const was = (seen = nb.savedCells), cells = only(nb.cells().map((c) => ({ id: c.id, type: c.type, code: c.ta.value })));
    // (a save on its way that has another text of a cell than it has now may land once the page is gone)
    const now = byId(cells), out: Cell[] = [];
    for (const l of sent) for (const c of l) if (now.has(c.id) && !eq(c, now.get(c.id)) && !out.some((x) => x.id === c.id && eq(x, c))) out.push(c);
    if (!was || (!out.length && !backIn({ cells, was }, was))) return null;
    // (only what differs, and where it is: a long notebook's other cells by their ids)
    const w = byId(was), same = new Set(cells.filter((c) => eq(w.get(c.id), c) && !out.some((x) => x.id === c.id)).map((c) => c.id));
    const few = (l: Cell[]) => l.map((c) => (same.has(c.id) ? { id: c.id, code: "" } : c));
    const t: Typed = { cells: few(cells), was: few(only(was)), ...(out.length ? { sent: out } : {}) };
    return { text: JSON.stringify(t), base: null, as: "notebook" as const, name: o.name() };
  };
  const keep = () => { if (on && !owed && o.shown()) keepFile(k, typed); };
  // (`more`: a later save than the one that's answered is on its way, or due; what the notebook has saved says which it was: the
  //  first that is like it, for one like it may come again after another text, undone, and that one may land yet)
  const answered = (more?: boolean) => { const was = only(nb.savedCells ?? []), n = more ? sent.findIndex((l) => l.length === was.length && l.every((c, i) => c.id === was[i].id && eq(c, was[i]))) : sent.length - 1; sent = sent.slice(n + 1); };
  const offs = [
    nb.on("dirty", keep),
    nb.on("change", (doc: { cells?: Cell[] }) => { if (on && o.shown()) { sent.push(only(doc.cells ?? [])); last = differs(); keep(); } }),
    nb.on("saved", (t: unknown, of?: { left?: boolean; more?: boolean }) => { if (!of?.left && on && o.shown()) { if (!/^not saved/.test(String(t))) { answered(of?.more); seen = nb.savedCells; } keep(); } }),
  ];
  void (async () => {
    await settling();
    if (!on) return;
    if (!mayBeLeft(k) && !inTab(k, "notebook") && unstored(k) === null) return void (owed = false);
    // (it's to be a notebook of its own, so it isn't put back here too; kept here till that's stored, for if this tab is closed first)
    if (typedOf(k)) { await typedMade; if (!on) return; if (typedOf(k) || (!mayBeLeft(k) && !inTab(k, "notebook"))) return void (owed = false); }
    // (shown before it can be written, or while another tab writes it: once it can)
    const canWrite = () => new Promise<void>((ok) => { const look = () => { if (!nb.readOnly) ok(); }; offs.push(nb.on("readonly", look)); look(); });
    await canWrite();
    if (!on || !o.shown()) return;
    const put = async (text: string) => {
      if (nb.broughtBack && laid.get(k) === text && on && o.shown()) { laid.delete(k); o.back(); return true; }
      let t: Typed | null = null;
      try { t = JSON.parse(text); } catch {}
      // (held again meanwhile, by sync's switch: after it)
      if (nb.readOnly) await canWrite();
      if (!on || !o.shown() || !Array.isArray(t?.cells) || !Array.isArray(t.was)) return false;
      const edits = backIn(t, only(nb.cells().map((c) => ({ id: c.id, type: c.type, code: c.ta.value }))));
      if (edits) { await nb.applyEdits(edits, { run: false }); o.back(); }
      return true;
    };
    // (this page's own, the last typed: whatever an older copy in the tab has)
    const own = unstored(k);
    if (own !== null) { if (await put(own)) { noRoom.delete(k); owed = false; keep(); } return; }
    // (an earlier text: a closed page's still, till it's answered; what is typed meanwhile is apart from it)
    const tab = inTab(k, "notebook") ? tabText(k) : null, drop = tab?.old ? leaveTab(k) : null, alone = drop && { text: tab!.text, old: true, drop };
    const left = alone ?? (inTab(k, "notebook") ? null : await leftFor(k, "text"));
    if (left?.old) {
      owed = false; // (it's apart by now, and stays kept till it's answered)
      if (!on || !o.shown()) return;
      o.ask((asking = askBar(o.name(), (yes) => void (async () => { if (!yes || await put(left.text)) left.drop(); })().catch((e) => console.warn("typed text:", e)))));
      return;
    }
    if (nb.readOnly) await canWrite();
    if (!on || !o.shown()) return;
    const its = takeTab(k, "notebook") ?? await takeLeft(k, "notebook");
    if (!its || await put(its.text)) { owed = false; if (its) keep(); }
  })().catch((e) => console.warn("typed text:", e));
  // (let go of only as the notebook saved has it, as it was last seen or as its last save left it: the text from before, if that
  //  isn't put back yet, else the last one typed here. Else it stays, for the next time the notebook is opened)
  const isSaved = () => {
    const text = owed ? unstored(k) ?? tabText(k)?.text : last?.text, had = sent.at(-1) ?? (o.shown() ? nb.savedCells : seen);
    if (text === undefined) return !owed;
    try { return !!had && backIn(JSON.parse(text), only(had)) === null; } catch { return false; }
  };
  const end = (drop: boolean) => { if (on && drop && isSaved()) { keepFile(k, null); noRoom.delete(k); } on = false; asking?.remove(); for (const f of offs.splice(0)) f(); };
  return { ref: o.ref, end, wait() { const v = owed ? null : typed(); if (v) { laid.set(k, v.text); keepFile(k, v, keepInTab(k, v)); flush(); const of = ownerOf(k); if (of && tabText(k)?.text !== v.text) noRoom.set(k, { text: v.text, of, alone: !isKept(k), name: o.name() }); else noRoom.delete(k); } end(!v); }, drafts: () => (on ? draftsOf(k) : []), again: keep };
}
