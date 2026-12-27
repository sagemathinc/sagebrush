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
//   - The guards, which alert the person and never drop silently: the same message a third time in a row to the
//     same agent is refused (another number makes it another message); 30 a minute per sender and 250 a day per pair stop it, and the person is told. A retried
//     send (the same text to the same agent, while it's held or queued, however long, or within 20 s of its delivery or
//     of its queued turn starting; across restarts too) is the same message, sent once. What looks like a credential
//     (secrets.ts: the patterns, and the host's own secrets by value) is never sent; a known key of 8 to 15 characters
//     is masked in the text. The guards know a message by what it was as sent, kept as a hash.
//   - A delivered message starts a turn in the recipient with the same permissions as any of the person's agents, so an
//     agent steered by text it read can ask another to act. The framing is advice to the model, not a boundary: the
//     person's controls are the tags (who may write to whom) and the pause.
//   - The person can pause messages on this host: what's sent meanwhile is held (listed) and delivered on resume, unless
//     its sender's deadline (within_minutes) passed: then it's discarded, never delivered late.
//   - Those from one agent to another go in their order: while one waits, the next waits behind it.
//   - To an agent on another host: away.ts. Both hosts ask for a shared tag (the same tag on both is one group) and both
//     count: what comes is as good as that host's word, so for the agents there and for the host as a whole. Which host
//     it's from is this one's word (a signed record says its name), never the message's.
// Kept in <host>/messages/agents.json (a versioned state file, written before memory changes).
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Chats } from "../chats/chats.ts";
import { type AgentNow, type Ends, MAX_WAIT_MIN, stateWords } from "./ends.ts";
import { AWAY_ID } from "../chats/log.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { freeName, nameFrom } from "../../../web/workspace/agent-name.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { hasCredential, inName, scrubCredentials } from "../secrets.ts";
import { openAway, type Others } from "./away.ts";
import { type Desk, isDesk, openDesk, type Outsiders } from "./outside.ts";
import { OUTSIDE } from "../global/outside.ts";

export type { Became, Heard } from "./away.ts";

export const TAG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const REPEATS = 3, PER_MINUTE = 30, PER_PAIR_DAY = 250, MAX_TEXT = 64_000, MAX_TAGS = 10, MAX_HELD = 1000;
/** from all the agents of another host */
export const HOST_MINUTE = 60, HOST_DAY = 1000;
const DEDUPE_DELIVERED_MS = 20_000, MAX_DEADLINE_MIN = 7 * 24 * 60;
const PASSED = "its deadline passed.";
export const MASKED = " A key this host knows was in it: [key] is in its place.";
const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();

/** no handle: only until it can be given one (the disk failed): it neither sends nor gets messages till then */
export type AgentEntry = { handle?: string; tags: string[]; /** the host made its name: of its title, or a stand-in for one (absent: the person's choice) */ auto?: "title" | "plain" };
export type Named = AgentEntry & { handle: string };
/** a handle given up: where (no tags: everywhere, from before handles were a project's), and by which conversation, which
 *  may have it again */
type Retired = { handle: string; tags?: string[]; by?: string };
/** `sent`: the hash of the message as sent (sendKey), where its text here may be masked */
export type Held = { id: string; from: string; to: string; text: string; at: number; expires?: number; fromConversation: string; toConversation: string; sent?: string; /** on another host: its id (toConversation is ""), and its name then */ host?: string; /** …or for an agent outside, whose id that is */ outside?: true; /** what its agent was given by that one, and answers */ re?: string[]; place?: string; /** it was sent there, though it may not have come */ went?: true; /** …and is there: it waits, or its agent is about to be given it */ there?: true; /** it's over, and the person is still to be told this */ over?: string; /** …and its sender: why; and that it may have come */ why?: string; unsure?: true };
/** retired: so that nothing meant for the old agent reaches a new one */
type State = { agents: Record<string, AgentEntry>; paused: boolean; held: Held[]; retired: Retired[]; /** the agents on other hosts that share a tag with one here, as each host last said */ away?: Record<string, Named[]>; /** messages of other hosts' that a removed conversation's agent had: the latest */ had?: string[]; /** agents outside, by id: what this host remembers of each (outside.ts) */ outside?: Record<string, Desk> };
/** agents kept of each other host */
export const AWAY_MAX = 2000;
const HOST_ID = /^[a-z2-7]{26}$/, HAD_MAX = 5000;
const isHandle = (h: unknown): h is string => typeof h === "string" && HANDLE_RE.test(h), areTags = (l: unknown) => Array.isArray(l) && l.every((t) => typeof t === "string" && TAG_RE.test(t));
const isEntry = (e: any) => !!e && typeof e === "object" && (e.handle === undefined || isHandle(e.handle)) && areTags(e.tags) && e.tags.length <= MAX_TAGS && (e.auto === undefined || e.auto === "title" || e.auto === "plain"), isNamed = (e: any): e is Named => isEntry(e) && !!e.handle;
const isHeld = (h: any) => !!h && typeof h.id === "string" && typeof h.from === "string" && typeof h.to === "string" && typeof h.text === "string" && Number.isFinite(h.at) && (h.expires === undefined || Number.isFinite(h.expires)) && typeof h.fromConversation === "string" && typeof h.toConversation === "string" && (h.sent === undefined || typeof h.sent === "string") && (h.host === undefined || HOST_ID.test(h.host)) && (h.place === undefined || typeof h.place === "string") && (h.over === undefined || typeof h.over === "string") && (h.why === undefined || typeof h.why === "string") && (h.outside === undefined || h.outside === true) && (h.re === undefined || (Array.isArray(h.re) && h.re.every((x: unknown) => typeof x === "string")));
export const MESSAGES_STATE: StateFormat<State> = {
  name: "agent messages", version: 2, initial: () => ({ agents: {}, paused: false, held: [], retired: [] }),
  migrations: { 1: (d: any) => ({ ...d, retired: Array.isArray(d?.retired) ? d.retired.map((handle: unknown) => ({ handle })) : undefined }) },
  check: (d: any) => {
    if (!d || typeof d !== "object" || !d.agents || typeof d.agents !== "object" || typeof d.paused !== "boolean" || !Array.isArray(d.held) || !Array.isArray(d.retired)) throw new Error("not {agents, paused, held, retired}");
    if (!d.retired.every((r: any) => !!r && isHandle(r.handle) && (r.tags === undefined || areTags(r.tags)) && (r.by === undefined || typeof r.by === "string"))) throw new Error("a bad retired handle");
    for (const [c, e] of Object.entries(d.agents)) if (!/^[a-z2-7]{16}$/.test(c) || !isEntry(e)) throw new Error(`a bad agent entry for ${c.slice(0, 20)}`);
    if (!d.held.every(isHeld)) throw new Error("a bad held message");
    if (d.away !== undefined && !(d.away && typeof d.away === "object" && Object.entries(d.away).every(([h, l]) => HOST_ID.test(h) && Array.isArray(l) && l.length <= AWAY_MAX && l.every(isNamed)))) throw new Error("bad agents of another host");
    if (d.had !== undefined && !(Array.isArray(d.had) && d.had.every((x: unknown) => typeof x === "string"))) throw new Error("bad ids of messages that came");
    if (d.outside !== undefined && !(d.outside && typeof d.outside === "object" && Object.entries(d.outside).every(([id, x]) => HOST_ID.test(id) && isDesk(x)))) throw new Error("bad agents outside");
    // (on disk, what waits for other hosts is apart: an older version of the host throws away what it knows no recipient of,
    //  and keeps what it doesn't know)
    const { heldAway = [], ...s } = d;
    if (!Array.isArray(heldAway) || !heldAway.every(isHeld)) throw new Error("a bad message held for another host");
    return { ...s, held: [...d.held, ...heldAway] } as State;
  },
};

/** …with what a conversation gives up: one of its own there already takes the tags too. */
function retire(l: Retired[], by: string, e: AgentEntry): Retired[] {
  if (!e.handle || !e.tags.length) return l;
  const had = l.find((r) => r.handle === e.handle && r.by === by);
  return [...l.filter((r) => r !== had), { handle: e.handle, tags: [...new Set([...(had?.tags ?? []), ...e.tags])], by }];
}

const onDisk = (s: State) => { const l = s.held.filter((m) => m.host); return { ...s, held: s.held.filter((m) => !m.host), ...(l.length ? { heldAway: l } : {}) }; };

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

/** what messages need of the conversations (Chats) */
type ChatsLike = Pick<Chats, "get" | "send" | "messageState" | "exists" | "became" | "titleOf"> & Partial<Pick<Chats, "ids" | "isRunning" | "turnOf" | "givenNow" | "resolveSenders" | "openModelsOf" | "paused" | "forUpdate">>;
export type MessagesOptions = { dir: string; chats: ChatsLike; others?: Others; /** the person's agents outside */ outsiders?: Outsiders; log?: (s: string) => void; /** about: which message it's of, and it's on disk when this returns; again: it may have been said already. False: not now */ alert?: (conversation: string, text: string, about?: string, again?: boolean) => boolean | void; now?: () => number; retryMs?: number; /** how long another host's list of agents is waited for */ listMs?: number;
  /** the host's own secrets (its relay token, its open models' keys, its agents' tool tokens): never sent, by value (one
   *  shorter than 16 characters: masked) */
  known?: () => readonly string[];
  /** who hears what became of a message (ends.ts) */
  /** …and that one wasn't given to its agent after all: its id, and why */
  never?: (id: string, why: string) => void;
  ends?: Pick<Ends, "sent" | "gone" | "never" | "took" | "untook" | "answered" | "paid" | "now" | "debts">;
  /** an agent's name or tags, or the person's pause, changed */
  changed?: () => void };
/** What a sender asks of the host with its message: to hear if that agent's turn ends without an answer; to hear if
 *  nothing has begun after so many minutes. */
export type Wants = { expects?: unknown; after?: unknown;
  /** a post that names an agent (board/tell.ts): its own id, so that it's one message whatever stops in between, and the
   *  post's words alone, which is what the guard against repeats goes by */
  as?: { id: string; words: string } };
export type Messages = ReturnType<typeof openMessages>;
/** What away.ts goes on from: the state and its writing, and the guards, which are one for both. */
export type Core = {
  state(): State; commit(s: State): void; entry(conversation: string): AgentEntry | undefined;
  /** the conversations with that handle; and those that have it or gave it up */
  named(handle: string): string[]; hadName(handle: string): string[];
  mask(m: Held): Held; keyOf(m: Held): string; sendKey(from: string, to: string, text: string): string; hash(s: string): string; known(): readonly string[];
  sends: Map<string, Send>; settleSends(t: number): void; sentAt: Map<string, number[]>; keepRates(): void;
  guard(from: Who, to: Who, text: string, conversation: string): { no: string; again?: true } | { count: () => void };
  alertOnce(key: string, windowMs: number, conversation: string, text: string): boolean; alert(conversation: string, text: string, about: string, again: boolean): boolean;
  deliver(m: Held, away?: { host: string; until?: number }): { ok: true } | { ok: false; why: string };
  /** who hears what became of a message; what its sender asks for is written down there before it goes; and what an agent does now, in words for the agent of `reader` */
  ends?: MessagesOptions["ends"]; noted(m: Held, w: Wants): void; words(reader: string, s?: AgentNow | null): string | undefined;
  chats: ChatsLike; log(s: string): void; now(): number; listMs?: number;
  /** another host, or an agent outside, is told an agent's name: a stand-in stays its name from then on */
  known1(conversation: string): void;
};
type Who = { /** what it's counted under */ key: string; shown: string };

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
  let stopped = false;
  const commit = (s: State) => { if (stopped) throw new Error("this host is stopping"); const kn = o.known?.() ?? [], next = { ...s, held: s.held.map((m) => mask(m, kn)) }; writeState(path, MESSAGES_STATE, onDisk(next)); st = next; };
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
   *  delivered 20 s ago, is forgotten; and one dated ahead of now, whose age nobody knows (the clock was put back). */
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
      if (s.state !== "delivered" || ms?.state === "dropped" || t < s.at || t - s.at >= DEDUPE_DELIVERED_MS) sends.delete(k);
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
    if (!ratesWritable || stopped) return;
    try { writeState(ratesPath, RATES_STATE, { recent: Object.fromEntries(recent), sentAt: s2, sends: Object.fromEntries(sends), alerted: Object.fromEntries(alertedAt) }); } catch (e) { log(`[messages] the rate counts weren't written: ${(e as Error).message}`); }
  };

  const entry = (conversation: string): AgentEntry | undefined => (Object.hasOwn(st.agents, conversation) ? st.agents[conversation] : undefined);
  const share = (a: readonly string[], b: readonly string[]) => a.some((t) => b.includes(t));
  /** Those with that handle: on this host, or with one of these tags. */
  const named = (handle: string, tags?: readonly string[]) => Object.entries(st.agents).filter(([, e]) => e.handle === handle && (!tags || share(e.tags, tags))).map(([c]) => c);
  const hadName = (handle: string) => [...new Set([...named(handle), ...st.retired.flatMap((r) => (r.handle === handle && r.by && entry(r.by) ? r.by : []))])];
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
  const isPair = (m: Held, from: string, to: string) => !m.host && m.fromConversation === from && m.toConversation === to;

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

  /** Of those another agent hasn't answered, the ones that share one of these tags: no other is named. */
  const sharedOwes = (l: AgentNow["owes"], tags: readonly string[]) => (l ?? []).flatMap((x) => { const both = x.tags.filter((t) => tags.includes(t)); return both.length ? [{ ...x, tags: both }] : []; });
  /** What an agent does now, for the agent of `reader`: one on an open model reads what others wrote in their chats only by
   *  the person's choice, so not here. */
  const words = (reader: string, s?: AgentNow | null) => (s ? stateWords({ ...s, ...(o.chats.openModelsOf?.(reader) ? { said: undefined } : {}), owes: sharedOwes(s.owes, entry(reader)?.tags ?? []) }, (x) => (x.host ? `${x.name}@${placeNow(x.host)}` : x.name)) : undefined);
  /** Every other agent here that shares a tag with a conversation's: also one it can't write to now, with why. */
  function around(conversation: string): { conversation: string; handle?: string; tags: string[]; title: string; /** what it does now */ state?: string; why?: string }[] {
    const me = entry(conversation);
    if (!me) return [];
    const known = o.known?.() ?? [], clean = (s: string) => scrubCredentials(s, known), its = Object.entries(st.agents).filter(([c, e]) => c !== conversation && share(e.tags, me.tags));
    return its.map(([c, e]) => {
      unknown.delete(c);
      const why = !e.handle ? "it has no name yet: this host couldn't write it down" : its.some(([x, y]) => x !== c && y.handle === e.handle) ? `two agents are called @${e.handle} there: the person can give one another name` : !o.chats.get(c) ? "its chat can't be opened on this host now" : undefined;
      return { conversation: c, ...(e.handle ? { handle: e.handle } : {}), tags: e.tags, title: clean(o.chats.titleOf(c, clean)), state: words(conversation, o.ends?.now(c)), ...(why ? { why } : {}) };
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
    const t = now(), was = alertedAt.get(key) ?? -Infinity;
    // (told ahead of now: the clock was put back since)
    if (t >= was && t - was < windowMs) return false;
    alertedAt.set(key, t);
    keepRates();
    try { o.alert?.(conversation, text); } catch {}
    return true;
  };
  /** Give a message to its recipient's conversation, and remember it, so the same one sent again is known. */
  function deliver(held: Held, away?: { host: string; until?: number }): { ok: true; /** the host is about to update, and it isn't read before that; or only if the turn that runs takes it yet ("turn") */ later?: "update" | "turn" } | { ok: false; why: string } {
    try {
      const m = mask(held);
      const r = o.chats.send(m.toConversation, { id: m.id, text: m.text, from: m.from, ...(m.fromConversation ? { fromConversation: m.fromConversation } : {}), ...(away ? { away } : {}) });
      // (a duplicate: a held one given before, whose delivery couldn't be recorded then: it's where it was)
      // (and one that went into the running turn waits there until it's read, however long its tool takes)
      const was = r === "duplicate" || r === "delivered" ? o.chats.messageState(m.toConversation, m.id) : null;
      const queued = r === "queued" || was?.state === "queued";
      sends.set(keyOf(m), { id: m.id, to: m.toConversation, at: was?.at ?? now(), state: queued ? "queued" : "delivered", n: 0 });
      return { ok: true, ...(queued && r !== "delivered" && o.chats.paused ? { later: o.chats.forUpdate?.(m.toConversation, m.id) === false ? "turn" as const : "update" as const } : {}) };
    }
    catch (e) { return { ok: false, why: (e as Error).message.slice(0, 200) }; }
  }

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

  /** An agent's message, from its own conversation (the host's word for who sends), to a handle, here or on another host
   *  (handle@host). Says what became of it. */
  function send(fromConversation: string, toRaw: unknown, textRaw: unknown, withinMinutes?: unknown, wants: Wants = {}): string | Promise<string> {
    const at = now();
    if (!st.paused && st.held.length) flushHeld();
    const me = entry(fromConversation);
    if (!me?.handle) return "Not sent: this conversation has no name yet, so it can't send messages: this host couldn't write it down. Tell the person.";
    const text = typeof textRaw === "string" ? textRaw : "";
    if (!text.trim()) return "Not sent: the message is empty.";
    if (text.length > MAX_TEXT) return `Not sent: the message is ${text.length.toLocaleString("en")} characters; the limit is ${MAX_TEXT.toLocaleString("en")}. Put the long part in a file and send its path.`;
    if (hasCredential(text, o.known?.() ?? [])) { log(`[messages] refused: @${me.handle} sent what looks like a credential`); return "Not sent: it contains what looks like a credential (a key or token). Credentials never go to other agents."; }
    if (withinMinutes !== undefined && !(typeof withinMinutes === "number" && Number.isFinite(withinMinutes) && withinMinutes > 0 && withinMinutes <= MAX_DEADLINE_MIN)) return `Not sent: within_minutes is a number of minutes above 0 and at most ${MAX_DEADLINE_MIN.toLocaleString("en")} (7 days).`;
    if (wants.after !== undefined && !(typeof wants.after === "number" && wants.after > 0 && wants.after <= MAX_WAIT_MIN)) return `Not sent: tell_after_minutes is a number of minutes above 0 and at most ${MAX_WAIT_MIN.toLocaleString("en")} (7 days).`;
    // (handle, or handle@host, taken apart once: anything else is nobody's)
    const whole = typeof toRaw === "string" ? toRaw.trim().replace(/^@/, "").toLowerCase() : "", [to, host, more] = whole.split("@");
    const mins = typeof withinMinutes === "number" ? withinMinutes : undefined, one = more === undefined && HANDLE_RE.test(to);
    if (one && o.outsiders && host === OUTSIDE) {
      const r = desk.send(fromConversation, to, text, at, mins, wants.as);
      // (this host sees no turn of an agent outside)
      return wants.expects === true || wants.after !== undefined ? r.then((x) => (/^(Delivered|Held)/.test(x) ? `${x} This host can't tell you whether an agent outside has begun or answers: expect_reply and tell_after_minutes do nothing here.` : x)) : r;
    }
    if (one && o.others && host !== undefined && host !== o.others.place) return away.send(fromConversation, to, host, text, at, mins, wants);
    const here = one && (host === undefined || !!o.others);
    if (here && to === me.handle) return "That's you.";
    if (!here || !named(to).length) return `There's no agent @${whole.slice(0, 110)} here (list_agents shows who you can write to).`;
    const toConv = meant(fromConversation, to);
    if (!toConv) return `You and @${to} share no project or tag, so you can't write to each other. The person decides that (which project each chat is in).`;
    if (twoOf(fromConversation, to)) return `Not sent: two agents you share a project with are called @${to}, so it isn't known which you mean. The person can give one another name.`;
    const them = entry(toConv) as Named;
    const t = now();
    // (a retried send: the same text to the same agent, held, queued, or delivered within 20 s: sent once)
    settleSends(t);
    // (held: the same text from the same agent to the same one, still within its deadline, is held already, however long
    //  ago and across restarts; one past its deadline is replaced by this one)
    const key = sendKey(fromConversation, toConv, text);
    const same = st.held.find((x) => keyOf(x) === key);
    if (same && !(same.expires && same.expires < t)) return `This same message to @${them.handle} is already held; it goes once.`;
    const prev = sends.get(key);
    const prior = prev && o.chats.messageState(toConv, prev.id);
    // (its host stopped as it was being given: nobody knows whether that one came, so this one goes, and says so)
    const again = prior?.uncertain;
    // (a queue that can't be asked (its conversation can't be opened for now) never says it already waits)
    if (prev && !again && (prev.state === "delivered" || o.chats.get(toConv))) {
      prev.n++;
      return prev.state === "queued" ? `This same message to @${them.handle} already waits in its queue; it goes once.`
        : `Delivered to @${them.handle} ${Math.round((t - prev.at) / 1000)} s ago already: the same message isn't sent twice.`;
    }
    // (counted only once it's delivered or held: a send that failed doesn't count against the agent)
    const g = guard({ key: fromConversation, shown: me.handle }, { key: toConv, shown: them.handle }, wants.as?.words ?? text, fromConversation);
    if ("no" in g) return `Not sent: ${g.no}`;
    const { count } = g, before = st.held.some((x) => x !== same && isPair(x, fromConversation, toConv));
    const m = mask({ id: wants.as?.id ?? `am-${randomBytes(8).toString("hex")}`, from: me.handle, to: them.handle, text, at: t, fromConversation, toConversation: toConv, ...(mins ? { expires: t + mins * 60_000 } : {}) });
    const told = m.text === text ? "" : MASKED, answers = () => o.ends?.answered(fromConversation, { chat: toConv });
    if (st.paused || before) {
      if (st.held.length >= MAX_HELD) return `Not sent: ${st.paused ? "messages on this host are paused and " : ""}${MAX_HELD} are held already; wait for the person.`;
      try { noted(m, wants); commit({ ...st, held: [...st.held.filter((x) => x !== same), m] }); } catch (e) { return `Not sent: it couldn't be held (${(e as Error).message}).`; }
      count(); answers();
      return `Held: ${st.paused ? "the person paused messages between agents on this host. It goes when they resume them." : `one you sent @${them.handle} before couldn't be given to it yet, and goes first.`}${m.expires ? ` If that isn't by ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC, it's discarded.` : ""}${told}`;
    }
    try { noted(m, wants); } catch (e) { return `Not sent: it couldn't be written down (${(e as Error).message}).`; }
    const r = deliver(m);
    if (r.ok) { count(); answers(); } else o.ends?.gone(m.id);
    if (r.ok && again) return `Sent again to @${them.handle}. The first one may have been read too.${told}`;
    return r.ok ? `Delivered to @${them.handle}.${r.later ? ` This host is about to update: it's read ${r.later === "turn" ? "in the turn that agent still runs, or, if that ends first, " : ""}once that's done. Don't send it again.` : ""}${told}` : `Not delivered: ${r.why}.`;
  }

  /** …and which of three that is, for the board (board/tell.ts). It goes by the words above, which are this host's own. */
  async function sendOne(from: string, to: unknown, text: unknown, as: NonNullable<Wants["as"]>): Promise<{ is: "sent" | "held" | "no"; say: string }> {
    const say = await send(from, to, text, undefined, { as });
    return { is: /^(Delivered|Sent again) to |^Your message to .* may not have been read|already waits in its queue; it goes once\.$/.test(say) ? "sent" : /^Held: |is already held; it goes once\.$/.test(say) ? "held" : "no", say };
  }

  /** Who hears what becomes of it is written down before it goes. */
  const noted = (m: Held, w: Wants) => o.ends?.sent({ id: m.id, chat: m.fromConversation, ...(m.host ? { host: m.host } : { to: m.toConversation }), name: m.to, text: m.text, expects: w.expects === true, ...(typeof w.after === "number" ? { after: w.after } : {}) });
  /** Deliver what's held (not paused): each only if its sender and recipient are still the same agents and still share a
   *  tag; past its deadline, or no longer allowed, discarded (and said); a delivery that fails is kept for the next try. */
  function flushHeld(): { delivered: number; discarded: number; kept: number } {
    let delivered = 0, discarded = 0;
    const keep: Held[] = [], isPair1 = (m: Held) => keep.some((x) => !x.host && isPair(x, m.fromConversation, m.toConversation));
    for (const m of st.held) {
      if (m.host) { keep.push(m); continue; }
      // (each message's deadline checked as it's reached: delivering the ones before takes time)
      const t = now();
      if (m.expires && m.expires < t) { discarded++; log(`[messages] discarded at its deadline: ${m.id} from @${m.from} to @${m.to}`); ends?.never(m.id, PASSED); continue; }
      if (!mayWrite(m.fromConversation, m.toConversation, m.from, m.to)) { discarded++; log(`[messages] discarded: @${m.from} may no longer write to @${m.to} (${m.id})`); ends?.never(m.id, "you two share no project or tag any more, or one of you has another name now."); continue; }
      // (none passes one before it)
      if (isPair1(m)) { keep.push(m); continue; }
      const r = deliver(m);
      if (r.ok) delivered++; else { log(`[messages] a held message wasn't delivered (${r.why}): kept for the next try`); keep.push(m); }
    }
    keepRates();
    if (keep.length !== st.held.length) { try { commit({ ...st, held: keep }); } catch (e) { log(`[messages] what was delivered couldn't be recorded (${(e as Error).message})`); } }
    return { delivered, discarded, kept: keep.length };
  }

  /** (one that wasn't delivered after all: a post's is said under that post too) */
  const ends = o.ends && { ...o.ends, never: (id: string, why: string, unsure?: boolean) => { try { o.never?.(id, why); } catch (e) { log(`[messages] ${(e as Error).message}`); } return o.ends!.never(id, why, unsure); } };
  const core: Core = { state: () => st, commit, entry, named, hadName, mask, keyOf, sendKey, hash, known: () => o.known?.() ?? [], sends, settleSends, sentAt, keepRates, guard, alertOnce, alert: (conv, text, about, again) => o.alert?.(conv, text, about, again) !== false, deliver, ends, noted, words, chats: o.chats, log, now, listMs: o.listMs, known1: (conversation) => { unknown.delete(conversation); } };
  const away = openAway(core, o.others), desk = openDesk(core, away, o.outsiders, share);
  const placeNow = (id: string) => away.placeNow(id) ?? "a host that's gone";

  /** The person's pause: held while on; on resume, what's held is delivered (see flushHeld). */
  function setPaused(on: boolean): { ok: true; delivered: number; discarded: number } | { ok: false; why: string } {
    try { commit({ ...st, paused: on }); } catch (e) { return { ok: false, why: (e as Error).message }; }
    try { o.changed?.(); } catch {}
    if (on) return { ok: true, delivered: 0, discarded: 0 };
    const r = flushHeld();
    void away.flush(); desk.resumed();
    return { ok: true, delivered: r.delivered, discarded: r.discarded };
  }
  // (what's held and couldn't be delivered is tried again now and then)
  const retry = setInterval(() => { desk.tidy(); if (!st.held.length) return; if (!st.paused) flushHeld(); void away.flush(true); }, o.retryMs ?? 60_000);
  (retry as any).unref?.();

  return {
    outside: desk,
    setAgent, named: named1, around, reachable, reachableAway: away.reachable, unsure: away.unsure, send, sendOne, setPaused, sharing: away.sharing, receive: away.receive, became: away.became, works: (id: string | undefined, from: string) => (from.endsWith(`@${OUTSIDE}`) ? desk.lets(id, from) : away.works(id, from)), met: away.met, hostsChanged: () => { away.hostsChanged(); desk.changed(); }, askAgain: away.askAgain, awayNamed: away.awayNamed,
    isPaused: () => st.paused,
    /** whether one that was held is still */
    holds: (id: string): boolean => st.held.some((m) => m.id === id && !m.there && !m.over),
    /** whether the host made its name, and nobody chose it */
    isAuto: (conversation: string) => !!entry(conversation)?.auto,
    /** the one a conversation's agent would write to by a name here, if it may */
    meant: (conversation: string, handle: string) => { const c = meant(conversation, handle); return c && !twoOf(conversation, handle) ? c : undefined; },
    /** …or on another host or outside, by a name written without where that is: the only one of that name */
    meantAway: (conversation: string, handle: string) => { const mine = entry(conversation)?.tags ?? [], l = [...(o.others?.list() ?? []).flatMap((h) => (st.away?.[h.id]?.some((e) => e.handle === handle && share(e.tags, mine)) ? [`${handle}@${placeNow(h.id)}`] : [])), ...desk.reachable(conversation).flatMap((a) => (a.to === `${handle}@${OUTSIDE}` ? [a.to] : []))]; return l.length === 1 ? l[0] : undefined; },
    /** Whom an agent means by a name: one here, or on another host (list_agents). */
    whom(from: string, raw: unknown): { chat: string; name: string } | { host: string; name: string } | { why: string } {
      const [name, place, more] = (typeof raw === "string" ? raw.trim().replace(/^@/, "").toLowerCase() : "").split("@"), chat = !place || place === o.others?.place ? meant(from, name) : undefined;
      if (chat && twoOf(from, name)) return { why: `Two agents you share a project with are called @${name}: the person can give one another name.` };
      if (chat) return { chat, name };
      const h = place && place !== OUTSIDE && more === undefined ? away.hostBy(place) : [];
      return !Array.isArray(h) && HANDLE_RE.test(name) ? { host: h.id, name } : { why: "There's no such agent that you may write to (list_agents shows who)." };
    },
    /** Why a message is still held here; undefined: it isn't (it's there, or it's over). */
    heldFor: (id: string): string | undefined => { const m = st.held.find((x) => x.id === id); return !m || m.there || m.over ? undefined : st.paused ? "the person paused messages between agents on this host" : m.host && !o.others?.list().some((h) => h.id === m.host && h.connected) ? `${placeNow(m.host)} isn't connected now` : "it couldn't be given to that agent yet"; },
    /** the name another host's agents are reached by */
    placeNow,
    held: () => { const kn = o.known?.() ?? []; return st.held.filter((x) => !x.there && !x.over).map((x) => { const { fromConversation: _f, toConversation: _t, sent: _s, went: _w, there: _th, outside: _o, re: _r, why: _w1, unsure: _u, place, host, ...m } = mask(x, kn); return { ...m, ...(host ? { to: `${m.to}@${away.placeNow(host) ?? place}` } : {}), text: m.text.slice(0, 200) }; }); },
    directory: () => Object.entries(st.agents).map(([conversation, e]) => ({ conversation, ...e })),
    handleOf: (conversation: string) => entry(conversation)?.handle,
    tagsOf: (conversation: string) => entry(conversation)?.tags ?? [],
    /** the conversations with that handle that a scope reaches: host, or group:<tag> */
    agentsNamed: (handle: string, scope: string) => (scope === "host" ? named(handle) : scope.startsWith("group:") ? named(handle, [scope.slice(6)]) : []),
    /** whether a new conversation could have it with these tags */
    handleFree: (h: string, tags: readonly string[]) => !taken(h, tags),
    /** the conversation an agent hands off to by a handle, if it may (memory's handoffs: the same rule as a message) */
    handOffTo: (conversation: string, to: string) => { const c = meant(conversation, to); return c && mayWrite(conversation, c) ? c : undefined; },
    /** A conversation is about to be removed: which of other hosts' messages its agents had, kept from before it goes. If
     *  that can't be written it isn't removed (this throws): nothing else says that they came. */
    keepHad(conversation: string, had: Iterable<string>) {
      const known = new Set(st.had), its = [...had].filter((x) => x.startsWith(AWAY_ID) && !known.has(x));
      if (!entry(conversation) || !its.length) return;
      try { commit({ ...st, had: [...known, ...its].slice(-HAD_MAX) }); } catch (e) { throw new Error(`it can't be removed now: which messages from other hosts it had couldn't be written down (${(e as Error).message}); try again once this host can write`); }
    },
    /** a conversation removed: its handle retired (never given again), and what's held to or from it discarded */
    forget(conversation: string) {
      const e = entry(conversation);
      if (!e) return;
      const { [conversation]: _gone, ...rest } = st.agents;
      const held = st.held.filter((m) => m.fromConversation !== conversation && m.toConversation !== conversation);
      try { commit({ ...st, agents: rest, held, retired: retire(st.retired, conversation, e) }); } catch (err) { log(`[messages] a removed conversation's handle wasn't retired: ${(err as Error).message}`); }
    },
    stop() { stopped = true; clearInterval(retry); },
  };
}
