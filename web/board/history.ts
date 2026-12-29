// TimeTravel for boards: a board's edit history, as patchflow patches on
// records (web/notebook/patch-history.js, shared with the notebook's), kept
// in this browser's IndexedDB in a database of its own
// (sagebrush-board-history), so a notebook's history is never touched.
// A board is records keyed by (type, page, id):
//
//   {type: "doc", page: "", id: ""}    its title, language, links' base,
//                                      pictures' sizes, and (without pages)
//                                      its intro, layout and tour; paged: true
//                                      if it has pages
//   {type: "page", page, id: ""}       a page: pos, title, intro, layout, tour
//   {type: "item", page, id}           a note or a group: parent ("" at the
//                                      top), pos among its siblings, and its
//                                      fields (x and y among them)
//   {type: "edge", page, id}           from, to, pos, label, arrows, line
//
// (A page without an id is "#" and its place, marked `anon`, and not an id
// another page has; an edge is the JSON of its ends and which of those
// between the same two it is.)  The text fields are string
// columns, patched character by character, and a changed record is patched
// in place, so moving an item is a tiny patch (its x and y) and so is typing
// a letter.  Every change kept is a version: a drag when it ends.  Not
// recorded: the format's name and version, and the toolbar's tools (a
// setting, which undo leaves alone too).
//
// patchflow (170 kB) comes in the sagebrush-history.js bundle, loaded the
// first time it is needed: the module is passed in.

import { cycleCuts } from "./parent-cycles";
import { FORMAT, VERSION, isBoard, repeatedIdError, type BoardDoc, type BoardPage, type DocNode } from "./doc";

/** Records as patchflow's immer-db codec keeps them. */
export interface Records {
  get(where: object): any[];
  getOne(where: object): any;
  set(r: object): Records;
  delete(where: object): Records;
  isEqual(o: Records): boolean;
  /** (patchflow's immer-db document: the same document with these records, its indexes made once) */
  withRecords?(records: any[]): Records;
}
interface PatchHistoryLike {
  init(): Promise<unknown>;
  on(f: () => void): () => void;
  committed(): Records | null;
  commit(next: Records, meta?: unknown): unknown;
  versions(): Version[];
  metaOf?(time: string): unknown;
  valueAt(time: string): Records;
  patches(): unknown[];
  close(): void;
}
/** The sagebrush-history.js bundle (web/notebook/history.js). */
export interface HistoryModule {
  PatchHistory: new (store: unknown, codec: unknown) => PatchHistoryLike;
  createImmerDbCodec(schema: object): unknown;
}
export interface Version { time: string; ms: number; index: number; meta?: unknown }

export const SCHEMA = { primaryKeys: ["type", "page", "id"], stringCols: ["title", "text", "code", "detail", "label", "intro"] };
const TYPES = ["doc", "page", "item", "edge"];

const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));
// (equal records: the same JSON, whatever the order of their keys)
export const canon = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

// A file may use the same field names as TimeTravel. Keep those fields
// beside the record, never in its key or its place in the tree. Older records
// without the extra fields need no translation.
const EXTRA = "__boardFields";
function recordFields(data: any, reserved: string[]) {
  const extra: [string, unknown][] = [];
  for (const key of Object.keys(data)) {
    if (key === EXTRA || reserved.includes(key) || data[key] === null || (SCHEMA.stringCols.includes(key) && Array.isArray(data[key]))) {
      extra.push([key, data[key]]);
    }
  }
  if (!extra.length) return data;
  const copy = { ...data };
  for (const [key] of extra) delete copy[key];
  copy[EXTRA] = { version: 1, fields: extra };
  return copy;
}
function fileFields(data: any) {
  const extra = data[EXTRA]?.version === 1 && data[EXTRA].fields;
  if (!Array.isArray(extra) || !extra.length || !extra.every((e: any) => Array.isArray(e) && e.length === 2 && typeof e[0] === "string")) return data;
  const { [EXTRA]: _, ...rest } = data;
  return { ...rest, ...Object.fromEntries(extra) };
}

/** A board as records. */
export function toRecords(d: BoardDoc): any[] {
  const { format: _f, version: _v, tools: _t, pages, nodes, edges, ...meta } = d;
  const out: any[] = [{ type: "doc", page: "", id: "", ...recordFields(meta, ["type", "page", "id", "paged"]), ...(pages?.length ? { paged: true } : {}) }];
  const page = (p: BoardPage, pid: string) => {
    const walk = (list: DocNode[], parent: string) => list.forEach((n, pos) => {
      const { id, ...rest } = n as any;
      if (n.kind === "group") delete rest.children;
      out.push({ type: "item", page: pid, ...recordFields(rest, ["type", "page", "parent", "pos"]), id, parent, pos });
      if (n.kind === "group") walk(n.children, n.id);
    });
    walk(p.nodes ?? [], "");
    const seen = new Map<string, number>();
    (p.edges ?? []).forEach((e, pos) => {
      // (its ends, and which of those between them: unambiguous whatever the ids hold, CORR-3D2-3)
      const k = JSON.stringify([e.from, e.to]), c = (seen.get(k) ?? 0) + 1;
      seen.set(k, c);
      out.push({ type: "edge", page: pid, ...recordFields(e, ["type", "page", "id", "pos"]), id: JSON.stringify([e.from, e.to, c]), pos });
    });
  };
  if (pages?.length) {
    // (a page without an id: "#" and its place, marked as made so; never an id another page has)
    const taken = new Set(pages.map((p) => p.id).filter((x) => x != null).map(String));
    pages.forEach((p, i) => {
      const { nodes: _n, edges: _e, id, ...rest } = p as any;
      let pid = id ?? `#${i}`;
      if (id == null) while (taken.has(pid)) pid += "#";
      out.push({ type: "page", page: pid, ...recordFields(rest, ["type", "page", "anon", "pos"]), ...(id == null ? { anon: true } : /^#\d+#*$/.test(id) ? { anon: false } : {}), id: "", pos: i });
      page(p, pid);
    });
  } else page({ nodes, edges } as BoardPage, "");
  return plain(out);
}

/** History normally patches one record per item. Before a repair those
 * keys can collide, so keep that version as a single document. EXTRA is
 * already escaped by recordFields for ordinary files. */
export function versionRecords(d: BoardDoc): any[] {
  return repeatedIdError(d)
    ? [{ type: "doc", page: "", id: "", [EXTRA]: { version: 2, original: JSON.stringify(d) } }]
    : toRecords(d);
}

export interface RecordRepair { type: "item"; page: string; id: string; field: "id" | "parent" | "page"; cycle?: true }

/** Records as a board. A history may not have passed through either board merge. */
export function fromRecords(rs: Records, report: (repair: RecordRepair) => void = r => console.warn("board: repaired item", r)): BoardDoc {
  const byPos = (a: any, b: any) => (a.pos ?? 0) - (b.pos ?? 0);
  const { type: _t, page: _p, id: _i, paged, ...meta } = rs.getOne({ type: "doc" }) ?? {};
  // A file from before EXTRA was reserved could have used that name.
  if (meta[EXTRA]?.version === 2 && typeof meta[EXTRA].original === "string" && !paged &&
      Object.keys(meta).length === 1 && !rs.get({ type: "item" }).length && !rs.get({ type: "edge" }).length) {
    let original;
    try { original = JSON.parse(meta[EXTRA].original); } catch {}
    if (isBoard(original) && repeatedIdError(original)) return original;
  }
  const d: any = { format: FORMAT, version: VERSION, ...fileFields(plain(meta)) };
  const pages = new Map<string, any>();
  if (paged) for (const p of rs.get({ type: "page" }).slice().sort(byPos)) pages.set(p.page, p);
  const first = pages.keys().next().value ?? "";
  const items = new Map<string, any[]>(), edges = rs.get({ type: "edge" });
  for (const r of rs.get({ type: "item" })) {
    const pid = pages.has(r.page) ? r.page : first;
    if (pid !== r.page) report({ type: "item", page: pid, id: r.id, field: "page" });
    if (!items.has(pid)) items.set(pid, []);
    items.get(pid)!.push(r);
  }
  const build = (pid: string) => {
    const rows = items.get(pid) ?? [];
    // Normalize ids before resolving any parent. Reserve even the ids we
    // haven't visited yet. An ambiguous second record gets its own root.
    const taken = new Set(rows.map(r => r.id)), seen = new Set<string>(), next = new Map<string, number>();
    type Entry = { node: any; parent: string };
    const groups = new Map<string, Entry>();
    const entries = rows.sort(byPos).map(r => {
      const { type, page, parent, pos, ...fields } = plain(r);
      const node = fileFields(fields);
      const duplicate = seen.has(node.id) || !node.id;
      if (duplicate) {
        const original = node.id || "item";
        let i = next.get(original) ?? 2;
        while (taken.has(original + "-" + i)) i++;
        node.id = original + "-" + i;
        next.set(original, i + 1);
        taken.add(node.id);
        report({ type: "item", page: pid, id: node.id, field: "id" });
      }
      seen.add(node.id);
      const entry = { node, parent: duplicate ? "" : parent };
      if (node.kind === "group") {
        node.children = [];
        groups.set(node.id, entry);
      }
      return entry;
    });
    // Follow exactly the parent objects we will attach to. On returning to
    // an item on this path, root one member of the loop and report it.
    const parentOf = (e: Entry) => groups.get(e.parent);
    for (const cut of cycleCuts(entries, parentOf, e => JSON.stringify(e.node.id))) {
      cut.parent = "";
      report({ type: "item", page: pid, id: cut.node.id, field: "parent", cycle: true });
    }
    // Every record is placed once. No recursive expansion by group name.
    const nodes: DocNode[] = [];
    for (const e of entries) {
      const parent = parentOf(e);
      if (e.parent && !parent) report({ type: "item", page: pid, id: e.node.id, field: "parent" });
      (parent?.node.children ?? nodes).push(e.node);
    }
    return { nodes, edges: edges.filter((e) => e.page === pid).sort(byPos).map((e) => { const { type: _a, page: _b, id: _c, pos: _d, ...rest } = plain(e); return fileFields(rest); }) };
  };
  if (pages.size) {
    d.pages = [...pages.values()].map((p) => {
      const { type: _a, page: pid, id: _c, pos: _d, anon, ...rest } = plain(p);
      // (an id made for a page without one: marked so; records from before the mark, by its form)
      return { ...((anon ?? /^#\d+#*$/.test(pid)) ? {} : { id: pid }), ...fileFields(rest), ...build(pid) };
    });
  } else Object.assign(d, build(""));
  return d as BoardDoc;
}

/** A record as a version keeps it (a field null, or a text field that isn't text, isn't kept): what `record` writes
 * at once, and what the board journal's hash is of (journal.ts versionedOf). */
export function keptRecord(r: any): any {
  const o = { ...r };
  for (const k of Object.keys(o)) if (o[k] === null || (SCHEMA.stringCols.includes(k) && Array.isArray(o[k]))) delete o[k];
  return o;
}
/** A version's base: the board its edit was made from, or none yet (`{noVersions: true}`, patch-history.js's NO_VERSIONS). */
export type BoardBase = BoardDoc | { noVersions: true };
/** The three-way merge a version is made with (merge.ts boardMerge3's shape, injected: the board page's own bundle
 * doesn't carry it) */
export type RecordMerge = (base: any[], head: any[], local: any[]) => { records: any[] } | { refused: string };
const headRecords = (cur: Records) => TYPES.flatMap((t) => cur.get({ type: t }));
/** What recordInto answers for a version not kept (no merge, and a head another page moved): never null, which is
 * "nothing changed" */
export const NOT_KEPT = Object.freeze({ notKept: true });
/** What recordInto answers while the history is (re)opened: nothing kept yet, nothing wrong */
export const PENDING = Object.freeze({ pending: true });
/** The history's head as a board, or no versions: the base of a catch-up of the history to a newer board. */
export function docOfHeadIn(h: { committed(): Records | null }): BoardBase {
  const c = h.committed();
  return c && headRecords(c).length ? fromRecords(c) : { noVersions: true };
}
/** `d` recorded into `h` as a version (nothing if it has not changed), made from `base` (the board `d` was edited
 * from, exactly): what changed since `base`, merged into the head, never `d` over the head (a change the head has and
 * `d` doesn't would be undone: the notebooks' reverted edit, Nov 13).  With `merge` (boardMerge3), a three-way merge;
 * without, only over a head that is the base (a history no one else wrote since), and nothing otherwise (said); null
 * while the history is (re)opened (BoardHistory.record's, and the board journal's history's: journal.ts).  No base:
 * refused. `meta`: who made it, an agent's change ({author, step}: workspace/author.ts). */
export function recordInto(h: { committed(): Records | null; commit(next: Records, meta?: unknown): unknown }, d: BoardDoc, base: BoardBase, merge?: RecordMerge, meta?: unknown) {
  if (!base) throw new Error("history: a version needs the board its edit was made from");
  const cur = h.committed();
  // (the history (re)opening: nothing kept now, the next version made once it is open has this change too)
  if (!cur) return PENDING;
  const next = mergedInto(cur, d, base, merge);
  // (not kept: said apart from "nothing changed" (commit's null), so a page can tell them apart)
  return next ? meta === undefined ? h.commit(next) : h.commit(next, meta) : NOT_KEPT;
}
/** The head with what `d` changed since `base` merged in; null if it can't be (no merge, and the head isn't the base). */
export function mergedInto(cur: Records, d: BoardDoc, base: BoardBase, merge?: RecordMerge): Records | null {
  // (a history with no versions (new, or cleared) has nothing to undo: the board is its first version)
  const baseRecs = (base as any).noVersions || !headRecords(cur).length ? [] : versionRecords(base as BoardDoc).map(keptRecord);
  let recs: any[];
  if (merge) {
    const m = merge(baseRecs, headRecords(cur), versionRecords(d).map(keptRecord));
    if ("refused" in m) throw new Error(`history: this board's change couldn't be merged with its history (${m.refused})`);
    recs = m.records;
  } else {
    const key = (r: any) => JSON.stringify([r.type, r.page, r.id]), set = (rs: any[]) => JSON.stringify(rs.map((r) => key(r) + canon(r)).sort());
    if (set(baseRecs) !== set(headRecords(cur))) { console.warn("board: TimeTravel: the history changed elsewhere since this board was shown: this version not kept"); return null; }
    recs = versionRecords(d);
  }
  // (the version: its records, as inserting or patching each would leave
  // them, made at once; the patch is what changed, computed from the two.
  // Made one record at a time, each remade the document's indexes: a
  // large board's first version, or an item removed (every later one's
  // place changed), took seconds)
  if (cur.withRecords) return cur.withRecords(recs.map(keptRecord));
  let next = cur;
  // (a record's key: its type, page and id, whatever they hold, CORR-3D2-3)
  const key = (r: any) => JSON.stringify([r.type, r.page, r.id]);
  const want = new Map(recs.map((r) => [key(r), r]));
  for (const t of TYPES) for (const r of cur.get({ type: t })) if (!want.has(key(r))) next = next.delete({ type: r.type, page: r.page, id: r.id });
  for (const r of want.values()) {
    const old = cur.getOne({ type: r.type, page: r.page, id: r.id });
    if (old && canon(old) === canon(r)) continue;
    // (a field taken off: the record anew; otherwise patched in place)
    if (old && Object.keys(old).some((k) => !(k in r))) next = next.delete({ type: r.type, page: r.page, id: r.id });
    next = next.set(r);
  }
  return next;
}

export class BoardHistory {
  private h: PatchHistoryLike;
  private merge?: RecordMerge;
  /** `merge`: the version's three-way merge (merge.ts boardMerge3, the page's); none: a version only over a head that
   * is its base */
  constructor(mod: HistoryModule, store: unknown, merge?: RecordMerge) {
    this.h = new mod.PatchHistory(store, mod.createImmerDbCodec(SCHEMA));
    this.merge = merge;
  }
  async init() { await this.h.init(); return this; }
  on(f: () => void) { return this.h.on(f); }
  /** Keep the board as it is now as a version (nothing if it has not changed): only what changed; null while the
   *  history is (re)opened, none made then (the next one has the change: the correctness review's CORR-529-1). */
  record(d: BoardDoc, base: BoardBase) { return recordInto(this.h, d, base, this.merge); }
  /** The head as a board (no versions: `{noVersions: true}`). */
  docOfHead(): BoardBase { return docOfHeadIn(this.h); }
  /** The versions, oldest first; an agent's change with its `meta` (workspace/author.ts versionLine). */
  versions(): Version[] { return this.h.versions().map((v) => { const meta = this.metaOf(v.time); return meta ? { ...v, meta } : v; }); }
  metaOf(time: string): unknown { return this.h.metaOf?.(time) ?? null; }
  /** The board at a version. */
  docAt(time: string): BoardDoc { return fromRecords(this.h.valueAt(time)); }
  /** The patches (for agents and tests). */
  patches() { return this.h.patches(); }
  close() { this.h.close(); }
}
