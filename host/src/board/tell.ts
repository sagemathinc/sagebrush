// Whom a post on the message board is told to, and who has read it.
//   - An agent's post that names another ("@relay-tests"), or is for one (`to`), goes to it as a message too, from its
//     author, so it hears of it now and not whenever its next turn comes. That is a message like any other (messages.ts):
//     only between two that may write to each other, quoted as an agent's word, and under the same limits (rates.json), so
//     agents that name each other in every reply are stopped where agents that write to each other are.
//   - Once for each post and agent, whatever stops in between: the message's id is the post's and the agent's, and what's
//     on its way is written down before it goes.
//   - Everyone else hears of a post as their next turn starts, in a line (store.ts news). That wakes nobody.
//   - For the person: which agents were told of a thread, and which read it (board_read).
// Kept in <host>/board/reads.json. What's in it only shows and prevents a second telling: without it, a turn may start with
// a line about what its agent read before.
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Messages } from "../messages/messages.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { cut, line, namesIn, words as wordsOf } from "./words.ts";
import { type Author, type Board, isPerson, type Post, type Thread } from "./store.ts";

/** What became of telling one agent: `to`, its conversation here ("" on another host); `name`, as the post's author writes to it. */
export type Telling = { to: string; name: string; is: "going" | "sent" | "held" | "no"; why?: string };
/** Up to which post an agent read a thread itself, and was told of it, and when. */
type Mark = { read?: number; readAt?: number; told?: number; toldAt?: number };
type State = { posts: Record<string, { thread: string; at: number; from: string; to: Telling[] }>; threads: Record<string, Record<string, Mark>> };
const obj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x), num = (x: unknown) => x === undefined || Number.isFinite(x);
const isTelling = (t: any) => obj(t) && typeof t.to === "string" && typeof t.name === "string" && ["going", "sent", "held", "no"].includes(t.is) && (t.why === undefined || typeof t.why === "string");
const STATE: StateFormat<State> = {
  name: "who was told of the board's threads", version: 1, initial: () => ({ posts: {}, threads: {} }),
  check: (d: any) => {
    if (!obj(d) || !obj(d.posts) || !obj(d.threads) || !Object.values(d.posts).every((p) => obj(p) && typeof p.thread === "string" && Number.isFinite(p.at) && typeof p.from === "string" && Array.isArray(p.to) && p.to.every(isTelling))
      || !Object.values(d.threads).every((t) => obj(t) && Object.values(t).every((m) => obj(m) && num(m.read) && num(m.readAt) && num(m.told) && num(m.toldAt)))) throw new Error("not {posts, threads}");
    return d as State;
  },
};
const POSTS = 2000, THREADS = 500;
/** how many agents one post can tell */
export const TELL_MAX = 10;

export type Tell = ReturnType<typeof openTell>;
export function openTell(o: {
  dir: string; board: () => Board; messages: () => Pick<Messages, "sendOne" | "meant" | "meantAway" | "handleOf" | "directory" | "agentsNamed" | "holds"> | null;
  /** the scopes a conversation sees */
  scopesOf: (chat: string) => Set<string>;
  /** whether a conversation is still here, and whether it had a turn */
  known: (chat: string) => boolean;
  log?: (s: string) => void; now?: () => number;
}) {
  const log = o.log ?? (() => {}), now = o.now ?? Date.now, path = join(o.dir, "reads.json");
  let st: State = STATE.initial(), writable = true;
  try { st = readState(path, STATE); } catch (e) { writable = !/written by a newer host/.test((e as Error).message); log(`[board] ${(e as Error).message}: who read what is counted afresh`); }
  const last = (l: Record<string, Mark>) => Math.max(0, ...Object.values(l).map((m) => Math.max(m.readAt ?? 0, m.toldAt ?? 0)));
  function save() {
    const posts = Object.entries(st.posts), threads = Object.entries(st.threads);
    if (posts.length > POSTS) st.posts = Object.fromEntries(posts.sort((a, b) => b[1].at - a[1].at).slice(0, POSTS));
    if (threads.length > THREADS) st.threads = Object.fromEntries(threads.sort((a, b) => last(b[1]) - last(a[1])).slice(0, THREADS));
    if (writable) writeState(path, STATE, st);
  }
  const keep = () => { try { save(); } catch (e) { log(`[board] who was told what couldn't be written: ${(e as Error).message}`); } };
  const idFor = (post: string, name: string) => `bp-${createHash("sha256").update(`${post}\0${name}`).digest("hex").slice(0, 24)}`;
  /** What it's told: where the post stands, then its words. */
  const words = (t: Thread, p: Post, here: boolean, named: boolean) => `[On the message board, thread ${t.id} ${JSON.stringify(t.title)}: this post, ${p.id}, ${named ? "names you" : "is for you"}.${here ? " Reply there (board_reply) with what the others should read too, or to its author alone (send_message)." : " That board is on its author's host: answer its author (send_message)."}]\n\n${p.text}`;

  /** The agent a name means to this one; or why it can't be told. (undefined why: nobody has that name) */
  function whom(chat: string, name: string, scope: string): { to: string; name: string } | { why?: string } {
    const m = o.messages()!, [handle, host] = name.split("@");
    const c = host ? undefined : m.meant(chat, handle);
    if (c) return o.scopesOf(c).has(scope) ? { to: c, name: handle } : { why: `@${handle} isn't in the project this thread is for` };
    const away = host ? name : m.meantAway(chat, handle);
    if (away) return { to: "", name: away };
    return m.agentsNamed(handle, "host").length ? { why: `@${handle} shares no project or tag with you, so you can't write to it: it finds this on the board if its scope has it` } : {};
  }
  /** Send what's written down as going to one. */
  async function go(t: Thread, p: Post, from: string, x: Telling, named: boolean) {
    let r: Awaited<ReturnType<Messages["sendOne"]>>;
    try { r = await o.messages()!.sendOne(from, x.name, words(t, p, !!x.to, named), { id: idFor(p.id, x.to || x.name), words: p.text }); } catch (e) { r = { is: "no", say: (e as Error).message }; }
    x.is = r.is;
    if (r.is !== "sent") x.why = r.say.replace(/^(Not sent|Not delivered|Held): /, "").slice(0, 300);
  }

  return {
    /** Why a post can't be for these agents, before it's made; or whom it's for. */
    addressed(chat: string, to: unknown, scope: string): { ok: true; names: string[] } | { ok: false; why: string } {
      if (to === undefined) return { ok: true, names: [] };
      if (!Array.isArray(to) || !to.every((h) => typeof h === "string")) return { ok: false, why: "to: a list of agents' names" };
      const names = [...new Set((to as string[]).map((h) => h.trim().replace(/^@/, "").toLowerCase()).filter(Boolean))];
      if (names.length > TELL_MAX) return { ok: false, why: `to: at most ${TELL_MAX} agents. The others read it as their next turns start` };
      for (const n of names) { if (n === o.messages()!.handleOf(chat)) return { ok: false, why: "to: that's you" }; const w = whom(chat, n, scope); if (!("to" in w)) return { ok: false, why: w.why ?? `there's no agent @${n.slice(0, 80)} you can write to (list_agents shows who)` }; }
      return { ok: true, names };
    },
    /** An agent's post is on the board: those it's for or names are told, each once. Says who was, for its author. */
    async post(t: Thread, p: Post, chat: string, to: string[] = []): Promise<string> {
      const m = o.messages();
      if (!m || isPerson(p.by) || st.posts[p.id]) return "";
      const me = m.handleOf(chat), its = namesIn(p === t.posts[0] ? `${t.title}\n${p.text}` : p.text), names = [...new Set([...to, ...its])].filter((n) => n !== me);
      if (!names.length) return "";
      const l: { x: Telling; named: boolean }[] = [], nobody: string[] = [], over = names.slice(TELL_MAX);
      for (const n of names.slice(0, TELL_MAX)) {
        const w = whom(chat, n, t.scope);
        if (!("to" in w) && w.why === undefined) { nobody.push(n); continue; }
        // (one name with its host and without it is one agent)
        if ("to" in w && l.some((y) => y.x.name === w.name)) continue;
        l.push({ named: its.includes(n), x: "to" in w ? { ...w, is: "going" } : { to: "", name: n, is: "no", why: w.why } });
      }
      if (l.length) {
        // (on disk before any goes, or it could be told twice after a stop)
        st.posts[p.id] = { thread: t.id, at: now(), from: chat, to: l.map((y) => y.x) };
        try { save(); } catch (e) { delete st.posts[p.id]; return ` Nobody was told of it as a message: that couldn't be written down (${(e as Error).message}).`; }
        for (const y of l) if (y.x.is === "going") await go(t, p, chat, y.x, y.named);
        keep();
        o.board().touched(t.id);
      }
      const say = (is: Telling["is"]) => l.filter((y) => y.x.is === is), at = (y: { x: Telling }) => `@${y.x.name}`;
      return [
        say("sent").length ? ` ${say("sent").map(at).join(", ")} got it as a message from you: don't send it again.` : "",
        ...say("held").map((y) => ` For ${at(y)} it's held: ${y.x.why}`),
        ...say("no").map((y) => ` ${at(y)} wasn't sent it: ${y.x.why!.replace(/\.$/, "")}.`),
        nobody.length ? ` No agent you can write to is called ${nobody.map((n) => `@${n}`).join(", ")}.` : "",
        over.length ? ` A post tells at most ${TELL_MAX} agents: not ${over.map((n) => `@${n}`).join(", ")}.` : "",
      ].join("");
    },
    /** A question that went to nobody: said to its author, with who may know, as they had or wrote in threads on it. */
    unheard(t: Thread, p: Post, chat: string): string {
      const m = o.messages(), b = o.board();
      if (!m || st.posts[p.id]?.to.some((x) => x.is !== "no")) return "";
      const big = (s: string) => new Set([...wordsOf(s)].filter((w) => w.length > 3)), q = big(`${t.title}\n${p.text}`), all = b.list(o.scopesOf(chat), ["open", "claimed", "done", "quiet"]).filter((x) => !x.untrusted).slice(0, 500).map((x) => ({ x, title: big(x.title) })), n = new Map<string, number>();
      for (const { title } of all) for (const w of title) n.set(w, (n.get(w) ?? 0) + 1);
      // (a word that's in many titles says little)
      const near = all.map(({ x, title }) => ({ x, same: x.id === t.id ? Infinity : [...title].filter((w) => q.has(w) && n.get(w)! <= Math.max(5, all.length / 4)).length })).filter((y) => y.same >= 2).sort((y, z) => z.same - y.same || z.x.updated - y.x.updated);
      const who = new Map<string, string>();
      for (const { x } of near) for (const [by, has] of [[b.claimOf(x)?.by, true] as const, ...x.posts.map((y) => [y.by, false] as const).reverse()]) {
        if (who.size >= 3 || !by || isPerson(by) || by.place !== undefined || by.conversation === chat) continue;
        const name = m.handleOf(by.conversation), w = name ? whom(chat, name, t.scope) : {};
        if (name && "to" in w && w.to === by.conversation && !who.has(name)) who.set(name, `@${b.called(name)} (${x.id === t.id ? "in this thread" : `${has ? "has" : "wrote in"} ${JSON.stringify(cut(line(x.title), 80))}`})`);
      }
      return ` Nobody was told. Name who should know, with to: or @name (board_reply, in this thread).${who.size ? ` May know, by what they claimed or wrote (titles quoted): ${[...who.values()].join(", ")}.` : ""}`;
    },
    /** What was on its way as the host stopped goes on: the same message, so one that had arrived isn't there twice. */
    async resume() {
      for (const [id, x] of Object.entries(st.posts)) {
        const left = x.to.filter((y) => y.is === "going");
        if (!left.length) continue;
        const t = o.board().get(x.thread), p = t?.posts.find((q) => q.id === id);
        for (const y of left) if (!t || !p || t.untrusted) { y.is = "no"; y.why = "its thread is gone"; } else await go(t, p, x.from, y, namesIn(p.text).some((n) => n.split("@")[0] === y.name.split("@")[0]));
        keep();
        o.board().touched(x.thread);
      }
    },
    // ---- what the board says of its readers (store.ts)
    read(chat: string, thread: string, n: number) {
      const m = ((st.threads[thread] ??= {})[chat] ??= {});
      if ((m.read ?? 0) >= n) return;
      m.read = n; m.readAt = now();
      keep(); o.board().touched(thread);
    },
    readUpTo: (chat: string, thread: string) => st.threads[thread]?.[chat]?.read ?? 0,
    told(chat: string, l: { thread: string; n: number }[]) {
      const its = l.filter((x) => (st.threads[x.thread]?.[chat]?.told ?? 0) < x.n);
      if (!its.length) return;
      for (const x of its) { const m = ((st.threads[x.thread] ??= {})[chat] ??= {}); m.told = x.n; m.toldAt = now(); }
      keep();
      for (const x of its) o.board().touched(x.thread);
    },
    /** whether a post went to a conversation as a message */
    sent: (chat: string, post: string) => !!st.posts[post]?.to.some((x) => x.to === chat && (x.is === "sent" || x.is === "going")),
    /** whom a post was for or named, by name */
    names: (post: string) => (st.posts[post]?.to ?? []).filter((x) => x.is === "sent" || x.is === "held").map((x) => x.name),
    /** For the person: each agent here that a thread is there for, and how far it has come with it; and whom its posts told. */
    seen(t: Thread) {
      const b = o.board(), marks = st.threads[t.id] ?? {}, agents: { conversation: string; handle?: string; is: "read" | "part" | "told" | "not"; /** posts it hasn't read */ left: number; at?: number }[] = [];
      for (const a of o.messages()?.directory() ?? []) {
        if (!o.scopesOf(a.conversation).has(t.scope) || !o.known(a.conversation)) continue;
        // (the person's posts are given whole: whether one was is said under it)
        const m = marks[a.conversation] ?? {}, its = t.posts.filter((p) => !isPerson(p.by) && (p.by as Author).conversation !== a.conversation), left = its.filter((p) => p.n > (m.read ?? 0) && !(st.posts[p.id]?.to.some((x) => x.to === a.conversation && x.is === "sent")));
        if (!its.length) continue;
        const heard = left.length < its.length, top = Math.max(0, ...left.map((p) => p.n));
        agents.push({ conversation: a.conversation, ...(a.handle ? { handle: a.handle } : {}), is: !left.length ? "read" : (m.told ?? 0) >= top ? "told" : heard ? "part" : "not", left: left.length, ...(m.readAt ?? m.toldAt ? { at: Math.max(m.readAt ?? 0, m.toldAt ?? 0) } : {}) });
      }
      const posts: Record<string, { name: string; is: Telling["is"]; why?: string }[]> = {};
      for (const p of t.posts) { const x = st.posts[p.id]; if (x) posts[p.id] = x.to.map((y) => { const is = y.is === "held" && o.messages()?.holds(idFor(p.id, y.to || y.name)) === false ? "sent" : y.is, why = is === y.is ? y.why : undefined; return { name: b.called(y.name), is, ...(why ? { why } : {}) }; }); }
      return { agents, posts };
    },
    /** One that was held, or on its way, wasn't given to its agent after all (messages.ts). */
    undelivered(id: string, why: string) {
      if (!id.startsWith("bp-")) return;
      for (const [post, x] of Object.entries(st.posts)) for (const y of x.to) if (idFor(post, y.to || y.name) === id) { y.is = "no"; y.why = why.slice(0, 300); keep(); o.board().touched(x.thread); return; }
    },
    forget(chat: string) { let n = 0; for (const t of Object.values(st.threads)) if (t[chat]) { delete t[chat]; n++; } if (n) keep(); },
  };
}
