// Messages between agents (P6, part 2): one primitive, a message to a handle; on another host of the person's that works
// with this one (peers/peers.ts), handle@host.
//   - Every conversation has a handle (a person reads "name for messages") from the moment it's made, in a project or not:
//     the person's choice, or one the host makes from its title (web/workspace/agent-name.ts), no other agent's on this
//     host. One made before there was a title (agent-1) is a stand-in, and gives way to the title's as long as nobody can
//     know it. After that a name changes only by the person's word: others write to it, and it stands in notes, posts and
//     a project's record, so a chat called something else keeps the name that those lead to.
//   - Tags are the person's to give. Two agents may write to each other only if their conversations share one: the person
//     decides who talks to whom. A project (global/projects.ts) is a tag, and the first of them is the one the chat is in.
//   - A handle is one agent's wherever it's used: no agent may write to two of one name, nor have the name of one it may
//     write to. What would break that is refused. So two projects may each have a "tests". A handle an agent gave up (it
//     was renamed, left a tag, or was removed) goes to no other agent that those who knew it may write to.
//   - A message is delivered into the recipient's conversation as that agent's message (chats.ts send, from), quoted
//     as material from it, never as the person's words. Its sender is the host's word (the calling conversation's
//     handle), never anything in the call.
//   - The guards, which alert the person and never drop silently: a third near-identical message in a row to the
//     same agent is refused; 30 a minute per sender and 250 a day per pair stop it, and the person is told. A retried
//     send (the same text to the same agent, while it's held or queued, however long, or within 20 s of its delivery or
//     of its queued turn starting; across restarts too) is the same message, sent once. What looks like a credential
//     (secrets.ts: the patterns, and the host's own secrets by value) is never sent; a known key of 8 to 15 characters
//     is masked in the text. The guards know a message by what it was as sent, kept as a hash.
//   - A delivered message starts a turn in the recipient with the same permissions as any of the person's agents, so an
//     agent steered by text it read can ask another to act. The framing is advice to the model, not a boundary: the
//     person's controls are the tags (who may write to whom) and the pause.
//   - The person can pause messages on this host: what's sent meanwhile is held (listed) and delivered on resume, unless
//     its sender's deadline (within_minutes) passed: then it's discarded, never delivered late.
//   - To an agent on another host: held here, on disk, until that host has it, and tried again whenever it's connected; its
//     id is known there, so a try whose answer got lost is no second message. Both hosts ask for a shared tag (the same tag
//     on both is one group) and both count: what comes is as good as that host's word, so for the agents there and for the
//     host as a whole. Which host it's from is this one's word (a signed record says its name), never the message's.
// Kept in <host>/messages/agents.json (a versioned state file, written before memory changes).
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Chats } from "../chats/chats.ts";
import { placeOf } from "../address.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { freeName, nameFrom } from "../../../web/workspace/agent-name.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { hasCredential, inName, scrubCredentials } from "../secrets.ts";

export const TAG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const REPEATS = 3, PER_MINUTE = 30, PER_PAIR_DAY = 250, MAX_TEXT = 64_000, MAX_TAGS = 10, MAX_HELD = 1000;
/** from all the agents of another host */
export const HOST_MINUTE = 60, HOST_DAY = 1000;
const DEDUPE_DELIVERED_MS = 20_000, MAX_DEADLINE_MIN = 7 * 24 * 60;
const MASKED = " A key this host knows was in it: [key] is in its place.";
const norm = (t: string) => t.toLowerCase().replace(/[0-9]+/g, "#").replace(/\s+/g, " ").trim();

/** no handle: only until it can be given one (the disk failed): it neither sends nor gets messages till then */
export type AgentEntry = { handle?: string; tags: string[]; /** the host made its name: of its title, or a stand-in for one (absent: the person's choice) */ auto?: "title" | "plain" };
type Named = AgentEntry & { handle: string };
/** a handle given up: where (no tags: everywhere, from before handles were a project's), and by which conversation, which
 *  may have it again */
type Retired = { handle: string; tags?: string[]; by?: string };
/** `sent`: the hash of the message as sent (sendKey), where its text here may be masked */
export type Held = { id: string; from: string; to: string; text: string; at: number; expires?: number; fromConversation: string; toConversation: string; sent?: string; /** on another host: its id (toConversation is "") */ host?: string };
/** retired: so that nothing meant for the old agent reaches a new one */
type State = { agents: Record<string, AgentEntry>; paused: boolean; held: Held[]; retired: Retired[]; /** the agents on other hosts that share a tag with one here, as each host last said */ away?: Record<string, Named[]> };
const HOST_ID = /^[a-z2-7]{26}$/, AWAY_MAX = 200;
const isHandle = (h: unknown): h is string => typeof h === "string" && HANDLE_RE.test(h), areTags = (l: unknown) => Array.isArray(l) && l.every((t) => typeof t === "string" && TAG_RE.test(t));
const isEntry = (e: any) => !!e && typeof e === "object" && (e.handle === undefined || isHandle(e.handle)) && areTags(e.tags) && e.tags.length <= MAX_TAGS && (e.auto === undefined || e.auto === "title" || e.auto === "plain"), isNamed = (e: any): e is Named => isEntry(e) && !!e.handle;
const isHeld = (h: any) => !!h && typeof h.id === "string" && typeof h.from === "string" && typeof h.to === "string" && typeof h.text === "string" && Number.isFinite(h.at) && (h.expires === undefined || Number.isFinite(h.expires)) && typeof h.fromConversation === "string" && typeof h.toConversation === "string" && (h.sent === undefined || typeof h.sent === "string") && (h.host === undefined || HOST_ID.test(h.host));
export const MESSAGES_STATE: StateFormat<State> = {
  name: "agent messages", version: 2, initial: () => ({ agents: {}, paused: false, held: [], retired: [] }),
  migrations: { 1: (d: any) => ({ ...d, retired: Array.isArray(d?.retired) ? d.retired.map((handle: unknown) => ({ handle })) : undefined }) },
  check: (d: any) => {
    if (!d || typeof d !== "object" || !d.agents || typeof d.agents !== "object" || typeof d.paused !== "boolean" || !Array.isArray(d.held) || !Array.isArray(d.retired)) throw new Error("not {agents, paused, held, retired}");
    if (!d.retired.every((r: any) => !!r && isHandle(r.handle) && (r.tags === undefined || areTags(r.tags)) && (r.by === undefined || typeof r.by === "string"))) throw new Error("a bad retired handle");
    for (const [c, e] of Object.entries(d.agents)) if (!/^[a-z2-7]{16}$/.test(c) || !isEntry(e)) throw new Error(`a bad agent entry for ${c.slice(0, 20)}`);
    if (!d.held.every(isHeld)) throw new Error("a bad held message");
    if (d.away !== undefined && !(d.away && typeof d.away === "object" && Object.entries(d.away).every(([h, l]) => HOST_ID.test(h) && Array.isArray(l) && l.length <= AWAY_MAX && l.every(isNamed)))) throw new Error("bad agents of another host");
    return d as State;
  },
};

/** …with what a conversation gives up: one of its own there already takes the tags too. */
function retire(l: Retired[], by: string, e: AgentEntry): Retired[] {
  if (!e.handle || !e.tags.length) return l;
  const had = l.find((r) => r.handle === e.handle && r.by === by);
  return [...l.filter((r) => r !== had), { handle: e.handle, tags: [...new Set([...(had?.tags ?? []), ...e.tags])], by }];
}

/** a message given to its recipient's conversation (`to`): delivered (when), or put in its queue. What's held isn't
 *  here: the held list says it (files written before that may have "held" and "failed", and no `to`) */
type Send = { id: string; at: number; state: "delivered" | "queued" | "held" | "failed"; n: number; to?: string };
/** the guards' counts, the last texts to each agent (a hash of each; a file from before has the texts), the recent sends
 *  (for deduplication) and when the person was last told, kept across restarts */
type Rates = { recent: Record<string, string[]>; sentAt: Record<string, number[]>; sends: Record<string, Send>; alerted: Record<string, number> };
const isSend = (x: any) => !!x && typeof x.id === "string" && Number.isFinite(x.at) && ["delivered", "queued", "held", "failed"].includes(x.state) && Number.isFinite(x.n) && (x.to === undefined || typeof x.to === "string");
const RATES_STATE: StateFormat<Rates> = {
  name: "agent message rates", version: 2, initial: () => ({ recent: {}, sentAt: {}, sends: {}, alerted: {} }),
  migrations: { 1: (d: any) => ({ ...d, sends: {}, alerted: {} }) },
  check: (d: any) => {
    if (!d || typeof d.recent !== "object" || typeof d.sentAt !== "object" || !d.sends || typeof d.sends !== "object" || !d.alerted || typeof d.alerted !== "object") throw new Error("not {recent, sentAt, sends, alerted}");
    if (!Object.values(d.sends).every(isSend) || !Object.values(d.alerted).every((x) => Number.isFinite(x))) throw new Error("bad sends or alerted");
    for (const v of Object.values(d.recent)) if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new Error("bad recent");
    for (const v of Object.values(d.sentAt)) if (!Array.isArray(v) || !v.every((x) => Number.isFinite(x))) throw new Error("bad sentAt");
    return d as Rates;
  },
};

/** Why another host doesn't take a message (receive), and what its sender is told of that. */
const NO = { message: "it isn't one it reads", agent: "no agent of that name there shares a tag with you", several: "two agents there have that name for you: the person can give one another name", credential: "it contains what looks like a credential", repeat: `it's the same message ${REPEATS} times in a row` }, LATER = { paused: "the person paused messages between agents", many: "this host's agents have written as many as they may for now", failed: "it couldn't be given to that agent" };
const oneOf = (l: Record<string, string>, k: string) => (Object.hasOwn(l, k) ? l[k] : undefined);
type No = keyof typeof NO; type Later = keyof typeof LATER;
/** what messages need of the conversations (Chats) */
type ChatsLike = Pick<Chats, "get" | "send" | "messageState" | "exists" | "titleOf" | "took"> & Partial<Pick<Chats, "resolveSenders" | "ids">>;
/** …and of the person's other hosts that work with this one: place, this one's name (address.ts placeOf). */
type Others = { place: string; list(): { id: string; name: string; connected: boolean }[]; call(id: string, method: string, params: unknown, within?: number): Promise<{ result?: any; error?: { code: number; message: string } }> };
export type MessagesOptions = { dir: string; chats: ChatsLike; others?: Others; log?: (s: string) => void; alert?: (conversation: string, text: string) => void; now?: () => number; retryMs?: number;
  /** the host's own secrets (its relay token, its open models' keys, its agents' tool tokens): never sent, by value (one
   *  shorter than 16 characters: masked) */
  known?: () => readonly string[];
  /** an agent's name or tags, or the person's pause, changed */
  changed?: () => void };
export type Messages = ReturnType<typeof openMessages>;

export function openMessages(o: MessagesOptions) {
  const log = o.log ?? (() => {});
  const now = o.now ?? Date.now;
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  const path = join(o.dir, "agents.json");
  let st: State = readState(path, MESSAGES_STATE);
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  /** (from, to: conversations, which stay what they are when an agent is renamed; on another host, handle@its id) */
  const sendKey = (from: string, to: string, text: string) => hash(`${from}\0${to}\0${text}`);
  const keyOf = (m: Held) => m.sent ?? sendKey(m.fromConversation || m.from, m.host ? `${m.to}@${m.host}` : m.toConversation, m.text);
  /** A message as it's held, shown and delivered: every known key in it masked, also one learned since it was sent. */
  const mask = (m: Held, known = o.known?.() ?? []): Held => { const text = scrubCredentials(m.text, known); return text === m.text ? m : { ...m, text, sent: keyOf(m) }; };
  /** Write the state, then keep it: nothing changes in memory unless it's on disk. */
  const commit = (s: State) => { const kn = o.known?.() ?? [], next = { ...s, held: s.held.map((m) => mask(m, kn)) }; writeState(path, MESSAGES_STATE, next); st = next; };
  // (a conversation removed while the host was down, or before its handle was retired: retired now, what's held to or
  //  from it discarded)
  {
    // (gone: its folder isn't on this host (removed). One that's there but couldn't be opened now (unreadable, a newer
    //  log format) keeps its handle and what's held for it)
    const gone = Object.keys(st.agents).filter((c) => !o.chats.exists(c));
    if (gone.length) {
      const agents = Object.fromEntries(Object.entries(st.agents).filter(([c]) => !gone.includes(c)));
      const held = st.held.filter((m) => !gone.includes(m.fromConversation) && !gone.includes(m.toConversation));
      try { commit({ ...st, agents, held, retired: gone.reduce((l, c) => retire(l, c, st.agents[c]), st.retired) }); } catch (e) { log(`[messages] removed conversations' handles weren't retired: ${(e as Error).message}`); }
    }
  }
  // (the guards' counts, kept in rates.json so a restart doesn't reset them)
  const alertedAt = new Map<string, number>();
  const ratesPath = join(o.dir, "rates.json");
  let rates: Rates = RATES_STATE.initial();
  // (a file this host can't read (a newer version, damage) is left as it is: counted afresh in memory, never written over)
  let ratesWritable = true;
  try { rates = readState(ratesPath, RATES_STATE); } catch (e) { ratesWritable = false; log(`[messages] the rate counts can't be read (${(e as Error).message}): counted afresh, the file left as it is`); }
  const recent = new Map<string, string[]>(Object.entries(rates.recent).map(([k, v]) => [k, v.map((x) => (/^[0-9a-f]{64}$/.test(x) ? x : hash(x)))])), sentAt = new Map<string, number[]>(Object.entries(rates.sentAt));
  const sends = new Map<string, Send>(Object.entries(rates.sends));
  for (const [k, v] of Object.entries(rates.alerted)) alertedAt.set(k, v);
  /** The recent sends as they stand now: a queued one stays while it waits, however long; once its turn started it's
   *  delivered, as of then; one that was dropped (by Stop, or by a restart that found its turn never began), or
   *  delivered 20 s ago, is forgotten. */
  const settleSends = (t: number) => {
    for (const [k, v] of sends) {
      let s = v;
      const ms = v.to ? o.chats.messageState(v.to, v.id) : null;
      if (ms?.uncertain) continue; // until the sender chooses to repeat it
      if (v.state === "queued" && v.to) {
        // (a conversation that can't be opened for now can't say: kept until it can)
        if (ms?.state === "queued" || (!ms && !o.chats.get(v.to) && o.chats.exists(v.to))) continue;
        if (ms?.state === "started") { s = { ...v, state: "delivered", at: ms.at ?? t }; sends.set(k, s); }
      }
      if (s.state !== "delivered" || ms?.state === "dropped" || t - s.at >= DEDUPE_DELIVERED_MS) sends.delete(k);
    }
  };
  const keepRates = () => {
    const t = now();
    const s2: Record<string, number[]> = {};
    for (const [k, v] of sentAt) { const live = v.filter((x) => Math.abs(t - x) < 86_400_000); if (live.length) s2[k] = live; else sentAt.delete(k); }
    // (an agent of another host's is a name it says: not remembered for good)
    for (const k of recent.keys()) if (k.includes("@") && !s2[k]) recent.delete(k);
    settleSends(t);
    for (const [k, v] of alertedAt) if (t - v > 86_400_000) alertedAt.delete(k);
    if (!ratesWritable) return;
    try { writeState(ratesPath, RATES_STATE, { recent: Object.fromEntries(recent), sentAt: s2, sends: Object.fromEntries(sends), alerted: Object.fromEntries(alertedAt) }); } catch (e) { log(`[messages] the rate counts weren't written: ${(e as Error).message}`); }
  };

  const entry = (conversation: string): AgentEntry | undefined => (Object.hasOwn(st.agents, conversation) ? st.agents[conversation] : undefined);
  const share = (a: readonly string[], b: readonly string[]) => a.some((t) => b.includes(t));
  /** Those with that handle: on this host, or with one of these tags. */
  const named = (handle: string, tags?: readonly string[]) => Object.entries(st.agents).filter(([, e]) => e.handle === handle && (!tags || share(e.tags, tags))).map(([c]) => c);
  /** The one a conversation's agent means by a handle: there's never a second one it may write to. */
  const meant = (conversation: string, handle: string) => named(handle, entry(conversation)?.tags ?? []).find((c) => c !== conversation);
  /** …but where two that had no name before, or were put together by hand, got into its reach all the same: then neither is meant. */
  const twoOf = (conversation: string, handle: string) => named(handle, entry(conversation)?.tags ?? []).filter((c) => c !== conversation).length > 1;

  // A message from before the sender's conversation was recorded: match its original
  // deduplication record, never a new owner of the same handle.
  o.chats.resolveSenders?.((to, id, text) => Object.keys(st.agents).find((c) => sends.get(sendKey(c, to, text))?.id === id));

  /** Why a conversation can't have this handle with these tags (see the top), or null. `own`: which conversation it is. */
  function taken(handle: string, tags: readonly string[], own?: string): string | null {
    const near = Object.entries(st.agents).filter(([c, e]) => c !== own && !!e.handle && share(e.tags, tags));
    // (where it has that name now, or had it: nobody else's was in between)
    const cur = own === undefined ? undefined : entry(own), had = [...(cur?.handle === handle ? cur.tags : []), ...st.retired.flatMap((r) => (r.by && r.by === own && r.handle === handle ? r.tags ?? [] : []))], joins = tags.filter((t) => !had.includes(t));
    // (whoever may write to this one, and whom else they may write to)
    for (const [x, tagsX] of [[own, tags] as const, ...near.map(([c, e]) => [c, e.tags] as const)]) {
      if (near.some(([c, e]) => c === x && e.handle === handle) || Object.entries(st.agents).some(([c, e]) => c !== own && c !== x && e.handle === handle && share(e.tags, tagsX))) return `another agent is @${handle} already ${x === own ? "there" : "for one of those it could write to"}: give one of them another name`;
      if ((x === own || share(tagsX, joins)) && st.retired.some((r) => r.handle === handle && (!r.by || r.by !== own) && (!r.tags || share(r.tags, x === own ? joins : tagsX)))) return `@${handle} was another agent's there, which has another name now or is gone: use a new one`;
    }
    // (joining brings those it may write to into its reach: two of them mustn't have one name)
    const names = near.map(([, e]) => e.handle!), twice = names.find((h, i) => names.indexOf(h) !== i);
    return twice ? `it could write to two agents called @${twice}: give one of them another name first` : null;
  }

  /** stand-ins that no agent and no other host was given yet, since this host started */
  const unknown = new Set<string>();
  /** A name of the host's making for a conversation: its title's, or a stand-in; no other agent's here, now or before. */
  function made(conversation: string, used = usedBut(conversation)): { handle: string; auto: "title" | "plain" } {
    const known = o.known?.() ?? [], free = (h: string) => !used.has(h) && !inName([h], known);
    let title = "";
    try { title = o.chats.titleOf(conversation, (s) => scrubCredentials(s, known)); } catch (e) { log(`[messages] ${conversation}: its title couldn't be read (${(e as Error).message})`); }
    const base = hasCredential(title, known) ? "" : nameFrom(title);
    return { handle: freeName(base, free), auto: base ? "title" : "plain" };
  }
  const usedBut = (conversation: string) => new Set([...Object.entries(st.agents).flatMap(([c, e]) => (c !== conversation && e.handle ? [e.handle] : [])), ...st.retired.flatMap((r) => (r.by === conversation ? [] : [r.handle]))]);
  /** One that was just made, or was just given its title: its name. */
  function named1(conversation: string): void {
    const cur = entry(conversation);
    const meta = o.chats.get(conversation)?.meta;
    // (one whose agent has run may have written it anywhere)
    if (!meta || (cur?.handle && !(cur.auto === "plain" && !meta.started && !meta.thread && (!cur.tags.length || unknown.has(conversation))))) return;
    const n = made(conversation);
    if (cur?.handle && n.auto === "plain") return;
    commit({ ...st, agents: { ...st.agents, [conversation]: { ...n, tags: cur?.tags ?? [] } } });
    if (n.auto === "plain") unknown.add(conversation); else unknown.delete(conversation);
  }
  // (those from before every agent had one, together; also one whose name couldn't be written as it was made)
  {
    const without = (o.chats.ids?.() ?? []).filter((c) => !entry(c)?.handle).map((c) => [o.chats.get(c)?.meta.created ?? 0, c] as const).sort((x, y) => x[0] - y[0]).map(([, c]) => c), used = usedBut(""), agents = { ...st.agents };
    for (const c of without) { const n = made(c, used); used.add(n.handle); agents[c] = { ...n, tags: agents[c]?.tags ?? [] }; }
    if (without.length) try { commit({ ...st, agents }); log(`[messages] ${without.length} agent${without.length === 1 ? " was" : "s were"} given a name`); } catch (e) { log(`[messages] agents couldn't be given their names: ${(e as Error).message}`); }
  }

  /** The person sets a conversation's handle ("": the host makes it one) and tags. */
  function setAgent(conversation: string, p: { handle?: unknown; tags?: unknown }): { ok: true; agent: AgentEntry } | { ok: false; why: string } {
    if (!o.chats.get(conversation)) return { ok: false, why: "no such conversation on this host" };
    const cur = entry(conversation);
    let handle = cur?.handle, auto = cur?.auto;
    if (p.handle !== undefined && p.handle !== "" ) {
      const h = typeof p.handle === "string" ? p.handle.trim().replace(/^@/, "").toLowerCase() : "";
      if (!HANDLE_RE.test(h)) return { ok: false, why: "the name: 3 to 40 lowercase letters, digits and dashes, not starting or ending with a dash" };
      handle = h; auto = undefined;
    }
    let tags = cur?.tags ?? [];
    if (p.tags !== undefined) {
      if (!Array.isArray(p.tags) || p.tags.length > MAX_TAGS || !p.tags.every((t) => typeof t === "string" && TAG_RE.test(t))) return { ok: false, why: `tags: at most ${MAX_TAGS}, each lowercase letters, digits, - and _` };
      tags = [...new Set(p.tags as string[])];
    }
    if (inName([p.handle !== undefined && handle, p.tags !== undefined && tags], o.known?.() ?? [])) return { ok: false, why: "a key this host knows is in that name: use another" };
    // (one of the host's making gives way where another has it, unless some there know this agent by it)
    const own = handle === cur?.handle;
    if (!handle || (p.handle === "" && !auto) || (own && auto && !cur!.tags.some((t) => tags.includes(t)) && taken(handle, tags, conversation))) { const n = made(conversation); handle = n.handle; auto = n.auto; }
    const agent: AgentEntry = { handle, tags, ...(auto ? { auto } : {}) };
    if (cur && JSON.stringify([cur.handle, cur.tags, cur.auto]) === JSON.stringify([handle, tags, auto])) return { ok: true, agent };
    const why = taken(handle, tags, conversation);
    if (why) return { ok: false, why };
    // (its old name, and its name where it no longer is, stay its own; what it sent, and what's held for it, goes on under
    //  its new one)
    const left = cur?.tags.filter((t) => !tags.includes(t)) ?? [];
    const retired = !cur?.handle ? st.retired : cur.handle !== handle ? retire(st.retired, conversation, cur) : left.length ? retire(st.retired, conversation, { handle: cur.handle, tags: left }) : st.retired;
    const held = st.held.map((m) => (m.fromConversation === conversation ? { ...m, sent: keyOf(m), from: handle! } : m.toConversation === conversation ? { ...m, to: handle! } : m));
    try { commit({ ...st, agents: { ...st.agents, [conversation]: agent }, retired, held }); } catch (e) { return { ok: false, why: `it couldn't be saved: ${(e as Error).message}` }; }
    try { o.changed?.(); } catch {}
    return { ok: true, agent };
  }

  /** Every other agent here that shares a tag with a conversation's: also one it can't write to now, with why. */
  function around(conversation: string): { conversation: string; handle?: string; tags: string[]; title: string; why?: string }[] {
    const me = entry(conversation);
    if (!me) return [];
    const known = o.known?.() ?? [], clean = (s: string) => scrubCredentials(s, known), its = Object.entries(st.agents).filter(([c, e]) => c !== conversation && share(e.tags, me.tags));
    return its.map(([c, e]) => {
      unknown.delete(c);
      const why = !e.handle ? "it has no name yet: this host couldn't write it down" : its.some(([x, y]) => x !== c && y.handle === e.handle) ? `two agents are called @${e.handle} there: the person can give one another name` : !o.chats.get(c) ? "its chat can't be opened on this host now" : undefined;
      return { conversation: c, ...(e.handle ? { handle: e.handle } : {}), tags: e.tags, title: clean(o.chats.titleOf(c, clean)), ...(why ? { why } : {}) };
    });
  }
  /** Those of them it may write to. */
  const reachable = (conversation: string) => around(conversation).filter((a): a is typeof a & { handle: string } => !!a.handle && !a.why);

  /** Whether two conversations' agents may write to each other now: both have their handles, and share a tag. */
  const mayWrite = (from: string, to: string, fromHandle?: string, toHandle?: string) => {
    const a = entry(from), b = entry(to);
    return !!a?.handle && !!b?.handle && o.chats.exists(from) && o.chats.exists(to) && from !== to && (!fromHandle || a.handle === fromHandle) && (!toHandle || b.handle === toHandle) && share(a.tags, b.tags);
  };

  /** Tell the person once per window (a minute, or a day for a pair's limit), never at every refused send. Whether it did. */
  const alertOnce = (key: string, windowMs: number, conversation: string, text: string) => {
    const t = now();
    if (t - (alertedAt.get(key) ?? -Infinity) < windowMs) return false;
    alertedAt.set(key, t);
    keepRates();
    try { o.alert?.(conversation, text); } catch {}
    return true;
  };
  /** Give a message to its recipient's conversation, and remember it, so the same one sent again is known. */
  function deliver(held: Held): { ok: true } | { ok: false; why: string } {
    try {
      const m = mask(held);
      const r = o.chats.send(m.toConversation, { id: m.id, text: m.text, from: m.from, ...(m.fromConversation ? { fromConversation: m.fromConversation } : {}) });
      // (a duplicate: a held one given before, whose delivery couldn't be recorded then: it's where it was)
      const was = r === "duplicate" ? o.chats.messageState(m.toConversation, m.id) : null;
      const queued = r === "queued" || was?.state === "queued";
      sends.set(keyOf(m), { id: m.id, to: m.toConversation, at: was?.at ?? now(), state: queued ? "queued" : "delivered", n: 0 });
      return { ok: true };
    }
    catch (e) { return { ok: false, why: (e as Error).message.slice(0, 200) }; }
  }

  /** What became of one, and the words for it. */
  type Sent = { is: "sent" | "held" | "no"; say: string };
  type As = { id: string; words: string };
  type Who = { /** what it's counted under */ key: string; shown: string };
  /** The guards on a message from one agent to another: why it isn't taken (as its sender is told), or how it's counted once
   *  it's given or held. conversation: where the person is told that they stopped one. */
  function guard(from: Who, to: Who, text: string, conversation: string): { no: string; again?: true } | { count: () => void } {
    const t = now(), pair = `${from.key}>${to.key}`, n = hash(norm(text)), last = recent.get(pair) ?? [];
    if (last.length >= REPEATS - 1 && last.slice(-(REPEATS - 1)).every((x) => x === n)) {
      log(`[messages] refused a repeat: @${from.shown} to @${to.shown}`);
      alertOnce(`rep:${pair}`, 60_000, conversation, `@${from.shown} sent @${to.shown} the same message ${REPEATS} times in a row; the third was refused.`);
      return { no: `that's the same message to @${to.shown} ${REPEATS} times in a row. If nothing has changed, there's nothing to send; if you're stuck, ask the person (ask_person).` };
    }
    const minute = (sentAt.get(from.key) ?? []).filter((x) => Math.abs(t - x) < 60_000), day = (sentAt.get(pair) ?? []).filter((x) => Math.abs(t - x) < 86_400_000);
    if (minute.length >= PER_MINUTE || day.length >= PER_PAIR_DAY) {
      const perMin = minute.length >= PER_MINUTE;
      const why = perMin ? `more than ${PER_MINUTE} messages in a minute` : `more than ${PER_PAIR_DAY} messages to @${to.shown} in a day`;
      if (alertOnce(perMin ? `min:${from.key}` : `day:${pair}`, perMin ? 60_000 : 86_400_000, conversation, `Messages from @${from.shown} were stopped: ${why}. Its next messages go again once it's under the limit.`)) log(`[messages] stopped @${from.shown}: ${why}`);
      return { no: `${why}. The person has been told. Stop sending and wait for them.`, again: true };
    }
    return { count: () => { recent.set(pair, [...last, n].slice(-REPEATS)); sentAt.set(from.key, [...minute, t]); sentAt.set(pair, [...day, t]); keepRates(); } };
  }

  const no = (say: string): Sent => ({ is: "no", say }), waits = (say: string): Sent => ({ is: "held", say }), went = (say: string): Sent => ({ is: "sent", say });
  /** An agent's message, from its own conversation (the host's word for who sends), to a handle, here or on another host
   *  (handle@host). Says what became of it. `as`: a post that names an agent (board/tell.ts): its own id, so that it's
   *  one message whatever stops in between, and the post's words alone, which is what the guard against repeats goes by. */
  function sendOne(fromConversation: string, toRaw: unknown, textRaw: unknown, withinMinutes?: unknown, as?: As): Sent | Promise<Sent> {
    if (!st.paused && st.held.length) flushHeld();
    const me = entry(fromConversation);
    if (!me?.handle) return no("Not sent: this conversation has no name yet, so it can't send messages: this host couldn't write it down. Tell the person.");
    const text = typeof textRaw === "string" ? textRaw : "";
    if (!text.trim()) return no("Not sent: the message is empty.");
    if (text.length > MAX_TEXT) return no(`Not sent: the message is ${text.length.toLocaleString("en")} characters; the limit is ${MAX_TEXT.toLocaleString("en")}. Put the long part in a file and send its path.`);
    if (hasCredential(text, o.known?.() ?? [])) { log(`[messages] refused: @${me.handle} sent what looks like a credential`); return no("Not sent: it contains what looks like a credential (a key or token). Credentials never go to other agents."); }
    if (withinMinutes !== undefined && !(typeof withinMinutes === "number" && Number.isFinite(withinMinutes) && withinMinutes > 0 && withinMinutes <= MAX_DEADLINE_MIN)) return no(`Not sent: within_minutes is a number of minutes above 0 and at most ${MAX_DEADLINE_MIN.toLocaleString("en")} (7 days).`);
    let to = typeof toRaw === "string" ? toRaw.trim().replace(/^@/, "").toLowerCase() : "";
    const mins = typeof withinMinutes === "number" ? withinMinutes : undefined;
    if (to.includes("@") && !to.endsWith(`@${o.others?.place}`)) return sendAway(fromConversation, to, text, mins, as);
    to = to.split("@")[0];
    if (to === me.handle) return no("That's you.");
    if (!HANDLE_RE.test(to) || !named(to).length) return no(`There's no agent @${to.slice(0, 40)} here (list_agents shows who you can write to).`);
    const toConv = meant(fromConversation, to);
    if (!toConv) return no(`You and @${to} share no project or tag, so you can't write to each other. The person decides that (which project each chat is in).`);
    if (twoOf(fromConversation, to)) return no(`Not sent: two agents you share a project with are called @${to}, so it isn't known which you mean. The person can give one another name.`);
    const them = entry(toConv) as Named;
    const t = now();
    // (a retried send: the same text to the same agent, held, queued, or delivered within 20 s: sent once)
    settleSends(t);
    // (held: the same text from the same agent to the same one, still within its deadline, is held already, however long
    //  ago and across restarts; one past its deadline is replaced by this one)
    const key = sendKey(fromConversation, toConv, text);
    const same = st.held.find((x) => keyOf(x) === key);
    if (same && !(same.expires && same.expires < t)) return waits(`This same message to @${them.handle} is already held; it goes once.`);
    const prev = sends.get(key);
    const prior = prev && o.chats.messageState(toConv, prev.id);
    const again = prior?.uncertain && prior.told;
    // (a queue that can't be asked (its conversation can't be opened for now) never says it already waits)
    if (prev && !again && (prev.state === "delivered" || o.chats.get(toConv))) {
      prev.n++;
      if (prior?.uncertain) return went(`Your message to @${them.handle} may not have been read. The host stopped during delivery. This retry did not send another copy.`);
      return went(prev.state === "queued" ? `This same message to @${them.handle} already waits in its queue; it goes once.`
        : `Delivered to @${them.handle} ${Math.round((t - prev.at) / 1000)} s ago already: the same message isn't sent twice.`);
    }
    // (counted only once it's delivered or held: a send that failed doesn't count against the agent)
    const g = guard({ key: fromConversation, shown: me.handle }, { key: toConv, shown: them.handle }, as?.words ?? text, fromConversation);
    if ("no" in g) return no(`Not sent: ${g.no}`);
    const { count } = g;
    const m = mask({ id: as?.id ?? `am-${randomBytes(8).toString("hex")}`, from: me.handle, to: them.handle, text, at: t, fromConversation, toConversation: toConv, ...(mins ? { expires: t + mins * 60_000 } : {}) });
    const told = m.text === text ? "" : MASKED;
    if (st.paused) {
      if (st.held.length >= MAX_HELD) return no(`Not sent: messages on this host are paused and ${MAX_HELD} are held already; wait for the person.`);
      try { commit({ ...st, held: [...st.held.filter((x) => x !== same), m] }); } catch (e) { return no(`Not sent: it couldn't be held (${(e as Error).message}).`); }
      count();
      return waits(`Held: the person paused messages between agents on this host. It goes when they resume them.${m.expires ? ` If that isn't by ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC, it's discarded.` : ""}${told}`);
    }
    const r = deliver(m);
    if (r.ok) count();
    if (r.ok && again) return went(`Sent again to @${them.handle}. The first one may have been read too.${told}`);
    return r.ok ? went(`Delivered to @${them.handle}.${told}`) : no(`Not delivered: ${r.why}.`);
  }

  /** …as its tool says it. */
  const send = (from: string, to: unknown, text: unknown, withinMinutes?: unknown): string | Promise<string> => { const r = sendOne(from, to, text, withinMinutes); return "say" in r ? r.say : r.then((x) => x.say); };

  /** Deliver what's held (not paused): each only if its sender and recipient are still the same agents and still share a
   *  tag; past its deadline, or no longer allowed, discarded (and said); a delivery that fails is kept for the next try. */
  function flushHeld(): { delivered: number; discarded: number; kept: number } {
    let delivered = 0, discarded = 0;
    const keep: Held[] = [];
    for (const m of st.held) {
      if (m.host) { keep.push(m); continue; }
      // (each message's deadline checked as it's reached: delivering the ones before takes time)
      const t = now();
      if (m.expires && m.expires < t) { discarded++; log(`[messages] discarded at its deadline: ${m.id} from @${m.from} to @${m.to}`); continue; }
      if (!mayWrite(m.fromConversation, m.toConversation, m.from, m.to)) { discarded++; log(`[messages] discarded: @${m.from} may no longer write to @${m.to} (${m.id})`); continue; }
      const r = deliver(m);
      if (r.ok) delivered++; else { log(`[messages] a held message wasn't delivered (${r.why}): kept for the next try`); keep.push(m); }
    }
    keepRates();
    if (keep.length !== st.held.length) { try { commit({ ...st, held: keep }); } catch (e) { log(`[messages] what was delivered couldn't be recorded (${(e as Error).message})`); } }
    return { delivered, discarded, kept: keep.length };
  }

  // ---- agents on the person's other hosts
  /** Those hosts, each with the name its agents are reached by: two of one name (or of this host's) have a part of their id
   *  added, which any may be written with. */
  function places() {
    const l = (o.others?.list() ?? []).map((h) => ({ ...h, place: placeOf(h.name) }));
    return l.map((h) => ({ ...h, long: `${h.place}-${h.id.slice(0, 4)}` })).map((h) => ({ ...h, place: h.place === o.others!.place || l.some((x) => x.id !== h.id && x.place === h.place) ? h.long : h.place }));
  }
  const placeNow = (id: string) => places().find((h) => h.id === id)?.place ?? `a host that's gone`;
  /** when each last said who's there */
  const asked = new Map<string, number>(), ASKED_MS = 10_000;
  /** those to be asked anew, whose last word may be of before a change */
  const stale = new Set<string>();
  /** those that said they left out none that shares a tag (a host from before every agent had a name says nothing) */
  const whole = new Set<string>();
  /** Ask a host who there shares a tag with an agent here. As it last said, when it isn't connected or doesn't answer. */
  async function askAway(id: string) {
    const r = await o.others!.call(id, "peer.agents", { tags: [...new Set(Object.values(st.agents).flatMap((e) => e.tags))].slice(0, 100) }), l = r.result?.agents;
    if (!Array.isArray(l)) return;
    const its = l.filter(isNamed).slice(0, AWAY_MAX).map((e) => ({ handle: e.handle, tags: e.tags }));
    asked.set(id, performance.now()); stale.delete(id);
    if (r.result?.all === true) whole.add(id); else whole.delete(id);
    if (JSON.stringify(st.away?.[id] ?? []) !== JSON.stringify(its)) try { commit({ ...st, away: Object.fromEntries(Object.entries({ ...st.away, [id]: its }).filter(([h]) => isOther(h))) }); } catch (e) { log(`[messages] another host's agents weren't kept: ${(e as Error).message}`); }
  }
  /** Who on other hosts a conversation's agent may write to. */
  async function reachableAway(conversation: string) {
    await Promise.all(places().filter((h) => h.connected && !(performance.now() - (asked.get(h.id) ?? -Infinity) < ASKED_MS)).map((h) => askAway(h.id)));
    const mine = entry(conversation)?.tags ?? [];
    return places().flatMap((h) => (st.away?.[h.id] ?? []).filter((e) => e.tags.some((t) => mine.includes(t))).map((e) => ({ to: `${e.handle}@${h.place}`, tags: e.tags.filter((t) => mine.includes(t)), connected: h.connected })));
  }
  /** What isn't known of the agents on other hosts, a line for each such host: said, so that nobody is left out unseen. */
  const unsure = () => places().flatMap((h) => (!asked.has(h.id) && !st.away?.[h.id] ? [`${h.place} ${h.connected ? "didn't say" : "isn't connected now, so it isn't known"} which agents there share a project or tag with you`] : asked.has(h.id) && !whole.has(h.id) ? [`${h.place} may have others it doesn't list: an older version there leaves out an agent without a name`] : []));
  async function sendAway(fromConversation: string, to: string, text: string, mins?: number, as?: As): Promise<Sent> {
    const [handle, name, more] = to.split("@"), host = more === undefined ? places().find((h) => h.place === name || h.long === name) : undefined;
    if (!host || !HANDLE_RE.test(handle)) return no(`There's no host "${String(name).slice(0, 70)}" that works with this one (list_agents shows who you can write to).`);
    // (as it last said; asked when that has no such agent. It looks itself as the message comes)
    const at = `${handle}@${host.place}`, shares = () => st.away?.[host.id]?.some((e) => e.handle === handle && e.tags.some((x) => entry(fromConversation)?.tags.includes(x)));
    if (host.connected && !shares()) await askAway(host.id);
    const me = entry(fromConversation);
    if (!me?.handle) return no("Not sent: this conversation is gone.");
    if (!shares()) return no(`There's no agent @${handle} on ${host.place} that shares a project or tag with you${host.connected ? "" : `, as far as this host knows (${host.place} isn't connected now)`}. The person decides that (which project each chat is in).`);
    // (as on this host: a retried send is one message)
    const t = now(), key = sendKey(fromConversation, `${handle}@${host.id}`, text), same = st.held.find((x) => keyOf(x) === key);
    settleSends(t);
    if (same && !(same.expires && same.expires < t)) return waits(`This same message to @${at} is already held; it goes once.`);
    const prev = sends.get(key);
    if (prev) { prev.n++; return went(`Delivered to @${at} ${Math.round((t - prev.at) / 1000)} s ago already: the same message isn't sent twice.`); }
    const g = guard({ key: fromConversation, shown: me.handle }, { key: `${handle}@${host.id}`, shown: at }, as?.words ?? text, fromConversation);
    if ("no" in g) return no(`Not sent: ${g.no}`);
    if (st.held.length >= MAX_HELD) return no(`Not sent: ${MAX_HELD} messages are held already; wait for the person.`);
    const m = mask({ id: as?.id ?? `am-${randomBytes(8).toString("hex")}`, from: me.handle, to: handle, text, at: t, fromConversation, toConversation: "", host: host.id, ...(mins ? { expires: t + mins * 60_000 } : {}) });
    // (on disk before it goes: whatever stops this host now, it goes on from there)
    try { commit({ ...st, held: [...st.held.filter((x) => x !== same), m] }); } catch (e) { return no(`Not sent: it couldn't be held (${(e as Error).message}).`); }
    g.count();
    const r = st.paused ? { later: "the person paused messages between agents on this host" } : await give(m), told = m.text === text ? "" : MASKED;
    if ("no" in r) return no(`Not delivered: ${r.no}`);
    if ("ok" in r) return went(`Delivered to @${at}.${told}`);
    return waits(`Held: ${r.later}. It goes as soon as it can.${m.expires ? ` If that isn't by ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC, it's discarded.` : ""}${told}`);
  }
  const isOther = (id: string) => !!o.others?.list().some((h) => h.id === id);
  /** the messages on their way to another host */
  const going = new Set<string>();
  /** Give a held message to its host: there; never; or why it's held still. */
  async function give(m: Held): Promise<{ ok: true } | { no: string } | { later: string }> {
    const place = placeNow(m.host!), me = entry(m.fromConversation);
    const over = (r: { ok: true } | { no: string }) => { try { commit({ ...st, held: st.held.filter((x) => x.id !== m.id) }); } catch (e) { log(`[messages] what was delivered couldn't be recorded (${(e as Error).message})`); } return r; };
    if (going.has(m.id)) return { later: "it's on its way" };
    if (m.expires && m.expires < now()) { log(`[messages] discarded at its deadline: ${m.id} from @${m.from} to @${m.to}@${place}`); return over({ no: "its deadline passed." }); }
    if (!me || me.handle !== m.from) return over({ no: "its sender is gone." });
    if (!isOther(m.host!)) return over({ no: "that host doesn't work with this one any more." });
    going.add(m.id);
    try {
      const { text } = mask(m), r = await o.others!.call(m.host!, "peer.message", { id: m.id, from: m.from, tags: me.tags, to: m.to, text }, Math.min(60_000, (m.expires ?? Infinity) - now())), x = r.result;
      if (x?.state === "delivered" || x?.state === "queued") { sends.set(keyOf(m), { id: m.id, at: now(), state: "delivered", n: 0 }); keepRates(); return over({ ok: true }); }
      // (in this host's words: what another one says isn't an agent's to read here)
      if (typeof x?.no === "string") { log(`[messages] ${place} refused ${m.id} from @${m.from} to @${m.to}`); return over({ no: `${place} didn't take it: ${oneOf(NO, x.no) ?? "it gave no reason"}.` }); }
      return { later: typeof x?.later === "string" ? `on ${place}, ${oneOf(LATER, x.later) ?? "it can't be taken now"}` : r.error ? `${place} couldn't take it now` : `${place} isn't connected now` };
    } finally { going.delete(m.id); }
  }
  /** What's held for other hosts (id: that one) goes, one after another, the oldest first. */
  async function flushAway(id?: string) {
    // (one that can't take the first of them now isn't asked to take the rest)
    const on = new Set((o.others?.list() ?? []).filter((h) => h.connected && (!id || h.id === id)).map((h) => h.id));
    for (const m of st.held.filter((x) => x.host)) {
      if (st.paused) return;
      if (isOther(m.host!) && !on.has(m.host!) && !(m.expires && m.expires < now())) continue;
      const r = await give(m);
      if ("later" in r) on.delete(m.host!);
      // (its sender went on long ago: the person is told, in its conversation)
      if ("no" in r) try { o.alert?.(m.fromConversation, `The message from @${m.from} to @${m.to}@${placeNow(m.host!)} wasn't delivered: ${r.no}`); } catch {}
    }
  }
  /** Who here has one of those tags, for another host: of theirs, only those. */
  function sharing(tags: string[]): { agents: Named[]; /** none was left out */ all: boolean } {
    const its = Object.entries(st.agents).filter(([, e]) => share(e.tags, tags)), l = its.filter((x): x is [string, Named] => isNamed(x[1]));
    for (const [c] of l) unknown.delete(c);
    return { agents: l.slice(0, AWAY_MAX).map(([, e]) => ({ handle: e.handle, tags: e.tags.filter((t) => tags.includes(t)) })), all: its.length === l.length && l.length <= AWAY_MAX };
  }
  /** A message from another host (its id: by its key, so it's sure), for an agent here. Everything in it is that host's word. */
  function receive(host: string, p: { id: string; from: string; tags: string[]; to: string; text: string }): { state: "delivered" | "queued" } | { no: No } | { later: Later } {
    // (that host's agent may be in the projects of two that have one name here: then neither is meant)
    const those = HANDLE_RE.test(p.to) ? named(p.to, p.tags) : [], to = those[0], them = to ? (entry(to) as Named) : undefined, from = `${p.from}@${placeNow(host)}`;
    if (!HANDLE_RE.test(p.from) || !p.id || !p.text.trim()) return { no: "message" };
    if (!to || !them) return { no: "agent" };
    if (those.length > 1) return { no: "several" };
    if (hasCredential(p.text, o.known?.() ?? [])) return { no: "credential" };
    // (known by its host's own id for it, under that host: no other's can stand in its way)
    const id = `ap-${hash(`${host}\0${p.id}`).slice(0, 32)}`, state = () => (o.chats.messageState(to, id)?.state === "queued" ? "queued" as const : "delivered" as const);
    if (o.chats.took(to, id)) return { state: state() };
    if (st.paused) return { later: "paused" };
    const t = now(), all = (sentAt.get(`@${host}`) ?? []).filter((x) => Math.abs(t - x) < 86_400_000), minute = all.filter((x) => Math.abs(t - x) < 60_000).length;
    if (minute >= HOST_MINUTE || all.length >= HOST_DAY) {
      const why = minute >= HOST_MINUTE ? `more than ${HOST_MINUTE} messages in a minute` : `more than ${HOST_DAY.toLocaleString("en")} messages in a day`;
      if (all.length >= HOST_DAY) alertOnce(`day:@${host}`, 86_400_000, to, `Messages from the host ${placeNow(host)} wait: ${why} from its agents.`);
      return { later: "many" };
    }
    const g = guard({ key: `${p.from}@${host}`, shown: from }, { key: to, shown: them.handle }, p.text, to);
    if ("no" in g) {
      if (g.again) return { later: "many" };
      // (refused, and one of that host's all the same)
      sentAt.set(`@${host}`, [...all, t]);
      return { no: "repeat" };
    }
    const r = deliver({ id, from, to: them.handle, text: p.text, at: t, fromConversation: "", toConversation: to });
    if (!r.ok) { log(`[messages] one from ${from} couldn't be given to @${them.handle}: ${r.why}`); return { later: "failed" }; }
    sentAt.set(`@${host}`, [...all, t]);
    g.count();
    return { state: state() };
  }

  /** The person's pause: held while on; on resume, what's held is delivered (see flushHeld). */
  function setPaused(on: boolean): { ok: true; delivered: number; discarded: number } | { ok: false; why: string } {
    try { commit({ ...st, paused: on }); } catch (e) { return { ok: false, why: (e as Error).message }; }
    try { o.changed?.(); } catch {}
    if (on) return { ok: true, delivered: 0, discarded: 0 };
    const r = flushHeld();
    void flushAway();
    return { ok: true, delivered: r.delivered, discarded: r.discarded };
  }
  // (what's held and couldn't be delivered is tried again now and then)
  const retry = setInterval(() => { if (!st.paused && st.held.length) { flushHeld(); void flushAway(); } }, o.retryMs ?? 60_000);
  (retry as any).unref?.();

  return {
    setAgent, named: named1, around, reachable, reachableAway, unsure, send, sendOne, setPaused, sharing, receive,
    /** what became of one that was held, by its id: given (what's at another host it says itself), held still, or never given */
    became: (to: string, id: string): "sent" | "held" | "no" => (st.held.some((m) => m.id === id) ? "held" : !to || o.chats.took(to, id) ? "sent" : "no"),
    /** whether the host made its name, and nobody chose it */
    isAuto: (conversation: string) => !!entry(conversation)?.auto,
    /** the one a conversation's agent would write to by a name here, if it may */
    meant: (conversation: string, handle: string) => { const c = meant(conversation, handle); return c && !twoOf(conversation, handle) ? c : undefined; },
    /** …or on another host, by a name written without one: the only one of that name */
    meantAway: (conversation: string, handle: string) => { const mine = entry(conversation)?.tags ?? [], l = places().flatMap((h) => (st.away?.[h.id]?.some((e) => e.handle === handle && share(e.tags, mine)) ? [`${handle}@${h.place}`] : [])); return l.length === 1 ? l[0] : undefined; },
    /** connected to another host (again): who's there, and what's held for it goes */
    met: async (id: string) => { await askAway(id); await flushAway(id); },
    /** something of the person's has changed that other hosts' agents have a part in: those hosts say anew who's there */
    askAgain() { for (const h of places()) { stale.add(h.id); if (h.connected) void askAway(h.id).catch(() => {}); } },
    /** How an agent on another host is written to, if one there has that name and tag; null: none has; undefined: that host
     *  doesn't work with this one, or hasn't said since it was to be asked. */
    awayNamed(host: string, handle: string, tag: string): string | null | undefined {
      const h = places().find((x) => x.id === host);
      if (!h) return undefined;
      if (st.away?.[host]?.some((e) => e.handle === handle && e.tags.includes(tag))) return `${handle}@${h.place}`;
      return asked.has(host) && !stale.has(host) ? null : undefined;
    },
    isPaused: () => st.paused,
    held: () => { const kn = o.known?.() ?? []; return st.held.map((x) => { const { fromConversation: _f, toConversation: _t, sent: _s, host, ...m } = mask(x, kn); return { ...m, ...(host ? { to: `${m.to}@${placeNow(host)}` } : {}), text: m.text.slice(0, 200) }; }); },
    directory: () => Object.entries(st.agents).map(([conversation, e]) => ({ conversation, ...e })),
    handleOf: (conversation: string) => entry(conversation)?.handle,
    tagsOf: (conversation: string) => entry(conversation)?.tags ?? [],
    /** the conversations with that handle that a scope reaches: host, or group:<tag> */
    agentsNamed: (handle: string, scope: string) => (scope === "host" ? named(handle) : scope.startsWith("group:") ? named(handle, [scope.slice(6)]) : []),
    /** whether a new conversation could have it with these tags */
    handleFree: (h: string, tags: readonly string[]) => !taken(h, tags),
    /** the conversation an agent hands off to by a handle, if it may (memory's handoffs: the same rule as a message) */
    handOffTo: (conversation: string, to: string) => { const c = meant(conversation, to); return c && mayWrite(conversation, c) ? c : undefined; },
    /** a conversation removed: its handle retired (never given again), and what's held to or from it discarded */
    forget(conversation: string) {
      const e = entry(conversation);
      if (!e) return;
      const { [conversation]: _gone, ...rest } = st.agents;
      const held = st.held.filter((m) => m.fromConversation !== conversation && m.toConversation !== conversation);
      try { commit({ ...st, agents: rest, held, retired: retire(st.retired, conversation, e) }); } catch (err) { log(`[messages] a removed conversation's handle wasn't retired: ${(err as Error).message}`); }
    },
    stop() { clearInterval(retry); },
  };
}
