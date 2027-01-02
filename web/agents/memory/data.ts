// The memory of the person's computers (host/src/memory/store.ts), as the Agents page has it: each computer's notes, read
// in pages a moment after the page starts, for the count of those that wait for the person (page/memory.ts), and kept as
// they change (memory.note) while the page is open; its window (view.ts) shows them. Nothing of it is kept in this browser.
import { asker, askers, type Computers, NO_METHOD } from "../window/computers";
import type { HostLink } from "../page/host-live";
import { comingWords, needsUpdate } from "../page/host-state";
import type { Check } from "../../../host/src/checks/checks";
import { forEvery, inTurn } from "../../../host/src/memory/read";

export type Note = {
  id: string; kind: string; scope: string; description: string; body: string; created: number; updated: number; version: number;
  author: { by: "person" | "agent"; host: string }; source?: { conversation: string };
  provenance: "confirmed" | "relayed" | "agent"; replaces?: string; superseded_by?: string;
  pinned?: boolean; archived?: boolean; private?: boolean; /** from a file of the person's */ imported?: boolean; /** it says it's the person's, which isn't known here */ claims?: boolean; triggers?: string[]; name?: string;
  /** the person changed its words */ edits?: unknown[];
  approved?: { fingerprint: string; at: number }; to?: string; from?: string; pr?: { repo: string; number: number }; untrusted?: true;
  /** what its computer looks up for whoever is shown it: what these say is given to agents with the note */
  checks?: Check[];
  /** (this page's own look at it, not the computer's word) a brief approved in the words it has now */
  asApproved?: boolean;
  /** a note for every host that the person changed in two browsers at once: what the other one says */
  beside?: { description: string; body: string; triggers?: string[]; at: number; archived?: true }[];
  /** …where it stands among those, as their records say (host/src/global/records.ts, placesOf) */
  place?: string;
};
export type Entry = { id: string; at: number; action: string; summary: string; changes: { id: string; before: Note | null; after: Note | null }[]; undone?: number; undoes?: string; by?: "person" | "gardener" };
export type Host = { id: string; name: string; on: boolean; /** …what it does while it isn't: "connecting…"; "": offline */ readonly coming: string; /** …and that it needs an update before this browser can use it, in words; "": it doesn't */ readonly needs: string; /** whether that computer has a memory to show; undefined until it was asked */ has?: boolean; failed?: string; /** what it says is wrong with its memory */ trouble?: string; /** its notes are being asked for: those here may be older */ reading?: boolean; notes: Map<string, Note>; /** the changes to notes, newest first, once they're asked for */ log?: Entry[]; /** there are older ones than these */ older?: boolean; logFailed?: string };
/** the memory for every agent on every host: the page's own (page/global.ts) */
export const EVERY = "global";
const PAGE = 500, BAD_PARAMS = -32602, SLACK = 600_000;

/** Whether a brief's approval is of its words, looked at before it's shown (the browser's SHA-256 answers later). */
async function check(n: Note): Promise<void> {
  n.asApproved = false;
  if (n.kind !== "brief" || !n.approved) return;
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${n.description}\n${n.body}`)));
  n.asApproved = [...h].map((b) => b.toString(16).padStart(2, "0")).join("") === n.approved.fingerprint;
}
/** A brief whose approval is of the words it has now: agents are given it. One edited since isn't, until it's approved
 *  again (host/src/memory/store.ts: the fingerprint is of its line and its text). */
export const approvedNow = (n: Note) => !!n.approved && !n.untrusted && !!n.asApproved;
/** A note a newer one stands in for: it was replaced; or, a brief, another of its name is the one agents are given (of
 *  the approved ones the newest). */
export function replaced(h: Host, n: Note): boolean {
  if (n.kind !== "brief" || !n.name) return !!n.superseded_by;
  const now = inTurn([...h.notes.values()].filter((x) => x.kind === "brief" && x.name === n.name && x.scope === n.scope && !x.archived && approvedNow(x)), (id) => { const p = h.notes.get(id)?.place; return p === undefined ? undefined : [p, p]; }).at(-1);
  return now !== n && (!!n.superseded_by || (!!now && approvedNow(n)));
}
/** What its computer looks up for a note: its task's pull request first (unless one of its own checks is that), then its
 *  own (host/src/memory/store.ts, checksOf). */
export function checksOf(n: Note): Check[] {
  const own = n.checks ?? [], pr = n.pr;
  return pr && !own.some((c) => c.kind === "gh-pr" && c.repo === pr.repo && c.number === pr.number) ? [{ kind: "gh-pr", ...pr }, ...own] : own;
}
/** Kept, and not replaced or put away. */
export const current = (h: Host, n: Note) => !n.archived && !replaced(h, n);
/** A note for every host that's shown under one host, as this browser doesn't have it (yet): only the page's own is the
 *  person's to change, and waits for them. */
export const inPage = (h: Host, n: Pick<Note, "scope" | "kind">) => h.id !== EVERY && forEvery(n);
/** What an agent wrote that holds only once the person says so: a decision or a word about them that it passed on, a new
 *  version of a note that isn't its own, a brief. */
export function waits(h: Host, n: Note): "confirm" | "approve" | null {
  if (inPage(h, n) || !current(h, n)) return null;
  if (n.kind === "brief") return approvedNow(n) ? null : "approve";
  if (n.untrusted || n.author.by === "person") return null;
  const old = n.replaces ? h.notes.get(n.replaces) : undefined;
  return ((n.kind === "decision" || n.kind === "profile") && n.provenance !== "confirmed") || (old && !old.superseded_by) ? "confirm" : null;
}

/** Which note is over once the person confirms this one (host/src/memory/store.ts, placeOf): the one it replaces, or,
 *  where that one was over as the next was written and never held, the one that was to replace, and so on, each of the
 *  same conversation and scope. null: none; undefined: it can't be told here, or an older one stays beside it. */
export function ending(h: Host, n: Note): Note | null | undefined {
  const seen = new Set([n.id]);
  for (let x = n; x.replaces; ) {
    const old = h.notes.get(x.replaces);
    if (!old) return undefined;
    if (seen.has(old.id)) return null;
    if (!old.superseded_by) return x === n || (h.id !== EVERY && !old.archived && old.updated <= n.created && old.scope === n.scope) ? old : undefined;
    const neverHeld = !old.untrusted && old.author.by === "agent" && old.provenance !== "confirmed" && !old.pinned && !(old.kind === "brief" && old.approved) && !old.edits?.length;
    if (old.superseded_by !== x.id || old.scope !== n.scope || !n.source || old.source?.conversation !== n.source.conversation || !neverHeld) return null;
    seen.add(old.id); x = old;
  }
  return null;
}
/** Whether that one isn't the note it names: a computer of before host 0.1.39 lets it stand beside the new one. */
export const further = (h: Host, n: Note) => { const old = ending(h, n); return !!old && old.id !== n.replaces; };
export type Ends = { ends?: { id: string; version: number } | null };
/** …as a confirm says it: what the person was shown, so that nothing is confirmed if it's another by now. */
export function endsOf(h: Host, n: Note): Ends {
  const old = n.replaces ? ending(h, n) : undefined;
  return old === undefined ? {} : { ends: old && { id: old.id, version: old.version } };
}

/** How many of a computer's notes wait for the person. */
export const waiting = (h: Host) => [...h.notes.values()].filter((n) => waits(h, n)).length;

/** shown: whether the window is open. While it isn't, a computer that's back is asked only for the notes made or changed
 *  since, and for all of them once it opens (sync). */
export function openMemory(o: Computers & { changed: () => void; shown: () => boolean; /** a note another place in the list shows (one for every host, which the page has too) */ hide?: (n: Note) => boolean; /** more for the top of the list */ extra?: () => HTMLElement[]; /** and for its foot */ foot?: () => HTMLElement[] }) {
  type Mine = { h: Host; link: HostLink; gen: number; off: () => void; asking?: Promise<void>; late: Map<string, Note>; /** those another place shows */ hid: Map<string, Note>; /** the last reading came to its end; it was of those changed since only */ read?: boolean; part?: boolean; /** all of them, once the reading under way is over */ whole?: Promise<void> };
  const all = new Map<string, Mine>(), call = asker(o), asks = askers(o, call);
  // (many notes changed at once are drawn together. A note hidden is no more in its computer's list, and kept aside: it
  //  counts among those there, when only what changed since is read, and comes back if it's hidden no more)
  let due: ReturnType<typeof setTimeout> | undefined;
  if (o.hide) {
    const { changed, hide } = o;
    o = { ...o, changed: () => (due ??= setTimeout(() => {
      due = undefined;
      for (const m of all.values()) {
        if (m.h.id === EVERY) continue;
        for (const [k, n] of m.hid) if (!hide(n)) { m.hid.delete(k); if ((m.h.notes.get(k)?.version ?? 0) < n.version) m.h.notes.set(k, n); }
        for (const [k, n] of m.h.notes) if (hide(n)) { m.h.notes.delete(k); m.hid.set(k, n); }
      }
      changed();
    }, 30)) };
  }
  // (the page's own is there, or soon)
  const isOn = (id: string, l: HostLink) => !!l.client || (id === EVERY && !l.down);
  function load(id: string, since = false): Promise<void> {
    const m = all.get(id), c = m?.link.client;
    if (!m || !c) return Promise.resolve();
    // (all of them asked for while only those changed since are being read: after that)
    if (m.asking && m.part && !since) return (m.whole ??= m.asking.then(() => { m.whole = undefined; if (all.get(id) === m && m.part) return load(id); }));
    if (!m.asking) m.h.reading = true;
    const gen = m.link.gen;
    return (m.asking ??= (async () => {
      m.late.clear();
      // (by its own clock, which may have been put back a little)
      const had = new Map([...m.hid, ...m.h.notes]), from = since && m.read && id !== EVERY ? Math.max(1, [...had.values()].reduce((x, n) => Math.max(x, n.updated), 0) - SLACK) : 0;
      m.part = from > 0; m.read = false;
      const notes = new Map<string, Note>(m.part ? had : []);
      let ill: string | undefined;
      for (let after: string | undefined; ; ) {
        const a = await c.call("memory.list", { archived: true, max: PAGE, ...(m.part ? { since: from } : {}), ...(after ? { after } : {}) });
        if (all.get(id) !== m) return;
        // (an older computer, which can't tell those: all of them)
        if (m.part && a.error?.code === BAD_PARAMS) { m.part = false; notes.clear(); after = undefined; continue; }
        if (a.error?.code === NO_METHOD) { Object.assign(m.h, { has: false, failed: undefined }); return; }
        if (!a.result) { m.h.failed = a.error?.message ?? "no answer"; return; }
        const r = a.result as { notes: Note[]; more: boolean; count?: number; versions?: number; trouble?: string };
        for (const n of r.notes) notes.set(n.id, n);
        ill = r.trouble;
        after = r.notes.at(-1)?.id;
        if (r.more && after) continue;
        // (its clock was put back by more than that, or a note's file is gone: then these aren't all of its notes as they
        //  are, which it counts, and their versions; all of them)
        if (m.part && !(notes.size === r.count && [...notes.values()].reduce((x, n) => x + n.version, 0) === r.versions)) { m.part = false; notes.clear(); after = undefined; continue; }
        break;
      }
      // (one changed while they were read: as it was said since)
      await Promise.all([...notes.values()].map(check));
      if (all.get(id) !== m) return;
      for (const [k, n] of m.late) if ((notes.get(k)?.version ?? 0) < n.version) notes.set(k, n);
      m.read = true; m.hid.clear();
      Object.assign(m.h, { has: true, failed: undefined, trouble: ill, notes });
    })().finally(() => { m.asking = undefined; m.h.reading = false; if (all.get(id) !== m) return; o.changed(); /* (the page's own changed as it was read) */ if (id === EVERY && m.link.client && m.link.gen !== gen) void load(id); }));
  }
  /** A note as a computer's answer gave it: here at once, not only when its own word of it comes. */
  async function took(id: string, n: Note) {
    await check(n);
    const h = all.get(id)?.h;
    if (h && (h.notes.get(n.id)?.version ?? 0) < n.version) h.notes.set(n.id, n);
  }
  /** The changes to a computer's notes, asked for (they aren't told of one at a time). */
  async function log(id: string) {
    const m = all.get(id), a = await call<{ entries: Entry[]; more?: boolean }>(id, "memory.changes", { max: 2000 });
    if (!m || all.get(id) !== m) return;
    if ("ok" in a) Object.assign(m.h, { log: a.ok.entries.reverse(), older: !!a.ok.more, logFailed: undefined }); else m.h.logFailed = a.no;
    o.changed();
  }
  /** The computers there are now. `whole`: the person opens the window, which shows every note as it is; only then is one
   *  that isn't connected dialed for this. */
  function sync(whole = false) {
    const l = o.hosts() ?? [];
    for (const [id, m] of all) if (!l.some((r) => r.id === id && o.link(r) === m.link)) { all.delete(id); m.off(); }
    for (const r of l) {
      const was = all.get(r.id), link = o.link(r);
      // (one whose notes couldn't be read, or only those changed since, is asked again)
      if (was) { was.h.name = r.name; if (link.client && whole && was.part) void load(r.id); else if (link.client && was.h.failed) void load(r.id); else if (whole && !link.client) void o.open(r); continue; }
      const m: Mine = { h: { id: r.id, name: r.name, on: isOn(r.id, link), notes: new Map(), get coming() { return comingWords(link); }, get needs() { return needsUpdate(link) ? link.no!.text : ""; } }, link, gen: -1, off: () => {}, late: new Map(), hid: new Map() };
      const state = () => {
        // (signed out: nothing of the page's own stays, nor of what is being read of it)
        if (r.id === EVERY && !link.client && m.gen >= 0) { all.delete(r.id); m.off(); return sync(); }
        m.h.on = isOn(r.id, link); if (!link.client) m.h.failed = link.down; else if (link.gen !== m.gen) { m.gen = link.gen; m.h.failed = undefined; void load(r.id, !o.shown()); if (m.h.log) void log(r.id); } o.changed();
      };
      const notify = async (method: string, p: any) => {
        if (method !== "memory.note" || typeof p?.note?.id !== "string") return;
        await check(p.note);
        if (all.get(r.id) !== m) return;
        if (m.asking) m.late.set(p.note.id, p.note);
        if (m.h.has) { if ((m.h.notes.get(p.note.id)?.version ?? 0) < p.note.version) m.h.notes.set(p.note.id, p.note); }
        else if (m.h.has === undefined) void load(r.id);
        o.changed();
      };
      // (as it's tried for the first time, and as that ends: `state` isn't told of one that fails)
      const now = () => m.h.coming + m.h.needs;
      let coming = now();
      const tried = () => { if (coming !== (coming = now())) state(); };
      link.state.add(state); link.notify.add(notify); link.tried.add(tried);
      m.off = () => { link.state.delete(state); link.notify.delete(notify); link.tried.delete(tried); };
      all.set(r.id, m);
      if (link.client) state(); else if (whole) void o.open(r);
    }
    o.changed();
  }
  return { extra: () => o.extra?.() ?? [], foot: () => o.foot?.() ?? [], sync, load, log, took, call, asks, all: () => [...all.values()].map((m) => m.h), get: (id: string) => all.get(id)?.h, stop: () => { for (const m of all.values()) m.off(); all.clear(); } };
}
export type Memory = ReturnType<typeof openMemory>;
