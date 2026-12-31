// The board's global threads and the records of them (records.ts). What an agent here posts, claims or ends in a thread for
// every host becomes records; what the records make, wherever they came from, is this host's copy of the thread
// (board/store.ts adopt), so its agents read it, are told of it and claim it as any other.
//   - The person's posts there are the ones they signed in the page: `person` has them beside this host's own (board/
//     person.ts), and nothing on this host makes, changes or ends one.
//   - A handle is one host's own: in a global thread it's shown with its place, and a post is for every agent.
import type { Author, Board, GlobalWrite, Post } from "../board/store.ts";
import type { Person, PersonPost } from "../board/person.ts";
import { boardOf, type GBy, type GThread, type Said } from "./records.ts";
import type { Global } from "./store.ts";

/** (what the board shows for the device of a post signed in the page) */
export const SIGNED = "global";
const SCOPE = "global";
/** The person's posts: this host's own, and the signed ones in global threads. */
export function withSigned(person: Person, global: Global, now: () => number = Date.now): Person {
  let seen = -1, posts = new Map<string, PersonPost>();
  // (what's masked in them here; their records never change)
  const masks: ((s: string) => string)[] = [], shown = (s: string) => masks.reduce((x, f) => f(x), s);
  const theirs = () => {
    if (global.rev() === seen) return posts;
    seen = global.rev(); posts = new Map();
    // (of two of theirs with one id, the same one on every host)
    const second = (t: string, was?: PersonPost) => !!was && was.thread < t;
    for (const t of boardOf(global.all(), now()).values()) for (const [i, p] of t.posts.entries()) if (p.by === "person" && !second(t.id, posts.get(p.id))) posts.set(p.id, {
      id: p.id, thread: t.id, title: shown(t.title), scope: SCOPE, to: [], n: i + 1, at: p.at, device: SIGNED, text: shown(p.text), version: p.version,
      ...(p.until !== undefined ? { until: p.until } : {}), ...(p.changed ? { changed: { at: p.changed, device: SIGNED } } : {}), ...(p.ended ? { ended: { ...p.ended, device: SIGNED } } : {}),
    });
    return posts;
  };
  const own = (id: string) => person.get(id);
  return {
    ...person,
    mask(f) { person.mask(f); masks.push(f); seen = -1; },
    all: () => [...person.all(), ...[...theirs().values()].filter((x) => !own(x.id))],
    get: (id) => own(id) ?? theirs().get(id),
    holds: (x) => (x.scope === SCOPE && !own(x.id) ? !x.ended && (x.until === undefined || x.until > now()) : person.holds(x)),
  };
}

export function bridgeBoard(o: { global: Global; board: () => Board; me: () => Said; now?: () => number; log?: (s: string) => void }) {
  const { global } = o, now = o.now ?? Date.now, log = o.log ?? (() => {});
  const author = (b: Exclude<GBy, "person">): Author => "unknown" in b ? { conversation: `key-${b.unknown.slice(1, 13)}/`, place: "a browser that isn't known", claims: true }
    : b.host === o.me().host && b.conversation ? { conversation: b.conversation, ...(b.handle ? { handle: b.handle } : {}) } : { conversation: `${b.host}/${b.conversation ?? ""}`, ...(b.handle ? { handle: b.handle } : {}), place: b.name };
  const by = (b: GBy) => (b === "person" ? { person: true as const } : author(b));
  // (one whose start isn't here: this host's own board may have it, from before it went from the records)
  function adopt(t: GThread) {
    const posts: Omit<Post, "n">[] = t.posts.map((p) => ({ id: p.id, at: p.at, by: by(p.by), kind: p.by === "person" ? "note" : p.kind, text: p.by === "person" ? "" : p.text, ...(p.decided && p.by !== "person" ? { decided: { ...p.decided, device: SIGNED } } : {}) }));
    try { o.board().adopt({ id: t.id, title: t.title, ...(t.noStart ? { noStart: true } : {}), scope: SCOPE, created: t.created, updated: t.updated, posts, ...(t.decides ? { decides: new Map([...t.decides].map(([id, d]) => [id, { ...d, device: SIGNED }])) } : {}), ...(t.claim ? { claim: { by: author(t.claim.by), at: t.claim.at } } : {}), ...(t.done ? { done: { by: by(t.done.by), at: t.done.at } } : {}) }); } catch (e) { log(`[global] ${t.id}: ${(e as Error).message}`); }
  }
  // (kept until a record comes or the claim lapses: with that, another agent's may be the one that holds)
  const claimed = new Map<string, { rev: number; from: number; until: number; l: { by: Author; at: number; until: number }[] }>();
  /** Who claimed a thread, as the records say now: the one that has it first, then those whose claims began later. */
  function claims(id: string) {
    const t = now(), was = claimed.get(id);
    if (was && was.rev === global.rev() && t >= was.from && t < was.until) return was.l;
    const g = boardOf(global.of(id), t, id).get(id), c = g?.claim, l = c ? [c, ...(g!.beaten ?? [])].map((x) => ({ by: author(x.by), at: x.at, until: x.until })) : [];
    claimed.set(id, { rev: global.rev(), from: t, until: Math.min(...l.map((x) => x.until)), l });
    return l;
  }
  // (of one that went, this host's own board has more than what stays of its records)
  const over = (id: string) => global.over(id) || !global.of(id).length;
  const one = (id: string) => { if (!over(id)) for (const t of boardOf(global.of(id), now(), id).values()) adopt(t); };
  const all = () => { for (const t of boardOf(global.all(), now()).values()) if (!over(t.id)) adopt(t); };
  return {
    all, one, claims, /** a thread that went (global/store.ts, clear): a reply would come without what it answers */ over,
    /** once the board is open: what there is, and what comes */
    start() {
      all();
      // (as its file here may lack something: a disk that was full. Asked of each post, by its record: also one of a thread
      //  whose start isn't here has to be there)
      global.onLeave((id, goes, over1) => {
        const posts = goes.filter((k) => k.rec.kind === "post").map((k) => k.rec.data.post as string);
        if (!posts.length) return;
        one(id);
        if (!o.board().leave(id, posts, over1)) throw new Error("this computer's own board doesn't have all of it");
      });
      global.onChange((came) => { if (came.some((k) => k.rec.kind === "browser")) return all(); for (const id of new Set(came.filter((k) => k.rec.kind !== "note").map((k) => k.rec.of))) one(id); });
    },
    write(thread: string, records: GlobalWrite[], who: Author): boolean {
      if (over(thread) && !records.some((r) => r.kind === "post" && r.data.title !== undefined)) return false;
      const me = o.me(), said: Said = { host: me.host, name: me.name, conversation: who.conversation, ...(who.handle ? { handle: who.handle } : {}) };
      // (all of them or none: one refused by the limits leaves the thread as it was)
      if (!global.makeAll(thread, records, said)) return false;
      one(thread);
      return true;
    },
  };
}
