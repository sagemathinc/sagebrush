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
import { isTask, type Messages } from "../messages/messages.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { cut, line, namesIn, words as wordsOf } from "./words.ts";
import { type Author, type Board, isPerson, type Post, type Thread } from "./store.ts";

/** What became of telling one agent: `to`, its conversation here ("" on another host); `name`, as the post's
 *  author wrote to it then: its message's id is made of that, also once it's called something else. `one`: which agent on
 *  another host it is, where that host says so (messages.ts thatOne). */
export type Telling = { to: string; name: string; one?: string; is: "going" | "sent" | "held" | "no"; why?: string };
/** Up to which post an agent read a thread itself, and was told of it, and when. */
type Mark = { read?: number; /** posts after that one which it read too */ also?: number[]; readAt?: number; told?: number; toldAt?: number };
type State = { posts: Record<string, { thread: string; /** …and whom that is for: it may be off the board later */ scope?: string; at: number; from: string; to: Telling[]; /** its author marked it low; the number of its task */ low?: true; task?: number }>; threads: Record<string, Record<string, Mark>> };
const obj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x), num = (x: unknown) => x === undefined || Number.isFinite(x);
const isTelling = (t: any) => obj(t) && typeof t.to === "string" && typeof t.name === "string" && (t.one === undefined || typeof t.one === "string") && ["going", "sent", "held", "no"].includes(t.is) && (t.why === undefined || typeof t.why === "string");
const STATE: StateFormat<State> = {
  name: "who was told of the board's threads", version: 1, initial: () => ({ posts: {}, threads: {} }),
  check: (d: any) => {
    if (!obj(d) || !obj(d.posts) || !obj(d.threads) || !Object.values(d.posts).every((p) => obj(p) && typeof p.thread === "string" && Number.isFinite(p.at) && typeof p.from === "string" && (p.scope === undefined || typeof p.scope === "string") && Array.isArray(p.to) && p.to.every(isTelling))
      || !Object.values(d.threads).every((t) => obj(t) && Object.values(t).every((m) => obj(m) && num(m.read) && (m.also === undefined || (Array.isArray(m.also) && m.also.every(Number.isFinite))) && num(m.readAt) && num(m.told) && num(m.toldAt)))) throw new Error("not {posts, threads}");
    return d as State;
  },
};
const POSTS = 2000, THREADS = 500;
/** how many agents one post can tell */
export const TELL_MAX = 50;

export type Tell = ReturnType<typeof openTell>;
export function openTell(o: {
  dir: string; board: () => Board; messages: () => Pick<Messages, "sendOne" | "meant" | "meantAway" | "seekAway" | "whichAway" | "calledAway" | "hostCalled" | "handleOf" | "directory" | "agentsNamed" | "waits" | "brought" | "namesOf"> | null;
  /** the scopes a conversation sees */
  scopesOf: (chat: string) => Set<string>;
  /** whether a conversation is still here, and whether it had a turn */
  known: (chat: string) => boolean;
  /** what became of a message in a conversation here (chats.ts) */
  became: (chat: string, id: string) => "queued" | "starting" | "had" | "unsure" | "stopped" | "late" | "archived" | "dropped" | null | undefined;
  /** what this host is called in an agent's address, and its id */
  place: string; id: string;
  log?: (s: string) => void; now?: () => number;
}) {
  const log = o.log ?? (() => {}), now = o.now ?? Date.now, path = join(o.dir, "reads.json");
  let st: State = STATE.initial(), writable = true;
  try { st = readState(path, STATE); } catch (e) { writable = !/written by a newer (?:Sagebrush|host)/.test((e as Error).message); log(`[board] ${(e as Error).message}: who read what is counted afresh`); }
  const last = (l: Record<string, Mark>) => Math.max(0, ...Object.values(l).map((m) => Math.max(m.readAt ?? 0, m.toldAt ?? 0)));
  function save() {
    const posts = Object.entries(st.posts), threads = Object.entries(st.threads);
    if (posts.length > POSTS) st.posts = Object.fromEntries(posts.sort((a, b) => b[1].at - a[1].at).slice(0, POSTS));
    if (threads.length > THREADS) st.threads = Object.fromEntries(threads.sort((a, b) => last(b[1]) - last(a[1])).slice(0, THREADS));
    if (writable) writeState(path, STATE, st);
  }
  const keep = () => { try { save(); } catch (e) { log(`[board] who was told what couldn't be written: ${(e as Error).message}`); } };
  const idFor = (post: string, name: string) => `bp-${createHash("sha256").update(`${post}\0${name}`).digest("hex").slice(0, 24)}`;
  /** A name as it's written here: one with this host's own place is one here. */
  const here = (name: string) => { const [handle, host] = name.split("@"); return host === o.place || host === o.id ? handle : name; };
  /** Whether an agent here still sees the thread that a post is in, also one that's off the board by now. */
  const inScope = (post: string, x: Telling) => { const y = st.posts[post], s = y?.scope ?? o.board().get(y?.thread)?.scope; return !x.to || s === undefined || o.scopesOf(x.to).has(s); };
  /** What became of telling one, as it is now: a message that waits may still be dropped, by the person's Stop or as its host stops. */
  function now1(post: string, x: Telling): { is: Telling["is"]; why?: string } {
    if (x.is === "no" || x.is === "going") return { is: x.is, ...(x.why ? { why: x.why } : {}) };
    const id = idFor(post, x.to || x.name), waits = o.messages()?.waits(id), its = x.to ? o.became(x.to, id) : null;
    // (its conversation first: one that was held is given to it before it's off that list)
    if (waits && !its) return waits === "here" ? { is: "held", ...(x.why ? { why: x.why } : {}) } : { is: "going" };
    if (!x.to) return { is: "sent" };
    switch (its) {
      case "queued": case "starting": return { is: "going" };
      case "unsure": return { is: "no", why: "Sagebrush stopped there as it was being given to it, and it isn't known whether it had it" };
      case "stopped": return { is: "no", why: "the person stopped that agent before it got to it" };
      case "archived": return { is: "no", why: "that agent was archived by its person before it got to it" };
      case "dropped": return { is: "no", why: !inScope(post, x) ? "it left the group this thread is for before it got to it" : "its turn ended before it got to it" };
      case null: return x.is === "held" ? { is: "no", why: "it was discarded before it went" } : { is: "sent" };
      default: return { is: "sent" };
    }
  }
  /** The ids a post from another host may have here as a message to a name: the same each time, so worked out once. */
  const afar = new Map<string, string[]>();
  function fromAfar(post: string, name: string): string[] {
    const k = `${post}\0${name}\0${o.place}`, was = afar.get(k);
    if (was) return was;
    if (afar.size >= 5000) afar.clear();
    const ids = [o.place, `${o.place}-${o.id.slice(0, 4)}`, o.id].map((h) => idFor(post, `${name}@${h}`));
    afar.set(k, ids);
    return ids;
  }
  /** What became of telling a conversation here of a post; one from another host, by the id that host gives its message. */
  function toldOf(chat: string, p: Post): Telling["is"] | undefined {
    const x = st.posts[p.id]?.to.find((y) => y.to === chat);
    if (x) return now1(p.id, x).is;
    const m = o.messages();
    if (!m || isPerson(p.by) || p.by.place === undefined) return undefined;
    // (by each name this host may go by there: away.ts places)
    const came = m.brought(chat, m.namesOf(chat).flatMap((n) => fromAfar(p.id, n)));
    return came === "had" ? "sent" : came && "going";
  }
  const hasRead = (chat: string, thread: string, n: number) => { const m = st.threads[thread]?.[chat]; return !!m && (n <= (m.read ?? 0) || !!m.also?.includes(n)); };
  /** What it's told: where the post stands, then its words. */
  const words = (t: Thread, p: Post, here: boolean, named: boolean) => `[On the message board, thread ${t.id} ${JSON.stringify(t.title)}: this post, ${p.id}, ${named ? "names you" : "is for you"}.${here ? " Reply there (board_reply) with what the others should read too, or to its author alone (send_message)." : " That board is on its author's computer: answer its author (send_message)."}]\n\n${p.text}`;

  const groupOf = (scope: string) => (scope.startsWith("group:") ? scope.slice(6) : undefined);
  /** The agent a name means to this one; or why it can't be told. (undefined why: nobody has that name) */
  function whom(chat: string, name: string, scope: string): { to: string; name: string; one?: string } | { why?: string } {
    const m = o.messages()!, [handle, host] = here(name).split("@");
    const c = host ? undefined : m.meant(chat, handle);
    if (c) return o.scopesOf(c).has(scope) ? { to: c, name: handle } : { why: `@${handle} isn't in the group this thread is for` };
    const away = host ? `${handle}@${m.hostCalled(host) ?? host}` : m.meantAway(chat, handle, groupOf(scope));
    if (away) { const one = m.whichAway(chat, away, groupOf(scope)); return { to: "", name: away, ...(one ? { one } : {}) }; }
    return m.agentsNamed(handle, "host").length ? { why: `@${handle} shares no tag with you, so you can't write to it: it finds this on the board if its scope has it` } : {};
  }
  /** …asked of the person's other hosts first, where this one doesn't know that name: an agent there is found by its name
   *  alone, whether or not anyone listed the agents there before. */
  async function lookUp(chat: string, names: readonly string[], scope: string): Promise<void> {
    const m = o.messages()!;
    await Promise.all(names.filter((n) => !here(n).includes("@") && !("to" in whom(chat, n, scope))).map((n) => m.seekAway(chat, n, groupOf(scope))));
  }
  /** Send what's written down as going to one; asked again while it's on its way, that's the same sending. */
  const sending = new Map<string, Promise<void>>();
  function go(t: Thread, p: Post, from: string, x: Telling, named: boolean): Promise<void> {
    const id = idFor(p.id, x.to || x.name), on = sending.get(id) ?? go1(t, p, from, x, named).finally(() => sending.delete(id));
    sending.set(id, on);
    return on;
  }
  /** What one is written to by: on another host it may be called something else since it was written down. */
  const nameNow = async (t: Thread, from: string, x: Telling) => (x.one && (await o.messages()!.calledAway(from, x.one, groupOf(t.scope)))) || x.name;
  /** those just sent to a host that may give a group's post to an agent which has left it by then */
  const loose = new Set<string>();
  async function go1(t: Thread, p: Post, from: string, x: Telling, named: boolean) {
    // (one here that has come, before this host stopped: whatever became of it since, also the person's Stop, stays so)
    if (x.to && !["dropped", null].includes(o.became(x.to, idFor(p.id, x.to)) as string | null)) { x.is = "sent"; return; }
    let r: Awaited<ReturnType<Messages["sendOne"]>>;
    try { r = await o.messages()!.sendOne(from, await nameNow(t, from, x), words(t, p, !!x.to, named), { id: idFor(p.id, x.to || x.name), words: p.text, ...(x.one ? { one: x.one } : {}), ...(groupOf(t.scope) ? { tag: groupOf(t.scope) } : {}) }, { ...(st.posts[p.id]?.low ? { priority: "low" } : {}), ...(st.posts[p.id]?.task ? { task: st.posts[p.id].task } : {}) }); } catch (e) { r = { is: "no", say: (e as Error).message }; }
    x.is = r.is;
    // (one whose host was asked only as it was sent)
    if (!x.to && !x.one && r.is !== "no") { const one = o.messages()!.whichAway(from, x.name, groupOf(t.scope)); if (one) x.one = one; }
    if (r.loose) loose.add(p.id + x.name);
    if (r.is !== "sent") x.why = r.say.replace(/^(Not sent|Not delivered|Held): /, "").slice(0, 300);
  }

  return {
    /** Why a post can't be for these agents, before it's made; or whom it's for. */
    async addressed(chat: string, to: unknown, scope: string): Promise<{ ok: true; names: string[] } | { ok: false; why: string }> {
      if (to === undefined) return { ok: true, names: [] };
      if (!Array.isArray(to) || !to.every((h) => typeof h === "string")) return { ok: false, why: "to: a list of agents' names" };
      const names = [...new Set((to as string[]).map((h) => h.trim().replace(/^@/, "").toLowerCase()).filter(Boolean).map(here))];
      if (names.length > TELL_MAX) return { ok: false, why: `to: at most ${TELL_MAX} agents. The others read it as their next turns start` };
      await lookUp(chat, names, scope);
      for (const n of names) { if (n === o.messages()!.handleOf(chat)) return { ok: false, why: "to: that's you" }; const w = whom(chat, n, scope); if (!("to" in w)) return { ok: false, why: w.why ?? `there's no agent @${n.slice(0, 80)} you can write to (list_agents shows who)` }; }
      return { ok: true, names };
    },
    /** An agent's post is on the board: those it's for or names are told, each once. Says who was, for its author. The same
     *  words again within seconds are the same post (store.ts), but maybe for others (to): those are told now, who is still
     *  on the way is waited for, and its author hears of each that this call is for. */
    async post(t: Thread, p: Post, chat: string, to: string[] = [], how1: { priority?: unknown; task?: unknown } = {}): Promise<string> {
      const m = o.messages();
      if (!m || isPerson(p.by)) return "";
      const me = m.handleOf(chat), its = namesIn(p === t.posts[0] ? `${t.title}\n\n${p.text}` : p.text).map(here), names = [...new Set([...to, ...its])].filter((n) => n !== me);
      if (!names.length) return "";
      await lookUp(chat, names.slice(0, TELL_MAX), t.scope);
      // (one told before may be called something else there now: which one it is, that host says)
      if (st.posts[p.id]?.to.some((x) => x.one)) await Promise.all(names.slice(0, TELL_MAX).map((n) => n.split("@")).filter(([, host]) => host).map(([h, host]) => m.seekAway(chat, h, groupOf(t.scope), host)));
      // (from here to where it's written down nothing waits: the same call twice at once is told of once)
      const was = st.posts[p.id], before = was?.to ?? [];
      const l: { x: Telling; named: boolean; /** what it's called now */ called?: string }[] = [], nobody: string[] = [], over = names.slice(TELL_MAX);
      for (const n of names.slice(0, TELL_MAX)) {
        const w = whom(chat, n, t.scope);
        if (!("to" in w) && w.why === undefined) { nobody.push(n); continue; }
        // (one name with its host and without it is one agent)
        if ("to" in w && l.some((y) => y.x.name === w.name || (w.one && y.x.one === w.one))) continue;
        const x: Telling = "to" in w ? { ...w, is: "going" } : { to: "", name: n, is: "no", why: w.why };
        l.push({ named: its.includes(n), ...("to" in w ? { called: w.name } : {}), x: before.find((y) => (x.to ? y.to === x.to : !y.to && (y.one && x.one ? y.one === x.one : y.name === x.name))) ?? x });
      }
      const more = l.filter((y) => !before.includes(y.x)), old = l.filter((y) => before.includes(y.x));
      if (more.length || old.some((y) => y.x.is === "going")) {
        // (on disk before any goes, or it could be told twice after a stop)
        if (more.length) st.posts[p.id] = { thread: t.id, scope: t.scope, at: was?.at ?? now(), from: chat, to: [...before, ...more.map((y) => y.x)], ...(was ? { ...(was.low ? { low: was.low } : {}), ...(was.task ? { task: was.task } : {}) } : { ...(how1.priority === "low" ? { low: true as const } : {}), ...(isTask(how1.task) ? { task: how1.task } : {}) }) };
        try { save(); } catch (e) { if (was) st.posts[p.id] = was; else delete st.posts[p.id]; return ` Nobody was told of it as a message: that couldn't be written down (${(e as Error).message}).`; }
        for (const y of l) if (y.x.is === "going") { await go(t, p, chat, y.x, y.named); keep(); }
        o.board().touched(t.id);
      }
      // (one told by the call before: how it is with it now)
      const how = l.map((y) => (old.includes(y) ? { ...y, x: { ...y.x, ...now1(p.id, y.x) } } : y));
      const say = (is: Telling["is"]) => how.filter((y) => y.x.is === is), at = (y: { x: Telling; called?: string }) => `@${y.called ?? y.x.name}`, got = how.filter((y) => y.x.is === "sent" || y.x.is === "going");
      return [
        got.length ? ` ${got.map(at).join(", ")} got it as a message from you${st.posts[p.id]?.low ? ", which begins no turn there" : ""}: don't send it again.` : "",
        ...got.filter((y) => loose.delete(p.id + y.x.name)).map((y) => ` ${at(y)} is on a computer with an older Sagebrush: if it leaves the group before it reads this, it's given it all the same.`),
        ...say("held").map((y) => ` For ${at(y)} it's held: ${y.x.why ?? "it goes as soon as it can"}`),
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
        for (const y of left) if (!t || !p || t.untrusted) { y.is = "no"; y.why = "its thread is gone"; }
          else await go(t, p, x.from, y, namesIn(p.text).some((n) => n.split("@")[0] === y.name.split("@")[0]));
        keep();
        o.board().touched(x.thread);
      }
    },
    // ---- what the board says of its readers (store.ts)
    read(chat: string, t: Thread, shown: readonly number[]) {
      const its = shown.filter((n) => !hasRead(chat, t.id, n));
      if (!its.length) return;
      const m = ((st.threads[t.id] ??= {})[chat] ??= {}), all = new Set([...(m.also ?? []), ...its]);
      // (up to the first that it wasn't shown, as they came here: one that came late stands before others in its thread, and
      //  they aren't read with it. What it read after that is noted post by post)
      for (const p of [...t.posts].sort((a, b) => a.n - b.n)) { if (p.n > (m.read ?? 0) && !all.has(p.n) && !isPerson(p.by) && p.by.conversation !== chat) break; m.read = Math.max(m.read ?? 0, p.n); }
      m.also = [...all].filter((n) => n > (m.read ?? 0)).sort((a, b) => a - b);
      if (!m.also.length) delete m.also;
      m.readAt = now();
      keep(); o.board().touched(t.id);
    },
    hasRead, here,
    told(chat: string, l: { thread: string; n: number }[]) {
      const its = l.filter((x) => (st.threads[x.thread]?.[chat]?.told ?? 0) < x.n);
      if (!its.length) return;
      for (const x of its) { const m = ((st.threads[x.thread] ??= {})[chat] ??= {}); m.told = x.n; m.toldAt = now(); }
      keep();
      for (const x of its) o.board().touched(x.thread);
    },
    /** whether a conversation had a post as a message, or gets it as one with its next turn (not: one that's held) */
    gets: (chat: string, p: Post) => ["sent", "going"].includes(toldOf(chat, p) ?? ""),
    /** whom a post was for or named, by name */
    names: (post: string) => (st.posts[post]?.to ?? []).filter((x) => x.is === "sent" || x.is === "held").map((x) => x.name),
    /** For the person: each agent here that a thread is there for, and how far it has come with it; and whom its posts told. */
    seen(t: Thread) {
      const b = o.board(), marks = st.threads[t.id] ?? {}, agents: { conversation: string; handle?: string; is: "read" | "part" | "told" | "not"; /** posts it hasn't read */ left: number; at?: number }[] = [];
      for (const a of o.messages()?.directory() ?? []) {
        if (!o.scopesOf(a.conversation).has(t.scope) || !o.known(a.conversation)) continue;
        // (the person's posts are given whole: whether one was is said under it)
        const m = marks[a.conversation] ?? {}, its = t.posts.filter((p) => !isPerson(p.by) && (p.by as Author).conversation !== a.conversation), left = its.filter((p) => !hasRead(a.conversation, t.id, p.n) && toldOf(a.conversation, p) !== "sent");
        if (!its.length) continue;
        const heard = left.length < its.length, top = Math.max(0, ...left.map((p) => p.n));
        agents.push({ conversation: a.conversation, ...(a.handle ? { handle: a.handle } : {}), is: !left.length ? "read" : (m.told ?? 0) >= top ? "told" : heard ? "part" : "not", left: left.length, ...(m.readAt ?? m.toldAt ? { at: Math.max(m.readAt ?? 0, m.toldAt ?? 0) } : {}) });
      }
      const posts: Record<string, { name: string; is: Telling["is"]; why?: string }[]> = {};
      for (const p of t.posts) { const x = st.posts[p.id]; if (x) posts[p.id] = x.to.map((y) => ({ name: b.called(y.name), ...now1(p.id, y) })); }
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
