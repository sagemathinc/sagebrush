// Memory's global notes and the records of them (records.ts). What an agent here writes for every host becomes a record;
// what the records say, wherever they came from, becomes this host's copy of the note, so its agents search and read it
// as any other (memory/store.ts).
//   - Only a browser's signature is the person's word. So they change such a note in the page, never through one host
//     (verbs/memory.ts), and a file of this host's that says they confirmed one is an agent's note, which waits for them.
//   - Not in a record: a note's checks and its PR (they'd be looked up with another host's sign-in), and handoffs.
import { type Note, OWN_WORD } from "../memory/read.ts";
import type { Memory } from "../memory/store.ts";
import { agentOf, currentOf, dataOf, type Kept, notesOf, type Said } from "./records.ts";
import type { Global } from "./store.ts";

export function bridgeMemory(o: { global: Global; memory: Memory; /** this host's id and name */ me: () => Said; log?: (s: string) => void }) {
  const { global, memory } = o, log = o.log ?? (() => {});
  let adopting = false;
  const mine = (n: Note) => n.scope === "global" && !n.private && !n.untrusted && n.kind !== "handoff";

  /** A note as an agent's, whatever its file says of the person. */
  const byAgent = ({ pinned: _p, approved: _a, edits: _e, signed: _s, claims: _c, ...n }: Note): Note => ({ ...n, author: { ...n.author, by: "agent" }, provenance: OWN_WORD(n.kind) ? "relayed" : "agent" });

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
        // (what this host knows of its own note and a record doesn't say stays)
        const here = memory.get(id), own = here?.untrusted ? undefined : here;
        adopt({ ...n, ...(own?.checks ? { checks: own.checks } : {}), ...(own?.pr ? { pr: own.pr } : {}) });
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
    global.make("note", n.id, dataOf(n, false, n.updated), by, n.updated, (why) => { no = why; });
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
  for (const n of memory.all()) if (mine(n) && !global.of(n.id).length) {
    // (also where it can't be a record: too large, say)
    adopting = true;
    try { memory.adopt(byAgent(n)); } catch (e) { log(`[global] ${n.id}: ${(e as Error).message}`); } finally { adopting = false; }
    put(n);
  }
  sync();
  return {
    /** Whether there's a record of a note, so the page has it too. */
    has: (id: string) => global.of(id).length > 0,
  };
}
