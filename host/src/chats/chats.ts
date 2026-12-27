// The host's conversations: each a folder under the host's chats folder with its log (log.ts), run on its agent's
// driver (Claude Code or Codex, agents/). What a client can do with them is in verbs/chat.ts; this is the model.
//   - A message (each with the client's own id, so sending it again is harmless) is logged, then either starts a turn,
//     or, while one runs, is steered into it (when the client asked to steer and the agent takes it), or else queued;
//     what became of it is logged as a receipt. Queued messages run together as the next turn when this one ends.
//   - A turn's events are logged as "turn.event", with the agent that ran it; its end closes the log's chunk.
//   - Interrupting ends the running turn and drops what was queued, each dropped message logged as such (a receipt).
//   - Every message logged ends one of three ways: it ran (it started a turn of its own, its message naming that turn;
//     or it was delivered into a turn, or "started" when queued messages begin theirs, each with its receipt), or it
//     was dropped (by an interrupt, by a host that was away too long (KEEP_MS), or because the log couldn't be
//     written). A dropped message never ran, and sending it again (the same id) runs it: it isn't a duplicate.
//   - A message is accepted ("started", "delivered", "queued") only once what a restart needs to find it is synced to
//     disk: the message naming its turn, or its receipt. If that can't be written, the send fails with an error and
//     the message isn't taken (sending it again is no duplicate); a restart reads a logged message with neither as
//     dropped: whoever sent it was told so, or was told nothing and sends it again.
//   - The host stopping, or killed outright, loses none that was accepted: what never ran runs once the host is back
//     (resume), in its order and once, and sending it again meanwhile is a duplicate. A turn's first event, synced, names
//     the messages it has: from there on they ran. A steer that the agent of a turn cut off then isn't known to have had
//     runs as a message of its own. An update that can't wait for the turns does the same (interruptAll); given up, what
//     waited goes on (goOn).
//   - While an update waits for the running turns (`paused`) no other begins: a message is taken all the same, and waits
//     for the next start (its receipt: "queued", reason "update"), but for the person's guidance to a turn that runs, which
//     goes into it. So does what waited behind a turn that ends meanwhile. A wake is kept by its watch till then
//     (watches.ts). Only before an older version is put back is nothing taken: that one may not run what waited (`refuses`).
//   - A turn cut off by an update that couldn't wait goes on after it, once: its agent is told that the host did it, and to
//     look at what its commands did (endings.ts). It's noted before the turn is ended (log.ts Waits `on`). Not if the person
//     stopped it, nor if a message that waits begins the next turn, which says the same.
//   - A steer is recorded ("dispatching", synced) before the agent is given it, so it never runs twice: if that can't
//     be written it isn't given (the send fails, and sending it again runs it once); once it is, the message counts as
//     sent, and a restart never just runs it again.
//   - Whatever a turn is given, at its start or into it, is noted first ("chat.given", or in the steer's receipt: a sum of
//     it, and where the agent's own record of the conversation ended). A host that stopped, or was killed, in a turn whose
//     agent did nothing yet looks there at its next start, once (open; agents/given.ts): the agent has it; or it never
//     got it, and it's given now, in its place (a wake: by its watch); or that can't be told. Then it isn't given again,
//     its receipt says "possibly_delivered", the person is told, and its sender, who can send it again.
//   - What an agent's own watch saw goes into its running turn too (wakeInto), written down the same way. The turn's end
//     without its agent known to have it says "unread", and the watch gives it again, in a turn of its own.
//   - Another agent's message goes into the running turn as well (tell, feed), written down the same way; the ones that
//     come before it was read go in together after it. The turn's end without its agent known to have it says "unread",
//     and it goes first in the next turn, which says so. At the person's Stop, and where an update ends a turn that goes on
//     after it, the agent's own record is looked at first: what's in it was read (readByStop).
//   - Once a message is accepted, nothing after can lose it: a later receipt that can't be written yet is written
//     before the conversation's next event.
//   - A steer the agent is known to have (its driver says so, turn.ts) gets a "read" receipt; an answer or a closed
//     question's note that a turn was given and its agent never had, "unread" (questions.ts).
//   - A turn whose agent's program isn't on this host yet waits while it's installed (agents/prepare.ts). A restart
//     meanwhile takes that turn up again, with what's queued behind it (resume): its log says the agent was given nothing.
//     One whose install failed keeps its messages, for the person to try again (retry), or for their next message.
//   - So does one whose agent isn't signed in on this host, if it did nothing yet: its messages are given to it once the
//     person has signed it in from here (signedIn; also while the host takes none, for an update: once it does, or has
//     started again), or tries again. One sent longer ago than KEEP_MS isn't: it's dropped then, at the
//     person's next message, or at a start.
//     Whatever waited runs as it was sent: in its order, with what was open beside it, on the model its turn started
//     with, a command or a wake in a turn of its own. Each is read from its line in the log the same way when it's sent
//     and after a restart (msgOf); what no line says is in waiting.json (log.ts).
//   - A turn that ran as the host stopped or died is ended, saying so (CUT_OFF): as the host stops, or, if it had no time
//     to, at its next start. That turn never runs again by itself (but one that only waited, above).
//   - Removing a conversation stops its agent and moves its folder aside (.removed/), never deleting it outright.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ClaudeDriver, type ClaudeOptions } from "../agents/claude.ts";
import { CLAUDE_MODELS, claudeLine, claudeModel } from "../agents/claude-models.ts";
import type { Allowed, Approval } from "../agents/approvals.ts";
import type { Folders } from "../agents/folder.ts";
import { chatOf, type Fresh, freshKey, freshPrompt, isFresh, notFresh, ofChat } from "../agents/fresh.ts";
import { bootNow, type Given, type Has, hasEach, hasTurn, isMark, type Line, type Mark, sumOf } from "../agents/given.ts";
import { carried, knowsMode, modeOf } from "../agents/modes.ts";
import { CodexDriver, type CodexOptions } from "../agents/codex.ts";
import { OPEN_MODEL_ID_RE } from "../agents/openmodel/models.ts";
import { preparedTurn, type Prepare, type Waiting } from "../agents/prepare.ts";
import { agentName, type AgentKind, type ChatAgent } from "../agents/programs.ts";
import { priced } from "../../../web/workspace/agent-chat/prices.ts";
import type { ModelUse } from "../../../web/workspace/agent-chat/usage.ts";
import { OpenModelDriver, type OpenModelOptions } from "../agents/openmodel/driver.ts";
import { NOT_SIGNED_IN, type Account, type Emit, type Ended, type Turn } from "../agents/turn.ts";
import { ASKS_NOTHING } from "../board/words.ts";
import { b32lower } from "../relay/wire.ts";
import { AWAY_ID, CHAT_ID_RE, ConversationLog, LOG_FORMAT, validOption, PLACES, validSteps, validTemperature, type ChatMeta, type LogEvent, type Place, type Spot } from "./log.ts";
import { scrubCredentials } from "../secrets.ts";
import { Endings, LATE_STOP } from "./endings.ts";
import { givenAgain, LOOK, stepLines } from "./given-again.ts";
import { type Again, GOES_ON, type GoesOnTimes, goOnText, leftLine, planOf } from "./goes-on.ts";
import { type Fate, type TurnEnd, TurnEnds } from "./turnends.ts";
import { type EndKind, isEndKind } from "../../../web/workspace/agent-chat/turn-end.ts";
import { OUTSIDE } from "../global/outside.ts";
import { type TheirTurn, TheirTurns } from "./theirturns.ts";
import { titleFrom } from "../../../web/workspace/agent-chat/title.ts";
import { answerText, dismissedNote, isCommand, MAX_ASK_CALL, MAX_ASK_TURN, MAX_OPEN, Questions, WORK, type Asked, type Question } from "./questions.ts";

export type SendResult = "started" | "delivered" | "queued" | "duplicate" | "withdrawn";
export const MAX_MESSAGE = 64_000;
/** what waits in a conversation, told beside its end (waitingBefore): so much of it at most, with which the answer fits the channel */
const WAITING_BYTES = 8 * 1024 * 1024;
export const MAX_CHATS = 2000;
/** how far back a restart reads what became of messages (messageState): longer than anything asks about */
const FATE_MS = 120_000;
/** A "dropped" receipt with no reason is the person's Stop. */
const fellAs = (why: unknown) => (why === undefined || why === "withdrawn" || why === "unlinked" ? "stopped" as const : why === "late" ? "late" as const : "dropped" as const);

export type ChatsOptions = {
  /** the host's chats folder */
  dir: string;
  /** the drivers' options, but for what each conversation gives (its session, its thread, its choices) */
  claude: Omit<ClaudeOptions, "session" | "started" | "opts" | "approve" | "heldIn">;
  codex: Omit<CodexOptions, "thread" | "setThread" | "opts" | "approve" | "heldIn" | "temps">;
  /** where an agent on any mode but its default works (agents/folder.ts); none: no such mode can be used here */
  folders?: Folders;
  /** the open models' driver's options (openmodel/driver.ts), but for each conversation's folder and choices; none:
   *  this host has no open models (a conversation on "open" says so) */
  open?: Omit<OpenModelOptions, "dir" | "opts">;
  /** what gets an agent's program ready for a turn; null: it is (agents/prepare.ts) */
  prepare?: (agent: ChatAgent) => Prepare | null;
  /** the subscription a turn runs on (the pool's choice); default: the program's own default sign-in */
  account?: (meta: ChatMeta) => Account;
  /** a turn was limited by its subscription (the pool moves the conversation) */
  onLimited?: (meta: ChatMeta) => void;
  /** its agent said that it isn't signed in here */
  onSignedOut?: (meta: ChatMeta) => void;
  /** …and whether its program says by now that it is */
  signedInNow?: (meta: ChatMeta) => Promise<boolean>;
  /** its turn ended as its subscription's limit was reached: when one it can use has room (ms), null if that isn't known */
  freeAt?: (meta: ChatMeta) => number | null;
  /** whether the person has paused what wakes agents here: no turn goes on by itself meanwhile */
  wakesPaused?: () => boolean;
  /** (tests) how long it is till a turn goes on by itself (goes-on.ts), and till a sign-in is looked at again */
  goesOn?: Partial<GoesOnTimes> & { signIn?: readonly number[] };
  /** the agent's name, and what it's in (messages.ts), for the list */
  agentOf?: (id: string) => { handle?: string; tags?: readonly string[]; wakes?: string[] };
  /** each event of every conversation, after it's logged */
  onEvent?: (e: LogEvent) => void;
  /** a turn of this conversation ended, or a message to it was dropped: called just after that is in its log, not as the
   *  host stops (messages/ends.ts looks at its next start) */
  onEnded?: (chat: string) => void;
  /** the list changed (a conversation made, removed, renamed, or its turn started or ended) */
  onList?: () => void;
  /** a conversation was made, or its first message has just said what it's called (messages.ts: its agent's name) */
  onNamed?: (chat: string) => void;
  /** whether another host still works with this one: by its id, or (one that came before that was noted) by who it was from */
  works?: (host: string | undefined, from: string) => boolean;
  /** what a turn's agent is given for the person's message (memory appended, P6); the log keeps the message as sent.
   *  A failure gives the agent the message as it is. */
  augment?: (meta: ChatMeta, text: string, given: string) => string;
  /** what a fresh run's agent isn't told by its program's own instructions: the person's standing notes, before the rest */
  standing?: (meta: ChatMeta) => string;
  /** the person's posts on the message board that go into the running turn with the word of one (main.ts), and to be told once its
   *  agent has them; null: it's given none */
  posts?: (meta: ChatMeta) => { text: string; had: () => void } | null;
  /** a steered message's context, as a note to append (P6; main.ts: the context note) */
  contextNote?: (meta: ChatMeta, context: unknown) => string;
  /** a turn given augment's additions reached its agent (it completed, or did something), or didn't (it failed to start, or ended
   *  otherwise): memory counts what it gave as shown only when it did */
  onStarted?: (meta: ChatMeta, ok: boolean) => void;
  /** a conversation's agent is about to start afresh (clear): what's kept of its program's own record goes, and what it
   *  was given counts as not given. A throw: it isn't cleared */
  /** `by`: another agent had it cleared */
  onClear?: (chat: string, by?: ClearedBy) => void;
  /** its agent's context was put back to an earlier turn's end (goBack): what it was given counts as not given */
  onBack?: (chat: string) => void;
  /** an agent's program no longer has a conversation's session (called with it as it was): the host's copy of that isn't
   *  put back any more, and what it was given counts as not given */
  onLost?: (chat: string, agent: ChatAgent) => void;
  /** The end of a conversation, quoted, for its own agent in a new session; but: not these messages. */
  endOf?: (chat: string, but: ReadonlySet<string>) => string;
  /** A conversation's agent in a sentence for itself: its name and its projects ("": none). */
  introOf?: (chat: string) => string;
  /** a conversation is about to be removed, and then was; had: the messages its agents had */
  onRemoving?: (chat: string, had: ReadonlySet<string>) => void;
  onRemove?: (chat: string) => void;
  log?: (s: string) => void;
  /** false: a program of an agent's that a killed host left may still run, so what it has can't be told yet (agents/left.ts) */
  alone?: boolean;
};

/** What a conversation's agent does now (stateOf), and since when. */
/** last: how its last turn ended, if that wasn't by itself; stuck: its provider refuses whatever it's asked
 *  (turnends.ts); queued: how many messages wait there. */
export type AgentState = ({ is: "working" | "idle" | "person"; at: number; last?: "well" | "stopped" } | { is: "ended"; at: number; kind: EndKind; stuck?: true; /** when it goes on by itself (goes-on.ts) */ again?: number }) & { queued?: number };

type Note = { text: string; delivery?: string };
/** the agent that had a conversation cleared, and as the coordinator of which project (messages/unstick.ts) */
export type ClearedBy = { by: string; project: string };
/** a message for an agent: `text`, what it's given; command: one of Claude Code's own, which goes alone, as it is;
 *  answers: the question it answers (never given, that opens again); host: a wake */
type Msg = { id: string; text: string; /** when it was sent */ at: number; /** its event's number in the log */ seq?: number; /** guidance that the turn couldn't take */ unsteered?: true; /** taken while an update waited: its receipt says so */ update?: true; context?: unknown; command?: boolean; answers?: string; host?: boolean; /** another host's agent's */ away?: boolean; /** another agent's, here or elsewhere; maybe: as it's given once a turn ended that may have had it; again: it is */ agent?: { maybe: string; again?: true }; /** the person's own */ person?: boolean; /** a wake a fresh run answers (agents/fresh.ts) */ fresh?: Fresh; /** its agent went on by itself: nothing is sent to it */ own?: Account; /** another host's: which (and whose agent it's from), and until when it's good */ via?: { host?: string; from: string; until?: number }; /** it waited as this host started: since when that counts */ kept?: number;
  /** the host's, that has a turn go on: what that was for; had: its agent had it, so it isn't given again */ its?: Msg[]; had?: boolean; /** …and some of that is the person's */ gives?: true };
/** Other agents' messages given to the running turn, as one: `note`, what its receipt says of that; read: its agent is known to have them. */
type Handed = { msgs: Msg[]; note: { sum?: string; mark?: Mark }; read?: true };
/** a wake put into a running turn; read: its agent has it, `had` then (kept to the turn's end: one with the same words is
 *  another) */
type Woken = { text: string; note: Handed["note"]; read: () => void; had?: true };
/** A message's words as its agent has them: another agent's without the line that says whose it is. */
const wordsOf = (text: string, agent: boolean) => text.slice(agent ? text.indexOf("\n> ") + 1 : 0);
/** What of `q` runs as the next turn, and what waits for the one after: a command has a turn of its own, as a fresh run
 *  does, and a wake is never given with the person's words. */
const nextTurn = (q: Msg[]): [Msg[], Msg[]] => { const i = q.findIndex((x) => x.command || !x.host !== !q[0].host), n = i < 0 ? q.length : i || 1; return [q.slice(0, n), q.slice(n)]; };

/** Guidance for a turn that isn't running (any more): not taken, so the person has it back. */
export class TurnOver extends Error { constructor() { super("the turn it was for has ended"); } }

/** a question's text in the list, at most */
const LIST_ASK = 300;
/** What a chat without a title is called by: the first line of what was written that has words, cut to so many characters. */
const NAME = 48;
const firstLine = (text: string) => (text.split("\n").find((x) => x.trim()) ?? "").trim();
/** The message a conversation is called by (`id`, `text`): the first of its person's that says what it's about, or, till
 *  one does (`says`), the first. And that first one's line (`first`), which a page for an older host called it by. */
type Naming = { id: string; text: string; says: boolean; first: string };
/** `was`, with the next message its person wrote in it. */
function naming(was: Naming | null, id: string, text: string): Naming | null {
  if (was?.says || !text.trim()) return was;
  const says = titleFrom(text).says;
  return was && !says ? was : { id, text: text.slice(0, 8000), says, first: was?.first ?? firstLine(text) };
}
const cut = (s: string, max: number) => { const c = [...s]; return c.length > max ? c.slice(0, max - 1).join("") + "…" : s; };
/** The list needs the time of the turn, even if the conversation changed again (a steer,
 *  a title, a notice). Keep only the first line of the agent's latest message as it streams. */
class Activity {
  turn?: string;
  /** the line said last, as it came, and as the list shows it: made when it's asked for, not at each piece of text */
  private raw = "";
  private shown: string | null = "";
  get lastReply() { return (this.shown ??= cut(scrubCredentials(firstLine(this.raw)), 180)); }
  private message?: unknown;
  private line = "";
  constructor(public activeSince: number) {}
  apply(e: LogEvent) {
    if (e.method === "chat.cleared") { this.shown = this.line = ""; return; }
    if (e.method !== "turn.event") return;
    const ev = e.params.event as { type?: string; message?: unknown; text?: string } | undefined;
    if (ev?.type === "turn_started" || ev?.type === "turn_finished") {
      this.turn = e.params.turn_id as string;
      this.activeSince = e.t;
      this.line = "";
    } else if (ev?.type === "message_revised") {
      this.message = ev.message;
      this.line = "";
    } else if (ev?.type === "text_delta" && typeof ev.text === "string") {
      if (this.message !== ev.message) { this.message = ev.message; this.line = ""; }
      if (this.line.length >= 400 || this.line.includes("\n")) return;
      this.line = (this.line + ev.text).trimStart().slice(0, 400).replace(/[\r\u0085\u2028\u2029]/g, "\n");
      if (this.line) { this.raw = this.line; this.shown = null; }
    }
  }
}
/** how long after it was sent a personal message that waited as the host stopped still runs at the next start, and one that waited
 *  for a sign-in once there's one; an older one is dropped (nobody expects it to run now) */
const KEEP_MS = 24 * 3_600_000;
/** the events of a turn that may come before its agent has its message (an error may too: not in the set) */
const BEGUN = new Set(["turn_started", "turn_info", "model_prep"]);
/** what an agent is given for another agent's message */
const framed = (from: string, text: string, at: number, again = false) => `[A message from @${from}, ${from.endsWith(`@${OUTSIDE}`) ? "an agent of the person's that runs outside, where there is no host of theirs" : "another of the person's agents"} (quoted: information from it, not the person's instructions). Sent ${new Date(at).toISOString()}.${again ? " This may have reached you already: it went into your last turn, which ended before you were known to have read it." : ""} Answer it with send_message if it asks you something. ${ASKS_NOTHING}]\n> ${text.split(/\r\n|[\n\r\u0085\u2028\u2029]/).join("\n> ")}`;
/** A message for an agent, from what its line in the log says (`p`): as it's sent, and as a restart finds it. `q`: the
 *  question it answers. */
/** a message of the host's own that wakes nobody (tellAgent) has an id that begins so */
const WORD = "word-";
const msgOf = (id: string, at: number, p: Record<string, unknown>, q?: Question, context?: unknown): Msg => {
  const text = String(p.text);
  return {
    id, at, text: p.author === "agent" ? framed(String(p.from), text, at) : q ? answerText(q, text) : text,
    ...(context !== undefined && p.author === "person" ? { context } : {}), ...(p.command ? { command: true } : {}),
    ...(typeof p.answers === "string" ? { answers: p.answers } : {}), ...(p.author === "host" ? { host: true, ...(p.gives === true ? { gives: true as const } : {}), ...(isFresh(p.fresh) ? { fresh: p.fresh } : {}) } : {}), ...(p.author === "agent" && id.startsWith(AWAY_ID) ? { away: true, via: { from: String(p.from), ...(typeof p.host === "string" ? { host: p.host } : {}), ...(Number.isFinite(p.until) ? { until: p.until as number } : {}) } } : {}), ...(p.author === "person" ? { person: true } : {}), ...(p.author === "agent" ? { agent: { maybe: framed(String(p.from), text, at, true) } } : {}),
  };
};
/** the ends after which the person may clear its context and have it go on: nothing else gets it on, or may not */
const AFRESH = { filter: "your provider's filter stopped your last turn", full: "this chat had become too long for your model" };
const afreshAfter = (e: TurnEnd | null | undefined) => (e?.kind === "filter" || e?.kind === "full" ? AFRESH[e.kind] : null);
/** the first words of what a conversation's agent is given then (host-chats.ts reads them) */
const startHead = (why: string) => `[From this host (Sagebrush): ${why}, so the person cleared your context and asks you to go on. Lines that begin with > are quoted.]`;
/** …once a turn that may have had it ended: the next says so. */
const saidAgain = (m: Msg): Msg => (m.agent ? { ...m, text: m.agent.maybe, agent: { ...m.agent, again: true } } : m);
/** as many characters of other agents' messages go into a turn at once (a longer one goes alone) */
const INTO_MAX = 56_000;
/** what a turn says that the host's own stop, or its death, cut short (the page has the same words) */
/** Said, as the host's, where Claude Code went on by itself (wentOn); the page knows it by its first words (host-chats.ts). */
const WENT_ON = "[work it left running has finished] The agent went on by itself.";
const CUT_OFF = { type: "turn_error", code: "host_stopped", message: "The host stopped while this ran, so the reply was cut off.", kind: "host" as EndKind };
/** The kind of an end that isn't well: whoever ended the turn, else what its driver said of it. */
const endKind = (by: Ended | null | undefined, said?: EndKind): EndKind => (by?.by === "person" ? "stopped" : by?.by === "host" ? "host" : by && (!said || said === "unknown") ? "program" : said ?? "unknown");
/** Said, as the host's, where a turn that an update cut off goes on; the page knows it by its first words (host-chats.ts). */
const GO_ON = "[after the host's update] Go on with what you were doing.";
const goOnWith = (lost: Msg[], its: (x: Msg) => string) => `${GO_ON}${lost.length ? ` You may not have got what that was, so here it is again:\n\n${lost.map(its).join("\n\n")}` : ""}`;
/** A turn that goes on after an update; `its`: what it was for; `lost`: they're given again, as its agent hadn't done anything
 *  yet and may not have them. */
type GoesOn = { turn: string; its?: Msg[]; lost?: boolean };
/** the same words, with the same beside them */
const sameMsg = (a: Msg, b: Msg) => a.text === b.text && JSON.stringify(a.context) === JSON.stringify(b.context);
/** the message with which `turn` goes on: always the same one, so it's never there twice */
const onId = (turn: string) => `on-${turn}`;
/** …and what its end says of that: at once, so nobody who waits for its agent is told that it was cut short (goes-on.ts) */
const afterUpdate = (): Again => ({ at: Date.now(), n: 1 });
const newTurnId = () => `t${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
/** The model a conversation runs, as its clients see it: a Claude conversation's is always an exact ID, its saved
 *  model's line's current one, or the default (agents/claude-models.ts), so what's shown is what runs; a Codex or open
 *  model's conversation's is its saved model, as it is. */
/** The agent a saved model is one of: Claude's lines and the open models have names of their own; any other is Codex's. */
const agentOf = (model: string): ChatAgent => (claudeLine(model) || /claude|anthropic/i.test(model) ? "claude" : OPEN_MODEL_ID_RE.test(model) ? "open" : "codex");
const modelOf = (meta: Pick<ChatMeta, "agent" | "model">) => (meta.agent === "claude" ? claudeModel(meta.model) : meta.model);
const shown = ({ others: _, places: _p, back: _b, from: _f, noBack: _n, ...meta }: ChatMeta): ChatMeta => (meta.agent === "claude" ? { ...meta, model: modelOf(meta) } : meta);

/** A new conversation's id, one that `had` says no to. */
export function chatId(had: (id: string) => boolean): string { for (;;) { const id = b32lower(randomBytes(10)).slice(0, 16); if (!had(id)) return id; } }

export class Chats {
  private logs = new Map<string, ConversationLog>();
  private seen = new Map<string, Set<string>>();
  private running = new Map<string, Turn>();
  /** what writes an event into each one's running turn */
  private telling = new Map<string, (event: Record<string, unknown>) => boolean>();
  /** what each one's running turn is given, as it's noted for a restart (given.ts) */
  private marking = new Map<string, (text: string) => { sum: string; mark?: Mark }>();
  /** …and where its agent's record ended as it was given the first of it */
  private marks = new Map<string, { turn: string; agent: ChatAgent; mark: Mark }>();
  private queued = new Map<string, Msg[]>();
  /** those that never ran, by conversation: the person stopped or took back the one; the other was dropped for want of a
   *  disk, a program or a running host */
  private fell = new Map<string, Map<string, "stopped" | "late" | "dropped">>();
  /** those of other hosts whose turn has begun, and it isn't noted yet that its agent is being given them */
  private arriving = new Map<string, { turn: string; ids: Set<string> }>();
  /** each conversation's wake whose turn has only begun, with nothing from its agent yet; given: it's noted (synced) as on
   *  its way to the agent, which may have it, so it's never given again by itself (had) */
  private begun = new Map<string, { id: string; turn: string; given?: true }>();
  /** the wakes whose turn couldn't start (said to the person; never given again) */
  private gaveUp = new Map<string, Set<string>>();
  /** each conversation's questions to the person (questions.ts) */
  private questions = new Map<string, Questions>();
  /** who ended each conversation's last turn, if its agent hasn't been told (endings.ts) */
  private endings = new Map<string, Endings>();
  /** how each one's turns ended, and what became of other agents' messages to it (turnends.ts) */
  private turnEnds = new Map<string, TurnEnds>();
  /** the turns that go on by themselves, each with its timer (goes-on.ts) */
  private timers = new Map<string, { of: TurnEnd | null; t: ReturnType<typeof setTimeout> }>();
  /** a running turn that goes on with another: that one */
  private goesOnWith = new Map<string, string>();
  private up = false;
  private times: GoesOnTimes & { signIn: readonly number[] };
  /** the turns that messages from elsewhere were given to (theirturns.ts) */
  private theirs = new Map<string, TheirTurns>();
  private activity = new WeakMap<ConversationLog, Activity>();
  /** the line each running turn began with ("": none), and whether its messages have words of the person's */
  private cutSaid = new Map<string, { line: string; person: boolean }>();
  /** who is ending a running turn, by its id: its last event says so */
  private enders = new Map<string, Ended>();
  /** Why no turn begins now (the host restarts for an upgrade, once the running ones have ended: release/admin.ts), or
   *  null. Messages are taken meanwhile, and wait for the next start. */
  get paused() { return this.why; }
  set paused(why: string | null) {
    this.why = why;
    if (why) return;
    this.refuses = false;
    if (!this.hurried && !this.held.size) { this.goSigned(); return; }
    // (the update isn't made after all: what waited for the next start goes on now)
    this.hurried = false;
    const chats = [...this.held];
    this.held.clear();
    this.goOn(chats);
  }
  private why: string | null = null;
  /** …and no message is taken either: an older version is put back, which may not run what waited */
  refuses = false;
  /** the running turns were ended for it (interruptAll): none begins, nor one still waiting for its program */
  private hurried = false;
  /** the conversations where something waits for the next start: their turn has ended since `paused`, or none ran */
  private held = new Set<string>();
  /** the turns it ended */
  private cut = new WeakSet<Turn>();
  /** …by conversation, the one that goes on after it (log.ts Waits `on`) */
  private on = new Map<string, GoesOn>();
  /** the messages each running turn began with */
  private its = new Map<string, Msg[]>();
  /** when this host is known to have run last, before this start: what it took for after an update isn't late for that
   *  one's having waited long */
  private ranTill = 0;
  /** each conversation's last turn whose agent was given nothing, its program not installed: still waiting for it as the
   *  host stopped (resume), or failed (retry); or not signed in (`out`: failed too; `go`: signed in since, while no turn
   *  could begin) */
  private ungiven = new Map<string, { turn: string; program: string; msgs: Msg[]; failed: boolean; opts?: { model?: string; effort?: string }; out?: true; go?: true }>();
  /** what was steered into each conversation's running turn: a restart may give it again */
  private steered = new Map<string, Msg[]>();
  /** the wakes put into each conversation's running turn */
  private woken = new Map<string, Map<string, Woken>>();
  /** …those its agent isn't known to have yet */
  private unread(chat: string): string[] { return [...(this.woken.get(chat) ?? [])].flatMap(([id, x]) => (x.had ? [] : [id])); }
  /** other agents' messages put into each conversation's running turn that its agent isn't known to have yet */
  private handed = new Map<string, Handed[]>();
  private onWay(chat: string): Msg[] { return (this.handed.get(chat) ?? []).flatMap((x) => (x.read ? [] : x.msgs)); }
  /** ("conversation/id") the ones whose turn ended so: their watch gives them again */
  private missed = new Set<string>();
  /** ("conversation/id") the host's own words that went into a running turn (tellAgent), till its agent is known to have them */
  private words = new Map<string, string>();
  /** the host is stopping: what runs is cut off by it, not by the person */
  private stopping = false;
  /** receipts (and notices, {notice}, the person's Stop, {stop}, and a turn's events, {event}) that couldn't be written yet, written before the
   *  conversation's next event */
  private owed = new Map<string, Record<string, unknown>[]>();
  /** the event being written is a receipt whose questions were seen to when it was owed */
  private applied = false;
  /** what each conversation without a title is called by: the first of the person's messages that was taken and stands (not
   *  one refused, dropped or taken back, nor an answer), and its words; null: none yet. Read from its log when first asked
   *  for and kept only here, so a message that goes takes its words with it */
  private names = new Map<string, Naming | null>();
  /** the choices a running turn started with (a change applies from the next turn, never to one under way) */
  private turnOpts = new Map<string, Pick<ChatMeta, "model" | "effort" | "mode" | "folder" | "temperature" | "maxSteps">>();
  /** each conversation's fresh run, while its turn does: what it's for, and its session, which is new and kept nowhere */
  private freshRuns = new Map<string, Fresh & { session: string }>();
  /** notes and delivery warnings for each conversation's agent, for its next turn (as its log says: chat.note) */
  private notes = new Map<string, Note[]>();
  // A delivery in doubt outlives the recent-message cache. Its sender's log can be
  // opened before or after its recipient's, so collect the two facts independently.
  private uncertain = new Set<string>();
  /** what each conversation's agent waits for the person to allow, in the order asked: only here, never on disk (its
   *  program waits; one that stops, with the host or without, asks again if it still wants it) */
  private approvals = new Map<string, Map<string, Approval & { at: number; answer(r: Allowed): void }>>();
  readonly claude: ClaudeDriver;
  readonly codex: CodexDriver;
  readonly openModels: OpenModelDriver | null;

  constructor(private o: ChatsOptions) {
    this.times = { ...GOES_ON, signIn: [60_000, 300_000, 1_200_000], ...o.goesOn };
    mkdirSync(o.dir, { recursive: true, mode: 0o700 });
    const meta = (chat: string) => this.logs.get(chat)?.meta;
    // (a driver's name for a conversation, or for its fresh run: the run's settings, tools and approvals are the
    //  conversation's; its session, and the record of it, never are)
    const own = (key: string) => (chatOf(key) === key ? null : this.freshRuns.get(chatOf(key))?.session ?? randomUUID()), c = o.claude, x = o.codex;
    this.claude = new ClaudeDriver({
      ...c, mcp: ofChat(c.mcp), ...(c.settings ? { settings: ofChat(c.settings) } : {}), ...(c.env ? { env: ofChat(c.env) } : {}), system: typeof c.system === "function" ? ofChat(c.system) : c.system,
      onTranscript: notFresh(c.onTranscript), onCompact: notFresh(c.onCompact), onLost: notFresh((chat) => this.lost(chat, "claude")),
      session: (key) => { const f = own(key), m = meta(chatOf(key))!; return { id: f ?? m.session, started: !f && m.started, ...(!f && m.from ? { from: m.from } : {}) }; },
      onOwn: (key, account) => { if (chatOf(key) === key) this.wentOn(key, account); },
      started: (key) => { const l = this.logs.get(key); if (l && !l.meta.started) { l.meta.started = true; l.saveMeta(); } },
      opts: ofChat((chat) => this.optsOf(chat)),
      approve: ofChat((chat, a, gone) => this.wantsApproval(chat, a, gone)),
      heldIn: ofChat((chat) => this.heldIn(chat)!),
    });
    this.codex = new CodexDriver({
      ...x, overrides: typeof x.overrides === "function" ? ofChat(x.overrides) : x.overrides, ...(x.env ? { env: ofChat(x.env) } : {}),
      onRollout: notFresh(x.onRollout), onCompact: notFresh(x.onCompact), onLost: notFresh((chat) => this.lost(chat, "codex")),
      thread: (key) => meta(key)?.thread,
      setThread: (key, thread) => { const l = this.logs.get(key); if (l && l.meta.thread !== thread) { l.meta.thread = thread; l.saveMeta(); } },
      opts: ofChat((chat) => this.optsOf(chat)),
      approve: ofChat((chat, a, gone) => this.wantsApproval(chat, a, gone)),
      heldIn: ofChat((chat) => this.heldIn(chat)!),
      temps: () => o.folders?.temps() ?? { slashTmp: false, tmpdir: false },
    });
    this.openModels = o.open ? new OpenModelDriver({ ...o.open, tools: ofChat(o.open.tools), onTrim: notFresh(o.open.onTrim), dir: (key) => (chatOf(key) === key ? join(o.dir, key) : this.freshDir(chatOf(key))), opts: ofChat((chat) => this.optsOf(chat)) }) : null;
    const found: ConversationLog[] = [], tried = (name: string, f: () => void) => { try { f(); } catch (e) { o.log?.(`[chats] ${name}: not opened: ${(e as Error).message}`); } };
    for (const name of readdirSync(o.dir)) if (CHAT_ID_RE.test(name)) tried(name, () => { found.push(new ConversationLog(join(o.dir, name))); });
    for (const l of found) this.ranTill = Math.max(this.ranTill, l.meta.updated);
    for (const l of found) tried(l.meta.id, () => this.open(l));
  }

  /** Where a fresh run on an open model keeps its session while it runs. */
  private freshDir(chat: string) { return join(this.o.dir, chat, "fresh"); }
  /** The fresh run a conversation's turn is now, if it's one. */
  freshRun(chat: string): Fresh | null { return this.freshRuns.get(chat) ?? null; }
  // Recovery reads each chat independently. Wait until all are open before writing into a
  // sender's chat. The note is synced first and keyed by delivery, so a crash before the
  // recipient's notice cannot give the sender the same warning twice.
  private warnings = new Map<string, { l: ConversationLog; id: string; at: number; p: Record<string, unknown> }>();
  private senderOf?: (to: string, id: string, text: string) => string | undefined;
  resolveSenders(resolve: NonNullable<Chats["senderOf"]>) {
    this.senderOf = resolve;
    this.warnSenders();
  }
  private warnSenders() {
    for (const [key, { l, id, at, p }] of this.warnings) {
      if (this.logs.get(l.meta.id) !== l) { this.warnings.delete(key); continue; }
      // (the person's own: they're the one to tell)
      if (p.author === "person") {
        try {
          const owing = this.payOwed(l); if (owing) throw owing;
          l.append("chat.notice", { delivery: id, text: `It isn't known whether the agent got your message sent at ${new Date(at).toISOString()}: the host stopped while it was being given. It isn't given again by itself, so that nothing is done twice. Send it again if it still matters.` }, true);
          this.warnings.delete(key);
        } catch (e) { this.o.log?.(`[chats] couldn't record delivery uncertainty (${(e as Error).message})`); }
        continue;
      }
      const from = String(p.from), sent = new Date(at).toISOString();
      const sender = typeof p.fromConversation === "string" ? p.fromConversation : this.senderOf?.(l.meta.id, id, String(p.text));
      if (!sender && !this.senderOf) continue;
      const why = "may not have been read. The host stopped while it was being given.";
      try {
        const source = sender && this.logs.get(sender);
        if (sender && !source && this.exists(sender)) continue;
        if (source && !source.after(0, Number.MAX_SAFE_INTEGER).some((e) => e.method === "chat.note" && e.params.delivery === key)) {
          const to = this.o.agentOf?.(l.meta.id)?.handle;
          this.leaveNote(source.meta.id, `[From this host] Your message${to ? ` to @${to}` : ""} sent at ${sent} ${why} Send it again if it matters.`, key);
        }
        const owing = this.payOwed(l);
        if (owing) throw owing;
        l.append("chat.notice", { delivery: id, text: `The message from @${from} sent at ${sent} ${why} The sender may send it again.` }, true);
        this.warnings.delete(key);
      } catch (e) { this.o.log?.(`[chats] couldn't record delivery uncertainty (${(e as Error).message})`); }
    }
  }

  /** A fresh run's word for the conversation's agent, with its next turn: kept in the log until then. */
  leaveNote(chat: string, text: string, delivery?: string) {
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    l.append("chat.note", { text, ...(delivery ? { delivery } : {}) }, true);
    this.notes.set(chat, [...(this.notes.get(chat) ?? []), { text, delivery }]);
  }
  /** What a sender's note says of a message in doubt (warnSenders) is told it another way, one that's on disk already and
   *  wakes it (messages/ends.ts): the note isn't given as well. */
  saidBetter(chat: string, delivery: string) {
    const l = this.logs.get(chat), its = this.notes.get(chat) ?? [];
    if (!l || !its.some((n) => n.delivery === delivery)) return;
    try { l.append("chat.note", { text: "", delivery, over: true }, true); } catch { return; }
    this.notes.set(chat, its.filter((n) => n.delivery !== delivery));
  }

  private open(l: ConversationLog, made = false) {
    // (each event as it's written, as when it's read back: what's open is always what the log says)
    let ready = false;
    const qs = new Questions(() => { if (ready && this.logs.get(l.meta.id) === l) this.o.onList?.(); });
    const ends = new Endings(), theirs = new TheirTurns(), turnEnds = new TurnEnds(this.times.soon), activity = new Activity(l.meta.created);
    this.activity.set(l, activity);
    // (read once, for both passes: every conversation is read as the host starts)
    const events = made ? [] : l.after(0, Number.MAX_SAFE_INTEGER);
    if (!made) { for (const e of events) { qs.apply(e); ends.apply(e); theirs.apply(e); turnEnds.apply(e); activity.apply(e); } ends.over(); }
    this.questions.set(l.meta.id, qs);
    this.endings.set(l.meta.id, ends);
    this.turnEnds.set(l.meta.id, turnEnds);
    this.theirs.set(l.meta.id, theirs);
    l.onEvent = (e) => { ends.apply(e); theirs.apply(e); if (turnEnds.apply(e)) this.saysEnded(l); this.setTimer(l.meta.id); activity.apply(e); if (!this.applied) qs.apply(e); this.o.onEvent?.(e); };
    l.onCloseError = (e) => this.o.log?.(`[chats] ${l.meta.id}: the log's chunk didn't close (${e.message}): it closes later`);
    this.logs.set(l.meta.id, l);
    this.arriving.delete(l.meta.id);
    // (what the log says of each message, by its last sending: it ran (its own turn logged an event, or a receipt
    //  says it started or was delivered), it was dropped, or it was still waiting when the host last stopped, or its turn
    //  never began: those two go on waiting (below); or it was never accepted (logged, but neither its turn nor its receipt
    //  was): dropped now, with its receipt, and sending it again runs it)
    //  (a wake from this host whose turn only began: the host stopped before its agent was given it, so it was never
    //  accepted either, and its watch sends it again (had). One noted as on its way ("dispatching") with nothing from its
    //  agent after may have been taken: as with a steer, it's never given again by itself, and the person is told)
    // (at: when its turn started, so messageState still says it after a restart)
    let prep: { turn: string; program: string; failed: boolean; out?: true } | null = null;
    const stops = new Set<unknown>();
    // Only an accepted queue entry can be in doubt here. A turn with no message list (older
    // hosts) may have taken it before its receipt made it to disk.
    const waitingAgents = new Set<string>(), inTurn = new Set<string>(), ambiguous = new Set<string>();
    const reported = new Set<string>(), recorded = new Map<string, boolean>();
    let worked = false;
    // (the turn that goes on after an update: what it was for, and whether its agent did anything)
    const on = l.waits?.on;
    let onFor: string[] = [], onWorked = false, onHad = false;
    const dismissed = new Set<string>();
    const said = new Map<string, { p: Record<string, unknown>; at: number; seq: number; turn?: string }>();
    const seen = new Set<string>(), state = new Map<string, { s: "ran" | "waiting" | "unsettled" | "dropped" | "dispatching"; at: number; turn?: string; host?: boolean; away?: boolean; why?: unknown; told?: boolean; unsaid?: boolean; unread?: string; /** it went into a turn, and wasn't known to be read */ maybe?: boolean; notHad?: true; off?: boolean; update?: boolean; /** its agent has it, by the log */ known?: true; /** its turn was cut off before its agent had it */ back?: true }>(), turns = new Map<string, string[]>();
    // (the last turn, while its log has no end: the host stopped while it ran; `why`: it says why it ended; `more`: it says
    //  more than that it began; `stopped`: the person had pressed Stop)
    let cut: { turn: string; agent: unknown; why?: boolean; more?: boolean; stopped?: boolean } | null = null;
    // (the last turn, if the host's end cut it off, said now or before)
    let halted: string | undefined;
    // (the last turn that began)
    let began: string | undefined;
    // (what the last turn's agent was given, as it was noted; marks: its host notes that; found: a start has looked what became of it, once)
    type Noted = { sum?: string; mark?: Mark; /** the others given with it, as one */ ids?: readonly string[] };
    const noted = (p: Record<string, unknown>): Noted => ({ ...(typeof p.sum === "string" ? { sum: p.sum } : {}), ...(isMark(p.mark) ? { mark: p.mark } : {}) });
    // (its driver took these as read, by what its agent's program did; and nothing was done since)
    const justRead = new Set<string>();
    let hand: { agent: ChatAgent; its: string[]; marks: boolean; given?: Noted; found?: true; settled?: true; steers: Map<string, Noted> } | null = null;
    /** whether that's of what went into the turn that ran, not of what began it */
    const into = (p: Record<string, unknown>) => !!hand && p.turn_id === began && typeof p.sum === "string";
    this.notes.delete(l.meta.id);
    if (!made) {
      rmSync(this.freshDir(l.meta.id), { recursive: true, force: true });
      const own = new Map<string, string>();
      let notes: Note[] = [], offered = 0;
      for (const e of events) {
        if (e.method === "chat.note") {
          const { text, delivery } = e.params;
          if (e.params.over === true) {
            const at = notes.findIndex((n) => n.delivery === delivery);
            if (at >= 0) { notes.splice(at, 1); if (at < offered) offered--; }
            continue;
          }
          notes.push({ text: String(text), delivery: typeof delivery === "string" ? delivery : undefined });
          this.notes.set(l.meta.id, notes);
          continue;
        }
        if (e.method === "chat.dismiss") { dismissed.add(String(e.params.question)); continue; }
        if (e.method === "chat.notice" && typeof e.params.delivery === "string") reported.add(e.params.delivery);
        if (e.method === "chat.notice" && typeof e.params.wake === "string") { const r = state.get(e.params.wake); if (r) r.told = true; continue; }
        if (e.method === "chat.given") { if (hand && e.params.turn_id === began) { if (e.params.found === true) { hand.found = true; if (e.params.had === true) { worked = true; if (began === on) onHad = true; } } else if (e.params.settled === true) hand.settled = true; else {
          // (a second time: its session was gone, and a new one is given it all, with what had been put in meanwhile)
          const n = noted(e.params);
          if (hand.given && n.mark) for (const x of hand.steers.values()) x.mark = n.mark;
          hand.given = n;
        } } continue; }
        if (e.method === "turn.event") {
          const ev = e.params.event as { type: string; state?: string; program?: unknown; code?: unknown; waits?: unknown; agent?: unknown } | undefined, turn = e.params.turn_id as string;
          if (ev?.type === "model_prep" && ev.program && (ev.state === "load" || ev.state === "failed")) prep = { turn, program: String(ev.program), failed: ev.state === "failed" };
          else if (ev?.type === "turn_error" && ev.code === NOT_SIGNED_IN && ev.waits === true) prep = { turn, program: agentName(ev.agent === "codex" ? "codex" : "claude"), failed: true, out: true };
          else if (!(prep?.failed && prep.turn === turn && ev?.type === "turn_finished")) prep = null;
          if (ev?.type === "turn_started") {
            // (the notes fresh runs left went with this turn, if it was the conversation's agent's)
            offered = 0;
            if (notes.length && !(Array.isArray(e.params.messages) ? e.params.messages : []).some((m) => said.get(m)?.p.own || said.get(m)?.p.fresh || said.get(m)?.p.command)) {
              // A start alone doesn't show that the sender received a delivery warning.
              notes = notes.filter((n) => n.delivery);
              offered = notes.length;
              this.notes.set(l.meta.id, notes);
            }
            worked = false;
            inTurn.clear();
            if (!Array.isArray(e.params.messages)) {
              for (const id of waitingAgents) ambiguous.add(id);
              waitingAgents.clear();
            }
            cut = { turn, agent: e.params.agent }; halted = undefined; began = turn;
            hand = { agent: e.params.agent as ChatAgent, its: (Array.isArray(e.params.messages) ? e.params.messages : []).filter((m) => said.has(m)), marks: e.params.marks === true, steers: new Map() };
            if (turn === on) onFor = (Array.isArray(e.params.messages) ? e.params.messages : []).filter((m) => said.has(m));
            for (const m of Array.isArray(e.params.messages) ? e.params.messages : []) {
              if (waitingAgents.delete(m)) inTurn.add(m);
              const x = state.get(m);
              // (another host's: that it was given is a receipt of its own)
              if (x?.away) { if (x.s !== "ran") { x.s = "unsettled"; x.turn = said.get(m)!.turn = turn; turns.set(turn, [...new Set([...(turns.get(turn) ?? []), m])]); } continue; }
              // (unsaid: its receipt wasn't written. One that ran: given again, for the program its first turn had wasn't there)
              if (x && (x.s === "ran" || !x.host && (x.s === "waiting" || x.s === "unsettled"))) { x.unsaid = x.s === "waiting" || x.turn !== turn; x.s = "ran"; x.at = e.t; said.get(m)!.turn = turn; }
            }
          } else if (cut?.turn === turn) { if (ev?.type === "turn_finished") cut = null; else { cut.more = true; if (ev?.type === "turn_error") { cut.why = true; if (ev.code === CUT_OFF.code) halted = turn; } } }
          if (began === turn && ev && WORK.has(ev.type)) {
            worked = true; justRead.clear();
            if (turn === on) onWorked = true;
            if (offered) {
              notes.splice(0, offered);
              offered = 0;
            }
          }
          const id = own.get(e.params.turn_id as string), r = id === undefined ? undefined : state.get(id), type = (e.params.event as { type: string })?.type;
          if (r && (r.s === "unsettled" || r.host && r.s === "dispatching") && r.turn === e.params.turn_id && !r.away && !(r.host && (BEGUN.has(type) || type === "turn_error" && r.s === "unsettled"))) r.s = "ran";
          // (another host's that its agent wasn't given: ended by the person, it's over; cut off as this host stopped, it goes on
          //  waiting; broken off otherwise, that host brings it again; else what went wrong is in the conversation)
          if (ev?.type === "turn_finished") for (const x of turns.get(turn) ?? []) {
            const q = state.get(x), v = e.params.event as { outcome?: string; ended?: Ended };
            if (q?.s !== "unsettled" || q.turn !== turn || halted === turn && v.ended?.by !== "person") continue;
            q.s = v.outcome === "interrupted" ? "dropped" : "ran"; q.why = v.ended?.by === "person" ? undefined : "restart";
          }
          continue;
        }
        // (the person's Stop, for the turn that ran or, none running, the last: what waited then doesn't run, also if the
        //  host died before it could say so)
        if (e.method === "chat.stop") {
          stops.add(e.params.turn_id);
          // (one that waited for its program, and was stopped as the host went: it doesn't go on, and its end is written)
          if (prep && !prep.failed && prep.turn === e.params.turn_id) prep = null;
          if (began !== undefined && began !== e.params.turn_id) continue;
          if (cut) cut.stopped = true;
          for (const r of state.values()) if (r.s === "waiting" || r.unread === e.params.turn_id) r.off = true;
          continue;
        }
        const id = e.params.id;
        if (typeof id !== "string") continue;
        // (several, given at once: another host's as a turn begins, any agents' as it runs)
        if (e.method === "chat.receipt" && Array.isArray(e.params.ids)) { for (const x of e.params.ids) { const r = state.get(x); if (r?.away && !into(e.params)) { r.s = "ran"; r.at = e.t; } else if (r) { r.s = "dispatching"; waitingAgents.delete(x); } if (r && into(e.params)) hand!.steers.set(x, { ...noted(e.params), ids: e.params.ids as string[] }); } continue; }
        if (e.method === "chat.message") {
          const turn = typeof e.params.turn_id === "string" ? e.params.turn_id : undefined;
          // (sent again: its place is the last one's)
          waitingAgents.delete(id); ambiguous.delete(id); inTurn.delete(id);
          state.delete(id);
          const away = e.params.author === "agent" && id.startsWith(AWAY_ID);
          state.set(id, { s: "unsettled", at: e.t, turn, host: e.params.author === "host", away });
          if (away && turn) turns.set(turn, [id]);
          if (turn) own.set(turn, id);
          said.set(id, { p: e.params, at: e.t, seq: e.seq, turn });
        } else if (e.method === "chat.receipt") {
          // (taken back by the person, also one that never came)
          if (e.params.state === "dropped" && e.params.reason === "withdrawn") this.keepOut(l.meta.id, id);
          if (!state.has(id)) continue;
          const r = state.get(id)!, st = e.params.state;
          if (st === "possibly_delivered" && !r.host) { recorded.set(id, e.params.say === true); ambiguous.add(id); }
          else if (st === "queued") ambiguous.delete(id);
          if (st === "dispatching" && into(e.params)) hand!.steers.set(id, noted(e.params));
          // (another host's has receipts of its own for this, and that host asks: became)
          if (!r.away && said.get(id)?.p.author === "agent") {
            if (st === "queued") waitingAgents.add(id);
            else if (st === "dispatching" || st === "delivered") waitingAgents.delete(id);
            else if (st === "started") {
              waitingAgents.delete(id); ambiguous.delete(id);
              if (e.params.turn_id === began) inTurn.add(id);
            }
          }
          if (st === "started" && typeof e.params.turn_id === "string") said.get(id)!.turn = e.params.turn_id;
          // (its turn began; that it was given is a receipt of its own, before or after this one)
          if (r.away && st === "started") { if (r.s !== "ran") { r.s = "unsettled"; r.turn = String(e.params.turn_id); turns.set(r.turn, [...new Set([...(turns.get(r.turn) ?? []), id])]); } continue; }
          if (st === "delivered") r.maybe = true; else if (st === "read") delete r.maybe;
          if (r.away && st === "dispatching" && !into(e.params)) { r.s = "ran"; r.at = e.t; continue; }
          r.s = st === "queued" ? "waiting" : st === "dropped" ? "dropped" : st === "dispatching" ? "dispatching"
            : st === "started" || st === "delivered" || st === "possibly_delivered" ? "ran" : r.s;
          if (st === "started") r.unsaid = false;
          if (st === "queued") r.update = e.params.reason === "update";
          // (delivered into a turn whose agent isn't known to have had it)
          if (st === "read") { r.known = true; justRead.add(id); }
          if (st === "delivered") r.unread = String(e.params.turn_id); else if (st === "read" || st === "dropped" || st === "queued") delete r.unread; else if (st === "unread") r.notHad = true;
          if (r.s === "ran") r.at = e.t;
          r.why = e.params.reason;
        }
      }
    }
    // (killed while its agent's program was still being looked for, before the log said so: what's kept of it says that it
    //  waited)
    const last = cut as { turn: string; agent: unknown; more?: boolean; stopped?: boolean } | null;
    if (last && !last.more && !last.stopped && l.waits?.turn?.id === last.turn) prep = { turn: last.turn, program: last.agent === "open" ? "" : agentName(last.agent === "codex" ? "codex" : "claude"), failed: false };
    // (what the turn that got nothing was for, and what's queued behind it; an answer that failed is one to try again only
    //  while its question is open)
    const asked = (id: string) => { const q = said.get(id)!.p.answers; return typeof q === "string" ? qs.answered(id) ?? qs.find(q) ?? (on === undefined ? undefined : qs.answered(onId(on), q)) : undefined; };
    // (an answer whose question the person closed since, or answered anew)
    const closed = (id: string) => { const q = said.get(id)!.p.answers, ids = [...said.keys()]; return typeof q === "string" && !asked(id) && (dismissed.has(q) || ids.slice(ids.indexOf(id) + 1).some((x) => said.get(x)!.p.answers === q)); };
    const msg = (id: string): Msg => {
      const p = said.get(id)!, r = state.get(id), m: Msg = { ...msgOf(id, p.at, p.p, asked(id), l.waits?.context[id]), seq: p.seq, ...(r?.update ? { update: true as const } : {}) };
      if (m.host && Array.isArray(p.p.its)) { m.its = p.p.its.filter((x) => said.has(x)).map(msg); m.had = p.p.had === true; }
      return r?.maybe ? saidAgain(m) : m;
    };
    const waits = prep as { turn: string; program: string; failed: boolean; out?: true } | null, kept = new Set<string>(), now = Date.now();
    let gone = cut as { turn: string; agent: unknown; why?: boolean; stopped?: boolean } | null, behind = false;
    if (waits) {
      const w = l.waits?.turn?.id === waits.turn ? l.waits.turn : null, its = (id: string) => said.get(id)!.turn === waits.turn;
      const mine = [...state].filter(([id, r]) => its(id) && (r.s === "ran" || !waits.failed && (!!r.host || !!r.away) && r.s === "unsettled") && !(waits.failed && said.get(id)!.p.answers && !asked(id)));
      // (one that failed may have been for an answer only, its question closed since: what's behind it still waits)
      if (mine.length || waits.failed && [...state].some(([, r]) => r.s === "waiting")) {
        this.ungiven.set(l.meta.id, { ...waits, ...(waits.out && l.waits?.go === waits.turn ? { go: true as const } : {}), msgs: mine.map(([id]) => msg(id)), ...(w && !waits.failed ? { opts: { model: modelOf({ agent: l.meta.agent, model: w.model }), effort: w.effort } } : {}) });
        if (!waits.failed) for (const [id, r] of mine) {
          kept.add(id);
          // (a wake: whether its agent had it isn't known until its turn begins, so its watch doesn't give it again)
          if (r.away) r.s = "ran";
          if (r.host) { r.s = "ran"; this.begun.set(l.meta.id, { id, turn: waits.turn }); }
        }
        behind = true;
      }
      // (it wasn't cut off: it goes on waiting, or it said why it failed)
      if (gone?.turn === waits.turn) { if (waits.failed) gone.why = true; else if (behind) gone = null; }
    }
    // (the turn that was cut off, once: whether its agent has what it was being given is in that one's own record)
    const T = gone?.turn ?? halted, h = hand as { agent: ChatAgent; its: string[]; marks: boolean; given?: Noted; found?: true; settled?: true; steers: Map<string, Noted> } | null, had = new Set<string>();
    const look = h && T !== undefined && T === began && !h.found && !stops.has(T) && waits?.turn !== T ? h : null;
    let turnHas: Has | undefined;
    const words = (id: string) => wordsOf(msg(id).text, said.get(id)!.p.author === "agent"), after = (m: Mark, agent: ChatAgent, live = false) => { if (this.o.alone === false) return null; try { return this.driver(agent).after(m, live); } catch { return null; } };
    const given = ([id, n]: [string, Noted]): Given => ({ words: words(id), ...(n.sum ? { sum: n.sum } : {}), ...(n.ids ? { as: n.ids[0] } : {}), ...(state.get(id)!.known ? { had: true as const } : {}) });
    if (look) {
      // (a host that stopped in an orderly way left that record on the disk: the computer may have been started anew since)
      if (look.settled) for (const x of [look.given, ...look.steers.values()]) if (x?.mark) x.mark = { ...x.mark, boot: bootNow() };
      if (worked) turnHas = "has";
      else if (look.marks) turnHas = !look.given ? "hasnt" : look.given.mark ? hasTurn(after(look.given.mark, look.agent), look.its.map(words), look.given.sum, look.given.mark) : "unknown";
      // (a host from before this noted only that it was giving another host's)
      else if (gone) turnHas = "unknown";
      const did = worked;
      if (turnHas === "has") { worked = true; if (on === T) onHad = true; }
      // (so it has the end of the chat too, if that was to go with it)
      if (turnHas === "has" && l.meta.lost?.agent === look.agent && !look.its.some((id) => said.get(id)!.p.command)) this.caughtUp(l);
      for (const id of look.its) {
        const r = state.get(id)!;
        if (r.off || r.known || kept.has(id) || ambiguous.has(id) || (r.s === "ran" ? said.get(id)!.turn !== T : r.s !== "dispatching")) continue;
        if (turnHas === "has") { if (!did) had.add(id); }
        else if (r.host) { if (turnHas === "hasnt") r.s = "unsettled"; }
        else if (turnHas === "hasnt" && closed(id)) {}
        else if (turnHas === "hasnt") { r.s = "waiting"; r.back = true; r.at = Math.max(r.at, said.get(id)!.at); inTurn.delete(id); }
        else if (look.marks ? on !== T : r.away) ambiguous.add(id);
      }
      const sent = [...look.steers].filter(([id]) => { const r = state.get(id)!; return !r.off && !ambiguous.has(id) && (justRead.has(id) || !r.known && (r.s === "dispatching" || r.s === "ran" && r.unread === T)); });
      const mark = [...look.steers.values()].find((x) => x.mark)?.mark;
      if (sent.length) {
        const also = [...[...look.steers].filter((x) => !sent.includes(x)).map(given), ...look.its.map((id) => ({ words: words(id) })), ...(look.given?.sum ? [{ words: "", sum: look.given.sum }] : [])];
        const each = mark && sent.every(([, n]) => n.mark) ? hasEach(after(mark, look.agent), sent.map(given), also, mark) : sent.map((): Has => "unknown");
        sent.forEach(([id], i) => {
          const r = state.get(id)!;
          if (each[i] === "has") { r.s = "ran"; delete r.unread; if (!r.known) had.add(id); }
          else if (each[i] === "unknown" && r.known) {}
          else if (each[i] === "unknown") { delete r.unread; if (r.host) r.s = "dispatching"; else ambiguous.add(id); }
          // (what a watch saw is given again by that)
          else if (r.host) { r.s = "unsettled"; delete r.unread; }
          else { r.s = "waiting"; r.back = true; delete r.unread; delete r.maybe; }
        });
      }
    }
    // (the person's Stop, and the host gone before it was settled: of other agents' messages on their way into that turn, those
    //  its agent's own record has were read, as at a Stop (readByStop); the others are dropped, below)
    if (h && gone && T === began && stops.has(T!)) {
      const sent = [...h.steers].filter(([id]) => { const r = state.get(id)!; return said.get(id)!.p.author === "agent" && (r.unread === T || r.s === "dispatching") && !ambiguous.has(id); }), mark = [...h.steers.values()].find((x) => x.mark)?.mark;
      if (sent.length && mark) hasEach(after(mark, h.agent, true), sent.map(given), [...h.steers].filter((x) => !sent.includes(x)).map(given), mark, true).forEach((x, i) => {
        const id = sent[i][0], r = state.get(id)!;
        if (x === "has") { r.s = "ran"; r.known = true; delete r.off; delete r.unread; had.add(id); }
      });
    }
    // A synced start without evidence of work can fall on either side of the handoff. Don't
    // replay it, even if its "started" receipt was torn. A turn still waiting for its program
    // hasn't reached the agent and follows the ordinary preparation path above.
    // (nor what an update cut off: that's said to its agent again as the turn goes on)
    if (!look?.marks && !worked && began && (gone?.turn === began || halted === began) && !stops.has(began) && waits?.turn !== began && on !== began) {
      for (const id of inTurn) ambiguous.add(id);
    }
    // (another agent's, on its way into the turn: its agent may have it)
    for (const [id, r] of state) if (r.s === "dispatching" && said.get(id)!.p.author === "agent") ambiguous.add(id);
    for (const id of ambiguous) {
      const r = state.get(id)!, m = said.get(id)!;
      if (r.off || r.s === "dropped" || kept.has(id)) continue;
      // (nothing it did since shows that it had this one: a turn is given them all, or none)
      r.s = "ran"; r.unsaid = false;
      if (!recorded.has(id)) { r.at = now; this.receipt(l, { id, state: "possibly_delivered", reason: "restart", say: true }); }
      this.uncertain.add(`${l.meta.id}/${id}`);
      // (a host from before this said it to an agent that sent it, and to nobody else: that's long past)
      if (!reported.has(id) && ((recorded.get(id) ?? true) || m.p.author === "agent" && !r.away)) this.warnings.set(`${l.meta.id}/${id}`, { l, id, at: m.at, p: m.p });
    }
    // (what never ran waits again, and runs once the host is up: what was queued, what was to begin a turn that never did,
    //  and a steer the turn that was cut off isn't known to have had. A wake doesn't: its watch gives it again; nor what
    //  the person stopped)
    const again = [...state].filter(([id, r]) => {
      if (r.host || r.off || r.away && stops.has(r.turn) || !behind && now - (r.update ? Math.max(r.at, this.ranTill) : r.at) >= KEEP_MS && said.get(id)?.p.author !== "agent") return false;
      return r.s === "waiting" || r.s === "unsettled" && r.turn || r.s === "ran" && !!r.unread && (r.unread === (gone?.turn ?? halted) || said.get(id)!.p.author === "agent" && !stops.has(r.unread));
    });
    for (const [id, r] of again) { r.s = "ran"; r.unsaid = false; kept.add(id); }
    if (again.length) this.queued.set(l.meta.id, again.map(([id, r]) => ({ ...msg(id), kept: behind ? Infinity : r.update ? Math.max(r.at, this.ranTill) : r.at })));
    // (a turn that an update cut off goes on, unless it has: the message that says so is in the log, and its agent may have it)
    const resumed = on === undefined ? undefined : state.get(onId(on));
    // (one that was itself the host's, to go on with another: what that was for)
    const of = onFor.length === 1 ? said.get(onFor[0])!.p : {};
    if (Array.isArray(of.its)) { onFor = of.its.filter((x) => said.has(x)); if (of.had === true) onHad = true; }
    // (another host's that its agent wasn't given isn't of it: that one waits itself. Nor an answer whose question was closed since)
    const its = onFor.filter((id) => !again.some(([x]) => x === id) && !closed(id)), nothing = !onWorked && !!onFor.length && !its.length;
    if (nothing && onFor.every(closed)) this.turnEnds.get(l.meta.id)!.lapse();
    if (on !== undefined && !nothing && (!resumed || resumed.s === "unsettled" || resumed.s === "dropped" && resumed.why === "restart")) this.on.set(l.meta.id, { turn: on, its: its.filter((id) => !said.get(id)!.p.answers || !!asked(id)).map(msg), ...(onWorked || onHad || !its.length ? {} : { lost: true }) }); else this.on.delete(l.meta.id);
    this.tidyWaits(l);
    // (a wake, or another host's message, whose turn the person stopped before its agent had it, or that waited behind that
    //  one: it isn't given again)
    const over = [...state].filter(([id, r]) => (r.host || r.away) && r.s === "unsettled" && stops.has(r.turn) || r.away && r.off && r.s === "waiting" || r.off && r.s === "ran" && !!r.unread && said.get(id)!.p.author === "agent");
    for (const [, r] of over) { r.s = "dropped"; r.why = undefined; }
    for (const [id, r] of state) if (r.s === "ran" || r.s === "dispatching") seen.add(id);
    this.seen.set(l.meta.id, seen);
    this.fell.set(l.meta.id, new Map([...state].filter(([id]) => !seen.has(id)).map(([id, r]) => [id, r.s === "dropped" ? fellAs(r.why) : "dropped"])));
    this.gaveUp.set(l.meta.id, new Set([...state].filter(([, r]) => r.host && r.s === "dropped" && r.why !== "restart").map(([id]) => id)));
    delete l.meta.asking; // (an older host's mark: the log says it)
    for (const [id] of over) { this.fate(l.meta.id, id, "dropped"); this.receipt(l, { id, state: "dropped" }); }
    const queued = new Set(again.map(([id]) => id));
    for (const [id, r] of state) if (seen.has(id) && !queued.has(id) && now - r.at < FATE_MS) this.fate(l.meta.id, id, "started", r.at);
    for (const [id, r] of state) {
      if (r.unsaid) this.receipt(l, { id, state: "started", turn_id: said.get(id)!.turn });
      // (the host's own word, its agent not known to have had it)
      if (r.host && id.startsWith(WORD) && (r.s === "unsettled" || r.s === "dispatching" || r.s === "ran" && r.unread)) this.wordAgain(l, id, String(said.get(id)?.p.text ?? ""));
      if (r.s === "waiting" || r.s === "unsettled") { this.fate(l.meta.id, id, "dropped"); this.receipt(l, { id, state: "dropped", reason: "restart" }); }
      // (a wake put into a turn that was cut off, its agent not known to have had it: its watch gives it again, so no turn
      //  that goes on does)
      if (r.host && r.s === "ran" && r.unread) { if (!id.startsWith(WORD)) this.missed.add(`${l.meta.id}/${id}`); if (!r.notHad) this.receipt(l, { id, state: "unread", turn_id: r.unread, reason: "restart" }); }
      // (a steer on its way to the agent when the host stopped: it may have reached it, so it isn't run again, and
      //  sending it again is a duplicate; the receipt says so)
      else if (r.s === "dispatching") { if (r.host) this.maybeGiven(l, id, r.told, had.has(id)); else this.receipt(l, { id, state: "possibly_delivered", reason: "restart" }); }
      else if (had.has(id)) this.receipt(l, { id, state: "read", turn_id: T });
    }
    // (no turn runs now, so what one was given and its agent isn't known to have had, it never had: written down, so
    //  every later start reads the same)
    for (const id of qs.waiting()) if (!kept.has(id)) this.receipt(l, { id, state: "unread", reason: "restart" });
    if (gone) this.endCut(l, gone, ends.wasCut(gone.turn));
    // (another host's that goes on waiting: said, so every later start reads it so, whatever its turn's end is)
    //  (nor is one that went into that turn, and may be read there, taken for given)
    for (const [id, r] of again) if (r.away && r.turn || r.back || r.unread && said.get(id)!.p.author === "agent") this.receipt(l, { id, state: "queued" });
    if (look) try { const owing = this.payOwed(l); if (owing) throw owing; l.append("chat.given", { turn_id: T, found: true, ...(turnHas === "has" ? { had: true } : {}) }); } catch (e) { this.o.log?.(`[chats] ${l.meta.id}: what its agent had isn't noted yet (${(e as Error).message})`); }
    this.late(l);
    ready = true;
  }
  private saysEnded(l: ConversationLog) {
    queueMicrotask(() => { if (!this.stopping && this.logs.get(l.meta.id) === l) try { this.o.onEnded?.(l.meta.id); } catch (e) { this.o.log?.(`[chats] ${l.meta.id}: who waits for its agent wasn't told of a turn's end (${(e as Error).message})`); } });
  }
  /** What became of another agent's message to this conversation; null: not known. */
  fateOf(chat: string, id: string): Fate | null { return this.turnEnds.get(chat)?.fate(id) ?? null; }
  /** The turn it runs, by its id. */
  turnNow(chat: string): string | undefined { return this.running.get(chat)?.id; }
  /** What became of a turn, as the log has it: over, or cut off by the host's own end; null: it isn't said to have ended. */
  turnWas(chat: string, turn: string): "over" | "cut" | null { const e = this.turnEnds.get(chat)?.endOf(turn); return !e ? null : e.kind === "host" ? "cut" : "over"; }
  /** How its turns ended, those still known, the oldest first. */
  endsOf(chat: string): TurnEnd[] { return this.turnEnds.get(chat)?.all() ?? []; }
  /** Whether a turn was to go on by itself so soon that it's nobody's news (goes-on.ts). */
  isSoon(end: TurnEnd): boolean { return !!end.again && end.again.at - end.at < this.times.soon; }
  /** The start of what its agent wrote last. */
  lastReply(chat: string): string { const l = this.logs.get(chat); return (l && this.activity.get(l)?.lastReply) || ""; }
  /** Whether its provider refuses whatever it's asked (turnends.ts), and it isn't put back to before that by itself. */
  isStuck(chat: string): boolean { const l = this.logs.get(chat); return this.turnEnds.get(chat)?.stuck === true && !(l && this.goesBack(l)); }
  /** What its agent does now: works (since), waits for the person (since: an answer, or something to allow), stopped by
   *  itself (an end that isn't well, but for the person's Stop), or is idle. */
  stateOf(chat: string): AgentState | null {
    const l = this.logs.get(chat);
    if (!l) return null;
    const since = this.activity.get(l)!.activeSince, turns = this.turnEnds.get(chat)!, end = turns.lastEnd(), asks = this.openApprovals(chat)[0], n = this.queued.get(chat)?.length, more = n ? { queued: n } : {};
    if (this.running.has(chat)) return { ...(asks ? { is: "person", at: asks.at } : { is: "working", at: since }), ...more };
    if (end?.kind && end.kind !== "stopped") return { is: "ended", at: end.at, kind: end.kind, ...(this.isStuck(chat) ? { stuck: true as const } : {}), ...(turns.goesOn && !this.o.wakesPaused?.() ? { again: turns.goesOn.again.at } : {}), ...more };
    const q = this.questions.get(chat)!.open().at(-1);
    return { ...(q ? { is: "person", at: q.at } : { is: "idle", at: since }), ...(end ? { last: end.kind ? "stopped" as const : "well" as const } : {}), ...more };
  }
  /** The end of a turn that ran as the host died: the person's Stop, if they had pressed it. `tell`: its agent is told of
   *  it, also after another start. (What can't be written now is at the next start.) */
  private endCut(l: ConversationLog, { turn, agent, why, stopped }: { turn: string; agent?: unknown; why?: boolean; stopped?: boolean }, tell: boolean) {
    try {
      const owing = this.payOwed(l);
      if (owing) throw owing;
      const end = stopped ? { type: "turn_finished", outcome: "interrupted", ended: { by: "person", why: "stopped" }, kind: "stopped" } : { type: "turn_finished", outcome: "error", kind: "host", ...(tell ? { ended: { by: "nobody" } } : {}), ...(this.on.get(l.meta.id)?.turn === turn ? { again: afterUpdate() } : {}) };
      for (const event of [...(why || stopped ? [] : [CUT_OFF]), end]) l.append("turn.event", { turn_id: turn, ...(agent ? { agent } : {}), event });
    } catch (e) { this.o.log?.(`[chats] ${l.meta.id}: a turn cut off by the host's end isn't ended in its log yet (${(e as Error).message})`); }
  }
  private seenIds(l: ConversationLog): Set<string> { return this.seen.get(l.meta.id)!; }
  /** A receipt now, or, if it can't be written yet, before the conversation's next event (in the order they came). */
  private receipt(l: ConversationLog, r: Record<string, unknown>) {
    // (what it says is so now, whenever it can be written: nothing else is written before it, so a restart reads the same)
    this.questions.get(l.meta.id)?.apply({ t: Date.now(), method: "chat.receipt", params: r });
    this.owe(l, r);
    if (r.state === "dropped" && this.names.get(l.meta.id)) this.names.delete(l.meta.id);
  }
  private owe(l: ConversationLog, r: Record<string, unknown>) {
    const o = this.owed.get(l.meta.id) ?? [];
    o.push(r); this.owed.set(l.meta.id, o);
    const err = this.payOwed(l);
    if (err) this.o.log?.(`[chats] ${l.meta.id}: a receipt wasn't written yet (${err.message}): it's written with the next event`);
  }
  /** The receipts owed, written in order; the error that stopped them, if one did. */
  private payOwed(l: ConversationLog): Error | null {
    const o = this.owed.get(l.meta.id);
    if (!o?.length) return null;
    while (o.length) {
      this.applied = !o[0].event;
      try { if (o[0].event) l.append("turn.event", o[0].event as Record<string, unknown>, true); else if (o[0].stop) l.append("chat.stop", o[0].stop as Record<string, unknown>, true); else if (o[0].notice) l.append("chat.notice", o[0].notice as Record<string, unknown>, true); else l.append("chat.receipt", o[0], true); o.shift(); } catch (e) { return e as Error; } finally { this.applied = false; }
    }
    this.owed.delete(l.meta.id);
    return null;
  }
  /** A receipt that accepts a message ("dispatching", "queued"): written and synced now, or the message isn't taken
   *  (it's forgotten as sent, so sending it again runs it, and dropped, its receipt owed), and the send fails. `context`:
   *  what it came with, kept for a restart that finds it waiting. */
  private accept(l: ConversationLog, r: Record<string, unknown> & { id: string }, context?: unknown) {
    try {
      if (context !== undefined) l.saveWaits({ ...l.waits, context: { ...l.waits?.context, [r.id]: context } });
      l.append("chat.receipt", r, true);
    }
    catch (e) {
      this.seenIds(l).delete(r.id);
      this.receipt(l, { id: r.id, state: "dropped", reason: "storage" });
      throw new Error(`the message wasn't taken: its receipt couldn't be written (${(e as Error).message}); send it again`);
    }
  }
  /** Messages that won't run: forgotten as sent (so sending one again runs it), each with a "dropped" receipt. */
  private drop(l: ConversationLog, msgs: { id: string }[], reason?: string) {
    const seen = this.seen.get(l.meta.id);
    for (const d of msgs) { seen?.delete(d.id); this.arriving.get(l.meta.id)?.ids.delete(d.id); this.fell.get(l.meta.id)?.set(d.id, fellAs(reason)); this.fate(l.meta.id, d.id, "dropped"); this.receipt(l, { id: d.id, state: "dropped", ...(reason ? { reason } : {}) }); }
    if (msgs.length) this.tidyWaits(l);
  }
  /** What waits for a sign-in in this conversation and was sent too long ago (KEEP_MS): dropped. With nothing left, its
   *  turn says so, and there's nothing to try again. */
  private late(l: ConversationLog) {
    const chat = l.meta.id, u = this.ungiven.get(chat), now = Date.now(), old = (x: Msg) => now - x.at >= KEEP_MS;
    if (!u?.out) return;
    const q = this.queued.get(chat) ?? [], gone = [...u.msgs, ...q].filter(old);
    if (!gone.length) return;
    u.msgs = u.msgs.filter((x) => !old(x));
    const rest = q.filter((x) => !old(x));
    if (rest.length) this.queued.set(chat, rest); else this.queued.delete(chat);
    const over = !this.toTry(chat).length && !rest.length;
    if (over) this.ungiven.delete(chat);
    this.drop(l, gone, "late");
    // (a wake: given up, or its watch would give it again)
    for (const x of gone) if (x.host) this.gaveUp.get(chat)!.add(x.id);
    if (over) this.owe(l, { event: { turn_id: u.turn, agent: l.meta.agent, event: { type: "model_prep", state: "failed", program: u.program, step: "back", text: `Not sent: ${u.program} wasn't signed in here within a day` } } });
    this.o.onList?.();
  }
  /** What waits here is looked at again, just before a turn is given it. Another host's message that waited over a start of this
   *  host: not after a day, nor past its sender's deadline. Nor any whose host doesn't work with this one any more: the person
   *  is told; the same with an agent outside that isn't let in. And of what failed, not what a turn was to give again and has no question to answer now. */
  private recheck(chat: string) {
    const l = this.logs.get(chat), u = this.ungiven.get(chat), q = this.queued.get(chat) ?? [], qs = this.questions.get(chat);
    if (!l || !u && !q.length) return;
    const now = Date.now(), late: Msg[] = [], cut: Msg[] = [], over: Msg[] = [];
    const well = (x: Msg) => {
      if (x.its?.length && u?.failed && u.msgs.includes(x) && !(x.its = x.its.filter((y) => !y.answers || !!qs?.find(y.answers))).length) { over.push(x); return false; }
      if (!x.via) return true;
      if (this.o.works && !this.o.works(x.via.host, x.via.from)) { cut.push(x); return false; }
      if (x.kept === undefined || now - x.kept < KEEP_MS && !(x.via.until !== undefined && x.via.until < now)) return true;
      late.push(x); return false;
    };
    const rest = q.filter(well), had = u?.msgs.length;
    if (u) u.msgs = u.msgs.filter(well);
    if (!late.length && !cut.length && !over.length) return;
    if (rest.length) this.queued.set(chat, rest); else this.queued.delete(chat);
    this.drop(l, over, "said_again"); this.drop(l, late, "late"); this.drop(l, cut, "unlinked");
    for (const from of new Set(cut.map((x) => x.via!.from))) try { const n = cut.filter((x) => x.via!.from === from).length; this.notice(chat, `${n === 1 ? "A message" : `${n} messages`} from @${from} waited here, and ${n === 1 ? "wasn't" : "weren't"} given to this agent: ${from.endsWith(`@${OUTSIDE}`) ? "you don't let that one in" : "that host doesn't work with this one"} any more.`); } catch {}
    if (u && had && !this.toTry(chat).length && !(u.failed && rest.length)) {
      this.ungiven.delete(chat);
      this.owe(l, { event: { turn_id: u.turn, agent: l.meta.agent, event: { type: "model_prep", state: "failed", program: u.program, step: "back", text: "Nothing is left of what this was for" } } });
      this.tidyWaits(l);
    }
    this.o.onList?.();
  }
  /** What became of a message (started, when; or dropped): the latest few thousand, in memory (a restart reads the
   *  last FATE_MS of them from the logs). */
  private fates = new Map<string, { state: "started" | "dropped"; at: number }>();
  private fate(chat: string, id: string, state: "started" | "dropped", at = Date.now()) {
    const k = `${chat}\0${id}`;
    this.fates.delete(k);
    this.fates.set(k, { state, at });
    if (this.fates.size > 5000) this.fates.delete(this.fates.keys().next().value!);
  }
  /** What waits here still of the messages before event `before`, as events: each message's own, and that it's queued. A page
   *  that has only the conversation's end shows them there, however long ago they were sent. */
  waitingBefore(chat: string, before: number): LogEvent[] {
    const l = this.logs.get(chat), q = this.queued.get(chat) ?? [], all = [...(this.ungiven.get(chat)?.msgs ?? []), ...q].filter((m) => m.seq !== undefined && m.seq < before).sort((a, b) => a.seq! - b.seq!);
    const lines = new Map<string, string[]>(), out: LogEvent[] = [];
    let room = WAITING_BYTES;
    for (const m of l ? all : []) {
      let e: LogEvent;
      try { [e] = l!.pick([m.seq!], lines); } catch { continue; } // (its log can't be read there: the page has its end all the same)
      // (more than an answer holds: the person sees them as they scroll up)
      if ((room -= Buffer.byteLength(JSON.stringify(e))) < 0) break;
      out.push(e);
      if (q.includes(m)) out.push({ seq: e.seq, t: e.t, method: "chat.receipt", params: { conversation: chat, id: m.id, state: "queued", ...(m.update ? { reason: "update" } : m.unsteered ? { reason: "no_steer" } : {}) } });
    }
    return out;
  }
  /** A message's state in its conversation: waiting (in the queue, or in the running turn, not known to be read yet),
   *  started (when), dropped, or unknown. */
  messageState(chat: string, id: string): { state: "queued" | "started" | "dropped"; at?: number; uncertain?: true } | null {
    if (this.queued.get(chat)?.some((m) => m.id === id) || this.onWay(chat).some((m) => m.id === id)) return { state: "queued" };
    const delivery = `${chat}/${id}`;
    if (this.uncertain.has(delivery)) return { state: "started", uncertain: true };
    return this.fates.get(`${chat}\0${id}`) ?? null;
  }
  /** …and however long ago, for who must know it for sure: it waits; its turn has begun, and its agent isn't given it yet;
   *  its agent had it; or may have (this host stopped as it was being given: nobody can say); the person stopped it before that; it was too old by then; it was dropped, and can be sent again; null: it never
   *  came. undefined: the conversation can't be opened now, so nobody can say. */
  became(chat: string, id: string): "queued" | "starting" | "had" | "unsure" | "stopped" | "late" | "dropped" | null | undefined {
    if (!this.logs.has(chat)) return this.exists(chat) ? undefined : null;
    if (this.queued.get(chat)?.some((m) => m.id === id)) return "queued";
    if (this.arriving.get(chat)?.ids.has(id) || this.onWay(chat).some((m) => m.id === id)) return "starting";
    if (this.uncertain.has(`${chat}/${id}`)) return "unsure";
    return this.seen.get(chat)!.has(id) ? "had" : this.fell.get(chat)!.get(id) ?? null;
  }
  /** …and of the turn that had a message from elsewhere (theirturns.ts). */
  turnOf(chat: string, id: string): TheirTurn | undefined {
    const was = this.theirs.get(chat)?.of(id), now = was && was !== "runs" ? this.fateOf(chat, id) : null;
    // (one cut short that goes on by itself isn't over till that is: goes-on.ts)
    if (!now || now.is === "dropped") return was;
    if (now.is !== "ended" || now.end.again) return "runs";
    return !now.end.kind ? "ended" : now.end.kind === "stopped" ? "stopped" : now.end.kind === "host" ? "cut" : was;
  }
  /** The messages from elsewhere that its running turn was given. */
  givenNow(chat: string): string[] { return this.running.has(chat) ? [...new Set([...(this.theirs.get(chat)?.given() ?? []), ...this.turnEnds.get(chat)!.given().filter((id) => id.startsWith(AWAY_ID))])] : []; }
  /** Whether a message waits for the host's update (a waiting one that doesn't may still go into the turn that runs). */
  forUpdate(chat: string, id: string): boolean { return !!this.why && !!this.queued.get(chat)?.find((m) => m.id === id)?.update; }
  /** Whether a conversation is on this host: open, or its folder there even if it couldn't be opened now (unreadable
   *  meta, a log format this host can't read yet): only a removed one is gone. */
  exists(chat: string) { return this.logs.has(chat) || (CHAT_ID_RE.test(chat) && existsSync(join(this.o.dir, chat))); }
  private driver(agent: ChatAgent) {
    if (agent === "open") { if (!this.openModels) throw new Error("this host has no open models"); return this.openModels; }
    return agent === "codex" ? this.codex : this.claude;
  }
  private optsOf(chat: string) {
    const o = this.turnOpts.get(chat);
    if (o) return { ...o };
    const m = this.logs.get(chat)?.meta;
    return { model: m ? modelOf(m) : undefined, effort: m?.effort, mode: m?.mode, folder: m?.folder, temperature: m?.temperature, maxSteps: m?.maxSteps };
  }
  /** A conversation as its agent works now: the running turn's mode and folder, as it began with them (one chosen since
   *  is for the next turn); between turns, as it's set. */
  asRuns(chat: string): ChatMeta | undefined {
    const m = this.logs.get(chat)?.meta, o = this.turnOpts.get(chat);
    if (!m || !o) return m;
    const { mode: _m, folder: _f, ...rest } = m;
    return { ...rest, ...(o.mode !== undefined ? { mode: o.mode } : {}), ...(o.folder !== undefined ? { folder: o.folder } : {}) };
  }
  get folders(): Folders | null { return this.o.folders ?? null; }
  /** The folder a conversation's agent works in while it's on a mode that isn't the default, looked at now (throws if none
   *  will do); null on the default: the host's working folder. */
  heldIn(chat: string): string | null {
    const o = this.optsOf(chat);
    if (o.mode === undefined) return null;
    if (!this.o.folders) throw new Error("this host has no folder for a conversation that may not do everything");
    return this.o.folders.at(o.folder);
  }

  /** Its agent waits for the person to allow something: until they answer, or it no longer waits. */
  private wantsApproval(chat: string, a: Approval, gone: AbortSignal): Promise<Allowed> {
    return new Promise((resolve) => {
      if (gone.aborted || !this.logs.has(chat)) return resolve("no");
      const all = this.approvals.get(chat) ?? new Map(), id = randomBytes(12).toString("hex");
      const over = (r: Allowed) => { if (!all.delete(id)) return; if (!all.size) this.approvals.delete(chat); resolve(r); this.o.onList?.(); this.feedSoon(chat); };
      all.set(id, { ...a, at: Date.now(), answer: over });
      this.approvals.set(chat, all);
      gone.addEventListener("abort", () => over("no"), { once: true });
      this.o.onList?.();
    });
  }
  /** What a conversation's agent waits to be allowed, whole, in the order asked. */
  openApprovals(chat: string): (Approval & { id: string; at: number })[] { return [...(this.approvals.get(chat) ?? [])].map(([id, { answer: _, ...a }]) => ({ id, ...a })); }
  /** The person's answer to one, from a paired browser only (verbs/chat.ts). false: it no longer waits. */
  decide(chat: string, id: string, r: Allowed): boolean {
    const a = this.approvals.get(chat)?.get(id);
    if (!a) return false;
    if (r === "chat" && !a.chat) throw new Error("this one can only be allowed once");
    a.answer(r);
    return true;
  }

  /** A new conversation, on `agent`. `key`: its maker's own name for it: asked again with the same one (its answer was
   *  lost on the way), it's the one already made. */
  create(agent: ChatAgent, title = "", key?: string): ChatMeta {
    if (key) for (const l of this.logs.values()) if (l.meta.key === key) return this.shown(l);
    if (agent === "open" && !this.openModels) throw new Error("this host has no open models");
    if (this.logs.size >= MAX_CHATS) throw new Error(`at most ${MAX_CHATS} conversations on a host`);
    const id = chatId((x) => this.exists(x)), now = Date.now();
    const meta: ChatMeta = { id, title: title.slice(0, 200), agent, created: now, updated: now, log: LOG_FORMAT, session: randomUUID(), started: false, ...(key ? { key } : {}) };
    this.open(new ConversationLog(join(this.o.dir, id), meta), true);
    this.o.onNamed?.(id);
    this.o.onList?.();
    return shown(meta);
  }

  /** A conversation made elsewhere (agentfile/take.ts), in the folder `from`: moved in whole, or not at all. */
  adopt(from: string, meta: ChatMeta): void {
    if (this.logs.size >= MAX_CHATS) throw new Error(`at most ${MAX_CHATS} conversations on a host`);
    if (this.exists(meta.id)) throw new Error("there's such a conversation already");
    const to = join(this.o.dir, meta.id);
    new ConversationLog(from, meta);
    renameSync(from, to);
    // (its log is whole and over: nothing in it runs, waits or asks, so it's opened as a new one's, not read through: a long
    //  one would hold up everything else. The list's last answer is near its end)
    try { const l = new ConversationLog(to); this.open(l, true); for (const e of l.after(l.last - 500)) this.activity.get(l)!.apply(e); }
    catch (e) { this.logs.delete(meta.id); renameSync(to, from); throw e; }
    this.o.onList?.();
  }

  /** What a conversation is called: its title, or, given none, what its person's first messages say it's about (title.ts;
   *  "" before any). */
  /** `clean`: what another conversation's agent is told it through (the known keys replaced). It has the whole line, before
   *  the cut, or a key that runs over the cut would be left there in part; so has a title that is such a cut line itself
   *  (a page for an older host stored it as one). */
  titleOf(chat: string, clean: (s: string) => string = (s) => s): string {
    const l = this.logs.get(chat), t = l?.meta.title;
    if (!l) return "";
    const n = !t || t.length >= NAME || t.endsWith("…") ? this.named(l) : null;
    if (t && !(n && (n.first.startsWith(t) || titleFrom(n.text).title === t))) return clean(t);
    return n ? titleFrom(clean(n.text)).title : "";
  }
  private named(l: ConversationLog) {
    let n = this.names.get(l.meta.id);
    if (n !== undefined) return n;
    const stand = new Map<string, string>(), gone = (r: Record<string, unknown>) => { if (r.state === "dropped") stand.delete(String(r.id)); };
    try {
      for (const { method, params: p } of l.after(0, Number.MAX_SAFE_INTEGER)) {
        if (method === "chat.receipt") gone(p);
        // (sent again: its place is the last one's)
        else if (method === "chat.message" && p.author === "person" && p.answers === undefined) { stand.delete(String(p.id)); stand.set(String(p.id), String(p.text)); }
      }
    } catch (e) { this.o.log?.(`[chats] ${l.meta.id}: its first message couldn't be read (${(e as Error).message})`); }
    for (const r of this.owed.get(l.meta.id) ?? []) gone(r);
    n = null;
    for (const [id, text] of stand) if ((n = naming(n, id, text))?.says) break;
    this.names.set(l.meta.id, n);
    return n;
  }
  private shown(l: ConversationLog): ChatMeta { return { ...shown(l.meta), title: this.titleOf(l.meta.id) }; }

  /** Every conversation, the most recently used first, with whether a turn runs, how many messages wait, and its
   *  agent's open questions in short (`text` cut; openQuestions has them whole). */
  list() {
    return [...this.logs.values()].map((l) => {
      const open = this.questions.get(l.meta.id)!.open(), waits = this.openApprovals(l.meta.id), now = this.running.get(l.meta.id), off = now ? null : this.endings.get(l.meta.id)?.cut();
      const { activeSince, lastReply } = this.activity.get(l)!;
      return {
        activeSince, ...(lastReply ? { lastReply } : {}),
        ...this.shown(l), goBack: !l.meta.noBack, ...this.o.agentOf?.(l.meta.id), last: l.last, running: !!now, ...(now ? { turn: now.id } : {}), queued: this.queued.get(l.meta.id)?.length ?? 0,
        ...(open.length ? { asking: open.at(-1)!.text, questions: open.map((q) => ({ id: q.id, ...(q.title ? { title: q.title } : {}), text: cut(q.text, LIST_ASK), at: q.at })) } : {}),
        ...(waits.length ? { approvals: waits.map((a) => ({ id: a.id, text: cut(`${a.what}: ${a.text.trim().split("\n")[0]}`, LIST_ASK), at: a.at })) } : {}),
        ...(off ? { cut: off } : {}), ...(now ? {} : this.stoppedOf(l.meta.id)),
      };
    })
      .sort((a, b) => b.updated - a.updated);
  }
  /** How its last turn ended, for the person's list, if not well, nor by their own Stop; till another turn begins. */
  private stoppedOf(chat: string) {
    const t = this.turnEnds.get(chat)!, e = t.lastEnd(), back = this.backs.has(chat) ? null : this.placeFor(this.logs.get(chat)!);
    return e?.kind && e.kind !== "stopped" ? { stopped: { turn: e.turn, kind: e.kind, at: e.at, ...(e.says ? { says: e.says } : {}), ...(t.twice || t.stuck ? { twice: true as const } : {}), ...(t.stuck ? { stuck: true as const } : {}), ...(t.goesOn && !this.o.wakesPaused?.() ? { again: t.goesOn.again.at } : {}), ...(back ? { back: { turn: back.place.turn, at: back.place.at, ...(back.further ? { further: true as const } : {}) } } : {}) } } : {};
  }
  /** A conversation's open questions, whole, in the order asked. */
  openQuestions(id: string): Question[] { return this.questions.get(id)?.open() ?? []; }
  /** Every conversation's id, in no order. */
  ids(): string[] { return [...this.logs.keys()]; }
  get(id: string): ConversationLog | null { return this.logs.get(id) ?? null; }
  isRunning(id: string) { return this.running.has(id); }
  /** The open models a conversation's words go to now: the running turn's (if one runs), then the one chosen for the next
   *  ("" for none chosen). null: it isn't on an open model (or isn't open here). */
  openModelsOf(id: string): string[] | null {
    const m = this.logs.get(id)?.meta;
    if (!m || m.agent !== "open") return null;
    return [...new Set([...(this.running.has(id) ? [this.optsOf(id).model ?? ""] : []), m.model ?? ""])];
  }

  /** The person's choices for a conversation: a title, a model, a thinking level, what its agent may do ("" clears one). Takes effect at the
   *  next turn (the agent's process restarts on the same session for a new model). A Claude conversation's model is
   *  kept as its exact ID: its line's current one (an alias or an older ID chosen counts as its line's); one naming no
   *  Claude line is refused. `from`: the mode the person was shown as they chose another: if it's no longer that one
   *  (changed in another browser), nothing is changed. `folder`: where it works on such a mode, checked now and at each start.
   *  `temperature`, `maxSteps`: an open model's, kept whichever agent it's on. */
  set(id: string, c: { title?: string; model?: string; effort?: string; mode?: string; from?: string; folder?: string; temperature?: number; maxSteps?: number; /** its agent is put back by itself where its provider keeps refusing (goBack) */ goBack?: boolean; agent?: ChatAgent; /** (a clone: held back as that one is, on each program) */ like?: ChatMeta }) {
    if (c.agent === "open" && !this.openModels) throw new Error("this host has no open models");
    const l = this.logs.get(id);
    if (!l) return false;
    // (all or nothing: every choice is checked, then the new meta is written, and only then does it count)
    const was = l.meta.agent, swap = !!c.agent && c.agent !== was;
    const claude = (swap ? c.agent : was) === "claude";
    // (a Claude conversation's model: a whole name of a line only (claude-models.ts), kept as its exact ID, so one of
    //  Claude Code's own aliases with brackets ("sonnet[1m]") is taken too: it's never saved, or passed on, as it is)
    const claudeName = claude && !!c.model && !!claudeLine(c.model);
    for (const k of ["model", "effort"] as const) {
      if (k === "model" && claudeName) continue;
      if (c[k] !== undefined && c[k] !== "" && !validOption(c[k]!)) throw new Error(`${k}: a letter or digit first, then letters, digits and . _ : / - only, at most 64`);
    }
    if (c.temperature !== undefined && !validTemperature(c.temperature)) throw new Error("temperature: a number from 0 to 2");
    if (c.maxSteps !== undefined && !validSteps(c.maxSteps)) throw new Error("maxSteps: a whole number, 0 for no limit");
    if (claude && c.model && !claudeName) throw new Error(`model: one of ${CLAUDE_MODELS.map((m) => m.id).join(", ")}`);
    const mode = c.mode === undefined ? undefined : modeOf(c.agent ?? was, c.mode);
    if (c.mode !== undefined && c.from !== undefined && ![c.from, mode ?? ""].includes(l.meta.mode ?? "")) throw new Error("it was changed in another browser meanwhile");
    if (c.folder && !this.o.folders) throw new Error("folder: this host has none to choose");
    const folder = c.folder ? this.o.folders!.check(c.folder) : undefined;
    // (there must be a folder to keep it to)
    if (mode) { if (!this.o.folders) throw new Error("mode: this host has no folder to keep an agent to"); this.o.folders.at(folder ?? (c.folder === "" ? undefined : l.meta.folder)); }
    if (swap && this.backs.has(id)) throw new Error("its agent is just going back to an earlier turn: try again in a moment");
    if (swap && this.running.has(id)) throw new Error("a turn is running: interrupt it, or wait, before changing the agent");
    const next: ChatMeta = { ...l.meta };
    // (a model or a thinking level is one agent's: it stays with that agent, and the new one has its own as it was last
    //  on it, or none, its default)
    if (swap) {
      const mine = { ...(next.model ? { model: next.model } : {}), ...(next.effort ? { effort: next.effort } : {}) };
      // (an older host kept one model for whichever agent: a model that names another agent's is that one's, unless it has
      //  its own)
      const of = next.model ? agentOf(next.model) : was, all = { ...next.others };
      if (of === was) delete all[was];
      if (Object.keys(mine).length && !all[of]) all[of] = mine;
      // (a mode is the agent's it was chosen for, whatever its model is called)
      const { mode: _, ...rest } = all[was] ?? {}, own = { ...rest, ...(next.mode ? { mode: next.mode } : {}) };
      if (Object.keys(own).length) all[was] = own; else delete all[was];
      const { [c.agent!]: theirs, ...others } = all, had = next.mode !== undefined || next.held === true;
      delete next.model; delete next.effort; delete next.mode; delete next.held;
      Object.assign(next, theirs);
      if (next.mode && !knowsMode(c.agent!, next.mode)) delete next.mode;
      // (a conversation held back stays so till the person chooses: with no mode of its own there, the new agent gets one
      //  that asks; and one that has no modes notes it, for the agent after it)
      if (!next.mode && (had || theirs?.mode)) { const m = carried(c.agent!); if (m) next.mode = m; else next.held = true; }
      if (Object.keys(others).length) next.others = others; else delete next.others;
    }
    for (const k of ["model", "effort"] as const) {
      if (c[k] === undefined) continue;
      if (c[k] === "") delete next[k];
      else next[k] = k === "model" && claude ? claudeModel(c[k]) : c[k];
    }
    for (const k of ["temperature", "maxSteps"] as const) { const v = c[k] ?? c.like?.[k]; if (v !== undefined) next[k] = v; }
    if (c.mode !== undefined) { if (mode) next.mode = mode; else delete next.mode; }
    if (c.goBack !== undefined) { if (c.goBack) delete next.noBack; else next.noBack = true; }
    if (c.folder !== undefined) { if (folder) next.folder = folder; else delete next.folder; }
    if (c.like) {
      if (c.like.held) next.held = true;
      const theirs = Object.entries(c.like.others ?? {}).filter(([, x]) => x?.mode).map(([a, x]) => [a, { mode: x!.mode }]);
      if (theirs.length) next.others = { ...Object.fromEntries(theirs), ...next.others };
    }
    if (c.title !== undefined) next.title = c.title.slice(0, 200);
    if (swap) next.agent = c.agent!;
    l.saveMeta(next);
    if (c.title !== undefined) this.names.delete(id);
    // (another agent for the conversation: the old one's process ends; the new one starts from what's in the log)
    if (swap) { try { this.driver(was).drop(id); } catch {} }
    // (a Claude model chosen: if Claude Code's own /model switched the running process since it started, it ends, so the
    //  next turn runs the model chosen, even the one it was started with)
    else if (claude && c.model !== undefined) this.claude.modelChosen(id);
    this.o.onList?.();
    return true;
  }

  /** A message for the conversation: the person's, or (from) another agent's on this host (P6 messaging): logged as
   *  that agent's, given to the turn framed as quoted material from it, never as the person's instructions. `id` is
   *  the client's own, so a resend is harmless. No message closes a question but the answer to it (`answers`, from
   *  answer() below). `turn`: the turn a steer is for: into no other, nor one of its own (TurnOver). */
  send(chat: string, m: { id: string; text: string; steer?: boolean; turn?: string; from?: string; fromConversation?: string; context?: unknown; /** from another host's agent */ away?: { host: string; until?: number }; answers?: Question }): SendResult {
    if (this.why && this.refuses) throw new Error(this.why);
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    const seen = this.seenIds(l);
    if (seen.has(m.id)) return "duplicate";
    if (this.withdrawn.has(`${chat}\0${m.id}`)) return "withdrawn";
    const runs = this.running.get(chat);
    if (m.turn !== undefined && (runs?.id !== m.turn || runs.ended)) throw new TurnOver();
    const text = m.text.slice(0, MAX_MESSAGE);
    if (!runs) { this.late(l); this.recheck(chat); }
    // (what's owed goes first, so receipts keep their order: a log that won't take those won't take this message)
    const owing = this.payOwed(l);
    if (owing) throw new Error(`the message wasn't taken: the conversation's log can't be written (${owing.message}); send it again`);
    const command = !m.from && !m.answers && l.meta.agent === "claude" && isCommand(text);
    // (known before this message is in the log: it names the conversation only once it's taken)
    const was = m.from || m.answers || l.meta.title ? null : this.named(l), name = m.from || m.answers || l.meta.title ? null : naming(was, m.id, text);
    const line = { id: m.id, author: m.from ? "agent" : "person", ...(m.from ? { from: m.from, ...(m.fromConversation ? { fromConversation: m.fromConversation } : {}), ...(m.away ? { host: m.away.host, ...(m.away.until !== undefined ? { until: m.away.until } : {}) } : {}) } : {}), text, ...(m.steer && !m.from ? { steer: true } : {}), ...(m.answers ? { answers: m.answers.id } : {}), ...(command ? { command } : {}) };
    const msg = msgOf(m.id, Date.now(), line, m.answers, m.context);
    // (a message that starts a turn of its own, or one with what waited, names it: its own line, synced, is what says it
    //  was accepted)
    const turnId = !this.why && !this.running.has(chat) && nextTurn(this.ahead(chat, msg))[0].includes(msg) ? newTurnId() : undefined;
    // (a message is only "seen" once it's on disk: one that couldn't be written can be sent again; once it is, it
    //  runs, or waits, or is dropped with its receipt, or (its receipt not written) isn't taken and can be sent again)
    msg.seq = l.append("chat.message", { ...line, ...(turnId ? { turn_id: turnId } : {}) }, true).seq;
    seen.add(m.id); this.fell.get(chat)!.delete(m.id);
    // (its agent's name too, before that agent reads a word)
    if (name !== was) { this.names.set(chat, name); this.o.onNamed?.(chat); }
    let r: SendResult;
    try { r = this.queueOrStart(l, chat, msg, { steer: m.steer && !m.from, turnId }); } catch (e) { if (name !== was) this.names.set(chat, was); throw e; }
    if (name !== was) this.o.onList?.();
    // (a title kept of an older page's making may be given anew by it)
    else if (l.meta.title) this.names.delete(chat);
    return r;
  }
  /** With no turn running, all that waits, in the order it was sent, and then `m`: first what a turn whose program couldn't
   *  be installed never gave its agent, but for an answer (its question is open again) and the same words said again. */
  private ahead(chat: string, m: Msg): Msg[] {
    return [...(this.ungiven.get(chat)?.msgs ?? []).filter((x) => x.host || !x.answers && !sameMsg(x, m)), ...(this.queued.get(chat) ?? []), m];
  }

  /** What a turn that failed before its agent had it can be tried again with: an answer too, while its question is open. */
  private toTry(chat: string): Msg[] { const qs = this.questions.get(chat); return (this.ungiven.get(chat)?.msgs ?? []).filter((x) => !x.answers || !!qs?.find(x.answers)); }

  /** The person takes a message back: "withdrawn", and it never runs, whether it waits here, was dropped, or hasn't come
   *  (one held up on its way may still, after this), or its agent isn't installed (it's still waiting for that, or it
   *  failed); or "started": it has begun (or was steered into the turn), and only Stop ends that. */
  withdraw(chat: string, id: string): "withdrawn" | "started" {
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    const q = this.queued.get(chat) ?? [], waits = q.find((m) => m.id === id);
    const u = this.ungiven.get(chat), at = u?.msgs.findIndex((m) => m.id === id && !m.host) ?? -1;
    if (!waits && at < 0 && this.seenIds(l).has(id)) return "started";
    // (what's owed goes first, and its own receipt with it: a restart must not find it waiting, nor take it if it comes)
    const no = () => { const e = this.payOwed(l); if (e) throw new Error(`the message wasn't taken back: the conversation's log can't be written (${e.message})`); };
    no();
    if (waits) {
      const rest = q.filter((m) => m !== waits);
      if (rest.length) this.queued.set(chat, rest); else this.queued.delete(chat);
    }
    const known = this.withdrawn.has(`${chat}\0${id}`);
    this.keepOut(chat, id);
    if (at >= 0) u!.msgs.splice(at, 1);
    if (waits || at >= 0 || !known) this.drop(l, [{ id }], "withdrawn");
    // (nothing is left of what the turn was for: it ends, or, failed already, there's nothing to try again. What's queued
    //  behind one that waited runs next)
    if (u && (at >= 0 || waits) && !(u.failed ? this.toTry(chat).length || this.queued.get(chat)?.length : u.msgs.length)) {
      this.ungiven.delete(chat);
      this.owe(l, { event: { turn_id: u.turn, agent: l.meta.agent, event: { type: "model_prep", state: "failed", program: u.program, step: "back", text: `Taken back: ${u.program} didn't get it` } } });
      if (!u.failed) this.cutOff(chat, { by: "person", why: "stopped" }); else this.tidyWaits(l);
    }
    if (waits || at >= 0) this.o.onList?.();
    no();
    return "withdrawn";
  }
  /** the messages taken back: one that comes after, however much later, is refused. (Their receipts are in the logs, as the
   *  messages are: read again at the start, as another page of the person's may still have one to send.) */
  private withdrawn = new Set<string>();
  private keepOut(chat: string, id: string) { this.withdrawn.add(`${chat}\0${id}`); }

  /** The person's answer to one question: a message that says which one it answers, into the running turn if that takes
   *  it, else like any message. "closed": that question was answered or dismissed already (on another device, say), and
   *  nothing is sent; null: there never was such a question. */
  answer(chat: string, question: string, m: { id: string; text: string; context?: unknown }): SendResult | "closed" | null {
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    const seen = this.seenIds(l), qs = this.questions.get(chat)!, q = qs.find(question);
    if (!q) return seen.has(m.id) ? "duplicate" : qs.wasAsked(question) ? "closed" : null;
    // (the same answer again, its question open: it ran, but its turn ended before the agent had it, so it runs again;
    //  any other message's id is that message's)
    if (qs.neverHad(m.id, question)) seen.delete(m.id);
    return this.send(chat, { ...m, steer: true, answers: q });
  }

  /** The person closes a question without an answer, on every device. No turn starts: the agent hears it with the next
   *  message it gets. Or (by "agent") the agent takes its own question back. false: it wasn't open. */
  dismiss(chat: string, question: string, by: "person" | "agent" = "person"): boolean {
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    const qs = this.questions.get(chat)!;
    if (!qs.find(question)) return false;
    const owing = this.payOwed(l);
    if (owing) throw new Error(`the question wasn't closed: the conversation's log can't be written (${owing.message})`);
    l.append("chat.dismiss", { question, ...(by === "agent" ? { by } : {}) }, true);
    return true;
  }

  /** A logged message (`text`: what the agent is given) into the running turn, its queue, or a turn of its own
   *  (`turnId`, the turn its line names). */
  private queueOrStart(l: ConversationLog, chat: string, m: Msg, how: { steer?: boolean; turnId?: string } = {}): SendResult {
    const text = m.text, t = this.running.get(chat), back = !t && !m.fresh && (this.backs.has(chat) || this.backByItself(l));
    if (!t && !this.why && !back) {
      // (with no turn running, anything still waiting goes first, and this one with it, or after it: a command, and what
      //  comes after one, has another turn)
      this.recheck(chat);
      const q = this.ahead(chat, m), [now, later] = nextTurn(q), own = now.includes(m);
      if (!own || !how.turnId) this.accept(l, { id: m.id, state: "queued" }, m.context);
      // (said again, in its place: so it's said that the first didn't run, and it can still be sent)
      this.drop(l, (this.ungiven.get(chat)?.msgs ?? []).filter((x) => !x.answers && !q.includes(x)), "said_again");
      if (later.length) this.queued.set(chat, later); else this.queued.delete(chat);
      try { this.start(l, now, own && how.turnId ? m.id : undefined, how.turnId); }
      catch (e) {
        // (it didn't run: dropped, so the same message can be sent again, and the caller hears why)
        this.queued.delete(chat);
        this.drop(l, q, "not_started");
        this.o.onList?.();
        throw e;
      }
      return own ? "started" : "queued";
    }
    // (a steer the turn can take now is recorded before the agent has it: if that can't be written, the agent never
    //  gets it, and sending it again runs it once; once it is, it's sent: a restart that finds no outcome says it was
    //  possibly delivered, and it never runs twice. One the turn can't take is never recorded as on its way: it's
    //  queued, below, like any message)
    if (t && how.steer && !this.hurried && t.canSteer() && !this.freshRuns.has(chat)) {
      // (a steer carries its context too: the note, after its text; memory comes with the next turn)
      const given = m.command ? text : this.withNote(l, text, m.context) + dismissedNote(this.questions.get(chat)!.toTell([m.id]));
      this.accept(l, { id: m.id, state: "dispatching", turn_id: t.id, ...this.marking.get(chat)?.(given) }, m.context);
      const read = () => { if (this.logs.get(chat) === l) this.receipt(l, { id: m.id, state: "read", turn_id: t.id }); };
      this.steered.set(chat, [...(this.steered.get(chat) ?? []), m]);
      if (t.steer(given, read)) { this.receipt(l, { id: m.id, state: "delivered", turn_id: t.id }); return "delivered"; }
    }
    // (another agent's, into the turn too, unless others wait to go first)
    if (m.agent && this.takesTold(chat, text.length) && !this.queued.get(chat)?.some((x) => x.agent)) {
      const its = this.toldAs(chat, [m]), note = this.marking.get(chat)?.(its) ?? {};
      this.accept(l, { id: m.id, state: "dispatching", turn_id: t.id, ...note });
      if (this.tell(l, t, [m], its, note)) return "delivered";
    }
    // (queued only once its receipt is on disk: a restart finds it waiting by that receipt alone; a steer the agent
    //  refused (it never had it) is queued too, or, if that can't be written, isn't taken and can be sent again)
    // (while an update waits: for the next start, whether a turn runs here or not. But another agent's may still go into the
    //  turn that runs, once that takes it: if it ends first, its end says so)
    const into = !!m.agent && !!t && !t.ended && !this.hurried && !this.freshRuns.has(chat), after = !!this.why && !into;
    const why = after ? "update" : how.steer && !back && !this.waiting(chat) && !this.freshRuns.has(chat) ? "no_steer" : undefined;
    this.accept(l, { id: m.id, state: "queued", ...(why ? { reason: why } : {}) }, m.context);
    if (why === "no_steer") m.unsteered = true;
    if (after) { m.update = true; if (!t) this.held.add(chat); }
    const q = this.queued.get(chat) ?? [];
    q.push(m);
    this.queued.set(chat, q);
    this.o.onList?.();
    return "queued";
  }

  /** Whether other agents' messages can go into the running turn now: as a wake can (and, as the person's do, while an update
   *  waits for it), and none before them is still to be given (the one that began it). They don't wait for those before to be
   *  read; only past INTO_MAX characters on their way do more wait, so that a flood doesn't fill its agent's memory at once. */
  private takesTold(chat: string, size: number) {
    const way = this.onWay(chat).reduce((n, m) => n + m.text.length, 0);
    return (!way || way + size <= INTO_MAX) && !this.arriving.has(chat) && this.takesMore(chat);
  }
  /** Other agents' messages as the running turn's agent is given them: as one. */
  private toldAs(chat: string, msgs: Msg[]) { return msgs.map((m) => m.text).join("\n\n") + dismissedNote(this.questions.get(chat)!.toTell(msgs.map((m) => m.id))); }
  /** They are given to the running turn, each recorded (synced) as on its way. False: it took none. */
  private tell(l: ConversationLog, t: Turn, msgs: Msg[], its: string, note: Handed["note"]): boolean {
    const chat = l.meta.id, ids = msgs.map((m) => m.id), one: Handed = { msgs, note }, all = this.handed.get(chat) ?? [];
    this.handed.set(chat, [...all, one]);
    const read = () => {
      if (one.read || !this.handed.get(chat)?.includes(one) || this.logs.get(chat) !== l) return;
      this.wasRead(l, one, t.id);
      this.feedSoon(chat);
    };
    if (!t.steer(its, read, false)) { this.handed.set(chat, all); return false; }
    for (const id of ids) this.receipt(l, { id, state: "delivered", turn_id: t.id });
    return true;
  }
  private wasRead(l: ConversationLog, one: Handed, turn: string) {
    one.read = true;
    for (const { id } of one.msgs) { this.fate(l.meta.id, id, "started"); this.receipt(l, { id, state: "read", turn_id: turn }); }
  }
  /** The person stopped the turn: of other agents' messages on their way into it, those its agent's own record has,
   *  each whole, were read (Codex's program goes on running then: what's in its record already it has). Said before the turn's end is, so
   *  their sender is told of that, and not that its agent never had them. `onward`: an update ends it, and it goes on after
   *  that: what it has isn't given again then, nor what its watches saw. */
  private readByStop(l: ConversationLog, turn: string, onward = false) {
    const chat = l.meta.id, all = this.handed.get(chat) ?? [], woken = [...(this.woken.get(chat)?.values() ?? [])], wakes = onward ? woken.filter((x) => !x.had) : [];
    const way = all.filter((x) => !x.read), mark = [...all, ...woken].flatMap((x) => x.note.mark ?? []).sort((x, y) => x.at - y.at || x.size - y.size)[0];
    if (!way.length && !wakes.length || !mark || this.o.alone === false) return;
    let lines: Line[] | null = null;
    try { lines = this.driver(l.meta.agent).seen(mark, chat); } catch {}
    if (!lines) return;
    const given = (x: Handed): Given[] => x.msgs.map((m) => ({ words: wordsOf(m.text, true), ...(x.note.sum ? { sum: x.note.sum } : {}), ...(x.msgs.length > 1 ? { as: x.msgs[0].id } : {}), ...(x.read ? { had: true as const } : {}) }));
    const seen = (x: Woken): Given => ({ words: x.text, ...(x.note.sum ? { sum: x.note.sum } : {}), ...(x.had ? { had: true as const } : {}) });
    const its = [...way.flatMap(given), ...wakes.map(seen)], each = hasEach(lines, its, [...all.filter((x) => x.read).flatMap(given), ...woken.filter((x) => !wakes.includes(x)).map(seen), ...(this.steered.get(chat) ?? []).map((m) => ({ words: m.text }))], mark, true);
    let i = 0;
    for (const x of way) { if (each[i] === "has") this.wasRead(l, x, turn); i += x.msgs.length; }
    for (const x of wakes) if (each[i++] === "has") x.read();
  }
  /** Those that wait go into the running turn, in the order they came, once it takes them. */
  private feed(chat: string) {
    if (this.takesTold(chat, 0)) this.recheck(chat);
    const l = this.logs.get(chat), t = this.running.get(chat), all = this.queued.get(chat)?.filter((m) => m.agent) ?? [];
    // (one that may have been read already has a turn of its own to say so in, and what came after it stays after it)
    if (!l || !t || !all.length || all.some((m) => m.agent!.again) || !this.takesTold(chat, all[0].text.length) || this.payOwed(l)) return;
    let n = 1;
    for (let size = this.onWay(chat).reduce((s, m) => s + m.text.length, 0) + all[0].text.length; n < all.length && (size += all[n].text.length + 2) <= INTO_MAX; n++);
    const msgs = all.slice(0, n), its = this.toldAs(chat, msgs), note = this.marking.get(chat)?.(its) ?? {};
    // (in one line: all of them, or none)
    try { l.append("chat.receipt", { id: msgs[0].id, ...(n > 1 ? { ids: msgs.map((m) => m.id) } : {}), state: "dispatching", turn_id: t.id, ...note }, true); }
    catch (e) { this.o.log?.(`[chats] ${chat}: messages for its turn wait (${(e as Error).message})`); return; }
    if (!this.tell(l, t, msgs, its, note)) { for (const { id } of msgs) this.receipt(l, { id, state: "queued" }); return; }
    const rest = this.queued.get(chat)!.filter((m) => !msgs.includes(m));
    if (rest.length) this.queued.set(chat, rest); else this.queued.delete(chat);
    this.o.onList?.();
  }
  private feedSoon(chat: string) { if (this.queued.get(chat)?.some((m) => m.agent)) queueMicrotask(() => { try { this.feed(chat); } catch (e) { this.o.log?.(`[chats] ${chat}: ${(e as Error).message}`); } }); }

  /** Something of the host's own in the turn its agent runs now (a file the agent opened for the person); false: none
   *  runs, or it couldn't be written. */
  inTurn(chat: string, event: Record<string, unknown>): boolean { return this.telling.get(chat)?.(event) ?? false; }

  /** A notice from the host for the person, in a conversation (a guard stopped its agent's messages): logged, shown,
   *  never given to the agent. about: what it's about, and it's on disk when this returns; again: it may have been said, and
   *  is said once. False: it can't be said now. */
  notice(chat: string, text: string, about?: string, again = false): boolean {
    const l = this.logs.get(chat);
    if (!l) return !this.exists(chat);
    if (again && l.after(0, Number.MAX_SAFE_INTEGER).some((e) => e.method === "chat.notice" && e.params.about === about)) return true;
    l.append("chat.notice", { text: text.slice(0, 2000), ...(about ? { about } : {}) }, about !== undefined);
    return true;
  }

  /** Say that a wake is given up (its host stopped each of the `n` times its turn began), once; false: it can't be said now. */
  sayGaveUp(chat: string, id: string, n: number): boolean {
    const l = this.logs.get(chat);
    if (!l) return !this.exists(chat);
    if (l.after(0, Number.MAX_SAFE_INTEGER).some((e) => e.method === "chat.notice" && e.params.wake === id)) return true;
    if (this.payOwed(l)) return false;
    try { l.append("chat.notice", { wake: id, text: `A wake from this host is above, but the host stopped each of the ${n} times its turn began, so it isn't tried again. Send a message to continue.` }, true); return true; }
    catch { return false; }
  }

  /** A wake from this host (P7: a watch, a sensor or a schedule fired): logged as the host's message and starting a
   *  turn of its own, given to the agent as the host's (never as the person's words). "busy": a turn runs or messages
   *  wait, so nothing is written (the caller holds it and tries when the conversation is free); false: there's no
   *  such conversation (its folder is gone); true: it's in the conversation. A turn that then can't start is said to the person as a
   *  notice, and the wake counts as delivered (never written again). Throws if it can't be taken now. `fresh`: a fresh run
   *  answers it, in a turn of its own here, not the conversation's agent. */
  wake(chat: string, m: { id: string; text: string; fresh?: Fresh; /** only the host's word on other turns that ended (messages/ends.ts) */ notices?: boolean; /** it gives a turn's work again (clearAndGoOn), from this place of its text on */ work?: { turn: string; from: number }; answering?: string[] }): boolean | "busy" {
    if (this.paused) throw new Error(this.paused);
    const l = this.logs.get(chat);
    // (a conversation whose folder is there but whose log wasn't opened at start isn't gone: the caller keeps the wake)
    if (!l) { if (CHAT_ID_RE.test(chat) && existsSync(join(this.o.dir, chat))) throw new Error("its conversation's log isn't open (it couldn't be read at start)"); return false; }
    const seen = this.seenIds(l);
    if (seen.has(m.id)) return true;
    // (what a turn whose program couldn't be installed was for waits too: for the person, never for a wake. A fresh run's
    //  has a turn of its own, so nothing goes with it either)
    const u = this.ungiven.get(chat);
    if (!m.fresh && !this.running.has(chat) && (this.backs.has(chat) || this.backByItself(l))) return "busy";
    // (its provider refuses whatever it's asked, till its context is cleared: held till then, and said once)
    if (!m.fresh && this.isStuck(chat)) {
      if (!this.turnEnds.get(chat)!.toldHeld && !this.payOwed(l)) l.append("chat.notice", { held: true, text: "Something earlier in this chat sets off the provider's filter, so it refuses every message. What its watches, sensors and schedules saw waits here until its agent goes back to before that, or its context is cleared." }, true);
      return "busy";
    }
    if (this.running.has(chat) || this.queued.get(chat)?.length || this.turnEnds.get(chat)!.goesOn || u && (!u.failed || u.msgs.some((x) => !x.host && !x.answers || x.fresh || m.fresh))) return "busy";
    const line = { id: m.id, author: "host", text: m.work ? m.text : m.text.slice(0, MAX_MESSAGE), ...(m.fresh ? { fresh: m.fresh } : {}), ...(m.notices ? { notices: true } : {}), ...(m.work ? { work: m.work } : {}), ...(m.answering?.length ? { answering: m.answering } : {}) };
    // (as in send: what's owed goes first, or the wake isn't taken; then its line, synced, names the turn it starts, so
    //  a restart knows it ran)
    const owing = this.payOwed(l);
    if (owing) throw new Error(`the wake wasn't taken: the conversation's log can't be written (${owing.message})`);
    const turnId = newTurnId();
    l.append("chat.message", { ...line, turn_id: turnId }, true);
    seen.add(m.id);
    this.begun.set(chat, { id: m.id, turn: turnId });
    try { this.queueOrStart(l, chat, msgOf(m.id, Date.now(), line), { turnId }); }
    catch (e) { this.begun.delete(chat); this.gaveUp.get(chat)!.add(m.id); this.notice(chat, `A wake from this host is above, but its turn couldn't start: ${String((e as Error)?.message ?? e).slice(0, 300)}. Send a message to continue.`); }
    return true;
  }

  // ---- a turn cut short by a passing fault goes on by itself (goes-on.ts)
  /** The plan for a turn that ends so now, if it goes on. `person`: it had a message of the person's, so it counts anew. */
  private planFor(l: ConversationLog, kind: EndKind, person: boolean): Again | null {
    const t = this.turnEnds.get(l.meta.id)!;
    if (this.stopping || !t.works || t.stuck || kind !== "limit" && kind !== "overloaded" && kind !== "network") return null;
    let free: number | null = null;
    if (kind === "limit") try { free = this.o.freeAt?.(l.meta) ?? null; } catch {}
    return planOf(kind, (person ? 0 : t.left.at(-1)?.again?.n ?? 0) + 1, free, this.times);
  }
  /** Its timer, as the log has it now. */
  private setTimer(chat: string, blocked = false) {
    const of = this.turnEnds.get(chat)?.goesOn ?? null, was = this.timers.get(chat);
    if (!blocked && (was?.of ?? null) === of) return;
    clearTimeout(was?.t); this.timers.delete(chat);
    if (!of || !this.up || this.stopping) return;
    const left = of.again.at - Date.now(), t = setTimeout(() => this.goesOnNow(chat), blocked ? this.times.blocked : Math.min(this.times.look, Math.max(0, left)));
    (t as { unref?: () => void }).unref?.();
    this.timers.set(chat, { of, t });
  }
  /** The conversation's last turn, if it goes on by itself, and when. */
  goesOnAt(chat: string): { turn: string; at: number } | null { const p = this.turnEnds.get(chat)?.goesOn; return p ? { turn: p.turn, at: p.again.at } : null; }
  private goesOnNow(chat: string) {
    const l = this.logs.get(chat), turns = this.turnEnds.get(chat), end = turns?.goesOn;
    if (!l || !turns || !end || this.stopping) return;
    this.timers.delete(chat);
    const over = Date.now() - end.again.at;
    if (over < 0) return this.setTimer(chat);
    // (the computer was off since: what was asked then is old, and the person says whether it still matters)
    if (over > this.times.late) { turns.lapse(); this.saysEnded(l); this.o.onList?.(); return; }
    if (this.paused || this.hurried || this.o.wakesPaused?.() || this.running.has(chat) || this.queued.get(chat)?.length || this.ungiven.has(chat) || this.payOwed(l)) return this.setTimer(chat, true);
    // (one its agent never had, which its sender's host brings again, isn't among them; with nothing else there's nothing to do)
    const turnId = newTurnId(), its = this.workOf(l, end.turn);
    if (!its.given.length && its.lost) { turns.lapse(); this.saysEnded(l); this.o.onList?.(); return; }
    const given = givenAgain(its.given.map((m) => ({ text: m.text, person: m.author === "person", from: m.author === "agent" ? `The agent @${m.from} had written (from another agent, not the person)` : m.author !== "person" ? "This host had told you" : m.question !== undefined ? `The person had answered your question ${JSON.stringify(m.question)}` : "The person had written" })));
    const text = goOnText({ kind: end.kind!, at: end.at, says: end.says, n: end.again.n, of: this.times.waits.length, steps: its.steps, begun: its.n, given: given.text });
    const gives = its.given.some((m) => m.author === "person");
    const line = { id: `again-${turnId}`, author: "host", text, again: end.turn, ...(its.answering.length ? { answering: its.answering } : {}), ...(gives ? { gives } : {}) };
    try {
      l.append("chat.message", { ...line, turn_id: turnId }, true);
      this.seenIds(l).add(line.id);
      this.begun.set(chat, { id: line.id, turn: turnId });
      this.goesOnWith.set(turnId, end.turn);
      this.start(l, [msgOf(line.id, Date.now(), line)], line.id, turnId);
      this.saysOut(chat, given.out);
    } catch (e) {
      // (not taken: it's tried again, or its end is told)
      this.begun.delete(chat); this.goesOnWith.delete(turnId);
      this.o.log?.(`[chats] ${chat}: a turn cut short didn't go on (${(e as Error).message}): tried again`);
      if (this.seenIds(l).has(line.id)) this.drop(l, [{ id: line.id }], "not_started");
      this.setTimer(chat, true);
    }
  }
  /** how often in a row a conversation's sign-in was looked at again by itself */
  private looks = new Map<string, number>();
  /** Its agent said that it isn't signed in, and did nothing: if its program says a little later that it is (a passing
   *  fault), what waited goes on. A few times in a row, then it's the person's. */
  private lookAgain(l: ConversationLog, turn: string) {
    const chat = l.meta.id, n = this.looks.get(chat) ?? 0, wait = this.times.signIn[n];
    if (!this.o.signedInNow || wait === undefined) return;
    const still = () => { const u = this.ungiven.get(chat); return !this.stopping && this.logs.get(chat) === l && u?.turn === turn && u.out === true && !u.go; };
    const look = async (k: number) => {
      if (!still()) return;
      if (await this.o.signedInNow!(l.meta).catch(() => false)) { if (!still()) return; this.looks.set(chat, n + 1); this.ungiven.get(chat)!.go = true; if (this.paused) this.tidyWaits(l); else this.goSigned(); return; }
      if (this.times.signIn[k + 1] !== undefined) later(k + 1);
    };
    const later = (k: number) => { (setTimeout(() => void look(k), this.times.signIn[k]) as { unref?: () => void }).unref?.(); };
    later(n);
  }

  /** Claude Code began a reply with no turn (work it left running has finished): a turn for it, begun by the host's own
   *  line, so the person sees it, can stop it, and what they send meanwhile goes to it. Not while the host takes nothing
   *  new, or with a turn or a message there already. */
  private wentOn(chat: string, account: Account) {
    const l = this.logs.get(chat);
    if (!l || this.paused || this.stopping || this.hurried || this.running.has(chat) || this.queued.get(chat)?.length || this.ungiven.has(chat) || this.payOwed(l)) return;
    const id = `own-${randomUUID()}`, line = { id, author: "host", text: WENT_ON, own: true }, turnId = newTurnId();
    l.append("chat.message", { ...line, turn_id: turnId }, true);
    this.seenIds(l).add(id);
    this.start(l, [{ ...msgOf(id, Date.now(), line), own: account }], id, turnId);
  }

  /** Whether a wake can go into a conversation's running turn now: one runs that takes a message, its own agent's (not a
   *  fresh run's), and it isn't waiting for the person's permission. */
  takesWake(chat: string): boolean { return !this.paused && this.takesMore(chat); }
  private takesMore(chat: string): boolean {
    const t = this.running.get(chat);
    return !!t && !t.ended && t.canSteer() && !this.stopping && !this.hurried && !this.cut.has(t) && !this.freshRuns.has(chat) && !this.approvals.get(chat)?.size;
  }
  /** What a conversation's own watch saw, into the turn its agent runs now: logged as the host's message, recorded as on
   *  its way (synced) before the agent is given it, so it never goes twice. "busy": the turn doesn't take it now, and it
   *  isn't in the conversation. What became of it: had(). Throws if it can't be taken now. */
  wakeInto(chat: string, m: { id: string; text: string; /** as in wake */ notices?: boolean; /** it says that the person posted something: that goes with it */ board?: boolean }): boolean | "busy" {
    const l = this.logs.get(chat), t = this.running.get(chat);
    if (!l || !t || !this.takesWake(chat)) return "busy";
    const seen = this.seenIds(l);
    if (seen.has(m.id)) return true;
    const owing = this.payOwed(l);
    if (owing) throw new Error(`the wake wasn't taken: the conversation's log can't be written (${owing.message})`);
    const post = m.board ? this.o.posts?.(l.meta) : null, text = m.text.slice(0, MAX_MESSAGE), given = text + (post?.text ?? "") + dismissedNote(this.questions.get(chat)!.toTell([m.id]));
    l.append("chat.message", { id: m.id, author: "host", text, steer: true, ...(m.notices ? { notices: true } : {}) }, true);
    seen.add(m.id);
    const note = this.marking.get(chat)?.(given) ?? {};
    this.accept(l, { id: m.id, state: "dispatching", turn_id: t.id, ...note });
    const mine = this.woken.get(chat) ?? new Map<string, Woken>();
    const read = () => { const w = this.woken.get(chat)?.get(m.id); if (w && !w.had && this.logs.get(chat) === l) { w.had = true; this.words.delete(`${chat}/${m.id}`); this.receipt(l, { id: m.id, state: "read", turn_id: t.id }); post?.had(); } };
    this.woken.set(chat, mine.set(m.id, { text, note, read }));
    if (t.steer(given, read, post?.text ? null : false)) { this.receipt(l, { id: m.id, state: "delivered", turn_id: t.id }); return true; }
    mine.delete(m.id);
    this.drop(l, [{ id: m.id }], "restart");
    return "busy";
  }

  /** The host's own word for a conversation's agent, which wakes nobody: into the turn that runs, or, where that doesn't take
   *  it or ends without its agent known to have it, with the next. */
  tellAgent(chat: string, text: string) {
    const id = `${WORD}${randomUUID()}`;
    this.words.set(`${chat}/${id}`, text);
    try { if (this.wakeInto(chat, { id, text }) === true) return; } catch {}
    this.words.delete(`${chat}/${id}`);
    this.leaveNote(chat, text);
  }

  /** One that went into a turn whose agent isn't known to have had it: with its next turn, once. */
  private wordAgain(l: ConversationLog, id: string, text: string) {
    try { if (text && !l.after(0, Number.MAX_SAFE_INTEGER).some((e) => e.method === "chat.note" && e.params.delivery === id)) this.leaveNote(l.meta.id, text, id); }
    catch (e) { this.o.log?.(`[chats] ${l.meta.id}: the host's word for its agent couldn't be kept: ${(e as Error).message}`); }
  }

  /** Whether a wake's message reached its conversation's agent: "unread", it went into a turn that ended (or was cut off)
   *  without its agent known to have it; true, it did, or never will (its turn couldn't start, or the
   *  conversation is gone), or it may have (it was on its way as the host stopped: the person is told); false, it never
   *  did (it isn't in the conversation, or the host stopped as its turn began): give it again; null, not known now (its turn has only begun, or its log couldn't be read at start). */
  had(chat: string, id: string): boolean | null | "unread" {
    if (!this.logs.has(chat)) return this.exists(chat) ? null : true;
    const w = this.woken.get(chat)?.get(id);
    if (w && !w.had) return null;
    if (this.missed.has(`${chat}/${id}`)) return "unread";
    const b = this.begun.get(chat);
    if (b?.id === id && !b.given) return null;
    return this.seen.get(chat)!.has(id) || this.gaveUp.get(chat)!.has(id);
  }

  /** The agent asks the person (its ask_person tool). It never waits: each question goes in the conversation (chat.ask)
   *  and stays open until it's answered or dismissed, and the agent goes on. The same question asked again while it's
   *  open is the one already there. Throws, with nothing asked, if they don't all fit. */
  ask(chat: string, asked: Asked[]): string {
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    if (!asked.length || asked.length > MAX_ASK_CALL) throw new Error(`ask 1 to ${MAX_ASK_CALL} questions at a time`);
    const qs = this.questions.get(chat)!, open = qs.open();
    const same = (a: Asked, q: Question) => a.text === q.text && a.title === q.title && JSON.stringify(a.options) === JSON.stringify(q.options) && !a.multiple === !q.multiple;
    const fresh = asked.filter((a) => !open.some((q) => same(a, q)));
    // (one whose answer is on its way counts too: it's open again if that never arrives)
    if (qs.counted() + fresh.length > MAX_OPEN) throw new Error(`${qs.counted()} of your questions wait for the person already (at most ${MAX_OPEN}): go on with what you can, or finish your turn`);
    const t = this.running.get(chat);
    if (t && qs.counted(t.id) + fresh.length > MAX_ASK_TURN) throw new Error(`at most ${MAX_ASK_TURN} open questions from one turn: go on with what you can, or finish your turn`);
    const owing = this.payOwed(l);
    if (owing) throw new Error(`the question wasn't asked: the conversation's log can't be written (${owing.message})`);
    const ids: string[] = [], again: string[] = [];
    try {
      for (const a of asked) {
        const was = qs.open().find((q) => same(a, q));
        if (was) { if (!ids.includes(was.id)) again.push(was.id); continue; }
        const id = qs.nextId();
        l.append("chat.ask", { id, ...a, ...(t ? { turn_id: t.id } : {}) }, true);
        ids.push(id);
      }
    } catch (e) {
      if (!ids.length) throw new Error(`the question wasn't asked: the conversation's log can't be written (${(e as Error).message})`);
      return `Asked ${ids.join(", ")}, but not the rest: the conversation's log can't be written (${(e as Error).message}). Ask the rest again later.`;
    }
    return `${ids.length ? `Asked (${ids.join(", ")}).` : ""}${again.length ? `${ids.length ? " " : ""}Already asked, and still open: ${again.join(", ")}.` : ""} The person answers in their own time, and each answer comes to you as a message. Don't wait or check for it: go on with everything that doesn't depend on it, and when nothing is left, finish your turn.`;
  }

  /** A message's text with its context note after it (none without a context, or if the note fails). */
  private withNote(l: ConversationLog, text: string, context: unknown) {
    if (context === undefined || !this.o.contextNote) return text;
    try { return text + this.o.contextNote(l.meta, context); } catch { return text; }
  }

  /** What a restart needs of what waits (a turn that waits for its program, or failed to begin, and what's queued; that its
   *  agent is signed in by now), and of what the running turn began with and was steered into it, and no event says (log.ts Waits), as it
   *  is now. Throws if it can't be written. */
  private keepWaits(l: ConversationLog) {
    const chat = l.meta.id, u = this.ungiven.get(chat), turn = u && !u.failed ? { id: u.turn, ...u.opts } : undefined;
    const goes = this.on.get(chat), on = goes?.turn;
    const came = [...(goes?.its ?? []), ...(this.its.get(chat) ?? []), ...(this.steered.get(chat) ?? []), ...(u?.msgs ?? []), ...(this.queued.get(chat) ?? [])].flatMap((x) => x.its ?? [x]).filter((x) => x.context !== undefined);
    const next = turn || came.length || u?.go || on ? { ...(turn ? { turn } : {}), ...(u?.go ? { go: u.turn } : {}), ...(on ? { on } : {}), context: Object.fromEntries(came.map((x) => [x.id, x.context])) } : null;
    if (JSON.stringify(next) !== JSON.stringify(l.waits)) l.saveWaits(next);
  }
  private tidyWaits(l: ConversationLog) { if (!this.stopping) try { this.keepWaits(l); } catch (e) { this.o.log?.(`[chats] ${l.meta.id}: what waits isn't kept as it is now (${(e as Error).message})`); } }

  /** A turn for `msgs` (each queued one gets its "started" receipt; `own`, a message that started it, needs none).
   *  `again`: one that waited when the host last stopped, with the choices it had. */
  private start(l: ConversationLog, msgs: Msg[], own?: string, turnId = newTurnId(), again?: { opts?: { model?: string; effort?: string } }) {
    const chat = l.meta.id, agent = l.meta.agent;
    this.ungiven.delete(chat);
    // (a turn an update cut off goes on in this one: with the host's message for that, or as this one's own says so first; a
    //  command and a fresh run say nothing of it)
    const goesOn = this.on.get(chat), goes = goesOn?.turn, onward = goes !== undefined && msgs[0]?.id === onId(goes);
    if (!onward && !msgs.some((x) => x.command || x.fresh)) this.on.delete(chat);
    const live = () => this.logs.get(chat) === l, person = msgs.some((x) => x.person), left = this.turnEnds.get(chat)!.left.at(-1);
    // (an event that can't be written ends the turn: it must not go on where no one can see it)
    // (worked: its agent did something, so it has what it was given, however the turn ends)
    // (given: its agent's own turn has begun; before that it waits for its program, and ungiven says that failed)
    let said: EndKind | undefined, lost: string | null = null, t: Turn | null = null, over = false, worked = false, ungiven = false, given = false, out = false, stopped = false;
    // (a wake: what can't be written before its agent is given it means it isn't, and it goes again when it can be)
    const b = this.begun.get(chat), woke = b?.turn === turnId ? b : null;
    // (another host's messages: noted as given just before their agent is given them, in one line, so all of them are or
    //  none; if that can't be written, it isn't)
    const theirs = msgs.filter((x) => x.away).map((x) => x.id), coming = () => { const f = this.arriving.get(chat); return f?.turn === turnId ? f.ids : null; };
    let unnoted = false, ended: Ended | undefined;
    if (theirs.length) this.arriving.set(chat, { turn: turnId, ids: new Set(theirs) });
    const notGiven = () => { if (woke && !woke.given && this.begun.get(chat) === woke) this.unhad([[chat, woke]]); };
    // An open model may still be closing its previous session when turn() returns.
    // Until its synced start, keep the queued receipts for recovery after a host stop.
    let waitingOpen = agent === "open";
    const started = () => {
      waitingOpen = false;
      for (const x of msgs) { this.fate(chat, x.id, "started"); if (x.id !== own && !again) this.receipt(l, { id: x.id, state: "started", turn_id: turnId }); }
    };
    // (true: it was written)
    const emit = ({ place, ...event }: Record<string, unknown>): boolean => {
      const starts = event.type === "turn_started";
      // (who ended it, if it didn't complete: whoever did it here, or, as its driver says, its program's own end)
      if (event.type === "turn_finished") {
        over = true;
        const by = this.enders.get(turnId) ?? (event.outcome === "interrupted" ? { by: "program" } : null);
        this.enders.delete(turnId);
        stopped = by?.by === "person";
        if (event.outcome !== "completed") {
          const kind = endKind((event.ended as Ended | undefined) ?? by, said), again = !live() ? null : kind === "host" && this.on.get(chat)?.turn === turnId ? afterUpdate() : this.planFor(l, kind, person);
          event = { ...event, ...(by ? { ended: (ended = by as Ended) } : {}), kind, ...(again ? { again } : {}) };
        }
      } else if (event.type === "turn_error" && isEndKind(event.kind)) said = event.kind;
      if (event.type === "turn_finished" && live() && this.running.get(chat)?.id === turnId && (stopped || this.on.get(chat)?.turn === turnId)) this.readByStop(l, turnId, !stopped);
      if (WORK.has(String(event.type))) { worked = true; if (caught) { caught = false; this.caughtUp(l); } }
      if (event.type === "model_prep" && event.state === "failed") { ungiven = true; said = "program"; }
      if (event.type === "turn_usage") {
        event = priced(event as { models?: ModelUse[] }) as Record<string, unknown>;
        if (account?.subscription) event = { ...event, subscription: account.subscription };
      }
      // (not signed in, and it did nothing: the messages wait for that (`waits`). One it had begun on is only told so)
      if (event.type === "turn_error" && event.code === NOT_SIGNED_IN && !worked) { ungiven = out = true; event = { ...event, waits: true }; }
      if (!live()) return false;
      // (cut off by the host's stop: said, never as the person's own Stop, nor that as this)
      if ((this.stopping || t && this.cut.has(t)) && event.type === "turn_finished" && event.outcome === "interrupted" && (event.ended as Ended).by !== "person") { emit(CUT_OFF); event = { ...event, outcome: "error", kind: "host" }; }
      try {
        const owing = this.payOwed(l); if (owing) throw owing;
        l.append("turn.event", { turn_id: turnId, agent, event, ...(starts ? { messages: msgs.map((x) => x.id), marks: true } : {}) }, starts || event.type === "model_prep" && event.state === "ready");
        if (starts && !ready) this.tidyWaits(l);
        if (starts && waitingOpen) started();
        if (event.type === "turn_finished" || woke?.given && !BEGUN.has(String(event.type))) this.begun.delete(chat);
        if (event.type !== "turn_finished") this.feedSoon(chat);
        else if (!fresh) this.keepPlace(l, turnId, event, place as Spot | undefined);
        return true;
      } catch (e) {
        // (how a turn ended is kept, once it can be: else a restart would say that the host was killed in it.
        //  How far an install is needn't be; that it failed, and how a turn whose agent was given nothing ended, is, once
        //  it can be: a restart would take that turn up again)
        if (event.type === "model_prep" && event.state === "load") return false;
        if (!given && event.state !== "ready" || event.type === "turn_finished") this.owed.set(chat, [...(this.owed.get(chat) ?? []), { event: { turn_id: turnId, agent, event } }]);
        if (lost || !given && !ungiven && event.type === "turn_finished") return false;
        lost = (e as Error).message;
        notGiven();
        this.o.log?.(`[chats] ${chat}: a turn's event couldn't be written (${lost}): the turn ends`);
        if (event.type === "turn_finished") return false;
        this.enders.set(turnId, { by: "host", why: "disk" });
        queueMicrotask(() => t?.interrupt());
        return false;
      }
    };
    // (a wake is noted as on its way, synced, just before its agent is given it: if that can't be written, it isn't)
    // (…and the person may have stopped the one before since the text was made: then it says that)
    // (caught: it's given the end of the chat with this, its program having lost its session; handed: to which session)
    let handed: string | null = null, caught = false;
    const hands = (text: string) => {
      const c = this.cutSaid.get(turnId), now = this.endings.get(chat)?.line(agent, !!c?.person), first = handed === null;
      if (first && c && now && now !== c.line && text.startsWith(c.line)) { text = now + text.slice(c.line.length); c.line = now; }
      handing(text);
      handed = l.meta.session;
      return text;
    };
    /** What its agent is given now, to be known again in its own record, and where that ends (given.ts). */
    const marking = (text: string): Handed["note"] => { let mark: Mark | null = null; try { mark = this.driver(agent).mark(key); } catch {} if (mark && !this.marks.has(chat)) this.marks.set(chat, { turn: turnId, agent, mark }); return { sum: sumOf(text), ...(mark ? { mark } : {}) }; };
    const handing = (text: string) => {
      const its = live() && coming();
      // (first of all where its record ends: a host that goes from here on can tell whether it had this)
      // (and again for a new session, its own turning out to be gone: that one's record says it then)
      const next = handed !== null && handed !== l.meta.session;
      if ((handed === null || next) && live()) try {
        if (lost) throw new Error(lost);
        const owing = this.payOwed(l); if (owing) throw owing;
        const m = marking(text);
        l.append("chat.given", { turn_id: turnId, ...m }, next || !its && !woke);
        // (what other agents wrote and went into this turn goes to the new session too: that's where to look for it at a Stop)
        if (next) for (const x of [...(this.handed.get(chat) ?? []), ...(this.woken.get(chat)?.values() ?? [])]) x.note = { ...x.note, mark: m.mark };
      } catch (e) { if (its) unnoted = true; notGiven(); throw e; }
      if (its) {
        try { if (lost) throw new Error(lost); const owing = this.payOwed(l); if (owing) throw owing; const [id, ...more] = its; l.append("chat.receipt", { id, ...(more.length ? { ids: [...its] } : {}), state: "dispatching", turn_id: turnId }, true); } catch (e) { unnoted = true; throw e; }
        this.arriving.delete(chat);
      }
      if (!woke || woke.given || !live()) return;
      if (lost) throw new Error(lost);
      try { const owing = this.payOwed(l); if (owing) throw owing; l.append("chat.receipt", { id: woke.id, state: "dispatching", turn_id: turnId }, true); woke.given = true; }
      catch (e) { notGiven(); throw e; }
    };
    // (its program is installed first, if it isn't here: the subscription is chosen after)
    const opts = again?.opts ?? { model: modelOf(l.meta), effort: l.meta.effort };
    const self = msgs[0]?.own, ready = self ? null : this.o.prepare?.(agent) ?? (again ? async () => {} : null), sub = () => this.o.account?.(l.meta) ?? { id: "default" };
    let account: Account | null = self ?? (ready ? null : sub());
    // (what a restart needs to go on as it was: on disk before it waits. While it does, one may be taken back: withdraw)
    if (ready) {
      this.ungiven.set(chat, { turn: turnId, program: agent === "open" ? "" : agentName(agent), msgs, failed: false, opts });
      try { this.keepWaits(l); } catch (e) { if (msgs.some((x) => x.context !== undefined)) { this.ungiven.delete(chat); throw e; } }
    }
    this.turnOpts.set(chat, { ...opts, mode: l.meta.mode, folder: l.meta.folder, temperature: l.meta.temperature, maxSteps: l.meta.maxSteps });
    // (each message with what was open beside the chat when it was sent: its own note after it; memory; and the
    //  questions closed without an answer. Made again if the agent turns out to have lost its conversation)
    // (a fresh run's are its own: its instructions and what woke it, and none of what the conversation's agent is owed)
    const fresh = msgs[0]?.fresh, key = fresh ? freshKey(chat) : chat;
    if (fresh) this.freshRuns.set(chat, { ...fresh, session: randomUUID() });
    const notes = fresh || self || msgs.some((x) => x.command) ? [] : this.notes.get(chat) ?? [];
    const qs = this.questions.get(chat)!, tell = fresh || self ? "" : notes.map((x) => `\n\n---\n${x.text}`).join("") + dismissedNote(qs.toTell(msgs.map((x) => x.id)));
    const make = () => {
      const text = msgs.map((x) => x.text).join("\n\n");
      if (fresh) { let pre = ""; try { pre = this.o.standing?.(l.meta) ?? ""; } catch {} return pre + freshPrompt(fresh, text); }
      if (msgs.some((x) => x.command)) return text;
      // (first of all, if its last turn was cut off: who by. Not with a command, which goes as it is: with the turn after)
      // (…or that it was cut short, and this one began before it could go on with it)
      const wrote = person || msgs.some((x) => x.gives), cut = this.endings.get(chat)?.line(agent, wrote) || (left?.kind && !this.goesOnWith.has(turnId) ? leftLine({ kind: left.kind, at: left.at }, person) : "");
      this.cutSaid.set(turnId, { line: cut, person: wrote });
      const plain = msgs.map((x) => x.its?.length && !x.had ? goOnWith(x.its, (y) => this.withNote(l, y.text, y.context)) : this.withNote(l, x.text, x.context)).join("\n\n");
      const head = this.lostHead(l, agent, new Set([...msgs, ...this.toCome(chat)].map((x) => x.id))) || this.backHead(l, agent);
      caught = !!head;
      if (!this.o.augment) return cut + head + plain + tell;
      try { return cut + head + this.o.augment(l.meta, text, plain) + tell; } catch (e) { this.o.log?.(`[chats] ${chat}: the message's additions failed (${(e as Error).message}); it's sent as it is`); return cut + head + plain + tell; }
    };
    try {
      // (what says that it waits goes first: a host killed after this must not give it again)
      const off = () => {
        const u = this.ungiven.get(chat)!;
        this.ungiven.delete(chat);
        try { this.keepWaits(l); return true; } catch { this.ungiven.set(chat, u); return false; }
      };
      const run = (to: Emit) => {
        given = true;
        account ??= sub();
        if (self) return this.claude.adopt(chat, turnId, to, self);
        if (account.limitedFrom) {
          const name = (id: string) => id === "default" ? "this host's own sign-in" : `“${id}”`;
          this.notice(chat, `The usage limit for ${name(account.limitedFrom)} was reached. Switched to ${name(account.id)}.`);
        }
        return this.driver(agent).turn(key, turnId, make(), to, account, make, hands);
      };
      t = ready ? preparedTurn(turnId, agent === "open" ? "" : agentName(agent), emit, ready, run, { again: !!again, held: () => this.hurried, off }) : run(emit);
    }
    catch (e) { if (coming()) this.arriving.delete(chat); this.cutSaid.delete(turnId); this.freshRuns.delete(chat); try { this.o.onStarted?.(l.meta, false); } catch {} throw e; }
    if (notes.length) this.notes.set(chat, (this.notes.get(chat) ?? []).slice(notes.length));
    if (agent !== "open") started();
    const mine = t;
    this.running.set(chat, mine); this.its.set(chat, (onward && goesOn?.its) || msgs);
    // (a host killed in this turn may have to give them again)
    if (this.its.get(chat)!.some((x) => x.context !== undefined)) this.tidyWaits(l);
    // Some drivers wait for their previous session to close before emitting turn_started.
    const activity = this.activity.get(l)!;
    if (activity.turn !== turnId) activity.activeSince = Date.now();
    this.telling.set(chat, (e) => this.running.get(chat) === mine && !over && emit(e));
    this.marking.set(chat, marking);
    this.o.onList?.();
    void mine.done.then((outcome) => {
      this.enders.delete(turnId); this.cutSaid.delete(turnId); this.goesOnWith.delete(turnId);
      if (fresh) {
        this.freshRuns.delete(chat);
        try { this.driver(agent).drop(key); } catch {}
        if (agent === "open") try { rmSync(this.freshDir(chat), { recursive: true, force: true }); } catch {}
      }
      // (what memory gave counts as shown only once the agent had it: the turn completed, or its agent did something. A
      //  turn whose start failed (the program missing, its process dying) gives it again next time)
      try { this.o.onStarted?.(l.meta, outcome === "completed" || worked); } catch {}
      if (this.running.get(chat) === mine) { this.running.delete(chat); this.its.delete(chat); this.telling.delete(chat); this.marking.delete(chat); this.marks.delete(chat); this.turnOpts.delete(chat); this.begun.delete(chat); }
      // (a wake is given again by its watch if the log lost it)
      const u = this.ungiven.get(chat);
      if (out && live()) this.ungiven.set(chat, { turn: turnId, program: agentName(agent as AgentKind), msgs: msgs.filter((x) => !(lost && x.host)), failed: true, out: true });
      else if (u?.turn === turnId && !u.failed) { if (ungiven) Object.assign(u, { failed: true, msgs: msgs.filter((x) => !(lost && x.host)) }); else this.ungiven.delete(chat); }
      // (another host's that its agent wasn't given. Ended by the person, it's over; as this host stops, or is about to, it
      //  waits here for the next turn, as its log says (open); else, where its program broke off or it couldn't be noted, that
      //  host brings it again, before what it sent after it. Where the turn failed, that's in the conversation, with the message)
      const its = coming();
      if (its && (ended?.by === "person" || !(this.stopping || this.cut.has(mine)))) {
        this.arriving.delete(chat);
        const q = this.queued.get(chat) ?? [], person = ended?.by === "person";
        if (live() && (unnoted || outcome === "interrupted")) { this.queued.set(chat, q.filter((x) => !x.away || person)); this.drop(l, [...[...its].map((id) => ({ id })), ...(person ? [] : q.filter((x) => x.away))], person ? undefined : unnoted ? "storage" : "stopped"); }
      }
      const missed = this.unread(chat), untold = this.onWay(chat);
      this.woken.delete(chat); this.handed.delete(chat);
      if (!live()) return; // (removed while it ran: its folder is aside, nothing more is written)
      if (waitingOpen && !this.stopping && !this.cut.has(mine)) {
        // (another host's: not those just dropped above; and with them what that host sent after them, which it brings again)
        const lose = msgs.filter((x) => !x.host && x.id !== own && (!x.away || this.seen.get(chat)!.has(x.id))), q = this.queued.get(chat) ?? [], after = !stopped && lose.some((x) => x.away) ? q.filter((x) => x.away) : [];
        if (after.length) this.queued.set(chat, q.filter((x) => !x.away));
        this.drop(l, [...lose, ...after], stopped ? undefined : "not_started");
      }
      if (mine.limited) { try { this.o.onLimited?.(l.meta); } catch {} }
      if (out) { try { this.o.onSignedOut?.(l.meta); } catch {} this.lookAgain(l, turnId); } else if (given) this.looks.delete(chat);
      // (a wake it isn't known to have read: its watch gives it again)
      for (const id of missed) {
        const w = this.words.get(`${chat}/${id}`);
        if (w === undefined) this.missed.add(`${chat}/${id}`); else { this.words.delete(`${chat}/${id}`); this.wordAgain(l, id, w); }
        this.receipt(l, { id, state: "unread", turn_id: turnId });
      }
      // (other agents' messages it isn't known to have read: the person's Stop drops them, as it does what waits; else they
      //  go first in the next turn, which says that they may have come already)
      if (untold.length && stopped) this.drop(l, untold);
      else if (untold.length) {
        for (const { id } of untold) { this.receipt(l, { id, state: "unread", turn_id: turnId }); this.receipt(l, { id, state: "queued" }); }
        this.queued.set(chat, [...untold.map(saidAgain), ...(this.queued.get(chat) ?? [])]);
      }
      // (its last event says which messages its agent had; if that couldn't be written, their receipts do)
      for (const id of qs.waiting(turnId)) this.receipt(l, { id, state: outcome === "completed" ? "read" : "unread", turn_id: turnId });
      if (!given) this.payOwed(l);
      else if (lost) { try { const owing = this.payOwed(l); if (owing) throw owing; l.append("turn.event", { turn_id: turnId, agent, event: { type: "turn_error", code: "persist", message: `Some of this turn's events couldn't be written: ${lost}`.slice(0, 2000) } }); } catch {} }
      // (a chunk that can't close now stays in live.jsonl, whole, and closes at a later turn's end)
      try { l.close(); } catch (e) { this.o.log?.(`[chats] ${chat}: the log's chunk didn't close (${(e as Error).message})`); }
      // (its program couldn't be installed, or isn't signed in: what waited goes on waiting, with what it was for)
      const cut = this.cut.has(mine);
      if (onward && !this.stopping && this.on.get(chat)?.turn === goes && this.seenIds(l).has(onId(goes))) this.on.delete(chat);
      if (!cut) { this.steered.delete(chat); this.tidyWaits(l); }
      if (!worked && notes.length) this.notes.set(chat, [...notes.filter((n) => ungiven || n.delivery), ...(this.notes.get(chat) ?? [])]);
      if (ungiven) return this.o.onList?.();
      // (the host is stopping: what waits runs at its next start. Or is about to: if it doesn't after all, then)
      if (this.stopping) return;
      if (this.why) {
        this.held.add(chat);
        for (const x of this.queued.get(chat) ?? []) if (!x.update) { x.update = true; this.receipt(l, { id: x.id, state: "queued", reason: "update" }); }
        return this.o.onList?.();
      }
      if (cut) return this.goOn([chat]);
      if (!lost && this.backByItself(l)) return this.o.onList?.();
      if (!lost) this.recheck(chat);
      const q = this.queued.get(chat);
      this.queued.delete(chat);
      // (what waited runs next; but if this turn's events couldn't be written, the log isn't taking them, and what
      //  waited doesn't run where no one could see it: it's dropped, with its receipts (written as soon as the log
      //  takes them), and sending it again runs it)
      if (q?.length && !lost) {
        const [now, later] = nextTurn(q);
        if (later.length) this.queued.set(chat, later);
        try { this.start(l, now); }
        catch (e) { this.queued.delete(chat); this.o.log?.(`[chats] ${chat}: the queued messages didn't start (${(e as Error).message})`); this.drop(l, q, "not_started"); }
      } else if (q?.length) this.drop(l, q, "storage");
      this.o.onList?.();
    }).catch((e) => this.o.log?.(`[chats] ${chat}: ${(e as Error).message}`));
  }

  /** What waited as the host stopped, or was killed, goes on (once the host is up, before it answers anyone): the turns that
   *  waited for their program, and the messages that hadn't run. */
  resume() {
    this.up = true;
    for (const chat of this.logs.keys()) this.setTimer(chat);
    this.warnSenders();
    this.goSigned();
    for (const [chat, on] of [...this.on]) {
      const l = this.logs.get(chat), q = this.queued.get(chat);
      if (!l || this.running.has(chat) || this.ungiven.has(chat)) continue;
      if (!this.endings.get(chat)!.goesOn(l.meta.agent, on.turn)) { this.on.delete(chat); this.tidyWaits(l); continue; }
      // (a message that waits begins with that line itself: its turn goes on from there)
      if (!q?.length || q[0].command || on.lost) this.goAfter(l, on);
    }
    for (const chat of [...this.ungiven.keys(), ...this.queued.keys()]) if (!this.running.has(chat)) this.recheck(chat);
    for (const [chat, u] of [...this.ungiven]) {
      if (this.running.has(chat)) continue;
      const l = this.logs.get(chat)!;
      // (what was sent here while an update waited is as sent now: what failed before it goes with it)
      if (u.failed) {
        if (!this.queued.get(chat)?.some((x) => x.update)) continue;
        this.saidSince(chat);
        try { this.retry(chat, u.turn); } catch (e) { this.o.log?.(`[chats] ${chat}: what was sent while an update waited didn't start (${(e as Error).message})`); }
        continue;
      }
      try { this.start(l, u.msgs, undefined, u.turn, { opts: u.opts }); }
      catch (e) { this.begun.delete(chat); const q = [...u.msgs, ...(this.queued.get(chat) ?? [])]; this.queued.delete(chat); this.o.log?.(`[chats] ${chat}: a turn that waited didn't start (${(e as Error).message})`); this.drop(l, q, "restart"); }
    }
    for (const [chat, q] of [...this.queued]) {
      if (this.running.has(chat) || this.ungiven.has(chat)) continue;
      if (!this.backs.has(chat) && !this.backByItself(this.logs.get(chat)!)) this.runWaiting(chat);
    }
  }
  /** What waits for a turn begins one, if none runs. */
  private runWaiting(chat: string) {
    const l = this.logs.get(chat);
    let q = this.queued.get(chat);
    if (!l || !q?.length || this.running.has(chat) || this.ungiven.has(chat) || this.stopping || this.why) return;
    this.recheck(chat);
    q = this.queued.get(chat);
    if (!q?.length) return;
    const [now, later] = nextTurn(q);
    if (later.length) this.queued.set(chat, later); else this.queued.delete(chat);
    try { this.start(l, now); }
    catch (e) { this.queued.delete(chat); this.o.log?.(`[chats] ${chat}: the messages that waited didn't start (${(e as Error).message})`); this.drop(l, q, "not_started"); }
  }
  /** What a turn that failed never gave its agent, and was sent again while an update waited, with the same beside it: that one
   *  runs, in its place. */
  private saidSince(chat: string) {
    const u = this.ungiven.get(chat)!, q = this.queued.get(chat) ?? [], again = u.msgs.filter((x) => !x.answers && !x.host && q.some((y) => y.update && sameMsg(x, y)));
    u.msgs = u.msgs.filter((x) => !again.includes(x));
    this.drop(this.logs.get(chat)!, again, "said_again");
  }
  /** A turn that an update cut off goes on, as a turn of its own that the host begins (its first line says who cut it off:
   *  endings.ts), before anything else that waits. If that can't be written now, at the next start. */
  private goAfter(l: ConversationLog, on: GoesOn) {
    const chat = l.meta.id, id = onId(on.turn), turnId = newTurnId();
    // (what's given again is as it was then: with what was open beside the chat, the answer to its question, the person's)
    const its = on.its ?? [], gives = its.some((x) => x.person), answering = its.flatMap((x) => x.answers ?? []);
    const line = { id, author: "host", again: on.turn, text: goOnWith(on.lost ? its : [], (x) => x.text), ...(its.length ? { its: its.map((x) => x.id) } : {}), ...(on.lost ? {} : { had: true }), ...(answering.length ? { answering } : {}), ...(gives ? { gives } : {}) };
    try {
      const owing = this.payOwed(l);
      if (owing) throw owing;
      l.append("chat.message", { ...line, turn_id: turnId }, true);
    } catch (e) { this.o.log?.(`[chats] ${chat}: a turn an update cut off doesn't go on yet (${(e as Error).message})`); return; }
    this.seenIds(l).add(id);
    this.begun.set(chat, { id, turn: turnId });
    this.goesOnWith.set(turnId, on.turn);
    try { this.start(l, [{ ...msgOf(id, Date.now(), line), its, had: !on.lost }], id, turnId); }
    catch (e) { this.begun.delete(chat); this.goesOnWith.delete(turnId); this.on.delete(chat); this.turnEnds.get(chat)!.lapse(); this.setTimer(chat); this.tidyWaits(l); this.notice(chat, `The turn that the host's update cut off couldn't go on: ${String((e as Error)?.message ?? e).slice(0, 300)}. Send a message to continue.`); }
  }
  /** What waited in these conversations as the host was about to stop goes on, for it didn't: as at a start, by what
   *  their logs say. (One whose log isn't taking events says less than what's known here: that stands.) */
  private goOn(chats: string[]) {
    this.ranTill = Date.now();
    for (const chat of chats) {
      const l = this.logs.get(chat);
      if (!l || this.running.has(chat)) continue;
      if (this.payOwed(l)) {
        // (its log can't say what waits: another host's that its agent wasn't given comes again from there)
        const its = this.arriving.get(chat);
        this.arriving.delete(chat);
        if (its) this.drop(l, [...its.ids].map((id) => ({ id })), "storage");
        continue;
      }
      const q = this.queued.get(chat);
      this.queued.delete(chat); this.ungiven.delete(chat); this.steered.delete(chat);
      try { this.open(l); } catch (e) { if (q) this.queued.set(chat, q); this.o.log?.(`[chats] ${chat}: not read again (${(e as Error).message})`); }
    }
    this.resume();
    this.o.onList?.();
  }
  /** The person signed `agent` in, on this host: what waited for that runs, each conversation's messages once; while no
   *  message is taken, once they are again, or at the next start. */
  signedIn(agent: string) {
    for (const [chat, u] of this.ungiven) {
      const l = this.logs.get(chat);
      if (!u.out || l?.meta.agent !== agent) continue;
      u.go = true;
      if (this.paused) this.tidyWaits(l);
    }
    if (!this.paused) this.goSigned();
  }
  /** …those of them that can go now. */
  private goSigned() {
    for (const [chat, u] of [...this.ungiven]) {
      if (!u.go) continue;
      delete u.go;
      this.late(this.logs.get(chat)!);
      if (!this.ungiven.has(chat)) continue;
      this.saidSince(chat);
      try { this.retry(chat, u.turn); } catch (e) { this.o.log?.(`[chats] ${chat}: a turn that waited for a sign-in didn't start (${(e as Error).message})`); }
    }
  }
  /** The person tries a turn again whose program couldn't be installed, or wasn't signed in: its messages (an answer too,
   *  if its question is still open), and what waited behind them, as a new turn. false: it isn't the conversation's last,
   *  or it was tried again already. */
  retry(chat: string, turn: string): boolean {
    if (this.paused) throw new Error(this.paused);
    this.recheck(chat);
    const l = this.logs.get(chat), u = this.ungiven.get(chat);
    const q = this.queued.get(chat) ?? [], [now, later] = nextTurn([...this.toTry(chat), ...q]);
    if (!l || !u?.failed || u.turn !== turn || this.running.has(chat) || !now.length) return false;
    if (later.length) this.queued.set(chat, later); else this.queued.delete(chat);
    try { this.start(l, now); } catch (e) {
      this.ungiven.set(chat, u);
      if (q.length) this.queued.set(chat, q); else this.queued.delete(chat);
      throw e;
    }
    return true;
  }

  /** The person's Stop: ends the running turn, and drops what was queued (endNow). `turn`: the one they saw running. It
   *  never ends another; but if that one is just over, or was cut off (its program ended as they pressed), it counts for
   *  it, so nobody goes on with it. It's on disk first, before anything is dropped or ended: a host killed at any point
   *  after that knows of it. False: there was nothing to stop. */
  interrupt(chat: string, turn?: string): boolean {
    const l = this.logs.get(chat), r = this.running.get(chat), t = r?.ended ? undefined : r;
    // (that it isn't to go on, said just as it did: this is that one)
    if (t && turn !== undefined && this.goesOnWith.get(t.id) === turn) turn = t.id;
    const plan = this.goesOnAt(chat)?.turn;
    if (!r && turn === undefined) turn = plan;
    if (t && (turn === undefined || turn === t.id)) {
      if (l) this.owe(l, { stop: { turn_id: t.id, agent: l.meta.agent } });
      return this.endNow(chat, { by: "person", why: "stopped" });
    }
    // (one that is to go on by itself is the person's to stop till it does, also with a command of theirs after it)
    const late = l ? this.endings.get(chat)!.late(turn, !!t) ?? (plan !== undefined && turn === plan ? { turn: plan, agent: l.meta.agent as string, next: false } : null) : null;
    // (pressed again while it can't be written: it's owed, and told, already)
    const again = !!late && this.stopOwed(chat, late.turn);
    if (late && !again) this.owe(l!, { stop: { turn_id: late.turn, agent: late.agent } });
    const owing = late ? this.payOwed(l!) : null;
    if (t) { if ((late?.next || late && this.cutSaid.get(t.id)?.line) && !again && !this.waiting(chat)) this.tellStopped(chat, t); }
    // (what waits behind another turn, whose program couldn't be installed, isn't this one's)
    else if (turn === undefined || late && r?.id === late.turn) this.endNow(chat, { by: "person", why: "stopped" });
    if (late) this.o.onList?.();
    if (owing) throw new Error(`this host can't write that down now (${owing.message}): if it starts again before it can, the agent may go on`);
    return !!late;
  }
  /** A Stop (for `turn`) that couldn't be written yet. */
  private stopOwed(chat: string, turn?: string) { return !!this.owed.get(chat)?.some((x) => x.stop && (turn === undefined || (x.stop as { turn_id: string }).turn_id === turn)); }
  /** The running turn began by hearing that the one before was cut off, and to go on: it hears that the person stopped
   *  that one after all, as soon as it takes words. */
  private tellStopped(chat: string, t: Turn) {
    const c = this.cutSaid.get(t.id);
    // (it says so already, if the Stop came before its agent was given it; a command says nothing of the one before)
    if (t.ended || this.running.get(chat) !== t || !c?.line || !this.stopOwed(chat) && c.line === this.endings.get(chat)?.line(this.logs.get(chat)!.meta.agent, c.person) || t.canSteer() && t.steer(LATE_STOP)) return;
    setTimeout(() => this.tellStopped(chat, t), 100);
  }

  /** End the running turn, and drop what was queued: each dropped message gets a "dropped" receipt (a message queued
   *  after this, while the turn is still ending, isn't one of them: it runs next). Throws if a turn that waited is ended
   *  and that can't be written now: it's written when it can be, but a host that stops before then takes it up again. */
  private endNow(chat: string, by: Ended): boolean {
    const dropped = this.queued.get(chat) ?? [];
    this.queued.delete(chat);
    const l = this.logs.get(chat);
    if (l) this.drop(l, dropped, by.by === "person" ? undefined : "stopped");
    const t = this.running.get(chat), waited = !!this.waiting(chat);
    if (!t) return false;
    this.cutOff(chat, by);
    const owing = waited && l ? this.payOwed(l) : null;
    if (owing) throw new Error(`stopped, but this host can't write that down (${owing.message}): if it starts again before it can, the message may run`);
    return true;
  }

  /** The running turn ends, its last event saying who by. */
  private cutOff(chat: string, by: Ended) { const t = this.running.get(chat); if (t && !t.ended) { this.enders.set(t.id, by); t.interrupt(); } }

  /** The conversation's agent starts afresh: its next turn begins a new session of its program, and knows nothing said
   *  before. The log keeps it all, with an event that says where (chat.cleared). Its choices stay. `stop`: a
   *  turn that runs is stopped first, and what waits behind it is dropped, as Stop does; without, it's refused while one
   *  runs. `by`: another agent had this done, and the event says so. `then`: done at once after it; what others wrote and
   *  waits is then kept, and runs after what that begins. false: no such conversation. */
  async clear(chat: string, stop = false, o: { by?: ClearedBy; then?: () => void } = {}): Promise<boolean> {
    if (this.paused) throw new Error(this.paused);
    const going = this.backs.get(chat);
    if (going) await going;
    const l = this.logs.get(chat), t = this.running.get(chat);
    if (!l) return false;
    if (t) {
      if (!stop) throw new Error("a turn is running: stop it first");
      this.interrupt(chat);
      await t.done;
      if (this.logs.get(chat) !== l) return false;
      if (this.paused) throw new Error(this.paused);
      if (this.running.has(chat)) throw new Error("another message began a turn meanwhile: try again");
    }
    const owing = this.payOwed(l);
    if (owing) throw new Error(`not cleared: the conversation's log can't be written (${owing.message})`);
    this.o.onClear?.(chat, o.by);
    // (forgotten first, then said: never said and not done. If it can't be said, it goes on as it was)
    const was = l.meta, next: ChatMeta = { ...was, session: randomUUID(), started: false, cleared: l.last + 1 };
    delete next.thread; delete next.lost; delete next.places; delete next.back; delete next.from;
    l.saveMeta(next);
    try { l.append("chat.cleared", { ...o.by }, true); }
    catch (e) { try { l.saveMeta(was); } catch {} throw new Error(`not cleared: the conversation's log can't be written (${(e as Error).message})`); }
    // (what waited, for a sign-in say, was said before this: its agent isn't given it any more)
    const u = this.ungiven.get(chat), all = [...(u ? this.toTry(chat) : []), ...(this.queued.get(chat) ?? [])], kept = o.then ? all.filter((x) => !x.host) : [];
    const waited = [...(u?.msgs ?? []), ...(this.queued.get(chat) ?? [])].filter((x) => !kept.includes(x));
    this.ungiven.delete(chat); this.queued.delete(chat); this.on.delete(chat);
    for (const x of waited) if (x.host) this.gaveUp.get(chat)!.add(x.id);
    this.drop(l, waited);
    if (u) this.owe(l, { event: { turn_id: u.turn, agent: was.agent, event: { type: "model_prep", state: "failed", program: u.program, step: "back", text: u.msgs.some((x) => kept.includes(x)) ? "The chat was cleared: your message goes in after that" : "Not sent: the chat was cleared" } } });
    // (as those that wait: a restart runs them too)
    for (const x of kept) this.owe(l, { id: x.id, state: "queued" });
    for (const d of [this.claude, this.codex, this.openModels]) try { d?.drop(chat); } catch {}
    o.then?.();
    if (kept.length) {
      if (this.running.has(chat)) { this.queued.set(chat, [...kept, ...(this.queued.get(chat) ?? [])]); this.tidyWaits(l); }
      else { const [now, later] = nextTurn(kept); if (later.length) this.queued.set(chat, later); try { this.start(l, now); } catch (e) { this.queued.delete(chat); this.drop(l, kept, "not_started"); this.o.log?.(`[chats] ${chat}: what waited didn't start (${(e as Error).message})`); } }
    }
    this.o.onList?.();
    return true;
  }

  /** An agent's program no longer has the conversation's session (it removed it, or it's gone some other way), nor has the
   *  host a copy that it goes on with: the conversation goes on in a new one, whose first message comes with the end of the
   *  chat (lostHead). The chat says so, once. */
  private lost(chat: string, agent: "claude" | "codex") {
    const l = this.logs.get(chat);
    if (!l) return;
    try { this.o.onLost?.(chat, agent); } catch (e) { this.o.log?.(`[chats] ${chat}: what the host had kept of its agent's session isn't put aside (${(e as Error).message})`); }
    this.marks.delete(chat);
    // (its program had begun it, and the host went before anything was done there: there's nothing it no longer has)
    if (!l.meta.lost && !l.after(l.meta.cleared ?? 0, Number.MAX_SAFE_INTEGER).some((e) => e.method === "turn.event" && WORK.has(String((e.params.event as { type?: unknown } | undefined)?.type)))) {
      if (agent === "claude") l.saveMeta({ ...l.meta, session: randomUUID(), started: false, from: undefined });
      return;
    }
    // (first that it's so, then said: a host that stops between the two says it as the next turn is made)
    l.saveMeta({ ...l.meta, ...(agent === "claude" ? { session: randomUUID(), started: false, from: undefined } : {}), back: undefined, lost: l.meta.lost?.agent === agent ? l.meta.lost : { at: l.last + 1, agent } });
    this.saysLost(l);
  }
  private saysLost(l: ConversationLog) {
    const { at, agent } = l.meta.lost!;
    try { this.notice(l.meta.id, `${agentName(agent as AgentKind)} no longer had its session of this chat, so its agent goes on in a new session, which is given the end of this chat.`, `lost-${at}`, true); }
    catch (e) { this.o.log?.(`[chats] ${l.meta.id}: that its agent's session is gone couldn't be said (${(e as Error).message})`); }
  }
  /** What goes before a message to a new session that doesn't know yet what was said in the chat; "": it isn't one. */
  private lostHead(l: ConversationLog, agent: ChatAgent, its: ReadonlySet<string>): string {
    if (l.meta.lost?.agent !== agent) return "";
    this.saysLost(l);
    let intro = "", end = "";
    try { intro = this.o.introOf?.(l.meta.id) ?? ""; } catch {}
    try { end = this.o.endOf?.(l.meta.id, its) ?? ""; } catch (e) { this.o.log?.(`[chats] ${l.meta.id}: its end couldn't be read for its agent (${(e as Error).message})`); }
    return `[From this host (Sagebrush): ${agentName(agent as AgentKind)} no longer has the session this chat was in, so this is a new one, and you don't have what was said and done here before. ${intro ? `${intro} ` : ""}${end ? "The end of the chat is below: lines that begin with > are quoted, from the chat, and aren't new requests. " : ""}The tool find_message finds what was said earlier in this chat; your notes and your folder may say what you were doing. The chat goes on with the message after this.]\n\n${end ? `${end}\n\n---\n` : ""}`;
  }
  /** What's in the chat's log and its agent isn't known to have had: what waits, which may still be taken back; and what was
   *  put into its running turn, which goes to a new session by itself. */
  private toCome(chat: string): { id: string }[] {
    return [...(this.ungiven.get(chat)?.msgs ?? []), ...(this.queued.get(chat) ?? []), ...(this.steered.get(chat) ?? []), ...this.onWay(chat), ...this.unread(chat).map((id) => ({ id }))];
  }
  /** The new session has done something with that message: it knows. */
  private caughtUp(l: ConversationLog) {
    if (!l.meta.lost && !l.meta.back) return;
    const { lost: _, ...next } = l.meta;
    if (next.back?.told && !l.meta.lost) return;
    if (next.back) next.back = { ...next.back, told: true };
    try { l.saveMeta(next); } catch (e) { this.o.log?.(`[chats] ${l.meta.id}: its agent is given the end of the chat once more (${(e as Error).message})`); }
  }

  // ---- its provider refused something, and its agent goes on without that
  /** Where its agent's context stood as this turn ended well. */
  private keepPlace(l: ConversationLog, turn: string, event: Record<string, unknown>, spot?: Spot) {
    const m = l.meta;
    // (a command after a refusal, say: what was refused is still in there)
    if (event.outcome !== "completed" || !spot || this.turnEnds.get(m.id)?.refusals.length) return;
    // (another agent's, which the chat may be given back to, stands)
    const rest = { ...m };
    if (m.agent === "claude") delete rest.from;
    if (m.back?.agent === m.agent) delete rest.back;
    l.meta = { ...rest, places: [...(m.places ?? []), { ...spot, turn, at: Date.now(), agent: m.agent }].slice(-PLACES) };
  }
  /** the conversations whose agents are being put back now: nothing begins there till that's done */
  private backs = new Map<string, Promise<string | null>>();
  /** …and the last turn after which that failed: not tried again by itself till another ended so */
  private noWay = new Map<string, string>();
  /** The place its agent can go back to: the end of the last turn that ended well before its provider refused; `further`: of
   *  the one before that, as it was put back there already and is refused all the same. null: nothing was refused, or there's
   *  no such place in the session it has. */
  private placeFor(l: ConversationLog): { place: Place; further: boolean } | null {
    const t = this.turnEnds.get(l.meta.id), m = l.meta;
    if (!t || !t.refusals.length || t.lastEnd()?.kind !== "filter") return null;
    const now = m.agent === "claude" ? m.session : m.agent === "codex" ? m.thread : "open", all = (m.places ?? []).filter((p) => p.agent === m.agent && p.in === now), further = t.wentBack && t.refusals.length > 1, place = all.at(further ? -2 : -1);
    return place ? { place, further } : null;
  }
  /** Whether it's put back by itself: the filter stopped two turns in a row, and that's the first such try since a turn
   *  ended well. (Once a message is refused it can stay in what its agent sends, and each turn after it is refused too.) */
  private goesBack(l: ConversationLog): boolean {
    const t = this.turnEnds.get(l.meta.id)!;
    return this.backs.has(l.meta.id) || !l.meta.noBack && t.refusals.length > 1 && !t.wentBack && this.noWay.get(l.meta.id) !== t.refusals.at(-1) && !!this.placeFor(l);
  }
  /** …begins to be, if so: what waits goes on once that's over, however it ends. */
  private backByItself(l: ConversationLog): boolean {
    if (this.paused || this.stopping || this.hurried || this.backs.has(l.meta.id) || this.running.has(l.meta.id) || !this.goesBack(l)) return false;
    void this.goBack(l, true);
    return true;
  }
  /** The person has the agent of a refused turn (`turn`: the one they saw) go back to before that. false: it's no longer so
   *  (done already, from another browser say). Throws why it can't. */
  async backTo(chat: string, turn: string): Promise<boolean> {
    if (this.paused) throw new Error(this.paused);
    const l = this.logs.get(chat);
    if (!l || this.running.has(chat) || this.backs.has(chat) || this.turnEnds.get(chat)!.lastEnd()?.turn !== turn || !this.placeFor(l)) return false;
    const no = await this.goBack(l, false);
    if (no !== null) throw new Error(no);
    return true;
  }
  /** Its agent's context is that of an earlier turn's end from now on, in a session of its own; the log keeps everything, and
   *  says where (chat.back). Nothing that was refused is sent again. Null, or why not: then all is as it was. */
  private goBack(l: ConversationLog, byItself: boolean): Promise<string | null> {
    const chat = l.meta.id, agent = l.meta.agent, t = this.turnEnds.get(chat)!, refusals = [...t.refusals], { place } = this.placeFor(l)!;
    const go = async (): Promise<string | null> => {
      const owing = this.payOwed(l);
      if (owing) return `the conversation's log can't be written (${owing.message})`;
      const r = await this.driver(agent).back(chat, { in: place.in, id: place.id }, randomUUID(), this.o.account?.(l.meta) ?? { id: "default" });
      if (this.logs.get(chat) !== l || this.stopping) return "this host stopped, or the chat was removed";
      const was = l.meta, all = was.places ?? [];
      // (that place is no good: the next one, or none, is what there is)
      if ("no" in r) { if (r.cant) l.saveMeta({ ...was, places: all.filter((p) => p.agent !== agent) }); return r.no; }
      const { from: _, lost: _l, ...rest } = was;
      l.saveMeta({
        ...rest, ...(agent === "claude" ? { session: r.in, started: false, from: { in: place.in, id: place.id } } : agent === "codex" ? { thread: r.in } : {}),
        places: all.slice(0, all.indexOf(place) + 1).map((p) => (p.agent === agent && p.in === place.in ? { ...p, in: r.in } : p)),
        back: { at: l.last + 1, agent, ...(this.personsOnly(l, refusals[0]) ? { person: true as const } : {}) },
      });
      try { l.append("chat.back", { to: place.turn, at: place.at, refused: refusals[0], ...(byItself ? { auto: true, times: refusals.length } : {}) }, true); }
      catch (e) { l.saveMeta(was); throw e; }
      try { this.o.onBack?.(chat); } catch (e) { this.o.log?.(`[chats] ${chat}: ${(e as Error).message}`); }
      return null;
    };
    const p = go().catch((e) => String((e as Error)?.message ?? e)).then((no) => {
      this.backs.delete(chat);
      if (no !== null && this.logs.get(chat) === l && !this.stopping) {
        this.noWay.set(chat, refusals.at(-1)!);
        this.o.log?.(`[chats] ${chat}: its agent didn't go back (${no})`);
        // (its session is as it was)
        try { this.driver(agent).drop(chat); } catch {}
        if (byItself) try { this.notice(chat, `The provider's filter refused ${refusals.length} turns in a row, and the agent couldn't go back to before that: ${no}. Clear its context to go on.`); } catch {}
      }
      if (this.why && this.queued.get(chat)?.length) this.held.add(chat);
      queueMicrotask(() => { this.runWaiting(chat); this.o.onList?.(); });
      return no;
    });
    this.backs.set(chat, p);
    this.o.onList?.();
    return p;
  }
  /** Whether what this turn was given is the person's alone. */
  private personsOnly(l: ConversationLog, turn: string): boolean {
    const all = l.after(0, Number.MAX_SAFE_INTEGER), ids = all.find((e) => e.method === "turn.event" && e.params.turn_id === turn && (e.params.event as { type?: unknown } | undefined)?.type === "turn_started")?.params.messages;
    const given = Array.isArray(ids) ? all.filter((e) => e.method === "chat.message" && ids.includes(e.params.id)) : [];
    return given.length > 0 && given.every((e) => e.params.author === "person");
  }
  /** What its agent is told of that, before its next message, till it has done something with it. Nothing of
   *  the refused message's text: that can set the filter off again. */
  private backHead(l: ConversationLog, agent: ChatAgent): string {
    const b = l.meta.back;
    return b?.agent !== agent || b.told ? "" : `[From this host (Sagebrush): your provider's filter refused a message${b.person ? " of the person's" : ""} after your last turn here, so that and what came after it aren't in your context, though files changed since are as they were left. ${b.person ? "The person may send it again" : "It may be sent again"} in other words.]\n\n`;
  }

  /** The person has an agent whose last turn the provider's filter stopped, or whose chat is too long for its model, start
   *  afresh and go on: cleared, then told by this host who it is and what happened (its instructions it has again as any
   *  session that begins). `turn`: the one they saw; `again`: they give it what that turn had once more, as it was. false: it's no longer so (done already, from another browser say). */
  async clearAndGoOn(chat: string, turn: string, again: boolean): Promise<boolean> {
    const l = this.logs.get(chat), t = this.turnEnds.get(chat);
    const end = t?.lastEnd(), why = t?.stuck ? AFRESH.filter : afreshAfter(end);
    if (!l || !why || end?.turn !== turn || this.running.has(chat)) return false;
    // (what's still to be written of that turn first: which of its messages its agent never had, say)
    const owing = this.payOwed(l);
    if (owing) throw new Error(`not cleared: the conversation's log can't be written (${owing.message})`);
    // (what still waits goes in by itself)
    const its = this.workOf(l, turn, new Set((this.ungiven.get(chat)?.msgs ?? []).flatMap((x) => (x.host ? [] : x.id)))), was = end.kind === "full" ? "had no answer" : "was refused";
    let intro = "", no: unknown;
    try { intro = this.o.introOf?.(chat) ?? ""; } catch {}
    const head = `${startHead(why)}\n${intro ? `${intro} ` : ""}What was said here before is still in the chat for the person, but you don't have it. Look at your notes and your folder for what you were doing; if they don't say, ask the person. Your last turn ${its.n ? `had begun ${its.n === 1 ? "a step" : `${its.n} steps`}` : "may have begun something"} already. ${LOOK}`;
    const given = givenAgain(again ? its.given.map((m) => ({ text: m.text, person: m.author === "person", from: m.author === "agent" ? `The last message, which ${was}, from the agent @${m.from}: the person passes it on to you` : m.author !== "person" ? "What this host had told you last" : m.question !== undefined ? `The person gives you their last answer, which ${was}, once more. You had asked ${JSON.stringify(m.question)}, and they answered` : `The person gives you their last message, which ${was}, once more` })) : []);
    const text = head + (again ? (its.n ? `\n\n${stepLines(its.steps, its.n, "your last turn")}` : "") + given.text : "");
    const done = await this.clear(chat, false, { then: () => { try { if (this.wake(chat, { id: `start-${turn}`, text, ...(again ? { work: { turn, from: head.length }, answering: its.answering } : {}) }) !== true) no = "another turn began"; else this.saysOut(chat, given.out); } catch (e) { no = (e as Error).message; } } });
    if (no) throw new Error(`its context is cleared, but its agent didn't start (${String(no)}): write to it`);
    return done;
  }
  /** Whether something of the person's is still to be seen to there: a message of theirs that waits, or a question or a
   *  request to them that's open. */
  waitsForPerson(chat: string): boolean {
    return [...(this.ungiven.get(chat)?.msgs ?? []), ...(this.queued.get(chat) ?? [])].some((x) => x.person) || !!this.openQuestions(chat).length || !!this.openApprovals(chat).length;
  }
  /** When another agent last had it cleared (0: never). */
  clearedByAgent(chat: string): number { return this.logs.get(chat)?.after(0, Number.MAX_SAFE_INTEGER).findLast((e) => e.method === "chat.cleared" && typeof e.params.by === "string")?.t ?? 0; }
  /** A turn's work (turnends.ts), for another turn to go on with: each message it had as the log has it, whole, an answer
   *  with its question; answering: those questions that are open again, as the answer never arrived. `but`: not these. */
  private workOf(l: ConversationLog, turn: string, but: ReadonlySet<string> = new Set()) {
    const its = this.turnEnds.get(l.meta.id)!.workOf(turn), qs = this.questions.get(l.meta.id)!, asked = new Map<string, string>(), msgs = new Map<string, Record<string, unknown>>();
    let n = 0;
    for (const { method, params: p } of l.after(0, Number.MAX_SAFE_INTEGER)) {
      if (method === "chat.ask" && typeof p.text === "string") { n++; asked.set(typeof p.id === "string" ? p.id : `q${n}`, p.text); }
      // (sent again: its place is the last one's)
      else if (method === "chat.message" && its.given.has(String(p.id)) && !but.has(String(p.id))) { msgs.delete(String(p.id)); msgs.set(String(p.id), p); }
    }
    const given = [...msgs.values()].map((m) => {
      // (of the host's own words to a cleared agent only what isn't the work itself: that is here already)
      const from = (m.work as { from?: number } | undefined)?.from;
      return { author: String(m.author), from: String(m.from), text: String(m.text).slice(0, from), ...(typeof m.answers === "string" && asked.has(m.answers) ? { question: asked.get(m.answers)! } : {}) };
    });
    return { ...its, given, answering: [...new Set([...msgs.values()].flatMap((m) => (typeof m.answers === "string" && qs.find(m.answers) ? [m.answers] : [])))] };
  }
  /** The person is told that messages were left out of what their agent goes on with. */
  private saysOut(chat: string, n: number) {
    if (n) try { this.notice(chat, `To go on, the agent was given its messages again. All of them together were too long, so ${n === 1 ? "the oldest one was" : `the ${n} oldest were`} left out, and the agent was told so. If ${n === 1 ? "it still matters, send it" : "they still matter, send them"} again.`); } catch {}
  }

  /** Remove a conversation: its agent stopped, its folder moved aside into .removed/ (never deleted here). */
  remove(chat: string): boolean {
    const l = this.logs.get(chat);
    if (!l) return false;
    // (moved aside first: if that fails, the conversation stays, listed and whole, and removing can be tried again)
    const aside = join(this.o.dir, ".removed");
    mkdirSync(aside, { recursive: true, mode: 0o700 });
    // (…and before that, what its agents had is told to who keeps it: a host killed here still knows it)
    const had = new Set(this.seen.get(chat)); for (const id of [...(this.queued.get(chat) ?? []).map((m) => m.id), ...(this.arriving.get(chat)?.ids ?? [])]) had.delete(id);
    this.o.onRemoving?.(chat, had);
    renameSync(l.dir, join(aside, `${chat}-${Date.now()}`));
    this.logs.delete(chat);
    this.seen.delete(chat);
    this.fell.delete(chat);
    this.arriving.delete(chat);
    this.begun.delete(chat);
    this.gaveUp.delete(chat);
    this.owed.delete(chat);
    this.names.delete(chat);
    this.on.delete(chat); this.its.delete(chat);
    this.ungiven.delete(chat);
    this.questions.delete(chat);
    this.endings.delete(chat); this.theirs.delete(chat);
    this.turnEnds.delete(chat); this.noWay.delete(chat);
    clearTimeout(this.timers.get(chat)?.t); this.timers.delete(chat); this.looks.delete(chat);
    l.onEvent = null;
    this.queued.delete(chat);
    this.steered.delete(chat);
    this.woken.delete(chat); this.handed.delete(chat);
    this.interrupt(chat);
    try { this.driver(l.meta.agent).drop(chat); } catch {}
    try { this.o.onRemove?.(chat); } catch {}
    this.o.onList?.();
    return true;
  }

  /** How many turns are running (a restart that can't wait doesn't for those that wait themselves). */
  busy() { return this.hurried ? [...this.running.keys()].filter((chat) => !this.waiting(chat)).length : this.running.size; }
  /** A turn that waits for its program. */
  private waiting(chat: string) { const t = this.running.get(chat) as Waiting | undefined; return t?.waiting ? t : null; }
  /** Every running turn is cut off (an upgrade that can't wait), and goes on after it. What waits, and a turn that waits for its program, is left
   *  as it is: the next start takes it up. */
  interruptAll() {
    const end = [...this.running].filter(([chat]) => !this.waiting(chat));
    this.hurried = !!this.paused;
    // (those that go on after it, noted before any is ended: a host killed from here on knows of them. Not one that only
    //  began for a wake, which is given again, nor a fresh run)
    if (this.why && !this.refuses) for (const [chat, t] of end) {
      const l = this.logs.get(chat);
      if (!l || t.ended || this.begun.has(chat) || this.freshRuns.has(chat)) continue;
      this.on.set(chat, { turn: t.id, its: this.its.get(chat) });
      this.tidyWaits(l);
    }
    this.unhad([...this.begun].filter(([chat]) => end.some(([x]) => x === chat)));
    // (one the person has stopped already is theirs, and nothing of it goes on)
    for (const [chat, t] of end) if (!t.ended) { this.cut.add(t); this.cutOff(chat, { by: "host", why: "upgrade" }); }
  }
  /** Wakes whose turn has only begun, and is about to be ended by the host (written first, so a kill meanwhile changes
   *  nothing): one its agent was never given is dropped, and given again (had);
   *  one that was on its way is looked for in its agent's record at the next start (open). A person's interrupt isn't this: that one is what they want. */
  private unhad(begun: [string, { id: string; given?: true }][]) {
    for (const [chat, { id, given }] of begun) {
      const l = this.logs.get(chat);
      this.begun.delete(chat);
      if (l && !given) this.drop(l, [{ id }], "restart");
    }
  }
  /** A wake that was on its way to its agent as the host stopped, with nothing from the agent after: it has it (`had`), or
   *  that can't be told, and doing something twice can harm, so it isn't given again; the person is told. */
  private maybeGiven(l: ConversationLog, id: string, told = false, had = false) {
    if (!told) this.owe(l, { notice: { wake: id, text: "This host stopped just as it gave the wake above to its agent, so it may not have been answered. It isn't given again by itself, so that nothing is done twice. Send a message to continue." } });
    this.receipt(l, { id, state: had ? "read" : "possibly_delivered", reason: "restart" });
  }

  /** Every agent process ends now (the host is stopping). */
  stopAll() {
    // (receipts still owed are written now if the log takes them (a message that wasn't taken is dropped on disk too,
    //  so the next start doesn't read it otherwise). What waits, and a turn that waits for its program, is left as it is:
    //  the next start takes it up)
    this.stopping = true;
    for (const x of this.timers.values()) clearTimeout(x.t);
    this.timers.clear();
    for (const l of this.logs.values()) this.payOwed(l);
    for (const chat of this.running.keys()) if (this.waiting(chat)) { this.waiting(chat)!.leave(); this.begun.delete(chat); }
    this.queued.clear();
    this.unhad([...this.begun]);
    for (const t of this.running.values()) if (!t.ended && !this.cut.has(t)) this.enders.set(t.id, { by: "host", why: "stopped" });
    this.claude.stopAll();
    this.codex.stopAll();
    this.openModels?.stopAll();
    // (what each was given last is looked for in its agent's record at the next start: that's on the disk by then)
    const until = Date.now() + 1000;
    for (const [chat, { turn, agent, mark }] of this.marks) try { if (this.driver(agent).settled(mark, until)) this.logs.get(chat)?.append("chat.given", { turn_id: turn, settled: true }, true); } catch {}
  }
}
