// The verbs of the message board (P6; board/store.ts, board/person.ts): how the person's clients browse and search it, and
// the only way to a post of the person's, which agents take as an instruction. Every call is from a paired device of the
// person's (the transport checks that first), and every such device may already message each conversation here, so one may
// post to all of them too. What makes, changes or ends a post of theirs takes that device from the channel (ctx.peer),
// and refuses a call that has none: the host's own calls, a script's, a peer host's.
//   board.list {show?, after?, max?}      -> {threads, more}    (the latest first; after: the id of the last one had)
//   board.thread {thread, before?, max?}  -> {thread, posts, more}  (its latest posts, oldest first; before: a post's id)
//   board.seen {thread}                   -> {agents: [{conversation, handle?, is: "read"|"part"|"told"|"not", left, at?}], posts:
//                                            {post: [{name, is: "sent"|"held"|"no"|"going", why?}]}}  (how far each agent a
//                                            thread is there for has come with its agents' posts; whom a post went to as a message)
//   board.search {query, max?}            -> {hits: [{thread, post}], more}
//   board.mine {after?}                   -> {posts, more, trouble, limit}   (the person's: which hold, which are in doubt and why;
//                                            limit: what the page says where they post)
//   board.post {text, thread?, title?, scope?, to?, for?, until?, wake?}  -> {thread, post, wakes?, had?, warn?}   (thread: a reply; title: a
//                                            new one; wake: true: as board.wake, at once)
//                                            for, wherever to is: the conversation chosen under each of its names, or null;
//                                            refused if one has another name by now, so a post never goes to whoever has
//                                            the name next
//   board.reach {thread?, scope?, to?, for?}, {post} -> {agents, wakes}  (how many conversations a post there would be for, or one
//                                            of theirs is, and how many of those would be woken: said before the person
//                                            asks for it)
//   board.wake {post}                     -> {post, wakes, had} (one that holds: each conversation it's for starts a turn with
//                                            it, once for each version of it, and not one that was given it as it is;
//                                            had: how many had it, or were woken with it, before)
//   board.proposals {show?, after?, max?} -> {proposals: [{thread, post}], more}   (rules agents suggest: waiting, or all)
//   board.decide {post, keep, text?, seen?}      -> {thread, post, note?, warn?, stands?}  (keep: a decision of the person's in memory,
//                                            in their words if text has any; false: dropped, and the note it was kept as is
//                                            archived; stands: a newer one of theirs that replaced that note, left as it is)
//   board.edit {post, text?, to?, for?, until?, seen?}  -> {post, warn?}    (until null: no end date)
//   board.withdraw {post}, board.keep {post, again?, seen?}  -> {post}  (keep: one in doubt is theirs after all; one marked as
//                                            ended stays ended, unless again: true, for a button of its own)
//   board.done {thread, done}             -> {thread}   (done: its instructions end; false: open again, without them)
// seen: the text the person read when they said yes to it, or began to change it: refused if it reads differently now.
// A post of the person's: {id, n, at, by: {person: true}, text, to, for?, until?, version, holds, device, unpaired?, ended?, doubt?}, and
// one in doubt, or by a device no longer paired, has reads too: its text whole with what doesn't show written out, which is what
// the page shows, as plain text, over the button that keeps it;
// in board.thread, one that holds: seen: {n, of} (of the agents it's for, how many were given it as it is now).
// A proposal: {id, n, at, by, kind, text, keeps, long?, decided?}. keeps: the exact text that keeping it keeps, which is what
// the page shows over the button, whole; long: only the person's own, shorter words can be kept. decided: {how, at, device,
// note?, holds, noRoom?, now?, words?}: holds, whether what it was kept as is in force in memory; noRoom, it is, but the
// person's decisions take up all the room in what agents are given, so they only find it by searching; now, the id of that note, or of the one
// that has replaced it; words, what that one says.
// A thread here is its head: {id, title, scope, created, updated, state, by, replies, asks?: "waits"|"answered", claim?, done?, untrusted?}.
// Notification to every paired client: board.changed {thread} (a thread's id).
import { ERR } from "../protocol.ts";
import type { Device, PersonPost } from "../board/person.ts";
import { FROM, headOf, KEEP_MAX, keepable, keptNote } from "../board/kept.ts";
import type { Memory } from "../memory/store.ts";
import { type Board, isPerson, line, nameOf, PAGE_ONLY, type Post, type State, type Thread, THREAD_RE, SCOPE_RE } from "../board/store.ts";
import { CHAT_ID_RE } from "../chats/log.ts";
import { NO_START } from "../global/records.ts";
import { MASKED } from "../secrets.ts";
import { type CallContext, CLIENT_KINDS, obj, str, VerbError, type VerbTable } from "../verbs.ts";
import { PAGE_BYTES } from "./memory.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (raw: unknown, keys: string[]) => { const o = obj(raw); for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); return o; };
const threadId = (o: Record<string, unknown>, k: string) => { const id = str(o, k, { max: 40 }); if (!THREAD_RE.test(id)) refused(`${k}: a thread's id`); return id; };
const count = (o: Record<string, unknown>, def: number, max: number) => { const v = o.max; if (v === undefined) return def; if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > max) refused(`max: an integer from 1 to ${max}`); return v as number; };
/** Said where the person posts. */
const limitOf = (place = "the computer") => `Agents on ${place} run as your own user, so one of them could fake a post of yours.`;
/** The paired device that calls, from its channel; no device, no post. */
const deviceOf = (ctx: CallContext | undefined): Device => {
  const p = ctx?.peer, c = ctx?.conn;
  if (!p || !c?.paired || !c.key || c.key !== p.id || !(CLIENT_KINDS as readonly unknown[]).includes(p.kind)) throw new VerbError(ERR.NOT_ALLOWED, "only a paired device can do that");
  return { device: c.key };
};
const postId = (o: Record<string, unknown>) => { const id = str(o, "post", { max: 40 }); if (!/^p[0-9a-f]{10}$/.test(id)) refused("post: a post's id"); return id; };
const seen = (o: Record<string, unknown>) => (o.seen === undefined ? undefined : str(o, "seen", { max: 200_000 }));
const same = (seen: string | undefined, now: string | undefined) => { if (seen !== undefined && now !== undefined && seen !== now) refused("it reads differently now than what you were shown: read it again"); };
const to = (o: Record<string, unknown>) => { if (o.to !== undefined && !(Array.isArray(o.to) && o.to.every((h) => typeof h === "string"))) refused("to: a list of agents' names"); return o.to as string[] | undefined; };
/** the conversation chosen under each name of `to` */
const ids = (o: Record<string, unknown>) => { if (o.for !== undefined && !(Array.isArray(o.for) && Array.isArray(o.to) && o.for.length === o.to.length && o.for.every((c) => c === null || (typeof c === "string" && CHAT_ID_RE.test(c))))) refused("for: a conversation's id, or null, for each name in to"); return o.for as (string | null)[] | undefined; };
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

export type BoardWith = {
  /** this computer's name */
  place?: string;
  /** whether a device is still paired (a post by one that no longer is stays, marked, for the person to keep or withdraw) */
  paired(device: string): boolean;
  memory: Pick<Memory, "all" | "get" | "write" | "change" | "given">;
  /** the conversations a post is for, and which of them "wake them now" wakes */
  reach(x: Pick<PersonPost, "scope" | "to"> & { for?: (string | null)[] }): { agents: string[]; wakes: string[] };
  /** a wake of the host's for a conversation, kept until it can go (watches.ts); key: the same one is sent once ("had": it
   *  was already); false: it couldn't be saved */
  wake(chat: string, text: string, key: string): "sent" | "had" | false;
  /** whether that wake was sent before */
  /** who has read a thread, and who was told of it (board/tell.ts) */
  seen?(t: Thread): object;
  woken(chat: string, key: string): boolean;
};

export function registerBoardVerbs(t: VerbTable, board: Board, w: BoardWith) {
  const { paired } = w, LIMIT = limitOf(w.place);
  const wakeKey = (x: PersonPost, chat: string) => `board-${x.id}-v${x.version}-${chat}`;
  /** Wake each conversation a post is for that wasn't given it as it is: how many wakes are on their way now, and how many
   *  had it, or were woken with it, before. */
  function wakeFor(x: PersonPost): { wakes: number; had: number } {
    const n = { wakes: 0, had: 0 }, gave = new Set(board.gaveTo(x));
    for (const chat of w.reach(x).wakes) { if (gave.has(chat)) { n.had++; continue; } const r = w.wake(chat, `[the message board] The person posted ${x.id} in thread ${x.thread} and asks you to act on it now. It comes with this message, unless you were given it before or it no longer holds: then there's nothing more to do for it.`, wakeKey(x, chat)); if (r) n[r === "had" ? "had" : "wakes"]++; }
    return n;
  }
  /** (where the records no longer have its thread's start, this host's own board does) */
  const titleOf = (x: PersonPost) => (x.title === NO_START ? board.get(x.thread)?.title ?? x.title : x.title);
  const mine = (x: PersonPost) => ({ id: x.id, ...(x.doubt || !paired(x.changed?.device ?? x.device) ? { reads: keepable(x.text) } : {}), thread: x.thread, title: titleOf(x), scope: board.called(x.scope), n: x.n, at: x.at, by: { person: true }, text: x.text, to: x.to.map(board.called), ...(x.for && x.to.length ? { for: x.for } : {}), version: x.version, device: x.device, holds: board.person!.holds(x), ...(x.until !== undefined ? { until: x.until } : {}), ...(x.changed ? { changed: x.changed } : {}), ...(x.ended ? { ended: x.ended } : {}), ...(x.doubt ? { doubt: true } : {}), ...(paired(x.changed?.device ?? x.device) ? {} : { unpaired: true }) });
  /** memory's notes, as they're shown (one is compared with a proposal's text, which is masked too) */
  const noted = { get: (id: string) => { const n = w.memory.get(id); return n && w.memory.shown(n); }, all: () => w.memory.shownAll(w.memory.all()) };
  /** A proposal: with the text that would be kept, or with what its note in memory is now. */
  const offered = (p: Post) => { const keeps = keepable(p.text), k = p.decided && keptNote(noted, p); return { ...p, keeps, ...(keeps.length > KEEP_MAX ? { long: true } : {}), ...(p.decided ? { decided: { ...p.decided, holds: !!k?.holds, ...(k?.holds && !w.memory.given(w.memory.get(k.now.id)!) ? { noRoom: true } : {}), ...(k ? { now: k.now.id, words: k.words } : {}) } } : {}) }; };
  const shown = (th: Thread, p: Post) => { if (p.kind === "proposal") return offered(p); if (!isPerson(p.by)) return p; const x = board.theirs(th, p); if (x) return mine(x); return p.ended ? { ...p, thread: th.id, title: th.title, scope: board.called(th.scope), to: [], holds: false, ended: { how: p.ended, at: th.updated } } : { ...p, doubt: true, holds: false }; };
  /** of the conversations one of the person's posts is for, how many were given it, as it is now */
  const seenBy = (id: string) => { const x = board.person!.get(id)!, gave = new Set(board.gaveTo(x)), of = w.reach(x).agents; return { n: of.filter((c) => gave.has(c)).length, of: of.length }; };
  const head = (x: Thread) => { const c = board.claimOf(x); return { id: x.id, title: x.title, scope: board.called(x.scope), created: x.created, updated: x.updated, state: board.stateOf(x), by: x.posts[0].by, replies: x.posts.length - 1, ...((a) => (a ? { asks: a } : {}))(board.asked(x)), ...(c ? { claim: c } : {}), ...(x.done ? { done: x.done } : {}), ...(x.untrusted ? { untrusted: true } : {}) }; };
  t.register({
    name: "board.seen",
    params: (raw) => threadId(only(raw, ["thread"]), "thread"),
    handler: (id) => { const x = board.get(id) ?? refused("there's no such thread"); return w.seen?.(x) ?? { agents: [], posts: {} }; },
  });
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
      return { thread: head(x), posts: got.reverse().map((q) => (!("holds" in q) || !q.holds || !("to" in q) ? q : { ...q, seen: seenBy(q.id) })), more };
    },
  });
  t.register({
    name: "board.search",
    params: (raw) => { const o = only(raw, ["query", "max"]); return { query: str(o, "query", { max: 2000 }), max: count(o, 50, 500) }; },
    handler: (p) => { const { got, more } = page(board.search(p.query).map((h) => ({ thread: head(h.thread), post: shown(h.thread, h.post) })), p.max); return { hits: got, more }; },
  });
  const also = (r: { warn?: string }) => (r.warn ? { warn: r.warn } : {});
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
      const o = only(raw, ["text", "thread", "title", "scope", "to", "for", "until", "wake"]);
      if (o.wake !== undefined && typeof o.wake !== "boolean") refused("wake: true or false");
      return given({ text: str(o, "text", { max: 100_000 }), thread: o.thread === undefined ? undefined : threadId(o, "thread"), title: o.title === undefined ? undefined : str(o, "title", { max: 2000 }), scope: o.scope === undefined ? undefined : str(o, "scope", { max: 60 }), to: to(o), for: ids(o), until: time(o), wake: o.wake as boolean | undefined });
    },
    handler: ({ wake, ...p }, ctx) => { const r = taken(board.personPost(p, deviceOf(ctx))); return { thread: head(r.thread), post: mine(r.post), ...(wake ? wakeFor(r.post) : {}), ...also(r) }; },
  });
  t.register({
    name: "board.edit",
    params: (raw) => { const o = only(raw, ["post", "text", "to", "for", "until", "seen"]); return { post: postId(o), seen: seen(o), what: given({ text: o.text === undefined ? undefined : str(o, "text", { max: 100_000 }), to: to(o), for: ids(o), until: o.until === null ? null : time(o) }) }; },
    handler: (p, ctx) => { const by = deviceOf(ctx); same(p.seen, board.person?.get(p.post)?.text); const r = taken(board.personChange(p.post, p.what, by)); return { post: mine(r.post), ...also(r) }; },
  });
  t.register({ name: "board.withdraw", params: (raw) => postId(only(raw, ["post"])), handler: (id, ctx) => ({ post: mine(taken(board.personWithdraw(id, deviceOf(ctx))).post) }) });
  t.register({ name: "board.keep", params: (raw) => { const o = only(raw, ["post", "again", "seen"]); if (o.again !== undefined && typeof o.again !== "boolean") refused("again: true or false"); return { id: postId(o), again: o.again === true, seen: seen(o) }; }, handler: (p, ctx) => { const by = deviceOf(ctx); { const x = board.person?.get(p.id)?.text; if (x === undefined || p.seen !== keepable(x)) same(p.seen, x); } return { post: mine(taken(board.personKeep(p.id, by, p.again)).post) }; } });
  t.register({
    name: "board.done",
    params: (raw) => { const o = only(raw, ["thread", "done"]); if (typeof o.done !== "boolean") refused("done: true or false"); return { thread: threadId(o, "thread"), done: o.done as boolean }; },
    handler: (p, ctx) => ({ thread: head(taken(board.personDone(p.thread, p.done, deviceOf(ctx))).thread) }),
  });
  t.register({
    name: "board.reach",
    params: (raw) => { const o = only(raw, ["thread", "scope", "to", "for", "post"]); if (o.post !== undefined && Object.keys(o).length > 1) refused("post goes by itself"); return { post: o.post === undefined ? undefined : postId(o), thread: o.thread === undefined ? undefined : threadId(o, "thread"), scope: o.scope === undefined ? undefined : str(o, "scope", { max: 60 }), to: to(o) ?? [], for: ids(o) }; },
    handler: (p) => {
      if (p.post !== undefined) {
        const x = board.person?.get(p.post) ?? refused("there's no such post of yours"), gave = new Set(board.gaveTo(x)), r = w.reach(x);
        return { agents: r.agents.length, wakes: board.person!.holds(x) ? r.wakes.filter((c) => !gave.has(c) && !w.woken(c, wakeKey(x, c))).length : 0 };
      }
      const x = p.thread === undefined ? undefined : board.get(p.thread) ?? refused("there's no such thread");
      if (p.scope !== undefined && (x || !SCOPE_RE.test(p.scope))) refused(x ? "a reply has its thread's scope" : "scope is host, global, or group:<tag>");
      const r = w.reach({ scope: x?.scope ?? p.scope ?? "host", to: p.to, for: p.for });
      return { agents: r.agents.length, wakes: r.wakes.length };
    },
  });
  t.register({
    name: "board.wake",
    params: (raw) => postId(only(raw, ["post"])),
    handler: (id, ctx) => {
      deviceOf(ctx);
      const x = board.person?.get(id) ?? refused("there's no such post of yours");
      if (!board.person!.holds(x)) refused(x.doubt ? "Sagebrush can't vouch for it: keep it or withdraw it first" : "it no longer holds: post a new one");
      return { post: mine(x), ...wakeFor(x) };
    },
  });
  t.register({
    name: "board.proposals",
    params: (raw) => {
      const o = only(raw, ["show", "after", "max"]);
      if (o.show !== undefined && o.show !== "waiting" && o.show !== "all") refused("show: waiting or all");
      return { all: o.show === "all", after: o.after === undefined ? undefined : str(o, "after", { max: 40 }), max: count(o, 100, 500) };
    },
    handler: (p) => {
      const all = board.proposals(p.all);
      let from = 0;
      if (p.after !== undefined) { const r = taken(board.proposal(p.after)); from = all.findIndex((x) => x.post.n < r.post.n); if (from < 0) from = all.length; }
      const { got, more } = page(all.slice(from).map((x) => ({ thread: head(x.thread), post: offered(x.post) })), p.max);
      return { proposals: got, more };
    },
  });
  t.register({
    name: "board.decide",
    params: (raw) => { const o = only(raw, ["post", "keep", "text", "seen"]); if (typeof o.keep !== "boolean") refused("keep: true or false"); if (!o.keep && o.text !== undefined) refused("text goes with keep: true"); return { post: postId(o), keep: o.keep as boolean, text: o.text === undefined ? undefined : str(o, "text", { max: 100_000 }), seen: seen(o) }; },
    handler: (p, ctx) => {
      const by = deviceOf(ctx), { thread, post } = taken(board.proposal(p.post)), was = post.decided;
      if (thread.scope === "global") refused(PAGE_ONLY);
      let k = keptNote(noted, post, thread.id), note = k?.note;
      // (kept before: what it was kept as comes back, so that is what they must have read. A note made just before a stop,
      //  its thread not yet saying so, is in force already: this only writes that down)
      if (p.keep) same(p.seen, note && (was || note.archived) ? k!.words : keepable(post.text));
      if (!p.keep) {
        // (one the person replaced with a newer one since: those are their own words, never archived by this, only named)
        if (note && !k!.replaced && !note.archived) note = taken(w.memory.change(note.id, { archived: true }, { by: "person" })).note;
        const r = was?.how === "dropped" && was.note === note?.id ? { thread, post } : taken(board.decide(post.id, "dropped", by, note?.id));
        return { thread: head(r.thread), post: offered(r.post), ...(note ? { note: w.memory.shown(note) } : {}), ...(k?.replaced && k.holds ? { stands: k.now } : {}) };
      }
      if (k?.replaced) refused(`you've replaced it in memory since, with ${k.now.id}${k.now.archived ? " (archived)" : ""}: change that one there`);
      if (note && p.text !== undefined) refused(`it's kept already, as ${note.id}: change it in memory`);
      if (note?.archived) note = taken(w.memory.change(note.id, { archived: false }, { by: "person" })).note;
      let warn: string | undefined;
      if (!note) {
        // (masked before its first words are cut off: no part of a key is left there)
        const own = p.text === undefined ? undefined : board.mask(p.text), text = keepable(own ?? post.text);
        if (own !== p.text) warn = MASKED;
        if (board.called(thread.scope) !== thread.scope) refused("its group's name has a key Sagebrush knows in it, and notes never hold one");
        if (!text) refused("a decision needs a text");
        if (p.text === undefined && text.length > KEEP_MAX) refused(`it has ${text.length.toLocaleString("en-US")} characters, and your decisions share the room there is in what every agent is given: keep it in your own words, in at most some ${KEEP_MAX.toLocaleString("en-US")}`);
        // (its line is the first words; all of it, and where it's from, are the note's text)
        const first = headOf(text), made = w.memory.write({ kind: "decision", scope: thread.scope, description: first, body: `${first !== text ? `${text}\n\n` : ""}${FROM(post.id, thread.id)} proposed by ${nameOf(post.by)}.)` }, { by: "person" });
        if (!made.ok) {
          // (a note with the same first words: whose it is decides what the person can do about it)
          const id = /^that's already kept as ([^\s;]+);/.exec(made.why)?.[1], n = id === undefined ? undefined : w.memory.get(id);
          return refused(!n ? made.why : n.provenance === "confirmed" ? `a decision of yours, ${n.id}, starts with the same words: change that one in memory, or keep this in other words` : `an agent has written the same words to memory as ${n.id}, but you haven't confirmed them, so they hold for no one: confirm that note in memory, or keep this in other words`);
        }
        note = made.note; warn = [warn, made.warn].filter(Boolean).join("; ") || undefined;
      }
      const r = was?.how === "kept" && was.note === note.id ? { thread, post } : taken(board.decide(post.id, "kept", by, note.id));
      return { thread: head(r.thread), post: offered(r.post), note: w.memory.shown(note), ...(warn ? { warn } : {}) };
    },
  });
}
