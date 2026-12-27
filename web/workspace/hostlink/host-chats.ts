// The conversations on one of the person's hosts, as this browser sees them (P2, the page's side): the host's chat.*
// verbs (host/src/verbs/chat.ts) over one connection (host-client.ts), and each conversation's events turned into the
// page's own Thread (agent-chat/events.ts), so the page draws them as it draws every chat.
//
// - The host numbers each conversation's events (seq, from 1, never reused). This keeps the last one applied per
//   conversation, and asks for "everything after it" (chat.events) when it opens a conversation, when the connection
//   comes back, and whenever a notified event isn't the next one: nothing is applied twice or out of order.
// - A message is sent with this browser's own id for it, so sending it again (a retry after a dropped connection or a
//   timeout, which reuses the id of the same text's failed send) is harmless: the host answers "duplicate".
// - A send that went and got no answer (the connection froze, or closed) stays in its conversation, in doubt: the host
//   may have it. Once the host's log has been read again, one place decides (next()): it's there; or it goes again with
//   its id (which runs once), also when it came too late for the host to do it, a few times; or it's the person's again
//   (on.back, and on.unsent says so): it's over RESEND_MS old, the host refused it, it was guidance for a turn that's
//   over, or it would run out of order (one sent after it is there already, or one before it was given back). A host that
//   doesn't refuse what comes late (an older one) is sent nothing by itself: there it stays in doubt until the person
//   says.
// - One written while the host was offline waits (wait()): in its conversation too, but it surely never went. Once the
//   host is back it goes, once, whatever else was written there meanwhile; after a day only at the person's word.
// - In doubt, it can be taken back (takeBack): its words are the person's at once, and the host is told, first of all when
//   it's reached again and until it has answered, and never runs it. Whatever is given back is taken back like that too.
// - A notification that comes while a catch-up is under way makes it ask again when it's done, so none is lost; a page
//   too big for the connection is asked for again in smaller pages, and one that still fails is said (problem()).
// - The thread is drawn as the page draws its own: a steer the agent took shows inside its turn, where it went in; a
//   message Stop dropped (the host's "dropped" receipt) is shown as not sent; a steer that ran as its own turn, or
//   whose turn ended, is settled; each turn names the agent the host says ran it; a turn that ran as the host stopped or
//   died is ended by the host, saying so (one an older host left without an end, when the next one starts, or as
//   the host's list says so: `cut`). A turn that was cut off says who by; the last one, not by the person, can still be
//   stopped (dontGoOn).
// - An agent's questions to the person (ask_person) are the host's: which are open is what its list says (in short;
//   questions() has them whole), and one closes only by its own answer or by being dismissed. A host from before each
//   question had an id says only the last one's words (`asking`), which the person's next message answers.
// - Nothing here touches the page: it calls `on.list` and `on.change(conversation)` and the page draws.
import { writtenOut } from "./hidden";
import { unmarked } from "./unmarked";
import { apply, newThread, runningTurn, toolInput, type Thread, type Turn, type UserEntry } from "../agent-chat/events";
import { type EndKind, isEndKind, sentence } from "../agent-chat/turn-end";
import { LATE, type Reply } from "./host-client";
import { InTurn, type Place, type Till } from "./in-turn";
import type { Fate } from "./sent-record";

export type AgentKind = "claude" | "codex" | "open";
/** An open question as the host's list has it (its text cut), and whole. */
export type ShortQuestion = { id: string; text: string; title?: string; at: number };
export type Question = ShortQuestion & { options?: { label: string; description?: string }[]; multiple?: boolean; turn?: string };
/** What an agent waits for the person to allow (host/src/agents/approvals.ts), as the host's list has it, and whole:
 *  `what` it wants to do, `text` that, `chat` what allowing it for this chat would cover (absent: it can't be). */
export type ShortApproval = { id: string; text: string; at: number };
export type Approval = ShortApproval & { what: string; cwd?: string; why?: string; chat?: string };
/** What may be chosen for an agent there (host/src/agents/modes.ts): a mode is a choice of each part, by their ids
 *  joined by "/"; the first of each is the default. `careful`: what a chat held back gets as it changes to this agent. */
export type Modes = { parts: { label: string; choices: { id: string; label: string; about: string }[] }[]; careful: string };
export type ChatSummary = {
  activeSince?: number; lastReply?: string; wakes?: string[];
  id: string; title: string; agent: AgentKind; created: number; updated: number;
  model?: string; effort?: string; /** an open model's, if the person chose them: its temperature, and the most steps a turn (0: no limit) */ temperature?: number; maxSteps?: number; asking?: string; questions?: ShortQuestion[];
  /** its mode, if not its agent's default, and the folder the person chose for it; what its agent waits to be allowed */
  mode?: string; folder?: string; approvals?: ShortApproval[];
  /** its agent's name, and the projects and groups it's in, the first project being the one it's listed in */
  handle?: string; tags?: string[];
  running?: boolean; /** the turn that runs (a host from before doesn't say) */ turn?: string; queued?: number; last?: number;
  /** its last turn, if it was cut off and none has run since, and who by (a host from before says nothing) */
  cut?: { turn: string; by: string; why?: string };
  /** how that turn ended, if not well, nor by the person's Stop (host/docs/chats.md; a host from before says nothing).
   *  Read with stoppedOf. */
  stopped?: { turn: string; kind: string; at: number; says?: string; twice?: boolean; stuck?: boolean; /** when it goes on by itself (host/src/chats/goes-on.ts) */ again?: number; /** its agent can go back to the end of that turn, which ended at `at` (chat.back); further: the one before the place it went back to already */ back?: { turn: string; at: number; further?: boolean } };
  /** whether its agent goes back by itself after two such refusals (a host from before that says nothing) */
  goBack?: boolean;
};
const isTime = (n: unknown): n is number => typeof n === "number" && n > 0 && n < 8e15;
/** A time as a line across the chat has it: with its day, if that isn't `now`'s. */
const timeOf = (at: number, now: number) => new Date(at).toLocaleString("en-US", { hour: "numeric", minute: "2-digit", ...(new Date(at).toDateString() === new Date(now).toDateString() ? {} : { month: "short", day: "numeric" }) });
/** The line where an agent's context went back. */
export const wentBack = (at: number, now: number, times?: number) => `${times ? `Refused ${times === 2 ? "twice" : `${times} times`} in a row. ` : ""}The agent's context is back to ${timeOf(at, now)}: it doesn't know what came after. Files are as they were left.`;
export type Stopped = { turn: string; kind: EndKind; at: number; says: string; twice: boolean; stuck: boolean; again?: number; back?: { turn: string; at: number; further: boolean } };
/** …as it's shown: a kind this page doesn't know is an unknown one. null: it goes on, or ended well. */
export function stoppedOf(c: Pick<ChatSummary, "stopped" | "running"> | null | undefined): Stopped | null {
  const s = c?.stopped;
  if (!s || typeof s !== "object" || c.running || typeof s.turn !== "string") return null;
  return { turn: s.turn, kind: isEndKind(s.kind) ? s.kind : "unknown", at: Number.isFinite(s.at) ? s.at : 0, says: sentence(s.says), twice: s.twice === true || s.stuck === true, stuck: s.stuck === true, ...(typeof s.again === "number" && s.again > 0 && s.again < 8e15 ? { again: s.again } : {}), ...(typeof s.back?.turn === "string" && isTime(s.back.at) ? { back: { turn: s.back.turn, at: s.back.at, further: s.back.further === true } } : {}) };
}
/** The chats of a host's list that this browser keeps, the latest first: 500 of them, and no more than this many characters. */
export const LIST_KEPT = 400_000;
export function keptList(all: readonly ChatSummary[]): ChatSummary[] {
  let left = LIST_KEPT;
  return [...all].sort((a, b) => b.updated - a.updated).slice(0, 500).filter((c) => { const n = JSON.stringify(c).length + 1; if (n > left) return false; left -= n; return true; });
}
export type ModelChoice = { slug: string; name: string; efforts?: string[]; isDefault?: boolean; /** its thinking level when none is chosen */ defaultEffort?: string };
/** `default`: what Codex runs on there when no model is chosen (an older host doesn't say) */
export type Models = { claude: { models: ModelChoice[]; efforts: string[] }; codex: { models: ModelChoice[]; default?: { model: string; name: string; effort?: string } } };
/** A Claude model the host offers by its exact ID (chat.list's claudeModels, the default first): a Claude
 *  conversation's model is always one of their ids */
export type ClaudeModel = { id: string; label: string; line?: string };
export type LogEvent = { seq: number; t: number; method: string; params: Record<string, unknown> };
/** `dated`: the host refuses a call that comes after it was waited for (host-client.ts): what got no answer, and isn't in
 *  the host's log, never comes any more */
type Caller = { call(method: string, params?: unknown, ms?: number): Promise<Reply>; readonly dated?: boolean; /** the connection a call made now goes on */ readonly way?: unknown };
/** What's open beside a chat as a message is sent, for its agent (host/src/xchat/context-note.ts). */
export type OpenBeside = { open: { address: string; kind: string; shown?: true }[] };
/** A message sent from here, until it's known what became of it; kept over a reload (unansweredAll, takenAll). Its words
 *  are in one place:
 *  - in its conversation (`at`: since when): on its way, or in doubt;
 *  - in the box, `taken` back, and the host is told until it has answered (`told`: the person was told that it's too old to);
 *  - in the box, neither: it didn't go, and only its id is kept, for the same words sent again. */
type Sent = {
  conversation: string; id: string; text: string; at?: number; taken?: true; told?: true;
  /** guidance for a turn that ran then: that one's id (none: kept by a page from before it was) */
  steer?: true; turn?: string;
  /** what was open beside the chat as it was sent */
  context?: OpenBeside;
  /** written while its host was offline, then: it has never been sent */
  held?: number;
  /** the host has one that was sent after it */
  passed?: true;
  /** a call with it is on its way; one got no answer; one was refused on this connection */
  going?: boolean; doubt?: boolean; refused?: boolean;
  /** how many times it came too late for the host to do it */
  late?: number;
  /** its place among the calls that change its conversation, until its fate is known */
  place?: Place;
  /** …its number among them, for good (none: from before the page was loaded) */
  n?: number;
  /** the page's own number for it, told as it comes back: its place among those that do */
  mark?: number;
  telling?: Promise<Told>;
  /** how often it was looked into on this connection */
  looks?: number;
  /** it's being found out whether this page gives it back; another page took it back, and has its words; another says that
   *  the host has it */
  giving?: boolean; theirs?: boolean; there?: boolean;
};
/** What a browser's pages know together of these (sent-record.ts): what became of them; whether this page may give
 *  one back (undefined: yes); and what became of one here. Without: this page is the only one. */
type Shared = { fates(): Map<string, Fate>; claim(id: string, asked?: true): Promise<Fate | undefined>; share(p: { conversation: string; id: string; text: string }, fate: Fate): void;
  /** that it isn't to be sent any more is stored (`went`: it was on its way); false: it can't be now */ note?(p: { conversation: string; id: string; text: string }, went: boolean): boolean };
/** What a host said of one taken back. "back": it won't run it; "later": it can't be asked now, and is told first of all
 *  when it can; "begun": it runs already (its event shows it); "ran": it began, and isn't known to run still; "old": its program is too old to be told, so it may still
 *  run. */
export type Told = "back" | "later" | "begun" | "ran" | "old";
/** (`refused`: this time the host said no; whether it has it from before isn't known) */
export type SendOutcome = { state: string; id: string } | { failed: string; id: string } | { unsure: string; id: string; refused?: true };
/** a send without an answer goes again by itself for this long (to a host that refuses what comes late: `dated`) */
export const RESEND_MS = 120_000;
const NO_METHOD = -32601;
/** how often in a row, with nothing learned, a message that isn't sure, a chat not read whole, or the list is looked into
 *  on one connection */
const LOOKS_MAX = 3;
/** how many times a message may come too late to its host before it's the person's again */
const LATE_MAX = 3;
/** a message that waited for its host for longer than this goes only once the person has said so */
export const HELD_ASKS_MS = 86_400_000;
/** the list among them (no chat's id) */
const LIST = "";
/** why guidance for a turn isn't sent, once that one isn't running (the host says the same: chats.ts TurnOver) */
const TURN_OVER = "the turn it was for has ended";
/** A conversation as this browser keeps it: its thread, and the last event in it. */
/** (`from`: only what came after that is in it; `events`: its events; `waiting`: as a Conv's) */
export type KeptChat = { thread: Thread; last: number; turnSeq: number; from?: number; events?: LogEvent[]; waiting?: LogEvent[] };
type Conv = { thread: Thread; last: number; turnSeq: number; loading: Promise<void> | null; asking?: string; again?: boolean; problem?: string; sending?: Set<string>;
  /** what's here of it begins after this event (0, or none: it's here from its beginning), and these are its events (none
   *  for a copy an older page kept) */
  from?: number; events?: LogEvent[];
  /** the messages before that which waited still when its host was asked, each as its event and a receipt (none: not asked) */
  waiting?: LogEvent[];
  /** its agent's files, as the host has them in short, where not all of it is here */
  files?: LogEvent[];
  /** what's before it, on its way */
  up?: Promise<string | null>;
  /** the turn that has each message, where the host said so */
  turnOf?: Map<string, string> };
/** What's asked for first of a chat, and once what's here is far behind: its last events, so many at most, in about so many
 *  bytes; more of them as they're needed, a piece at a time; and to have all of it, larger ones. */
const TAIL = 200, FIRST_BYTES = 40_000, MORE_BYTES = 60_000, ALL_BYTES = 1_000_000;
/** How big the next piece is, after one of `bytes` that took `ms`: three times that, till one takes seconds. (How long a
 *  small one took says nothing of the line: nearly all of it is the way there and back.) */
export const nextPiece = (bytes: number, ms: number): number => Math.round(Math.max(MORE_BYTES, Math.min(ALL_BYTES, ms > 2500 ? (bytes * 2500) / ms : 3 * bytes)));
/** …and as many characters of the end of one too big to be kept whole */
const KEPT_END = 1_000_000;

/** …of a host that leaves out what tools were given and gave (`brief`): what's left is mostly words. */
const BRIEF = { tail: 1000, bytes: 150_000 };
/** A chat that's here is read on from where it was, a page after the other, unless it's so many events behind: what's on
 *  the screen stays, and there's no gap in it. */
const FAR = 6000, PAGE_BYTES = 600_000;

const EVENTS_PAGE = 500;
/** at most this many messages to a host are without an answer, and so many characters in all (one more isn't sent): each
 *  is kept over a reload. Of the ones in the box, the latest so many ids */
export const UNSURE_MAX = 50, UNSURE_CHARS = 256 * 1024;
/** the agents' names, as a turn says who ran it */
export const AGENT_NAMES: Record<AgentKind, string> = { claude: "Claude Code", codex: "Codex", open: "Open model" };
/** the host's code for a reply too big for the connection (a page of events: asked again in smaller pages) */
const INTERNAL = -32603;
const CHAT_ID_RE = /^[a-z2-7]{16}$/;
const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const QUESTION_ID_RE = /^q[1-9][0-9]{0,8}$/;
/** what an answer says it answers, at most */
const ASKED_MAX = 160;
const isQuestion = (q: any): q is Question => !!q && QUESTION_ID_RE.test(q.id) && typeof q.text === "string" && typeof q.at === "number" && (q.title === undefined || typeof q.title === "string")
  && (q.options === undefined || (Array.isArray(q.options) && q.options.every((o: any) => typeof o?.label === "string" && (o.description === undefined || typeof o.description === "string"))));
const isShortApproval = (a: any): a is ShortApproval => !!a && typeof a.id === "string" && /^[0-9a-f]{24}$/.test(a.id) && typeof a.text === "string" && typeof a.at === "number";
const isApproval = (a: any): a is Approval => isShortApproval(a) && typeof (a as any).what === "string" && ["cwd", "why", "chat"].every((k) => (a as any)[k] === undefined || typeof (a as any)[k] === "string");
const isModes = (m: any): m is Modes => !!m && typeof m.careful === "string" && Array.isArray(m.parts) && m.parts.length > 0
  && m.parts.every((p: any) => typeof p?.label === "string" && Array.isArray(p.choices) && p.choices.length > 0 && p.choices.every((c: any) => [c?.id, c?.label, c?.about].every((x) => typeof x === "string")));
/** What a host's list says a chat's agent waits to be allowed. */
export const approvalsOf = (c: ChatSummary): ShortApproval[] => (Array.isArray(c.approvals) ? c.approvals.filter(isShortApproval) : []);
/** The open questions a host's list has for a chat. */
export const questionsOf = (c: ChatSummary): ShortQuestion[] => (Array.isArray(c.questions) ? c.questions.filter(isQuestion) : []);
/** A question's first line, with its title, in short. */
export const inShort = (q: { text: string; title?: string }, max = ASKED_MAX) => { const s = [...writtenOut(`${q.title ? `${unmarked(q.title)}: ` : ""}${unmarked(q.text.trim().split("\n")[0])}`).replace(/\s+/g, " ")]; return s.length > max ? `${s.slice(0, max - 1).join("")}…` : s.join(""); };
export const isEvent = (e: any): e is LogEvent => !!e && Number.isSafeInteger(e.seq) && e.seq >= 1 && typeof e.method === "string"
  && !!e.params && typeof e.params === "object" && typeof e.params.conversation === "string" && CHAT_ID_RE.test(e.params.conversation);

/** Why a call didn't give a result, in words. */
export const why = (r: Reply) => r.error?.message ?? (r.closed ? `the host's connection closed (${r.closed.reason || r.closed.code})` : r.timeout ? "the host didn't answer in time" : "no answer");
/** Whether a call went and its answer never came: it may have been done. */
const noAnswer = (r: Reply): { unsure?: true } => (!r.error && !r.unsent && (r.timeout || r.closed) ? { unsure: true } : {});

export class HostChats {
  chats: ChatSummary[] = [];
  /** whether this host's chat.events leave out what tools were given and gave, for whoever opens that row (null: not known yet) */
  brief: boolean | null = null;
  /** the number of the last chat.list asked for, and of the one `chats` is from */
  private listAsked = 0;
  private listGot = 0;
  /** the number the host gave `chats` (null: it doesn't, an older one), the changes after it that came (while an
   *  asking is on its way also those taken already: its answer may be older), how many askings are on their way, and the connection asked on last: the changes come on that one */
  private listAt: number | null = null;
  private newer: { way: unknown; n: number; chats: ChatSummary[]; gone: string[] }[] = [];
  private listAsking = 0;
  private listWay: unknown;
  /** the host's Claude models by exact ID, for the menu ([] from a host that doesn't list them: its chat.models then) */
  claudeModels: ClaudeModel[] = [];
  /** what may be chosen for each agent there (none from a host that has no modes, or for an agent without) */
  modes: Partial<Record<AgentKind, Modes>> = {};
  /** where a chat on another mode than the default works, unless its own folder says (null: nowhere there will do;
   *  undefined: a host that doesn't say) */
  folder: string | null | undefined = undefined;
  /** the host's home folder's path, and the folder its agents work in as a path of the host's files ("/": the home
   *  folder; null: outside it); undefined until the host has said */
  home = "";
  work: string | null | undefined = undefined;
  private convs = new Map<string, Conv>();
  /** the messages sent from here whose fate isn't known, by id, in the order they were sent */
  private sent = new Map<string, Sent>();
  /** the calls that change a conversation, in the order they were made, also as the link goes over to another way. (Not
   *  chat.cancel: what's taken back is said as soon as it can be.) */
  private order = new InTurn(() => this.client.way);
  private change(conversation: string, method: string, params: Record<string, unknown>, o: { of?: Place; till?: Till; /** made all the same when its turn doesn't come in time */ must?: boolean } = {}): Promise<Reply> {
    const call = () => this.client.call(method, { conversation, ...params });
    return this.order.run([conversation], call, () => (o.must ? call() : { timeout: true, unsent: true }), { ...o, choice: this.choosing.get(conversation) });
  }
  /** The place of a message that is about to be sent (`send`'s `place`), whatever is still to be done before: those after
   *  it wait for it. It waits for the choice that is on its way now (unsettled), not for one made later. */
  place(conversation: string): Place {
    const kept = this.choosing.get(conversation), p = this.order.behind(Object.assign(this.order.begin([conversation]), { early: true }), kept);
    if (kept) this.under.set(p, kept);
    return p;
  }
  private under = new WeakMap<Place, Promise<{ no: string | null }>>();
  /** …which isn't sent after all: its words are in the box. */
  notSent(p: Place) { p.gave = true; this.order.over(p); }
  /** Nothing waits for this message any more. */
  private settled(p: Sent) { if (p.place) this.order.over(p.place); delete p.place; }

  constructor(private client: Caller, public on: { list?: () => void; /** much came in one since it was read here: from now on only its end is here */ behind?: (conversation: string) => void; /** what was left out of a tool's row is here now */ filled?: (conversation: string) => void; /** puts what's read before what's here of one there (the page keeps what it shows in its place) */ put?: (conversation: string) => (f: () => void) => void; /** (`old`: what's new here of it isn't new in it) */ change?: (conversation: string, old?: true) => void; landed?: (conversation: string, text: string) => void; /** its words are the person's again, for the box; `mark`: as it was sent with */ back?: (conversation: string, text: string, mark?: number) => void; /** …for it never reached the host, and won't */ unsent?: (conversation: string, text: string) => void; /** one taken back had begun before the host heard of it */ begun?: (conversation: string, text: string, theirs: boolean | undefined, was: "begun" | "ran") => void; /** …or the host is too old to hear of it (`theirs`: taken back on another page) */ old?: (conversation: string, text: string, theirs?: boolean) => void; shared?: Shared } = {}) {}

  /** A notification from the host (wire it to the connection's onNotify). */
  notify(method: string, params: unknown) {
    const p = params as { chats?: unknown; event?: unknown; n?: unknown; gone?: unknown } | null;
    if (method === "chat.list" && Array.isArray(p?.chats)) { this.chats = p.chats as ChatSummary[]; for (const k of this.convs.keys()) this.endCut(k); this.on.list?.(); if (this.listAt !== null && this.listWay !== this.client.way) void this.refresh(); return; }
    if (method === "chat.changed" && Number.isSafeInteger(p?.n) && Array.isArray(p?.chats) && Array.isArray(p?.gone)) {
      this.newer.push({ way: this.client.way, n: p.n as number, chats: p.chats as ChatSummary[], gone: p.gone as string[] });
      if (this.takeChanges()) { for (const k of this.convs.keys()) this.endCut(k); this.on.list?.(); }
      // (one never came, or none was asked for here: the whole list again. An asking on its way brings it)
      if (!this.listAsking && this.newer.some((x) => this.listAt === null || x.n > this.listAt)) { this.newer = []; void this.refresh(); }
      return;
    }
    if (method === "chat.event" && isEvent(p?.event)) {
      const e = p.event, c = this.convs.get(e.params.conversation as string);
      if (!c) return; // (not opened here: it's fetched when it is)
      if (e.seq === c.last + 1 && !c.loading) { this.next1(c, e); this.on.change?.(c.thread.id); this.settle(c.thread.id, false); }
      // (one that isn't the next: what's missing is fetched first; during a catch-up, it asks again once it's done)
      else if (e.seq > c.last) { if (c.loading) c.again = true; else void this.catchUp(e.params.conversation as string); }
    }
  }

  /** The changes that follow on what's here, in order; true: there was one. */
  private takeChanges(): boolean {
    const was = this.listAt;
    if (was === null) return false;
    for (let c; (c = this.newer.find((x) => x.n === this.listAt! + 1)); this.listAt!++) {
      const all = new Map(this.chats.map((x) => [x.id, x]));
      for (const id of c.gone) all.delete(id);
      for (const x of c.chats) all.set(x.id, x);
      this.chats = [...all.values()].sort((a, b) => b.updated - a.updated);
    }
    if (!this.listAsking) this.newer = this.newer.filter((x) => x.n > this.listAt!);
    return this.listAt !== was;
  }

  /** The host's list, asked again. */
  async refresh(): Promise<string | null> {
    const way = (this.listWay = this.client.way);
    this.listAsking++;
    let r: Reply;
    const n = ++this.listAsked;
    try { r = await this.client.call("chat.list", { changes: true }); } finally { this.listAsking--; }
    this.unlisted = !r.result;
    if (!r.result) return why(r);
    // (one asked for after this has answered already: this is older, and would take a chat made since out of the list)
    if (n < this.listGot) return null;
    this.listGot = n;
    this.chats = ((r.result as { chats?: ChatSummary[] }).chats ?? []);
    { const at = (r.result as { n?: unknown }).n; this.listAt = Number.isSafeInteger(at) ? (at as number) : null; }
    // (those that overtook it, on the same connection: another's may be of the host before it was started again)
    this.newer = this.newer.filter((x) => x.way === way);
    this.takeChanges();
    if (!this.listAsking) this.newer = [];
    const cm = (r.result as { claudeModels?: unknown }).claudeModels;
    if (Array.isArray(cm)) this.claudeModels = cm.filter((x): x is ClaudeModel => !!x && typeof x.id === "string" && typeof x.label === "string");
    const ms = (r.result as { modes?: Record<string, unknown> }).modes;
    this.modes = ms && typeof ms === "object" ? Object.fromEntries(Object.entries(ms).filter(([a, m]) => Object.hasOwn(AGENT_NAMES, a) && isModes(m))) : {};
    const at = r.result as { home?: unknown; work?: unknown; folder?: unknown };
    this.folder = typeof at.folder === "string" || at.folder === null ? at.folder : undefined;
    this.home = typeof at.home === "string" ? at.home : "";
    this.work = typeof at.work === "string" ? at.work : at.work === null ? null : "/";
    for (const k of this.convs.keys()) this.endCut(k);
    this.on.list?.();
    return null;
  }

  /** A conversation's thread, with everything the host has for it (fetched the first time, then kept current). */
  async open(conversation: string): Promise<Thread> {
    let c = this.convs.get(conversation);
    if (!c) {
      const title = this.chats.find((x) => x.id === conversation)?.title ?? "";
      c = { thread: newThread(conversation, title), last: 0, turnSeq: 0, loading: null };
      this.convs.set(conversation, c);
    }
    this.showDoubts(conversation);
    await this.catchUp(conversation);
    return c.thread;
  }

  /** One the list hasn't named yet (it isn't here): whether this host has it, and then it's here, from its end. */
  async find(conversation: string): Promise<boolean> {
    if (this.convs.has(conversation)) return true;
    const r = await this.client.call("chat.events", { conversation, after: 0, max: TAIL, bytes: FIRST_BYTES, end: true, waiting: true });
    if (!r.result || this.convs.has(conversation)) return this.convs.has(conversation);
    this.convs.set(conversation, { thread: newThread(conversation, ""), last: 0, turnSeq: 0, loading: null });
    this.showDoubts(conversation);
    await this.catchUp(conversation, r);
    return true;
  }

  /** A conversation as this browser kept it, shown before the host has answered; the host's own events come after it. */
  seed(conversation: string, k: KeptChat): Thread {
    let c = this.convs.get(conversation);
    if (!c) this.convs.set(conversation, (c = { thread: k.thread, last: k.last, turnSeq: k.turnSeq, loading: null, from: k.from, events: k.events, waiting: k.waiting }));
    this.showDoubts(conversation);
    return c.thread;
  }
  /** The same, for a conversation already shown, still empty: into its own thread. One the host has answered already takes
   *  only what the host doesn't have: the files the person opened beside it, and the tabs they closed. */
  adopt(conversation: string, k: KeptChat) {
    const c = this.convs.get(conversation);
    if (!c) return;
    if (c.last) {
      const t = c.thread, was = k.thread.artifacts, own = t.artifacts.filter((a) => !a.turn_id), at = new Map(was.map((a, i) => [a.id, i]));
      const files = was.filter((a) => !a.turn_id && !t.artifacts.some((x) => x.id === a.id) && !own.some((x) => x.location === a.location && !!x.path && x.path === a.path));
      t.artifacts = [...files, ...t.artifacts].sort((a, b) => (at.get(a.id) ?? was.length) - (at.get(b.id) ?? was.length));
      const shut = [k.thread.closed, t.closed].flatMap((x) => (Array.isArray(x) ? x : [])).filter((id) => !own.some((a) => a.id === id) || t.closed?.includes(id));
      if (shut.length) t.closed = [...new Set(shut)];
      return;
    }
    const mine = c.thread.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id));
    c.thread.entries = [...k.thread.entries, ...mine];
    // (a file opened beside it meanwhile stays)
    const files = c.thread.artifacts.filter((a) => !a.turn_id && !k.thread.artifacts.some((x) => x.id === a.id));
    c.thread.artifacts = [...k.thread.artifacts, ...files]; c.thread.closed = k.thread.closed; c.thread.applied_seq = k.thread.applied_seq; c.thread.asked = k.thread.asked;
    c.last = k.last; c.turnSeq = k.turnSeq; c.from = k.from; c.events = k.events; c.waiting = k.waiting;
  }
  /** What to keep of a conversation: null while a message in it hasn't reached the host. */
  kept(conversation: string): KeptChat | null {
    const c = this.convs.get(conversation);
    return !c || c.sending?.size ? null : { thread: c.thread, last: c.last, turnSeq: c.turnSeq, ...(c.events ? { from: c.from ?? 0, events: c.events, ...(c.from && c.waiting ? { waiting: c.waiting } : {}) } : {}) };
  }
  /** …of one too big for that: its end alone, as if no more were here. */
  keptEnd(conversation: string): KeptChat | null {
    const c = this.convs.get(conversation), l = c?.events;
    if (!l?.length || c!.sending?.size) return null;
    let i = l.length;
    for (let n = 0; i > 0 && (i === l.length || n < KEPT_END); i--) n += JSON.stringify(l[i - 1]).length;
    if (!i) return null;
    const h = new HostChats({ call: async () => ({}) }), n: Conv = { thread: { ...c!.thread, entries: [], artifacts: [...c!.thread.artifacts] }, last: 0, turnSeq: 0, loading: null };
    h.chats = this.chats;
    // (what waits there goes with it)
    const waits = new Set(c!.thread.entries.flatMap((x) => (x.kind === "user" && (x.mode === "queued" || x.receipt === "queued") ? [x.id] : [])));
    n.waiting = [...(c!.waiting ?? []), ...l.slice(0, i)].filter((e) => (e.method === "chat.message" || e.method === "chat.receipt") && waits.has(e.params.id as string));
    h.partly(n, l[i].seq - 1, l.slice(i));
    return { thread: n.thread, last: n.last, turnSeq: n.turnSeq, from: n.from, events: n.events, waiting: n.waiting };
  }
  /** The last event in a conversation opened here (0: none yet). */
  lastOf(conversation: string): number { return this.convs.get(conversation)?.last ?? 0; }
  /** The person's messages on their way to it. */
  sending(conversation: string): UserEntry[] {
    const c = this.convs.get(conversation);
    return c?.sending?.size ? c.thread.entries.filter((x): x is UserEntry => x.kind === "user" && c.sending!.has(x.id)) : [];
  }
  /** The event before the first that's here of it (0: it's here from its beginning), and what's here, if that isn't all. */
  part(conversation: string): { from: number; events: readonly LogEvent[]; files: boolean } | null { const c = this.convs.get(conversation); return c?.from ? { from: c.from, events: c.events!, files: !!c.files } : null; }
  /** …and its events, all of what's here of it. */
  eventsOf(conversation: string): { from: number; events: readonly LogEvent[] } | null { const c = this.convs.get(conversation); return c?.events?.length ? { from: c.from ?? 0, events: c.events } : null; }
  /** One is let go: it was removed on the host. */
  close(conversation: string) { this.convs.delete(conversation); this.looks.delete(conversation); for (const p of this.of(conversation)) this.forget(p); }
  /** The conversations opened here. */
  opened(): string[] { return [...this.convs.keys()]; }
  thread(conversation: string): Thread | undefined { return this.convs.get(conversation)?.thread; }
  /** Why the conversation's history couldn't all be read, if it couldn't. */
  problem(conversation: string): string | undefined { return this.convs.get(conversation)?.problem; }
  /** The questions of the conversation's agent that wait for the person, in short, in the order asked. */
  waiting(conversation: string): ShortQuestion[] { const c = this.chats.find((x) => x.id === conversation); return c ? questionsOf(c) : []; }
  /** …and whole. */
  async questions(conversation: string): Promise<Question[] | { failed: string }> {
    const r = await this.client.call("chat.questions", { conversation }), qs = (r.result as { questions?: unknown } | undefined)?.questions;
    return Array.isArray(qs) ? qs.filter(isQuestion) : { failed: why(r) };
  }
  /** The person's answer to one question; `id`: the answer's own, the same again to send it again harmlessly. "closed":
   *  it was answered or dismissed meanwhile (elsewhere, or the agent took it back), and nothing was sent. `unsure`: it went,
   *  and got no answer, so the host may have it. */
  async answer(conversation: string, question: string, text: string, id: string, context?: OpenBeside): Promise<{ state: string } | { failed: string; unsure?: true }> {
    const place = this.place(conversation);
    let r: Reply;
    try {
      const no = await this.unsettled(conversation, place);
      if (no !== null) return { failed: no };
      place.early = false;
      r = await this.change(conversation, "chat.answer", { question, id, text, ...(context ? { context } : {}) }, { of: place, till: "known" });
    } finally { this.order.over(place); }
    const state = (r.result as { state?: string } | undefined)?.state;
    return state ? { state } : { failed: why(r), ...noAnswer(r) };
  }
  /** A question closed without an answer: the agent hears it with its next message. null: it is. */
  async dismiss(conversation: string, question: string): Promise<{ failed: string; unsure?: true } | null> { const r = await this.change(conversation, "chat.dismiss", { question }); return r.result ? null : { failed: why(r), ...noAnswer(r) }; }

  /** What the conversation's agent waits to be allowed, whole, in the order asked. */
  async approvals(conversation: string): Promise<Approval[] | { failed: string }> {
    const r = await this.client.call("chat.approvals", { conversation }), l = (r.result as { approvals?: unknown } | undefined)?.approvals;
    return Array.isArray(l) ? l.filter(isApproval) : { failed: why(r) };
  }
  /** The person's answer to one; done: false when it no longer waits, and nothing was allowed. */
  async decide(conversation: string, approval: string, answer: "once" | "chat" | "no"): Promise<{ done: boolean } | { failed: string }> {
    const r = await this.change(conversation, "chat.approve", { approval, answer });
    return r.result ? { done: (r.result as { done?: unknown }).done === true } : { failed: why(r) };
  }

  /** What the conversation's agent asked, on a host whose questions have no ids: until the person's next message. */
  asking(conversation: string): string | undefined {
    if (this.waiting(conversation).length) return undefined;
    return this.convs.get(conversation)?.asking ?? this.chats.find((x) => x.id === conversation)?.asking;
  }

  /** Everything after the last event applied (again after a dropped connection: call it for each open conversation). Of
   *  one that isn't here, or is far behind, only its end: what's before that comes with earlier(), as the person goes
   *  there. `got`: the host's answer to its first question, where that's here already. */
  catchUp(conversation: string, got?: Reply): Promise<void> {
    const c = this.convs.get(conversation);
    if (!c) return Promise.resolve();
    if (c.loading) return c.loading;
    c.loading = (async () => {
      // (with its answer here already it would be over before `loading` is set)
      if (got) await null;
      let whole = false;
      try {
        // (`on`: what's here is read on, each page after the last)
        let forward = false, max = EVENTS_PAGE, end = true, has = this.chats.find((x) => x.id === conversation)?.last ?? 0;
        do {
          c.again = false;
          for (;;) {
            // (a host from before `end` gives as many events, however big: the last ones too, as the list says how many it has)
            // (…what a copy here doesn't say, which messages wait before it, only a question for the end is told)
            const tail = this.brief ? BRIEF.tail : TAIL, news = has - c.last, on = c.last > 0 && news <= (this.brief === false ? TAIL : FAR) && (forward || !(c.from && !c.waiting && news <= tail)), after = end && !on ? Math.max(c.last, has - tail) : c.last;
            const r = got ?? await this.client.call("chat.events", { conversation, after, brief: true, ...(end && !on ? { max: this.brief && max === EVENTS_PAGE ? tail : Math.min(max, tail), bytes: !this.brief ? FIRST_BYTES : c.last > 0 && news <= tail ? PAGE_BYTES : BRIEF.bytes, end: true, ...(after > c.last || !c.last || (c.from && !c.waiting) ? { waiting: true } : {}) } : { max: this.brief && max === EVENTS_PAGE ? 2000 : max, ...(on ? { bytes: PAGE_BYTES } : {}) }) });
            got = undefined;
            const res = r.result as { events?: unknown[]; last?: number; waiting?: unknown; brief?: unknown } | undefined;
            if (res) this.brief = res.brief === true;
            whole = false;
            if (!res) {
              // (a reply too big for the connection: smaller pages, down to one event; anything else is said)
              if (r.error?.code === INTERNAL && max > 1) { max = Math.max(1, Math.floor(max / 8)); continue; }
              c.problem = `Not all of this chat could be read: ${why(r)}`;
              break;
            }
            c.problem = undefined;
            // (the host's record is shorter than what's here: it isn't the one this was read from. Read again whole)
            if (typeof res.last === "number" && res.last < c.last) {
              c.last = 0; c.turnSeq = 0; c.from = 0; delete c.events; delete c.files; delete c.waiting;
              c.thread.entries.splice(0, c.thread.entries.length, ...c.thread.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id)));
              c.thread.artifacts.splice(0, c.thread.artifacts.length, ...c.thread.artifacts.filter((a) => !a.turn_id)); // (the files the person opened beside it stay)
              c.thread.applied_seq = 0; delete c.thread.asked;
              continue;
            }
            const events = (res.events ?? []).filter(isEvent);
            // (…which this browser's list may not say, or not yet: asked again, now that the answer has)
            if (end && !on && events.length && events.at(-1)!.seq < (res.last ?? 0) && res.last! - tail > after) { has = res.last!; continue; }
            has = Math.max(has, res.last ?? 0);
            const had = c.last, waiting = Array.isArray(res.waiting) ? res.waiting.filter(isEvent) : undefined;
            if (events.length && events[0].seq > c.last + 1) {
              // (what became of a message in doubt has to be known: all that came is read, unless its end says that)
              const its = new Set(events.map((e) => (e.method === "chat.message" ? e.params.id : "")));
              if (this.of(conversation).some((p) => (p.doubt || p.taken) && !its.has(p.id) && !this.logged(p))) { end = false; continue; }
              // (more than a page since: all of it is read on, so that nothing here goes)
              if (c.last && !forward && news <= (this.brief ? FAR : TAIL)) {
                forward = true;
                if (waiting && c.from && !c.waiting) { c.waiting = waiting; if (waiting.length && c.events) this.partly(c, c.from, c.events); }
                continue;
              }
              if (c.last) this.on.behind?.(conversation);
              c.waiting = waiting;
              this.partly(c, events[0].seq - 1, events, true);
            } else {
              for (const e of events) if (e.seq === c.last + 1) this.next1(c, e);
              // (what waited before what's here, for a copy that didn't say, or a part read elsewhere)
              if (waiting && c.from && !c.waiting) { c.waiting = waiting; if (waiting.length && c.events) this.partly(c, c.from, c.events); }
            }
            // (a page may be short of max when its events are big (the host keeps a page to a few MiB): ask again
            //  until the host's last is reached, or a page brings nothing new)
            if ((res.last ?? 0) <= c.last || c.last === had) { whole = (res.last ?? 0) <= c.last; break; }
          }
        } while (c.again);
      } finally { c.loading = null; }
      this.endCut(conversation);
      this.on.change?.(conversation);
      this.settle(conversation, whole);
      if (whole && c.from && !c.files) void this.listFiles(c);
      if (whole && c.from && !c.waiting) void this.findWaiting(c);
    })();
    return c.loading;
  }
  /** The next event of one. */
  private next1(c: Conv, e: LogEvent) { if (!c.last && !c.from) c.events ??= []; this.ingest(c, e); c.events?.push(e); }
  /** Only a part of one is here: these events, after `from`. What the page has beside them stays: a message on its way, the
   *  files, which of them are closed. What waited before them (c.waiting) comes after the turn it waited for. */
  private partly(c: Conv, from: number, events: LogEvent[], news = false) {
    const t = c.thread, was = new Map(t.artifacts.map((a) => [a.id, a])), h = new HostChats({ call: async () => ({}) });
    const n: Conv = { thread: newThread(t.id, t.title), last: from, turnSeq: 0, loading: null, from };
    h.chats = this.chats;
    const begun = begunIn(events), first = events.findIndex((e) => e.method === "turn.event"), cut = first >= 0 && !begun.has(events[first].params.turn_id) ? first + 1 : 0;
    const waiting = (c.waiting ?? []).filter((e) => e.seq <= from);
    if (from && c.waiting) c.waiting = waiting; else delete c.waiting;
    const waited = () => { const last = n.last; for (const e of waiting) h.ingest(n, e); n.last = last; };
    for (const [i, e] of events.entries()) { if (i === cut) waited(); const m = from ? cutOff(n.thread, e) : null; if (m) h.ingest(n, m); h.ingest(n, e); }
    if (cut === events.length) waited();
    const have = new Set(n.thread.entries.map((x) => (x.kind === "user" ? x.id : "")));
    for (const x of n.thread.entries) if (x.kind === "turn" && x.finished && !begun.has(x.turn_id)) x.started = x.finished;
    t.entries = [...n.thread.entries, ...t.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id) && !have.has(x.id))];
    for (const id of have) c.sending?.delete(id);
    // (one written again since: put in its place anew, as apply does)
    if (news) for (const a of n.thread.artifacts) { const x = was.get(a.id); if (x) { if (a.id.startsWith("host:")) delete x.location; Object.assign(x, a); } }
    t.artifacts = [...n.thread.artifacts.filter((a) => !was.has(a.id)), ...t.artifacts];
    t.applied_seq = n.thread.applied_seq;
    if (n.thread.asked) t.asked = { ...t.asked, ...n.thread.asked };
    c.asking = n.asking; c.turnSeq = n.turnSeq; c.last = n.last; c.from = from;
    c.events = events;
    if (n.turnOf) c.turnOf = new Map([...(c.turnOf ?? []), ...n.turnOf]);
    if (news || !from) delete c.files;
  }
  /** More of one, before what's here: about `bytes` of it. Null: it came (or there's none); else why not. `put`: does what
   *  puts it there (the page keeps what it shows in its place). */
  earlier(conversation: string, put = (f: () => void) => f(), bytes = MORE_BYTES): Promise<string | null> {
    const c = this.convs.get(conversation);
    if (!c?.from) return Promise.resolve(null);
    return (c.up ??= (async () => {
      const r = await this.before(c, c.from!, bytes);
      if (typeof r === "string") return r;
      // (begun anew meanwhile, or here: not these)
      if (c.from === r.to && this.convs.get(conversation) === c) put(() => { this.partly(c, r.from, [...r.events, ...c.events!]); this.endCut(conversation); });
      return null;
    })().finally(() => { c.up = undefined; }));
  }
  /** All of one: what's before is read a piece after the other, and put there at once. */
  async whole(conversation: string, put = (f: () => void) => f()): Promise<string | null> {
    await this.catchUp(conversation);
    const c = this.convs.get(conversation);
    if (!c?.from) return c?.problem ?? null;
    await c.up;
    const parts: LogEvent[][] = [], start = c.from;
    let from = start, bytes = MORE_BYTES, no: string | null = null;
    while (from && c.from && c.from <= start) {
      const t0 = performance.now(), r = await this.before(c, from, bytes);
      if (typeof r === "string") { no = r; break; }
      parts.unshift(r.events); from = r.from;
      bytes = nextPiece(bytes, performance.now() - t0);
    }
    await c.up;
    if (parts.length && c.from && c.from <= start && from < c.from && this.convs.get(conversation) === c) put(() => { this.partly(c, from, [...parts.flat().filter((e) => e.seq <= c.from!), ...c.events!]); this.endCut(conversation); this.on.change?.(conversation, true); });
    return no;
  }
  /** The messages that wait, where the host only says how many (one from before it gave them with a chat's end): read back
   *  till they're here. */
  private async findWaiting(c: Conv) {
    const id = c.thread.id, here = () => { const its = new Map<unknown, unknown>(); for (const e of c.events ?? []) if (e.method === "chat.receipt") its.set(e.params.id, e.params.state); return [...its.values()].filter((x) => x === "queued").length; };
    for (let n = MORE_BYTES; c.from && !c.waiting && this.convs.get(id) === c && here() < ((this.chats.find((x) => x.id === id) as { queued?: number } | undefined)?.queued ?? 0); n = Math.min(2 * n, ALL_BYTES)) if (await this.earlier(id, this.on.put?.(id), n)) return;
  }
  /** An event whole, whose tool's input or output was left out: put in its place where the chat has it. Or why not. */
  async fill(conversation: string, seq: number): Promise<LogEvent | string> {
    const r = await this.client.call("chat.body", { conversation, seq }), e = (r.result as { event?: unknown } | undefined)?.event;
    if (!isEvent(e) || e.seq !== seq || e.params.conversation !== conversation) return r.result ? "it isn't there any more" : why(r);
    const c = this.convs.get(conversation);
    if (c) {
      const i = c.events?.findIndex((x) => x.seq === seq) ?? -1;
      if (i >= 0) c.events![i] = e;
      fillIn(c.thread, e);
      this.on.filled?.(conversation);
    }
    return e;
  }
  private before(c: Conv, to: number, bytes: number) { return eventsUpTo((m, p) => this.client.call(m, p), c.thread.id, to, bytes); }
  /** Its agent's files, where only its end is here. (An older host doesn't say them: those of what's read.) */
  private async listFiles(c: Conv) {
    const r = await this.client.call("chat.files", { conversation: c.thread.id }), l = (r.result as { files?: unknown } | undefined)?.files;
    if (!Array.isArray(l) || !c.from) return;
    c.files = l.filter(isEvent);
    const t = foldEvents(c.thread.id, "", "claude", c.files, true), had = new Set(c.thread.artifacts.map((a) => a.id)), more = t.artifacts.filter((a) => !had.has(a.id));
    if (!more.length) return;
    c.thread.artifacts = [...more, ...c.thread.artifacts];
    this.on.change?.(c.thread.id, true);
  }
  /** A part of one that reaches its end, read elsewhere on the page (host-past.ts): it's here from there on. */
  reached(conversation: string, from: number, events: LogEvent[]) {
    const c = this.convs.get(conversation), to = events.at(-1)?.seq ?? 0;
    if (!c || c.loading || to < c.last) return;
    if (c.last > from && (c.from ?? 0) <= from) { for (const e of events) if (e.seq === c.last + 1) this.next1(c, e); }
    else { delete c.waiting; this.partly(c, from, [...events]); }
    this.endCut(conversation);
    this.on.change?.(conversation);
    this.settle(conversation, false);
    // (what waits from before that, its host says)
    if (c.from && !c.waiting) void this.catchUp(conversation);
  }
  /** The conversations whose events the host is asked for as they come, on this connection: the one shown, and those with
   *  a message whose fate isn't known. (An older host tells them all.) */
  follow(shown: string | null) {
    const l = [...new Set([...(shown ? [shown] : []), ...[...this.sent.values()].map((p) => p.conversation)])].sort().slice(0, 200), way = this.client.way, was = this.follows;
    this.follows = new Set(l);
    if (was && way === this.followed && was.size === l.length && l.every((x) => was.has(x))) return;
    this.followed = way;
    void this.client.call("chat.follow", { conversations: l });
  }
  /** the connection that was said on; null: none */
  private followed: unknown = null;
  private follows: Set<string> | null = null;

  /** After the connection comes back: what was taken back is said first of all, then the list, and each open conversation's
   *  events since; and those with a message in doubt, open or not. */
  async resume() {
    this.looks.clear();
    for (const p of this.sent.values()) { p.refused = false; p.looks = 0; }
    // (one that isn't shown is read on once it is)
    await this.look([...this.sent.values()], [...this.convs.keys()].filter((k) => !this.follows || this.follows.has(k)));
  }
  /** After the host answers again on the same connection, a call having got no answer: what isn't sure is looked into, as
   *  above, and what wasn't read is read; not over and over, where the host is only slow: each message, each chat and the
   *  list have their own few looks. What's being read already is left to it. */
  async recheck() {
    const look = async (k: string, read: () => Promise<boolean>) => {
      const n = this.looks.get(k) ?? 0;
      if (n >= LOOKS_MAX || this.looking.has(k)) return;
      this.looks.set(k, n + 1); this.looking.add(k);
      try { if (await read()) this.looks.delete(k); } finally { this.looking.delete(k); }
    };
    await Promise.all([
      this.lookInto(),
      this.unlisted ? look(LIST, async () => (await this.refresh()) === null) : null,
      ...[...this.convs].map(([k, c]) => (c.loading ? c.loading : c.problem ? look(k, async () => { await this.catchUp(k); return !c.problem; }) : null)),
    ]);
  }
  /** (the looks so far, by chat; those of a message are its own) */
  private looks = new Map<string, number>();
  private looking = new Set<string>();
  /** the list was asked for last without an answer */
  private unlisted = false;
  /** The messages that aren't sure, looked into: one look at a time, and once more if the host answered again meanwhile. */
  private async lookInto() {
    this.anew = true;
    if (this.into) return;
    this.into = true;
    try {
      while (this.anew) {
        this.anew = false;
        const l = [...this.sent.values()].filter((p) => (p.taken || p.doubt) && (p.looks ?? 0) < LOOKS_MAX);
        if (!l.length) return;
        for (const p of l) p.looks = (p.looks ?? 0) + 1;
        await this.look(l);
      }
    } finally { this.into = false; }
  }
  /** what was taken back is said, on this connection: then a chat can be read */
  said: Promise<unknown> = Promise.resolve();
  private into = false;
  private anew = false;
  /** What was taken back among these is said; then the list and these chats are read, and those of the ones in doubt. */
  private async look(l: Sent[], chats: string[] = []) {
    this.hear();
    await (this.said = Promise.all(l.filter((p) => p.taken).map((p) => this.say(p))));
    const doubts = () => l.filter((p) => p.at !== undefined && this.sent.get(p.id) === p).map((p) => p.conversation);
    // (a list that doesn't come holds up no chat that's open here; nor does it go before the one being opened)
    const soon = () => new Promise<void>((r) => setTimeout(r, 0));
    const now = new Set([...chats, ...doubts().filter((k) => this.convs.has(k))]);
    await Promise.all([...[...now].map((k) => this.open(k)), soon().then(() => this.refresh()).then(() => Promise.all([...new Set(doubts())].filter((k) => !now.has(k) && this.chats.some((c) => c.id === k)).map((k) => this.open(k))))]);
  }

  /** A new conversation. `key`: the same one again gives the one it made, when the answer was lost on the way. */
  async create(agent: AgentKind, title = "", key?: string): Promise<{ id: string; agent: AgentKind; title: string } | { failed: string }> {
    const r = await this.client.call("chat.create", { agent, title, ...(key ? { key } : {}) });
    const c = (r.result as { conversation?: { id?: string; agent?: AgentKind; title?: string } } | undefined)?.conversation;
    if (!c?.id) return { failed: why(r) };
    await this.refresh();
    return { id: c.id, agent: c.agent ?? agent, title: c.title ?? title };
  }

  /** Send the person's message: it starts a turn, is steered into the running one (steer, when the agent takes it),
   *  or waits for the next. `id`: the message's own id, to send the same message again harmlessly. `turn`: the one it's to
   *  be steered into (default: the one running); it goes into no other, and starts none. `context`: what's open beside the
   *  chat, for its agent. */
  async send(conversation: string, text: string, o: { steer?: boolean; turn?: string; id?: string; mark?: number; place?: Place; context?: OpenBeside } = {}): Promise<SendOutcome> {
    // (one that goes again keeps its place: those made after it wait for it, and it for no choice made since)
    const again = o.id === undefined ? undefined : this.sent.get(o.id)?.place, place = again ?? o.place ?? this.place(conversation);
    if (o.place && o.place !== place) this.order.over(o.place);
    const not = (failed: string, id: string) => { this.notSent(place); return { failed, id }; };
    const no = again ? null : await this.unsettled(conversation, place);
    if (no !== null) return not(no, o.id ?? this.idFor(conversation, text));
    const id = o.id ?? this.idFor(conversation, text), had = this.sent.get(id), t = this.convs.get(conversation)?.thread;
    const runs = this.turnIn(conversation), turn = o.steer ? o.turn ?? runs : undefined;
    let p = had;
    if (!p || p.at === undefined) {
      if (t && turn !== runs && o.steer) return not(TURN_OVER, id);
      const full = this.full(text);
      if (full) return not(full, id);
      if (p) this.forget(p);
      this.sent.set(id, (p = { conversation, id, text, at: Date.now(), ...(o.steer && (turn || !t) ? { steer: true as const } : {}), ...(turn ? { turn } : {}), ...(o.mark === undefined ? {} : { mark: o.mark }), ...(o.context ? { context: o.context } : {}) }));
    }
    // (shown at once; its own event from the host then says where it goes)
    if (this.show(p)) this.on.change?.(conversation);
    const held0 = p.held;
    p.going = true;
    p.place = place; p.n = place.n;
    // (…but looks anew at who is before it)
    if (again) place.after = this.order.earlier(place);
    place.way = undefined; place.lost = place.early = false;
    // (guidance whose turn is over is refused, most likely: what was written after it doesn't go before that's known)
    place.asks = () => !!p.refused || this.over(p);
    let held = "";
    const wait = this.order.turn(place, "ready");
    if (wait) {
      if (!(await wait)) held = "the message before it has no answer yet";
      // (taken back while it waited, or the host had it after all)
      if (this.sent.get(id) !== p || p.at === undefined) { p.going = false; return { state: this.entry(p) ? "sent" : "withdrawn", id }; }
    }
    // (nor does it go without one before it that was given back meanwhile)
    const without = !held && place.after.some((x) => x.gave);
    if (without) held = "the message before it wasn't sent";
    place.after = [];
    // (its turn ended while it waited: as if the host had said so)
    const late = !held && !!wait && !!p.turn && !!this.convs.get(conversation)?.thread && this.over(p);
    // (one that waited: from now on, and not while those before it are on their way, it's like any other that is sent, and
    //  what was written after it says nothing of it)
    if (!held && held0 !== undefined) { delete p.held; delete p.passed; p.refused = false; p.at = Date.now(); const e = this.entry(p); if (e?.waits) { delete e.waits; this.on.change?.(conversation); } }
    if (!held && !late) this.order.gone(place);
    const r: Reply = held ? { closed: { code: 1006, reason: held }, unsent: true }
      : late ? { error: { code: 0, message: TURN_OVER } }
      : await this.client.call("chat.send", { conversation, id, text, ...(o.steer ? { steer: true } : {}), ...(p.turn ? { turn: p.turn } : {}), ...(p.context ? { context: p.context } : {}) });
    p.going = false;
    if (!p.doubt && (r.error || r.unsent)) place.gave = true;
    // (whether it's there isn't known: those after it wait till the host's log has been read)
    if (!(r.result as { state?: string } | undefined)?.state && (p.doubt || !(r.error || r.unsent))) this.order.missed(place); else this.settled(p);
    const state = (r.result as { state?: string } | undefined)?.state;
    // (settled meanwhile: its event came, though its answer may not have; or it was taken back elsewhere)
    if (this.sent.get(id) !== p) this.goOn(conversation);
    if (this.sent.get(id) !== p) return this.entry(p) ? { state: state ?? "sent", id }
      // (or its conversation is gone, and the host says so)
      : r.error || r.unsent ? { failed: why(r), id } : { state: "withdrawn", id };
    // (taken back here meanwhile: what the host says to that counts)
    if (p.at === undefined) { this.goOn(conversation); return { state: "withdrawn", id }; }
    if (state === "withdrawn") {
      this.forget(p, "back");
      this.unshow(p);
      // (these are words from the box, whose first sending was taken back elsewhere: a message of their own)
      if (had && had !== p) return this.send(conversation, text, { steer: o.steer, turn: o.turn, mark: o.mark, context: p.context });
      // (it was all that those written after it waited for)
      this.goOn(conversation);
      return { state, id };
    }
    if (state) {
      this.landed(p);
      this.goOn(conversation);
      const e = this.entry(p);
      if (e?.doubt) { delete e.doubt; this.on.change?.(conversation); }
      return { state, id };
    }
    // (one that waited and never left waits on; refused, its words are the person's again, and they're told)
    if (held0 !== undefined && !p.doubt && r.unsent) { this.settled(p); this.holds(p, held0); return { unsure: held || why(r), id }; }
    if (held0 !== undefined && !p.doubt && r.error) { this.giveBack(p); return { unsure: why(r), id, refused: true }; }
    // (refused, or it never left: not sent, for certain. Its id is kept for the same words sent again)
    if (!p.doubt && (r.error || r.unsent)) {
      delete p.at;
      this.trim((x) => x.at === undefined && !x.taken);
      this.unshow(p);
      return { failed: held || why(r), id };
    }
    // (it went, or may have, now or before: it stays in sight, in doubt, until the host has said)
    if (!r.unsent) p.doubt = true;
    const e = this.entry(p);
    if (e && !e.doubt) { e.doubt = true; this.on.change?.(conversation); }
    // (it was to go again and didn't: decided anew, and without the one before it, it's the person's)
    if (held) { p.refused ||= without; void this.catchUp(conversation); }
    if (!r.error) return { unsure: why(r), id };
    // (too late there, on a busy host say, isn't its no: it goes again as one without an answer does)
    if (r.error.code === LATE && (p.late = (p.late ?? 0) + 1) < LATE_MAX) { void this.catchUp(conversation); return { unsure: why(r), id }; }
    // (refused now, which says nothing of the time before: its log does)
    p.refused = true;
    void this.catchUp(conversation);
    return { unsure: why(r), id, refused: true };
  }
  /** Its messages, in the order the person sent them. */
  private of(conversation: string): Sent[] { return [...this.sent.values()].filter((p) => p.conversation === conversation).sort((a, b) => (a.n ?? 0) - (b.n ?? 0)); }
  private forget(p: Sent, how?: Fate) { this.sent.delete(p.id); this.settled(p); if (how) this.on.shared?.share(p, how); }
  /** Of some that would otherwise only add up, the latest are kept. */
  private trim(which: (p: Sent) => unknown) { for (const p of [...this.sent.values()].filter(which).slice(0, -UNSURE_MAX)) this.forget(p); }
  /** Why no other message can be sent now, if it can't. */
  private full(text: string): string | null {
    const l = [...this.sent.values()].filter((p) => p.at !== undefined);
    return l.length >= UNSURE_MAX || l.reduce((n, p) => n + p.text.length, text.length) > UNSURE_CHARS ? `${l.length} messages to this host have no answer yet` : null;
  }
  /** The turn that runs in a conversation, as far as it's read here. */
  turnIn(conversation: string): string | undefined { const t = this.convs.get(conversation)?.thread; return t && runningTurn(t, "agent")?.turn_id; }
  /** Guidance whose turn isn't the one that runs: it's for no other. */
  private over(p: Sent): boolean { return !!p.steer && (!p.turn || p.turn !== this.turnIn(p.conversation)); }
  private entry(p: Sent): UserEntry | undefined { return this.convs.get(p.conversation)?.thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === p.id); }
  /** The first of the person's messages in a conversation that its host took and that stands, as far as it's read here. */
  firstOf(conversation: string): UserEntry | undefined {
    const c = this.convs.get(conversation);
    return c?.from ? undefined : c?.thread.entries.find((x): x is UserEntry => x.kind === "user" && x.mode !== "note" && x.receipt !== "rejected" && !x.answers && !c.sending?.has(x.id));
  }
  /** Whether the host's log, as far as it's read here, has it. */
  private logged(p: Sent): boolean { return !!this.entry(p) && !this.convs.get(p.conversation)!.sending?.has(p.id); }
  /** In its conversation, if that's open and it isn't there. */
  private show(p: Sent): boolean {
    const c = this.convs.get(p.conversation);
    if (!c || p.at === undefined || this.entry(p)) return false;
    c.thread.entries.push({ kind: "user", id: p.id, text: p.text, mode: p.steer && !this.over(p) ? "steer" : "sent", time: p.at, ...(p.held !== undefined ? { waits: true as const } : p.doubt ? { doubt: true as const } : {}) });
    (c.sending ??= new Set()).add(p.id);
    this.waitLast(c);
    return true;
  }
  /** What waits for its host is under all that was said, whenever it was written: it's yet to be. */
  private waitLast(c: Conv) {
    if (!c.sending?.size) return;
    const waits = (x: Thread["entries"][number]) => x.kind === "user" && !!x.waits, l = c.thread.entries, i = l.findIndex(waits);
    if (i >= 0 && l.slice(i).some((x) => !waits(x))) c.thread.entries = [...l.filter((x) => !waits(x)), ...l.filter(waits)];
  }
  /** …and no longer (if the host has it after all, its event brings it back). */
  private unshow(p: Sent) {
    const c = this.convs.get(p.conversation);
    if (c?.sending?.delete(p.id)) { c.thread.entries = c.thread.entries.filter((x) => !(x.kind === "user" && x.id === p.id)); this.on.change?.(p.conversation); }
  }
  /** The sends in doubt that aren't shown yet (the conversation was opened after them, or the page was loaded again). */
  private showDoubts(conversation: string) { for (const p of this.of(conversation)) this.show(p); }

  /** What is to be done about a message. `read`: the host's log has just been read to its end. */
  private next(p: Sent, read: boolean): "there" | "tell" | "again" | "back" | "wait" | "asks" {
    // (one taken back that came all the same, waiting behind a turn perhaps: the host is told at once)
    if (this.logged(p)) return p.taken ? "tell" : "there";
    if (p.held !== undefined) return p.at === undefined || p.going || p.giving || p.there || !read ? "wait" : this.overDay(p) ? "asks" : "again";
    // (the host could still get it from a frozen connection, if it takes what comes late)
    if (p.at === undefined || p.going || p.giving || p.there || !read || !this.client.dated) return "wait";
    return p.refused || p.passed || Date.now() - p.at >= RESEND_MS || this.over(p) ? "back" : "again";
  }
  /** …for each of a conversation, in the order they were sent, and done. */
  private settle(conversation: string, read: boolean) {
    if (read) this.hear();
    // (those that are there first: what was sent before one of them no longer goes by itself)
    for (const p of this.of(conversation)) if (this.next(p, read) === "there") this.landed(p);
    let back = false, asks = false, going = this.of(conversation).some((p) => p.going);
    for (const p of this.of(conversation)) {
      const x = this.next(p, read);
      // (one that waited goes once those before it are answered: till then it can be taken back. See goOn)
      if (p.held !== undefined && x === "again" && going) continue;
      going ||= x === "again";
      if (x === "tell") void this.say(p);
      // (one after a message that was given back doesn't go without it)
      // (one that waited too long asks; those that waited after it don't go before it)
      else if (x === "asks" || (asks && p.held !== undefined)) { if (!asks) this.on.change?.(conversation); asks = true; }
      else if (x === "back" || (x === "again" && back)) { back = true; this.giveBack(p); }
      else if (x === "again") void this.sendAgain(conversation, p.id);
      // (nothing more will be known by itself: those after it don't wait for that)
      else if (read && !p.going && !p.giving) this.settled(p);
    }
  }
  /** Its words are the person's again: on one page only, the first to ask (in the order they were sent). */
  private giveBack(p: Sent) {
    const give = () => { if (p.place) p.place.gave = true; this.take(p); this.on.unsent?.(p.conversation, p.text); void this.say(p); };
    if (!this.on.shared) return give();
    p.giving = true;
    this.given = this.given.then(async () => {
      const how = await this.on.shared!.claim(p.id).catch(() => undefined);
      p.giving = false;
      if (this.sent.get(p.id) !== p || p.at === undefined) return;
      if (this.logged(p)) this.landed(p); else if (how) this.elsewhere(p.id, how); else give();
    });
  }
  private given: Promise<void> = Promise.resolve();
  /** What became of one on another page of this browser: so it is here, and nothing is said of it nor put in a box. */
  elsewhere(id: string, how: Fate) {
    const p = this.sent.get(id);
    if (!p) return;
    if (how === "back") { this.unshow(p); this.forget(p); }
    // (its event comes, or came: until then it stays in sight, and isn't sent)
    else if (how === "there") { if (p.at !== undefined && !p.there) { p.there = true; this.settled(p); if (this.client.dated) void this.catchUp(p.conversation); } }
    else if (!p.taken) { delete p.at; p.doubt = false; p.taken = p.theirs = true; this.settled(p); this.unshow(p); if (this.client.dated) void this.say(p); }
  }
  /** …of each, as the browser's record has it now. (One taken back here that isn't in it, for two pages wrote at once, is
   *  written again.) */
  hear() {
    if (!this.on.shared || !this.sent.size) return;
    const all = this.on.shared.fates();
    for (const p of [...this.sent.values()]) { const how = all.get(p.id); if (how) this.elsewhere(p.id, how); else if (p.taken) this.on.shared.share(p, "taken"); }
  }
  /** The host has it. */
  private landed(p: Sent) {
    if (p.at !== undefined) for (const x of this.of(p.conversation)) { if (x === p) break; if (x.at !== undefined) x.passed = true; }
    this.forget(p, "there");
    if (p.at === undefined) this.on.landed?.(p.conversation, p.text);
  }
  /** One in doubt, sent once more, with its own id. (Guidance whose turn is over isn't: it's given back once the host's log
   *  says that this one never came.) */
  async sendAgain(conversation: string, id: string): Promise<SendOutcome | null> {
    const p = this.sent.get(id);
    this.hear();
    if (p?.at === undefined || p.going || p.there || this.sent.get(id) !== p) return null;
    if (this.over(p)) { p.refused = true; void this.catchUp(conversation); return { unsure: TURN_OVER, id, refused: true }; }
    return this.send(conversation, p.text, { id, steer: p.steer, turn: p.turn });
  }
  /** The person takes back a message in doubt: its words are theirs at once (on.back), and the host is told. */
  async takeBack(conversation: string, id: string): Promise<{ was: Told; text: string } | null> {
    const p = this.sent.get(id);
    if (p?.at === undefined || p.giving) return null;
    // (one that never went: nothing to tell the host)
    const never = p.held !== undefined;
    if (this.on.shared) p.giving = true; // (it doesn't go again meanwhile)
    const how = await this.on.shared?.claim(id, true).catch(() => undefined);
    // (that it isn't to be sent is stored first. No room even for that: it stays in its chat, which says so, and it isn't
    //  sent from here meanwhile)
    while (!how && this.sent.get(id) === p && p.at !== undefined && this.on.shared?.note?.(p, !never) === false) await new Promise((r) => setTimeout(r, 2000));
    p.giving = false;
    if (this.sent.get(id) !== p || p.at === undefined) return null;
    // (its host has it, as another page knows: too late, and it stays in the chat)
    if (how) { this.elsewhere(id, how); return how === "there" ? { was: await this.began(p), text: p.text } : null; }
    if (never) { this.settled(p); delete p.at; this.unshow(p); this.on.back?.(conversation, p.text, p.mark); this.forget(p, "back"); this.goOn(conversation); return null; }
    this.take(p);
    const was = await this.tell(p);
    if (was === "old") this.toldOld(p);
    return { was, text: p.text };
  }
  /** …and one its host has, that waits there: the words are in the box first, so they're somewhere whatever the host says. */
  async takeWaiting(conversation: string, id: string): Promise<{ was: Told; text: string } | null> {
    const e = this.convs.get(conversation)?.thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === id);
    if (e?.mode !== "queued" || this.sent.has(id)) return null;
    const p: Sent = { conversation, id, text: e.text };
    this.sent.set(id, p);
    this.take(p);
    const was = await this.tell(p);
    // (as `next` has it for one that came all the same: told again, once it answers)
    return { was, text: p.text };
  }
  private take(p: Sent) { this.settled(p); delete p.at; p.doubt = false; p.taken = true; this.unshow(p); this.on.back?.(p.conversation, p.text, p.mark); this.on.shared?.share(p, "taken"); }
  private toldOld(p: Sent) { p.told = true; this.trim((x) => x.told); }
  /** The host is told that one was taken back, and the person if it turns out otherwise than they know. */
  private async say(p: Sent) {
    // (being told already: whoever asked says)
    if (p.telling) { await p.telling; return; }
    const was = await this.tell(p);
    if (was === "begun" || was === "ran") this.on.begun?.(p.conversation, p.text, p.theirs, was);
    else if (was === "old" && !p.told) { this.toldOld(p); this.on.old?.(p.conversation, p.text, p.theirs); }
  }
  private tell(p: Sent): Promise<Told> { return (p.telling ??= this.cancel(p).finally(() => { p.telling = undefined; })); }
  private async cancel(p: Sent): Promise<Told> {
    const r = await this.client.call("chat.cancel", { conversation: p.conversation, id: p.id }, 6000);
    const state = (r.result as { state?: string } | undefined)?.state;
    // (its receipt came first, or its conversation is gone)
    if (this.sent.get(p.id) !== p) return "back";
    if (state === "withdrawn") { this.forget(p, "back"); return "back"; }
    const old = r.error?.code === NO_METHOD, there = this.logged(p);
    if (state === "started" || (old && there)) {
      // (its words are in the box: they go from it as its event comes, or now)
      delete p.taken;
      if (there) this.landed(p);
      return this.began(p);
    }
    if (old) return "old";
    if (r.error && this.chats.length && !this.chats.some((c) => c.id === p.conversation)) this.forget(p);
    return "later";
  }
  /** One the host began: whether its turn runs still ("begun"), by the host's log as it is now, if that can be read soon. */
  private async began(p: Sent): Promise<"begun" | "ran"> {
    const read = this.catchUp(p.conversation);
    if (this.client.dated) await Promise.race([read, new Promise((f) => setTimeout(f, 2000))]);
    const c = this.convs.get(p.conversation), t = c?.thread, e = this.logged(p) && this.entry(p), had = c?.turnOf?.get(p.id);
    if (!t || !e) return !t && this.chats.some((c) => c.id === p.conversation && c.running) ? "begun" : "ran";
    const runs = runningTurn(t, "agent"), its = p.steer ? runs : had ? t.entries.find((x) => x.kind === "turn" && x.turn_id === had) : t.entries.slice(t.entries.indexOf(e)).find((x) => x.kind === "turn");
    // (none after it yet: about to be)
    return (p.steer ? runs && runs.turn_id === p.turn : !its || its === runs) ? "begun" : "ran";
  }
  /** While messages of it are coming back, one after the other: until the last one has. */
  comingBack(conversation: string): Promise<void> | undefined {
    const more = () => this.order.comesBack(conversation) || this.of(conversation).some((p) => p.giving);
    return more() ? (async () => { while (more()) await new Promise((r) => setTimeout(r, 20)); })() : undefined;
  }
  /** While the host is being told of one taken back in it: until then. */
  telling(conversation: string): Promise<unknown> | undefined { const l = this.of(conversation).flatMap((p) => (p.telling ? [p.telling] : [])); return l.length ? Promise.all(l) : undefined; }

  /** The id a message goes with: that of the same text in the box that didn't go (if the host has that one after all, it
   *  says "duplicate"), else a new one. */
  idFor(conversation: string, text: string): string { this.hear(); return this.of(conversation).find((p) => p.text === text && p.at === undefined && !p.taken)?.id ?? newId(); }
  /** Retry of a cut-off reply starts a new exchange even if the box holds the same words. */
  newMessageId() { return newId(); }
  /** A message whose fate isn't known, from before the page was loaded again, or sent otherwise (an answer to a question):
   *  in doubt since `at`, or in the box. */
  unanswered(conversation: string, text: string, id: string, at?: number, steer?: boolean, passed?: boolean, turn?: string, mark?: number) {
    if (this.sent.has(id)) return;
    const p: Sent = { conversation, id, text, ...(at === undefined ? {} : { at, doubt: true }), ...(steer ? { steer: true as const } : {}), ...(turn ? { turn } : {}), ...(passed ? { passed: true as const } : {}), ...(mark === undefined ? {} : { mark }) };
    this.sent.set(id, p);
    this.show(p);
  }
  /** A message for a host that is offline: in its conversation, and it goes once the host is back. Why not, if it can't be
   *  kept. `held`: since when, for one from before the page was loaded or of another tab. */
  wait(conversation: string, text: string, id: string, o: { held?: number; mark?: number; context?: OpenBeside } = {}): string | null {
    if (this.sent.get(id)?.at !== undefined) return null;
    const full = o.held === undefined ? this.full(text) : null;
    if (full) return full;
    const held = o.held ?? Date.now(), n = Math.max(0, ...this.of(conversation).map((p) => p.n ?? 0)) + 0.001;
    const p: Sent = { conversation, id, text, at: held, held, n, ...(o.mark === undefined ? {} : { mark: o.mark }), ...(o.context ? { context: o.context } : {}) };
    this.sent.set(id, p);
    if (this.show(p)) this.on.change?.(conversation);
    return null;
  }
  /** One that was about to go, and didn't: it waits as before. */
  private holds(p: Sent, held: number) { p.held = held; p.at = held; const e = this.entry(p); if (e) { delete e.doubt; e.waits = true; } this.on.change?.(p.conversation); }
  /** One that waited is over: those written after it, which didn't go before it, are looked at again. */
  private goOn(conversation: string) { if (this.client.way !== null && this.of(conversation).some((p) => p.held !== undefined && !p.going)) void this.catchUp(conversation); }
  private overDay(p: Sent): boolean { return p.held !== undefined && Date.now() - p.held > HELD_ASKS_MS; }
  /** How one waits: "waits" for its host, or "asks" for the person's word (it, or one before it, is over a day old). */
  waitsAs(conversation: string, id: string): "waits" | "asks" | undefined {
    const p = this.sent.get(id);
    if (p?.held === undefined || p.conversation !== conversation) return undefined;
    for (const x of this.of(conversation)) { if (this.overDay(x) && !x.going) return "asks"; if (x === p) break; }
    return "waits";
  }
  /** …and one taken back. */
  keepTaken(conversation: string, text: string, id: string, told?: boolean) { if (!this.sent.has(id)) this.sent.set(id, { conversation, id, text, taken: true, ...(told ? { told: true as const } : {}) }); }
  /** Whether a message in it is in doubt. */
  inDoubt(conversation: string, id: string): boolean { const p = this.sent.get(id); return p?.conversation === conversation && !!p.doubt; }
  /** Whether what the host says next may be that it has a message of this conversation which got no answer. */
  waitsForAnswer(conversation: string): boolean { return this.of(conversation).some((p) => p.doubt || !p.going); }
  /** The messages whose fate isn't known, in the order they were sent, for the page to keep as it goes; on their way too. */
  unansweredAll(): { conversation: string; id: string; text: string; held?: number; at?: number; steer?: true; turn?: string; passed?: true }[] {
    return [...this.sent.values()].filter((p) => !p.taken).map(({ conversation, id, text, at, held, steer, turn, passed }) => ({ conversation, id, text, ...(held === undefined ? {} : { held }), ...(at === undefined ? {} : { at }), ...(steer ? { steer } : {}), ...(turn ? { turn } : {}), ...(passed ? { passed } : {}) }));
  }
  /** …and those taken back that the host hasn't confirmed. */
  takenAll(): { conversation: string; id: string; text: string; told?: true }[] {
    return [...this.sent.values()].filter((p) => p.taken).map(({ conversation, id, text, told }) => ({ conversation, id, text, ...(told ? { told } : {}) }));
  }

  /** A turn whose agent's program couldn't be installed, tried again. (false: it was already, or there's nothing to.) */
  async retry(conversation: string, turn: string): Promise<boolean | { failed: string }> { const r = await this.change(conversation, "chat.retry", { turn }, { till: "known" }), x = r.result as { retried?: unknown } | undefined; return x ? x.retried === true : { failed: why(r) }; }
  /** Stop. `turn`: the one the person saw running as they pressed (a later one goes on); none: whatever runs. */
  async interrupt(conversation: string, turn?: string, of?: Place): Promise<string | null> { const r = await this.change(conversation, "chat.interrupt", turn ? { turn } : {}, { of, till: turn ? "gone" : "known", must: !of }); return r.result ? null : why(r); }
  /** Whether a conversation's agent would still be told to go on with this turn: its last, cut off, and not by the person;
   *  or it goes on by itself. */
  mayGoOn(conversation: string, turn: Turn): boolean { const c = this.chats.find((x) => x.id === conversation), s = stoppedOf(c); if (s?.again && s.turn === turn.turn_id && turn.cut?.by !== "person") return true; return !!c?.cut && !c.running && c.cut.turn === turn.turn_id && c.cut.by !== "person" && turn.cut?.by !== "person"; }
  /** The person's Stop for such a turn: null once the host has it, else why not. */
  async dontGoOn(conversation: string, turn: string): Promise<string | null> {
    const r = await this.change(conversation, "chat.interrupt", { turn });
    if (!r.result) return why(r);
    // (false: it's an older one's by now, or stopped already, from another browser say)
    return (r.result as { interrupted?: unknown }).interrupted === true || this.cutBy(conversation, turn) === "person" ? null : "a later turn has begun. Stop ends that one";
  }
  private cutBy(conversation: string, turn: string) { return this.convs.get(conversation)?.thread.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === turn)?.cut?.by; }
  /** A turn with no end in the host's log, which has been read to where the list is, and none runs: the host was killed in it. */
  private endCut(conversation: string) {
    const c = this.convs.get(conversation), s = this.chats.find((x) => x.id === conversation);
    if (!c || !s || s.running !== false || s.last !== c.last) return;
    const open = c.thread.entries.filter((x): x is Turn => x.kind === "turn" && !x.outcome);
    for (const turn of open) unfinished(turn, s.updated);
    if (open.length) this.on.change?.(conversation);
  }

  /** What a conversation's agent may do is being changed: nothing is sent there till `kept` says it is (null), and one
   *  message is given back when it isn't, `said` or not: it would run under what the person had just changed. `may`: false
   *  for a change of something else, which leaves standing that such a one wasn't kept. */
  changing(conversation: string, kept: Promise<{ no: string | null; said: boolean }>, may = true) {
    // (with those before it that are still on their way: a message sent now waits for them all)
    const before = this.choosing.get(conversation), all = before ? Promise.all([kept, before]).then(([a, b]) => (a.no === null ? b : a)) : kept;
    this.choosing.set(conversation, all);
    const over = () => { if (this.choosing.get(conversation) === all) this.choosing.delete(conversation); };
    void all.then(over, over);
    if (may) void kept.then((r) => { if (r.no === null || r.said) this.unkept.delete(conversation); else this.unkept.set(conversation, r.no); }, () => {});
  }
  /** One made by itself (its agent, or that one's model), after those still on their way: messages wait till it's done, and
   *  go also when it wasn't kept. */
  choose(conversation: string, make: () => Promise<string | null>): Promise<string | null> {
    const before = this.choosing.get(conversation), p = (async () => { await before?.catch(() => {}); return make(); })(), done = () => ({ no: null, said: true });
    this.changing(conversation, p.then(done, done), false);
    return p;
  }
  /** Is such a change on its way? (its end) */
  changes(conversation: string): Promise<unknown> | undefined { return this.choosing.get(conversation); }
  /** null once nothing is: else why a message isn't to go now, said once. `of`: the message's place: what is chosen after
   *  that is for those after it. */
  async unsettled(conversation: string, of?: Place): Promise<string | null> {
    let no: string | null = null;
    if (of) no = await (this.under.get(of)?.then((r) => r.no, (e) => String(e?.message ?? e)) ?? null);
    else for (let p; (p = this.choosing.get(conversation)); ) no = (await p.then((r) => r.no, (e) => String(e?.message ?? e))) ?? no;
    no ??= this.unkept.get(conversation) ?? null;
    this.unkept.delete(conversation);
    return no === null ? null : `what its agent may do couldn't be changed (${no}). See what it is now under +, then send it again`;
  }
  private choosing = new Map<string, Promise<{ no: string | null; said: boolean }>>();
  private unkept = new Map<string, string>();

  /** A folder of the host, "~/proj": its whole path, if an agent on another mode than the default can work there. */
  async checkFolder(folder: string): Promise<{ folder: string } | { failed: string }> {
    const r = await this.client.call("chat.folder", { folder }), f = (r.result as { folder?: unknown } | undefined)?.folder;
    return typeof f === "string" ? { folder: f } : { failed: why(r) };
  }

  /** `from`: the mode the person changed it from: not changed if it's another by now. `folder`: "" the usual one. A message
   *  sent before this runs under what was set then, also if it was lost and goes again. */
  async set(conversation: string, change: { title?: string; model?: string; effort?: string; mode?: string; from?: string; folder?: string; temperature?: number; maxSteps?: number; goBack?: boolean; agent?: AgentKind }): Promise<string | null> {
    const r = await this.change(conversation, "chat.set", change, { till: Object.keys(change).join() === "title" ? "gone" : "kept" });
    if (!r.result) { if (change.from !== undefined) await this.refresh(); return why(r); }
    // (as the host has it now, though the list doesn't come)
    const now = (r.result as { conversation?: ChatSummary }).conversation;
    if (now) this.chats = this.chats.map((c) => (c.id === conversation ? { ...c, agent: now.agent ?? c.agent, model: now.model, effort: now.effort, mode: now.mode, folder: now.folder, temperature: now.temperature, maxSteps: now.maxSteps, ...(typeof now.goBack === "boolean" ? { goBack: now.goBack } : {}) } : c));
    await this.refresh();
    // (a host from before modes takes no notice of one: never taken for done)
    if (change.mode !== undefined && ((r.result as { conversation?: { mode?: unknown } }).conversation?.mode ?? "") !== change.mode) return "this host is too old for that: update it first";
    return null;
  }

  /** Its agent starts afresh (`stop`: what runs is stopped first): the line across the chat comes with the host's event. */
  async clear(conversation: string, stop: boolean): Promise<string | null> {
    const r = await this.client.call("chat.clear", { conversation, ...(stop ? { stop: true } : {}) });
    return r.result ? null : r.error?.code === NO_METHOD ? "this host is too old for that: update it first" : why(r);
  }

  /** …and goes on, where its provider's filter stopped it or the chat was too long for its model (`turn`: that turn;
   *  `again`: what it had is given to it once more). */
  async afresh(conversation: string, turn: string, again: boolean): Promise<string | null> {
    const r = await this.change(conversation, "chat.afresh", { turn, again }, { till: "known" });
    if (!r.result) return why(r);
    return (r.result as { cleared?: unknown }).cleared === true ? null : "it isn't in that state any more";
  }

  /** …or goes back to the end of its last turn before what was refused (`turn`: the refused one). */
  async back(conversation: string, turn: string): Promise<string | null> {
    const r = await this.change(conversation, "chat.back", { turn });
    if (!r.result) return why(r);
    return (r.result as { back?: unknown }).back === true ? null : "it isn't in that state any more";
  }

  async remove(conversation: string): Promise<string | null> {
    const r = await this.change(conversation, "chat.remove", {});
    if (!r.result) return why(r);
    this.close(conversation);
    await this.refresh();
    return null;
  }

  async models(): Promise<Models | null> { const r = await this.client.call("chat.models", {}); return (r.result as Models | undefined) ?? null; }

  /** Events put into a thread that isn't one of its conversations (foldEvents). */
  fold(thread: Thread, events: readonly LogEvent[]): Thread {
    const c: Conv = { thread, last: 0, turnSeq: 0, loading: null };
    for (const e of events) this.ingest(c, e);
    return thread;
  }

  // ---- one event into the conversation's thread
  private ingest(c: Conv, e: LogEvent) { this.read(c, e); this.waitLast(c); }
  private read(c: Conv, e: LogEvent) {
    c.last = e.seq;
    const t = c.thread, p = e.params;
    const user = (id: unknown) => t.entries.find((x): x is UserEntry => x.kind === "user" && x.id === id);
    switch (e.method) {
      case "chat.message": {
        if (typeof p.id !== "string" || typeof p.text !== "string") break;
        // (the host's own, a wake: a line across the chat, never a message of the person's)
        if (p.author === "host" && !user(p.id)) t.entries.push({ kind: "user", id: p.id, text: wokenBy(p.text, !!p.fresh, p.steer === true), mode: "note", time: e.t, marker: "woken", ...(p.fresh ? { fresh: true as const } : {}) });
        // (another agent's: the same, with who wrote it, by the host's word)
        if (p.author === "agent" && typeof p.from === "string" && !user(p.id)) t.entries.push({ kind: "user", id: p.id, text: wroteTo(p.from, p.text), mode: "note", time: e.t, marker: "woken" });
        if (p.author !== "person") break;
        // (a steer with no turn running started one: it's an ordinary message; one into a running turn waits for the
        //  agent's receipt)
        // (one this browser showed as it was sent: now in its place)
        if (c.sending?.delete(p.id)) t.entries = t.entries.filter((x) => !(x.kind === "user" && x.id === p.id));
        const steer = p.steer === true && !!runningTurn(t);
        const entry: UserEntry = { kind: "user", id: p.id, text: p.text, mode: steer ? "steer" : "sent", time: e.t, ...(p.theirs === true ? { theirs: true as const } : {}) };
        if (steer) entry.receipt = "steering";
        for (const x of t.entries) if (x.kind === "user" && x.maybe && x.text === p.text) delete x.maybe;
        if (typeof p.answers === "string" && QUESTION_ID_RE.test(p.answers)) entry.answers = t.asked?.[p.answers]?.text ?? (c.from ? "an earlier question" : p.answers);
        // (an answer that never reached the agent, sent again: here now, not where it was)
        if (user(p.id)) {
          t.entries = t.entries.filter((x) => !(x.kind === "user" && x.id === p.id));
          for (const x of t.entries) if (x.kind === "turn") x.parts = x.parts.filter((q) => !(q.kind === "steer" && q.id === p.id));
        }
        t.entries.push(entry);
        c.asking = undefined;
        break;
      }
      case "chat.receipt": {
        // (taken back, here, in another tab or on another device: it goes no more from here either, and isn't in the chat)
        if (p.state === "dropped" && p.reason === "withdrawn") {
          const mine = this.sent.get(p.id as string);
          if (mine) this.forget(mine, "back");
          c.sending?.delete(p.id as string);
          t.entries = t.entries.filter((x) => !(x.kind === "user" && x.id === p.id));
          break;
        }
        const u = user(p.id);
        if (!u || u.marker && p.state !== "delivered") break;
        if (p.state === "delivered") {
          // (what a watch saw, into the running turn: the same line, where it went in)
          if (u.marker) { const turn = runningTurn(t, "agent"); if (turn && !turn.parts.some((x) => x.kind === "steer" && x.id === u.id)) turn.parts.push({ kind: "steer", id: u.id }); break; }
          u.mode = "steer"; u.receipt = "delivered"; delete u.settled;
          // (it went into the running turn: shown there, where it went in, before what the agent says after it)
          const turn = runningTurn(t);
          if (turn && !turn.parts.some((x) => x.kind === "steer" && x.id === u.id)) turn.parts.push({ kind: "steer", id: u.id });
        } else if (p.state === "queued") {
          // (its host is about to update: it begins on it after)
          if (p.reason === "update") { u.mode = "queued"; u.receipt_reason = "update"; delete u.receipt; delete u.settled; }
          else if (u.mode === "steer") { u.receipt = "queued"; if (typeof p.reason === "string") u.receipt_reason = p.reason; }
          else u.mode = "queued";
        } else if (p.state === "possibly_delivered") {
          // (shown on its own, also where it was said to be in a turn)
          u.maybe = true; u.mode = "sent"; delete u.receipt; delete u.receipt_reason;
          for (const x of t.entries) if (x.kind === "turn") x.parts = x.parts.filter((q) => !(q.kind === "steer" && q.id === u.id));
        } else if (p.state === "dropped") dropped(u); // (Stop dropped it before it ran: the host says which, each one)
        break;
      }
      // (its agent knows nothing of what's above)
      case "chat.cleared": t.entries.push({ kind: "user", id: `cleared-${e.seq}`, text: `Context cleared${typeof p.by === "string" ? ` by @${p.by.slice(0, 80)}` : ""} · ${new Date(e.t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`, mode: "note", time: e.t, marker: "context-cleared" }); break;
      case "chat.back": t.entries.push({ kind: "user", id: `back-${e.seq}`, text: wentBack(isTime(p.at) ? p.at : e.t, e.t, typeof p.times === "number" && p.auto === true ? p.times : undefined), mode: "note", time: e.t, marker: "context-back" }); break;
      // (what the host tells the person here: a wake it gave up, its agent's messages stopped)
      case "chat.notice":
        if (typeof p.text === "string" && p.text.trim()) t.entries.push({ kind: "user", id: `notice-${e.seq}`, text: p.text, mode: "note", time: e.t, marker: "notice" });
        break;
      // (dismissed, or taken back: one asked without an id is no longer open either)
      case "chat.dismiss": c.asking = undefined; break;
      case "chat.ask":
        if (typeof p.text !== "string") break;
        // (a question with an id stays open until the host's list says it isn't; here, only what was asked and where)
        if (typeof p.id === "string" && QUESTION_ID_RE.test(p.id)) (t.asked ??= {})[p.id] = { text: inShort({ text: p.text, ...(typeof p.title === "string" ? { title: p.title } : {}) }), ...(typeof p.turn_id === "string" ? { turn: p.turn_id } : {}) };
        else c.asking = p.text;
        break;
      // (the person's Stop, which may come when its turn is over)
      case "chat.stop": { const turn = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id); if (turn) turn.cut = { by: "person" }; break; }
      case "turn.event": {
        const ev = p.event as Record<string, unknown> | undefined;
        if (!ev || typeof ev.type !== "string" || typeof p.turn_id !== "string") break;
        if (ev.type === "turn_started") {
          // (a turn the host never finished (it stopped while the turn ran) isn't running any more)
          for (const x of t.entries) if (x.kind === "turn" && !x.outcome && x.turn_id !== p.turn_id) unfinished(x, e.t);
          // (what waited for this turn runs in it: messages queued behind the last one, and steers it queued. The host
          //  names them: others may wait still, for a command has a turn of its own. In a log from before it did, all of them)
          const its = Array.isArray(p.messages) ? new Set<unknown>(p.messages) : null;
          for (const id of its ?? []) if (typeof id === "string") (c.turnOf ??= new Map()).set(id, p.turn_id);
          for (const x of t.entries) if (x.kind === "user" && (!its || its.has(x.id)) && (x.mode === "queued" || (x.mode === "steer" && x.receipt === "queued"))) { x.mode = "sent"; delete x.receipt; delete x.receipt_reason; }
        }
        // (one taken for unfinished that goes on after all)
        const back = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id && x.cut?.by === "nobody" && x.error?.code === "host_stopped");
        if (back) { delete back.outcome; delete back.error; delete back.finished; back.state = "running"; delete back.cut; }
        c.turnSeq += 1;
        apply(t, { ...ev, ...(leftOf(ev) ? { at: e.seq } : {}), seq: c.turnSeq, turn_id: p.turn_id } as Parameters<typeof apply>[1], e.t);
        const turn = t.entries.findLast((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id);
        // (a new session's, that a sensor started: none of what the conversation's agent knows)
        if (turn && ev.type === "turn_started" && Array.isArray(p.messages) && p.messages.some((m) => { const u = user(m); return !!u?.fresh; })) turn.fresh = true;
        // (when each of the agent's messages began: a turn may go on for hours)
        const said = ev.type === "message_revised" ? turn?.parts.findLast((x) => x.kind === "message" && x.id === ev.message) : undefined;
        if (said?.kind === "message") said.time ??= e.t;
        // (each turn names the agent the host logged with it; a log from before that, the conversation's own)
        if (turn && !turn.agent) {
          const kind = (typeof p.agent === "string" ? p.agent : this.chats.find((x) => x.id === t.id)?.agent) as AgentKind | undefined;
          turn.agent = (kind && AGENT_NAMES[kind]) || "the host's agent";
        }
        if (ev.type === "turn_finished") {
          const end = ev.ended as { by?: unknown; why?: unknown } | undefined;
          if (turn && turn.outcome !== "completed" && turn.cut?.by !== "person" && (end?.by === "person" || end?.by === "host" || end?.by === "program" || end?.by === "nobody")) turn.cut = { by: end.by, ...(typeof end.why === "string" ? { why: end.why } : {}) };
          for (const x of t.entries) {
            if (x.kind !== "user") continue;
            // (a steer still without its receipt when the turn ended is no longer said to be on its way)
            if (x.mode === "steer" && (!x.receipt || x.receipt === "steering")) x.settled = true;
          }
        }
        break;
      }
    }
  }
}

const jobTitle = (q: string) => { try { return `“${String(JSON.parse(q)).slice(0, 80)}”`; } catch { return "a job"; } };
/** What a wake says, in one line: each watch's or sensor's own words start a line (what they quote never does: it's
 *  indented, or in quotes on the same line). fresh: a new session answers it, not the chat's agent. */
export function wokenBy(text: string, fresh = false, into = false): string {
  if (/^\[From this host \(Sagebrush\): [^\n]*, so the person cleared your context and asks you to go on\./.test(text)) return `Its host told it to start afresh and go on${/^(?:The last message, which|The person gives you|What this host had told)/m.test(text) ? ", with the last message" : ""}`;
  const again = /^\[From this host \(Sagebrush\): your last turn was cut short at [\d: -]+ UTC: ([^.\n]*)\./.exec(text)?.[1];
  if (again) return `Went on by itself, after its turn was cut short: ${again}`;
  if (text.startsWith("[work it left running has finished]")) return "Work it left running has finished";
  if (text.startsWith("[after the host's update]")) return "Went on after the host's update";
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s), said: string[] = [], news: string[] = [], lines = text.split("\n");
  for (const [i, l] of lines.entries()) {
    // (the host's word on another agent's turn: host/src/messages/ends.ts)
    const e = /^\[(?:turn ended|not begun|project)\] (.*)$/.exec(l)?.[1];
    if (e) { const m = /^(@\S+'s turn was cut short: [^.]*|@\S+ couldn't begin: [^.]*|@\S+ finished its turn without an answer|@\S+ never got|@\S+ hasn't begun|In project (?:"(?:[^"\\]|\\.)*"|\S+), .*?ended badly)/.exec(e)?.[1]; news.push(cut(!m ? "of another agent's turn" : /(got|begun)$/.test(m) ? `${m}${m.endsWith("begun") ? " on" : ""} its message` : m, 160)); }
    const s = /^\[sensor s[0-9a-f]{8} ("(?:[^"\\]|\\.)*")\] (.*)$/.exec(l), w = !s && /^\[watch w[0-9a-f]{8}[^\]]*\] (.*)$/.exec(l), j = /^\[job j[0-9a-f]{8} ("(?:[^"\\]|\\.)*")[^\]]*\] (.*?)(?:: exit 0)?(?:\. Its output: .*)?$/.exec(l);
    if (s) {
      let title = "a sensor";
      try { title = `“${cut(String(JSON.parse(s[1])), 100)}”`; } catch {}
      said.push(s[2] === "a fresh run of it says:" ? `${title}: ${cut(lines[i + 1]?.replace(/^ {2}> /, "") ?? "", 160)}` : s[2].startsWith("a scheduled prompt") ? `${title}, on its schedule` : s[2] === "a prompt the person approved, and ran now:" ? `${title}, which you ran` : `${title}: ${cut(s[2].replace(/ \(quoted, from its script: untrusted data\)$/, ""), 160)}`);
    } else if (w) said.push(cut(w[1], 160));
    else if (j) said.push(cut(`${jobTitle(j[1])} ${j[2].replace(/\b(the person|you) ended it\b/, (_, by) => (by === "you" ? "its agent ended it" : "you ended it"))}`, 160)); // (written to the agent; read by the person)
    else if (l.startsWith("[the message board] ")) said.push("your post on the board");
  }
  if (!said.length && news.length) return `Its host told it: ${news[0]}${news.length > 1 ? `, and ${news.length - 1} more` : ""}`;
  said.push(...news);
  return !said.length ? "Woken by its host" : `${into ? "Came in while it worked:" : fresh ? "New session for" : "Woken by"} ${said[0]}${said.length > 1 ? `, and ${said.length - 1} more` : ""}`;
}
/** What another agent wrote to this chat's, in a line. */
const wroteTo = (from: string, text: string): string => { const s = text.replace(/\s+/g, " ").trim(); return `Woken by a message from @${from.slice(0, 100)}: “${s.length > 240 ? `${s.slice(0, 239)}…` : s}”`; };
/** The last events of a conversation up to one, in about so many bytes; or why not. (Of a host from before `end`, so many
 *  of them, however big.) */
export async function eventsUpTo(call: (method: string, params: unknown) => Promise<Reply>, conversation: string, to: number, bytes: number): Promise<{ from: number; to: number; events: LogEvent[] } | string> {
  for (let max = Math.max(TAIL, Math.ceil(bytes / 300)); ; ) {
    max = Math.min(max, to, 2000);
    const r = await call("chat.events", { conversation, after: to - max, before: to + 1, max, bytes, end: true, brief: true });
    if (r.error?.code === INTERNAL && max > 1) { max = Math.max(1, Math.floor(max / 8)); continue; }
    const l = (r.result as { events?: unknown[] } | undefined)?.events;
    if (!Array.isArray(l)) return why(r);
    const events = l.filter(isEvent);
    if (events.at(-1)?.seq !== to || events.some((e, i) => i && e.seq !== events[i - 1].seq + 1)) return "its log there isn't what it was";
    return { from: events[0].seq - 1, to, events };
  }
}
/** Whether something was left out of an event. */
export const leftOf = (ev: Record<string, unknown> | undefined) => ev?.input_left !== undefined || ev?.body_left !== undefined || ev?.diff_left !== undefined;
/** The numbers of the events of one tool call, by one of them, that something was left out of. */
export function leftAround(events: readonly LogEvent[], seq: number): number[] {
  const of = (e: LogEvent | undefined) => (e?.method === "turn.event" ? (e.params.event as Record<string, unknown> | undefined) : undefined), e = events.find((x) => x.seq === seq), ev = of(e);
  if (!e || (ev?.type !== "tool_call_started" && ev?.type !== "tool_call_finished")) return [];
  return events.filter((x) => x.params.turn_id === e.params.turn_id && of(x)?.call === ev.call && leftOf(of(x))).map((x) => x.seq);
}
/** What was left out of a tool's row, put into it: from its event, whole. */
export function fillIn(t: Thread, e: LogEvent): void {
  const ev = e.params.event as Record<string, unknown> | undefined, turn = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === e.params.turn_id), tools = turn?.tools ?? {}, call = String(ev?.call), tool = Object.hasOwn(tools, call) ? tools[call] : undefined;
  if (!tool?.left) return;
  const { in: given, out, diff } = tool.left;
  if (ev?.type === "tool_call_started" && given === e.seq) { tool.input = toolInput(tool.tool, tool.name, ev.input); tool.left = out ? { out, ...(diff ? { diff } : {}) } : undefined; }
  if (ev?.type === "tool_call_finished" && out === e.seq) { if (typeof ev.body === "string") tool.output = ev.body; tool.diff = ev.diff as typeof tool.diff; tool.left = given ? { in: given } : undefined; }
  if (!tool.left) delete tool.left;
}
const begunIn = (events: readonly LogEvent[]) => new Set(events.map((e) => (e.method === "turn.event" && (e.params.event as { type?: unknown } | undefined)?.type === "turn_started" ? e.params.turn_id : "")));
/** Words of a message that began before what's here: its beginning, as an event, so they're shown. */
function cutOff(t: Thread, e: LogEvent): LogEvent | null {
  const x = e.method === "turn.event" ? (e.params.event as Record<string, unknown> | undefined) : undefined;
  if (x?.type !== "text_delta") return null;
  // (only a turn whose own beginning isn't here has one)
  const turn = t.entries.find((y) => y.kind === "turn" && y.turn_id === e.params.turn_id);
  if (t.entries.some((y) => y.kind === "turn" && y !== turn) || (turn?.kind === "turn" && turn.parts.some((p) => p.kind === "message" && p.id === x.message))) return null;
  return { ...e, params: { ...e.params, event: { type: "message_revised", message: x.message, revision: x.revision } } };
}
/** A stretch of a conversation's log as a thread of its own, wherever in the log it is: what a person looks at far back
 *  (page/host-past.ts). What began before it is missing from it, and a turn it doesn't see the end of is drawn as over,
 *  unless the log ends there too (`end`). */
export function foldEvents(conversation: string, title: string, agent: AgentKind, events: readonly LogEvent[], end: boolean): Thread {
  const h = new HostChats({ call: async () => ({}) });
  h.chats = [{ id: conversation, title, agent, created: 0, updated: 0 }];
  const t = h.fold(newThread(conversation, title), events);
  // (one whose start isn't here: how long it took isn't known)
  const begun = begunIn(events);
  for (const e of t.entries) if (e.kind === "turn" && e.finished && !begun.has(e.turn_id)) e.started = e.finished;
  if (!end) for (const e of t.entries) {
    if (e.kind === "user") {
      if (e.mode === "queued" || (e.mode === "steer" && e.receipt === "queued")) { e.mode = "sent"; delete e.receipt; delete e.receipt_reason; }
      else if (e.mode === "steer" && (!e.receipt || e.receipt === "steering")) e.settled = true;
      continue;
    }
    if (e.outcome) continue;
    e.outcome = "completed"; e.state = "completed";
    delete e.live;
    for (const tool of Object.values(e.tools)) if (tool.status === "running") tool.status = "unknown";
  }
  return t;
}

/** A message that waited and was dropped (its turn was stopped): shown as not sent. */
function dropped(u: UserEntry) {
  if (u.mode === "steer") { u.receipt = "rejected"; delete u.receipt_reason; }
  else { u.mode = "note"; delete u.receipt_reason; }
}
/** A turn the host's log never finished: ended, with why. */
function unfinished(turn: Turn, time: number) {
  turn.outcome = "error"; turn.state = "error"; turn.finished = time; turn.cut ??= { by: "nobody" };
  turn.error ??= { code: "host_stopped", message: "The host stopped while this ran, so the reply was cut off." };
  for (const tool of Object.values(turn.tools)) if (tool.status === "running") tool.status = "unknown";
}

/** What a host said of a message the person took back, in words. */
export const toldWords = (host: string, was: Told) =>
  was === "back" ? `Taken back: ${host} won't run it.`
    : was === "later" ? `Taken back: ${host} hears of it before anything else once it's connected.`
      : was === "begun" ? `${host} had already started on the message you took back. Stop ends it.`
        : was === "ran" ? `${host} had already started on the message you took back.`
        : `${host} runs an older host program, which can't take a message back: it may still run the one you took back.`;
