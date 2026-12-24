// The memory of the person's computers (host/src/memory/store.ts), as the Agents page's window has it (view.ts): each
// computer's notes, read in pages once the window is first opened, and kept as they change (memory.note) while the page is
// open. Nothing of it is kept in this browser.
import { asker, type Computers, NO_METHOD } from "../window/computers";
import type { HostLink } from "../page/host-live";

export type Note = {
  id: string; kind: string; scope: string; description: string; body: string; created: number; updated: number; version: number;
  author: { by: "person" | "agent"; host: string }; source?: { conversation: string };
  provenance: "confirmed" | "relayed" | "agent"; replaces?: string; superseded_by?: string;
  pinned?: boolean; archived?: boolean; private?: boolean; triggers?: string[]; name?: string;
  approved?: { fingerprint: string; at: number }; to?: string; from?: string; pr?: { repo: string; number: number }; untrusted?: true;
};
export type Entry = { id: string; at: number; action: string; summary: string; changes: { id: string; before: Note | null; after: Note | null }[]; undone?: number; undoes?: string; by?: "person" | "gardener" };
export type Host = { id: string; name: string; on: boolean; /** whether that computer has a memory to show; undefined until it was asked */ has?: boolean; failed?: string; notes: Map<string, Note>; /** the changes to notes, newest first, once they're asked for */ log?: Entry[] };
const PAGE = 500;

/** Kept, and not replaced or put away. */
export const current = (n: Note) => !n.archived && !n.superseded_by;
/** What an agent wrote that holds only once the person says so: a decision or a word about them that it passed on, a new
 *  version of a note that isn't its own, a brief. */
export function waits(h: Host, n: Note): "confirm" | "approve" | null {
  if (!current(n)) return null;
  if (n.kind === "brief") return n.approved && !n.untrusted ? null : "approve";
  if (n.untrusted || n.author.by === "person") return null;
  const old = n.replaces ? h.notes.get(n.replaces) : undefined;
  return ((n.kind === "decision" || n.kind === "profile") && n.provenance !== "confirmed") || (old && !old.superseded_by) ? "confirm" : null;
}

export function openMemory(o: Computers & { changed: () => void }) {
  type Mine = { h: Host; link: HostLink; gen: number; off: () => void; asking?: Promise<void>; late: Map<string, Note> };
  const all = new Map<string, Mine>(), call = asker(o);
  function load(id: string): Promise<void> {
    const m = all.get(id), c = m?.link.client;
    if (!m || !c) return Promise.resolve();
    return (m.asking ??= (async () => {
      m.late.clear();
      const notes = new Map<string, Note>();
      for (let after: string | undefined; ; ) {
        const a = await c.call("memory.list", { archived: true, max: PAGE, ...(after ? { after } : {}) });
        if (all.get(id) !== m) return;
        if (a.error?.code === NO_METHOD) { Object.assign(m.h, { has: false, failed: undefined }); return; }
        if (!a.result) { m.h.failed = a.error?.message ?? "no answer"; return; }
        const r = a.result as { notes: Note[]; more: boolean };
        for (const n of r.notes) notes.set(n.id, n);
        after = r.notes.at(-1)?.id;
        if (!r.more || !after) break;
      }
      // (one changed while they were read: as it was said since)
      for (const [k, n] of m.late) if ((notes.get(k)?.version ?? 0) < n.version) notes.set(k, n);
      Object.assign(m.h, { has: true, failed: undefined, notes });
    })().finally(() => { m.asking = undefined; if (all.get(id) === m) o.changed(); }));
  }
  /** The changes to a computer's notes, asked for (they aren't told of one at a time). */
  async function log(id: string) {
    const a = await call<{ entries: Entry[] }>(id, "memory.changes", { max: 100 }), m = all.get(id);
    if (!m) return;
    if ("ok" in a) m.h.log = a.ok.entries.reverse(); else m.h.failed = a.no;
    o.changed();
  }
  function sync() {
    const l = o.hosts() ?? [];
    for (const [id, m] of all) if (!l.some((r) => r.id === id && o.link(r) === m.link)) { all.delete(id); m.off(); }
    for (const r of l) {
      const was = all.get(r.id), link = o.link(r);
      if (was) { was.h.name = r.name; continue; }
      const m: Mine = { h: { id: r.id, name: r.name, on: !!link.client, notes: new Map() }, link, gen: -1, off: () => {}, late: new Map() };
      const state = () => { m.h.on = !!link.client; if (!m.h.on) m.h.failed = link.down; else if (link.gen !== m.gen) { m.gen = link.gen; m.h.failed = undefined; void load(r.id); if (m.h.log) void log(r.id); } o.changed(); };
      const notify = (method: string, p: any) => {
        if (method !== "memory.note" || typeof p?.note?.id !== "string") return;
        if (m.asking) m.late.set(p.note.id, p.note);
        if (m.h.has) m.h.notes.set(p.note.id, p.note);
        o.changed();
      };
      link.state.add(state); link.notify.add(notify);
      m.off = () => { link.state.delete(state); link.notify.delete(notify); };
      all.set(r.id, m);
      if (link.client) state(); else void o.open(r);
    }
    o.changed();
  }
  return { sync, load, log, call, all: () => [...all.values()].map((m) => m.h), get: (id: string) => all.get(id)?.h, stop: () => { for (const m of all.values()) m.off(); all.clear(); } };
}
export type Memory = ReturnType<typeof openMemory>;
