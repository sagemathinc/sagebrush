// Messages between agents (P6, part 2): one primitive, a message to a handle; on another host of the person's that works
// with this one (peers/peers.ts), handle@host.
//   - Every conversation has a handle (a person reads "name for messages") from the moment it's made, with tags or not:
//     the person's choice, or one the host makes from its title (web/workspace/agent-name.ts), no other agent's on this
//     host. One made before there was a title (agent-1) is a stand-in, and gives way to the title's as long as nobody can
//     know it. After that a name changes only by the person's word: others write to it, and it stands in notes and
//     posts, so a chat called something else keeps the name that those lead to.
//   - Tags are the person's to give. Two agents may write to each other only if their conversations share one: the person
//     decides who talks to whom.
//   - A handle is one agent's wherever it's used: no agent may write to two of one name, nor have the name of one it may
//     write to. What would break that is refused. So two groups may each have a "tests". A handle an agent gave up (it
//     was renamed, left a tag, or was removed) goes to no other agent that those who knew it may write to.
//   - A message is delivered into the recipient's conversation as that agent's message (chats.ts send, from), quoted
//     as material from it, never as the person's words. Its sender is the host's word (the calling conversation's
//     handle), never anything in the call.
//   - The guards, which alert the person and never drop silently: the very same message a third time in a row to the
//     same agent is refused, and the person is told. There's no number a day: what counts is how many turns begin
//     (chats/turn-rate.ts). The same words but for their numbers wait once both of a pair have sent theirs 20 times in an
//     hour (loop.ts); anything new goes at once, past them. Past 400 a minute to one agent, or 1,200
//     in all, a message waits: written down like the others that are held, it goes by itself in its turn. A retried
//     send (the same text to the same agent, while it's held or queued, however long, or within 20 s of its delivery or
//     of its queued turn starting; across restarts too) is the same message, sent once. What looks like a credential
//     (secrets.ts: the patterns, and the host's own secrets by value) is never sent; a known key of 8 to 15 characters
//     is masked in the text. The guards know a message by what it was as sent, kept as a hash.
//   - A delivered message starts a turn in the recipient with the same permissions as any of the person's agents, so an
//     agent steered by text it read can ask another to act. The framing is advice to the model, not a boundary: the
//     person's controls are the tags (who may write to whom) and the pause.
//   - The person can pause messages on this host: what's sent meanwhile is held (listed) and delivered on resume, unless
//     its sender's deadline (within_minutes) passed: then it's discarded, never delivered late.
//   - Up to 2,000 of one agent's wait, 20,000 in all, and for one other computer a quarter of that: in agents.json as many
//     as a list of that kind can have, the others beside it (more.ts). The person sees whose they are, and can drop them.
//   - Those from one agent to another go in their order: while one waits, the next waits behind it.
//   - To an agent on another host: away.ts. Both hosts ask for a shared tag (the same tag on both is one group) and both
//     count: what comes is as good as that host's word, so for the agents there and for the host as a whole. Which host
//     it's from is this one's word (a signed record says its name), never the message's.
//   - What becomes of a message at the other agent (its turn ended without an answer, or was cut short) its sender hears: ends.ts.
// Kept in <host>/messages/agents.json (a versioned state file, written before memory changes).
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ARCHIVED, type Chats, type Priority, priorityOf, RoomFull } from "../chats/chats.ts";
import { AWAY_ID } from "../chats/log.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { openFolder, readState, type StateFormat, writeState } from "../state-file.ts";
import { hasCredential, inName, scrubCredentials } from "../secrets.ts";
import { freeName, nameFrom } from "../../../web/workspace/agent-name.ts";
import { isLoops, LOOP, type Loops, openLoops, rests } from "./loop.ts";
import { LOOSE, openAway, type Others } from "./away.ts";
import { wakeWords } from "../chats/wake-cost.ts";
import { type AgentNow, type Ends, filterHeld, MAX_WAIT_MIN, stateWords, type Wants } from "./ends.ts";
import { openMore, WAIT, type Waiting } from "./more.ts";
import type { Passed } from "../xchat/passed.ts";
import { type Word, WORDS_MAX } from "../xchat/word.ts";

export type { Became } from "./away.ts";

export const TAG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const REPEATS = 3, MAX_TEXT = 64_000, MAX_TAGS = 10;
/** how many that wait the list holds, one agent's and all; and of one agent's to another at least so many, so that what can't go
 *  to one never keeps back what can to another. What's past that is beside it (more.ts) */
const LIST = 1000, LIST_EACH = 200, LIST_PAIR = 5;
/** what goes in a minute from one agent to another, and from one agent in all: the next ones wait their turn */
export const PAIR_MINUTE = 400, PER_MINUTE = 1200;
/** what becomes of words that go round and round, for the person: they wait; or, in doubt, they don't */
const WAITS = "Those words wait now before they go, 10 minutes at first and an hour at most. Anything new goes at once.", GOES = "They write other things in between too, so this may be right, and nothing waits.";
/** of one agent's to another, the times kept past the last minute */
const TIMES_KEPT = 119;
/** the person is told of a minute's limit once it has held messages up for this long, with no pause of so long in it */
const LASTS_MS = 600_000, PAUSE_MS = 180_000;
/** from all the agents of another host: in a minute; and what the person may set for a day (they set none: there's none, and
 *  what counts is the turns that begin, chats/turn-rate.ts) */
export const HOST_MINUTE = 300, HOST_DAY_MIN = 100, HOST_DAY_MAX = 100_000;
/** so many in a day are said to the person, once, and nothing is stopped */
export const HOST_SAID = 10_000;
/** where the person holds them all: `place` is this computer's name, as they may read it on another one */
export const toHold = (place?: string) => `To hold all messages between agents: the page of ${place ?? "the computer they're on"}, under Details.`;
/** a number of messages a day that the person may choose */
const isDay = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= HOST_DAY_MIN && (x as number) <= HOST_DAY_MAX;
const DEDUPE_DELIVERED_MS = 20_000, MAX_DEADLINE_MIN = 7 * 24 * 60;
export const MASKED = " A key Sagebrush knows was in it: [key] is in its place.";
const same = (t: string) => t.replace(/\s+/g, " ").trim();

/** auto: its name is of the host's making: its title's, or a stand-in ("plain") while there was nothing to call it by. Without
 *  a handle: one that couldn't be written down yet. */
export type AgentEntry = { handle?: string; tags: string[]; auto?: "title" | "plain"; /** the person gave it its name themselves. Not said of one that another agent gave, nor of one from before this was written down */ person?: true; /** it's archived, and another agent there was given its name since: back out, it needs a new one */ given?: true };
/** …one with its name: here, or on another host as that says */
export type Named = { handle: string; tags: string[]; /** there: which agent it is, whatever it's called; an older version doesn't say */ is?: string; /** …and another there had this name before it */ taken?: true };
/** a handle given up: where (no tags: everywhere, from before names could change), and by which conversation, which
 *  may have it again */
type Retired = { handle: string; tags?: string[]; by?: string };
/** `sent`: the hash of the message as sent (sendKey), where its text here may be masked */
export type Held = { id: string; from: string; to: string; text: string; at: number; expires?: number; fromConversation: string; toConversation: string; sent?: string; /** the addresses of the person's messages it names */ word?: string[]; /** it goes only while both are in this group */ tag?: string; /** how soon its sender wants it read */ priority?: Priority; /** marked low: when it begins a turn all the same */ wakeAt?: number; /** the number of the task it's for */ task?: number; /** the same words over and over (loop.ts): it goes from then on, and others may go before it */ notBefore?: number; /** …which go round so many agents, more than two */ round?: number; /** on another host: its id (toConversation is ""), and its name then */ host?: string; place?: string; /** it was sent there, though it may not have come */ went?: true; /** …and is there: it waits, or its agent is about to be given it */ there?: true; /** it's over, and the person is still to be told this */ over?: string; /** …which agent there it's for (Named) */ is?: string; /** …why it's over, as its sender is told, and that this isn't known */ why?: string; unsure?: true };
/** retired: so that nothing meant for the old agent reaches a new one */
type State = { agents: Record<string, AgentEntry>; paused: boolean; /** how many messages it takes in a day from each other host, where the person chose that */ hostDay?: number; held: Held[]; retired: Retired[]; /** recent deliveries kept here when rates.json could not be written */ sentAway?: Record<string, Send>; /** the agents on other hosts that share a tag with one here, as each host last said */ away?: Record<string, Named[]>; /** messages of other hosts' that a removed conversation's agent had: the latest */ had?: string[]; /** whose each name was as this host first ran with names that can change (by conversation): whom a handoff, or a post of the person's, from before is for */ was?: Record<string, string> };
/** agents kept of each other host */
export const AWAY_MAX = 2000;
const HOST_ID = /^[a-z2-7]{26}$/, HAD_MAX = 5000;
const isHandle = (h: unknown): h is string => typeof h === "string" && HANDLE_RE.test(h), areTags = (l: unknown) => Array.isArray(l) && l.every((t) => typeof t === "string" && TAG_RE.test(t));
const isEntry = (e: any) => !!e && typeof e === "object" && (e.handle === undefined || isHandle(e.handle)) && areTags(e.tags) && e.tags.length <= MAX_TAGS && (e.auto === undefined || e.auto === "title" || e.auto === "plain"), isNamed = (e: any): e is Named => isEntry(e) && !!e.handle && (e.is === undefined || typeof e.is === "string");
const isRetired = (r: any): r is Retired => !!r && isHandle(r.handle) && (r.tags === undefined || areTags(r.tags)) && (r.by === undefined || typeof r.by === "string");
const isHeld = (h: any) => !!h && typeof h.id === "string" && typeof h.from === "string" && typeof h.to === "string" && typeof h.text === "string" && Number.isFinite(h.at) && (h.expires === undefined || Number.isFinite(h.expires)) && (h.notBefore === undefined || Number.isFinite(h.notBefore)) && (h.round === undefined || Number.isSafeInteger(h.round)) && typeof h.fromConversation === "string" && typeof h.toConversation === "string" && (h.sent === undefined || typeof h.sent === "string") && (h.priority === undefined || h.priority === "urgent" || h.priority === "low") && (h.tag === undefined || typeof h.tag === "string" && TAG_RE.test(h.tag)) && (h.word === undefined || Array.isArray(h.word) && h.word.every((x: unknown) => typeof x === "string")) && (h.host === undefined || HOST_ID.test(h.host)) && (h.place === undefined || typeof h.place === "string") && (h.over === undefined || typeof h.over === "string") && (h.is === undefined || typeof h.is === "string");
export const MESSAGES_STATE: StateFormat<State> = {
  name: "agent messages", version: 1, initial: () => ({ agents: {}, paused: false, held: [], retired: [] }),
  check: (d: any) => {
    if (!d || typeof d !== "object" || !d.agents || typeof d.agents !== "object" || typeof d.paused !== "boolean" || !Array.isArray(d.held) || !Array.isArray(d.retired)) throw new Error("not {agents, paused, held, retired}");
    const retired = d.retired.map((r: unknown) => (typeof r === "string" ? { handle: r } : r));
    if (!retired.every(isRetired)) throw new Error("a bad retired handle");
    for (const [c, e] of Object.entries(d.agents)) if (!/^[a-z2-7]{16}$/.test(c) || !isEntry(e)) throw new Error(`a bad agent entry for ${c.slice(0, 20)}`);
    if (d.sentAway !== undefined && (!d.sentAway || typeof d.sentAway !== "object" || !Object.values(d.sentAway).every(isSend))) throw new Error("bad recent deliveries");
    if (!d.held.every(isHeld)) throw new Error("a bad held message");
    if (d.hostDay !== undefined && !isDay(d.hostDay)) throw new Error("a bad number of messages a day");
    if (d.away !== undefined && !(d.away && typeof d.away === "object" && Object.entries(d.away).every(([h, l]) => HOST_ID.test(h) && Array.isArray(l) && l.length <= AWAY_MAX && l.every(isNamed)))) throw new Error("bad agents of another computer");
    if (d.had !== undefined && !(Array.isArray(d.had) && d.had.every((x: unknown) => typeof x === "string"))) throw new Error("bad ids of messages that came");
    if (d.was !== undefined && !(d.was && typeof d.was === "object" && Object.values(d.was).every((x) => typeof x === "string"))) throw new Error("bad names from before");
    // (on disk, what waits for other hosts is apart: an older version of the host throws away what it knows no recipient of,
    //  and keeps what it doesn't know)
    const { heldAway = [], ...s } = d;
    if (!Array.isArray(heldAway) || !heldAway.every(isHeld)) throw new Error("a bad message held for another computer");
    return { ...s, retired, held: [...d.held, ...heldAway] } as State;
  },
};

/** names.json. wrote: the handles given up as agents.json had them then: what it has beyond those, another host gave
 *  up. agents: what each was called then, and where: a host from before names could change lets one lose a tag and says nothing
 *  of the name it had there */
type Names = { retired: Retired[]; wrote: string[]; agents?: Record<string, { handle: string; tags: string[] }> };
const NAMES_STATE: StateFormat<Names> = {
  name: "agents' earlier names", version: 1, initial: () => ({ retired: [], wrote: [] }),
  check: (d: any) => { if (!d || !Array.isArray(d.retired) || !d.retired.every(isRetired) || !Array.isArray(d.wrote) || !d.wrote.every(isHandle) || d.agents !== undefined && !(d.agents && typeof d.agents === "object" && Object.values(d.agents).every(isNamed))) throw new Error("not {retired, wrote, agents}"); return d as Names; },
};

/** The two files, as one state. */
function openState(dir: string): { state: State; /** till they're written: agents.json is in a form that older hosts don't read, or names.json doesn't say yet what the agents are called now */ newer(): boolean; write(s: State): void } {
  const path = join(dir, "agents.json"), beside = join(dir, "names.json");
  // (a version of this host that was never released wrote version 2: the same, with all of names.json's in it)
  let newer = false;
  try { newer = JSON.parse(readFileSync(path, "utf8"))?.v === 2; } catch {}
  const st = readState(path, newer ? { ...MESSAGES_STATE, version: 2 } : MESSAGES_STATE), names = readState(beside, NAMES_STATE), wrote = [...names.wrote];
  let retired = names.retired, last = JSON.stringify(names);
  for (const r of st.retired) {
    const i = r.tags || r.by ? -1 : wrote.indexOf(r.handle);
    if (i >= 0) wrote.splice(i, 1);
    else if (r.tags && r.by) retired = retire(retired, r.by, { handle: r.handle, tags: r.tags });
    else retired = [...retired, r];
  }
  for (const [c, was] of Object.entries(names.agents ?? {})) {
    const now = Object.hasOwn(st.agents, c) ? st.agents[c] : undefined;
    if (now) retired = retire(retired, c, { handle: was.handle, tags: now.handle === was.handle ? was.tags.filter((t) => !now.tags.includes(t)) : was.tags });
  }
  const namesOf = (agents: Record<string, Named>) => Object.fromEntries(Object.entries(agents).map(([c, { handle, tags }]) => [c, { handle, tags }]));
  const withNames = (agents: State["agents"]) => Object.fromEntries(Object.entries(agents).filter(([, e]) => e.handle)) as Record<string, Named>;
  // (an older host may come next, with nothing changed here till then: what each is called has to be there first)
  if (JSON.stringify(namesOf(withNames(st.agents))) !== JSON.stringify(names.agents ?? {})) newer = true;
  return {
    state: { ...st, retired }, newer: () => newer,
    write(s) {
      const agents = withNames(s.agents);
      const names: Names = { retired: s.retired, wrote: [...new Set(s.retired.map((r) => r.handle))], agents: namesOf(agents) }, text = JSON.stringify(names);
      // (this one first: with a name in it that isn't given up yet, nobody loses anything)
      if (text !== last) { writeState(beside, NAMES_STATE, names); last = text; }
      const heldAway = s.held.filter((m) => m.host);
      writeState<unknown>(path, MESSAGES_STATE as StateFormat<unknown>, { ...s, agents, retired: names.wrote, held: s.held.filter((m) => !m.host), ...(heldAway.length ? { heldAway } : {}) });
      newer = false;
    },
  };
}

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
type Rates = { recent: Record<string, string[]>; sentAt: Record<string, number[]>; sends: Record<string, Send>; alerted: Record<string, number>; /** (loop.ts) */ loops?: Loops; /** when those of the last minute went, from each to each (sentAt: when they were taken) */ went?: Record<string, number[]> };
const isSend = (x: any) => !!x && typeof x.id === "string" && Number.isFinite(x.at) && ["delivered", "queued", "held", "failed"].includes(x.state) && Number.isFinite(x.n) && (x.to === undefined || typeof x.to === "string");
const RATES_STATE: StateFormat<Rates> = {
  name: "agent message rates", version: 2, initial: () => ({ recent: {}, sentAt: {}, sends: {}, alerted: {} }),
  migrations: { 1: (d: any) => ({ ...d, sends: {}, alerted: {} }) },
  check: (d: any) => {
    if (!d || typeof d.recent !== "object" || typeof d.sentAt !== "object" || !d.sends || typeof d.sends !== "object" || !d.alerted || typeof d.alerted !== "object") throw new Error("not {recent, sentAt, sends, alerted}");
    if (!Object.values(d.sends).every(isSend) || !Object.values(d.alerted).every((x) => Number.isFinite(x))) throw new Error("bad sends or alerted");
    if (d.loops !== undefined && !isLoops(d.loops)) throw new Error("bad loops");
    if (d.went !== undefined && !(d.went && typeof d.went === "object" && Object.values(d.went).every((v: any) => Array.isArray(v) && v.every((x) => Number.isFinite(x))))) throw new Error("bad went");
    for (const v of Object.values(d.recent)) if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new Error("bad recent");
    for (const v of Object.values(d.sentAt)) if (!Array.isArray(v) || !v.every((x) => Number.isFinite(x))) throw new Error("bad sentAt");
    return d as Rates;
  },
};

/** what messages need of the conversations (Chats) */
type ChatsLike = Pick<Chats, "get" | "send" | "messageState" | "exists" | "became" | "titleOf"> & Partial<Pick<Chats, "fateOf" | "groupOf" | "paused" | "forUpdate" | "ids" | "archivedAt" | "stopHeld" | "backSoon" | "stateOf" | "untimed">>;
export type MessagesOptions = { dir: string; chats: ChatsLike; /** how long a minute's limits count (tests) */ minuteMs?: number; inMinute?: { toOne: number; inAll: number }; others?: Others; /** everything here is stopped (link/stopping.ts): nothing goes to another host, and what waits stays held */ halted?: () => boolean; log?: (s: string) => void; /** about: which message it's of, and it's on disk when this returns; again: it may have been said already. False: not now */ alert?: (conversation: string, text: string, about?: string, again?: boolean) => boolean | void; now?: () => number; retryMs?: number; /** an agent has another name now */ onRenamed?: () => void; /** how long another host's list of agents is waited for */ listMs?: number;
  /** the person's own messages, by address, for both agents to be shown (xchat/word.ts) */
  word?: (link: string, from: string, to: string) => Word;
  /** …for an agent on another host: what that one checks for itself (xchat/passed.ts); and what another host brought, checked here */
  pass?: (link: string, from: string) => Passed | { no: string }; passed?: (host: string, x: unknown, to: string) => Word;
  /** the host's own secrets (its relay token, its open models' keys, its agents' tool tokens): never sent, by value (one
   *  shorter than 16 characters: masked) */
  known?: () => readonly string[];
  /** the host's own word to an agent, which begins no turn */
  tells?: (chat: string, text: string) => void;
  /** an agent's name or tags changed */
  changed?: () => void;
  /** a tag as it's told: a project's by its name (global/projects.ts told); any other as it is */
  called?: (tag: string) => string;
  /** one that was held isn't given to its agent after all: its id, and why */
  never?: (id: string, why: string) => void;
  /** who hears what became of the turn that had a message */
  ends?: Ends;
  /** Messages between hosts are near the day's limit, or wait for it (`key`: once): the coordinators here of the projects among
   *  `tags` hear it, and the person, in their chat or else in this one (away.ts limit) */
  limit?: (l: { text: string; key: string; tags: readonly string[]; chat?: string }) => void };
/** A post that names an agent (board/tell.ts): its own id, so that it's one message whatever stops in between, and the post's
 *  words alone, which is what the guard against repeats goes by. */
export type As = { id: string; words: string; /** only while both are in this group */ tag?: string; /** on another host: only to this one (thatOne), whoever has the name */ one?: string };
export type Messages = ReturnType<typeof openMessages>;
/** What away.ts goes on from: the state and its writing, and the guards, which are one for both. */
export type Core = {
  state(): State; /** why nothing goes to another host now; "": it may */ waits(): string; commit(s: State): void; entry(conversation: string): AgentEntry | undefined;
  /** the conversations with that handle; and those that have it or gave it up */
  named(handle: string): string[]; hadName(handle: string): string[];
  /** whether its person archived it: it's among none of those that can be written to */
  off(conversation: string): boolean;
  mask(m: Held): Held; keyOf(m: Held): string; keysOf(from: string, to: readonly string[], text: string): string[]; countAs(from: string, was: string, is: string): void; hash(s: string): string; known(): readonly string[];
  sends: Map<string, Send>; settleSends(t: number): void; sentAt: Map<string, number[]>; keepRates(): boolean;
  guard(from: Who, to: Who, text: string, conversation: string): { no: string } | { /** the same words over and over: until when it waits */ rest?: { until: number; round?: number }; count: () => void };
  /** why no more of one agent's can wait (for another host), "": there's room; one that waits, with the others (throws: not
   *  written). false: it isn't in the list yet, others go first; those beside the list; and some of them are over */
  full(from: string, text: string, host?: string): string; keep(m: Held): boolean; beside(f: (w: Waiting) => boolean): Waiting | undefined; dropBeside(f: (w: Waiting) => boolean, why: string): void; refill(): boolean;
  /** whether one waits as the same words over and over do */
  rests(m: Held): boolean; restWhy(m: Held): string;
  /** whether one may go now by the minute's limits; why it waits, and how long; one went */
  ready(from: string, to: string): boolean; slow(m: Held): string; went(from: string, to: string): void;
  /** a minute's limit holds messages up (again): whether that just began, and whether it has for ten minutes */
  lasting(key: string): { begins: boolean; long: boolean };
  alertOnce(key: string, windowMs: number, conversation: string, text: string): boolean; alert(conversation: string, text: string, about: string, again: boolean): boolean;
  /** the person's words for an agent on another host, and those another host brought (MessagesOptions) */
  pass?: (link: string, from: string) => Passed | { no: string }; passed?: (host: string, x: unknown, to: string) => Word;
  /** the sender of one to another computer hears that it lost its time there */
  untimed(chat: string, to: string, at: number): void;
  deliver(m: Held, away?: { host: string; until?: number; words?: Word[] }): { ok: true } | { ok: false; why: string; room?: true }; chats: ChatsLike; log(s: string): void; now(): number; listMs?: number;
  /** a tag as a sentence says it: project "Name", or group tag */
  group(tag: string): string;
  /** one isn't given to its agent after all */
  never(id: string, why: string): void;
  /** how many messages a day from one other host, where the person set that; null: any number */
  hostDay(): number | null;
  /** since when a minute's limit has held messages up; undefined: it doesn't now */
  slowSince(key: string): number | undefined;
  /** (once a day by its key) */
  limit(l: { text: string; key: string; tags: readonly string[]; chat?: string }): void;
  ends?: Ends; /** written down before it goes; throws if it can't be */ noted(m: Held, w: Wants): void; words(reader: string, s: AgentNow | null | undefined): string | undefined;
  /** another host is told an agent's name: a stand-in stays its name from then on */
  known1(conversation: string): void;
  /** whether another conversation had that name before this one */
  takenOver(conversation: string, handle: string): boolean;
};
/** An agent on another host, for what's written down of messages to it: which one it is, where its host says so (a name may be
 *  another's there later); else its name. */
export const thatOne = (host: string, handle: string, is?: string) => `${is ?? handle}@${host}`;
type Who = { /** what it's counted under */ key: string; shown: string; /** …where both directions are looked at together (thatOne) */ both?: string };

/** What send() says became of a message, in one word. */
const whatOf = (say: string): "sent" | "held" | "no" => (/^Delivered to |already waits in its queue; it goes once\.$/.test(say) ? "sent" : /^Held: |is already held; it goes once\.$/.test(say) ? "held" : "no");
export const isTask = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0;
/** how many may get a copy of one message */
const COPIES_MAX = 20;
/** The time that `by` names; undefined: none; else why it isn't taken. */
export function byOf(w: Wants, now: number): number | string | undefined {
  if (w.by === undefined) return undefined;
  const at = typeof w.by === "string" && /T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/.test(w.by) ? Date.parse(w.by) : NaN;
  if (!Number.isFinite(at)) return `by is a time with its zone, such as ${new Date(now + 3_600_000).toISOString().slice(0, 16)}Z.`;
  if (w.priority === "urgent") return "an urgent message goes at once, so it takes no by.";
  return at <= now ? "the time in by has passed." : at;
}
/** …and what its sender is told of one that begins no turn. */
export const nextWords = (wakeAt?: number) => ` It begins no turn: it goes with that agent's next one${wakeAt === undefined ? "" : `, or begins one at ${new Date(wakeAt).toISOString().slice(0, 16).replace("T", " ")} UTC if there was none by then`}.`;

/** Why one that waits for any turn has no end: it may be read long after it. */
const LOW_WITHIN = "within_minutes ends with the delivery, and a message that begins no turn is delivered at once and may be read much later. Leave within_minutes out, or send it as normal.";
/** What the sender is told of one whose time the person took away. */
const untimedWords = (to: string, at: number, n: number, why: string) => `[messages] ${n === 1 ? `Your message to ${to}, sent at ${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC, doesn't begin a turn at its time any more` : `${n} of your messages to ${to} don't begin a turn at their times any more`}: the person ${why} since. ${n === 1 ? "It waits" : "They wait"} there and ${n === 1 ? "goes" : "go"} with that agent's next turn. There's nothing to do.`;

export function openMessages(o: MessagesOptions) {
  const log = o.log ?? (() => {});
  const now = o.now ?? Date.now;
  openFolder(o.dir, log);
  const kept = openState(o.dir);
  let st = kept.state;
  /** Archived by its person: nobody can write to it, and it's in no list. Its name stays its own till the person gives it to another. */
  const off = (conversation: string) => o.chats.archivedAt?.(conversation) !== undefined;
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  /** (from, to: conversations, which stay what they are when an agent is renamed; on another host, thatOne) */
  const sendKey = (from: string, to: string, text: string) => hash(`${from}\0${to}\0${text}`);
  const keyOf = (m: Held) => m.sent ?? sendKey(m.fromConversation || m.from, m.host ? thatOne(m.host, m.to, m.is) : m.toConversation, m.text);
  /** A message as it's held, shown and delivered: every known key in it masked, also one learned since it was sent. */
  const mask = (m: Held, known = o.known?.() ?? []): Held => { const text = scrubCredentials(m.text, known); return text === m.text ? m : { ...m, text, sent: keyOf(m) }; };
  /** Write the state, then keep it: nothing changes in memory unless it's on disk. */
  let stopped = false;
  const commit = (s: State) => { if (stopped) throw new Error("Sagebrush is stopping"); const kn = o.known?.() ?? [], next = { ...s, held: s.held.map((m) => mask(m, kn)) }; kept.write(next); st = next; };
  // (once, before a name can change: whose each is. One that more than one had, or one that's gone, is nobody's)
  if (!st.was && (Object.keys(st.agents).length || st.retired.length)) {
    const by = new Map<string, Set<string>>(), add = (h: string, c: string) => by.set(h, (by.get(h) ?? new Set()).add(c));
    for (const [c, e] of Object.entries(st.agents)) if (e.handle) add(e.handle, c);
    for (const r of st.retired) add(r.handle, r.by ?? "");
    const was = Object.fromEntries([...by].flatMap(([h, l]) => (l.size === 1 && !l.has("") ? [[h, [...l][0]]] : [])));
    try { commit({ ...st, was }); } catch (e) { st = { ...st, was }; log(`[messages] whose the names are couldn't be written: ${(e as Error).message}`); }
  }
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
  for (const [k, v] of Object.entries(st.sentAway ?? {})) if (!sends.has(k) || sends.get(k)!.at < v.at) sends.set(k, v);
  for (const [k, v] of Object.entries(rates.alerted)) alertedAt.set(k, v);
  const loops = openLoops(rates.loops, hash, (id) => (id.includes("@") ? id.slice(id.lastIndexOf("@") + 1) : null));
  /** The recent sends as they stand now: a queued one stays while it waits, however long; once its turn started it's
   *  delivered, as of then; one that was dropped (by Stop, or by a restart that found its turn never began), or
   *  delivered 20 s ago, is forgotten; so is one of which nobody can say whether its agent had it: its sender was told to send
   *  it again if it still matters. */
  const settleSends = (t: number) => {
    for (const [k, v] of sends) {
      let s = v;
      const ms = v.to ? o.chats.messageState(v.to, v.id) : null;
      if (v.state === "queued" && v.to) {
        // (a conversation that can't be opened for now can't say: kept until it can)
        if (ms?.state === "queued" || (!ms && !o.chats.get(v.to) && o.chats.exists(v.to) && !off(v.to))) continue;
        if (ms?.state === "started") { s = { ...v, state: "delivered", at: ms.at ?? t }; sends.set(k, s); }
      }
      if (s.state !== "delivered" || ms?.state === "dropped" || ms?.state === "unsure" || t - s.at >= DEDUPE_DELIVERED_MS) sends.delete(k);
    }
  };
  /** What went in the last minute, from each agent and from each to each. */
  const gone = new Map<string, number[]>();
  const keepRates = () => {
    const t = now();
    const s2: Record<string, number[]> = {};
    for (const [k, v] of sentAt) { const live = v.filter((x) => Math.abs(t - x) < 86_400_000); if (live.length) s2[k] = live; else sentAt.delete(k); }
    // (an agent of another host's is a name it says: not remembered for good)
    for (const k of recent.keys()) if (k.includes("@") && !s2[k]) recent.delete(k);
    settleSends(t);
    for (const [k, v] of alertedAt) if (t - v > 86_400_000) alertedAt.delete(k);
    if (!ratesWritable || stopped) return false;
    try { writeState(ratesPath, RATES_STATE, { recent: Object.fromEntries(recent), sentAt: s2, sends: Object.fromEntries(sends), alerted: Object.fromEntries(alertedAt), loops: loops.save(t), went: Object.fromEntries([...gone].filter(([k]) => k.includes(">")).map(([k, l]) => [k, l.filter((x) => Math.abs(t - x) < 60_000)] as const).filter(([, l]) => l.length)) }); return true; } catch (e) { log(`[messages] the rate counts weren't written: ${(e as Error).message}`); return false; }
  };

  const entry = (conversation: string): AgentEntry | undefined => (Object.hasOwn(st.agents, conversation) ? st.agents[conversation] : undefined);
  const share = (a: readonly string[], b: readonly string[]) => a.some((t) => b.includes(t));
  /** Those with that handle: on this host, or with one of these tags. */
  const having = (handle: string, tags?: readonly string[]) => Object.entries(st.agents).filter(([, e]) => e.handle === handle && (!tags || share(e.tags, tags))).map(([c]) => c);
  /** …but for the archived. */
  const named = (handle: string, tags?: readonly string[]) => having(handle, tags).filter((c) => !off(c));
  const hadName = (handle: string) => [...new Set([...having(handle), ...st.retired.flatMap((r) => (r.handle === handle && r.by && entry(r.by) ? r.by : []))])];
  /** What a conversation is and was called. */
  const everNamed = (conversation: string) => [...new Set([...(entry(conversation)?.handle ? [entry(conversation)!.handle!] : []), ...st.retired.flatMap((r) => (r.by === conversation ? [r.handle] : [])), ...Object.entries(st.was ?? {}).flatMap(([h, c]) => (c === conversation ? [h] : []))])];
  /** What a text from one to another is known by: as it's written down now, then as a host from before names could change
   *  wrote it, by their names (and one on another host, till that host said which agent it is). */
  const keysOf = (from: string, to: readonly string[], text: string, toNames: readonly string[] = to) => [...to.map((x) => sendKey(from, x, text)), ...everNamed(from).flatMap((f) => toNames.map((x) => sendKey(f, x, text)))];
  // (what such a host counted under names is counted under the conversations from here on: the limits, and what was said
  //  to whom, go on. That host's names didn't change, so each is still the name of the one it was; nobody's goes)
  {
    const whose = (h: string) => { const l = having(h); return l.length === 1 ? l[0] : st.was && Object.hasOwn(st.was, h) ? st.was[h] : undefined; };
    const one = (x: string) => (x.includes("@") || entry(x) ? x : whose(x)), key = (k: string) => { const l = k.split(">").map(one); return l.includes(undefined) ? undefined : l.join(">"); };
    let changed = false;
    const move = <T>(m: Map<string, T>, to: (k: string) => string | undefined, both: (old: T, now: T) => T) => { for (const [k, v] of [...m]) { const n = to(k); if (n === k) continue; changed = true; m.delete(k); if (n !== undefined) m.set(n, m.has(n) ? both(v, m.get(n)!) : v); } };
    move(recent, key, (x, y) => [...x, ...y].slice(-REPEATS));
    move(sentAt, key, (x, y) => [...x, ...y].sort((a, b) => a - b));
    move(alertedAt, (k) => { const i = k.indexOf(":"), n = key(k.slice(i + 1)); return n && k.slice(0, i + 1) + n; }, Math.max);
    if (changed) keepRates();
  }
  /** What was counted for one on another host by its name, before that host said which agent it is, counts for that agent. */
  function countAs(from: string, was: string, is: string) {
    const a = `${from}>${was}`, b = `${from}>${is}`, texts = recent.get(a), times = sentAt.get(a);
    if (a === b) return;
    if (texts) { recent.set(b, [...texts, ...(recent.get(b) ?? [])].slice(-REPEATS)); recent.delete(a); }
    if (times) { sentAt.set(b, [...times, ...(sentAt.get(b) ?? [])].sort((x, y) => x - y)); sentAt.delete(a); }
  }
  /** What waits, as one is called something else now: it's from, and for, the conversation. */
  const heldAs = (held: Held[], conversation: string, handle: string) => held.map((m) => (m.fromConversation === conversation ? { ...m, sent: keyOf(m), from: handle } : m.toConversation === conversation ? { ...m, to: handle } : m));
  /** The one a conversation's agent means by a handle: there's never a second one it may write to. */
  const meant = (conversation: string, handle: string) => named(handle, entry(conversation)?.tags ?? []).find((c) => c !== conversation);
  /** …but where two that had no name before, or were put together by hand, got into its reach all the same: then neither is meant. */
  const twoOf = (conversation: string, handle: string) => named(handle, entry(conversation)?.tags ?? []).filter((c) => c !== conversation).length > 1;

  /** The tags a conversation has, and those it had: who it wrote to there, it knows by their names of then. */
  const ever = (c: string): string[] => [...(entry(c)?.tags ?? []), ...st.retired.flatMap((r) => (r.by === c ? r.tags ?? [] : []))];

  /** Why a conversation can't have this handle with these tags (see the top), or null. `own`: which conversation it is. */
  function taken(handle: string, tags: readonly string[], own?: string): string | null {
    const agents = Object.entries(st.agents).filter(([c]) => c === own || !off(c)), near = agents.filter(([c, e]) => c !== own && !!e.handle && share(e.tags, tags));
    // (where it has that name now, or had it: nobody else's was in between)
    const cur = own === undefined ? undefined : entry(own), had = [...(cur?.handle === handle ? cur.tags : []), ...st.retired.flatMap((r) => (r.by && r.by === own && r.handle === handle ? r.tags ?? [] : []))], joins = tags.filter((t) => !had.includes(t));
    // (whoever may write to this one, and whom else they may write to)
    for (const [x, tagsX] of [[own, tags] as const, ...near.map(([c, e]) => [c, e.tags] as const)]) {
      if (near.some(([c, e]) => c === x && e.handle === handle) || agents.some(([c, e]) => c !== own && c !== x && e.handle === handle && share(e.tags, tagsX))) return `another agent is @${handle} already ${x === own ? "there" : "for one of those it could write to"}: give one of them another name`;
      if ((x === own || share(tagsX, joins)) && st.retired.some((r) => r.handle === handle && (!r.by || r.by !== own) && (!r.tags || share(r.tags, x === own ? joins : ever(x!))))) return `@${handle} was another agent's there, which has another name now or is gone: use a new one`;
    }
    // (joining brings others into its reach: none by a name that another agent had where this one was)
    const known = own === undefined ? [] : ever(own), other = near.find(([c, e]) => !share(e.tags, cur?.tags ?? []) && st.retired.some((r) => r.handle === e.handle && r.by !== c && share(r.tags ?? known, known)));
    if (other) return `it knows another agent as @${other[1].handle}, which has another name now or is gone: give the one there another name first`;
    // (…and two of them mustn't have one name)
    const names = near.map(([, e]) => e.handle!), twice = names.find((h, i) => names.indexOf(h) !== i);
    return twice ? `it could write to two agents called @${twice}: give one of them another name first` : null;
  }
  const isPair = (m: Held, from: string, to: string) => !m.host && m.fromConversation === from && m.toConversation === to;

  /** stand-ins that no agent and no other host was given yet, since this host started */
  const unknown = new Set<string>();
  /** A name of the host's making for a conversation: its title's, or a stand-in; no other agent's here, now or before. */
  function made(conversation: string, used = usedBut(conversation), known = o.known?.() ?? []): { handle: string; auto: "title" | "plain" } {
    const free = (h: string) => !used.has(h) && !inName([h], known);
    let title = "";
    try { title = o.chats.titleOf(conversation, (s) => scrubCredentials(s, known)); } catch (e) { log(`[messages] ${conversation}: its title couldn't be read (${(e as Error).message})`); }
    const base = hasCredential(title, known) ? "" : nameFrom(title);
    return { handle: freeName(base, free), auto: base ? "title" : "plain" };
  }
  const usedBut = (conversation: string) => new Set([...Object.entries(st.agents).flatMap(([c, e]) => (c !== conversation && e.handle ? [e.handle] : [])), ...st.retired.flatMap((r) => (r.by === conversation ? [] : [r.handle]))]);
  const renamed = () => { try { o.onRenamed?.(); } catch (e) { log(`[messages] ${(e as Error).message}`); } };
  /** One that was just made, or was just given its title: its name. */
  function named1(conversation: string): void {
    const cur = entry(conversation);
    const meta = o.chats.get(conversation)?.meta;
    // (one whose agent has run may have written it anywhere)
    if (!meta || (cur?.handle && !(cur.auto === "plain" && !meta.started && !meta.thread && (!cur.tags.length || unknown.has(conversation))))) return;
    const n = made(conversation);
    if (cur?.handle && n.auto === "plain") return;
    commit({ ...st, agents: { ...st.agents, [conversation]: { ...n, tags: cur?.tags ?? [] } }, held: heldAs(st.held, conversation, n.handle) });
    renamed();
    if (n.auto === "plain") unknown.add(conversation); else unknown.delete(conversation);
  }
  // (those from before every agent had one, together; also one whose name couldn't be written as it was made)
  {
    const without = [...new Set([...(o.chats.ids?.() ?? []), ...Object.keys(st.agents)])].filter((c) => !entry(c)?.handle).map((c) => [o.chats.get(c)?.meta.created ?? 0, c] as const).sort((x, y) => x[0] - y[0]).map(([, c]) => c), used = usedBut(""), agents = { ...st.agents }, known = without.length ? o.known?.() ?? [] : [];
    // (the keys this host knows are read once for all of them: with a thousand chats that's most of what a first start takes)
    for (const c of without) { const n = made(c, used, known); used.add(n.handle); agents[c] = { ...n, tags: agents[c]?.tags ?? [] }; }
    if (without.length) try { commit({ ...st, agents }); log(`[messages] ${without.length} agent${without.length === 1 ? " was" : "s were"} given a name`); } catch (e) { log(`[messages] agents couldn't be given their names: ${(e as Error).message}`); }
    if (kept.newer()) try { commit(st); } catch (e) { log(`[messages] the agents' names couldn't be written so that an older Sagebrush can come next: ${(e as Error).message}`); }
  }

  /** The person sets a conversation's handle ("": the host makes it one) and tags. */
  function setAgent(conversation: string, p: { handle?: unknown; tags?: unknown; /** it's the person's own press */ person?: boolean }, back = false): { ok: true; agent: AgentEntry } | { ok: false; why: string } {
    if (!o.chats.get(conversation) && !(back && off(conversation))) return { ok: false, why: "no such conversation here" };
    const cur = entry(conversation);
    let handle = cur?.handle, auto = cur?.auto, person = cur?.person;
    if (p.handle !== undefined && p.handle !== "" ) {
      const h = typeof p.handle === "string" ? p.handle.trim().replace(/^@/, "").toLowerCase() : "";
      if (!HANDLE_RE.test(h)) return { ok: false, why: "the name: 3 to 40 lowercase letters, digits and dashes, not starting or ending with a dash" };
      if (p.person) person = true; else if (h !== handle) person = undefined;
      handle = h; auto = undefined;
    }
    let tags = cur?.tags ?? [];
    if (p.tags !== undefined) {
      if (!Array.isArray(p.tags) || p.tags.length > MAX_TAGS || !p.tags.every((t) => typeof t === "string" && TAG_RE.test(t))) return { ok: false, why: `tags: at most ${MAX_TAGS}, each lowercase letters, digits, - and _` };
      tags = [...new Set(p.tags as string[])];
    }
    if (inName([p.handle !== undefined && handle, p.tags !== undefined && tags], o.known?.() ?? [])) return { ok: false, why: "a key Sagebrush knows is in that name: use another" };
    // (one of the host's making gives way where another has it, unless some there know this agent by it)
    const own = handle === cur?.handle;
    if (!handle || p.handle === "" || (own && auto && !cur!.tags.some((t) => tags.includes(t)) && taken(handle, tags, conversation))) { const n = made(conversation); handle = n.handle; auto = n.auto; person = undefined; }
    const agent: AgentEntry = { handle, tags, ...(auto ? { auto } : {}), ...(person ? { person } : {}) };
    if (cur && JSON.stringify([cur.handle, cur.tags, cur.auto, cur.person]) === JSON.stringify([handle, tags, auto, person])) return { ok: true, agent };
    const why = taken(handle, tags, conversation);
    if (why) return { ok: false, why };
    // (its old name, and its name where it no longer is, stay its own; what it sent, and what's held for it, goes on under
    //  its new one)
    const left = cur?.tags.filter((t) => !tags.includes(t)) ?? [];
    const retired = !cur?.handle ? st.retired : cur.handle !== handle ? retire(st.retired, conversation, cur) : left.length ? retire(st.retired, conversation, { handle: cur.handle, tags: left }) : st.retired;
    const held = heldAs(st.held, conversation, handle);
    const others = Object.fromEntries(Object.entries(st.agents).map(([c, e]) => [c, c !== conversation && e.handle === handle && share(e.tags, tags) && off(c) ? { ...e, given: true as const } : e]));
    try { commit({ ...st, agents: { ...others, [conversation]: agent }, retired, held }); } catch (e) { return { ok: false, why: `it couldn't be saved: ${(e as Error).message}` }; }
    if (cur?.handle !== handle) renamed();
    if (tags.some((t) => !cur?.tags.includes(t))) away.tagged();
    try { o.changed?.(); } catch {}
    return { ok: true, agent };
  }

  /** An archived one is about to be taken back out, by its own name or (handle) another: why it can't have that. */
  function returning(conversation: string, handle?: string): { ok: true } | { ok: false; why: string } {
    const e = entry(conversation);
    if (!e?.handle) return { ok: true };
    const h = handle?.trim().replace(/^@/, "").toLowerCase();
    if (h && h !== e.handle) { const r = setAgent(conversation, { handle: h }, true); return r.ok ? { ok: true } : r; }
    if (e.given) return { ok: false, why: `another agent was given the name @${e.handle} meanwhile: give this one a new one` };
    const why = taken(e.handle, e.tags, conversation);
    return why ? { ok: false, why } : { ok: true };
  }

  /** Every other agent here that shares a tag with a conversation's: also one it can't write to now, with why. */
  function around(conversation: string): { conversation: string; handle?: string; tags: string[]; title: string; why?: string; /** what its agent does now */ state?: string }[] {
    const me = entry(conversation);
    if (!me) return [];
    const known = o.known?.() ?? [], clean = (s: string) => scrubCredentials(s, known), its = Object.entries(st.agents).filter(([c, e]) => c !== conversation && share(e.tags, me.tags) && !off(c));
    return its.map(([c, e]) => {
      unknown.delete(c);
      const why = !e.handle ? "it has no name yet: Sagebrush couldn't write it down" : its.some(([x, y]) => x !== c && y.handle === e.handle) ? `two agents are called @${e.handle} there: the person can give one another name` : !o.chats.get(c) ? "its chat can't be opened here now" : undefined;
      return { conversation: c, ...(e.handle ? { handle: e.handle } : {}), tags: e.tags, title: clean(o.chats.titleOf(c, clean)), ...(why ? { why } : { state: words(conversation, o.ends?.now(c, conversation)) }) };
    });
  }
  /** Those of them it may write to. */
  const reachable = (conversation: string) => around(conversation).filter((a): a is typeof a & { handle: string } => !!a.handle && !a.why);

  const group = (tag: string) => { const s = o.called?.(tag) ?? tag; return s === tag ? `group ${tag}` : s; };
  /** Whether two conversations' agents may write to each other now: both have names, and share a tag (tag: that one). */
  const mayWrite = (from: string, to: string, tag?: string) => {
    const a = entry(from), b = entry(to);
    return !!a?.handle && !!b?.handle && o.chats.exists(from) && o.chats.exists(to) && !off(to) && from !== to && (tag === undefined ? share(a.tags, b.tags) : a.tags.includes(tag) && b.tags.includes(tag));
  };

  /** Tell the person once per window (a minute, or a day for a pair's limit), never at every refused send. Whether it did. */
  const hostDay = () => st.hostDay ?? null;
  const limit: Core["limit"] = (l) => {
    const t = now();
    if (t - (alertedAt.get(l.key) ?? -Infinity) < 86_400_000) return;
    alertedAt.set(l.key, t);
    keepRates();
    log(`[messages] ${l.text}`);
    try { o.limit?.(l); } catch (e) { log(`[messages] that couldn't be told: ${(e as Error).message}`); }
  };
  const alertOnce = (key: string, windowMs: number, conversation: string, text: string) => {
    const t = now();
    if (t - (alertedAt.get(key) ?? -Infinity) < windowMs) return false;
    alertedAt.set(key, t);
    keepRates();
    try { o.alert?.(conversation, text); } catch {}
    return true;
  };
  const MINUTE = o.minuteMs ?? 60_000, TO_ONE = o.inMinute?.toOne ?? PAIR_MINUTE, IN_ALL = o.inMinute?.inAll ?? PER_MINUTE;
  // (written by an older Sagebrush: as it was counted for the day, what waited then too)
  for (const [pair, l] of Object.entries(rates.went ?? Object.fromEntries(sentAt))) if (pair.includes(">")) for (const k of [pair, pair.split(">")[0]]) { const its = l.filter((x) => Math.abs(now() - x) < MINUTE); if (its.length) gone.set(k, [...(gone.get(k) ?? []), ...its]); }
  const lately = (key: string) => { const t = now(), l = (gone.get(key) ?? []).filter((x) => Math.abs(t - x) < MINUTE); if (l.length) gone.set(key, l); else gone.delete(key); return l; };
  const went = (from: string, to: string) => { const t = now(); for (const k of [from, `${from}>${to}`]) gone.set(k, [...lately(k), t]); };
  /** When the next goes with `max` a minute, once `before` others have. */
  function slot(key: string, max: number, before = 0): number {
    const t = now(), l = [...lately(key)].sort((a, b) => a - b);
    for (let i = 0; ; i++) { const at = l.length < max ? t : Math.max(t, l[l.length - max] + MINUTE); if (i === before) return at; l.push(at); }
  }
  const ready = (from: string, to: string) => lately(`${from}>${to}`).length < TO_ONE && lately(from).length < IN_ALL;
  const toOf = (m: Held) => (m.host ? thatOne(m.host, m.to, m.is) : m.toConversation);
  const resting = (m: Held) => rests(m, now());
  const inMin = (at: number) => { const n = Math.max(1, Math.ceil((at - now()) / 60_000)); return `${n} minute${n === 1 ? "" : "s"}`; };
  const restWhy = (m: Held) => `${m.round ? `the same words have gone round between ${m.round} agents, you and @${m.to}${m.host ? `@${away.placeNow(m.host) ?? m.place}` : ""} among them, ${LOOP} times within an hour, so these wait and go by themselves in about ${inMin(m.notBefore!)}. Anything new that any of you writes goes at once` : restOfTwo(m)}`;
  const restOfTwo = (m: Held) => `you and @${m.to}${m.host ? `@${away.placeNow(m.host) ?? m.place}` : ""} have sent each other the same words ${LOOP} times within an hour, so these wait and go by themselves in about ${inMin(m.notBefore!)}. Anything new that either of you writes goes at once`;
  /** When one that's held goes by the minute's limits, those held before it first. */
  function turnAt(m: Held): number {
    const i = st.held.findIndex((x) => x.id === m.id), l = st.held.slice(0, i < 0 ? undefined : i).filter((x) => x.fromConversation === m.fromConversation && !x.there && !x.over && !resting(x));
    return Math.max(slot(`${m.fromConversation}>${toOf(m)}`, TO_ONE, l.filter((x) => toOf(x) === toOf(m)).length), slot(m.fromConversation, IN_ALL, l.length));
  }
  // ---- what waits past what the list holds
  const pile = openMore({ dir: join(o.dir, "more"), isHeld, toOf, log });
  const listed = st.held.length ? new Set(st.held.map((m) => m.id)) : null;
  // (moved into the list just as the host stopped; or its agent was removed while it was down)
  pile.remove(pile.here().filter((w) => listed?.has(w.id) || !o.chats.exists(w.from) || (w.chat && !o.chats.exists(w.chat))));
  const pairOf = (m: Held) => `${m.fromConversation}>${toOf(m)}`, besidePair = (w: Waiting) => `${w.from}>${w.to}`;
  const n0 = (n: number) => n.toLocaleString("en");
  /** Why no more of one agent's can wait; "": there's room. One agent alone never takes it all from the others, nor does what
   *  waits for one other computer. */
  function full(from: string, text: string, host?: string): string {
    const l = st.held.filter((m) => !m.there && !m.over), b = Buffer.byteLength(text);
    const over = (its: (m: Held) => boolean, ws: (w: Waiting) => boolean, n: number, size: number) => { const a = l.filter(its), c = pile.here().filter(ws); return a.length + c.length >= n || a.reduce((s, m) => s + m.text.length, 0) + c.reduce((s, w) => s + w.bytes, 0) + b > size; };
    if (over((m) => m.fromConversation === from, (w) => w.from === from, WAIT.each, WAIT.eachBytes)) return `as many of yours wait already as can (${n0(WAIT.each)}, or ${WAIT.eachBytes >> 20} MB)`;
    if (host && over((m) => m.host === host, (w) => w.host === host, WAIT.all * WAIT.share, WAIT.allBytes * WAIT.share)) return `as many wait for ${away.placeNow(host) ?? "that computer"} already as can (${n0(WAIT.all * WAIT.share)}, or ${(WAIT.allBytes * WAIT.share) >> 20} MB)`;
    return over(() => true, () => true, WAIT.all, WAIT.allBytes) ? `as many of all agents' wait already as can (${n0(WAIT.all)}, or ${WAIT.allBytes >> 20} MB)` : "";
  }
  /** Whether the list has room for one more of an agent's to another. (Those marked low that wait on another host for a turn,
   *  for days maybe, hold back none of its others, nor another agent's.) */
  const inList = (from: string, pair: string, l: readonly Held[]) => { const its = l.filter((m) => !(m.there && m.priority === "low")); return (its.length < LIST && its.filter((m) => m.fromConversation === from).length < LIST_EACH) || l.filter((m) => pairOf(m) === pair).length < LIST_PAIR; };
  /** One that waits, on disk with the others. False: beside the list, as others go first. Throws if it can't be written. */
  function keep(m: Held, without?: Held): boolean {
    const held = without ? st.held.filter((x) => x !== without) : st.held, pair = pairOf(m);
    if (inList(m.fromConversation, pair, held) && !pile.find((w) => besidePair(w) === pair)) { commit({ ...st, held: [...held, m] }); return true; }
    if (stopped) throw new Error("Sagebrush is stopping");
    pile.add({ ...m, sent: keyOf(m) });
    if (without) commit({ ...st, held });
    return false;
  }
  /** What waits beside the list moves into it, as there's room, so many at a time. Whether any did. */
  function refill(): boolean {
    if (stopped || st.paused || o.halted?.() || !pile.size()) return false;
    pile.tidy();
    const l = [...st.held], had = new Set(l.map((m) => m.id)), full = new Set<string>(), moved: Waiting[] = [], gone: Waiting[] = [];
    for (const w of pile.here()) {
      const pair = besidePair(w);
      if (had.has(w.id)) { gone.push(w); continue; }
      if (full.has(pair)) continue;
      if (!inList(w.from, pair, l)) { full.add(pair); continue; }
      const m = pile.read(w);
      if (!m) { pile.leave(w); continue; }
      // (called what they are now; what it was sent as stays its own)
      l.push({ ...m, from: entry(w.from)?.handle ?? m.from, ...(w.host ? {} : { to: entry(w.chat)?.handle ?? m.to }) });
      moved.push(w);
      if (moved.length >= 100) break;
    }
    if (moved.length) try { commit({ ...st, held: l }); } catch (e) { log(`[messages] what waits couldn't be moved up (${(e as Error).message})`); return false; }
    pile.remove([...gone, ...moved]);
    for (const w of moved) waiting.add(w.id);
    if (moved.length) awaitTurn();
    return !!moved.length;
  }
  /** Those beside the list that are over: removed, and `why` is said to each one's sender and in its chat, once for all of its. */
  function dropBeside(f: (w: Waiting) => boolean, why: string) {
    const l = pile.here().filter(f);
    if (!l.length) return;
    pile.remove(l);
    for (const from of new Set(l.map((w) => w.from))) {
      const its = l.filter((w) => w.from === from), n = `${n0(its.length)} ${its.length === 1 ? "message" : "messages"}`;
      for (const w of its) never(w.id, why);
      if (!entry(from)) continue;
      o.ends?.dropped(from, its.map((w) => w.id), `[messages] ${n} of yours that waited never went: ${why}. ${its.length === 1 ? "It was" : "They were"} for ${[...new Set(its.map(whoIs))].slice(0, 5).join(", ")}.`);
      o.alert?.(from, `${n} from @${entry(from)!.handle} that waited never went: ${why}.`, `${its[0].id} dropped`, false);
    }
  }
  const whoIs = (w: Waiting) => { const [is, host] = w.to.split("@"); return host ? `@${st.away?.[host]?.find((e) => e.is === is)?.handle ?? is}@${away.placeNow(host) ?? "a computer that's gone"}` : `@${entry(w.chat)?.handle ?? "an agent that's gone"}`; };
  /** Why it waits, for its sender; the person is told once that has lasted. */
  function slow(m: Held): string {
    const to = `@${m.to}${m.host ? `@${away.placeNow(m.host) ?? m.place}` : ""}`, pair = lately(`${m.fromConversation}>${toOf(m)}`).length >= TO_ONE;
    const why = pair ? `more than ${n0(TO_ONE)} messages to ${to} in a minute` : `more than ${n0(IN_ALL)} messages in a minute`, key = pair ? `min:${m.fromConversation}>${toOf(m)}` : `min:${m.fromConversation}`, over = lasting(key);
    if (over.begins) log(`[messages] those from @${m.from} wait their turn: ${why}`);
    if (over.long) alertOnce(key, 3_600_000, m.fromConversation, `Messages from @${m.from} have had to wait their turn for ten minutes now: ${why}. None is lost: they go by themselves, in their order.`);
    waiting.add(m.id); awaitTurn();
    const s = Math.max(1, Math.ceil((turnAt(m) - now()) / 1000));
    return `${why}, so it waits its turn and goes out by itself in about ${s < 120 ? `${s} second${s === 1 ? "" : "s"}` : `${Math.ceil(s / 60)} minutes`}. Don't send it again`;
  }
  const since = new Map<string, { since: number; last: number }>();
  function lasting(key: string): { begins: boolean; long: boolean } {
    const t = now(), was = since.get(key), on = !!was && Math.abs(t - was.last) <= PAUSE_MS;
    for (const [k, v] of since) if (Math.abs(t - v.last) > PAUSE_MS) since.delete(k);
    const from = on ? was!.since : t;
    since.set(key, { since: from, last: t });
    return { begins: !on, long: t - from >= LASTS_MS };
  }
  const slowSince = (key: string) => { const x = since.get(key); return x && Math.abs(now() - x.last) <= PAUSE_MS ? x.since : undefined; };
  /** What waits for its turn goes when that comes. */
  let turn: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Set<string>();
  function awaitTurn() {
    clearTimeout(turn);
    if (stopped || st.paused) return;
    const seen = new Set<string>();
    let at = Infinity;
    for (const m of st.held) {
      const pair = `${m.fromConversation}>${toOf(m)}`;
      if (m.there || m.over) continue;
      if (resting(m)) { at = Math.min(at, m.notBefore!); continue; }
      if (seen.has(pair)) continue;
      seen.add(pair);
      if (!ready(m.fromConversation, toOf(m))) at = Math.min(at, Math.max(slot(pair, TO_ONE), slot(m.fromConversation, IN_ALL)));
      // (its turn came since it was looked at)
      else if (waiting.has(m.id)) at = now();
    }
    if (at === Infinity) return;
    turn = setTimeout(() => { if (st.paused || o.halted?.()) return; waiting.clear(); flushHeld(); void away.flush(); }, Math.max(5, at - now() + 1));
    (turn as any).unref?.();
  }
  /** Give a message to its recipient's conversation, and remember it, so the same one sent again is known. */
  function deliver(held: Held, away?: { host: string; until?: number; /** what it brought of the person's, checked here */ words?: Word[] }): { ok: true; /** the host is about to update, and it isn't read before that; or only if the turn that runs takes it yet ("turn") */ later?: "update" | "turn" | "filter" } | { ok: false; why: string; /** and it isn't tried again */ room?: true } {
    try {
      const m = mask(held);
      const r = o.chats.send(m.toConversation, { id: m.id, text: m.text, from: m.from, wrote: m.at, ...(m.fromConversation ? { fromConversation: m.fromConversation } : {}), ...(away ? { away: { host: away.host, ...(away.until !== undefined ? { until: away.until } : {}) }, ...(away.words?.length ? { word: away.words } : {}) } : {}), ...(m.tag !== undefined ? { group: m.tag } : {}), ...(m.priority ? { priority: m.priority } : {}), ...(m.wakeAt !== undefined ? { wakeAt: m.wakeAt } : {}), ...(m.task !== undefined ? { task: m.task } : {}), ...(m.word && o.word ? { word: m.word.map((x) => o.word!(x, m.fromConversation, m.toConversation)) } : {}) });
      // (a duplicate: a held one given before, whose delivery couldn't be recorded then: it's where it was)
      // (and one that went into the running turn waits there until it's read, however long its tool takes)
      const was = r === "duplicate" || r === "delivered" ? o.chats.messageState(m.toConversation, m.id) : null;
      const queued = r === "queued" || was?.state === "queued";
      sends.set(keyOf(m), { id: m.id, to: m.toConversation, at: was?.at ?? now(), state: queued ? "queued" : "delivered", n: 0 });
      if (queued && r !== "delivered" && o.chats.stopHeld?.(m.toConversation) && !o.chats.backSoon?.(m.toConversation)) { o.ends?.waits(m.toConversation, away ? undefined : m.id); return { ok: true, later: "filter" }; }
      return { ok: true, ...(queued && r !== "delivered" && o.chats.paused ? { later: o.chats.forUpdate?.(m.toConversation, m.id) === false ? "turn" as const : "update" as const } : {}) };
    }
    catch (e) { return { ok: false, why: (e as Error).message.slice(0, 300), ...(e instanceof RoomFull ? { room: true as const } : {}) }; }
  }

  /** The guards on a message from one agent to another: why it isn't taken (as its sender is told), or how it's counted once
   *  it's given or held. conversation: where the person is told that they stopped one. */
  function guard(from: Who, to: Who, text: string, conversation: string): { no: string } | { rest?: { until: number; round?: number }; count: () => void } {
    const t = now(), pair = `${from.key}>${to.key}`, n = hash(same(text)), last = recent.get(pair) ?? [];
    // (the very same words: with another number, or one word that's new, it's another message)
    if (last.length >= REPEATS - 1 && last.slice(-(REPEATS - 1)).every((x) => x === n)) {
      const it = text.replace(/\s+/g, " ").trim(), words = JSON.stringify(it.length > 100 ? `${it.slice(0, 99)}…` : it);
      log(`[messages] refused a repeat: @${from.shown} to @${to.shown}`);
      alertOnce(`rep:${pair}`, 3_600_000, conversation, `@${from.shown} sent @${to.shown} the same message ${REPEATS} times in a row; the third was refused. Anything else it writes goes.`);
      return { no: `that's the same message to @${to.shown} ${REPEATS} times in a row (${words}), and it has the first two. Anything new you write goes at once.` };
    }
    // (what a minute's limit needs, over a restart too)
    const times = sentAt.get(pair) ?? [], day = times.filter((x, i) => i >= times.length - TIMES_KEPT || Math.abs(t - x) < 60_000);
    const loop = loops.look(from.both ?? from.key, to.both ?? to.key, text, t);
    return { ...(loop.until !== null ? { rest: { until: loop.until, ...(loop.round ? { round: loop.round.length } : {}) } } : {}), count: () => {
      loop.count(); recent.set(pair, [...last, n].slice(-REPEATS)); sentAt.set(pair, [...day, t]); keepRates();
      if (!loop.first && !loop.doubt) return;
      const it = text.replace(/\s+/g, " ").trim();
      log(`[messages] the same words over and over${loop.doubt ? ", with others in between" : ""}: @${from.shown} and @${to.shown}${loop.round ? `, ${loop.round.length} agents in all` : ""}`);
      if (loop.round) {
        // (those on another computer whose name isn't known here are counted, not named)
        const names = loop.round.map((x) => (x === (from.both ?? from.key) ? from.shown : x === (to.both ?? to.key) ? to.shown : entry(x)?.handle)).filter((x): x is string => !!x), more = loop.round.length - names.length;
        alertOnce(`${loop.doubt ? "maybe" : "loop"}:${[...loop.round].sort().join(">")}`, 86_400_000, conversation, `The same words have gone round between ${names.map((x) => `@${x}`).join(", ")}${more ? ` and ${more} more` : ""} ${LOOP} times within an hour; @${from.shown} writes ${JSON.stringify(it.length > 100 ? `${it.slice(0, 99)}…` : it)}. ${loop.doubt ? GOES : WAITS} To end it, press Stop in one of these chats.`);
        return;
      }
      alertOnce(`${loop.doubt ? "maybe" : "loop"}:${[from.both ?? from.key, to.both ?? to.key].sort().join(">")}`, 86_400_000, conversation, `@${from.shown} and @${to.shown} have sent each other the same words ${LOOP} times within an hour: ${JSON.stringify(it.length > 100 ? `${it.slice(0, 99)}…` : it)}. ${loop.doubt ? GOES : WAITS} To end it, press Stop in both chats.`);
    } };
  }

  /** An agent's message, from its own conversation (the host's word for who sends), to a handle, here or on another host
   *  (handle@host). Says what became of it. */
  function send(fromConversation: string, toRaw: unknown, textRaw: unknown, withinMinutes?: unknown, wordRaw?: unknown, as?: As, wants: Wants = {}): string | Promise<string> {
    const at = now();
    if (!st.paused && st.held.length) flushHeld();
    const me = entry(fromConversation);
    if (off(fromConversation)) return `Not sent: you were ${ARCHIVED}.`;
    if (!me?.handle) return "Not sent: this conversation has no name yet, so it can't send messages: Sagebrush couldn't write it down. Tell the person.";
    const text = typeof textRaw === "string" ? textRaw : "";
    if (!text.trim()) return "Not sent: the message is empty.";
    if (text.length > MAX_TEXT) return `Not sent: the message is ${text.length.toLocaleString("en")} characters; the limit is ${MAX_TEXT.toLocaleString("en")}. Put the long part in a file and send its path.`;
    if (hasCredential(text, o.known?.() ?? [])) { log(`[messages] refused: @${me.handle} sent what looks like a credential`); return "Not sent: it contains what looks like a credential (a key or token). Credentials never go to other agents."; }
    if (withinMinutes !== undefined && !(typeof withinMinutes === "number" && Number.isFinite(withinMinutes) && withinMinutes > 0 && withinMinutes <= MAX_DEADLINE_MIN)) return `Not sent: within_minutes is a number of minutes above 0 and at most ${MAX_DEADLINE_MIN.toLocaleString("en")} (7 days).`;
    if (wants.expects !== undefined && typeof wants.expects !== "boolean") return "Not sent: expect_reply is true or false.";
    if (wants.after !== undefined && !(typeof wants.after === "number" && wants.after > 0 && wants.after <= MAX_WAIT_MIN)) return `Not sent: tell_after_minutes is a number of minutes above 0 and at most ${MAX_WAIT_MIN.toLocaleString("en")} (7 days).`;
    if (wants.priority !== undefined && wants.priority !== "normal" && !priorityOf(wants.priority)) return "Not sent: priority is urgent, normal or low.";
    if (wants.task !== undefined && !isTask(wants.task)) return "Not sent: task is the number of a task, a whole number above 0.";
    const wake = byOf(wants, at);
    if (typeof wake === "string") return `Not sent: ${wake}`;
    if (wake !== undefined) wants = { ...wants, priority: "low" };
    if (withinMinutes !== undefined && wants.priority === "low") return `Not sent: ${LOW_WITHIN}`;
    // (handle, or handle@host, taken apart once: anything else is nobody's)
    const whole = typeof toRaw === "string" ? toRaw.trim().replace(/^@/, "").toLowerCase() : "", [to, host, more] = whole.split("@");
    const mins = typeof withinMinutes === "number" ? withinMinutes : undefined, one = more === undefined && HANDLE_RE.test(to);
    const word = Array.isArray(wordRaw) ? [...new Set(wordRaw.map(String))] : [];
    if (word.length > WORDS_MAX) return `Not sent: person_said names at most ${WORDS_MAX} messages.`;
    if (one && o.others && host !== undefined && host !== o.others.place) return away.send(fromConversation, to, host, text, at, mins, as, wants, word);
    const here = one && (host === undefined || !!o.others);
    if (here && to === me.handle) return "That's you.";
    if (here && !meant(fromConversation, to) && having(to, me.tags).some((c) => c !== fromConversation && off(c))) return `Not sent: @${to} was ${ARCHIVED}. It reads nothing till it's taken back out.`;
    if (!here || !named(to).length) return `There's no agent @${whole.slice(0, 110)} here (list_agents shows who you can write to).`;
    const toConv = meant(fromConversation, to);
    if (!toConv) return `You and @${to} share no project or tag, so you can't write to each other. The person decides that (each conversation's project and tags).`;
    if (twoOf(fromConversation, to)) return `Not sent: two agents you share a project or tag with are called @${to}, so it isn't known which you mean. The person can give one another name.`;
    const them = entry(toConv) as Named;
    if (as?.tag && !mayWrite(fromConversation, toConv, as.tag)) return `Not sent: you and @${to} aren't both in ${group(as.tag)}.`;
    for (const x of word) { const w = o.word?.(x, fromConversation, toConv); if (!w || "no" in w) return `Not sent: ${x.slice(0, 200)} can't be shown as the person's word: ${w ? w.no : "Sagebrush can't do that"}. Say what you know in your own words, or ask the person where it matters.`; }
    const t = now();
    // (a retried send: the same text to the same agent, held, queued, or delivered within 20 s: sent once; but not once the
    //  turn that had it failed, which its sender was told)
    settleSends(t);
    // (held: the same text from the same agent to the same one, still within its deadline, is held already, however long
    //  ago and across restarts; one past its deadline is replaced by this one)
    const keys = keysOf(fromConversation, [toConv], word.length ? `${text}\0${word.join("\0")}` : text, everNamed(toConv)), key = keys[0];
    const same = st.held.find((x) => isPair(x, fromConversation, toConv) && keys.includes(keyOf(x)));
    const beside = same ? undefined : pile.find((w) => w.from === fromConversation && w.chat === toConv && keys.includes(w.key));
    if (beside && !(beside.expires && beside.expires < t)) { o.ends?.wants(beside.id, wants); return `This same message to @${them.handle} is already held; it goes once.`; }
    if (same && !(same.expires && same.expires < t)) { o.ends?.wants(same.id, wants); return `This same message to @${them.handle} is already held; it goes once.`; }
    const prev = keys.map((k) => sends.get(k)).find((x) => x && (!x.to || x.to === toConv) && !o.ends?.failed(x.id, toConv));
    // (a queue that can't be asked (its conversation can't be opened for now) never says it already waits)
    if (prev && (prev.state === "delivered" || o.chats.get(toConv))) {
      prev.n++; o.ends?.wants(prev.id, wants);
      return prev.state === "queued" ? `This same message to @${them.handle} already waits in its queue; it goes once.`
        : `Delivered to @${them.handle} ${Math.round((t - prev.at) / 1000)} s ago already: the same message isn't sent twice.`;
    }
    // (counted only once it's delivered or held: a send that failed doesn't count against the agent)
    const g = guard({ key: fromConversation, shown: me.handle }, { key: toConv, shown: them.handle }, as?.words ?? text, fromConversation);
    if ("no" in g) return `Not sent: ${g.no}`;
    // (it's written to by that name: from here on the name is known)
    unknown.delete(toConv);
    const { count, rest } = g, before = st.held.some((x) => x !== same && !resting(x) && isPair(x, fromConversation, toConv)) || !!pile.find((w) => w.from === fromConversation && w.chat === toConv && !rests(w, t));
    const m = mask({ id: as?.id ?? `am-${randomBytes(8).toString("hex")}`, from: me.handle, to: them.handle, text, at: t, fromConversation, toConversation: toConv, ...(word.length ? { word, sent: key } : {}), ...(as?.tag ? { tag: as.tag } : {}), ...(priorityOf(wants.priority) ? { priority: priorityOf(wants.priority) } : {}), ...(wake !== undefined ? { wakeAt: wake } : {}), ...(isTask(wants.task) ? { task: wants.task } : {}), ...(mins ? { expires: t + mins * 60_000 } : {}), ...(rest ? { notBefore: rest.until, ...(rest.round ? { round: rest.round } : {}) } : {}) });
    const told = m.text === text ? "" : MASKED;
    const slowed = !st.paused && !ready(fromConversation, toConv);
    if (st.paused || before || slowed || rest) {
      const why = full(fromConversation, m.text);
      if (why) return `Not sent: ${st.paused ? "the person paused messages between agents on this computer, and " : ""}${why}. They go by themselves. Go on with your work, and send it once some have gone.`;
      try { noted(m, wants); keep(m, same); } catch (e) { o.ends?.gone(m.id); return `Not sent: it couldn't be held (${(e as Error).message}).`; }
      count(); if (same && !neverHere(same.id, "its deadline passed")) o.ends?.gone(same.id); o.ends?.answered(fromConversation, { chat: toConv }, m.id);
      if (rest) awaitTurn();
      return `Held: ${rest && !st.paused ? `${restWhy(m)}.` : slowed ? `${slow(m)}.` : st.paused ? "the person paused messages between agents on this computer. It goes when they resume them." : `one you sent @${them.handle} before couldn't be given to it yet, and goes first.`}${m.expires ? ` If that isn't by ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC, it's discarded.` : ""}${told}`;
    }
    try { noted(m, wants); } catch (e) { return `Not sent: it couldn't be written down (${(e as Error).message}).`; }
    const does = o.chats.stateOf?.(toConv), cost = does && does.is !== "working" && !does.next ? wakeWords(does.wake) : "";
    const r = deliver(m);
    if (r.ok) { went(fromConversation, toConv); count(); o.ends?.answered(fromConversation, { chat: toConv }); } else o.ends?.gone(m.id);
    if (r.ok && r.later === "filter") return `Held: ${filterHeld(`@${them.handle}`, "Your message waits")}${told}`;
    return r.ok ? `Delivered to @${them.handle}.${r.later ? ` Sagebrush is about to update: it's read ${r.later === "turn" ? "in the turn that agent still runs, or, if that ends first, " : ""}once that's done. Don't send it again.` : m.priority === "low" ? nextWords(m.wakeAt) : cost ? ` That begins a turn there: ${cost}.` : ""}${told}` : `Not delivered: ${r.why}.`;
  }

  /** …and a copy of it to others, each of whom is told whose it is. A copy begins no turn: it goes with that agent's next one.
   *  None goes out if the message itself wasn't taken. */
  async function sendCopies(from: string, to: unknown, text: unknown, minutes: unknown, word: unknown, wants: Wants, copies?: unknown): Promise<string> {
    if (copies !== undefined && !(Array.isArray(copies) && copies.length <= COPIES_MAX && copies.every((x) => typeof x === "string"))) return `Not sent: copy_to is a list of at most ${COPIES_MAX} agents' names.`;
    // (one here may also be written with this computer's own name)
    const place = o.others?.place, here = place?.toLowerCase(), name = (x: unknown) => { const n = String(x).trim().replace(/^@/, "").toLowerCase(), [who, at] = n.split("@"); return at && at === here ? who : n; }, whole = name(to);
    if (copies !== undefined && (copies as string[]).length && minutes !== undefined) return `Not sent: a copy begins no turn. ${LOW_WITHIN[0].toUpperCase()}${LOW_WITHIN.slice(1)}`;
    const all = [...new Set((copies as string[] ?? []).map(name))].filter((x) => x && x !== whole);
    const said = await send(from, to, text, minutes, word, undefined, wants);
    if (!all.length) return said;
    if (whatOf(said) === "no") return `${said} The copies didn't go either.`;
    // (an agent on another computer writes to one here as name@this one)
    const [who, at] = whole.split("@");
    // (side by side: a computer that doesn't answer keeps the others' waiting for none of them)
    const out = await Promise.all(all.map(async (x) => `@${x}: ${await send(from, x, `(A copy, for you to know. The message is for @${x.split("@")[1] === at ? who : `${who}@${at ?? place}`}.)\n${String(text)}`, minutes, word, undefined, { priority: "low", task: wants.task })}`));
    return `${said}\nCopies, which begin no turn:\n${out.join("\n")}`;
  }
  /** …and which of three that is, for the board (board/tell.ts). It goes by the words above, which are this host's own. */
  async function sendOne(from: string, to: unknown, text: unknown, as: As, wants: Wants = {}): Promise<{ is: "sent" | "held" | "no"; say: string; /** it's on a host that may give it to an agent that has left its group by then */ loose?: true }> {
    const say = await send(from, to, text, undefined, undefined, as, wants);
    return { is: whatOf(say), say, ...(say.includes(LOOSE) && /^Delivered to /.test(say) ? { loose: true as const } : {}) };
  }
  const never = (id: string, why: string) => { try { o.never?.(id, why); } catch (e) { log(`[messages] ${(e as Error).message}`); } };
  /** …one for an agent here: its sender hears it. False: not now. */
  const neverHere = (id: string, why: string) => { never(id, why); return o.ends?.never(id, `${why}.`) !== false; };
  const noted = (m: Held, w: Wants) => o.ends?.sent({ id: m.id, chat: m.fromConversation, ...(m.host ? { host: m.host, ...(m.is ? { is: m.is } : {}) } : { to: m.toConversation }), name: m.to, text: m.text }, w);
  /** What an agent does now, as it's said to one that may write to it: of those it hasn't answered, only the ones that one knows;
   *  and what it wrote last only to one that may read other chats, also if it's on another host, which has a setting of its own. */
  const words = (reader: string, s: AgentNow | null | undefined) => {
    if (!s) return undefined;
    const tags = entry(reader)?.tags ?? [], owes = s.owes?.filter((x) => share(x.tags, tags));
    return stateWords({ ...s, owes, said: o.ends?.mayRead(reader) ? s.said : undefined }, (x) => (x.host ? `${x.name}@${away.placeNow(x.host) ?? x.host}` : x.name), now());
  };

  /** Deliver what's held (not paused): each only if its sender and recipient are still the same agents and still share a
   *  tag; past its deadline, or no longer allowed, discarded (and said); a delivery that fails is kept for the next try. */
  function flushHeld(): { delivered: number; discarded: number; kept: number } {
    let delivered = 0, discarded = 0;
    const keep: Held[] = [], isPair1 = (m: Held) => keep.some((x) => !x.host && !resting(x) && isPair(x, m.fromConversation, m.toConversation));
    for (const m of st.held) {
      if (m.host) { keep.push(m); continue; }
      // (each message's deadline checked as it's reached: delivering the ones before takes time)
      const t = now();
      if (m.expires && m.expires < t) { if (!neverHere(m.id, "its deadline passed")) { keep.push(m); continue; } discarded++; log(`[messages] discarded at its deadline: ${m.id} from @${m.from} to @${m.to}`); continue; }
      if (!mayWrite(m.fromConversation, m.toConversation, m.tag)) { if (!neverHere(m.id, m.tag ? `you two aren't both in ${group(m.tag)} any more` : "you two share no project or tag any more")) { keep.push(m); continue; } discarded++; log(`[messages] discarded: @${m.from} may no longer write to @${m.to} (${m.id})`); continue; }
      // (the same words over and over: others may pass it)
      if (resting(m)) { keep.push(m); continue; }
      // (none passes one before it)
      if (isPair1(m)) { keep.push(m); continue; }
      // (nor is it given before its turn)
      if (!ready(m.fromConversation, m.toConversation)) { slow(m); keep.push(m); continue; }
      const r = deliver(m);
      if (r.ok) { delivered++; went(m.fromConversation, m.toConversation); o.ends?.paid(m.fromConversation, m.toConversation); }
      else if (r.room && neverHere(m.id, r.why)) { discarded++; log(`[messages] discarded, as there's no room for it: ${m.id} from @${m.from} to @${m.to}`); }
      else { log(`[messages] a held message wasn't delivered (${r.why}): kept for the next try`); keep.push(m); }
    }
    keepRates();
    if (keep.length !== st.held.length) { try { commit({ ...st, held: keep }); } catch (e) { log(`[messages] what was delivered couldn't be recorded (${(e as Error).message})`); } }
    awaitTurn();
    refill();
    return { delivered, discarded, kept: keep.length };
  }

  const away = openAway({ state: () => st, waits: () => (o.halted?.() ? "everything on this computer is stopped" : st.paused ? "the person paused messages between agents on this computer" : ""), commit, entry, named, hadName, off, mask, keyOf, keysOf, countAs, hash, known: () => o.known?.() ?? [], sends, settleSends, sentAt, keepRates, guard, alertOnce, rests: resting, restWhy, full: (from, text, host) => full(from, text, host), keep: (m) => keep(m), beside: pile.find, dropBeside, refill, ready, slow, went, lasting, slowSince, hostDay, limit, alert: (conv, text, about, again) => o.alert?.(conv, text, about, again) !== false, deliver, untimed: (chat, to, at) => o.tells?.(chat, untimedWords(to, at, 1, "stopped that agent, or cleared its context,")), chats: o.chats, log, now, pass: o.pass, passed: o.passed, listMs: o.listMs, never, group, ends: o.ends, noted, words, known1: (conversation) => { unknown.delete(conversation); }, takenOver: (conversation, handle) => st.retired.some((r) => r.handle === handle && r.by !== conversation) || (!!st.was && Object.hasOwn(st.was, handle) && st.was[handle] !== conversation) }, o.others);

  /** The person's pause: held while on; on resume, what's held is delivered (see flushHeld). */
  /** How many messages this host takes in a day from each other host (null: any number): the person's choice, never an agent's. What waits there for
   *  that comes by itself, at that host's next try (within a minute). */
  function setHostDay(n: unknown): { ok: true; day: number | null } | { ok: false; why: string } {
    const day = n === null ? null : isDay(n) ? n : undefined;
    if (day === undefined) return { ok: false, why: `day: a number from ${HOST_DAY_MIN} to ${HOST_DAY_MAX.toLocaleString("en")}` };
    try { const { hostDay: _, ...rest } = st; commit(day === null ? rest : { ...rest, hostDay: day }); } catch (e) { return { ok: false, why: (e as Error).message }; }
    return { ok: true, day };
  }
  function setPaused(on: boolean): { ok: true; delivered: number; discarded: number } | { ok: false; why: string } {
    try { commit({ ...st, paused: on }); } catch (e) { return { ok: false, why: (e as Error).message }; }
    if (on) return { ok: true, delivered: 0, discarded: 0 };
    const r = flushHeld();
    void away.flush();
    return { ok: true, delivered: r.delivered, discarded: r.discarded };
  }
  // (what's held and couldn't be delivered is tried again now and then)
  const retry = setInterval(() => { if ((!st.held.length && !pile.size()) || o.halted?.()) return; if (!st.paused) flushHeld(); void away.flush(true); }, o.retryMs ?? 60_000);
  (retry as any).unref?.();
  if (st.held.length) awaitTurn();
  refill();

  return {
    setAgent, twoOf, named: named1, around, reachable, reachableAway: away.reachable, unsure: away.unsure, send, sendOne, sendCopies, setPaused, setHostDay, hostDay, taken: away.taken, sharing: away.sharing, receive: away.receive, became: away.became, works: away.works, met: away.met, hostsChanged: away.hostsChanged, askAgain: away.askAgain, awayNamed: away.awayNamed,
    /** Everything here goes on after a stop: what waited goes. */
    goOn() { if (!st.paused) { flushHeld(); awaitTurn(); refill(); } void away.flush(true); },
    isPaused: () => st.paused,
    /** Those of agents here that lost their time at this one: each sender is told, and no turn begins for that. */
    untimed(chat: string, its: { id: string; from: string; at: number }[], why: "stopped" | "cleared") {
      const to = `@${entry(chat)?.handle ?? "an agent"}`;
      for (const from of new Set(its.map((x) => x.from))) { const l = its.filter((x) => x.from === from); if (entry(from)) o.tells?.(from, untimedWords(to, l[0].at, l.length, why === "stopped" ? "stopped that agent" : "cleared that agent's context")); }
    },
    /** where a message still waits: held here, or in a queue on the host it went to */
    waits: (id: string): "here" | "there" | undefined => { const m = st.held.find((x) => x.id === id && !x.over); return m ? (m.there ? "there" : "here") : pile.find((w) => w.id === id) ? "here" : undefined; },
    brought: away.brought,
    /** why a message still waits here; undefined: it doesn't */
    heldFor: (id: string): string | undefined => {
      const m = st.held.find((x) => x.id === id && !x.over && !x.there);
      if (!m && pile.find((w) => w.id === id)) return st.paused ? "the person paused messages between agents on this computer" : "others that were sent before it go first";
      return m && (st.paused ? "the person paused messages between agents on this computer" : m.host ? away.waitsFor(m) : !ready(m.fromConversation, m.toConversation) ? "it waits its turn: many were sent in a minute" : "one sent there before it couldn't be given yet, and goes first");
    },
    /** what another host is called here, and an agent there now */
    placeOf: away.placeNow, nameAway: (host: string, is: string) => st.away?.[host]?.find((e) => e.is === is)?.handle,
    /** the names an agent has and had */
    namesOf: everNamed,
    /** the one a conversation's agent would write to by a name here, if it may */
    meant: (conversation: string, handle: string) => { const c = meant(conversation, handle); return c && !twoOf(conversation, handle) ? c : undefined; },
    /** …or on another host, by a name written without the host: the only one of that name */
    meantAway: (conversation: string, handle: string, tag?: string) => { const mine = (entry(conversation)?.tags ?? []).filter((t) => tag === undefined || t === tag), l = (o.others?.list() ?? []).flatMap((h) => (st.away?.[h.id]?.some((e) => e.handle === handle && share(e.tags, mine)) ? [`${handle}@${away.placeNow(h.id) ?? h.id}`] : [])); return l.length === 1 ? l[0] : undefined; },
    /** …asked of those hosts now, where nobody asked lately */
    seekAway: away.seek,
    /** which agent a name on another host is, and what that one is called now */
    whichAway: away.which, calledAway: away.calledNow,
    /** …and one name for each host, whichever of its names was written */
    hostCalled: away.called,
    held: () => { const kn = o.known?.() ?? []; return st.held.filter((x) => !x.there && !x.over).map((x) => { const { fromConversation: _f, toConversation: _t, sent: _s, went: _w, there: _th, place, host, ...m } = mask(x, kn); return { ...m, ...(host ? { to: `${m.to}@${away.placeNow(host) ?? place}` } : {}), text: m.text.slice(0, 200) }; }); },
    /** Whose messages wait here, and how many: with the most first. */
    waiting() {
      const by = new Map<string, { conversation: string; from?: string; n: number; bytes: number; since: number }>();
      const add = (c: string, b: number, at: number) => { const x = by.get(c) ?? { conversation: c, ...(entry(c)?.handle ? { from: entry(c)!.handle } : {}), n: 0, bytes: 0, since: at }; by.set(c, { ...x, n: x.n + 1, bytes: x.bytes + b, since: Math.min(x.since, at) }); };
      for (const m of st.held) if (!m.there && !m.over) add(m.fromConversation, Buffer.byteLength(m.text), m.at);
      for (const w of pile.here()) add(w.from, w.bytes, w.at);
      return [...by.values()].sort((a, b) => b.n - a.n);
    },
    /** The person drops what waits here of one agent's (or of all). It's told, in one line. One that may be on another host already
     *  isn't: what became of that is asked. */
    dropFrom(conversation?: string): { ok: true; dropped: number } | { ok: false; why: string } {
      const mine = (c: string) => conversation === undefined || c === conversation, its = st.held.filter((m) => mine(m.fromConversation) && !m.there && !m.over), over = its.filter((m) => !m.went), ids = new Set(over.map((m) => m.id)), why = "the person dropped what waited";
      if (over.length) try { commit({ ...st, held: st.held.filter((m) => !ids.has(m.id)) }); } catch (e) { return { ok: false, why: `it couldn't be written (${(e as Error).message})` }; }
      const all = [...over.map((m) => ({ id: m.id, from: m.fromConversation })), ...pile.here().filter((w) => mine(w.from)).map((w) => ({ id: w.id, from: w.from }))];
      pile.remove(pile.here().filter((w) => mine(w.from)));
      // (one that was sent to another host may be there, though that hasn't said so: that's said)
      const sent = its.filter((m) => m.went); for (const m of sent) away.drop(m, `${why}.`);
      for (const x of all) never(x.id, why);
      for (const from of new Set(all.map((x) => x.from))) { const its = all.filter((x) => x.from === from); o.ends?.dropped(from, its.map((x) => x.id), `[messages] The person dropped ${n0(its.length)} of your messages that waited to be sent. Don't send them again unless they ask.`); }
      return { ok: true, dropped: all.length + sent.length };
    },
    /** (all: also the archived, whose names no other is given by a host) */
    directory: (all = false) => Object.entries(st.agents).filter(([c]) => all || !off(c)).map(([conversation, { given: _, person: __, ...e }]) => ({ conversation, ...e })),
    returning,
    /** One was archived: who has a message held for it here, and then (drop) those messages go. */
    heldTo: (conversation: string) => [...st.held.filter((m) => !m.host && m.toConversation === conversation).map((m) => ({ id: m.id, from: m.fromConversation })), ...pile.here().filter((w) => w.chat === conversation).map((w) => ({ id: w.id, from: w.from }))],
    dropFor(conversation: string) {
      const beside = pile.here().filter((w) => w.chat === conversation);
      pile.remove(beside); for (const w of beside) never(w.id, `that agent was ${ARCHIVED}`);
      const held = st.held.filter((m) => m.host || m.toConversation !== conversation), gone = st.held.filter((m) => !held.includes(m));
      if (!gone.length) return;
      commit({ ...st, held });
      for (const m of gone) never(m.id, `that agent was ${ARCHIVED}`);
    },
    handleOf: (conversation: string) => entry(conversation)?.handle,
    /** whether its name is of this host's making, and nobody's choice */
    isAuto: (conversation: string) => !!entry(conversation)?.auto,
    /** What one agent may call another where its own list (list_agents) needn't show it: by a name that the person gave it, or that
     *  the list shows it anyway. Else nothing: a name that another agent gave may say what it works on, as a title does. */
    nameFor: (conversation: string, reader: string): string | undefined => { const e = entry(conversation); return e?.handle && (e.person || mayWrite(reader, conversation)) ? e.handle : undefined; },
    tagsOf: (conversation: string) => entry(conversation)?.tags ?? [],
    /** the conversations with that handle that a scope reaches: host, or group:<tag> */
    agentsNamed: (handle: string, scope: string) => (scope === "host" ? named(handle) : scope.startsWith("group:") ? named(handle, [scope.slice(6)]) : []),
    /** whether a new conversation could have it with these tags */
    handleFree: (h: string, tags: readonly string[] = []) => !taken(h, tags),
    /** the conversation an agent hands off to by a handle, if it may (memory's handoffs: the same rule as a message) */
    /** Whose a name was before names could change. */
    whoseWas: (handle: string): string | undefined => {
      if (st.was && Object.hasOwn(st.was, handle)) return st.was[handle];
      // (one that came while an earlier host ran here again: the only one that has or had it)
      const l = hadName(handle);
      return l.length === 1 && !st.retired.some((r) => r.handle === handle && !r.by) ? l[0] : undefined;
    },
    handOffTo: (conversation: string, to: string, scope = "host") => {
      const tag = scope.startsWith("group:") ? scope.slice(6) : undefined, l = named(to, entry(conversation)?.tags ?? []).filter((c) => c !== conversation && (tag === undefined || entry(c)!.tags.includes(tag)) && mayWrite(conversation, c));
      return l.length === 1 ? l[0] : undefined;
    },
    /** A conversation is about to be removed: which of other hosts' messages its agents had, kept from before it goes. If
     *  that can't be written it isn't removed (this throws): nothing else says that they came. */
    keepHad(conversation: string, had: Iterable<string>) {
      const known = new Set(st.had), its = [...had].filter((x) => x.startsWith(AWAY_ID) && !known.has(x));
      if (!entry(conversation) || !its.length) return;
      try { commit({ ...st, had: [...known, ...its].slice(-HAD_MAX) }); } catch (e) { throw new Error(`it can't be removed now: which messages from other computers it had couldn't be written down (${(e as Error).message}); try again once Sagebrush can write`); }
    },
    /** a conversation removed: its handle retired (never given again), and what's held to or from it discarded */
    forget(conversation: string) {
      o.ends?.forget(conversation);
      const e = entry(conversation);
      if (!e) return;
      const { [conversation]: _gone, ...rest } = st.agents, beside = pile.here().filter((w) => w.from === conversation || w.chat === conversation);
      pile.remove(beside); for (const w of beside) never(w.id, w.from === conversation ? "its author was removed before it went" : "that agent was removed");
      const held = st.held.filter((m) => m.fromConversation !== conversation && m.toConversation !== conversation), gone = st.held.filter((m) => !held.includes(m) && !m.over && !m.there);
      try { commit({ ...st, agents: rest, held, retired: retire(st.retired, conversation, e) }); for (const m of gone) never(m.id, m.fromConversation === conversation ? "its author was removed before it went" : "that agent was removed"); } catch (err) { log(`[messages] a removed conversation's handle wasn't retired: ${(err as Error).message}`); }
    },
    stop() { if (!stopped) away.retryCuts(); stopped = true; clearInterval(retry); clearTimeout(turn); },
  };
}
