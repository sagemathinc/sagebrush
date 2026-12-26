// More of a device page for web/workspace/test-notebook-new-doc.mjs, beside test-doc-sync.page.js's (`T`, its workspace,
// notebook stores and DocSync): what a notebook that goes on as a new document is checked by.
import { W, N, P, DS } from "./all.js";

const J = JSON.stringify, T = window.T;
const codes = (d) => (d?.cells ?? []).map((c) => [c.id, c.code]);

/** The most patches a batch takes, lowered for a case. */
T.batchOf = (n) => { P.LIMITS.batchPatches = n; return true; };
/** Every patch of notebook `id`'s synced history here, by id. */
T.times = async (id) => [...(await N.readJournal(T.hdb, id)).jOf.keys()].sort();
/** Its versions as TimeTravel shows them (the open store's history), oldest first. */
T.versions = (id) => { const h = T.stores.get(id).history; return h.versions().filter((v) => v.time).map((v) => J(codes(h.docAt(v.time)))); };
/** What this device keeps of how it goes. */
T.going = async (id) => { const js = await N.readJournal(T.hdb, id); return { wire: js.wire, start: js.start, again: js.slot?.again ?? 0, debt: js.slot?.debt?.count ?? 0, lrows: js.lrows, client: js.slot?.client, cursor: js.cursor }; };
/** The notebooks the sync line counts as going up: unackedDocs, for the account's place, and the line's own words. */
T.waiting = async (place) => (await W.unackedDocs(T.hdb, { place })).ids.sort();
T.line = async (place) => {
  const s = { state: "synced", lastSynced: Date.now() }, stopped = [...T.ds.stopped.keys()];
  return W.sidebarLine(s, Date.now(), await W.readNotebooks({ view: () => ({ s }), stoppedDocs: () => stopped, fullDocs: () => [...T.ds.full], docPlace: () => place }));
};
/** A save of one cell of `n` characters, no two such alike. */
T.editBig = (id, n, seed) => { let x = seed >>> 0, s = ""; while (s.length < n) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; s += x.toString(36); } return T.edit(id, [["a", s.slice(0, n)]]); };
/** The cells' texts of notebook `id`, by their lengths and a digest: a large one compared without being passed around. */
T.digest = async (id) => { const { codes } = await T.record(id), h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codes)); return [codes.length, [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("")].join(":"); };
/** The last seq the server's document `doc` has. */
T.head = async (account, doc) => (await T.raw({ t: "pull", owner: await P.accountHash(account), doc, epoch: 1, after: 0, limit: 1 })).head?.seq ?? null;
/** Every document this page asked the server about, and what it asked. */
T.docsAsked = () => [...new Set(T.asked.map(([d]) => d))];
T.kinds = (doc) => T.asked.filter(([d]) => d === doc).map(([, t]) => t);
/** The document `doc` as the server has it: its patches (the envelopes), or its refusal. */
T.served = async (account, doc) => {
  const owner = await P.accountHash(account), out = [];
  for (let after = 0; ;) {
    const a = await T.raw({ t: "pull", owner, doc, epoch: 1, after, limit: 100 });
    if (a.t === "error") return { code: a.code, reason: a.detail?.reason ?? null };
    for (const b of a.items) out.push(...b.patches);
    if (!a.more) return { patches: out.length, roots: out.filter((e) => !e.parents.length).length };
    after = a.items.at(-1).seq;
  }
};
/** Files: notebook `id`'s entry moved to Trash, taken out of it, and what is at `path`. */
const entry = (e) => (e ? { path: e.path, ref: e.ref } : null);
T.trash = async (id) => entry(await T.w.remove(await T.w.pathOf("notebook", id)));
T.restore = async (path) => entry(await T.w.restore(path));
T.at = async (path) => entry(await T.w.stat(path));
T.others = (id) => ({ of: DS.docOf(id), back: DS.notebookOf(DS.docOf(id) ?? id) });
T.hash = (account) => P.accountHash(account);
window.ready2 = true;
