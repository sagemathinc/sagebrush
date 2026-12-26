// Memory's global notes and the records of them (records.ts). What an agent here writes for every host becomes a record;
// what the records say, wherever they came from, becomes this host's copy of the note, so its agents search and read it
// as any other (memory/store.ts).
//   - What the person wrote or confirmed through this host alone (an older page) is this host's word for it: it holds
//     here, and waits for the person everywhere else (a note of theirs says so in its record, says: "person"). So does
//     what it made of an older note: that a newer one stands in for it (superseded_here).
//   - The person's own signed version decides everywhere, here too.
//   - Not in a record: a note's checks and its PR (they'd be looked up with another host's sign-in), and handoffs.
import type { Memory, Note } from "../memory/store.ts";
import { agentOf, currentOf, dataOf, type Kept, notesOf, type Said } from "./records.ts";
import type { Global } from "./store.ts";

export function bridgeMemory(o: { global: Global; memory: Memory; /** this host's id and name */ me: () => Said; log?: (s: string) => void }) {
  const { global, memory } = o, log = o.log ?? (() => {});
  let adopting = false;
  const mine = (n: Note) => n.scope === "global" && !n.private && !n.untrusted && n.kind !== "handoff";
  /** This host's own word that it's the person's, which no unsigned record takes back. */
  const vouched = (n: Note) => !n.untrusted && (n.provenance === "confirmed" || !!n.pinned || !!n.approved || !!n.edits?.length);
  const signed = (id: string) => currentOf(global.of(id))?.person === true;

  /** the notes that say they replace one another, both ways: what one is hangs on these alone */
  const kin = new Map<string, Set<string>>();
  const link = (l: Iterable<Kept>) => {
    for (const { rec } of l) {
      const old = rec.kind === "note" ? rec.data.replaces : undefined;
      if (typeof old === "string") for (const [a, b] of [[rec.of, old], [old, rec.of]]) { const s = kin.get(a); if (s) s.add(b); else kin.set(a, new Set([b])); }
    }
  };
  /** Those notes, and all that hang together with them. */
  const around = (ids: Iterable<string>) => { const got = new Set(ids); for (const id of got) for (const x of kin.get(id) ?? []) got.add(x); return got; };
  /** What the records say, put into memory: of these notes, or of all. */
  function sync(ids?: Iterable<string>) {
    const was = adopting;
    adopting = true;
    try {
      const said = notesOf(ids ? [...around(ids)].flatMap((x) => global.of(x)) : global.all());
      const adopt = (n: Note) => { try { memory.adopt(n); } catch (e) { log(`[global] ${n.id}: ${(e as Error).message}`); } };
      for (const [id, n] of said) {
        const here = memory.get(id), newer = n.superseded_by ? said.get(n.superseded_by) : undefined;
        if (here && !n.signed && vouched(here)) {
          // (only one the person signed or confirmed in the page stands in for it, here too)
          if (newer?.signed && newer.provenance === "confirmed" && here.superseded_by !== newer.id) { const { superseded_here: _h, ...was } = here; adopt({ ...was, superseded_by: newer.id }); }
          continue;
        }
        if (!here || here.untrusted) { adopt(n); continue; }
        // (what this host knows of its own note and a record doesn't say stays. That a newer one stands in for it too,
        //  unless the person signed a version of either)
        const mark = here.superseded_here && here.superseded_by && !n.signed && !signed(here.superseded_by) && (n.superseded_by ?? here.superseded_by) === here.superseded_by;
        adopt({ ...n, ...(here.checks ? { checks: here.checks } : {}), ...(here.pr ? { pr: here.pr } : {}), ...(mark ? { superseded_by: here.superseded_by, superseded_here: true as const } : {}) });
      }
    } finally { adopting = was; }
  }
  /** A note of this host's as a record, if there's anything new in it; or why it can't be one. */
  function put(n: Note): string | undefined {
    if (!mine(n)) return;
    const l = global.of(n.id), cur = currentOf(l), words = (x: Note) => JSON.stringify(dataOf(x, false, 0));
    if (cur && words(notesOf(l).get(n.id)!) === words(n)) return;
    const was = agentOf(l), conv = n.source?.conversation, me = o.me();
    const by: Said = was && was.host === me.host ? was : { ...me, ...(conv && /^[\w.-]{1,100}$/.test(conv) ? { conversation: conv } : {}), ...(n.from ? { handle: n.from } : {}) };
    let no: string | undefined;
    global.make("note", n.id, dataOf(n, false, n.updated), n.author.by === "person" ? { ...by, says: "person" } : by, n.updated, (why) => { no = why; });
    return no;
  }
  memory.onChange((n) => { if (adopting || !mine(n)) return; const why = put(n); sync([n.id]); return why && `${memory.get(n.id)?.version === n.version ? "it stays on this host, the others don't get it" : "it stays as it was, here too"}: ${why}`; });
  global.onChange((came) => {
    link(came);
    if (came.some((k) => k.rec.kind === "browser")) return sync();
    const ids = came.filter((k) => k.rec.kind === "note").map((k) => k.rec.of);
    if (ids.length) sync(ids);
  });
  link(global.all());
  // (as the host starts: what was written before there were records, or as it stopped)
  const older = memory.all().filter((n) => mine(n) && !global.of(n.id).length);
  // (which of them a newer one stands in for, only this host knows: kept with the note before there's a record of it)
  for (const n of older) if (n.superseded_by && !n.superseded_here) { try { memory.adopt({ ...n, superseded_here: true }); } catch (e) { log(`[global] ${n.id}: ${(e as Error).message}`); } }
  for (const n of older) put(n);
  sync();
  return {
    /** Why the person's change to a note can't be made through this host, or undefined: it's signed, so only a browser
     *  can make its next version. */
    signed: (id: string) => { const c = currentOf(global.of(id)); return c?.person ? "this note is on every host, so it's changed in Memory on the page, not on one host: reload the page if it has no such note" : undefined; },
  };
}
