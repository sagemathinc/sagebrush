// The Agents page's next UI: bookmarks of files, notebooks and whiteboards, and of a notebook's cells: the icon in the head of
// the pane that shows one, what is kept of it (its name, its first lines, where it is), whether it's still there, and
// opening it. It's kept by its address (web/workspace/address.ts: `lite:~/notes.md`), so one bookmark is of one file
// whichever chat it was opened beside; a file renamed or moved in Sagebrush takes its bookmark along.
//   - A cell's is `cell:<its id>` and the notebook's address: it's found by its id, wherever it is in the notebook by then, and
//     by nothing else. In a notebook that keeps no ids (before nbformat 4.5) each opening makes new ones: only for one of
//     those its place is kept (`nth`), and it's found by its first words, the nearest to that place of those that have them.
//     Bookmarked while its computer is away, which of the two it is isn't known (`unsure`): it's found by its id alone, and
//     the file is asked as soon as it can be read.
//   - One whose address another file has now is `old:…` and that address: its words are kept, and it opens nothing.
//   - This browser's own files are another's `browser:/…` too: unless they are the person's My files, the same in all of
//     their browsers, the address has which browser it is before it.
import type { Artifact } from "../../workspace/agent-chat/events";
import { addressOf, BROWSER_PLACE, resolve, tryParse } from "../../workspace/address";
import { locations, onLocations, type FileLocation } from "../../workspace/locations";
import type { Mark, Now } from "../bookmarks/view";
import { firstLines, OLD, type Thing } from "../global/marks";
import { openAddress } from "./addresses";
import { markButton, marksChanged } from "./bookmark-button";
import { globalNow, onMarks } from "./global";
import { hooks } from "./hooks";
import { hereName, onMyFiles } from "./my-files";
import { fileOf, shownHost } from "./pane";
import { PROJECT_TAG } from "../project-names";
import { fileMode } from "./home";
import { current } from "./session";
import { hostAgents, hosts } from "./state";
import { toast } from "./dom";
import { uiNext } from "./ui-flag";

const KINDS = new Set(["file", "board", "cell"]), CELL = /^cell:([A-Za-z0-9_-]{1,64}) (.*)$/s, OWN = /^in-([A-Za-z0-9_-]{4,64})\/(.*)$/s;
export const isFile = (m: Pick<Thing, "kind">) => KINDS.has(m.kind);
/** An address as it's kept; null: not known yet which browser this is. */
function kept(text: string): string | null {
  if (!text.startsWith(`${BROWSER_PLACE}:`) || hereName() === "My files") return text;
  const me = globalNow()?.copy.me;
  return me ? `in-${me}/${text}` : null;
}
/** The address here of one that's kept, a cell's notebook's; null: another browser's own file. */
function here(of: string): string | null {
  const now = of.replace(OLD, ""), to = CELL.exec(now)?.[2] ?? now, m = OWN.exec(to);
  return !m ? to : m[1] === globalNow()?.copy.me ? m[2] : null;
}
const locOf = (place: string | undefined) => locations().find((l) => l.id === (place ?? "browser"));
const isBoard = (path: string) => /\.board\.json$/i.test(path);
/** Where a file is kept, by its place and path. */
export function fileTo(place: string | undefined, path: string): string | null {
  const loc = locOf(place), text = loc && addressOf(loc, path);
  return text ? kept(text) : null;
}
const folderOf = (loc: FileLocation, path: string) => { const t = addressOf(loc, path.slice(0, path.lastIndexOf("/")) || "/") ?? loc.label; return loc.kind === "browser" ? `${hereName()}${path.lastIndexOf("/") > 0 ? ` · ${path.slice(1, path.lastIndexOf("/"))}` : ""}` : t; };
/** What a whiteboard says, from its file: its headings and texts, in their order. */
function boardWords(json: string): string {
  const out: string[] = [];
  let n = 0;
  const walk = (x: unknown) => {
    if (n > 600 || !x || typeof x !== "object") return;
    for (const [k, v] of Object.entries(x)) if (typeof v === "string") { if (/^(title|heading|text|label)$/.test(k) && v.trim()) { out.push(v.trim()); n += v.length; } } else walk(v);
  };
  try { walk(JSON.parse(json)); } catch {}
  return out.join("\n");
}
/** What is kept of the file at `path` of a place, with its text where it's shown. */
export function fileThing(place: string | undefined, path: string, text = ""): Thing | null {
  const loc = locOf(place), to = fileTo(place, path);
  if (!loc || !to) return null;
  const board = isBoard(path), lines = board ? boardWords(text) : text;
  const t = fileMode ? null : current(), project = !t ? undefined : (hostAgents?.agentIn(t.id)?.tags.find((x) => PROJECT_TAG.test(x)) ?? t.project);
  return { kind: board ? "board" : "file", to, title: path.split("/").pop() || path, where: folderOf(loc, path), ...(lines.trim() ? { lines } : {}), ...(project && PROJECT_TAG.test(project) ? { project } : {}) };
}
/** The icon of the file a pane shows, in its head; null: it's no file with an address. */
export function fileMark(a: Artifact): HTMLButtonElement | null {
  if (!uiNext() || !a.path) return null;
  const path = a.path, loc = locOf(a.location);
  // (a place that isn't connected as the head is drawn: its address is the same once it is)
  if (loc && !addressOf(loc, path)) return null;
  const b = markButton({ key: () => fileTo(a.location, path), thing: () => fileThing(a.location, path, shownHost()?.copy() ?? "") });
  b.id = "mark-file";
  return b;
}

// ---- a notebook's cell
/** (the notebook's own: web/notebook/notebook.js) */
type Cell = { id: string; el: HTMLElement; type: string; ta: HTMLTextAreaElement; out: HTMLElement };
const notebookOf = (cell: Cell) => { for (const [k, h] of hosts) if (h.el.contains(cell.el)) return fileOf(k); return null; };
const PIC_W = 208, PIC_H = 124, PIC_MAX = 8 * 1024;
/** A small picture of a cell's plot, where this page may read it (a host's outputs are drawn where it can't). */
function picOf(cell: Cell): string | undefined {
  for (const x of cell.out.querySelectorAll<HTMLImageElement | HTMLCanvasElement>("img, canvas")) {
    const [w, h] = x instanceof HTMLImageElement ? [x.naturalWidth, x.naturalHeight] : [x.width, x.height];
    if (w < 60 || h < 40) continue;
    const c = document.createElement("canvas"), by = Math.min(PIC_W / w, PIC_H / h, 1);
    c.width = Math.round(w * by); c.height = Math.round(h * by);
    try {
      c.getContext("2d")!.drawImage(x, 0, 0, c.width, c.height);
      for (const q of [0.8, 0.5]) { const s = c.toDataURL("image/webp", q); if (s.length <= PIC_MAX && s.startsWith("data:image/")) return s; }
    } catch {}
  }
}
let soon = 0;
type CellEl = HTMLElement & { cell?: Cell };
/** Each cell's first words, read once, as they're first asked for. */
const wordsOf = (cells: Cell[]) => { let l: string[] | undefined; return () => (l ??= cells.map((c) => firstLines(c.ta.value))); };
/** Of the unsure ones whose file could be read since, by address: whether it keeps ids. */
const learned = new Map<string, boolean>(), asking = new Map<string, Promise<boolean | null>>();
const byWords = (m: Pick<Mark, "to" | "nth" | "unsure">) => m.nth !== undefined && (!m.unsure || learned.get(m.to) === false);
/** The file of one, where its place is known here now. */
function fileAt(m: Pick<Mark, "to">): ReturnType<typeof resolve> | null {
  try { const a = tryParse(here(m.to) ?? ""); return a && resolve(a); } catch { return null; }
}
/** Ask the file of an unsure one, and keep what it says with the bookmark; null: it can't be read now. */
function learn(m: Pick<Mark, "to">): Promise<boolean | null> {
  const had = learned.get(m.to);
  if (had !== undefined) return Promise.resolve(had);
  let p = asking.get(m.to);
  if (!p) {
    asking.set(m.to, p = (async () => {
      const r = fileAt(m), ids = r && (await keepsIds(r.loc.id, r.path));
      if (ids === null) return null;
      learned.set(m.to, ids);
      await globalNow()?.marks.sure(m.to, ids);
      marksChanged();
      return ids;
    })().finally(() => asking.delete(m.to)));
  }
  return p;
}
/** …of all whose place is here now, each once for as long as it is: also with none of its notebook's cells in view. */
const asked = new Set<string>();
function learnAll() {
  for (const m of globalNow()?.marks.all() ?? []) {
    if (!m.unsure || OLD.test(m.to) || learned.has(m.to)) continue;
    const r = fileAt(m);
    if (r?.loc.status() !== "online") { asked.delete(m.to); continue; }
    if (asked.has(m.to)) continue;
    asked.add(m.to);
    void learn(m);
  }
}
/** What the person has made of the words of one that's known by them, typing in its cell here: it's still that cell. */
const typed = new Map<string, string>();
/** Whether a cell with those words may be the one. */
function fits(m: Pick<Mark, "to" | "lines">, words: string): boolean {
  const first = (m.lines ?? "").split("\n")[0];
  return words === typed.get(m.to) || words === m.lines || (first.length >= 8 && words.split("\n")[0] === first);
}
/** Those of the cells whose words fit, the best first: what was typed here, then all its words, then its first line; of
 *  each the nearest to its place. */
function wordy(m: Pick<Mark, "to" | "lines" | "nth">, cells: Cell[], words: () => string[]): Cell[] {
  if (!m.lines) return [];
  const rank = (w: string) => (w === typed.get(m.to) ? 0 : w === m.lines ? 1 : 2), far = (i: number) => Math.abs(i - (m.nth ?? 0));
  return cells.map((c, i) => ({ c, i, w: words()[i] })).filter(({ w }) => fits(m, w)).sort((a, b) => rank(a.w) - rank(b.w) || far(a.i) - far(b.i)).map(({ c }) => c);
}
/** Which of a notebook's cells a bookmark's icon is on: the one with its id, else by its words and place. */
const cellOf = (m: Pick<Mark, "to" | "lines" | "nth" | "unsure">, cells: Cell[], words: () => string[]): Cell | undefined => cells.find((c) => c.id === CELL.exec(m.to)?.[1]) ?? (byWords(m) ? wordy(m, cells, words)[0] : undefined);
const cellsOf = (cell: Cell): Cell[] => [...(cell.el.parentElement?.querySelectorAll<CellEl>(".cell") ?? [])].flatMap((e) => e.cell ?? []);
/** The bookmarks of a notebook's cells that are known by their words, by the cell each is of. Worked out once for all its
 *  icons, which are drawn together. */
let found: Map<Element, Map<Cell, string>> | null = null;
function foundIn(cell: Cell, at: string): Map<Cell, string> {
  const nb = cell.el.parentElement;
  if (!found) { found = new Map(); queueMicrotask(() => { found = null; }); }
  let m = nb && found.get(nb);
  if (m) return m;
  m = new Map();
  const l = (globalNow()?.marks.all() ?? []).filter((x) => x.kind === "cell" && CELL.exec(x.to)?.[2] === at && x.lines && x.nth !== undefined);
  for (const x of l) if (x.unsure && !learned.has(x.to)) void learn(x);
  if (l.length) { const all = cellsOf(cell), words = wordsOf(all); for (const x of l) { const c = cellOf(x, all, words); if (c && !m.has(c)) m.set(c, x.to); } }
  if (nb) found.set(nb, m);
  return m;
}
/** A notebook as its file has it; null: it can't be read now. */
async function readNotebook(place: string | undefined, path: string): Promise<{ nbformat?: unknown; nbformat_minor?: unknown; cells?: unknown } | null> {
  const loc = locOf(place);
  try {
    const r = loc && (await loc.read(path, { signal: AbortSignal.timeout(8000) }));
    if (!r) return null;
    const nb = JSON.parse(new TextDecoder().decode(r.bytes));
    return nb && typeof nb === "object" ? nb : null;
  } catch { return null; }
}
/** Whether a notebook's file keeps its cells' ids (nbformat 4.5 and later); null: it can't be read now. */
async function keepsIds(place: string | undefined, path: string): Promise<boolean | null> {
  const nb = await readNotebook(place, path);
  return nb && (Number(nb.nbformat) > 4 || (Number(nb.nbformat) === 4 && Number(nb.nbformat_minor) >= 5));
}
/** Whether the notebook of a cell's bookmark has nothing in it but an empty cell, which isn't that one. */
async function onlyEmpty(m: Pick<Mark, "to">): Promise<boolean> {
  const at = fileAt(m), nb = at && (await readNotebook(at.loc.id, at.path)), l = nb && nb.cells;
  return Array.isArray(l) && l.length < 2 && l.every((c) => !String(Array.isArray(c?.source) ? c.source.join("") : c?.source ?? "") && c?.id !== CELL.exec(m.to)?.[1]);
}
/** The icon in a cell's toolbar. */
export function cellMark(cell: Cell): HTMLButtonElement | null {
  if (!uiNext()) return null;
  /** its address: the one it's bookmarked under, if it is */
  const to = () => {
    const f = notebookOf(cell), at = f && fileTo(f.place, f.path);
    if (!at) return null;
    const own = `cell:${cell.id} ${at}`, p = globalNow()?.marks;
    return !p || p.has(own) ? own : foundIn(cell, at).get(cell) ?? own;
  };
  const b = markButton({
    key: to,
    thing() {
      const f = notebookOf(cell), t = f && fileThing(f.place, f.path), at = to();
      return t && at ? { ...t, kind: "cell", to: at, lines: cell.ta.value, nth: Math.max(0, cellsOf(cell).indexOf(cell)), pic: picOf(cell) } : null;
    },
    async last(t) { const f = notebookOf(cell), ids = f && (await keepsIds(f.place, f.path)); for (const l of [learned, asked, typed]) l.delete(t.to); return ids === null ? { ...t, unsure: true } : ids ? { ...t, nth: undefined } : t; },
  }, "mark-cell");
  // (typed in: the bookmark that is known by this cell's words goes by the new ones, also before they're saved. Only what is
  //  typed: a cell whose words were changed elsewhere may be another one)
  let at: string | null = null, its = false;
  cell.el.addEventListener("focusin", () => { at = to(); });
  cell.el.addEventListener("beforeinput", () => {
    const k = (at ??= to()), p = globalNow()?.marks, m = k && p?.has(k) ? p.all().find((x) => x.to === k) : undefined;
    its = m?.nth !== undefined && fits(m, firstLines(cell.ta.value));
  }, true);
  cell.el.addEventListener("input", () => { if (its && at) typed.set(at, firstLines(cell.ta.value)); });
  // (made before the notebook is in the page: which file it's of is known then)
  if (!soon) soon = window.setTimeout(() => { soon = 0; marksChanged(); }, 50);
  return b;
}
/** The cell shown, once its notebook is, and marked for a moment. */
async function toCell(m: Mark) {
  const cells = () => [...(shownHost()?.el.querySelectorAll<CellEl>(".cell") ?? [])];
  let done = false;
  const stop = () => { done = true; }, TYPES = ["pointerdown", "wheel", "keydown"];
  for (const t of TYPES) addEventListener(t, stop, { capture: true, passive: true, once: true });
  let marked: HTMLElement | null = null, since = 0, none = 0, empty = false, only = false, lost = false;
  // (whether its file has the cells' ids now: asked anew each time, as one from before there were ids gets them when
  //  Sagebrush saves it. undefined: not known yet; null: it can't be read)
  const own = CELL.exec(m.to)?.[1];
  let ids: boolean | null | undefined = m.nth === undefined && !m.unsure ? true : undefined;
  if (ids === undefined) void (async () => { const news = m.unsure && !learned.has(m.to), r = news ? await learn(m) : null, f = fileAt(m); ids = news ? r : f && (await keepsIds(f.loc.id, f.path)); })();
  /** With ids in the file, the cell that has its id, whatever its words are now; one from before there were, if none has it, by
   *  its words. Without, an id is only a place: its words say which it is. If that isn't known, no guess between several. */
  const find = (cells: Cell[]): Cell | undefined => {
    const its = cells.find((c) => c.id === own);
    if (its && (ids || fits(m, firstLines(its.ta.value)))) return its;
    if (ids === undefined || !byWords(m)) return undefined;
    const l = wordy(m, cells, wordsOf(cells));
    return ids === null && l.length > 1 ? undefined : l[0];
  };
  for (const t0 = Date.now(); !done && Date.now() - t0 < 20_000 && !(since && !lost && Date.now() - since > 2200); await new Promise((r) => setTimeout(r, 60))) {
    const l = cells(), its = find(l.flatMap((e) => e.cell ?? [])), at = its && l.find((e) => e.cell === its);
    if (at) {
      if (!since || lost) since = Date.now();
      none = 0; lost = false;
      // (kept in view for a moment: the notebook goes back to where it was last left, and what's above it is still drawn)
      const r = at.getBoundingClientRect(), box = shownHost()!.el.getBoundingClientRect();
      if (r.top < box.top || (r.bottom > box.bottom && r.top > box.top + 60)) at.scrollIntoView({ block: r.height < box.height * 0.8 ? "center" : "start" });
      if (at !== marked) { marked?.classList.remove("msg-here"); (marked = at).classList.add("msg-here"); at.focus({ preventScroll: true }); }
      continue;
    }
    // (one empty cell is what a notebook still to be read shows too: its file, asked at once, says whether that's all)
    if (l.length === 1 && !l[0].cell?.ta.value && !empty) { empty = true; void onlyEmpty(m).then((is) => { if (is) { only = true; none ||= Date.now(); } }); }
    // (which it is can't be told before its file has answered: the time until it's none begins then. Also for one shown
    //  already by its words, which are others now)
    if (ids === undefined && !only) { lost = !!since; continue; }
    // (all its cells are drawn at once: none that fits a while after is none; nor one that goes as the notebook, shown
    //  as it was last seen here, is read again)
    if (l.length > 1 || l[0]?.cell?.ta.value) none ||= Date.now();
    const fresh = !since || lost;
    if (none && Date.now() - none > (fresh ? 2000 : 600)) { toast(ids === null && fresh && !only ? "That cell can't be found until its notebook can be read again." : "That cell isn't in the notebook any more.", 5000); break; }
  }
  marked?.classList.remove("msg-here");
  for (const t of TYPES) removeEventListener(t, stop, true);
}

// ---- what is known of one now
/** The files looked for and not found, by address: asked as the bookmarks are opened. */
let missing = new Set<string>();
/** Look for them, where their place can say. True: something is known that wasn't. */
export async function lookFor(ms: Mark[]): Promise<boolean> {
  const by = new Map<FileLocation, { to: string; path: string }[]>(), next = new Set<string>();
  for (const m of ms) {
    const a = isFile(m) && !OLD.test(m.to) ? tryParse(here(m.to) ?? "") : null;
    try { const r = a && resolve(a); if (r && r.loc.status() === "online") by.set(r.loc, [...(by.get(r.loc) ?? []), { to: m.to, path: r.path }]); } catch {}
  }
  await Promise.all([...by].map(async ([loc, xs]) => {
    // (so many at a time: a place's answer is one message)
    for (let i = 0; i < xs.length; i += 100) {
      const some = xs.slice(i, i + 100), v = await loc.versions(some.map((x) => x.path)).catch(() => null);
      if (v?.length === some.length) some.forEach((x, k) => { if ("missing" in v[k]) next.add(x.to); });
    }
  }));
  const news = next.size !== missing.size || [...next].some((x) => !missing.has(x));
  missing = next;
  return news;
}
export function fileNow(m: Mark): Now {
  if (OLD.test(m.to)) return { gone: "it isn't there any more", why: "That file isn't there any more: another file has its name now. What it said when you bookmarked it stays here until you remove the bookmark." };
  const at = here(m.to), words = "What it said when you bookmarked it stays here until you remove the bookmark.";
  if (at === null) return globalNow() ? { gone: "in another browser", why: "That file is in the browser it was made in, and isn't here." } : {};
  const a = tryParse(at);
  let r: ReturnType<typeof resolve> | null = null;
  try { r = a && resolve(a); } catch {}
  if (!r) { const name = a?.place ?? "Its place"; return { gone: `${name} isn't connected here`, why: `That file is on ${name}, which this browser isn't connected to. ${words}` }; }
  if (missing.has(m.to)) return { gone: "it isn't there any more", why: `${r.shown} isn't there any more: it was deleted, or renamed outside Sagebrush. ${words}` };
  return r.loc.status() === "online" ? {} : { off: `${r.loc.label} is ${r.loc.status() === "locked" ? "locked" : "off"}` };
}
export function openFile(m: Mark) {
  const at = here(m.to);
  if (at !== null) void openAddress(at).then(() => { if (CELL.test(m.to)) void toCell(m); });
}

if (typeof window !== "undefined" && uiNext()) {
  // (a file or a folder renamed or moved here: the bookmarks of it, and of what's in it, go along)
  hooks.fileMoved.push((from, to) => {
    const p = globalNow();
    for (const m of p?.marks.all() ?? []) {
      const at = isFile(m) && !OLD.test(m.to) ? tryParse(here(m.to) ?? "") : null;
      let r: ReturnType<typeof resolve> | null = null;
      try { r = at && resolve(at); } catch {}
      if (!r || r.loc.id !== from.place || !(r.path === from.path || r.path.startsWith(from.path + "/"))) continue;
      const path = to.path + r.path.slice(from.path.length), next = fileThing(to.place, path);
      const cell = CELL.exec(m.to)?.[1], now = next && (cell ? `cell:${cell} ${next.to}` : next.to);
      if (next && now && now !== m.to) void p!.marks.move(m.to, { ...m, kind: cell ? m.kind : next.kind, to: now, title: next.title, where: next.where }).then(marksChanged);
    }
  });
  onMyFiles(marksChanged);
  // (a place is here again, or a bookmark came from another browser: the unsure ones' files are asked)
  const seen = new Map<FileLocation, () => void>();
  const watch = () => {
    const now = new Set(locations());
    for (const [l, off] of seen) if (!now.has(l)) { off(); seen.delete(l); }
    for (const l of now) if (!seen.has(l)) seen.set(l, l.onChange(learnAll));
    learnAll();
  };
  onLocations(watch);
  watch();
  onMarks.add(learnAll);
}
