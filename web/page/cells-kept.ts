// What is typed in a notebook of this browser and isn't saved yet (a save comes half a second after the last key, and can't
// end once its page is gone): its cells' texts, kept by the one keeper of typed text (agents/page/kept-files.ts, its rules on
// whose it is, how long and how much) and put back when the notebook is opened again, on its own page or beside a chat.
// Cell by cell, as the notebook itself takes in a change made elsewhere: a cell the store still has as it was gets the text;
// one changed or removed there since keeps what it has, and the text typed is put in a cell of its own beside it.
// One that isn't the last text typed (that didn't fit) is never put in by itself: it's offered, and stays kept till that is
// answered.
// A cell deleted here, or merged into the one above, goes again if it's still there as it was, and has no pictures (they aren't kept).
// Only text, and a cell's kind (Markdown, code): a cell moved just before the page went is where it was, and what a run gave is not kept here.
import { type DraftRef, type LeftText, draftsOf, flush, inTab, keepFile, keepInTab, leaveTab, leftFor, mayBeLeft, settling, tabText, takeLeft, takeTab } from "../agents/page/kept-files";
import type { Kept } from "../agents/page/location-file";
import { typedOf, typedMade } from "./typed-kept";
import { FILE_KEPT_PREFIX, UNSAVED_PREFIX } from "../workspace/hostlink/sign-out";

type Cell = { id: string; type?: string; code: string };
type Typed = { cells: Cell[]; /** as last saved */ was: Cell[]; /** what saves on their way as the page went have of them, where that's another text: a cell of each */ sent?: Cell[]; /** cells deleted here, whose going isn't saved: their ids */ gone?: string[]; /** the notebook's path, where it was typed in as one of this browser's files, open then */ file?: string };
/** the notebook component's part used here (notebook/notebook.js) */
type Nb = {
  cells(): { id: string; type: string; ta: { value: string }; attachments?: object | null }[];
  /** as its store has them, as far as this page knows; null: not known */
  readonly savedCells: Cell[] | null;
  readonly readOnly?: boolean;
  on(e: string, f: (...a: any[]) => void): () => void;
  applyEdits(c: { set?: Cell[]; insert?: { id?: string; type?: string; code: string; after: string | null }[]; remove?: string[] }, o: { run: false }): Promise<unknown>;
};
const only = (l: { id: string; type?: string; code?: string }[]): Cell[] => l.map((c) => ({ id: c.id, ...(c.type && c.type !== "code" ? { type: c.type } : {}), code: c.code ?? "" }));
const byId = (l: Cell[] = []) => new Map(l.map((c) => [c.id, c]));
const eq = (a?: Cell, b?: Cell) => !!a && !!b && a.code === b.code && (a.type ?? "code") === (b.type ?? "code");

/** What to do so that a notebook with the cells `now` has the texts of `t`: null, nothing (it has them all). Pure. */
export function backIn(t: Typed, now: Cell[]): { set: Cell[]; insert: { type?: string; code: string; after: string | null; id?: string }[]; remove?: string[] } | null {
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
  // (one changed there since stays)
  const remove = (t.gone ?? []).filter((id) => eq(here.get(id), was.get(id)));
  return set.length || insert.length || remove.length ? { set, insert, ...(remove.length ? { remove } : {}) } : null;
}

const typedIn = (text: string): (Typed & { file: string }) | null => { try { const t = JSON.parse(text); return Array.isArray(t?.cells) && Array.isArray(t.was) && typeof t.file === "string" ? t : null; } catch { return null; } };
/** The notebooks among this browser's files with cells typed and not saved that a page keeps: each one's `ref`. (Not one typed in
 *  while the files were closed: that's asked about, page/typed-kept.ts.) */
export function keptNotebooks(): string[] {
  const at = (s: Storage, prefix: string) => Object.keys(s).filter((k) => k.startsWith(prefix)).flatMap((k) => { try { const [place, path] = JSON.parse(k.slice(prefix.length)); return place === "browser" && path.startsWith("notebook:") && typedIn(JSON.parse(s.getItem(k)!).text) ? [path.slice("notebook:".length)] : []; } catch { return []; } });
  return [...new Set([...at(localStorage, FILE_KEPT_PREFIX), ...at(sessionStorage, UNSAVED_PREFIX)])];
}
/** The cells typed in the notebook `ref`, which isn't here any more, each given to `make` with the path it had and an id of its
 *  own: this account's only, those no open page has, the tab's own first. Each is let go of once `make` has resolved; one that
 *  couldn't be made stays kept. `cells`: the notebook's as it was last stored ([]: not known, and then only what was typed). */
export async function keptApart<C extends Cell>(ref: string, cells: C[], make: (cells: (C | Cell)[], path: string, id: string) => Promise<unknown>) {
  const k = UNSAVED_PREFIX + JSON.stringify(["browser", `notebook:${ref}`]);
  await settling();
  for (let its; (its = takeTab(k, "notebook") ?? await takeLeft(k, "notebook")); ) {
    const t = typedIn(its.text);
    // (one that can't be read, or isn't known to be of these files, stays kept)
    if (!t) return;
    const edits = backIn(t, cells), [d] = draftsOf(k), pictures = new Set(cells.filter((c) => Object.keys((c as { attachments?: object | null }).attachments ?? {}).length).map((c) => c.id));
    // (only a cell deleted: no words to keep)
    if (edits && (edits.set.length || edits.insert.length)) await make(edited(cells, { ...edits, remove: its.old ? [] : (edits.remove ?? []).filter((id) => !pictures.has(id)) }), t.file, `${d.id}-${d.at}`);
    keepFile(k, null);
    // (let go of by now, or it would be taken again)
    if (inTab(k, "notebook")) return;
  }
}
/** `cells` with `e` made in them: a cell that has another text now is without its results. Pure. */
export function edited<C extends Cell>(cells: C[], e: NonNullable<ReturnType<typeof backIn>>): (C | Cell)[] {
  const set = byId(e.set), out: (C | Cell)[] = cells.filter((c) => !e.remove?.includes(c.id)).map((c) => { const s = set.get(c.id); if (!s) return c; const { outputs: _, ...rest } = c as C & { outputs?: unknown }; return { ...rest, ...s } as C; });
  for (const { after, ...c } of e.insert) {
    const id = c.id && !out.some((x) => x.id === c.id) ? c.id : crypto.randomUUID().slice(0, 8), i = after === null ? -1 : out.findIndex((x) => x.id === after);
    out.splice(after !== null && i < 0 ? out.length : i + 1, 0, { ...c, id });
  }
  return out;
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
 *  person, and puts back what a page gone before this one left of it. `end(true)`: nothing of it is kept any more; `wait()`: over, and what isn't
 *  saved is for the notebook's next view, in this page or a later one. `drafts()`: the page goes and its text is kept for a notebook of its
 *  own too (typed-kept.ts): what is kept here of it, to be let go of once that notebook is stored; `again()`: that was taken back. */
export function keepCells(nb: Nb, o: { ref: string; name: () => string; /** its path, where it's one of this browser's files, and they're open */ file?: () => string; shown: () => boolean; back: () => void; /** shows askBar's */ ask: (bar: HTMLElement) => void }): { ref: string; end: (drop: boolean) => void; wait: () => void; drafts: () => DraftRef[]; again: () => void } {
  const k = UNSAVED_PREFIX + JSON.stringify(["browser", `notebook:${o.ref}`]);
  let on = true, sent: Cell[][] = [], last: Kept | null = null, asking: HTMLElement | null = null;
  // (the cells this page has shown: one that another tab has just added isn't one deleted here)
  const had = new Set<string>(), see = () => { if (o.shown()) for (const c of nb.cells()) had.add(c.id); };
  see();
  const typed = (): Kept | null => {
    if (!on) return null;
    // (left for another notebook: as it was then, till the saves made as it was left are done)
    if (!o.shown()) return last;
    return (last = differs());
  };
  const differs = (): Kept | null => {
    const was = nb.savedCells, cells = only(nb.cells().map((c) => ({ id: c.id, type: c.type, code: c.ta.value })));
    // (a save on its way that has another text of a cell than it has now may land once the page is gone)
    const now = byId(cells), out: Cell[] = [];
    for (const l of sent) for (const c of l) if (now.has(c.id) && !eq(c, now.get(c.id)) && !out.some((x) => x.id === c.id && eq(x, c))) out.push(c);
    const gone = (was ?? []).filter((c) => had.has(c.id) && !now.has(c.id)).map((c) => c.id);
    if (!was || (!out.length && !backIn({ cells, was, gone }, was))) return null;
    // (only what differs, and where it is: a long notebook's other cells by their ids)
    const w = byId(was), same = new Set(cells.filter((c) => eq(w.get(c.id), c) && !out.some((x) => x.id === c.id)).map((c) => c.id));
    const few = (l: Cell[]) => l.map((c) => (same.has(c.id) ? { id: c.id, code: "" } : c));
    const t: Typed = { cells: few(cells), was: few(only(was)), ...(out.length ? { sent: out } : {}), ...(gone.length ? { gone } : {}), ...(o.file ? { file: o.file() } : {}) };
    return { text: JSON.stringify(t), base: null, as: "notebook" as const, name: o.name() };
  };
  const keep = () => { see(); if (on && o.shown()) keepFile(k, typed); };
  // (`more`: a later save than the one that's answered is on its way, or due; what the notebook has saved says which it was: the
  //  first that is like it, for one like it may come again after another text, undone, and that one may land yet)
  const answered = (more?: boolean) => { const was = only(nb.savedCells ?? []), n = more ? sent.findIndex((l) => l.length === was.length && l.every((c, i) => c.id === was[i].id && eq(c, was[i]))) : sent.length - 1; sent = sent.slice(n + 1); };
  const offs = [
    nb.on("remote", see),
    nb.on("dirty", keep),
    nb.on("change", (doc: { cells?: Cell[] }) => { if (on && o.shown()) { sent.push(only(doc.cells ?? [])); last = differs(); keep(); } }),
    nb.on("saved", (t: unknown, of?: { left?: boolean; more?: boolean }) => { if (!of?.left && on && o.shown()) { if (!/^not saved/.test(String(t))) answered(of?.more); keep(); } }),
  ];
  void (async () => {
    await settling();
    if (!on || (!mayBeLeft(k) && !inTab(k, "notebook"))) return;
    // (it's to be a notebook of its own, so it isn't put back here too; kept here till that's stored, for if this tab is closed first)
    if (typedOf(k)) { await typedMade; if (!on || typedOf(k) || (!mayBeLeft(k) && !inTab(k, "notebook"))) return; }
    // (shown before it can be written, or while another tab writes it: once it can)
    await new Promise<void>((ok) => { const look = () => { if (!nb.readOnly) ok(); }; offs.push(nb.on("readonly", look)); look(); });
    if (!on || !o.shown()) return;
    const put = async (text: string, earlier = false) => {
      let t: Typed | null = null;
      try { t = JSON.parse(text); } catch {}
      if (!on || !o.shown() || !Array.isArray(t?.cells) || !Array.isArray(t.was)) return false;
      const edits = backIn(t, only(nb.cells().map((c) => ({ id: c.id, type: c.type, code: c.ta.value }))));
      const pictures = new Set(nb.cells().filter((c) => Object.keys(c.attachments ?? {}).length).map((c) => c.id));
      if (edits) {
        await nb.applyEdits({ ...edits, remove: earlier ? [] : (edits.remove ?? []).filter((id) => !pictures.has(id)) }, { run: false });
        if (edits.set.length || edits.insert.length) o.back();
      }
      return true;
    };
    // (an earlier text: a closed page's still, till it's answered; what is typed meanwhile is apart from it)
    const tab = inTab(k, "notebook") ? tabText(k) : null, drop = tab?.old ? leaveTab(k) : null, alone = drop && { text: tab!.text, old: true, drop };
    const left = alone ?? (inTab(k, "notebook") ? null : await leftFor(k, "text"));
    const offer = (left: LeftText | { text: string; drop: () => void }) => {
      if (!on || !o.shown()) return;
      o.ask((asking = askBar(o.name(), (yes) => void (async () => { if (!yes || await put(left.text, true)) left.drop(); })().catch((e) => console.warn("typed text:", e)))));
    };
    if (left?.old) return offer(left);
    const its = takeTab(k, "notebook") ?? await takeLeft(k, "notebook", true);
    if (its) { if (await put(its.text)) keep(); return; }
    // (an earlier one whose page took longer to end)
    const late = await leftFor(k, "text");
    if (late?.old) offer(late);
  })().catch((e) => console.warn("typed text:", e));
  const end = (drop: boolean) => { if (on && drop) keepFile(k, null); on = false; asking?.remove(); for (const f of offs.splice(0)) f(); };
  return { ref: o.ref, end, wait() { const v = typed(); if (v) { keepFile(k, v, keepInTab(k, v)); flush(); } end(!v); }, drafts: () => (on ? draftsOf(k) : []), again: keep };
}
