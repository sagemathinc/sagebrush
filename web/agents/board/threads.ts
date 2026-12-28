// The threads as the board's view (view.ts) has them, in the page's memory only: of each one read lately the last answer of
// its host, so that it's shown at once when it's opened; and the first ones of the list, read before they're opened.
//
// - Every opening asks the host all the same: what is kept is what it said last, never what is so. So nothing that depends on
//   the time or on who is connected is kept with it (how many have read a post), and what has a date is looked at again as
//   it's shown (`asNow`).
// - Every question has a number, and an answer never takes the place of that to a later one, whichever way it went.
// - It goes with its host: one forgotten, one that let this browser go, or the page's own once nobody is signed in.
// - It goes with the bundle of the view, and asks nothing of the page but what the page always had (`Boards.call`): a page
//   that was opened before an update gets the new view. It may not hear of a removal during redial, so there what
//   is kept goes as soon as its host isn't connected.
import type { Answer, Boards, Head, Post } from "./data";
import { EVERY, GONE } from "./data";

/** A thread as its host answered: its head and its latest posts (`more`: it has earlier ones), and when that was. */
export type Page = { thread: Head; posts: Post[]; more: boolean; at: number };
export { GONE };
/** the threads kept, at most, and their characters together, as JSON; how many are read ahead, and how many of those at once
 *  from one host; for how long the answer to that is the opening's own (ms) */
const KEPT = 80, KEPT_SIZE = 4_000_000, AHEAD = 8, AT_ONCE = 4, JUST = 2000;

/** What was so at `at`, as it is now: a post whose date has passed since holds no more, so nobody gets it any more, and
 *  neither does a claim. */
export const asNow = (x: Post, at: number, now = Date.now()): Post => (x.holds && x.until && x.until > at && x.until <= now ? { ...x, holds: false, seen: undefined } : x);
export const headNow = (t: Head, at: number, now = Date.now()): Head => (t.state === "claimed" && t.claim && t.claim.until > at && t.claim.until <= now ? { ...t, state: "open", claim: undefined } : t);

type Asks = Pick<Boards, "call" | "all" | "get"> & Partial<Pick<Boards, "waiting" | "tracksRemoval">>;
export function openThreads(boards: Asks) {
  const kept = new Map<string, { page: Page; size: number }>(), ready = new Map<string, Promise<Answer<Page>>>();
  /** the questions under way about each thread: how many, and the answer to the latest of them that was answered */
  const asked = new Map<string, { n: number; last?: { nth: number; r: Answer<Page> } }>();
  let nth = 0;
  const keyOf = (host: string, thread: string) => `${host}/${thread}`;
  /** Whether what a host said may still be shown. */
  const ours = (host: string) => { const b = boards.get(host); return !!b && (host === EVERY || !boards.tracksRemoval ? b.on : !b.removed); };

  function keep(key: string, p: Page) {
    const page = { ...p, posts: p.posts.map(({ seen: _, ...x }) => x) }, size = JSON.stringify(page).length;
    kept.delete(key);
    // (an answer read ahead is kept as long as this is, and no longer)
    if (size > KEPT_SIZE / 4) { ready.delete(key); return; }
    kept.set(key, { page, size });
    let all = 0;
    for (const x of kept.values()) all += x.size;
    for (const [k, x] of kept) { if (kept.size <= KEPT && all <= KEPT_SIZE) break; kept.delete(k); ready.delete(k); all -= x.size; }
  }
  /** (the page's own board answers for itself, at once: how many have each post is asked by itself, `board.seen`) */
  const ask = (host: string, params: object) => boards.call<Omit<Page, "at">>(host, "board.thread", host === EVERY ? { ...params, seen: false } : params);
  /** Its latest posts, `least` of them, and back to number `from()`. */
  async function whole(host: string, thread: string, least: number, from: () => number): Promise<Answer<Page>> {
    const at = Date.now(), r = await ask(host, { thread, max: least });
    if (!("ok" in r)) return r;
    let { posts, more } = r.ok;
    while (more && posts.length && posts[0].n > from()) {
      const o = await ask(host, { thread, max: 500, before: posts[0].id });
      // (no answer: those are left out, with the button that asks for them again)
      if ("no" in o && o.no === GONE) return o;
      if (!("ok" in o) || !o.ok.posts.length) break;
      posts = [...o.ok.posts, ...posts]; more = o.ok.more;
    }
    return { ok: { thread: r.ok.thread, posts, more, at } };
  }
  /** Read it. `take`: as it's opened, so the reading ahead that is under way, or was just now, is this one. */
  function read(host: string, thread: string, { least = 100, from = () => Infinity, take = false }: { least?: number; from?: () => number; take?: boolean } = {}): Promise<Answer<Page>> {
    const key = keyOf(host, thread), early = ready.get(key);
    ready.delete(key);
    if (take && early) return early;
    const mine = ++nth, q = asked.get(key) ?? { n: 0 };
    asked.set(key, q); q.n++;
    return whole(host, thread, least, from).then((r): Answer<Page> => {
      // (its host was forgotten meanwhile, or let this browser go, or the person signed out)
      if (asked.get(key) !== q || !ours(host)) return "ok" in r ? { no: "That host isn't paired with this browser any more." } : r;
      if (q.last && q.last.nth > mine) return q.last.r;
      const gone = !("ok" in r) && r.no === GONE;
      if ("ok" in r || gone) q.last = { nth: mine, r };
      if ("ok" in r) keep(key, r.ok); else if (gone) kept.delete(key);
      return r;
    }).finally(() => { if (!--q.n && asked.get(key) === q) asked.delete(key); });
  }
  /** Earlier posts of it were read, those before its first (`before`). */
  function earlier(host: string, thread: string, before: string, posts: Post[], more: boolean) {
    const key = keyOf(host, thread), was = kept.get(key)?.page;
    if (was?.posts[0]?.id === before) keep(key, { ...was, posts: [...posts, ...was.posts], more });
  }

  // ---- before it's opened
  const ahead1 = new Map<string, number>();
  /** The person will probably open this one (the pointer is on it, say): read now, unless there's something to show, or
   *  enough is being read ahead. */
  function early(host: string, thread: string) {
    const key = keyOf(host, thread), b = boards.get(host), n = (x: number) => ahead1.set(host, (ahead1.get(host) ?? 0) + x);
    if (!b?.on || b.removed !== false || !b.has || (ahead1.get(host) ?? 0) >= AT_ONCE || kept.has(key) || ready.has(key) || asked.has(key) || boards.waiting?.(host) === Infinity) return;
    n(1);
    const r = read(host, thread), over = () => { if (ready.get(key) === r) ready.delete(key); };
    ready.set(key, r);
    void r.then((x) => { n(-1); if ("ok" in x) setTimeout(over, JUST); else over(); });
  }
  let next: { host: string; thread: string }[] = [], stepping: ReturnType<typeof setTimeout> | undefined;
  /** The first ones of the list: read quietly, a few at a time, while nothing else waits for that host. (Not in a page that
   *  can't say whether something does.) */
  function ahead(l: { host: string; thread: string }[]) {
    clearTimeout(stepping);
    next = boards.waiting ? l.slice(0, AHEAD).filter((x) => !kept.has(keyOf(x.host, x.thread))) : [];
    if (next.length) stepping = setTimeout(step, 150);
  }
  function step() {
    next = next.filter(({ host, thread }) => {
      if (!boards.get(host)?.on) return false;
      const n = ahead1.get(host) ?? 0;
      if (n >= AT_ONCE || boards.waiting!(host) > n) return true;
      early(host, thread);
      return false;
    });
    if (next.length) stepping = setTimeout(step, 150);
  }

  /** Nothing of these is there any more, nor of what is still on its way. */
  function drop(which: (key: string) => boolean) { for (const m of [kept, ready, asked]) for (const k of [...m.keys()]) if (which(k)) m.delete(k); }
  /** A host's board changed, one thread of it or all: an answer from before is no opening's own. And what is kept goes with
   *  its host. */
  function changed(host: string | null, thread?: string, gone?: boolean) {
    if (gone && host && thread) drop((k) => k === keyOf(host, thread));
    for (const k of [...ready.keys()]) if (host === null || (thread === undefined ? k.startsWith(`${host}/`) : k === keyOf(host, thread))) ready.delete(k);
    drop((k) => !ours(k.slice(0, k.indexOf("/"))));
  }
  /** What is kept of it. */
  function get(host: string, thread: string) {
    if (!ours(host)) drop((k) => k.startsWith(`${host}/`));
    return kept.get(keyOf(host, thread))?.page;
  }
  return { get, read, ask, earlier, early, ahead, changed, clear() { clearTimeout(stepping); next = []; drop(() => true); } };
}
