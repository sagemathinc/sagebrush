// The verbs of the message board (P6; board/store.ts, board/person.ts): how the person's clients browse and search it, and
// the only way to a post of the person's, which agents take as an instruction. Every call is from a paired device of the
// person's (the transport checks that first), and every such device may already message each conversation here, so one may
// post to all of them too. What makes, changes or ends a post of theirs takes that device from the channel (ctx.peer),
// and refuses a call that has none: the host's own calls, a script's, a peer host's.
//   board.list {show?, after?, max?}      -> {threads, more}    (the latest first; after: the id of the last one had)
//   board.thread {thread, before?, max?}  -> {thread, posts, more}  (its latest posts, oldest first; before: a post's id)
//   board.search {query, max?}            -> {hits: [{thread, post}], more}
//   board.mine {after?}                   -> {posts, more, trouble, limit}   (the person's: which hold, which are in doubt and why;
//                                            limit: what the page says where they post)
//   board.post {text, thread?, title?, scope?, to?, until?}  -> {thread, post}   (thread: a reply; title: a new one)
//   board.edit {post, text?, to?, until?}  -> {post}    (until null: no end date)
//   board.withdraw {post}, board.keep {post, again?}  -> {post}  (keep: one in doubt is theirs after all; one marked as
//                                            ended stays ended, unless again: true, for a button of its own)
//   board.done {thread, done}             -> {thread}   (done: its instructions end; false: open again, without them)
// A post of the person's: {id, n, at, by: {person: true}, text, to, until?, version, holds, device, unpaired?, ended?, doubt?}.
// A thread here is its head: {id, title, scope, created, updated, state, by, replies, waiting, claim?, done?, untrusted?}.
// Notification to every paired client: board.changed {thread} (a thread's id).
import { ERR } from "../protocol.ts";
import type { Device, PersonPost } from "../board/person.ts";
import { type Board, isPerson, type Post, type State, type Thread, THREAD_RE } from "../board/store.ts";
import { type CallContext, CLIENT_KINDS, obj, str, VerbError, type VerbTable } from "../verbs.ts";
import { PAGE_BYTES } from "./memory.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (raw: unknown, keys: string[]) => { const o = obj(raw); for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); return o; };
const threadId = (o: Record<string, unknown>, k: string) => { const id = str(o, k, { max: 40 }); if (!THREAD_RE.test(id)) refused(`${k}: a thread's id`); return id; };
const count = (o: Record<string, unknown>, def: number, max: number) => { const v = o.max; if (v === undefined) return def; if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > max) refused(`max: an integer from 1 to ${max}`); return v as number; };
/** Said where the person posts. */
export const LIMIT = "Agents on this computer run as your own user, so one of them could fake a post of yours.";
/** The paired device that calls, from its channel; no device, no post. */
const deviceOf = (ctx: CallContext | undefined): Device => {
  const p = ctx?.peer, c = ctx?.conn;
  if (!p || !c?.paired || !c.key || c.key !== p.id || !(CLIENT_KINDS as readonly unknown[]).includes(p.kind)) throw new VerbError(ERR.NOT_ALLOWED, "only a device you paired with this computer can do that");
  return { device: c.key };
};
const postId = (o: Record<string, unknown>) => { const id = str(o, "post", { max: 40 }); if (!/^p[0-9a-f]{10}$/.test(id)) refused("post: a post's id"); return id; };
const to = (o: Record<string, unknown>) => { if (o.to !== undefined && !(Array.isArray(o.to) && o.to.every((h) => typeof h === "string"))) refused("to: a list of agents' handles"); return o.to as string[] | undefined; };
const time = (o: Record<string, unknown>) => { if (o.until !== undefined && !Number.isSafeInteger(o.until)) refused("until: a time, in milliseconds"); return o.until as number | undefined; };
const given = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
const SHOW: Record<string, readonly State[]> = { open: ["open", "claimed"], claimed: ["claimed"], done: ["done"], quiet: ["quiet"], all: ["open", "claimed", "done", "quiet"] };
/** the first of `all` that fit a page */
function page<T>(all: T[], max: number): { got: T[]; more: boolean } {
  const got: T[] = [];
  let bytes = 0;
  for (const x of all) { const k = JSON.stringify(x).length; if (got.length >= max || (got.length && bytes + k > PAGE_BYTES)) break; got.push(x); bytes += k; }
  return { got, more: got.length < all.length };
}

/** `paired`: whether a device is still paired (a post by one that no longer is stays, marked, for the person to keep or withdraw) */
export function registerBoardVerbs(t: VerbTable, board: Board, paired: (device: string) => boolean) {
  const mine = (x: PersonPost) => ({ id: x.id, thread: x.thread, title: x.title, scope: x.scope, n: x.n, at: x.at, by: { person: true }, text: x.text, to: x.to, version: x.version, device: x.device, holds: board.person!.holds(x), ...(x.until !== undefined ? { until: x.until } : {}), ...(x.changed ? { changed: x.changed } : {}), ...(x.ended ? { ended: x.ended } : {}), ...(x.doubt ? { doubt: true } : {}), ...(paired(x.changed?.device ?? x.device) ? {} : { unpaired: true }) });
  const shown = (th: Thread, p: Post) => { if (!isPerson(p.by)) return p; const x = board.theirs(th, p); return x ? mine(x) : { ...p, doubt: true, holds: false }; };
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
      const { got, more } = page(x.posts.slice(0, end).reverse().map((q) => shown(x, q)), p.max);
      return { thread: head(x), posts: got.reverse(), more };
    },
  });
  t.register({
    name: "board.search",
    params: (raw) => { const o = only(raw, ["query", "max"]); return { query: str(o, "query", { max: 2000 }), max: count(o, 50, 500) }; },
    handler: (p) => { const { got, more } = page(board.search(p.query).map((h) => ({ thread: head(h.thread), post: shown(h.thread, h.post) })), p.max); return { hits: got, more }; },
  });
  const taken = <T>(r: { ok: true } & T | { ok: false; why: string }): T => (r.ok ? r : refused(r.why));
  t.register({
    name: "board.mine",
    params: (raw) => { const o = only(raw, ["after"]); return { after: o.after === undefined ? undefined : str(o, "after", { max: 40 }) }; },
    handler: (p) => {
      const all = (board.person?.all() ?? []).sort((a, b) => b.at - a.at), live = all.filter((x) => x.doubt || board.person!.holds(x));
      const at = p.after === undefined ? 0 : live.findIndex((x) => x.id === p.after) + 1;
      if (p.after !== undefined && !at) refused("after: it isn't listed any more: ask from the start");
      const { got, more } = page(live.slice(at).map(mine), 1000);
      return { posts: got, more, trouble: board.person?.trouble() ?? null, limit: LIMIT };
    },
  });
  t.register({
    name: "board.post",
    params: (raw) => {
      const o = only(raw, ["text", "thread", "title", "scope", "to", "until"]);
      return given({ text: str(o, "text", { max: 100_000 }), thread: o.thread === undefined ? undefined : threadId(o, "thread"), title: o.title === undefined ? undefined : str(o, "title", { max: 2000 }), scope: o.scope === undefined ? undefined : str(o, "scope", { max: 60 }), to: to(o), until: time(o) });
    },
    handler: (p, ctx) => { const r = taken(board.personPost(p, deviceOf(ctx))); return { thread: head(r.thread), post: mine(r.post) }; },
  });
  t.register({
    name: "board.edit",
    params: (raw) => { const o = only(raw, ["post", "text", "to", "until"]); return { post: postId(o), what: given({ text: o.text === undefined ? undefined : str(o, "text", { max: 100_000 }), to: to(o), until: o.until === null ? null : time(o) }) }; },
    handler: (p, ctx) => ({ post: mine(taken(board.personChange(p.post, p.what, deviceOf(ctx))).post) }),
  });
  t.register({ name: "board.withdraw", params: (raw) => postId(only(raw, ["post"])), handler: (id, ctx) => ({ post: mine(taken(board.personWithdraw(id, deviceOf(ctx))).post) }) });
  t.register({ name: "board.keep", params: (raw) => { const o = only(raw, ["post", "again"]); if (o.again !== undefined && typeof o.again !== "boolean") refused("again: true or false"); return { id: postId(o), again: o.again === true }; }, handler: (p, ctx) => ({ post: mine(taken(board.personKeep(p.id, deviceOf(ctx), p.again)).post) }) });
  t.register({
    name: "board.done",
    params: (raw) => { const o = only(raw, ["thread", "done"]); if (typeof o.done !== "boolean") refused("done: true or false"); return { thread: threadId(o, "thread"), done: o.done as boolean }; },
    handler: (p, ctx) => ({ thread: head(taken(board.personDone(p.thread, p.done, deviceOf(ctx))).thread) }),
  });
}
