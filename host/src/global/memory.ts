// Memory's global notes and the records of them (records.ts). What an agent here writes for every host becomes a record;
// what the records say, wherever they came from, becomes this host's copy of the note, so its agents search and read it
// as any other (memory/store.ts).
//   - Only a browser's signature is the person's word. So they change such a note in the page, never through one host
//     (verbs/memory.ts), and a file of this host's that says they confirmed one is an agent's note, which waits for them.
//   - Not in a record: a note's checks and its PR (they'd be looked up with another host's sign-in), and handoffs.
import { inTurn, type Note, OWN_WORD } from "../memory/read.ts";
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
  /** from before there were records, and replaced here: put away (see below) */
  const away = new Set<string>(), putAway = (n: Note): Note => (away.has(n.id) ? { ...n, archived: true } : n);
  /** notes whose file the disk didn't take as the records have them: this host's agents have them as they were till then */
  const behind = new Set<string>();
  function adopt(n: Note) {
    try { memory.adopt(n); behind.delete(n.id); } catch (e) {
      if (!behind.size) log(`[global] notes for every computer stay as they were in this one's memory, what the person said of them too, until its disk takes them: ${n.id}: ${(e as Error).message}`);
      behind.add(n.id);
    }
  }
  /** What the records say, put into memory: of these notes and those that are behind, or of all. */
  function sync(ids?: Iterable<string>) {
    const was = adopting;
    adopting = true;
    try {
      const said = notesOf(ids ? [...around([...ids, ...behind])].flatMap((x) => global.of(x)) : global.all());
      for (const [id, n] of said) {
        // (what this host knows of its own note and a record doesn't say stays)
        const here = memory.get(id), own = here?.untrusted ? undefined : here;
        adopt({ ...n, ...(own?.checks ? { checks: own.checks } : {}), ...(own?.pr ? { pr: own.pr } : {}) });
      }
      // (one from before there were records that can't be one, or isn't yet)
      for (const id of [...behind]) if (!global.of(id).length) { const n = memory.get(id); if (n) adopt(byAgent(putAway(n))); else behind.delete(id); }
    } finally { adopting = was; }
  }
  /** notes whose record the disk didn't take (full, say): made with the next one it does take, or at the next start */
  const left = new Set<string>();
  let told = false;
  const again = () => { for (const id of [...left]) { const n = memory.get(id); if (!n) left.delete(id); else { put(putAway(n)); if (left.has(id)) return; } } told = false; };
  /** A note of this host's as a record, if there's anything new in it; or why it can't be one. */
  function put(n: Note): string | undefined {
    if (!mine(n)) return;
    const l = global.of(n.id), cur = currentOf(l), words = (x: Note) => JSON.stringify(dataOf(x, false, 0));
    if (cur && words(notesOf(l).get(n.id)!) === words(n)) return;
    const was = agentOf(l), conv = n.source?.conversation, me = o.me();
    const by: Said = was && was.host === me.host ? was : { ...me, ...(conv && /^[\w.-]{1,100}$/.test(conv) ? { conversation: conv } : {}), ...(n.from ? { handle: n.from } : {}) };
    let no: string | undefined;
    try { global.make("note", n.id, dataOf(n, false, n.updated), by, n.updated, (why) => { no = why; }); } catch (e) {
      left.add(n.id);
      if (!told) log(`[global] notes for every computer stay on this one until its disk takes them: ${(e as Error).message}`);
      told = true;
      return `it couldn't be saved: ${(e as Error).message}`;
    }
    left.delete(n.id);
    return no;
  }
  /** Another host's, whose records went to make room: gone here too, or it would seem one from before there were records. */
  function drop(id: string) {
    if (left.has(id)) return;
    try { memory.drop(id); behind.delete(id); } catch (e) { log(`[global] ${id} stays in this computer's memory till its next start: ${(e as Error).message}`); return; }
    for (const x of kin.get(id) ?? []) kin.get(x)?.delete(id);
    kin.delete(id);
  }
  global.onGone((l) => l.forEach(drop));
  memory.onChange((n) => { if (adopting) return; if (!mine(n)) { if (behind.size) { again(); sync([]); } return; } const why = put(n); if (left.size && !left.has(n.id)) again(); sync([n.id]); return why && `${memory.get(n.id)?.version === n.version ? "it's kept, but the other computers don't get it" : "it stays as it was, here too"}: ${why}`; });
  global.onChange((came) => {
    link(came);
    if (came.some((k) => k.rec.kind === "browser")) return sync();
    const ids = came.filter((k) => k.rec.kind === "note").map((k) => k.rec.of);
    if (ids.length) sync(ids);
  });
  link(global.all());
  // (as the host starts: what was written before there were records, or as it stopped.
  //  In the order they were written. One that was replaced here is put away: what replaced it is only an agent's word
  //  now, and both would count)
  for (const n0 of inTurn(memory.all())) if (mine(n0) && !global.of(n0.id).length) {
    if (global.went(n0.id)) { drop(n0.id); continue; }
    if (n0.superseded_by) away.add(n0.id);
    const n = putAway(n0);
    // (also where it can't be a record: too large, say)
    adopting = true;
    try { adopt(byAgent(n)); } finally { adopting = false; }
    put(n);
  }
  sync();
  return {
    /** Whether there's a record of a note, so the page has it too. */
    has: (id: string) => global.of(id).length > 0,
    /** …or will be, once the disk takes it. */
    shared: (id: string) => left.has(id) || global.of(id).length > 0,
    /** what keeps this host from taking part in what's for every host, for the person; or null */
    trouble: () => (left.size ? `${left.size === 1 ? "a note" : `${left.size} notes`} for every computer ${left.size === 1 ? "is" : "are"} on that one only, as its disk took no more (it's full, or can't be written)` : null),
  };
}
