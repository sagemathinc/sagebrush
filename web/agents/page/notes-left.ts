// What was typed in an open note of a whiteboard and is kept in this browser as a text of its own, beside the whiteboard's: put
// into the whiteboard as the page is opened. (A note's text goes into its whiteboard as it is typed, half a second after the last
// key; such a record is left by a page that kept it apart till the note was closed.)
// - A record is a list of notes, each {id, page, node: the note as it was opened, was, now: the fields typed in}, kept by the
//   keeper of typed text (kept-files.ts: how long, and which page's it is) under "board:local:REF" for a whiteboard of this
//   browser's, or under its path and "/a whiteboard's note" for a file.
// - A field that is still as it was when the note was opened gets what was typed in it. Changed since, it stays as it is, and what
//   was typed is in a new note beside it; code is text there, so nothing more runs. A note that's gone is there again.
// - Only what was typed by the account these files are now: a record that is another's, or doesn't say whose it is, stays, and
//   nothing is said of it. (One of a computer's file is that computer's, as every text kept of its files.)
// - It's let go of once the whiteboard with it is stored; where that can't be (it's gone, or can't be read or written), it stays.
import type { Entry, Workspace } from "../../workspace/api";
import { isBoard } from "../../board/doc";
import { nameOf } from "../../workspace/paths";
import { FILE_KEPT_PREFIX, UNSAVED_PREFIX } from "../../workspace/hostlink/sign-out";
import { locations, onLocations } from "../../workspace/locations";
import { filesBound } from "../../workspace/signed-in";
import { keepFile, settling, takeLeft, takeTab } from "./kept-files";
import type { toastKept } from "./dom";

type Rec = Record<string, any>;
/** A note typed in: see above. */
type Typed = { id: string; page: { at: number; id?: string }; node: Rec; was: Rec; now: Rec };
const OWN = "browser", BOARD = "board:local:", NOTE = "/a whiteboard's note";
const TEXTS = ["title", "text", "code", "detail"], FIELDS = [...TEXTS, "color", "hideCode", "ref"];
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The notes in a kept text: only what is one. */
export function readTyped(text: string): Typed[] {
  let l: unknown;
  try { l = JSON.parse(text); } catch { return []; }
  const some = (o: any): Rec => Object.fromEntries(FIELDS.filter((k) => o && typeof o === "object" && Object.hasOwn(o, k) && (o[k] === null || typeof o[k] === (k === "hideCode" ? "boolean" : "string"))).map((k) => [k, o[k]]));
  return (Array.isArray(l) ? l : []).flatMap((t: any) => {
    const now = some(t?.now);
    if (typeof t?.id !== "string" || !t.id || !t.node || typeof t.node !== "object" || !Object.keys(now).length) return [];
    return [{ id: t.id, page: { at: Number.isInteger(t.page?.at) ? t.page.at : 0, ...(typeof t.page?.id === "string" ? { id: t.page.id } : {}) }, node: t.node, was: some(t.was), now }];
  });
}

/** The list a note is in, and where. */
function find(nodes: Rec[], id: string): { list: Rec[]; at: number } | null {
  for (const [at, n] of nodes.entries()) {
    if (n?.id === id) return { list: nodes, at };
    const f = Array.isArray(n?.children) ? find(n.children, id) : null;
    if (f) return f;
  }
  return null;
}
/** What was typed, as a note: its code is text, in a fence longer than any in it. */
function beside(t: Typed, fields: string[]): Rec {
  const has = (k: string) => fields.includes(k) && typeof t.now[k] === "string" && t.now[k] !== "", fence = "`".repeat(Math.max(3, ...(String(t.now.code ?? "").match(/`+/g) ?? []).map((x) => x.length + 1)));
  const text = [has("text") ? t.now.text : "", has("code") ? `${fence}\n${t.now.code}\n${fence}` : ""].filter(Boolean).join("\n\n");
  return { ...(has("title") ? { title: t.now.title } : {}), ...(text ? { text } : {}), ...(has("detail") ? { detail: t.now.detail } : {}), ...(has("ref") ? { ref: t.now.ref } : {}) };
}
/** `t` put into board `d`; `apart`: never into the note itself. Whether the board has all of it now, and whether anything had to
 *  be beside its note. */
export function putTyped(d: Rec, t: Typed, apart = false): { beside: boolean } {
  const pages: Rec[] = d.pages?.length ? d.pages : [d], byId = t.page.id === undefined ? undefined : pages.find((p) => p.id === t.page.id);
  // (its own page; or another one the note is on now, known by a text of it that is as it was: a page's ids are its own)
  const own = byId ?? pages[t.page.at], on = (p: Rec) => { const f = find(p.nodes ?? [], t.id), n = f?.list[f.at]; return !!n && TEXTS.some((k) => n[k] && same(n[k], t.node[k])); };
  const page = own && find(own.nodes ?? [], t.id) ? own : pages.find(on) ?? own ?? pages[pages.length - 1];
  const nodes: Rec[] = (page.nodes ??= []), at = find(nodes, t.id), n = at?.list[at.at], left: string[] = [];
  for (const k of Object.keys(t.now)) {
    const typed = t.now[k];
    if (same(typed, t.was[k])) continue;
    if (!n) { left.push(k); continue; }
    if (same(n[k], typed)) continue;
    if (apart || !same(n[k], t.node[k])) {
      // (typed on from, by then: all of it is in the newer text)
      if (!(TEXTS.includes(k) && typeof typed === "string" && typeof n[k] === "string" && n[k].includes(typed))) left.push(k);
      continue;
    }
    if (typed === null || typed === "") delete n[k]; else n[k] = typed;
  }
  const say = beside(t, left);
  if (!Object.keys(say).length) return { beside: false };
  if (!n && (t.node.kind ?? "note") === "note") {
    // (the note as it was, with what was typed; the results and the picture it had went with it)
    const { preview: _p, image: _i, children: _c, ...was } = t.node, back: Rec = { ...was, id: t.id };
    for (const k of left) if (t.now[k] === null || t.now[k] === "") delete back[k]; else back[k] = t.now[k];
    nodes.push(back);
    return { beside: false };
  }
  // (there already, put in by a page that went before it could let go of the record)
  const all = JSON.stringify(say), list = at?.list ?? nodes;
  const ids = new Set<string>(), walk = (l: Rec[]) => { for (const x of l) { ids.add(x.id); if (Array.isArray(x.children)) walk(x.children); } };
  walk(nodes);
  if (list.some((x) => String(x.id).startsWith(`${t.id}-typed`) && JSON.stringify(beside({ ...t, now: x }, ["title", "text", "detail", "ref"])) === all)) return { beside: true };
  let id = `${t.id}-typed`;
  for (let i = 2; ids.has(id); i++) id = `${t.id}-typed-${i}`;
  const spot = n && typeof n.x === "number" && typeof n.y === "number" ? { x: n.x + (typeof n.w === "number" ? n.w : n.code === undefined ? 260 : 440) + 24, y: n.y } : {};
  list.splice(at ? at.at + 1 : list.length, 0, { id, ...say, ...spot });
  return { beside: true };
}

/** The files of this browser's and of its computers that such a record is of. */
function kept(): { k: string; place: string; path: string }[] {
  const out = new Map<string, { k: string; place: string; path: string }>();
  for (const [s, prefix] of [[() => localStorage, FILE_KEPT_PREFIX], [() => sessionStorage, UNSAVED_PREFIX]] as const) try {
    for (const key of Object.keys(s())) if (key.startsWith(prefix)) try {
      const [place, path] = JSON.parse(key.slice(prefix.length));
      if (typeof place === "string" && typeof path === "string" && ((place === OWN && path.startsWith(BOARD)) || path.endsWith(NOTE))) { const k = UNSAVED_PREFIX + JSON.stringify([place, path]); out.set(k, { k, place, path }); }
    } catch {}
  } catch {}
  return [...out.values()];
}

/** Each record of `k` that is `mine`, the last typed first, given to `put`, and let go of once that is true. Once it isn't, no
 *  more: the others are of the same whiteboard. */
async function each(k: string, mine: (of: string | undefined) => boolean, put: (l: Typed[], old: boolean) => Promise<boolean>) {
  const seen = new Set<string>(), name = (r: { text: string; at?: number }) => `${r.at} ${r.text}`;
  /** whether the next may be looked at */
  const one = async (v: { text: string; old?: number }) => {
    const l = readTyped(v.text);
    if (!l.length) return true;
    if (!(await put(l, !!v.old))) return false;
    keepFile(k, null);
    return true;
  };
  const tab = takeTab(k) as { text: string; old?: number; of?: string } | null;
  if (tab && mine(tab.of) && !(await one(tab))) return;
  for (;;) {
    const v = await takeLeft(k, "text", false, (r) => mine(r.of) && !seen.has(name(r)));
    if (!v) return;
    seen.add(name(v as { text: string; at?: number }));
    if (!(await one(v as { text: string; old?: number }))) return;
  }
}

/** What was typed in notes of whiteboards, put into them (`open` shows one of this browser's files). */
export async function notesLeft(w: Workspace, { open, toastKept: say }: { open: (e: Entry) => void; toastKept: typeof toastKept }) {
  const l = kept();
  if (!l.length) return;
  await settling();
  const here = () => !w.closed && !w.others && !w.quarantined, of = filesBound();
  const told = (name: string, apart: boolean, show?: () => void) => say(`What you last typed in a note of ${name} is ${apart ? "in a note beside it" : "in it again"}.`, show);
  for (const { k, place, path } of l) if (place === OWN && of !== null) await each(k, (its) => its === of && filesBound() === of, async (notes, old) => {
    for (let i = 0; i < 5 && here(); i++) {
      const e = (await w.list("/", { recursive: true })).find((e) => e.kind === "board" && (path.startsWith(BOARD) ? e.ref === path.slice(BOARD.length) : e.path === path.slice(0, -NOTE.length)));
      const rec = e && await w.contents(e);
      if (!e || !isBoard(rec?.doc)) return false;
      const d = structuredClone(rec.doc), apart = notes.map((t) => putTyped(d, t, old)).some((r) => r.beside);
      if (same(d, rec.doc)) return true;
      if (!here() || filesBound() !== of) return false;
      try { await w.write(e.path, d, { base: rec.rev, expect: e }); } catch (x) { if ((x as { code?: string }).code === "conflict") continue; throw x; }
      told(nameOf(e.path), apart, () => open(e));
      return true;
    }
    return false;
  }).catch((x) => console.warn("typed in a note:", x));
  for (const { k, place, path } of l) if (place !== OWN) void whenThere(place, async (loc) => {
    const file = path.slice(0, -NOTE.length);
    await each(k, () => true, async (notes, old) => {
      for (let i = 0; i < 5; i++) {
        const r = await loc.read(file, { live: true }), text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(r.bytes), was = JSON.parse(text);
        if (r.copied || !isBoard(was)) return false;
        const d = structuredClone(was), apart = notes.map((t) => putTyped(d, t, old)).some((x) => x.beside);
        if (same(d, was)) return true;
        const o = await loc.writeIfUnchanged(file, new TextEncoder().encode(JSON.stringify(d, null, /^\{\r?\n( +|\t)/.exec(text)?.[1]) + (text.endsWith("\n") ? "\n" : "")), r.sha256);
        if ("ok" in o) { told(nameOf(file), apart); return true; }
        if ("missing" in o) return false;
      }
      return false;
    });
  }).catch((x) => console.warn("typed in a note:", x));
}
/** `f` with place `id`, once it's there and can be written in. */
async function whenThere<T>(id: string, f: (loc: ReturnType<typeof locations>[number]) => Promise<T>): Promise<T> {
  const ready = () => locations().find((l) => l.id === id && l.status() === "online" && l.writable());
  const loc = ready() ?? await new Promise<ReturnType<typeof locations>[number]>((ok) => {
    let off: (() => void)[] = [];
    const look = () => { const l = ready(); if (l) { for (const x of off) x(); ok(l); } }, watch = () => { for (const x of off.splice(1)) x(); const l = locations().find((l) => l.id === id); if (l) off.push(l.onChange(look)); look(); };
    off = [onLocations(watch)];
    watch();
  });
  return f(loc);
}
