// The message boards of the person's computers (host/docs/board.md), as the Agents page has them: for each computer it's
// connected to, the open threads, the person's own posts that hold or are in doubt, and the rules that wait for them.
// Small, as the page has it from its start (the sidebar's row says how many threads need the person); the board itself
// (view.ts) is a file of its own, fetched when it's first opened.
//
// Nothing of a board is kept in this browser but a draft in the tab's own storage (sign-out.ts takes that away), and what
// changes comes one thread at a time (board.changed), never the whole list again. The page's memory has the threads read
// last as they were read (`Kept`), so that one is shown at once when it's opened, and read again behind that: they go with
// the board they're of.
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { HostLink } from "../page/host-live";

export type Who = { person: true } | { conversation: string; handle?: string; /** in a thread for every host: where it is */ place?: string; /** it says it's the person, which isn't known */ claims?: true };
export type Head = { id: string; title: string; scope: string; created: number; updated: number; state?: "open" | "claimed" | "done" | "quiet"; by: Who; replies?: number; waiting?: boolean; claim?: { by: Who; at: number; until: number }; done?: { by: Who; at: number }; untrusted?: boolean };
export type Post = {
  id: string; n: number; at: number; by: Who; text: string;
  kind?: "note" | "question" | "proposal";
  /** a proposal: the exact text that would be kept, and what the person made of it */
  keeps?: string; long?: boolean; decided?: { how: "kept" | "dropped"; at: number; note?: string; holds: boolean; noRoom?: boolean; now?: string; words?: string };
  /** the person's */
  /** one to say yes or no to: its text with what doesn't show written out */
  reads?: string;
  thread?: string; title?: string; scope?: string; to?: string[]; until?: number; version?: number; holds?: boolean; unpaired?: boolean; doubt?: boolean; changed?: { at: number }; ended?: { at: number; how: "withdrawn" | "done" }; seen?: { n: number; of: number };
};
export const isPerson = (w: Who): w is { person: true } => "person" in w;
export type Note = { id: string; kind: string; scope: string; description: string; body: string; updated: number; author?: { by: string }; provenance?: string };

/** One computer's board. */
export type Board = {
  id: string; name: string; on: boolean;
  /** whether that computer has a board (an older host has none); undefined until it said */
  has?: boolean;
  loaded: boolean; failed?: string;
  threads: Map<string, Head>; more: boolean;
  mine: Post[]; proposals: { thread: Head; post: Post }[];
  trouble: string | null; limit: string;
};
/** A thread: its head and its latest posts (`more`: it has earlier ones). */
export type Page = { thread: Head; posts: Post[]; more: boolean };
/** …as it was last read: when (performance.now()), and by which reading; `sure`: nothing was heard since that would change
 *  it; `whole`: with all the posts that are shown at first, not only the last few. */
export type Kept = Page & { at: number; nth: number; sure: boolean; whole: boolean; size: number };
type Given = Record<string, { n: number; of: number }>;
const NO_METHOD = -32601, PAGE = 200;
/** the threads kept, at most, and their characters together; what's shown of one at first; how many are read ahead, and how
 *  many of those at once */
const KEPT = 80, KEPT_SIZE = 4_000_000, FIRST = 100, AHEAD = 8, AT_ONCE = 4;
/** (a host's words, and the page's own) */
export const GONE = "there's no such thread";
/** the board for every agent on every host: the page's own */
export const EVERY = "global";

/** The threads of a board that need the person: a question waits, a rule waits, or a post may not be theirs. */
export function needs(b: Board): Map<string, { question?: true; rules?: number; doubt?: true }> {
  const out = new Map<string, { question?: true; rules?: number; doubt?: true }>(), at = (id: string) => { let x = out.get(id); if (!x) out.set(id, (x = {})); return x; };
  for (const t of b.threads.values()) if (t.waiting && t.state !== "done") at(t.id).question = true;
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
    o = { ...o, changed: (h, t) => { for (const b of boards.values()) if (b.id !== EVERY) { for (const x of b.threads.values()) if (thread(x)) b.threads.delete(x.id); b.mine = b.mine.filter((p) => !thread({ id: p.thread!, scope: p.scope! } as Head)); b.proposals = b.proposals.filter((p) => !thread(p.thread)); } say(h, t); } };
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
    if (!l.client && !(await o.open(r))) return { no: `${r.name} isn't connected${l.down ? ` (${l.down})` : ""}.` };
    if (!l.client) return { no: `${r.name} isn't connected.` };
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
  // ---- the threads read last
  const kept = new Map<string, Kept>(), reading = new Map<string, { least: number; answer: Promise<Answer<Page>> }>(), heard = new Map<string, number>(), fell = new Map<string, number>();
  let nth = 0;
  /** Nothing of a computer's threads is kept any more, nor of what is still on its way; or of one of them. */
  function drop(host: string) { fell.set(host, ++nth); for (const m of [kept, reading, heard]) for (const k of [...m.keys()]) if (k.startsWith(`${host}/`)) m.delete(k); }
  /** It may have changed since it was read (all of that computer's: nothing was heard from it for a while). */
  function unsure(host: string, thread?: string) {
    for (const k of thread === undefined ? [...kept.keys(), ...reading.keys()].filter((x) => x.startsWith(`${host}/`)) : [`${host}/${thread}`]) { const x = kept.get(k); if (x) x.sure = false; if (reading.has(k)) heard.set(k, ++nth); }
  }
  /** A thread as it was last read, if it's kept; never one the page has as its own. */
  const page = (host: string, thread: string): Kept | undefined => { const k = kept.get(`${host}/${thread}`); return k && !(o.hide && host !== EVERY && o.hide.thread(k.thread)) ? k : undefined; };
  function keep(key: string, x: Kept) {
    kept.delete(key);
    if (x.size > KEPT_SIZE / 4) return;
    kept.set(key, x);
    let size = 0;
    for (const y of kept.values()) size += y.size;
    for (const [k, y] of kept) { if (kept.size <= KEPT && size <= KEPT_SIZE) break; kept.delete(k); size -= y.size; }
  }
  const sizeOf = (l: Post[]) => l.reduce((n, p) => n + 400 + (p.text?.length ?? 0) + (p.keeps?.length ?? 0) + (p.reads?.length ?? 0), 0);
  /** Read a thread: `least` posts of it, all that is kept of it, and back to the post at `from`. `join`: a reading that is
   *  under way will do (never after something was done to it, which that one may not have). */
  function read(host: string, thread: string, { least = FIRST, from = Infinity, join = false }: { least?: number; from?: number; join?: boolean } = {}): Promise<Answer<Page>> {
    const key = `${host}/${thread}`, going = reading.get(key);
    if (join && going && going.least >= least) return going.answer;
    // (a long one whose earlier posts were asked for: only its last ones, unless it's the one that's shown, which says `from`)
    const mine = ++nth, had = kept.get(key), was = had && had.posts.length <= 2 * FIRST ? had : undefined, back = Math.min(from, was?.posts[0]?.n ?? Infinity);
    const answer = (async (): Promise<Answer<Page>> => {
      const r = await call<Page>(host, "board.thread", { thread, max: Math.min(500, Math.max(least, was ? was.posts.length + 20 : had ? FIRST : 0)) });
      if (!("ok" in r)) { if (r.no === GONE) kept.delete(key); return r; }
      let { posts, more } = r.ok;
      while (more && posts.length && posts[0].n > back) {
        const o1 = await call<Page>(host, "board.thread", { thread, max: 500, before: posts[0].id });
        // (no answer: those are left out, with the button that asks for them again)
        if (!("ok" in o1) || !o1.ok.posts.length) break;
        posts = [...o1.ok.posts, ...posts]; more = o1.ok.more;
      }
      if (!boards.has(host) || (fell.get(host) ?? 0) > mine) return { no: "That host isn't paired with this browser any more." };
      const now = kept.get(key);
      // (one asked for later was answered before)
      if (now && now.nth > mine) return { ok: now };
      if (host === EVERY && now) posts = given(posts, Object.fromEntries(now.posts.flatMap((p) => (p.seen && posts.some((q) => q.id === p.id && q.version === p.version) ? [[p.id, p.seen]] : []))));
      const x: Kept = { thread: r.ok.thread, posts, more, at: performance.now(), nth: mine, sure: (heard.get(key) ?? 0) < mine, whole: !more || least >= FIRST || (!!had && !was) || (!!was?.whole && posts[0]?.n <= back), size: sizeOf(posts) };
      keep(key, x);
      return { ok: x };
    })().finally(() => { if (reading.get(key)?.answer === answer) { reading.delete(key); heard.delete(key); } });
    reading.set(key, { least, answer });
    return answer;
  }
  /** Earlier posts of one that's kept were read, those before its first (`before`). */
  function earlier(host: string, thread: string, before: string, l: Post[], more: boolean) {
    const key = `${host}/${thread}`, k = kept.get(key);
    if (k?.posts[0]?.id !== before) return;
    k.posts = [...l, ...k.posts]; k.more = more; k.size = sizeOf(k.posts); keep(key, k);
  }
  /** (how many have each post of the person's, as the computers said) */
  const given = (l: Post[], g: Given) => (l.some((p) => g[p.id] && p.holds) ? l.map((p) => (g[p.id] && p.holds ? { ...p, seen: g[p.id] } : p)) : l);
  /** How many have each post of the person's in a thread for every host, as its computers say: they aren't waited for as it's
   *  shown. (In a computer's own thread its answer has that.) */
  async function seen(thread: string): Promise<((l: Post[]) => Post[]) | undefined> {
    const key = `${EVERY}/${thread}`;
    if (kept.get(key)?.posts.some((p) => p.holds) === false) return;
    const r = await call<{ given?: Given }>(EVERY, "board.seen", { thread }), say = "ok" in r ? r.ok.given : undefined, k = kept.get(key);
    if (!say) return;
    if (k) k.posts = given(k.posts, say);
    return (l) => given(l, say);
  }
  /** how many are being read so on each computer */
  const mineOn = new Map<string, number>();
  /** The person will probably open this one (the pointer is on it, say): read now, unless it's here as it is. */
  function early(host: string, thread: string) {
    const b = boards.get(host), k = page(host, thread), r = o.hosts()?.find((x) => x.id === host), l = r && o.link(r);
    if (!b?.has || !l?.client || l.quiet || (k?.sure && k.whole) || reading.has(`${host}/${thread}`)) return;
    const n = (x: number) => mineOn.set(host, (mineOn.get(host) ?? 0) + x);
    n(1);
    void read(host, thread, { join: true }).then(() => (host === EVERY ? seen(thread) : undefined)).finally(() => n(-1));
  }
  let next: { host: string; thread: string }[] = [], stepping: ReturnType<typeof setTimeout> | undefined;
  /** The first ones of a list, as it's looked at: read quietly, a few at a time, while nothing else waits for that computer. */
  function ahead(l: { host: string; thread: string }[]) {
    clearTimeout(stepping);
    next = l.slice(0, AHEAD).filter((x) => { const k = page(x.host, x.thread); return !(k?.sure && k.whole); });
    if (next.length) stepping = setTimeout(step, 150);
  }
  function step() {
    const free = (id: string) => { const r = o.hosts()?.find((x) => x.id === id), c = r && o.link(r).client, n = mineOn.get(id) ?? 0; return !!c && (c.waiting ?? 0) <= n && n < AT_ONCE; };
    next = next.filter((x) => { if (!boards.get(x.host)?.on) return false; if (!free(x.host)) return true; early(x.host, x.thread); return false; });
    if (next.length) stepping = setTimeout(step, 150);
  }
  async function load(id: string) {
    const b = boards.get(id), l = o.hosts()?.find((x) => x.id === id);
    if (!b || !l) return;
    unsure(id);
    const c = o.link(l).client;
    if (!c) return;
    clearTimeout(retry.get(id)?.timer); late.delete(id);
    const [open, mine, rules] = await Promise.all([c.call("board.list", { max: PAGE }), mineOf((p) => c.call("board.mine", p)), c.call("board.proposals", { max: PAGE })]);
    if (boards.get(id) !== b) return;
    if (open.error?.code === NO_METHOD) { b.has = false; b.loaded = true; o.changed(id); return; }
    const why = [open, mine, rules].map((x) => x.error?.message ?? (x.closed || x.timeout ? "no answer" : "")).find(Boolean);
    if (why) {
      // (still connected, and it didn't answer: asked again, less and less often)
      const n = (retry.get(id)?.n ?? 0) + 1;
      b.failed = why; retry.set(id, { n, timer: setTimeout(() => void load(id), Math.min(60_000, 2500 * 2 ** n)) }); o.changed(id); return;
    }
    retry.delete(id);
    const a = open.result as { threads: Head[]; more: boolean }, m = mine.result as { posts: Post[]; trouble: string | null; limit: string }, p = rules.result as { proposals: { thread: Head; post: Post }[] };
    Object.assign(b, { has: true, loaded: true, failed: undefined, threads: new Map(a.threads.map((t) => [t.id, t])), more: a.more, mine: m.posts, trouble: m.trouble, limit: m.limit, proposals: p.proposals });
    o.changed(id);
    // (a thread changed while it was being read)
    if (late.has(id)) void load(id);
  }
  /** One thread changed: its head again, and the person's posts or the rules where it has any. */
  async function one(id: string, thread: string) {
    const b = boards.get(id);
    if (b?.has === undefined) late.add(id);
    if (!b?.has) return;
    const r = await read(id, thread, { least: 20 });
    if (boards.get(id) !== b || !("ok" in r)) return;
    const t = r.ok.thread, new1 = r.ok.posts;
    if (t.state === "open" || t.state === "claimed") b.threads.set(t.id, t); else b.threads.delete(t.id);
    const mine = b.mine.some((x) => x.thread === thread) || isPerson(t.by) || new1.some((x) => isPerson(x.by)), rules = b.proposals.some((x) => x.thread.id === thread) || new1.some((x) => x.kind === "proposal");
    const [m, p] = await Promise.all([mine ? mineOf(async (p) => { const r = await call(id, "board.mine", p); return "ok" in r ? { result: r.ok } : { error: r.no }; }) : null, rules ? call(id, "board.proposals", { max: PAGE }) : null]);
    if (boards.get(id) !== b) return;
    if (m?.result) { b.mine = m.result.posts; b.trouble = m.result.trouble; }
    if (p && "ok" in p) b.proposals = p.ok.proposals;
    o.changed(id, thread);
  }
  /** (several at once are asked for together, a moment later) */
  function soon(id: string, thread: string) {
    unsure(id, thread);
    const s = asked.get(id) ?? new Set();
    asked.set(id, s.add(thread));
    if (!timers.has(id)) timers.set(id, setTimeout(() => { timers.delete(id); const l = [...(asked.get(id) ?? [])]; asked.delete(id); if (l.length > 8) void load(id); else for (const t of l) void one(id, t); }, 250));
  }
  // (the page's own is there, or soon)
  const isOn = (id: string, l: HostLink) => !!l.client || (id === EVERY && !l.down);
  /** The computers there are now: a new one's board is read once it's connected; one gone takes its board with it. */
  function sync() {
    const l = o.hosts() ?? [];
    for (const id of [...boards.keys()]) if (!l.some((r) => r.id === id)) { boards.delete(id); drop(id); off.get(id)?.(); off.delete(id); clearTimeout(timers.get(id)); timers.delete(id); asked.delete(id); clearTimeout(retry.get(id)?.timer); retry.delete(id); late.delete(id); }
    for (const r of l) {
      const was = boards.get(r.id), link = o.link(r);
      if (was) { was.name = r.name; continue; }
      const b: Board = { id: r.id, name: r.name, on: isOn(r.id, link), loaded: false, threads: new Map(), more: false, mine: [], proposals: [], trouble: null, limit: "" };
      boards.set(r.id, b);
      let gen = -1;
      // (signed out: nothing of the page's own stays; nor the threads of one that let this browser go)
      const state = () => { b.on = isOn(r.id, link); if (!link.client) { if (link.removed) drop(r.id); else unsure(r.id); } if (r.id === EVERY && !link.client) drop(EVERY), Object.assign(b, { loaded: false, has: undefined, more: false, threads: new Map(), mine: [], proposals: [] }); if (!link.client) b.failed = link.down; else if (link.gen !== gen) { gen = link.gen; b.failed = undefined; void load(r.id); } o.changed(r.id); };
      const notify = (m: string, p: any) => { if (m === "board.changed" && typeof p?.thread === "string") soon(r.id, p.thread); else if (m === "memory.note" && b.has && p?.note?.kind === "decision") o.changed(r.id, "memory"); };
      link.state.add(state); link.notify.add(notify);
      off.set(r.id, () => { link.state.delete(state); link.notify.delete(notify); });
      if (link.client) state();
    }
    o.changed(null);
  }
  return { sync, call, load, page, read, earlier, seen, early, ahead, all: () => [...boards.values()], get: (id: string) => boards.get(id), ensure: (quiet = false) => { for (const r of o.hosts() ?? []) if (!o.link(r).client) void o.open(r, quiet); }, need: () => [...boards.values()].reduce((n, b) => n + needs(b).size, 0) };
}
export type Boards = ReturnType<typeof openBoards>;
