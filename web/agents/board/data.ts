// The message boards of the person's computers (host/docs/board.md), as the Agents page has them: for each computer it's
// connected to, the open threads, the person's own posts that hold or are in doubt, and the rules that wait for them.
// Small, as the page has it from its start (the sidebar's row says how many threads need the person); the board itself
// (view.ts) is a file of its own, fetched when it's first opened.
//
// Nothing of a board is kept in this browser but a draft in the tab's own storage (sign-out.ts takes that away), and what
// changes comes one thread at a time (board.changed), never the whole list again.
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { HostLink } from "../page/host-live";
import { awayWords, needsUpdate } from "../page/host-state";

export type Who = { person: true } | { conversation: string; handle?: string; /** in a thread for every host: where it is */ place?: string; /** …and whether that is this browser, where it's known */ here?: boolean; /** it says it's the person, which isn't known */ claims?: true };
export type Head = { id: string; title: string; scope: string; created: number; updated: number; state?: "open" | "claimed" | "done" | "quiet"; by: Who; replies?: number; /** what became of the questions agents asked there */ asks?: "waits" | "answered"; /** …as a host from before that says it: one waits */ waiting?: boolean; claim?: { by: Who; at: number; until: number }; done?: { by: Who; at: number }; untrusted?: boolean };
export type Post = {
  id: string; n: number; at: number; by: Who; text: string;
  kind?: "note" | "question" | "proposal";
  /** a proposal: the exact text that would be kept, and what the person made of it */
  keeps?: string; long?: boolean; decided?: { how: "kept" | "dropped"; at: number; note?: string; holds: boolean; noRoom?: boolean; now?: string; words?: string };
  /** the person's */
  /** one to say yes or no to: its text with what doesn't show written out */
  reads?: string;
  thread?: string; title?: string; scope?: string; to?: string[]; until?: number; version?: number; holds?: boolean; unpaired?: boolean; doubt?: boolean; changed?: { at: number }; ended?: { at: number; how: "withdrawn" | "done" };
  /** in a thread an agent began: "answer", said once to those it's for; "rule", marked as an instruction; neither: from before
   *  that was asked, an instruction */
  as?: "answer" | "rule"; reply?: boolean; seen?: { n: number; of: number; /** of the others: being woken with it now (a host since 48.1) */ waking?: number };
};
export const isPerson = (w: Who): w is { person: true } => "person" in w;
export type Note = { id: string; kind: string; scope: string; description: string; body: string; updated: number; author?: { by: string }; provenance?: string };

/** One computer's board. */
export type Board = {
  id: string; name: string; on: boolean;
  /** whether that computer has a board (an older host has none); undefined until it said */
  has?: boolean;
  loaded: boolean; failed?: string; /** it isn't connected: why, in words, and whether it needs an update */ readonly away: string; readonly old: boolean;
  threads: Map<string, Head>; more: boolean;
  /** the threads that ended, the latest first, and whether there are older ones */
  ended: Head[]; endedMore: boolean;
  mine: Post[]; proposals: { thread: Head; post: Post }[];
  trouble: string | null; limit: string;
  /** it knows an answer from an instruction, and who has read what */
  answers?: boolean;
};
/** Who of a thread's agents has come how far with it (board.seen), and whom its posts went to as a message. */
export type Seen = { agents: { conversation: string; handle?: string; is: "read" | "part" | "told" | "not"; left: number }[]; posts: Record<string, { name: string; is: "sent" | "held" | "no" | "going"; why?: string }[]> };
const NO_METHOD = -32601, PAGE = 200;
/** how many of the ended threads are read with the open ones */
const ENDED = 50;
/** when a thread ended (one that did may have had replies since) */
export const endedAt = (t: Head) => t.done?.at ?? t.updated;
/** the board for every agent on every host: the page's own */
export const EVERY = "global";

/** What became of the questions in a thread. They're for agents, never for the person: those come in the agent's own chat. */
export const asksOf = (t: Head) => (t.state === "done" ? undefined : t.asks ?? (t.waiting ? "waits" as const : undefined));
/** The threads of a board that need the person: a rule waits, or a post may not be theirs. */
export function needs(b: Board): Map<string, { rules?: number; doubt?: true }> {
  const out = new Map<string, { rules?: number; doubt?: true }>(), at = (id: string) => { let x = out.get(id); if (!x) out.set(id, (x = {})); return x; };
  for (const p of b.proposals) { const x = at(p.thread.id); x.rules = (x.rules ?? 0) + 1; }
  for (const p of b.mine) if (p.doubt) at(p.thread!).doubt = true;
  return out;
}

export type BoardsOptions = {
  /** this browser's computers, or null while it isn't known whose they are */
  hosts: () => HostRecord[] | null;
  link: (r: HostRecord) => HostLink;
  open: (r: HostRecord, quiet?: boolean) => Promise<boolean>;
  /** a computer's board changed: a thread's id, or all of it */
  changed: (host: string | null, thread?: string) => void;
  /** what the page has of its own ("global", page/global.ts) and so isn't listed once more for each computer that has it */
  hide?: { thread: (t: Head) => boolean; note: (n: Note) => boolean };
};
export type Answer<T = any> = { ok: T } | { no: string; /** it may have done it: no answer came */ unsure?: true };
export function openBoards(o: BoardsOptions) {
  if (o.hide) {
    const say = o.changed, { thread } = o.hide;
    o = { ...o, changed: (h, t) => { for (const b of boards.values()) if (b.id !== EVERY) { for (const x of b.threads.values()) if (thread(x)) b.threads.delete(x.id); b.ended = b.ended.filter((t) => !thread(t)); b.mine = b.mine.filter((p) => !thread({ id: p.thread!, scope: p.scope! } as Head)); b.proposals = b.proposals.filter((p) => !thread(p.thread)); } say(h, t); } };
  }
  /** (as above, in what a computer answers) */
  const own = (host: string, r: any) => {
    if (!o.hide || host === EVERY || !r) return r;
    const { thread, note } = o.hide;
    return { ...r, ...(Array.isArray(r.threads) ? { threads: r.threads.filter((t: Head) => !thread(t)), last: r.threads.at(-1)?.id, read: r.threads.length } : {}), ...(Array.isArray(r.hits) ? { hits: r.hits.filter((x: { thread: Head }) => !thread(x.thread)) } : {}), ...(Array.isArray(r.notes) ? { notes: r.notes.filter((n: Note) => !note(n)) } : {}) };
  };
  const boards = new Map<string, Board>(), off = new Map<string, () => void>(), asked = new Map<string, Set<string>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>(), late = new Set<string>(), retry = new Map<string, { n: number; timer: ReturnType<typeof setTimeout> }>();
  async function call<T = any>(host: string, method: string, params: unknown = {}, ms?: number): Promise<Answer<T>> {
    const r = o.hosts()?.find((x) => x.id === host), l = r && o.link(r);
    if (!r || !l) return { no: "That host isn't paired with this browser any more." };
    if (!l.client && !(await o.open(r))) return { no: `${r.name} is offline${l.down ? ` (${l.down})` : ""}.` };
    if (!l.client) return { no: `${r.name} is offline.` };
    const a = await l.client.call(method, params, ms);
    if (a.error) return { no: a.error.code === NO_METHOD ? `${r.name} runs an older host program, which can't do this yet.` : a.error.message };
    if (a.closed || a.timeout) return { no: `No answer from ${r.name}.`, unsure: true };
    return { ok: own(host, a.result) as T };
  }
  /** The person's own posts on one computer's board, every page of them, as one answer. (A page that can't go on, as its
   *  last post left the list meanwhile: read from the start again.) */
  async function mineOf(ask: (params: object) => Promise<any>): Promise<any> {
    for (let from = 0; ; from++) {
      const posts = new Map<string, Post>();
      for (let r = await ask({}); ; ) {
        if (r.error && posts.size && from < 3) break;
        if (!r.result) return r;
        const had = posts.size, l = r.result.posts as Post[];
        for (const p of l) posts.set(p.id, p);
        // (at most what a host can hold of them)
        if (r.result.more !== true || posts.size === had || posts.size > 25_000) return { ...r, result: { ...r.result, posts: [...posts.values()] } };
        r = await ask({ after: l.at(-1)!.id });
      }
    }
  }
  async function load(id: string) {
    const b = boards.get(id), l = o.hosts()?.find((x) => x.id === id);
    if (!b || !l) return;
    const c = o.link(l).client;
    if (!c) return;
    clearTimeout(retry.get(id)?.timer); late.delete(id);
    const [open, over, mine, rules] = await Promise.all([c.call("board.list", { max: PAGE }), c.call("board.list", { show: "done", max: ENDED }), mineOf((p) => c.call("board.mine", p)), c.call("board.proposals", { max: PAGE })]);
    if (boards.get(id) !== b) return;
    if (open.error?.code === NO_METHOD) { b.has = false; b.loaded = true; o.changed(id); return; }
    const why = [open, over, mine, rules].map((x) => x.error?.message ?? (x.closed || x.timeout ? "no answer" : "")).find(Boolean);
    if (why) {
      // (still connected, and it didn't answer: asked again, less and less often)
      const n = (retry.get(id)?.n ?? 0) + 1;
      b.failed = why; retry.set(id, { n, timer: setTimeout(() => void load(id), Math.min(60_000, 2500 * 2 ** n)) }); o.changed(id); return;
    }
    retry.delete(id);
    const a = open.result as { threads: Head[]; more: boolean }, m = mine.result as { posts: Post[]; trouble: string | null; limit: string; answers?: boolean }, e = over.result as { threads: Head[]; more: boolean }, p = rules.result as { proposals: { thread: Head; post: Post }[] };
    Object.assign(b, { has: true, loaded: true, failed: undefined, threads: new Map(a.threads.map((t) => [t.id, t])), more: a.more, ended: e.threads.sort((x, y) => endedAt(y) - endedAt(x)), endedMore: e.more, mine: m.posts, trouble: m.trouble, limit: m.limit, answers: m.answers === true, proposals: p.proposals });
    o.changed(id);
    // (a thread changed while it was being read)
    if (late.has(id)) void load(id);
  }
  /** One thread changed: its head again, and the person's posts or the rules where it has any. */
  async function one(id: string, thread: string) {
    const b = boards.get(id);
    if (b?.has === undefined) late.add(id);
    if (!b?.has) return;
    const r = await call<{ thread: Head; posts: Post[] }>(id, "board.thread", { thread, max: 20 });
    if (boards.get(id) !== b || !("ok" in r)) return;
    const t = r.ok.thread, new1 = r.ok.posts;
    if (t.state === "open" || t.state === "claimed") b.threads.set(t.id, t); else b.threads.delete(t.id);
    b.ended = [...b.ended.filter((x) => x.id !== t.id), ...(t.state === "done" ? [t] : [])].sort((x, y) => endedAt(y) - endedAt(x)).slice(0, 4 * ENDED);
    const mine = b.mine.some((x) => x.thread === thread) || isPerson(t.by) || new1.some((x) => isPerson(x.by)), rules = b.proposals.some((x) => x.thread.id === thread) || new1.some((x) => x.kind === "proposal");
    const [m, p] = await Promise.all([mine ? mineOf(async (p) => { const r = await call(id, "board.mine", p); return "ok" in r ? { result: r.ok } : { error: r.no }; }) : null, rules ? call(id, "board.proposals", { max: PAGE }) : null]);
    if (boards.get(id) !== b) return;
    if (m?.result) { b.mine = m.result.posts; b.trouble = m.result.trouble; }
    if (p && "ok" in p) b.proposals = p.ok.proposals;
    o.changed(id, thread);
  }
  /** (several at once are asked for together, a moment later) */
  function soon(id: string, thread: string) {
    const s = asked.get(id) ?? new Set();
    asked.set(id, s.add(thread));
    if (!timers.has(id)) timers.set(id, setTimeout(() => { timers.delete(id); const l = [...(asked.get(id) ?? [])]; asked.delete(id); if (l.length > 8) void load(id); else for (const t of l) void one(id, t); }, 250));
  }
  // (the page's own is there, or soon)
  const isOn = (id: string, l: HostLink) => !!l.client || (id === EVERY && !l.down);
  /** The computers there are now: a new one's board is read once it's connected; one gone takes its board with it. */
  function sync() {
    const l = o.hosts() ?? [];
    for (const id of [...boards.keys()]) if (!l.some((r) => r.id === id)) { boards.delete(id); off.get(id)?.(); off.delete(id); clearTimeout(timers.get(id)); timers.delete(id); asked.delete(id); clearTimeout(retry.get(id)?.timer); retry.delete(id); late.delete(id); }
    for (const r of l) {
      const was = boards.get(r.id), link = o.link(r);
      if (was) { was.name = r.name; continue; }
      const b: Board = { id: r.id, name: r.name, on: isOn(r.id, link), get away() { return awayWords(this.name, link); }, get old() { return needsUpdate(link); }, loaded: false, threads: new Map(), more: false, ended: [], endedMore: false, mine: [], proposals: [], trouble: null, limit: "" };
      boards.set(r.id, b);
      let gen = -1;
      // (signed out: nothing of the page's own stays)
      const state = () => { b.on = isOn(r.id, link); if (r.id === EVERY && !link.client) Object.assign(b, { loaded: false, has: undefined, more: false, threads: new Map(), ended: [], endedMore: false, mine: [], proposals: [] }); if (!link.client) b.failed = link.down; else if (link.gen !== gen) { gen = link.gen; b.failed = undefined; void load(r.id); } o.changed(r.id); };
      const notify = (m: string, p: any) => { if (m === "board.changed" && typeof p?.thread === "string") soon(r.id, p.thread); else if (m === "memory.note" && b.has && p?.note?.kind === "decision") o.changed(r.id, "memory"); };
      let said = b.away;
      const tried = () => { if (said !== (said = b.away)) o.changed(r.id); };
      link.state.add(state); link.notify.add(notify); link.tried.add(tried);
      off.set(r.id, () => { link.state.delete(state); link.notify.delete(notify); link.tried.delete(tried); });
      if (link.client) state();
    }
    o.changed(null);
  }
  return { sync, call, load, all: () => [...boards.values()], get: (id: string) => boards.get(id), ensure: (quiet = false) => { for (const r of o.hosts() ?? []) if (!o.link(r).client) void o.open(r, quiet); }, need: () => [...boards.values()].reduce((n, b) => n + needs(b).size, 0), /** when each thread that an agent ended after `since` did */ ended: (since: number) => [...boards.values()].flatMap((b) => b.ended.filter((t) => endedAt(t) > since && !(t.done && isPerson(t.done.by))).map(endedAt)) };
}
export type Boards = ReturnType<typeof openBoards>;
