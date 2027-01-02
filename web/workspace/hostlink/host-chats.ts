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
//   (on.back, and on.unsent says so), once the host, asked for it by its id, says that it never had it, and stays in doubt
//   while the host can't tell: it's over RESEND_MS old, the host refused it, it was guidance for a turn that's
//   over, or it would run out of order (one sent after it is there already, or one before it was given back). A host that
//   doesn't refuse what comes late (an older one) is sent nothing by itself: there it stays in doubt until the person
//   says.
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
import { type EndKind, isEndKind, sentence } from "../agent-chat/turn-end";
import { writtenOut } from "./hidden";
import { unmarked } from "./unmarked";
import { apply, newThread, runningTurn, toolInput, type Thread, type Turn, type UserEntry } from "../agent-chat/events";
import { mergeReader } from "../agent-chat/reader-model";
import { LATE, type Reply } from "./host-client";
import { InTurn, type Place, type Till } from "./in-turn";
import { answers, type Pressed, SIGN_MS, signedBefore } from "./press";
import { mayGo, writer, type Claim, type Fate } from "./sent-record";
import type { Stamp } from "./signed-words";
import { tzHere } from "../person-time";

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
/** One its person archived there: since when, and what it was called. */
export type ArchivedChat = ChatSummary & { archived: number };
const archivedIn = (l: unknown): ArchivedChat[] => (Array.isArray(l) ? l.filter((c): c is ArchivedChat => !!c && typeof c.id === "string" && typeof c.title === "string" && Number.isFinite(c.archived)) : []);
/** (each of them has a line among the others as well, for pages that don't know of archiving) */
const notArchived = (l: unknown[]) => (l as (ChatSummary & { archived?: unknown })[]).filter((c) => c?.archived === undefined);
export type ChatSummary = {
  id: string; title: string; agent: AgentKind; created: number; updated: number;
  /** its name for messages, and what it's in: its projects and tags (a host from before says neither) */
  handle?: string; tags?: string[];
  model?: string; effort?: string; /** an open model's, where the person chose them: its temperature, and the most steps of a turn (0: no limit) */ temperature?: number; maxSteps?: number; asking?: string; questions?: ShortQuestion[];
  /** its mode, if not its agent's default, and the folder the person chose for it; what its agent waits to be allowed */
  mode?: string; folder?: string; approvals?: ShortApproval[];
  running?: boolean; /** the turn that runs (a host from before doesn't say) */ turn?: string; queued?: number; /** …of those, how many begin no turn */ idles?: number; last?: number; /** nothing is in it, though something was: all of it was taken back (a host from before doesn't say) */ empty?: true;
  /** its last turn, if it was cut off and none has run since, and who by (a host from before says nothing) */
  cut?: { turn: string; by: string; why?: string };
  /** how that turn ended, if not well, nor by the person's Stop (host/docs/chats.md; a host from before says nothing).
   *  Read with stoppedOf. */
  stopped?: { turn: string; kind: string; at: number; says?: string; twice?: boolean; stuck?: boolean; /** when it goes on by itself (host/src/chats/goes-on.ts) */ again?: number; paused?: true; /** its context may be cleared for its agent to go on (chat.afresh) */ afresh?: true; /** its agent's context can go back to the end of that turn, which ended at `at` (chat.back); further: the one before the place it went back to already */ back?: { turn: string; at: number; further?: boolean } };
  /** its last turn that was refused, while the next one runs: its agent can go back all the same (soon: it was asked to,
   *  and does once the turn that runs has ended). A host before 0.1.37 doesn't say. Read with refusedOf. */
  refused?: { turn: string; back: { turn: string; at: number; further?: boolean }; soon?: boolean };
};
const isTime = (n: unknown): n is number => typeof n === "number" && n > 0 && n < 8e15;
/** The line where an agent's context went back. */
const wentBack = (at: number, now: number) => `The agent's context is back to ${new Date(at).toLocaleString([], { hour: "numeric", minute: "2-digit", ...(new Date(at).toDateString() === new Date(now).toDateString() ? {} : { month: "short", day: "numeric" }) })}: it doesn't know what came after. Files are as they were left.`;
export type Stopped = { turn: string; kind: EndKind; at: number; says: string; twice: boolean; stuck: boolean; again?: number; paused?: true; afresh?: true; back?: { further: boolean } };
/** …as it's shown: a kind this page doesn't know is an unknown one. null: it goes on, or ended well. */
export function stoppedOf(c: Pick<ChatSummary, "stopped" | "running"> | null | undefined): Stopped | null {
  const s = c?.stopped;
  if (!s || typeof s !== "object" || c.running || typeof s.turn !== "string") return null;
  return { turn: s.turn, kind: isEndKind(s.kind) ? s.kind : "unknown", at: Number.isFinite(s.at) ? s.at : 0, says: sentence(s.says), twice: s.twice === true, stuck: s.stuck === true, ...(s.afresh === true ? { afresh: true as const } : {}), ...(typeof s.back?.turn === "string" ? { back: { further: s.back.further === true } } : {}), ...(s.paused === true ? { paused: true as const } : typeof s.again === "number" && s.again > 0 && s.again < 8e15 ? { again: s.again } : {}) };
}
/** The refused turn behind the one that runs, if its agent can still go back to before it. */
export function refusedOf(c: Pick<ChatSummary, "refused" | "running"> | null | undefined): { turn: string; further: boolean; soon: boolean } | null {
  const r = c?.refused;
  return c?.running && r && typeof r === "object" && typeof r.turn === "string" && typeof r.back?.turn === "string" ? { turn: r.turn, further: r.back.further === true, soon: r.soon === true } : null;
}
/** The chats of a host's list that this browser keeps, the latest first: 500 of them, and no more than this many characters. */
export const LIST_KEPT = 400_000;
export function keptList(all: readonly ChatSummary[]): ChatSummary[] {
  // An error and the time of a retry are live status. Keep neither in local storage.
  let left = LIST_KEPT;
  return [...all].sort((a, b) => b.updated - a.updated).slice(0, 500).map(({ stopped: _, refused: __, ...c }) => c).filter((c) => { const n = JSON.stringify(c).length + 1; if (n > left) return false; left -= n; return true; });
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
/** Why what an account wrote doesn't go from this page now ("": it may). */
const notNow = (of: string): string => { const may = mayGo(of); return may ? "" : may === null ? "it isn't known yet who is signed in here" : "another account is signed in here now"; };
/** A message sent from here, until it's known what became of it; kept over a reload (unansweredAll, takenAll). Its words
 *  are in one place:
 *  - in its conversation (`at`: since when): on its way, or in doubt;
 *  - in the box, `taken` back, and the host is told until it has answered (`told`: the person was told that it's too old to);
 *  - in the box, neither: it didn't go, and only its id is kept, for the same words sent again. */
type Sent = {
  /** the account that wrote it (sent-record.ts, writer) */
  of: string;
  /** the press of Send it went with (press.ts); none: it goes unsigned */
  press?: Pressed;
  conversation: string; id: string; text: string; at?: number; taken?: true; told?: true;
  /** guidance for a turn that ran then: that one's id (none: kept by a page from before it was) */
  steer?: true; turn?: string;
  /** what was open beside the chat as it was sent */
  context?: OpenBeside;
  /** it doesn't go by itself any more: the host has one that was sent after it, or one sent before it went back to the box */
  passed?: true;
  /** a call with it is on its way; one got no answer; one was refused on this connection */
  going?: boolean; doubt?: boolean; refused?: boolean;
  /** since when it was in its conversation, of one that is in the box again */
  sent?: number;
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
  /** the host is being asked for it by its id; it never had it, and this page gave its words back */
  asked?: boolean; gave?: true;
  /** words in the box from before the page was loaded, or from another page: they may have been sent again there since */
  boxed?: true;
};
/** What a browser's pages know together of these (sent-record.ts): what became of them; whether this page may give
 *  one back (sent-record.ts claim); and what became of one here. Without: this page is the only one. */
type Shared = { fates(): Map<string, Fate>; claim(id: string, asked?: true): Promise<Claim>; share(p: { of?: string; conversation: string; id: string; text: string; sent?: number; gave?: true }, fate: Fate): void;
  /** its host is asked now whether it had it: its words are kept till that's known */ asks?(p: { of?: string; conversation: string; id: string; text: string; at?: number; steer?: boolean; turn?: string; passed?: boolean; press?: Pressed }): void;
  /** it didn't go, for certain: its words are the box's */ failed?(p: { of?: string; conversation: string; id: string; text: string; sent?: number; press?: Pressed }): void;
  /** one sent (then, in that conversation) before these goes back to the box: they don't go by themselves any more, on any page, nor do others sent after it there; and which are so, with those that went back like that */ stay?(ids: string[], conversation: string, sent: number): void; stays?(): Set<string>;
  /** whether one sent at `at` in a conversation was sent after one that went back like that, and before that did */ behind?(): (conversation: string, at: number) => boolean; };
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
/** the list among them (no chat's id) */
const LIST = "";
/** why guidance for a turn isn't sent, once that one isn't running (the host says the same: chats.ts TurnOver) */
const TURN_OVER = "the turn it was for has ended";
/** A conversation as this browser keeps it: its thread, and the last event in it. */
export type KeptChat = { thread: Thread; last: number; turnSeq: number; /** its messages say which turn they ran in (UserEntry.ran): not in one kept by a page from before they did */ named?: boolean;
  /** only a part of it is here: what came after event `from`, and that part's events, with those before it that it's about (chat.events' lead) */ from?: number; events?: LogEvent[]; lead?: LogEvent[] };
type Conv = { /** as in KeptChat; from: 0 or none: it's here from its beginning */ from?: number; events?: LogEvent[]; lead?: LogEvent[]; /** its agent's files were asked for; true: and are here */ files?: boolean; /** more of it is on its way; all of it */ up?: Promise<string | null>; wholly?: Promise<string | null>; /** …with what was left out of it */ filling?: Promise<string | null>; named?: boolean; naming?: boolean; resting?: boolean; thread: Thread; last: number; turnSeq: number; /** the last beginning or end of a turn read here, by its number in the log */ edge?: { seq: number; runs: boolean }; loading: Promise<void> | null; asking?: string; again?: boolean; problem?: string; sending?: Set<string> };

const EVENTS_PAGE = 500;
/** Why a chat couldn't all be read, without saying that it couldn't. */
export const shortOf = (problem: string) => problem.replace(/^Not all of this chat could be read: /, "");
/** A chat that isn't here opens at its end: so many events of it at most, and about so many bytes. More of it, before
 *  that, comes a piece at a time (earlier); each about so many bytes, more where it goes fast (nextPiece). */
const TAIL = 1000, TAIL_BYTES = 150_000;
export const MORE_BYTES = 60_000, ALL_BYTES = 1_000_000;
export const nextPiece = (bytes: number, ms: number): number => Math.round(Math.max(MORE_BYTES, Math.min(ALL_BYTES, ms > 2500 ? (bytes * 2500) / ms : 3 * bytes)));
/** With no more new events than this since what's here, all of them are read; with more, what's here makes way for the end. */
const FAR = 5000, PAGE_BYTES = 600_000;
/** A host from before chat.events gave an end: a chat with more events than OLD_NEAR shows the last OLD_TAIL of them at
 *  once, and the rest is read after that, till all of it is here. */
const OLD_NEAR = 800, OLD_TAIL = 300;
/** the messages asked about at once, at most (chat.events' about) */
const ABOUT_MAX = 200;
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
/** A question's first line, with its title, in short: its links are their words. */
export const inShort = (q: { text: string; title?: string }, max = ASKED_MAX) => { const s = [...writtenOut(`${q.title ? `${unmarked(q.title)}: ` : ""}${unmarked(q.text.trim().split("\n")[0], true)}`).replace(/\s+/g, " ")]; return s.length > max ? `${s.slice(0, max - 1).join("")}…` : s.join(""); };
export const isEvent = (e: any): e is LogEvent => !!e && Number.isSafeInteger(e.seq) && e.seq >= 1 && typeof e.method === "string"
  && !!e.params && typeof e.params === "object" && typeof e.params.conversation === "string" && CHAT_ID_RE.test(e.params.conversation);

/** Why a call didn't give a result, in words. */
export const why = (r: Reply) => r.error?.message ?? (r.closed ? `that computer's connection closed (${r.closed.reason || r.closed.code})` : r.timeout ? "that computer didn't answer in time" : "no answer");
/** Whether a call went and its answer never came: it may have been done. */
const noAnswer = (r: Reply): { unsure?: true } => (!r.error && !r.unsent && (r.timeout || r.closed) ? { unsure: true } : {});

/** Where the person is, for the agent they write to: this browser's time zone, as it is now. */
const inZone = () => { const tz = tzHere(); return tz ? { tz } : {}; };

type In = { handle?: string; tags?: string[] };
/** What changed in the list: the rows new or not as they were, whole, and those gone; its number is one more than the last. */
type Change = { n: number; chats: ChatSummary[]; gone: string[]; /** all the archived ones, if those aren't as they were */ archived?: unknown };
const inOf = (a: { handle?: unknown; tags?: unknown }): In => ({ ...(typeof a.handle === "string" ? { handle: a.handle } : {}), ...(Array.isArray(a.tags) ? { tags: a.tags.filter((t): t is string => typeof t === "string") } : {}) });
export class HostChats {
  chats: ChatSummary[] = [];
  /** those that are archived there (none from a host that has no such thing) */
  archived: ArchivedChat[] = [];
  /** the number of the last chat.list asked for, and of the one `chats` is from */
  private listAsked = 0;
  private listGot = 0;
  /** how often the host has sent its list by itself */
  private pushed = 0;
  /** the chats made from here, each with the number of the last list asked for before it was: such a list says nothing of it */
  private made = new Map<string, { asked: number; chat: ChatSummary }>();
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

  constructor(private client: Caller, public on: { /** the host's list is taken as changes, and the events of the chats open here alone (for the one HostChats of a connection) */ less?: true; list?: () => void; /** what puts more of a conversation above what's here of it (earlier) */ put?: (conversation: string) => ((f: () => void) => void) | undefined; /** whether the person reads further up in what's here of it, which stays then, however much has come since */ stays?: (conversation: string) => boolean; change?: (conversation: string) => void; landed?: (conversation: string, text: string) => void; /** its words are the person's again, for the box; `mark`: as it was sent with; `sent`: when; `id`: its own */ back?: (conversation: string, text: string, mark?: number, sent?: number, id?: string) => void; /** …for it never reached the host, and won't */ unsent?: (conversation: string, text: string) => void; /** one taken back had begun before the host heard of it */ begun?: (conversation: string, text: string, theirs: boolean | undefined, was: "begun" | "ran") => void; /** …or the host is too old to hear of it (`theirs`: taken back on another page) */ old?: (conversation: string, text: string, theirs?: boolean) => void; shared?: Shared; /** a press signed, for that chat and message (press.ts) */ sign?: (p: Pressed, at: { chat: string; id: string }, text: string) => Promise<void> } = {}) {}

  /** The chats of a list this browser kept, till the host has said: the archived ones are marked in it. */
  asKept(l: ChatSummary[]) { this.chats = notArchived(l); this.archived = archivedIn(l); }

  /** A notification from the host (wire it to the connection's onNotify). */
  notify(method: string, params: unknown) {
    const p = params as { chats?: unknown; event?: unknown } | null;
    if (method === "chat.list" && Array.isArray(p?.chats)) { this.pushed++; this.chats = this.named(notArchived(p.chats)); this.archived = archivedIn((p as { archived?: unknown }).archived); for (const k of this.made.keys()) if (!this.chats.some((c) => c.id === k)) this.made.delete(k); this.askNames(); for (const k of this.convs.keys()) this.endCut(k); this.on.list?.(); return; }
    if (method === "chat.changed" && this.on.less) return this.changed(params as Change);
    if (method === "chat.event" && isEvent(p?.event)) {
      const e = p.event, c = this.convs.get(e.params.conversation as string);
      if (!c) return; // (not opened here: it's fetched when it is)
      if (e.seq === c.last + 1 && !c.loading) { this.takeIn(c, e); this.on.change?.(c.thread.id); this.settle(c.thread.id, false); }
      // (one that isn't the next: what's missing is fetched first; during a catch-up, it asks again once it's done)
      else if (e.seq > c.last) { if (c.loading) c.again = true; else void this.catchUp(e.params.conversation as string); }
    }
  }

  /** The list as changes (host/src/chats/list-changes.ts): the number of the last one that `chats` has; null: it has none.
   *  Those that come while the list is being asked for are kept: its answer may be from before them. */
  private listN: number | null = null;
  private early: Change[] = [];
  private listAsking = 0;
  private changed(x: Change) {
    if (!x || !Number.isSafeInteger(x.n) || !Array.isArray(x.chats) || !Array.isArray(x.gone)) return;
    if (this.listAsking) this.early.push(x);
    if (this.takeChange(x)) this.listSaid();
    // (one is missing: the whole list again, which may be on its way)
    else if (!this.listAsking && (this.listN === null || x.n > this.listN)) void this.refresh();
  }
  /** Whether `chats` is another list with it. */
  private takeChange(x: Change): boolean {
    if (this.listN === null || x.n !== this.listN + 1) return false;
    this.listN = x.n;
    // (one that was archived is in no list of the others any more: its row is marked, for pages that know nothing of that)
    const rows = x.chats.filter((c) => typeof c?.id === "string"), its = new Map(notArchived(rows).map((c) => [c.id, c])), gone = new Set([...x.gone, ...rows.filter((c) => !its.has(c.id)).map((c) => c.id)]), here = new Set(this.chats.map((c) => c.id));
    for (const k of gone) this.made.delete(k);
    if (Array.isArray(x.archived)) this.archived = archivedIn(x.archived);
    // (in the host's order: the one something happened in last is first)
    this.chats = this.named([...[...its.values()].filter((c) => !here.has(c.id)), ...this.chats.filter((c) => !gone.has(c.id)).map((c) => its.get(c.id) ?? c)]).sort((a, b) => b.updated - a.updated);
    return true;
  }
  /** Those kept while the list was asked for, once no answer is waited for: they're taken in their order, on a list that may
   *  be from before them; with one missing, the whole list is asked for again. Whether `chats` is another list with them. */
  private takeEarly(): boolean {
    let took = false;
    for (const x of this.early.sort((a, b) => a.n - b.n)) took = this.takeChange(x) || took;
    if (this.listN !== null && !this.listAsking && this.early.some((x) => x.n > this.listN!)) void this.refresh();
    return took;
  }
  private listSaid() { for (const k of this.convs.keys()) this.endCut(k); this.on.list?.(); }
  /** The chats whose events this window needs: those open here, and those looked at far back alone (`also`). Its host is told
   *  before their events are asked for, so that none falls between. */
  private beside = new Set<string>();
  private followed: string | null = null;
  private unfollowed = false;
  follow(also?: string) {
    if (also) this.beside.add(also);
    if (!this.on.less || !this.can.has("changes")) return;
    const conversations = [...new Set([...this.convs.keys(), ...this.beside])].sort(), key = conversations.join();
    if (key === this.followed) return;
    this.followed = key;
    void this.client.call("chat.follow", { conversations }).then((r) => {
      if (r.result) {
        // (it wasn't told when it should have been: what these chats have since is read)
        if (this.unfollowed) { this.unfollowed = false; for (const [k, c] of this.convs) if ((this.chats.find((x) => x.id === k)?.last ?? 0) > c.last) void this.catchUp(k); }
        return;
      }
      // (told again as it answers again: recheck, resume)
      if (this.followed === key) this.followed = null;
      this.unfollowed = true;
      if (r.error?.code === NO_METHOD) this.can = new Set([...this.can].filter((x) => x !== "changes"));
    });
  }

  /** The agents' names and what they're in, where the host's list doesn't say (one from before it did): asked for beside it. */
  private agents = new Map<string, In>();
  private saysNames = false;
  /** what a host said of one chat by itself (nowIn), with the number of the last list asked for before: names asked for by then are older */
  private told = new Map<string, { asked: number; now: In }>();
  /** What the host says it can do for its agents, that not every host can: "rename" (one that has a name for messages gets
   *  another), "lead" (a project's agents are told who coordinates it), "archive" (one can be put aside, off). */
  can: ReadonlySet<string> = new Set();
  private named(l: ChatSummary[]): ChatSummary[] {
    if (l.some((c) => c.handle || c.tags)) this.saysNames = true;
    return this.saysNames ? l : l.map((c) => ({ ...c, ...this.agents.get(c.id) }));
  }
  private heardNames(r: Reply | null) {
    const its = (r?.result as { agents?: unknown } | undefined)?.agents;
    if (Array.isArray(its)) this.agents = new Map(its.filter((x) => typeof x?.conversation === "string").map((x): [string, In] => [x.conversation, inOf(x)]));
  }
  private renamed = () => this.chats.map(({ handle: _h, tags: _t, ...c }) => ({ ...c, ...this.agents.get(c.id) }));
  /** (Such a host doesn't say when another browser changed them: asked again as its list changes, once in a while.) */
  private askingNames = false;
  private askNames() {
    if (this.saysNames || this.askingNames) return;
    this.askingNames = true;
    setTimeout(async () => {
      const n = this.listAsked, was = JSON.stringify([...this.agents]), r = await this.client.call("messages.list", {});
      this.askingNames = false;
      // (asked with the whole list meanwhile, or changed from here: that is newer)
      if (n !== this.listAsked || was !== JSON.stringify([...this.agents])) return;
      this.heardNames(r);
      if (was === JSON.stringify([...this.agents])) return;
      this.chats = this.renamed();
      this.on.list?.();
    }, 1000);
  }
  /** A chat's agent has this name now, and is in this: its host has just said so. */
  nowIn(conversation: string, a: { handle?: unknown; tags?: unknown }) {
    const now = inOf(a);
    this.agents.set(conversation, now); this.told.set(conversation, { asked: this.listAsked, now });
    this.chats = this.chats.map((c) => (c.id === conversation ? { ...c, ...now } : c));
  }

  /** The host's list, asked again. */
  async refresh(): Promise<string | null> {
    let pushed = 0;
    if (!this.listAsking++) this.early = [];
    const n = ++this.listAsked, [r, a] = await Promise.all([this.client.call("chat.list", this.on.less ? { changes: true } : {}).then((x) => { pushed = this.pushed; return x; }), this.saysNames ? null : this.client.call("messages.list", {})]).finally(() => { this.listAsking--; });
    this.unlisted = !r.result;
    if (!r.result) return why(r);
    // (one asked for after this has answered already: this is older, and would take a chat made since out of the list)
    if (n < this.listGot) { if (this.takeEarly()) this.listSaid(); return null; }
    this.listGot = n;
    this.heardNames(a);
    for (const [k, t] of this.told) if (n <= t.asked) this.agents.set(k, t.now); else this.told.delete(k);
    // (the host has sent its list since this one came: that is newer, with who is archived, and has the names that came now)
    if (pushed !== this.pushed) { if (!this.saysNames) this.chats = this.renamed(); }
    else {
      const l = notArchived((r.result as { chats?: unknown[] }).chats ?? []);
      this.archived = archivedIn((r.result as { archived?: unknown }).archived);
      const since = [...this.made].filter(([k, m]) => n <= m.asked && ![...l, ...this.archived].some((c) => c.id === k)).map(([k, m]) => this.chats.find((c) => c.id === k) ?? m.chat);
      this.chats = this.named([...since, ...l]);
    }
    for (const [k, m] of this.made) if (n > m.asked) this.made.delete(k);
    const at0 = (r.result as { n?: unknown }).n;
    this.listN = this.on.less && Number.isSafeInteger(at0) ? (at0 as number) : null;
    const can = (r.result as { can?: unknown }).can;
    this.can = new Set(Array.isArray(can) ? can.filter((x) => typeof x === "string") : []);
    const cm = (r.result as { claudeModels?: unknown }).claudeModels;
    if (Array.isArray(cm)) this.claudeModels = cm.filter((x): x is ClaudeModel => !!x && typeof x.id === "string" && typeof x.label === "string");
    const ms = (r.result as { modes?: Record<string, unknown> }).modes;
    this.modes = ms && typeof ms === "object" ? Object.fromEntries(Object.entries(ms).filter(([a, m]) => Object.hasOwn(AGENT_NAMES, a) && isModes(m))) : {};
    const at = r.result as { home?: unknown; work?: unknown; folder?: unknown };
    this.folder = typeof at.folder === "string" || at.folder === null ? (at.folder as string | null) : undefined;
    this.home = typeof at.home === "string" ? at.home : "";
    this.work = typeof at.work === "string" ? at.work : at.work === null ? null : "/";
    this.follow();
    this.takeEarly();
    this.listSaid();
    return null;
  }

  /** A conversation's thread, with everything the host has for it (fetched the first time, then kept current). */
  async open(conversation: string): Promise<Thread> {
    let c = this.convs.get(conversation);
    if (!c) {
      const title = this.chats.find((x) => x.id === conversation)?.title ?? "";
      c = { thread: newThread(conversation, title), last: 0, turnSeq: 0, loading: null, named: true };
      this.convs.set(conversation, c);
    }
    this.showDoubts(conversation);
    await this.catchUp(conversation);
    return c.thread;
  }

  /** A conversation as this browser kept it, shown before the host has answered; the host's own events come after it. */
  seed(conversation: string, k: KeptChat): Thread {
    let c = this.convs.get(conversation);
    if (!c) this.convs.set(conversation, (c = { thread: k.thread, last: k.last, turnSeq: k.turnSeq, loading: null, named: k.named, from: k.from, events: k.events, lead: k.lead }));
    this.showDoubts(conversation);
    this.follow();
    return c.thread;
  }
  /** The same, for a conversation already shown, still empty: into its own thread. One the host has answered already takes
   *  only what the host doesn't have: the files the person opened beside it, and the tabs they closed. */
  adopt(conversation: string, k: KeptChat) {
    const c = this.convs.get(conversation);
    if (!c) return;
    // (its Turns view, its stars and unread marks, which its host doesn't have, with what the person has chosen here meanwhile)
    const marks = k.thread.reader, now = c.thread.reader;
    if (marks) c.thread.reader = now ? { ...mergeReader(undefined, { ...now, w: undefined }, marks), ...(now.v ? { v: now.v } : {}) } : marks;
    if (c.last) return this.adoptFiles(conversation, k);
    // (what's kept is what its host said, to another page perhaps: one on its way from here that is in it is there)
    for (const x of k.thread.entries) if (x.kind === "user") c.sending?.delete(x.id);
    const mine = c.thread.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id));
    c.thread.entries = [...k.thread.entries, ...mine];
    // (a file opened beside it meanwhile stays)
    const files = c.thread.artifacts.filter((a) => !a.turn_id && !k.thread.artifacts.some((x) => x.id === a.id));
    c.thread.artifacts = [...k.thread.artifacts, ...files]; c.thread.closed = k.thread.closed; c.thread.applied_seq = k.thread.applied_seq; c.thread.asked = k.thread.asked; c.thread.given = k.thread.given;
    c.last = k.last; c.turnSeq = k.turnSeq; delete c.edge; c.named = k.named; c.from = k.from; c.events = k.events; c.lead = k.lead;
  }
  /** Take the cached file tabs without replaying any earlier messages into a live thread. */
  adoptFiles(conversation: string, k: KeptChat) {
    const c = this.convs.get(conversation);
    if (!c) return;
    const t = c.thread, was = k.thread.artifacts, own = t.artifacts.filter((a) => !a.turn_id), at = new Map(was.map((a, i) => [a.id, i]));
    const files = was.filter((a) => !a.turn_id && !t.artifacts.some((x) => x.id === a.id) && !own.some((x) => x.location === a.location && !!x.path && x.path === a.path));
    t.artifacts = [...files, ...t.artifacts].sort((a, b) => (at.get(a.id) ?? was.length) - (at.get(b.id) ?? was.length));
    const shut = [k.thread.closed, t.closed].flatMap((x) => (Array.isArray(x) ? x : [])).filter((id) => !own.some((a) => a.id === id) || t.closed?.includes(id));
    if (shut.length) t.closed = [...new Set(shut)];
  }
  /** What to keep of a conversation: null while a message in it hasn't reached the host. */
  kept(conversation: string): KeptChat | null {
    const c = this.convs.get(conversation);
    return !c || c.sending?.size ? null : { thread: c.thread, last: c.last, turnSeq: c.turnSeq, named: c.named, ...(c.from ? { from: c.from, events: c.events, lead: c.lead } : {}) };
  }
  /** What's here of a conversation if it isn't all of it: the event before the first, and the events since. */
  part(conversation: string): { from: number; events: readonly LogEvent[] } | null { const c = this.convs.get(conversation); return c?.from ? { from: c.from, events: c.events! } : null; }
  /** The last event in a conversation opened here (0: none yet). */
  lastOf(conversation: string): number { return this.convs.get(conversation)?.last ?? 0; }
  /** The person's messages on their way to it. */
  sending(conversation: string): UserEntry[] {
    const c = this.convs.get(conversation);
    return c?.sending?.size ? c.thread.entries.filter((x): x is UserEntry => x.kind === "user" && c.sending!.has(x.id)) : [];
  }
  /** One is let go: it was removed on the host. */
  close(conversation: string) { this.made.delete(conversation); this.told.delete(conversation); this.convs.delete(conversation); this.beside.delete(conversation); this.looks.delete(conversation); for (const p of this.of(conversation)) this.forget(p); }
  /** The conversations opened here. */
  opened(): string[] { return [...this.convs.keys()]; }
  thread(conversation: string): Thread | undefined { return this.convs.get(conversation)?.thread; }
  /** Whether its events are being read now. */
  reading(conversation: string): boolean { return !!this.convs.get(conversation)?.loading; }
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
  async answer(conversation: string, question: string, text: string, id: string, context?: OpenBeside, press?: Pressed): Promise<{ state: string } | { failed: string; unsure?: true }> {
    const place = this.place(conversation), of = press?.of ?? writer();
    let r: Reply;
    try {
      const no = await this.unsettled(conversation, place);
      if (no !== null) return { failed: no };
      place.early = false;
      await this.signed(press, conversation, id, text);
      // (by a page of its own account, as a message, known right before it goes)
      const not = notNow(of);
      if (not) return { failed: not };
      r = await this.change(conversation, "chat.answer", { question, id, text, ...(press?.stamp ? { signed: press.stamp } : {}), ...(context ? { context } : {}), ...inZone() }, { of: place, till: "known" });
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
   *  one that isn't here, or is far behind, only its end, with what that's about; what's before comes with earlier(), as
   *  the person goes there. */
  catchUp(conversation: string): Promise<void> {
    const c = this.convs.get(conversation);
    if (!c) return Promise.resolve();
    if (c.loading) return c.loading;
    this.follow();
    c.loading = (async () => {
      let whole = false, asked: Set<string> | null = null;
      try {
        do {
          c.again = false;
          [whole, asked] = this.can.has("end") || !this.listGot ? await this.toEnd(conversation, c) : [await this.onward(conversation, c), null];
        } while (c.again);
      } finally { c.loading = null; }
      this.endCut(conversation);
      this.on.change?.(conversation);
      this.settle(conversation, whole, asked);
      if (whole && !c.named && !c.from) void this.name(conversation, c);
      if (whole && c.from) { if (this.can.has("end")) void this.listFiles(c); else void this.rest(conversation, c); }
    })();
    return c.loading;
  }
  /** One page of a conversation's events: smaller ones where a reply is too big for the connection, down to one event.
   *  Null: it couldn't be read, and `problem` says why. */
  private async page(c: Conv, p: { max: number } & Record<string, unknown>): Promise<{ events: LogEvent[]; last: number; lead?: LogEvent[]; cut?: true; had?: string[]; brief?: true } | null> {
    for (let max = p.max; ; max = Math.max(1, Math.floor(max / 8))) {
      const r = await this.client.call("chat.events", { conversation: c.thread.id, ...p, max }), res = r.result as { events?: unknown[]; last?: unknown; lead?: unknown; cut?: unknown; had?: unknown; brief?: unknown } | undefined;
      if (!res) {
        if (r.error?.code === INTERNAL && max > 1) continue;
        c.problem = `Not all of this chat could be read: ${why(r)}`;
        return null;
      }
      c.problem = undefined;
      return { events: (res.events ?? []).filter(isEvent), last: typeof res.last === "number" ? res.last : 0, ...(Array.isArray(res.lead) ? { lead: res.lead.filter(isEvent) } : {}), ...(res.cut === true ? { cut: true } : {}), ...(res.brief === true ? { brief: true } : {}), ...(Array.isArray(res.had) ? { had: res.had.filter((x) => typeof x === "string") } : {}) };
    }
  }
  /** The host's record is shorter than what's here: it isn't the one this was read from. Read again. */
  private readAnew(c: Conv) {
    c.last = 0; c.turnSeq = 0; delete c.edge; c.named = true; c.from = 0; delete c.events; delete c.lead; delete c.files;
    c.thread.entries.splice(0, c.thread.entries.length, ...c.thread.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id)));
    c.thread.artifacts.splice(0, c.thread.artifacts.length, ...c.thread.artifacts.filter((a) => !a.turn_id)); // (the files the person opened beside it stay)
    c.thread.applied_seq = 0; delete c.thread.asked; delete c.thread.given;
  }
  /** The next event of one. */
  private takeIn(c: Conv, e: LogEvent) { this.ingest(c, e); if (c.from) c.events!.push(e); }
  /** From what's here on, a page after the other, to the host's last (true), or as far as it could be read. */
  private async onward(conversation: string, c: Conv, more: Record<string, unknown> = {}, last = 0): Promise<boolean> {
    // (a long one on a host that doesn't give an end: the last ones first)
    const has = Math.max(last, this.chats.find((x) => x.id === conversation)?.last ?? 0);
    if (!c.last && !this.can.has("end") && has > OLD_NEAR) {
      const r = await this.page(c, { after: has - OLD_TAIL, max: OLD_TAIL });
      if (!r) return false;
      if (r.events[0]?.seq === has - OLD_TAIL + 1) this.partly(c, has - OLD_TAIL, r.events, [], true);
    }
    for (;;) {
      const r = await this.page(c, { after: c.last, max: EVENTS_PAGE, ...more });
      if (!r) return false;
      if (r.last < c.last) { this.readAnew(c); continue; }
      const had = c.last;
      for (const e of r.events) if (e.seq === c.last + 1) this.takeIn(c, e);
      // (a page may be short of max when its events are big (the host keeps a page to a few MiB): ask again
      //  until the host's last is reached, or a page brings nothing new)
      if (r.last <= c.last || c.last === had) return r.last <= c.last;
    }
  }
  /** The end of one, and what became of its messages in doubt: whether it was read, and which of those were asked about. */
  private async toEnd(conversation: string, c: Conv): Promise<[boolean, Set<string> | null]> {
    for (;;) {
      const about = this.of(conversation).map((p) => p.id).slice(0, ABOUT_MAX), asked = new Set(about);
      const r = await this.page(c, { after: c.last, end: true, brief: true, max: TAIL, bytes: c.last ? PAGE_BYTES : TAIL_BYTES, ...(about.length ? { about } : {}) });
      if (!r) return [false, null];
      // (asked before the list said what this host can, as on a page just loaded: its answer says it. An older one gave the
      //  next events)
      if (!r.brief) {
        this.can = new Set([...this.can].filter((x) => x !== "end"));
        if (c.last || r.last <= OLD_NEAR) for (const e of r.events) if (e.seq === c.last + 1) this.takeIn(c, e);
        if (r.last === c.last) return [true, null];
        return [await this.onward(conversation, c, {}, r.last), null];
      }
      if (!this.can.has("end")) this.can = new Set([...this.can, "end"]);
      if (r.last < c.last) { this.readAnew(c); continue; }
      // (more than a page since, but not so many: all of them, so that nothing here goes)
      if (c.last && r.events.length && r.events[0].seq > c.last + 1 && (r.last - c.last <= FAR || this.on.stays?.(conversation))) {
        if (!(await this.onward(conversation, c, { brief: true, max: 2000, bytes: PAGE_BYTES }))) return [false, null];
        // (what it was asked about, which this end answered, has to be put in still)
        if (about.length) continue;
        return [true, asked];
      }
      if (r.events.length && r.events[0].seq > c.last + 1) this.partly(c, r.events[0].seq - 1, r.events, r.lead ?? [], true);
      else {
        for (const e of r.events) if (e.seq === c.last + 1) this.takeIn(c, e);
        // (one asked about that's before what's here)
        const here = new Set((c.lead ?? []).map((e) => e.seq)), more = (r.lead ?? []).filter((e) => c.from && e.seq <= c.from && !here.has(e.seq));
        if (more.length) this.partly(c, c.from!, c.events!, [...c.lead!, ...more]);
      }
      // (it's there, and what the log says of it was more than the answer held)
      for (const id of r.cut ? r.had ?? [] : []) { const p = this.sent.get(id); if (p && p.at !== undefined && !this.logged(p)) this.isThere(p); }
      return [r.last <= c.last, r.had || !about.length ? asked : null];
    }
  }
  /** Only a part of one is here: these events, after `from`, and before them those that they're about. What the page has
   *  beside them stays: a message on its way, the files, which of them are closed. `news`: they're newer than what's here. */
  private partly(c: Conv, from: number, events: LogEvent[], lead: LogEvent[], news = false) {
    const t = c.thread, was = new Map(t.artifacts.map((a) => [a.id, a])), n: Conv = { thread: newThread(t.id, t.title), last: 0, turnSeq: 0, loading: null, from, events: [], sending: c.sending };
    lead = lead.filter((e) => e.seq <= from).sort((a, b) => a.seq - b.seq);
    const begun = begunIn([...lead, ...events]), all = begunIn(events);
    for (const e of [...lead, ...events]) { for (const x of from ? cutOff(n.thread, e) : []) this.ingest(n, x); this.ingest(n, e); }
    // (one whose start isn't here: how long it took isn't known)
    for (const x of n.thread.entries) if (x.kind === "turn" && x.finished && !begun.has(x.turn_id)) x.started = x.finished;
    if (from) for (const x of n.thread.entries) if (x.kind === "turn" && !all.has(x.turn_id)) x.above = true;
    t.entries = [...n.thread.entries, ...t.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id))];
    // (a file written again since: put in its place anew, as apply does)
    if (news) for (const a of n.thread.artifacts) { const x = was.get(a.id); if (x) { if (a.id.startsWith("host:")) delete x.location; delete x.left; Object.assign(x, a); } }
    // (or its text, which the list of the files left out)
    else for (const a of n.thread.artifacts) { const x = was.get(a.id); if (x?.left && !a.left) { if (!x.body) x.body = a.body; delete x.left; } }
    t.artifacts = [...n.thread.artifacts.filter((a) => !was.has(a.id)), ...t.artifacts];
    t.applied_seq = n.thread.applied_seq;
    if (n.thread.asked) t.asked = { ...t.asked, ...n.thread.asked };
    if (n.thread.given) t.given = { ...t.given, ...n.thread.given };
    c.asking = n.asking; c.turnSeq = n.turnSeq; c.edge = n.edge; c.last = events.at(-1)?.seq ?? from; c.from = from; c.named = true;
    if (from) { c.events = events; c.lead = lead; } else { delete c.events; delete c.lead; }
    if (news) delete c.files;
  }
  /** The events up to `to`, about so many bytes of them, in order; and what they're about. Or why not. */
  private async before(c: Conv, to: number, bytes: number): Promise<{ from: number; events: LogEvent[]; lead: LogEvent[] } | string> {
    const end = this.can.has("end"), max = end ? 2000 : EVENTS_PAGE, r = await this.page({ ...c }, end ? { after: 0, before: to + 1, end: true, brief: true, max, bytes } : { after: Math.max(0, to - max), max: Math.min(max, to) });
    if (!r) return "its computer didn't give them";
    // (an older host's page is short of `max` where its events are big: the rest of it up to `to`)
    while (!end && r.events.length && r.events.at(-1)!.seq < to) {
      const at = r.events.at(-1)!.seq, m = await this.page({ ...c }, { after: at, max: to - at });
      if (!m) return "its computer didn't give them";
      if (m.events[0]?.seq !== at + 1) break;
      r.events.push(...m.events);
    }
    const events = r.events.filter((e) => e.seq <= to);
    if (events.at(-1)?.seq !== to || events.some((e, i) => i > 0 && e.seq !== events[i - 1].seq + 1)) return "its log there isn't what it was";
    return { from: events[0].seq - 1, events, lead: r.lead ?? [] };
  }
  /** More of one, before what's here: about `bytes` of it. Null: it came (or there's none); else why not. `put` does what
   *  puts it there (the page keeps what it shows in its place). */
  earlier(conversation: string, put = (f: () => void) => f(), bytes = MORE_BYTES): Promise<string | null> {
    const c = this.convs.get(conversation);
    if (!c?.from) return Promise.resolve(null);
    return (c.up ??= (async () => {
      // (what this host can isn't known yet, on a page just loaded: its answer to what came since says it)
      if (!this.can.has("end") && !this.listGot) {
        await this.catchUp(conversation);
        if (c.problem) return shortOf(c.problem);
        if (this.convs.get(conversation) !== c || !c.from) return null;
      }
      const to = c.from!, r = await this.before(c, to, bytes);
      if (typeof r === "string") return r;
      // (begun anew meanwhile, or here: not these)
      if (c.from === to && this.convs.get(conversation) === c) put(() => { this.partly(c, r.from, [...r.events, ...c.events!], [...c.lead!.filter((e) => e.seq <= r.from && !r.lead.some((x) => x.seq === e.seq)), ...r.lead]); this.endCut(conversation); });
      return null;
    })().finally(() => { c.up = undefined; }));
  }
  /** Its host is from before a chat's end could be asked for: it said so (one that hasn't answered yet: not known). */
  get older(): boolean { return this.listGot > 0 && !this.can.has("end"); }
  /** Only the end of it is here. */
  isPart(conversation: string): boolean { return !!this.convs.get(conversation)?.from; }
  /** All of one: what's before is read, a piece after the other, and put there at once. Null: it's here; else why not (what
   *  came before that is here then, and the next try goes on from it). */
  async whole(conversation: string, put = (f: () => void) => f()): Promise<string | null> {
    const c = this.convs.get(conversation);
    return c ? (c.wholly ??= this.wholeNow(conversation, put).finally(() => { c.wholly = undefined; })) : null;
  }
  private async wholeNow(conversation: string, put: (f: () => void) => void): Promise<string | null> {
    await this.catchUp(conversation);
    for (let c; (c = this.convs.get(conversation))?.from; ) {
      if (c.problem) return c.problem;
      await c.up;
      const its = c, start = c.from, parts: LogEvent[][] = [];
      let from = start, bytes = MORE_BYTES, lead: LogEvent[] = [], no: string | null = null;
      while (from) {
        const t0 = Date.now(), r = await this.before(c, from, bytes);
        if (this.convs.get(conversation) !== c) return null;
        if (typeof r === "string") { no = r; break; }
        parts.unshift(r.events); from = r.from; lead = [...r.lead, ...lead];
        bytes = nextPiece(bytes, Date.now() - t0);
      }
      // (more of it came meanwhile, or it began anew: what's needed of these, or all of it once more)
      const till = its.from;
      if (till && till <= start && from < till) put(() => {
        const seen = new Set<number>(), old = [...its.lead!, ...lead].filter((e) => e.seq <= from && !seen.has(e.seq) && seen.add(e.seq));
        this.partly(its, from, [...parts.flat().filter((e) => e.seq <= till), ...its.events!], old); this.endCut(conversation);
      });
      if (no !== null) { this.on.change?.(conversation); return no; }
    }
    this.on.change?.(conversation);
    return this.convs.get(conversation)?.problem ?? null;
  }
  /** …with all that went into its tools and came out. Null: it's here; else why not. */
  async complete(conversation: string, put = (f: () => void) => f()): Promise<string | null> {
    const no = await this.whole(conversation, put), c = this.convs.get(conversation);
    if (no !== null || !c) return no;
    return (c.filling ??= this.fillAll(c).finally(() => { c.filling = undefined; }));
  }
  private async fillAll(c: Conv): Promise<string | null> {
    const left = new Set<number>();
    for (const x of c.thread.entries) if (x.kind === "turn") for (const t of Object.values(x.tools)) for (const seq of [t.left?.in, t.left?.out]) if (seq) left.add(seq);
    if (!left.size) return null;
    let no: string | null = null, at = 0;
    for (const seq of [...left].sort((a, b) => a - b)) {
      if (seq <= at) continue;
      const r = await this.page({ ...c }, { after: seq - 1, max: EVENTS_PAGE });
      if (this.convs.get(c.thread.id) !== c) return null;
      if (r?.events[0]?.seq !== seq) { no = "its computer didn't give what its tools gave"; break; }
      for (const e of r.events) { at = e.seq; if (left.has(e.seq)) fillIn(c.thread, e); }
    }
    this.on.change?.(c.thread.id);
    return no;
  }
  /** Whether its agent's files are still to be listed: not all of them are here. */
  listing(conversation: string): boolean { const c = this.convs.get(conversation); return !!c?.from && !c.files; }
  /** …on a host that doesn't give an end, by itself: then its messages in doubt are known too. */
  private async rest(conversation: string, c: Conv) {
    if (c.resting) return;
    c.resting = true;
    try {
      const no = await this.whole(conversation, this.on.put?.(conversation));
      if (this.convs.get(conversation) !== c) return;
      if (no !== null) { c.problem ??= `Not all of this chat could be read: ${no}`; this.on.change?.(conversation); } else if (!c.from) this.settle(conversation, !c.loading);
    } finally { c.resting = false; }
  }
  /** Its agent's files, where only its end is here. */
  private async listFiles(c: Conv) {
    if (c.files !== undefined) return;
    c.files = false;
    const r = await this.client.call("chat.files", { conversation: c.thread.id }), l = (r.result as { files?: unknown } | undefined)?.files;
    if (!Array.isArray(l)) { delete c.files; return; }
    if (!c.from || c.files === undefined) return;
    c.files = true;
    // (one that came after what's here comes with its event, which shows it in its turn)
    const had = new Set(c.thread.artifacts.map((a) => a.id)), more = foldEvents(c.thread.id, "", "claude", l.filter(isEvent).filter((e) => e.seq <= c.last), true).artifacts.filter((a) => !had.has(a.id));
    if (more.length) c.thread.artifacts = [...more, ...c.thread.artifacts];
    this.on.change?.(c.thread.id);
  }
  /** An event whole, whose tool's input or output was left out: put in its place where the chat has it. Null, or why not. */
  async fill(conversation: string, seq: number): Promise<string | null> {
    const r = await this.client.call("chat.body", { conversation, seq }), e = (r.result as { event?: unknown } | undefined)?.event, c = this.convs.get(conversation);
    if (!isEvent(e) || e.seq !== seq || e.params.conversation !== conversation) return r.result ? "it isn't there any more" : why(r);
    if (!c) return null;
    for (const l of [c.events, c.lead]) { const i = l?.findIndex((x) => x.seq === seq) ?? -1; if (i >= 0) l![i] = e; }
    fillIn(c.thread, e);
    return null;
  }
  /** A chat kept by a page from before its messages said which turn they ran in: they do once its log is read again, once. */
  private async name(conversation: string, c: Conv) {
    if (c.naming) return;
    c.naming = true;
    try {
      const log: LogEvent[] = [];
      for (let max = EVENTS_PAGE; (log.at(-1)?.seq ?? 0) < c.last; ) {
        const at = log.at(-1)?.seq ?? 0, r = await this.client.call("chat.events", { conversation, after: at, max });
        if (this.convs.get(conversation) !== c || c.named) return;
        if (!r.result && r.error?.code === INTERNAL && max > 1) { max = Math.max(1, Math.floor(max / 8)); continue; }
        for (const e of ((r.result as { events?: unknown[] } | undefined)?.events ?? []).filter(isEvent)) if (e.seq === (log.at(-1)?.seq ?? 0) + 1) log.push(e);
        // (not all of it: the next time it's read)
        if ((log.at(-1)?.seq ?? 0) === at) return;
      }
      const its = new Map(new HostChats({ call: async () => ({}) }).fold(newThread(conversation, ""), log).entries.flatMap((x) => (x.kind === "user" ? [[x.id, x] as const] : [])));
      for (const x of c.thread.entries) {
        const y = x.kind === "user" ? its.get(x.id) : undefined;
        if (x.kind !== "user" || !y) continue;
        if (y.ran) x.ran = y.ran; else delete x.ran;
        if (y.tried) x.tried = y.tried; else delete x.tried;
      }
      c.named = true;
      this.on.change?.(conversation);
    } finally { c.naming = false; }
  }

  /** After the connection comes back: what was taken back is said first of all, then the list, and each open conversation's
   *  events since; and those with a message in doubt, open or not. */
  async resume() {
    this.looks.clear();
    // (what was said on the connection before: a host that began anew counts its list's changes from the start)
    this.followed = this.listN = null;
    this.early = [];
    for (const p of this.sent.values()) { p.refused = false; p.looks = 0; }
    await this.look([...this.sent.values()], [...this.convs.keys()]);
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
    this.follow();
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
  private into = false;
  private anew = false;
  /** What was taken back among these is said; then the list and these chats are read, and those of the ones in doubt. */
  private async look(l: Sent[], chats: string[] = []) {
    this.hear();
    await Promise.all(l.filter((p) => p.taken).map((p) => this.say(p)));
    const doubts = () => l.filter((p) => p.at !== undefined && this.sent.get(p.id) === p).map((p) => p.conversation);
    // (a list that doesn't come holds up no chat that's open here)
    const now = new Set([...chats, ...doubts().filter((k) => this.convs.has(k))]);
    await Promise.all([...[...now].map((k) => this.open(k)), this.refresh().then(() => Promise.all([...new Set(doubts())].filter((k) => !now.has(k) && this.chats.some((c) => c.id === k)).map((k) => this.open(k))))]);
  }

  /** A new conversation. `key`: the same one again gives the one it made, when the answer was lost on the way. `install`: the
   *  person chose that agent with the size of its installation before them (only to a host that says one). */
  async create(agent: AgentKind, title = "", key?: string, install = false): Promise<{ id: string; agent: AgentKind; title: string } | { failed: string }> {
    const r = await this.client.call("chat.create", { agent, title, ...(key ? { key } : {}), ...(install ? { install } : {}) });
    const c = (r.result as { conversation?: ChatSummary } | undefined)?.conversation;
    if (!c?.id) return { failed: why(r) };
    // (it's there, though the list asked for now doesn't come, or one asked for before it was made comes after)
    this.made.set(c.id, { asked: this.listAsked, chat: c });
    if (!this.chats.some((x) => x.id === c.id)) this.chats = [c, ...this.chats];
    await this.refresh();
    return { id: c.id, agent: c.agent ?? agent, title: c.title ?? title };
  }

  /** The person presses Send (or answers `q`, as its card shows it): what this page has of the chat now. `id`: the message's,
   *  known already: signed at once. */
  press(conversation: string, text?: string, id?: string, q?: Question): Pressed {
    // (nothing in yet, and it was begun as a part of it only, or is still being read: not loaded)
    const c = this.convs.get(conversation), p: Pressed = { of: writer(), pressed: Date.now(), answered: answers(c && !(c.last === 0 && (c.loading || c.problem !== undefined || !c.named)) ? c.thread : undefined, c?.last ?? 0, q) };
    if (text !== undefined && id !== undefined) void this.on.sign?.(p, { chat: conversation, id }, text);
    return p;
  }
  /** …signed by now, or it goes without. */
  private async signed(p: Pressed | undefined, chat: string, id: string, text: string) {
    if (!p || p.stamp || !this.on.sign) return;
    await Promise.race([this.on.sign(p, { chat, id }, text), new Promise<void>((r) => setTimeout(r, SIGN_MS))]);
  }

  /** Send the person's message: it starts a turn, is steered into the running one (steer, when the agent takes it),
   *  or waits for the next. `id`: the message's own id, to send the same message again harmlessly. `turn`: the one it's to
   *  be steered into (default: the one running); it goes into no other, and starts none. `context`: what's open beside the
   *  chat, for its agent. `press`: the person's press it goes by (none: it isn't signed). */
  async send(conversation: string, text: string, o: { steer?: boolean; turn?: string; id?: string; mark?: number; place?: Place; context?: OpenBeside; press?: Pressed } = {}): Promise<SendOutcome> {
    // (one that goes again keeps its place: those made after it wait for it, and it for no choice made since)
    const again = o.id === undefined ? undefined : this.sent.get(o.id)?.place, place = again ?? o.place ?? this.place(conversation);
    if (o.place && o.place !== place) this.order.over(o.place);
    const not = (failed: string, id: string) => { this.notSent(place); return { failed, id }; };
    const tried = o.id === undefined ? undefined : this.sent.get(o.id), doubted = tried?.at !== undefined ? tried : undefined;
    const no = again ? null : await this.unsettled(conversation, place);
    // (one in doubt that was taken back while it waited for the setting, or its host had it after all: it doesn't go)
    if (doubted && (this.sent.get(doubted.id) !== doubted || doubted.at === undefined)) { doubted.going = false; this.notSent(place); return { state: this.entry(doubted) ? "sent" : "withdrawn", id: doubted.id }; }
    if (no !== null) { if (doubted) { doubted.going = false; this.on.change?.(conversation); } return not(no, o.id ?? this.idFor(conversation, text)); }
    const id = o.id ?? this.idFor(conversation, text), had = this.sent.get(id), t = this.convs.get(conversation)?.thread;
    const runs = this.turnIn(conversation), turn = o.steer ? o.turn ?? runs : undefined;
    let p = had;
    if (!p || p.at === undefined) {
      if (t && turn !== runs && o.steer) return not(TURN_OVER, id);
      const full = this.full(text);
      if (full) return not(full, id);
      if (p) this.forget(p);
      // (the same words again, under the id they had: signed once)
      const press = p?.press?.stamp ? p.press : o.press;
      this.sent.set(id, (p = { of: writer(), conversation, id, text, at: Date.now(), ...(press ? { press } : {}), ...(o.steer && (turn || !t) ? { steer: true as const } : {}), ...(turn ? { turn } : {}), ...(o.mark === undefined ? {} : { mark: o.mark }), ...(o.context ? { context: o.context } : {}) }));
    }
    // (shown at once; its own event from the host then says where it goes)
    if (this.show(p)) this.on.change?.(conversation);
    p.going = true;
    // (one in doubt says so, and isn't offered to be sent again meanwhile)
    if (p.doubt) this.on.change?.(conversation);
    p.place = place; p.n = place.n;
    // (…but looks anew at who is before it)
    if (again) place.after = this.order.earlier(place);
    place.way = undefined; place.lost = place.early = false;
    // (guidance whose turn is over is refused, most likely: what was written after it doesn't go before that's known)
    place.asks = () => !!p.refused || this.over(p);
    let held = "";
    const passed = p.passed;
    const wait = this.order.turn(place, "ready");
    if (wait) {
      if (!(await wait)) held = "the message before it has no answer yet";
      this.hear();
      // (taken back while it waited, or the host had it after all)
      if (this.sent.get(id) !== p || p.at === undefined) { p.going = false; return { state: this.entry(p) ? "sent" : "withdrawn", id }; }
    }
    // (nor does it go without one before it that was given back meanwhile)
    const without = !held && (place.after.some((x) => x.gave) || (!!p.passed && !passed));
    if (without) held = "the message before it wasn't sent";
    if (!held) await this.signed(p.press, conversation, id, text);
    // (a message is sent by a page of its own account, known right before it goes)
    if (!held) for (const t = Date.now(); mayGo(p.of) === null && Date.now() - t < 10_000 && this.sent.get(id) === p && p.at !== undefined; ) await new Promise((r) => setTimeout(r, 100));
    // (taken back in those waits, or the host had it after all: as above)
    if (!held && (this.sent.get(id) !== p || p.at === undefined)) { p.going = false; return { state: this.entry(p) ? "sent" : "withdrawn", id }; }
    held ||= notNow(p.of);
    place.after = [];
    // (its turn ended while it waited: as if the host had said so)
    const late = !held && !!wait && !!p.turn && !!this.convs.get(conversation)?.thread && this.over(p);
    if (!held && !late) this.order.gone(place);
    const r: Reply = held ? { closed: { code: 1006, reason: held }, unsent: true }
      : late ? { error: { code: 0, message: TURN_OVER } }
      : await this.client.call("chat.send", { conversation, id, text, ...(o.steer ? { steer: true } : {}), ...(p.turn ? { turn: p.turn } : {}), ...(p.context ? { context: p.context } : {}), ...(p.press?.stamp ? { signed: p.press.stamp } : {}), ...inZone() });
    p.going = false;
    if (p.doubt) this.on.change?.(conversation);
    // (too late there, on a busy host say, isn't its no: it goes again as one without an answer does, its first time too)
    const tooLate = r.error?.code === LATE && this.sent.get(id) === p && p.at !== undefined && (p.late = (p.late ?? 0) + 1) < LATE_MAX;
    if (tooLate) p.doubt = true;
    if (!p.doubt && (r.error || r.unsent)) place.gave = true;
    // (asked for from a page that didn't hear the answer: no page has its words, and it goes back, with those after it)
    const never = (r.result as { state?: string } | undefined)?.state === "withdrawn" && !!p.doubt && this.sent.get(id) === p && p.at !== undefined && !(had && had !== p) && !!this.on.shared && !this.on.shared.fates().has(id);
    if (never) { place.gave = true; this.goesBack(p); }
    // (whether it's there isn't known: those after it wait till the host's log has been read)
    if (!(r.result as { state?: string } | undefined)?.state && (p.doubt || !(r.error || r.unsent))) this.order.missed(place); else this.settled(p);
    const state = (r.result as { state?: string } | undefined)?.state;
    // (settled meanwhile: its event came, though its answer may not have; or it was taken back elsewhere)
    if (this.sent.get(id) !== p) return this.entry(p) ? { state: state ?? "sent", id }
      // (or its conversation is gone, and the host says so)
      : r.error || r.unsent ? { failed: why(r), id } : { state: "withdrawn", id };
    // (taken back here meanwhile: what the host says to that counts)
    if (p.at === undefined) return { state: "withdrawn", id };
    if (never) { this.giveBack(p); return { unsure: "it isn't there", id }; }
    if (state === "withdrawn") {
      this.wentBack(p);
      this.forget(p, "back");
      this.unshow(p);
      // (these are words from the box, whose first sending was taken back elsewhere: a message of their own)
      return had && had !== p ? this.send(conversation, text, { steer: o.steer, turn: o.turn, mark: o.mark, context: p.context, ...(p.press ? { press: { of: p.press.of, pressed: p.press.pressed, answered: p.press.answered } } : {}) }) : { state, id };
    }
    if (state) {
      this.landed(p);
      const e = this.entry(p);
      if (e?.doubt) { delete e.doubt; this.on.change?.(conversation); }
      return { state, id };
    }
    // (refused, or it never left: not sent, for certain. Its id is kept for the same words sent again)
    if (!p.doubt && (r.error || r.unsent)) {
      p.sent = p.at;
      delete p.at;
      // (another page may send it again from there: then what that one knows of it counts)
      p.boxed = true;
      this.on.shared?.failed?.({ of: p.of, conversation, id, text: p.text, sent: p.sent, press: p.press });
      this.trim((x) => x.at === undefined && !x.taken);
      this.unshow(p);
      return { failed: held || why(r), id };
    }
    // (it went, or may have, now or before: it stays in sight, in doubt, until the host has said)
    if (!r.unsent) p.doubt = true;
    const e = this.entry(p);
    if (e && !e.doubt) { e.doubt = true; this.on.change?.(conversation); }
    // (it was to go again and didn't: decided anew; one before it that was given back has marked it, so it's the person's)
    if (held) void this.catchUp(conversation);
    if (!r.error) return { unsure: why(r), id };
    if (tooLate) { void this.catchUp(conversation); return { unsure: why(r), id }; }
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
    return l.length >= UNSURE_MAX || l.reduce((n, p) => n + p.text.length, text.length) > UNSURE_CHARS ? `${l.length} messages to that computer have no answer yet` : null;
  }
  /** The turn that runs in a conversation, as far as it's read here. */
  turnIn(conversation: string): string | undefined { const t = this.convs.get(conversation)?.thread; return t && runningTurn(t, "agent")?.turn_id; }
  /** Whether a turn runs in a conversation: as the host's list says, or the log read here, if a turn began or ended in it
   *  since that list (each row says how far its log went; the list may come a while after). */
  runs(conversation: string): boolean {
    const s = this.chats.find((x) => x.id === conversation), edge = this.convs.get(conversation)?.edge;
    return s?.last !== undefined && edge && edge.seq > s.last ? edge.runs : !!s?.running;
  }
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
    c.thread.entries.push({ kind: "user", id: p.id, text: p.text, mode: p.steer && !this.over(p) ? "steer" : "sent", time: p.at, ...(p.doubt ? { doubt: true as const } : {}) });
    (c.sending ??= new Set()).add(p.id);
    return true;
  }
  /** …and no longer (if the host has it after all, its event brings it back). */
  private unshow(p: Sent) {
    const c = this.convs.get(p.conversation);
    if (c?.sending?.delete(p.id)) { c.thread.entries = c.thread.entries.filter((x) => !(x.kind === "user" && x.id === p.id)); this.on.change?.(p.conversation); }
  }
  /** The sends in doubt that aren't shown yet (the conversation was opened after them, or the page was loaded again). */
  private showDoubts(conversation: string) { for (const p of this.of(conversation)) this.show(p); }

  /** What is to be done about a message. `read`: the host's log has just been read to its end. */
  private next(p: Sent, read: boolean): "there" | "tell" | "again" | "back" | "wait" {
    // (one taken back that came all the same, waiting behind a turn perhaps: the host is told at once)
    if (this.logged(p)) return p.taken ? "tell" : "there";
    // (the host could still get it from a frozen connection, if it takes what comes late)
    if (p.at === undefined || p.going || p.giving || p.there || !read || !this.client.dated) return "wait";
    return p.refused || p.passed || mayGo(p.of) === false || Date.now() - p.at >= RESEND_MS || this.over(p) ? "back" : "again";
  }
  /** …for each of a conversation, in the order they were sent, and done. */
  private settle(conversation: string, end: boolean, asked: ReadonlySet<string> | null = null) {
    if (end) this.hear();
    // (`end`: its log was read to its end. With only a part of it here, that says of none that it never came, but of those
    //  the host was asked about, `asked`)
    const part = !!this.convs.get(conversation)?.from, known = (p: Sent) => end && (!part || !!asked?.has(p.id));
    // (those that are there first: what was sent before one of them no longer goes by itself)
    for (const p of this.of(conversation)) if (this.next(p, known(p)) === "there") this.landed(p);
    let back: Sent | undefined;
    for (const p of this.of(conversation)) {
      const x = this.next(p, known(p));
      if (x === "tell") void this.say(p);
      // (one after a message that is given back doesn't go without it)
      else if (x === "back" || (x === "again" && back)) { this.giveBack(p, x === "again" ? back : undefined); back = p; }
      else if (x === "again") void this.sendAgain(conversation, p.id);
      // (nothing more will be known by itself: those after it don't wait for that)
      else if (known(p) && !p.going && !p.giving) this.settled(p);
    }
  }
  /** Its words are the person's again: on one page only, the first to ask (in the order they were sent), and once the host,
   *  asked for it by its id, says that it never had it. `after`: only as the one before it is given back. */
  private giveBack(p: Sent, after?: Sent) {
    p.giving = true;
    this.given = this.given.then(async () => {
      const mine = () => this.sent.get(p.id) === p && p.at !== undefined;
      let how: Fate | "busy" | undefined, was: "there" | "never" | "unknown" = "unknown", free: Claim["free"], wrote = false;
      try {
        // (the one before it is there: this one goes then. It isn't known: nor is this one)
        if (!mine() || (after && !after.gave)) return;
        ({ how, free } = await this.on.shared?.claim(p.id).catch((): Claim => ({})) ?? {});
        if (!how && mine() && !this.logged(p)) { p.asked = true; this.on.shared?.asks?.(p); was = await this.whether(p); }
        how ??= this.on.shared?.fates().get(p.id);
        if (!how && was === "never" && mine() && !this.logged(p)) { this.gives(p); wrote = true; }
      } finally {
        p.giving = p.asked = false;
        free?.(wrote);
        if (after && !after.gave && mine() && !this.sent.has(after.id)) void this.catchUp(p.conversation);
      }
      if (!mine()) return;
      if (this.logged(p)) return this.landed(p);
      if (how === "busy") return this.settled(p);
      if (how) return this.elsewhere(p.id, how);
      if (was === "there") { await this.catchUp(p.conversation); if (mine()) this.isThere(p); return; }
      if (was === "unknown") return this.settled(p);
      this.gives(p);
    }).catch(() => {});
  }
  /** One is the person's again, or will be: neither it nor what was sent after it goes by itself any more, also once the
   *  page is loaded again, nor on another page. Written before its words are in the box. */
  private goesBack(p: Sent) {
    const l = this.of(p.conversation), its = l.slice(l.indexOf(p)).filter((x) => x.at !== undefined);
    for (const x of its) x.passed = true;
    if (p.at !== undefined) this.on.shared?.stay?.(its.map((x) => x.id), p.conversation, p.at);
  }
  /** One went back to the box on another page: what was sent after it there or here doesn't go by itself either. */
  private wentBack(p: Sent) { if (p.at !== undefined && this.on.shared?.stays?.().has(p.id)) this.goesBack(p); }
  private gives(p: Sent) {
    this.goesBack(p);
    if (p.place) p.place.gave = true;
    p.gave = true;
    this.take(p);
    this.forget(p, "back");
    this.on.unsent?.(p.conversation, p.text);
  }
  /** Whether the host ever had it: asked by its id, and if it hadn't, it won't take it any more. */
  private async whether(p: Sent): Promise<"there" | "never" | "unknown"> {
    const r = await this.client.call("chat.cancel", { conversation: p.conversation, id: p.id }, 6000), state = (r.result as { state?: string } | undefined)?.state;
    return state === "started" ? "there" : state === "withdrawn" ? "never" : "unknown";
  }
  /** The host says it has it, whether or not what's read here of its log does. */
  private isThere(p: Sent) {
    this.convs.get(p.conversation)?.sending?.delete(p.id);
    const e = this.entry(p);
    if (e?.doubt) { delete e.doubt; this.on.change?.(p.conversation); }
    this.landed(p);
  }
  private given: Promise<void> = Promise.resolve();
  /** What became of one on another page of this browser: so it is here, and nothing is said of it nor put in a box. */
  elsewhere(id: string, how: Fate) {
    const p = this.sent.get(id);
    // (one this page is asking its host for: what that says is what counts)
    if (!p || p.asked) return;
    if (how !== "there") this.wentBack(p);
    if (how === "back") { this.unshow(p); this.forget(p); }
    // (its event comes, or came: until then it stays in sight, and isn't sent)
    else if (how === "there") { if (p.at !== undefined && !p.there) { p.there = true; this.settled(p); if (this.client.dated) void this.catchUp(p.conversation); } }
    else if (!p.taken) { delete p.at; p.doubt = false; p.taken = p.theirs = true; this.settled(p); this.unshow(p); if (this.client.dated) void this.say(p); }
  }
  /** …of each, as the browser's record has it now. (One taken back here that isn't in it, for two pages wrote at once, is
   *  written again.) */
  hear() {
    if (!this.on.shared || !this.sent.size) return;
    const all = this.on.shared.fates(), stay = this.on.shared.stays?.(), behind = this.on.shared.behind?.();
    for (const p of [...this.sent.values()]) { if (p.at !== undefined && (stay?.has(p.id) || behind?.(p.conversation, p.at))) p.passed = true; const how = all.get(p.id); if (how) this.elsewhere(p.id, how); else if (p.taken) this.on.shared.share(p, "taken"); }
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
    // (from the press on, also while a setting is still on its way: a second press sends nothing)
    p.going = true;
    this.on.change?.(conversation);
    return this.send(conversation, p.text, { id, steer: p.steer, turn: p.turn });
  }
  /** Whether one in doubt is on its way again. */
  goesAgain(id: string): boolean { const p = this.sent.get(id); return !!p?.doubt && !!p.going; }
  /** The person takes back a message in doubt: its words are theirs at once (on.back), and the host is told. */
  async takeBack(conversation: string, id: string): Promise<{ was: Told; text: string } | null> {
    const p = this.sent.get(id);
    if (p?.at === undefined || p.giving) return null;
    if (this.on.shared) p.giving = true; // (it doesn't go again meanwhile)
    const { how, free } = await this.on.shared?.claim(id, true).catch((): Claim => ({})) ?? {};
    try {
      p.giving = false;
      if (this.sent.get(id) !== p || p.at === undefined) return null;
      // (its host has it, as another page knows: too late, and it stays in the chat)
      if (how === "busy") return null;
      if (how) { this.elsewhere(id, how); return how === "there" ? { was: await this.began(p), text: p.text } : null; }
      this.take(p);
    } finally { p.giving = false; free?.(p.at === undefined); }
    const was = await this.tell(p);
    if (was === "old") this.toldOld(p);
    return { was, text: p.text };
  }
  /** …and one its host has, that waits there: the words are in the box first, so they're somewhere whatever the host says. */
  async takeWaiting(conversation: string, id: string): Promise<{ was: Told; text: string } | null> {
    const e = this.convs.get(conversation)?.thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === id);
    if (e?.mode !== "queued" || this.sent.has(id)) return null;
    const p: Sent = { of: writer(), conversation, id, text: e.text };
    this.sent.set(id, p);
    this.take(p);
    const was = await this.tell(p);
    // (as `next` has it for one that came all the same: told again, once it answers)
    return { was, text: p.text };
  }
  // (its words first, then what the other pages go by: the page writes that only once it has them)
  private take(p: Sent) { this.settled(p); p.sent = p.at; delete p.at; p.doubt = false; p.taken = true; this.unshow(p); this.on.back?.(p.conversation, p.text, p.mark, p.sent, p.id); this.on.shared?.share(p, "taken"); }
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
    const t = this.convs.get(p.conversation)?.thread, e = this.logged(p) && this.entry(p);
    if (!t || !e) return !t && this.chats.some((c) => c.id === p.conversation && c.running) ? "begun" : "ran";
    const runs = runningTurn(t, "agent");
    // (its host said which turn has it: guidance too, which may have waited for a later one than it was for)
    if (e.in_turn) return runs?.turn_id === e.in_turn ? "begun" : "ran";
    const its = p.steer ? runs : t.entries.slice(t.entries.indexOf(e)).find((x) => x.kind === "turn");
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
  /** A message whose fate isn't known, from before the page was loaded again, or sent otherwise (an answer to a question):
   *  in doubt since `at`, or in the box. `press`: it waited in a new chat, and goes by that press, signed as it goes. */
  unanswered(conversation: string, text: string, id: string, at?: number, steer?: boolean, passed?: boolean, turn?: string, mark?: number, of = writer(), signed?: Stamp, press?: Pressed) {
    if (this.sent.has(id)) return;
    const p: Sent = { of, ...(press ? { press } : signedBefore(of, signed)), conversation, id, text, ...(at === undefined ? { boxed: true as const } : { at, doubt: true }), ...(steer ? { steer: true as const } : {}), ...(turn ? { turn } : {}), ...(passed ? { passed: true as const } : {}), ...(mark === undefined ? {} : { mark }) };
    this.sent.set(id, p);
    this.show(p);
  }
  /** …and one taken back. */
  keepTaken(conversation: string, text: string, id: string, told?: boolean, of = writer()) { if (!this.sent.has(id)) this.sent.set(id, { of, conversation, id, text, taken: true, ...(told ? { told: true as const } : {}) }); }
  /** Whether a message in it is in doubt. */
  inDoubt(conversation: string, id: string): boolean { const p = this.sent.get(id); return p?.conversation === conversation && !!p.doubt; }
  /** Whether what the host says next may be that it has a message of this conversation which got no answer. */
  waitsForAnswer(conversation: string): boolean { return this.of(conversation).some((p) => p.doubt || !p.going); }
  /** The messages whose fate isn't known, in the order they were sent, for the page to keep as it goes; on their way too. */
  unansweredAll(): { of: string; conversation: string; id: string; text: string; at?: number; steer?: true; turn?: string; passed?: true; boxed?: true; sent?: number; signed?: Stamp }[] {
    return [...this.sent.values()].filter((p) => !p.taken).map(({ of, conversation, id, text, at, steer, turn, passed, boxed, sent, press }) => ({ of, conversation, id, text, ...(press?.stamp ? { signed: press.stamp } : {}), ...(boxed ? { boxed } : {}), ...(at === undefined && sent !== undefined ? { sent } : {}), ...(at === undefined ? {} : { at }), ...(steer ? { steer } : {}), ...(turn ? { turn } : {}), ...(passed ? { passed } : {}) }));
  }
  /** …and those taken back that the host hasn't confirmed. */
  takenAll(): { of: string; conversation: string; id: string; text: string; told?: true }[] {
    return [...this.sent.values()].filter((p) => p.taken).map(({ of, conversation, id, text, told }) => ({ of, conversation, id, text, ...(told ? { told } : {}) }));
  }

  /** A turn whose agent's program couldn't be installed, tried again. (false: it was already, or there's nothing to.) `install`: as for a new
   *  one, where another agent was chosen since. `to`: whose its messages will be, as the person read it: the host sends them to
   *  no other. */
  async retry(conversation: string, turn: string, install = false, to?: { agent: string; model?: string }): Promise<boolean | { failed: string }> { const r = await this.change(conversation, "chat.retry", { turn, ...(install ? { install } : {}), ...to }, { till: "known" }), x = r.result as { retried?: unknown } | undefined; return x ? x.retried === true : { failed: why(r) }; }
  /** Stop. `turn`: the one the person saw running as they pressed (a later one goes on); none: whatever runs. */
  async interrupt(conversation: string, turn?: string, of?: Place): Promise<string | null> { const r = await this.change(conversation, "chat.interrupt", turn ? { turn } : {}, { of, till: turn ? "gone" : "known", must: !of }); return r.result ? null : why(r); }
  /** Whether a conversation's agent would still be told to go on with this turn: its last, cut off, and not by the person;
   *  or it goes on by itself. */
  mayGoOn(conversation: string, turn: Turn): boolean { const c = this.chats.find((x) => x.id === conversation), s = stoppedOf(c); if ((s?.again || s?.paused) && s.turn === turn.turn_id && turn.cut?.by !== "person") return true; return !!c?.cut && !c.running && c.cut.turn === turn.turn_id && c.cut.by !== "person" && turn.cut?.by !== "person"; }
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
  async set(conversation: string, change: { title?: string; model?: string; effort?: string; mode?: string; from?: string; folder?: string; temperature?: number | ""; maxSteps?: number | ""; agent?: AgentKind; install?: true }): Promise<string | null> {
    const r = await this.change(conversation, "chat.set", change, { till: Object.keys(change).join() === "title" ? "gone" : "kept" });
    if (!r.result) { if (change.from !== undefined) await this.refresh(); return why(r); }
    // (as the host has it now, though the list doesn't come)
    const now = (r.result as { conversation?: ChatSummary }).conversation;
    if (now) this.chats = this.chats.map((c) => (c.id === conversation ? { ...c, agent: now.agent ?? c.agent, model: now.model, effort: now.effort, mode: now.mode, folder: now.folder, temperature: now.temperature, maxSteps: now.maxSteps } : c));
    await this.refresh();
    // (a host from before modes takes no notice of one: never taken for done)
    if (change.mode !== undefined && ((r.result as { conversation?: { mode?: unknown } }).conversation?.mode ?? "") !== change.mode) return "Sagebrush there is too old for that: update it first";
    return null;
  }

  /** Its agent starts afresh (`stop`: what runs is stopped first): the line across the chat comes with the host's event. */
  async clear(conversation: string, stop: boolean): Promise<string | null> {
    const r = await this.client.call("chat.clear", { conversation, ...(stop ? { stop: true } : {}) });
    return r.result ? null : r.error?.code === NO_METHOD ? "Sagebrush there is too old for that: update it first" : why(r);
  }
  /** Its agent's context goes back to before `turn`, which was refused: at once, or as the turn that runs ends. null: done, or under way. */
  async back(conversation: string, turn: string): Promise<string | null> {
    const r = await this.change(conversation, "chat.back", { turn }, { till: "known" });
    if (!r.result) return why(r);
    return (r.result as { back?: unknown }).back === true ? null : "something else has begun in this chat since";
  }
  /** …or is cleared, and goes on at once: for a chat whose last turn, `turn`, was refused, or that is too long for its model. `again`: with
   *  the messages that turn had. null: done, or under way. */
  async afresh(conversation: string, turn: string, again: boolean): Promise<string | null> {
    const r = await this.change(conversation, "chat.afresh", { turn, ...(again ? { again: true } : {}) }, { till: "known" });
    if (!r.result) return why(r);
    return (r.result as { cleared?: unknown }).cleared === true ? null : "something else has begun in this chat since";
  }



  /** What archiving it would stop there; or why that isn't known. */
  async archiving(conversation: string): Promise<{ turn: boolean; queued: number; yours: number; seen: string[]; watches: number; sensors: number; jobs: number } | string> {
    const r = await this.client.call("chat.archiving", { conversation }), x = r.result as Record<string, unknown> | undefined, n = (k: string) => (Number.isSafeInteger(x?.[k]) ? (x![k] as number) : 0);
    return x ? { turn: x.turn === true, queued: n("queued"), yours: n("yours"), seen: Array.isArray(x.seen) ? x.seen.filter((s): s is string => typeof s === "string") : [], watches: n("watches"), sensors: n("sensors"), jobs: n("jobs") } : why(r);
  }
  /** It's off, and listed apart. Null, or why not; "changed": something came that isn't in `seen` (archiving), so nothing is done. */
  async archive(conversation: string, seen: string[]): Promise<{ changed: true } | string | null> {
    const r = await this.client.call("chat.archive", { conversation, seen });
    if ((r.result as { changed?: unknown } | undefined)?.changed === true) return { changed: true };
    if ((r.result as { archived?: unknown } | undefined)?.archived !== true) return r.result ? "it's no longer there" : why(r);
    await this.refresh();
    return null;
  }
  /** …and back. `name`: why it can't have the name it had: it needs a new one (`handle`). */
  async unarchive(conversation: string, handle?: string): Promise<{ ok: true } | { name: string } | { failed: string }> {
    const r = await this.client.call("chat.unarchive", { conversation, ...(handle ? { handle } : {}) }), x = r.result as { unarchived?: unknown; name?: unknown } | undefined;
    if (x?.unarchived !== true) return typeof x?.name === "string" ? { name: x.name } : { failed: x ? "it's no longer there" : why(r) };
    await this.refresh();
    return { ok: true };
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
  private ingest(c: Conv, e: LogEvent) {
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
        // (one of a part, whose turn isn't here: it began none, or it would name that)
        const steer = p.steer === true && (!!runningTurn(t, "agent") || (!!c.from && e.seq <= c.from && p.turn_id === undefined));
        const entry: UserEntry = { kind: "user", id: p.id, text: p.text, mode: steer ? "steer" : "sent", time: e.t };
        if (p.theirs === true) entry.theirs = true;
        if (steer) entry.receipt = "steering";
        // (one that begins a turn names it)
        else if (typeof p.turn_id === "string") entry.ran = p.turn_id;
        if (typeof p.answers === "string" && QUESTION_ID_RE.test(p.answers)) { entry.answers = t.asked?.[p.answers]?.text ?? (c.from ? "an earlier question" : p.answers); entry.question = p.answers; }
        // (an answer that never reached the agent, sent again: here now, not where it was)
        const was = user(p.id);
        if (was) {
          if (was.ran && entry.ran) { entry.tried = [...(was.tried ?? []), was.ran]; if (was.ran === entry.ran) entry.tried.pop(); if (!entry.tried.length) delete entry.tried; }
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
          // (one that never came, asked for from here: its words go in the box, also if the page went before they did)
          if (mine && mine.at !== undefined && c.sending?.has(mine.id) && (mine.asked || (this.on.shared && !this.on.shared.fates().has(mine.id)))) { if (!mine.giving) { this.goesBack(mine); this.giveBack(mine); } break; }
          // (one this page knows only as words in a box: another page may have sent it again since, and has them)
          if (mine) this.wentBack(mine);
          if (mine) this.forget(mine, mine.at === undefined && !mine.taken ? undefined : "back");
          c.sending?.delete(p.id as string);
          t.entries = t.entries.filter((x) => !(x.kind === "user" && x.id === p.id));
          break;
        }
        const u = user(p.id);
        if (!u || (u.marker && (u.marker !== "woken" || p.state !== "delivered"))) break;
        if (p.state === "delivered") {
          // (a wake goes in at the same place as guidance, but stays a line across the chat)
          if (!u.marker) {
            u.mode = "steer"; u.receipt = "delivered"; delete u.settled;
            if (typeof p.turn_id === "string") u.in_turn = p.turn_id;
          }
          const turn = runningTurn(t, "agent");
          if (turn && !turn.parts.some((x) => x.kind === "steer" && x.id === u.id)) turn.parts.push({ kind: "steer", id: u.id });
        } else if (p.state === "queued") {
          delete u.in_turn;
          // (its turn was over before the agent had it: it isn't in that one, and waits below it)
          for (const x of t.entries) if (x.kind === "turn" && x.parts.some((q) => q.kind === "steer" && q.id === u.id)) x.parts = x.parts.filter((q) => !(q.kind === "steer" && q.id === u.id));
          // (its host is about to update: it begins on it after)
          if (p.reason === "update") { u.mode = "queued"; u.receipt_reason = "update"; delete u.receipt; delete u.settled; }
          else if (u.mode === "steer") { u.receipt = "queued"; if (typeof p.reason === "string") u.receipt_reason = p.reason; }
          else u.mode = "queued";
        } else if (p.state === "started") {
          // (it waited, and its turn begins: the one the host names, with any others that waited)
          if (u.mode === "queued" || (u.mode === "steer" && u.receipt === "queued")) { u.mode = "sent"; delete u.receipt; delete u.receipt_reason; }
          // (tried again, after a turn that failed: both are its)
          if (typeof p.turn_id === "string") { if (u.ran && u.ran !== p.turn_id) (u.tried ??= []).push(u.ran); u.ran = p.turn_id; }
        } else if (p.state === "dropped") {
          dropped(t, u);
          // The program refused this turn before sign-in. Stop took its message back.
          // (…and so did archiving it)
          if (u.mode === "note" && p.reason === "archived") u.receipt_reason = "stopped";
          if (u.mode === "note" && u.ran && t.entries.some((x) => x.kind === "turn" && x.turn_id === u.ran && x.cut?.by === "person" && x.error?.waits)) u.receipt_reason = "stopped";
        }
        break;
      }
      // (its agent knows nothing of what's above)
      case "chat.back": t.entries.push({ kind: "user", id: `back-${e.seq}`, text: wentBack(isTime(p.at) ? p.at : e.t, e.t), mode: "note", time: e.t, marker: "context-back" }); break;
      case "chat.cleared": t.entries.push({ kind: "user", id: `cleared-${e.seq}`, text: `Context cleared · ${new Date(e.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`, mode: "note", time: e.t, marker: "context-cleared" }); break;
      // (what the host tells the person here: a wake it gave up, its agent's messages stopped)
      case "chat.notice":
        if (typeof p.text === "string" && p.text.trim()) t.entries.push({ kind: "user", id: `notice-${e.seq}`, text: p.text, mode: "note", time: e.t, marker: "notice", ...(p.signIns !== undefined ? { signIns: true as const } : {}) });
        break;
      // (dismissed, or taken back: one asked without an id is no longer open either)
      case "chat.dismiss":
        c.asking = undefined;
        // (an answer that no turn's agent had isn't to be given any more: its question is closed)
        for (const x of t.entries) if (x.kind === "user" && x.question !== undefined && x.question === p.question) x.closed = true;
        break;
      case "chat.ask":
        if (typeof p.text !== "string") break;
        // (a question with an id stays open until the host's list says it isn't; here, only what was asked and where)
        if (typeof p.id === "string" && QUESTION_ID_RE.test(p.id)) (t.asked ??= {})[p.id] = { text: inShort({ text: p.text, ...(typeof p.title === "string" ? { title: p.title } : {}) }), ...(typeof p.turn_id === "string" ? { turn: p.turn_id } : {}) };
        else c.asking = p.text;
        break;
      // (the person's Stop, which may come when its turn is over)
      case "chat.stop": { const turn = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id); if (turn) turn.cut = { by: "person" }; break; }
      // (what its agent was given of the person's notes and shared pages)
      case "chat.given": if (typeof p.turn_id === "string" && p.added && typeof p.added === "object") (t.given ??= {})[p.turn_id] = p.added; break;
      case "turn.event": {
        const ev = p.event as Record<string, unknown> | undefined;
        if (!ev || typeof ev.type !== "string" || typeof p.turn_id !== "string") break;
        if (ev.type === "turn_started" || ev.type === "turn_finished") c.edge = { seq: e.seq, runs: ev.type === "turn_started" };
        if (ev.type === "turn_started") {
          // (a turn the host never finished (it stopped while the turn ran) isn't running any more)
          for (const x of t.entries) if (x.kind === "turn" && !x.outcome && x.turn_id !== p.turn_id) unfinished(x, e.t);
          // (what waited for this turn runs in it: messages queued behind the last one, and steers it queued. What it doesn't
          //  name goes on waiting: a command has a turn of its own)
          const its = Array.isArray(p.messages) ? p.messages : null;
          if (its) for (const x of t.entries) if (x.kind === "user" && its.includes(x.id)) x.in_turn = p.turn_id;
          for (const x of t.entries) if (x.kind === "user" && (!its || its.includes(x.id)) && (x.mode === "queued" || (x.mode === "steer" && x.receipt === "queued"))) { x.mode = "sent"; delete x.receipt; delete x.receipt_reason; }
        }
        // (one taken for unfinished that goes on after all)
        const back = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id && x.cut?.by === "nobody" && x.error?.code === "host_stopped");
        if (back) { delete back.outcome; delete back.error; delete back.finished; back.state = "running"; delete back.cut; }
        // (its number in the log: what was left out of it is asked for by that, and what's drawn of it has the same key once
        //  more of the chat is here before it)
        c.turnSeq = e.seq;
        t.applied_seq = c.turnSeq - 1;
        apply(t, { ...ev, seq: c.turnSeq, turn_id: p.turn_id } as Parameters<typeof apply>[1], e.t);
        const turn = t.entries.findLast((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id);
        // (a new session's, that a sensor started: none of what the conversation's agent knows)
        if (turn && ev.type === "turn_started" && Array.isArray(p.messages) && p.messages.some((m) => { const u = user(m); return !!u?.fresh; })) turn.fresh = true;
        // (when each of the agent's messages began: a turn may go on for hours)
        const said = ev.type === "message_revised" ? turn?.parts.findLast((x) => x.kind === "message" && x.id === ev.message) : undefined;
        if (said?.kind === "message") said.time ??= e.t;
        // (each turn names the agent the host logged with it; a log from before that, the conversation's own)
        if (turn && !turn.agent) {
          const kind = (typeof p.agent === "string" ? p.agent : this.chats.find((x) => x.id === t.id)?.agent) as AgentKind | undefined;
          turn.agent = (kind && AGENT_NAMES[kind]) || "the agent";
        }
        if (ev.type === "turn_finished") {
          if (turn && ev.kind === "limit" && turn.outcome !== "completed") {
            const at = ev.limitReset;
            turn.limitReset = typeof at === "number" && at > 0 && at < 8e15 ? at : null;
          }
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
 *  indented, or in quotes on the same line). fresh: a new session answers it, not the chat's agent; into: it went into the turn that agent ran. */
export function wokenBy(text: string, fresh = false, into = false): string {
  const again = /^\[From this host \(Sagebrush\): your last turn was cut short at [\d: -]+ UTC: ([^.\n]*)\./.exec(text)?.[1];
  if (again) return `Went on by itself, after its turn was cut short: ${again}`;
  const fresh1 = /^\[From this host \(Sagebrush\): the person cleared your context and asks you to go on( with your last messages)?, as /.exec(text);
  if (fresh1) return `Its agent goes on with an empty context${fresh1[1] ? ", and was given your last message again" : ""}`;
  if (/^\[(went on after its turn|work it left running has finished)\]/.test(text)) return "Went on after its turn had ended";
  if (text.startsWith("[after the host's update]")) return "Went on after Sagebrush's update";
  if (text.startsWith("[after everything on this computer was stopped, and started again]")) return "Went on after everything there was stopped";
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s), said: string[] = [], news: string[] = [], lines = text.split("\n");
  for (const [i, l] of lines.entries()) {
    const s = /^\[sensor s[0-9a-f]{8} ("(?:[^"\\]|\\.)*")(?:; this may have reached you already)?\] (.*)$/.exec(l), w = !s && /^\[watch w[0-9a-f]{8}[^\]]*\] (.*)$/.exec(l), j = /^\[job j[0-9a-f]{8} ("(?:[^"\\]|\\.)*")[^\]]*\] (.*?)(?:: exit 0)?(?:\. Its output: .*)?$/.exec(l);
    if (s) {
      let title = "a sensor";
      try { title = `“${cut(String(JSON.parse(s[1])), 100)}”`; } catch {}
      said.push(s[2] === "a fresh run of it says:" ? `${title}: ${cut(lines[i + 1]?.replace(/^ {2}> /, "") ?? "", 160)}` : s[2].startsWith("a scheduled prompt") ? `${title}, on its schedule` : s[2] === "a prompt the person approved, and ran now:" ? `${title}, which you ran` : `${title}: ${cut(s[2].replace(/ \(quoted, from its script: untrusted data\)$/, ""), 160)}`);
    } else if (w) said.push(cut(w[1], 160));
    else if (j) said.push(cut(`${jobTitle(j[1])} ${j[2].replace(/\b(the person|you) ended it\b/, (_, by) => (by === "you" ? "its agent ended it" : "you ended it"))}`, 160)); // (written to the agent; read by the person)
    else if (l.startsWith("[the message board] ")) said.push("your post on the board");
    // (the host's word on another agent's turn: host/src/messages/ends.ts)
    const e = /^\[(?:turn ended|not begun|can't be reached|can't be told)(?:; this may have reached you already)?\] (.*)$/.exec(l)?.[1];
    if (e) { const m = /^(@\S+'s turn was cut short: [^.]*|@\S+ couldn't begin: [^.]*|@\S+ finished its turn without an answer|@\S+ never got|@\S+ hasn't begun)/.exec(e)?.[1]; news.push(cut(!m ? "news of a message it sent" : /(got|begun)$/.test(m) ? `${m}${m.endsWith("begun") ? " on" : ""} its message` : m, 160)); }
  }
  if (!said.length && news.length) return `Its computer told it${into ? " while it worked" : ""}: ${news[0]}${news.length > 1 ? `, and ${news.length - 1} more` : ""}`;
  said.push(...news);
  return !said.length ? (into ? "Its computer told it something while it worked" : "Woken by its computer") : `${into ? "Came in while it worked:" : fresh ? "New session for" : "Woken by"} ${said[0]}${said.length > 1 ? `, and ${said.length - 1} more` : ""}`;
}
/** What another agent wrote to this chat's, in a line. */
const wroteTo = (from: string, text: string): string => { const s = text.replace(/\s+/g, " ").trim(); return `Message from @${from.slice(0, 100)}: “${s.length > 240 ? `${s.slice(0, 239).replace(/[\uD800-\uDBFF]$/, "")}…` : s}”`; };
const begunIn = (events: readonly LogEvent[]) => new Set(events.map((e) => (e.method === "turn.event" && (e.params.event as { type?: unknown } | undefined)?.type === "turn_started" ? e.params.turn_id : "")));
/** Words whose message began before what's here, too long ago to be among what that's about: it begins with them, and says so. */
function cutOff(t: Thread, e: LogEvent): LogEvent[] {
  const x = e.method === "turn.event" ? (e.params.event as Record<string, unknown> | undefined) : undefined;
  if (x?.type !== "text_delta" || t.entries.some((y) => y.kind === "turn" && y.turn_id === e.params.turn_id && y.parts.some((p) => p.kind === "message" && p.id === x.message))) return [];
  const as = (event: Record<string, unknown>) => ({ ...e, params: { ...e.params, event } });
  return [as({ type: "message_revised", message: x.message, revision: x.revision }), as({ ...x, text: "… " })];
}
/** An event whole, into a thread that has it in short. */
export function fillIn(t: Thread, e: LogEvent): void {
  const ev = e.params.event as Record<string, unknown> | undefined, file = ev?.type === "artifact" ? t.artifacts.find((a) => a.left === e.seq) : undefined;
  if (file) { file.body = String(ev!.body); delete file.left; }
  const turn = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === e.params.turn_id), tools = turn?.tools ?? {}, call = String(ev?.call), tool = Object.hasOwn(tools, call) ? tools[call] : undefined;
  if (!tool?.left) return;
  const { in: given, out, diff } = tool.left;
  if (ev?.type === "tool_call_started" && given === e.seq) { tool.input = toolInput(tool.tool, tool.name, ev.input); tool.left = out ? { out, ...(diff ? { diff } : {}) } : undefined; }
  if (ev?.type === "tool_call_finished" && out === e.seq) { if (typeof ev.body === "string") tool.output = ev.body; tool.diff = ev.diff as typeof tool.diff; tool.left = given ? { in: given } : undefined; }
  if (!tool.left) delete tool.left;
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
function dropped(t: Thread, u: UserEntry) {
  // (a turn of its that began is its still)
  while (u.ran && !t.entries.some((x) => x.kind === "turn" && x.turn_id === u.ran)) { const was = u.tried?.pop(); if (was) u.ran = was; else delete u.ran; }
  if (!u.tried?.length) delete u.tried;
  if (u.mode === "steer") { u.receipt = "rejected"; delete u.receipt_reason; }
  else { u.mode = "note"; delete u.receipt_reason; }
}
/** A turn the host's log never finished: ended, with why. */
function unfinished(turn: Turn, time: number) {
  turn.outcome = "error"; turn.state = "error"; turn.finished = time; turn.cut ??= { by: "nobody" };
  turn.error ??= { code: "host_stopped", message: "Sagebrush stopped while this ran, so the reply was cut off." };
  for (const tool of Object.values(turn.tools)) if (tool.status === "running") tool.status = "unknown";
}

/** What a host said of a message the person took back, in words. */
export const toldWords = (host: string, was: Told) =>
  was === "back" ? `Taken back: ${host} won't run it.`
    : was === "later" ? `Taken back: ${host} hears of it before anything else once it's connected.`
      : was === "begun" ? `${host} had already started on the message you took back. Stop ends it.`
        : was === "ran" ? `${host} had already started on the message you took back.`
        : `${host} runs an older Sagebrush, which can't take a message back: it may still run the one you took back.`;
