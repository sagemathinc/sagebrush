// The message board in the page (host/docs/global.md): the threads for every agent on every host, as the page's copy of the
// records has them (copy.ts), with a host's own rules for who may do what (host/src/board/). For the person: the board's
// verbs, answered as a host answers them.
//   - The person's post is signed here, by what they press in the page, and is an instruction to every agent that knows
//     this browser. One signed by a browser that isn't known is asked about, and no agent follows it.
import { FROM, headOf, KEEP_MAX, keepable, keptNote } from "../../../host/src/board/kept";
import { line, nameOf, POSTS_MAX, QUIET_DAYS, TEXT_MAX, TITLE_MAX, words } from "../../../host/src/board/words";
import { boardOf, type GBy, type GPost, type GThread, type Kept, type PostData } from "../../../host/src/global/records";
import type { R } from "../../../host/src/memory/read";
import { hasCredential } from "../../../host/src/secrets";
import type { Peer, Reply } from "./carry";
import type { Copy } from "./copy";
import type { Notes } from "./notes";

const SCOPE = "global", AGAIN_MS = 20_000;
type State = "open" | "claimed" | "done" | "quiet";
const SHOW: Record<string, readonly State[]> = { open: ["open", "claimed"], unclaimed: ["open"], claimed: ["claimed"], done: ["done"], quiet: ["quiet"], all: ["open", "claimed", "done", "quiet"] };
export type BoardOptions = { peers: () => Peer[]; /** what's here goes to the hosts now */ flush: () => Promise<unknown>; now?: () => number };

/** (in the words of a host: host/src/verbs/board.ts) */
const CHANGED = "it reads differently now than what you were shown: read it again";

export function openBoard(copy: Copy, notes: Notes, o: BoardOptions) {
  const now = o.now ?? Date.now;
  const no = (why: string) => ({ ok: false as const, why });
  const newId = (c: string) => `${c}${Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
  let seen = "", threads = new Map<string, GThread>();
  function all(): Map<string, GThread> {
    // (a claim lapses with time alone)
    const k = `${copy.rev} ${Math.floor(now() / 30_000)}`;
    if (k === seen) return threads;
    seen = k; threads = boardOf(copy.all(), now());
    return threads;
  }
  const get = (id: unknown) => (typeof id === "string" ? all().get(id) : undefined);

  // ---- who, and how it stands
  /** Whether the person said that a browser with that key isn't theirs. */
  const notTheirs = (key: string) => copy.of(key).some((k) => k.person && k.rec.kind === "browser");
  /** One to ask the person about: signed as theirs, with a key nobody here knows. */
  const doubt = (p: GPost) => p.by !== "person" && "unknown" in p.by && !p.ended && !notTheirs(p.by.unknown);
  const who = (b: GBy) => (b === "person" ? { person: true as const } : "unknown" in b ? { conversation: `key-${b.unknown.slice(1, 13)}/`, place: "a browser that isn't known", claims: true as const } : { conversation: `${b.host}/${b.conversation ?? ""}`, ...(b.handle ? { handle: b.handle } : {}), place: b.name });
  const same = (a: GBy, b: GBy) => JSON.stringify(who(a)) === JSON.stringify(who(b));
  const stateOf = (t: GThread): State => (t.done ? "done" : t.claim ? "claimed" : t.updated + QUIET_DAYS * 86_400_000 <= now() ? "quiet" : "open");
  const waiting = (t: GThread) => !t.done && t.posts.some((p, i) => p.kind === "question" && !t.posts.slice(i + 1).some((q) => !same(q.by, p.by)));
  const holds = (p: GPost) => p.by === "person" && !p.ended && (p.until === undefined || p.until > now());
  const list = (states: readonly State[] = SHOW.open) => [...all().values()].filter((t) => states.includes(stateOf(t))).sort((a, b) => b.updated - a.updated || (a.id < b.id ? 1 : -1));
  const memory = { all: () => [...notes.all().values()], get: (id: string) => notes.get(id) };
  const kept = (p: GPost) => (p.decided ? keptNote(memory, p) : undefined);
  function search(query: string): { thread: GThread; post: GPost }[] {
    const q = [...words(query)].slice(0, 20), hits: { thread: GThread; post: GPost; score: number }[] = [];
    if (!q.length) return [];
    for (const t of all().values()) {
      const title = t.title.toLowerCase(), left = new Set(q.filter((w) => !title.includes(w)));
      let best = t.posts[0], most = 0;
      for (const p of t.posts) { const x = p.text.toLowerCase(), n = q.filter((w) => x.includes(w)); for (const w of n) left.delete(w); if (n.length > most) { most = n.length; best = p; } }
      if (!left.size) hits.push({ thread: t, post: best, score: q.filter((w) => title.includes(w)).length });
    }
    return hits.sort((a, b) => b.score - a.score || b.thread.updated - a.thread.updated);
  }
  function badWords(text: unknown, title?: unknown): string | null {
    if (typeof text !== "string" || !text.trim()) return "a post needs a text";
    if (text.length > TEXT_MAX) return `a post is at most ${TEXT_MAX.toLocaleString("en-US")} characters`;
    if (title !== undefined && (typeof title !== "string" || !line(title) || line(title).length > TITLE_MAX)) return `a thread needs a title of at most ${TITLE_MAX} characters`;
    return hasCredential(`${title ?? ""}\n${text}`) ? "it contains what looks like a credential, which every agent would read" : null;
  }
  const guarded = <T>(run: () => Promise<R<T>>): Promise<R<T>> => copy.turn(async () => { try { return await run(); } catch (e) { return no(`it couldn't be kept: ${(e as Error).message}`); } });

  // ================= the person's
  const findPost = (id: string): { t: GThread; p: GPost } | undefined => { for (const t of all().values()) { const p = t.posts.find((x) => x.id === id); if (p) return { t, p }; } };
  /** The person's next version of a post, signed; of one that says it's theirs, their first. */
  async function sign(t: GThread, p: GPost, what: Partial<PostData>): Promise<{ t: GThread; p: GPost }> {
    const title = copy.of(t.id).find((k: Kept) => k.rec.kind === "post" && k.rec.data.post === p.id && k.rec.data.title !== undefined)?.rec.data.title as string | undefined;
    await copy.make("post", t.id, { post: p.id, ...(title ? { title } : {}), kind: "note", text: p.text, ...(p.until !== undefined ? { until: p.until } : {}), ...what } satisfies PostData, "person");
    return findPost(p.id)!;
  }
  const badDate = (u: unknown) => (u !== undefined && !(Number.isSafeInteger(u) && (u as number) > now()) ? "until: a time to come" : null);
  const personPost = (i: { thread?: string; title?: string; text: string; until?: number }) => guarded<{ t: GThread; p: GPost }>(async () => {
    const t = i.thread === undefined ? undefined : get(i.thread);
    if (i.thread !== undefined && !t) return no("there's no such thread");
    if (t && i.title !== undefined) return no("a reply has its thread's title");
    if (!t && i.title === undefined) return no("a new thread needs a title");
    const why = badWords(i.text, i.title) ?? badDate(i.until);
    if (why) return no(why);
    if (t && t.posts.length >= POSTS_MAX) return no(`that thread has its ${POSTS_MAX} posts: start a new one`);
    const title = t ? undefined : line(i.title!);
    // (sent again as its answer was lost: the one there is)
    for (const x of t ? [t] : all().values()) { const p = x.posts.find((q) => q.by === "person" && !q.ended && q.text === i.text && now() - q.at < AGAIN_MS && q.until === i.until); if (p && (t || x.title === title)) return { ok: true, t: x, p }; }
    const id = t?.id ?? newId("t"), post = newId("p");
    await copy.make("post", id, { post, ...(title ? { title } : {}), kind: "note", text: i.text, ...(i.until !== undefined ? { until: i.until } : {}) } satisfies PostData, "person");
    return { ok: true, ...findPost(post)! };
  });
  const theirs = (id: string, run: (x: { t: GThread; p: GPost }) => Promise<R<{ t: GThread; p: GPost }>>) => guarded<{ t: GThread; p: GPost }>(async () => { const x = findPost(id); return !x || !(x.p.by === "person" || doubt(x.p)) ? no("there's no such post of yours") : run(x); });
  const edit = (id: string, what: { text?: string; until?: number | null }, read?: string) => theirs(id, async ({ t, p }) => {
    if (!holds(p)) return no("it no longer holds: post a new one");
    if (read !== undefined && read !== p.text) return no(CHANGED);
    const why = badWords(what.text ?? p.text) ?? badDate(what.until ?? undefined);
    if (why) return no(why);
    return { ok: true, ...(await sign(t, p, { ...(what.text === undefined ? {} : { text: what.text }), ...(what.until === undefined ? {} : { until: what.until ?? undefined }) })) };
  });
  const withdraw = (id: string) => theirs(id, async ({ t, p }) => (p.ended ? { ok: true, t, p } : { ok: true, ...(await sign(t, p, { ended: "withdrawn" })) }));
  const keep = (id: string, read?: string) => theirs(id, async ({ t, p }) => (read !== undefined && read !== p.text && read !== keepable(p.text) ? no(CHANGED) : p.by === "person" ? { ok: true, t, p } : { ok: true, ...(await sign(t, p, {})) }));
  const done = (id: string, is: boolean) => guarded<{ t: GThread }>(async () => {
    if (!get(id)) return no("there's no such thread");
    if (!!get(id)!.done !== is) await copy.make("done", id, is ? {} : { open: true }, "person");
    return { ok: true, t: get(id)! };
  });
  /** What the person makes of a rule an agent suggests: kept, it's a decision of theirs in memory (host/src/verbs/board.ts). */
  async function decide(id: string, is: boolean, text?: string, read?: string): Promise<R<{ t: GThread; p: GPost; note?: unknown; warn?: string; stands?: unknown }>> {
    const x = findPost(id);
    if (!x || x.p.kind !== "proposal") return no("there's no such proposal");
    const { t, p } = x, k = keptNote(memory, p), was = p.decided;
    const settle = (how: "kept" | "dropped", note?: string) => guarded<{ t: GThread; p: GPost }>(async () => { if (was?.how !== how || was.note !== note) await copy.make("decide", t.id, { post: id, how, ...(note ? { note } : {}) }, "person"); return { ok: true, ...findPost(id)! }; });
    let note = k?.note, warn: string | undefined;
    if (is && read !== undefined && read !== (note && (was || note.archived) ? k!.words : keepable(p.text))) return no(CHANGED);
    if (!is) {
      if (note && !k!.replaced && !note.archived) { const r = await notes.change({ id: note.id, archived: true }); if (r.ok === false) return r; note = r.note; }
      const r = await settle("dropped", note?.id);
      return r.ok ? { ...r, ...(note ? { note } : {}), ...(k?.replaced && k.holds ? { stands: k.now } : {}) } : r;
    }
    if (k?.replaced) return no(`you've replaced it in memory since, with ${k.now.id}${k.now.archived ? " (archived)" : ""}: change that one there`);
    if (note && text !== undefined) return no(`it's kept already, as ${note.id}: change it in memory`);
    if (note?.archived) { const r = await notes.change({ id: note.id, archived: false }); if (r.ok === false) return r; note = r.note; }
    if (!note) {
      const said = keepable(text ?? p.text), first = headOf(said);
      if (!said) return no("a decision needs a text");
      if (text === undefined && said.length > KEEP_MAX) return no(`it has ${said.length.toLocaleString("en-US")} characters, and your decisions share the room there is in what every agent is given: keep it in your own words, in at most some ${KEEP_MAX.toLocaleString("en-US")}`);
      const r = await notes.write({ kind: "decision", description: first, body: `${first !== said ? `${said}\n\n` : ""}${FROM(p.id)} thread ${t.id}, proposed by ${nameOf(who(p.by))}.)` });
      if (r.ok === false) return r;
      note = r.note; warn = r.warn;
    }
    const r = await settle("kept", note.id);
    return r.ok ? { ...r, note, ...(warn ? { warn } : {}) } : r;
  }

  // ================= the person's verbs, as the board's window asks them
  const post1 = (t: GThread, p: GPost) => {
    const n = t.posts.indexOf(p) + 1, b = { id: p.id, n, at: p.at };
    if (p.by === "person" || doubt(p)) return { ...b, by: { person: true }, thread: t.id, title: t.title, scope: SCOPE, to: [], text: p.text, version: p.version, holds: holds(p), ...(p.until !== undefined ? { until: p.until } : {}), ...(p.changed ? { changed: { at: p.changed } } : {}), ...(p.ended ? { ended: p.ended } : {}), ...(p.by === "person" ? {} : { doubt: true, reads: keepable(p.text) }) };
    if (p.kind !== "proposal") return { ...b, by: who(p.by), kind: p.kind, text: p.text };
    const keeps = keepable(p.text), k = kept(p);
    return { ...b, by: who(p.by), kind: p.kind, text: p.text, keeps, ...(keeps.length > KEEP_MAX ? { long: true } : {}), ...(p.decided ? { decided: { ...p.decided, holds: !!k?.holds, ...(k?.holds && !notes.given(k.now) ? { noRoom: true } : {}), ...(k ? { now: k.now.id, words: k.words } : {}) } } : {}) };
  };
  const head1 = (t: GThread) => ({ id: t.id, title: t.title, scope: SCOPE, created: t.created, updated: t.updated, state: stateOf(t), by: who(t.posts[0].by), replies: t.posts.length - 1, waiting: waiting(t), ...(t.claim ? { claim: { by: who(t.claim.by), at: t.claim.at, until: t.claim.until } } : {}), ...(t.done ? { done: { by: who(t.done.by), at: t.done.at } } : {}) });
  /** Every connected host's answer that came in time. */
  const hosts = async (method: string, params: unknown, ms = 4000): Promise<any[]> => (await Promise.all(o.peers().map((h) => Promise.race([h.call(method, params).then((r) => r.result, () => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))])))).filter(Boolean);
  const num = (x: unknown) => (Number.isSafeInteger(x) && (x as number) > 0 ? (x as number) : 0);
  async function wake(post: string) { await Promise.race([o.flush(), new Promise((r) => setTimeout(r, 10_000))]); const l = await hosts("board.wake", { post }, 10_000); return { wakes: l.reduce((n, r) => n + num(r.wakes), 0), had: l.reduce((n, r) => n + num(r.had), 0) }; }
  /** How many of the hosts' agents have each post of the person's in a thread. */
  async function seenBy(t: GThread): Promise<Map<string, { n: number; of: number }>> {
    const out = new Map<string, { n: number; of: number }>();
    if (t.posts.some(holds)) for (const r of await hosts("board.thread", { thread: t.id, max: 500 }, 1500)) for (const p of Array.isArray(r.posts) ? r.posts : []) if (p?.seen && typeof p.id === "string") { const x = out.get(p.id) ?? { n: 0, of: 0 }; out.set(p.id, { n: x.n + num(p.seen.n), of: x.of + num(p.seen.of) }); }
    return out;
  }
  const mine = () => [...all().values()].flatMap((t) => t.posts.filter((p) => holds(p) || doubt(p)).map((p) => ({ t, p }))).sort((a, b) => b.p.at - a.p.at);
  async function call(method: string, p: any = {}): Promise<Reply | null> {
    const bad = (message: string): Reply => ({ error: { code: -32602, message } });
    const cap = (def: number) => Math.min(Number.isSafeInteger(p.max) && p.max > 0 ? p.max : def, 1000);
    const from = <T>(l: T[], id: (x: T) => string) => { const at = p.after === undefined ? 0 : l.findIndex((x) => id(x) === p.after) + 1; return p.after !== undefined && !at ? [] : l.slice(at); };
    switch (method) {
      case "board.list": { const l = from(list(SHOW[p.show ?? "open"] ?? SHOW.open), (t) => t.id), max = cap(100); return { result: { threads: l.slice(0, max).map(head1), more: l.length > max } }; }
      case "board.thread": {
        const t = get(p.thread);
        if (!t) return bad("there's no such thread");
        const end = p.before === undefined ? t.posts.length : t.posts.findIndex((q) => q.id === p.before), at = Math.max(0, end - cap(100)), seen1 = await seenBy(t);
        return { result: { thread: head1(t), posts: t.posts.slice(at, Math.max(0, end)).map((q) => ({ ...post1(t, q), ...(holds(q) && seen1.has(q.id) ? { seen: seen1.get(q.id) } : {}) })), more: at > 0 } };
      }
      case "board.search": { const l = search(String(p.query ?? "")), max = cap(50); return { result: { hits: l.slice(0, max).map((h) => ({ thread: head1(h.thread), post: post1(h.thread, h.post) })), more: l.length > max } }; }
      case "board.mine": return { result: { posts: mine().slice(0, 1000).map(({ t, p: q }) => post1(t, q)), more: false, trouble: null, limit: "" } };
      case "board.proposals": { const l = from([...all().values()].flatMap((t) => t.posts.filter((q) => q.kind === "proposal" && q.by !== "person" && !("unknown" in q.by) && (p.show === "all" || !q.decided)).map((q) => ({ t, q }))).sort((a, b) => b.q.at - a.q.at), (x) => x.q.id), max = cap(100); return { result: { proposals: l.slice(0, max).map(({ t, q }) => ({ thread: head1(t), post: post1(t, q) })), more: l.length > max } }; }
      case "board.post": {
        if (p.to?.length) return bad("a post for every host is for every agent there");
        const r = await personPost({ text: p.text, ...(p.thread === undefined ? {} : { thread: p.thread }), ...(p.title === undefined ? {} : { title: p.title }), ...(p.until === undefined ? {} : { until: p.until }) });
        return r.ok === false ? bad(r.why) : { result: { thread: head1(r.t), post: post1(r.t, r.p), ...(p.wake === true ? await wake(r.p.id) : {}) } };
      }
      case "board.edit": { if (p.to?.length) return bad("a post for every host is for every agent there"); const r = await edit(String(p.post), { text: p.text, until: p.until }, p.seen); return r.ok === false ? bad(r.why) : { result: { post: post1(r.t, r.p) } }; }
      case "board.withdraw": { const r = await withdraw(String(p.post)); return r.ok === false ? bad(r.why) : { result: { post: post1(r.t, r.p) } }; }
      case "board.keep": { const r = await keep(String(p.post), p.seen); return r.ok === false ? bad(r.why) : { result: { post: post1(r.t, r.p) } }; }
      case "board.done": { const r = await done(String(p.thread), p.done === true); return r.ok === false ? bad(r.why) : { result: { thread: head1(r.t) } }; }
      case "board.decide": { const r = await decide(String(p.post), p.keep === true, p.text, p.seen); if (r.ok === false) return bad(r.why); const { ok: _ok, t, p: q, ...rest } = r; return { result: { thread: head1(t), post: post1(t, q), ...rest } }; }
      case "board.reach": { if (p.to?.length) return { result: { agents: 0, wakes: 0 } }; const l = await hosts("board.reach", p.post === undefined ? { scope: SCOPE } : { post: p.post }); return { result: { agents: l.reduce((n, r) => n + num(r.agents), 0), wakes: l.reduce((n, r) => n + num(r.wakes), 0) } }; }
      case "board.wake": { const x = findPost(String(p.post)); return !x || !holds(x.p) ? bad("it no longer holds: post a new one") : { result: { post: post1(x.t, x.p), ...(await wake(x.p.id)) } }; }
    }
    return null;
  }
  return { call, get, list };
}
export type Board = ReturnType<typeof openBoard>;
