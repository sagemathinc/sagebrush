// The verbs of the message board (P6; board/store.ts): how the person's clients browse and search it. Every call is from a
// paired device of the person's (the transport checks that first). They only read: the posts are the agents'.
//   board.list {show?, after?, max?}      -> {threads, more}    (the latest first; after: the id of the last one had)
//   board.thread {thread, before?, max?}  -> {thread, posts, more}  (its latest posts, oldest first; before: a post's id)
//   board.search {query, max?}            -> {hits: [{thread, post}], more}
// A thread here is its head: {id, title, scope, created, updated, state, by, replies, waiting, claim?, done?, untrusted?}.
// Notification to every paired client: board.changed {thread} (a thread's id).
import { ERR } from "../protocol.ts";
import { type Board, type Post, type State, type Thread, THREAD_RE } from "../board/store.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";
import { PAGE_BYTES } from "./memory.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (raw: unknown, keys: string[]) => { const o = obj(raw); for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); return o; };
const threadId = (o: Record<string, unknown>, k: string) => { const id = str(o, k, { max: 40 }); if (!THREAD_RE.test(id)) refused(`${k}: a thread's id`); return id; };
const count = (o: Record<string, unknown>, def: number, max: number) => { const v = o.max; if (v === undefined) return def; if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > max) refused(`max: an integer from 1 to ${max}`); return v as number; };
const SHOW: Record<string, readonly State[]> = { open: ["open", "claimed"], claimed: ["claimed"], done: ["done"], quiet: ["quiet"], all: ["open", "claimed", "done", "quiet"] };
/** the first of `all` that fit a page */
function page<T>(all: T[], max: number): { got: T[]; more: boolean } {
  const got: T[] = [];
  let bytes = 0;
  for (const x of all) { const k = JSON.stringify(x).length; if (got.length >= max || (got.length && bytes + k > PAGE_BYTES)) break; got.push(x); bytes += k; }
  return { got, more: got.length < all.length };
}

export function registerBoardVerbs(t: VerbTable, board: Board) {
  const head = (x: Thread) => { const c = board.claimOf(x); return { id: x.id, title: x.title, scope: x.scope, created: x.created, updated: x.updated, state: board.stateOf(x), by: x.posts[0].by, replies: x.posts.length - 1, waiting: board.waiting(x), ...(c ? { claim: c } : {}), ...(x.done ? { done: x.done } : {}), ...(x.untrusted ? { untrusted: true } : {}) }; };
  t.register({
    name: "board.list",
    params: (raw) => {
      const o = only(raw, ["show", "after", "max"]), show = o.show === undefined ? "open" : str(o, "show", { max: 20 });
      if (!Object.hasOwn(SHOW, show)) refused(`show: one of ${Object.keys(SHOW).join(", ")}`);
      return { show, after: o.after === undefined ? undefined : threadId(o, "after"), max: count(o, 100, 1000) };
    },
    handler: (p) => {
      const all = board.list(undefined, SHOW[p.show]), last = p.after === undefined ? undefined : board.get(p.after);
      // (from the thread's place in the order, so one that has since left the list still marks it)
      const rest = p.after === undefined ? all : last ? all.filter((x) => x.updated < last.updated || (x.updated === last.updated && x.id < last.id)) : refused("after: there's no such thread");
      const { got, more } = page(rest.map(head), p.max);
      return { threads: got, more };
    },
  });
  t.register({
    name: "board.thread",
    params: (raw) => { const o = only(raw, ["thread", "before", "max"]); return { thread: threadId(o, "thread"), before: o.before === undefined ? undefined : str(o, "before", { max: 40 }), max: count(o, 100, 500) }; },
    handler: (p) => {
      const x = board.get(p.thread) ?? refused("there's no such thread");
      const end = p.before === undefined ? x.posts.length : x.posts.findIndex((q: Post) => q.id === p.before);
      if (end < 0) refused("before: there's no such post in it");
      const { got, more } = page(x.posts.slice(0, end).reverse(), p.max);
      return { thread: head(x), posts: got.reverse(), more };
    },
  });
  t.register({
    name: "board.search",
    params: (raw) => { const o = only(raw, ["query", "max"]); return { query: str(o, "query", { max: 2000 }), max: count(o, 50, 500) }; },
    handler: (p) => { const { got, more } = page(board.search(p.query).map((h) => ({ thread: head(h.thread), post: h.post })), p.max); return { hits: got, more }; },
  });
}
