// The verbs of conversations (P2): what the person's clients do with the host's chats (chats/chats.ts). Every call is
// from a paired device of the person's (the transport checks that before any verb runs); a peer host can't call these.
//   chat.create {agent: "claude"|"codex"|"open", title?, key?, install?} -> {conversation}   (its meta; "open": an open model,
//                                                             chat.set model: its id; key: the client's own name for
//                                                             it: the same one again gives the conversation it made;
//                                                             install: true: the person chose that agent, the size of
//                                                             its installation before them, so its first message may
//                                                             install it on this host)
//   chat.list {}                                           -> {chats: [meta + last, running, turn?, queued, cut?, activeSince?, lastReply?],
//                                                             archived: [{id, title, agent, created, updated, last,
//                                                             handle?, tags?, archived}]   (archived: since when),
//                                                             claudeModels,
//                                                             modes, folder, can, home, work}   (can: what not every
//                                                             host does: "rename", an agent that has a name for messages
//                                                             gets another; "end", chat.events gives a chat's end; "changes", chat.list and chat.follow as below; activeSince: ms, the start of the turn that runs, or the end of the last one; lastReply: the first line of what its agent wrote last in a turn that is over, at most 180 characters, credentials masked: only for the person's pages; turn: the one that runs; cut: {turn, by, why?}, the
//                                                             last turn, if it was cut off and none has run since, and
//                                                             who did it: person, host, program or nobody (the host was
//                                                             killed);
//                                                             home: the home folder's path; work: the
//                                                             folder the agents work in, as a path of the host's
//                                                             files, fs.*; null when it's outside the home folder)
//                                                             (claudeModels: the Claude models the host offers, for the
//                                                             menu, [{id, label, line}], the default first; a Claude
//                                                             conversation's model is always one of their ids)
//                                                             (modes: what may be chosen for each agent, agents/modes.ts;
//                                                             a conversation's `mode` is absent on its default)
//                                                             (folder: where one on another mode works, unless its own
//                                                             `folder` says; null: nowhere will do, and none can be used)
//                                                             (with changes: true, also n: from now on this connection is
//                                                             told what changes in the list, chat.changed, in place of
//                                                             the whole of it each time, chats/list-changes.ts)
//   chat.follow {conversations, brief?}                    -> {}   (from now on this connection is told the events of these
//                                                             chats, in place of those it named before, and of others only
//                                                             what an agent says of its turn (turn_meta), a turn's end
//                                                             and the person's messages; one
//                                                             that never asks is told all. brief: in short, as
//                                                             chat.events gives them. What came before it: chat.events)
//   chat.send {conversation, id, text, steer?, turn?, context?, tz?} -> {state: started|delivered|queued|duplicate}  (context:
//                                                             what's open beside the chat, xchat/context-note.ts;
//                                                             turn: the one a steer is for: refused if another runs, or none.
//                                                             While an update waits for the turns that run: queued, until the
//                                                             host has started again;
//                                                             tz: the browser's time zone, for the time its agent is
//                                                             told, web/workspace/person-time.ts; not a program's)
//   chat.questions {conversation}                         -> {questions: [{id, text, title?, options?, multiple?, at,
//                                                             turn?}]}   (its agent's open questions, whole, in the
//                                                             order asked; chat.list has them in short, `questions`)
//   (signed?, of both: the browser's signature over it, kept with it if it fits: web/workspace/hostlink/signed-words.ts)
//   chat.answer {conversation, question, id, text, context?, tz?} -> {state: as chat.send, or closed}  (id: the message's own,
//                                                             as chat.send; closed: that question was answered or
//                                                             dismissed already, and nothing was sent)
//   chat.dismiss {conversation, question}                  -> {dismissed}   (false: it wasn't open)
//   chat.approvals {conversation}                         -> {approvals: [{id, what, text, cwd?, why?, chat?, at}]}
//                                                             (what its agent waits to be allowed, whole, in the order
//                                                             asked; chat.list has them in short, `approvals`)
//   chat.approve {conversation, approval, answer: "once"|"chat"|"no"} -> {done}   (false: it no longer waits, and nothing
//                                                             was allowed; "chat": what its `chat` says, again too)
//   chat.events {conversation, after, max?, bytes?, brief?} -> {events, last, brief?}   (in order, a page at most max events
//                                                             and about `bytes` (4 MiB), always one at least; ask again
//                                                             after the last one given. brief: true: without what went
//                                                             into the tools and came out, but how long that is
//                                                             (chats/chat-end.ts), and the answer says so)
//   chat.events {conversation, after, end: true, before?, about?, …} -> {events, last, brief?, lead?, cut?, had?}   (the last such page
//                                                             instead of the first; before: …of the events before that
//                                                             one. lead: where there are events between `after` and the
//                                                             page's first, those of them and before that the page is
//                                                             about, the messages that still wait and the open questions,
//                                                             in order; cut: not all of them, it would be too much.
//                                                             about: the ids of messages the page isn't sure this host
//                                                             has: had, those of them that it knows, and the lead has
//                                                             them (but any after the page, or too much for it); the
//                                                             others never came)
//                                                             Either way: for a number that the log has no event for,
//                                                             chat.lost {conversation} is given (it's in no log), as a
//                                                             page takes a chat's events number by number
//   chat.body {conversation, seq}                          -> {event}   (that event, whole)
//   chat.files {conversation}                              -> {files}   (the latest event of each of its agent's files, the
//                                                             latest FILES_MAX of them, without a text the page can read
//                                                             itself)
//   chat.search {query, matchCase?, wholeWord?, conversation?, max?}
//                                                          -> {hits, more, cut, wakePieces, reading?, unread?}   (every conversation's
//                                                             messages and tool calls, chats/search-index.ts. hits:
//                                                             [{conversation, seq, t, entry, kind, field, key?, piece?, n,
//                                                             more?, snippet?}], the newest first, messages before tool
//                                                             calls, a snippet plain text with its match's place; at most
//                                                             300. With conversation: that one's only, in its order,
//                                                             without snippets, at most 2,000. cut: the conversations
//                                                             with more; reading: {done, total}, while the index is still
//                                                             being made; unread: the conversations whose logs can't be
//                                                             read to their end)
//   chat.interrupt {conversation, turn?}                   -> {interrupted}   (turn: the one the person saw: a later one
//                                                             goes on; one that was cut off isn't gone on with. An error: it's stopped, but the host can't
//                                                             write that down, so a restart may run it)
//   chat.retry {conversation, turn, install?, agent?, model?} -> {retried}   (the conversation's last turn, whose agent's
//                                                             program couldn't be installed, or isn't signed in: its
//                                                             messages, in a new turn; false: nothing to try again,
//                                                             or it was already. The person's yes to installing
//                                                             the program that turn waited for; install: true: to
//                                                             the present agent's, another being chosen since; agent,
//                                                             and an open one's model: whose the button said they'd be.
//                                                             The chat has another by now: an error, and they wait on)
//   chat.folder {folder}                                    -> {folder}   (a folder an agent that may not do everything
//                                                             could work in, "~/proj": its whole path, or why not)
//   chat.set {conversation, title?, model?, effort?, mode?, from?, folder?, temperature?, maxSteps?, agent?, install?} -> {conversation}   (install: as chat.create, with agent; from: the mode
//                                                             it had as the person chose: refused if it's another by
//                                                             now; folder: as chat.folder, "" the host's own again; temperature (0 to 2) and
//                                                             maxSteps (0: no limit): an open model's, "" for none of its own; a Claude conversation's model: kept as
//                                                             its line's exact id, "opus" or an older id as its line's)
//   chat.clear {conversation, stop?}                       -> {cleared}   (its agent starts afresh at the next message;
//                                                             the log stays, with a chat.cleared event; stop: a running
//                                                             turn is stopped first, else it's refused while one runs)
//   chat.afresh {conversation, turn, again?, note?, signed?, tz?} -> {cleared, why?}   (one whose `stopped` has `afresh`: cleared, and its
//                                                             agent asked to go on. turn: that stopped one, as the person
//                                                             saw it; again: with the messages it had; note: the
//                                                             person's own words to begin with, a message of theirs with
//                                                             the id note-<turn> (signed: as chat.send's, for that id);
//                                                             false: it's no longer so. why: "done" already, a "newer"
//                                                             turn began, or it's "gone")
//   chat.afreshNote {conversation, turn}                    -> {note}   (a beginning for that note, from the log: files,
//                                                             names, times and numbers, nothing that was said. "": none)
//   chat.back {conversation, turn, to?}                     -> {back, soon?, why?}   (one whose `stopped`, or `refused`, has `back`:
//                                                             its agent's context is that of the end of that earlier turn
//                                                             again. to: another of those it offers (`earlier`).
//                                                             turn, false, why: as chat.afresh. soon: once the turn that
//                                                             runs has ended, before the next message is given; it doesn't
//                                                             if that one ends well, and one that is to be tried
//                                                             again is, first)
//   chat.remove {conversation}                             -> {removed}
//   chat.archiving {conversation}                          -> {turn, queued, yours, seen, watches, sensors, jobs}   (what
//                                                             archiving it would stop: whether a turn runs, how many
//                                                             messages wait, those of them that are the person's own,
//                                                             and how many of the others. seen: that turn's id and theirs)
//   chat.archive {conversation, seen?}                     -> {archived, changed?}   (with seen, as chat.archiving gave it:
//                                                             if a turn or a message has come since, changed, and nothing
//                                                             is done. Else it's off: its turn is stopped, what waits is
//                                                             dropped, its watches, sensors and jobs end, it isn't
//                                                             searched, and nothing wakes it or reaches it. All it has
//                                                             stays. Its `can`: "archive")
//   chat.unarchive {conversation, handle?}                 -> {unarchived, name?}   (back out, as it was; what was stopped is
//                                                             listed in it, and not started again. name: why it can't have
//                                                             the name it had, another agent having it: ask again with a new
//                                                             one, handle. Everything else refuses an archived one)
//   chat.models {}                                         -> what chat.set may choose, per agent (agents/models.ts)
// Notifications to every paired client: chat.event {event} (each new event, as chat.events gives it) and chat.list
// {chats, archived} (when the list changes), or to one that asked for the changes chat.changed {n, chats, gone, archived?} (the rows new or changed,
// whole, the ids gone, and all the archived ones if those aren't as they were; n: one more than the last, else ask for the list again; one may come before the answer that gives
// the first n: what isn't above that n is in the list already); and accounts.changed {} when an agent's program was installed here (its models may be
// asked for now, chat.models). A client that missed some (it was offline) asks chat.events after its last seq.
import type { Chats } from "../chats/chats.ts";
import { forThePerson } from "../state-file.ts";
import { withoutReplies } from "../chats/list-changes.ts";
import { brief, leadOf } from "../chats/chat-end.ts";
import { CHAT_ID_RE, type LogEvent } from "../chats/log.ts";
import { QUESTION_ID_RE } from "../chats/questions.ts";
import { claudeModelList } from "../agents/claude-models.ts";
import { MODES } from "../agents/modes.ts";
import { CHAT_AGENTS, type ChatAgent } from "../agents/programs.ts";
import { ERR } from "../protocol.ts";
import { AccountError } from "../agents/accounts.ts";
import { type CallContext, int, obj, str, VerbError, type VerbTable } from "../verbs.ts";
import { MAX_MESSAGE, noteId, TurnOver } from "../chats/chats.ts";
import { CHAT_ALL, QUERY_MAX, type ChatIndex } from "../chats/search-index.ts";
import type { ListChanges } from "../chats/list-changes.ts";
import type { Models } from "../agents/models.ts";
import { validateContext } from "../xchat/context-note.ts";
import { keepStamp } from "../xchat/signed.ts";
import type { By } from "../xchat/word.ts";

const MSG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
type Asked = { conversation: string; after: number; max: number; before?: number };
const lostAt = (p: Asked, seq: number, t: number): LogEvent => ({ seq, t, method: "chat.lost", params: { conversation: p.conversation } });
/** These events after p.after, with a chat.lost for each number that isn't there, between them or after them all. */
function numbered(events: LogEvent[], p: Asked, last: number): LogEvent[] {
  const out: LogEvent[] = [];
  let n = p.after;
  for (const e of events) { while (++n < e.seq && out.length < p.max) out.push(lostAt(p, n, e.t)); if (out.length >= p.max) return out; out.push(e); n = e.seq; }
  if (!events.length) while (++n <= last && out.length < p.max) out.push(lostAt(p, n, 0));
  return out;
}
/** …for the last ones, where chat.lost doesn't count toward p.max: some of the others are always there. */
function numberedEnd(events: LogEvent[], p: Asked, last: number): LogEvent[] {
  const out: LogEvent[] = [];
  let n = Math.min(p.before ?? Infinity, last + 1), t = events.at(-1)?.t ?? 0;
  for (const e of [...events].reverse()) { while (--n > e.seq && out.length < LOST_MAX) out.push(lostAt(p, n, t)); if (n > e.seq) return out.reverse(); out.push(e); n = e.seq; t = e.t; }
  if (!events.length) while (--n > p.after && out.length < LOST_MAX) out.push(lostAt(p, n, t));
  return out.reverse();
}
/** with so many events an end has no more chat.lost */
const LOST_MAX = 20_000;
/** the messages asked about at once (chat.events), at most */
const ABOUT_MAX = 200;
const idsOf = (v: unknown): string[] | undefined => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > ABOUT_MAX || v.some((x) => typeof x !== "string" || !MSG_ID_RE.test(x))) throw new VerbError(ERR.BAD_PARAMS, `about: a list of at most ${ABOUT_MAX} messages' ids`);
  return v;
};
/** a chat.events page's JSON, at most (well under the channel's 16 MiB, whatever the events hold) */
export const EVENTS_BYTES = 4 * 1024 * 1024;
/** the files of a conversation told at once, at most */
const FILES_MAX = 1000;
const agentOf = (v: unknown): ChatAgent => {
  if (!CHAT_AGENTS.includes(v as ChatAgent)) throw new VerbError(ERR.BAD_PARAMS, `agent: one of ${CHAT_AGENTS.join(", ")}`);
  return v as ChatAgent;
};
const convOf = (o: Record<string, unknown>) => {
  const c = str(o, "conversation", { max: 16 });
  if (!CHAT_ID_RE.test(c)) throw new VerbError(ERR.BAD_PARAMS, "conversation: a conversation's id");
  return c;
};
const idOf = (o: Record<string, unknown>) => {
  const id = str(o, "id", { max: 64 });
  if (!MSG_ID_RE.test(id)) throw new VerbError(ERR.BAD_PARAMS, "id: the message's own id (letters, digits, _ and -, at most 64)");
  return id;
};
/** A message's own id, its text, and what's open beside the chat (P6): the context is checked here, given to the agent as
 *  a note after the message, and never logged. */
const messageOf = (o: Record<string, unknown>) => {
  const id = idOf(o);
  const text = str(o, "text", { max: MAX_MESSAGE });
  if (!text.trim()) throw new VerbError(ERR.BAD_PARAMS, "text: a message");
  if (o.context === undefined) return { id, text };
  const v = validateContext(o.context);
  if (!v.ok) throw new VerbError(ERR.BAD_PARAMS, v.why);
  return { id, text, context: v.value as unknown };
};
/** The time zone the person's browser says it is in. Not a program's (an agent can run the command-line client); and one
 *  that isn't a zone's name is as none: no message is refused for it. */
const inZone = (ctx: CallContext, tz: unknown) => (typeof tz === "string" && persons(ctx) ? { zone: tz } : {});
const questionOf = (o: Record<string, unknown>) => {
  const q = str(o, "question", { max: 16 });
  if (!QUESTION_ID_RE.test(q)) throw new VerbError(ERR.BAD_PARAMS, "question: a question's id (q1, q2, …)");
  return q;
};
const keyOf = (o: Record<string, unknown>) => {
  const k = str(o, "key", { max: 64 });
  if (!MSG_ID_RE.test(k)) throw new VerbError(ERR.BAD_PARAMS, "key: letters, digits, _ and -, at most 64");
  return k;
};
/** The person's yes to installing the agent's program on this host: they saw its size. */
/** A number, or "" for none. */
const numOr = (o: Record<string, unknown>, k: string): number | "" | undefined => { const v = o[k]; if (v !== undefined && v !== "" && typeof v !== "number") throw new VerbError(ERR.BAD_PARAMS, `${k}: a number, or "" for none`); return v as number | "" | undefined; };
const yesTo = (o: Record<string, unknown>) => { if (o.install !== undefined && typeof o.install !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "install: true or false"); return o.install === true; };
const plain = (f: () => unknown) => { try { return f(); } catch (e) { if (e instanceof VerbError) throw e; throw new VerbError(ERR.BAD_PARAMS, (e as Error).message); } };

/** Whether what calls is a page or an app of the person's: not a program, which an agent can run. */
const persons = (ctx: CallContext) => ctx.peer.kind === "browser" || ctx.peer.kind === "app";
/** The list, as chat.list and its notification give it. An archived one has a line in `chats` too, marked `archived`: a page
 *  from before archiving would take one that's in no list as deleted, and drop what's typed there and not sent. */
export const listed = (chats: Chats) => {
  const off = chats.archived();
  return { chats: [...chats.list().map((c) => ({ ...c, ...chats.lately(c.id) })), ...off.map((c) => ({ id: c.id, title: `${c.title.slice(0, 150).replace(/[\ud800-\udbff]$/, "")} (archived: reload this page)`, agent: c.agent, created: c.created, updated: c.updated, last: 0, queued: 0, running: false, archived: c.archived }))], archived: off };
};

export function registerChatVerbs(t: VerbTable, chats: Chats, models?: { get(): Promise<Models> }, where: { home: string; work: string | null } = { home: "", work: "/" }, index?: () => ChatIndex | null, /** the device that calls, from its connection */ by: (ctx: CallContext) => By | undefined = () => undefined, lists?: ListChanges,
  /** what else archiving one stops, and whether it can have its name again */ archive?: { running(chat: string): { watches: number; sensors: number; jobs: number }; returning(chat: string, handle?: string): { ok: true } | { ok: false; why: string }; /** why a Stop may not hold over a restart */ unstopped?(chat: string): string | null },
  /** this host, as a browser signs for it, and the signing keys of the device that calls (xchat/signed.ts) */ signing?: { host: string; hostKey: string; keys: (ctx: CallContext) => string[] }) {
  const stamp = (ctx: CallContext, chat: string, m: { id: string; text: string }, s: unknown) => { const x = signing && s !== undefined ? keepStamp({ host: signing.host, hostKey: signing.hostKey, chat, id: m.id }, m.text, s, signing.keys(ctx)) : undefined; return x ? { stamp: x, ...(x === "wrong" ? {} : { stampHost: [signing!.host, signing!.hostKey] as [string, string] }) } : {}; };
  const known = (c: string) => { const l = chats.get(c); if (!l && chats.archivedAt(c) !== undefined) throw new VerbError(ERR.NOT_ALLOWED, "this chat is archived: take it back out first"); if (!l) throw new VerbError(ERR.BAD_PARAMS, "no such conversation here"); return l; };

  t.register({
    name: "chat.create",
    params: (raw) => { const o = obj(raw); return { agent: agentOf(o.agent), title: str(o, "title", { max: 200, def: "" }), key: o.key === undefined ? undefined : keyOf(o), install: yesTo(o) }; },
    handler: (p, ctx) => {
      // (on a full disk a chat that the person begins is made in their part of the host's own room)
      const make = () => plain(() => chats.create(p.agent, p.title, p.key)), conversation = persons(ctx) ? forThePerson(make) : make(); if (p.install) chats.install(p.agent); return { conversation };
    },
  });
  t.register({ name: "chat.list", params: (raw) => ({ changes: obj(raw).changes === true }), handler: (p, ctx) => ({ ...(p.changes && ctx.conn && lists ? lists.take(ctx.conn, persons(ctx)) : persons(ctx) ? listed(chats) : withoutReplies(listed(chats))), can: ["rename", "lead", "end", "changes", "turns", ...(archive ? ["archive"] : [])], claudeModels: claudeModelList(), modes: MODES, folder: chats.folders?.none() ?? null, ...where }) });
  t.register({
    name: "chat.follow",
    params: (raw) => {
      const o = obj(raw), l = o.conversations;
      if (!Array.isArray(l)) throw new VerbError(ERR.BAD_PARAMS, "conversations: a list of conversations' ids");
      if (o.brief !== undefined && typeof o.brief !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "brief: true or false");
      return { all: l.map((c) => convOf({ conversation: c })), brief: o.brief === true };
    },
    // (one that isn't here, or not yet, is no error: it may have been removed a moment ago)
    handler: (p, ctx) => { if (ctx.conn) lists?.follow(ctx.conn, p.all, p.brief); return {}; },
  });
  t.register({
    name: "chat.send",
    params: (raw) => {
      const o = obj(raw);
      if (o.steer !== undefined && typeof o.steer !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "steer: true or false");
      return { conversation: convOf(o), steer: o.steer === true, turn: o.turn === undefined ? undefined : str(o, "turn", { max: 64 }), tz: o.tz, signed: o.signed, m: messageOf(o) };
    },
    handler: (p, ctx) => {
      known(p.conversation);
      if (chats.paused && chats.refuses) throw new VerbError(ERR.NOT_ALLOWED, chats.paused);
      try { return { state: chats.send(p.conversation, { ...p.m, by: by(ctx), ...stamp(ctx, p.conversation, p.m, p.signed), ...inZone(ctx, p.tz), steer: p.steer, turn: p.turn }) }; }
      // (AccountError: the sign-in it would run on is on its way out: the message wasn't taken, and can be sent again)
      catch (e) { if (e instanceof TurnOver || e instanceof AccountError) throw new VerbError(ERR.NOT_ALLOWED, e.message); throw e; }
    },
  });
  // (taken back: it never runs, or it's said that it has begun; also one that hasn't come yet)
  t.register({
    name: "chat.cancel",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), id: idOf(o) }; },
    handler: (p) => { known(p.conversation); return { state: chats.withdraw(p.conversation, p.id) }; },
  });
  t.register({
    name: "chat.questions",
    params: (raw) => ({ conversation: convOf(obj(raw)) }),
    handler: (p) => { known(p.conversation); return { questions: chats.openQuestions(p.conversation) }; },
  });
  t.register({
    name: "chat.answer",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), question: questionOf(o), tz: o.tz, signed: o.signed, m: messageOf(o) }; },
    handler: (p, ctx) => {
      known(p.conversation);
      if (chats.paused && chats.refuses) throw new VerbError(ERR.NOT_ALLOWED, chats.paused);
      const state = chats.answer(p.conversation, p.question, { ...p.m, by: by(ctx), ...stamp(ctx, p.conversation, p.m, p.signed), ...inZone(ctx, p.tz) });
      if (state === null) throw new VerbError(ERR.BAD_PARAMS, "no such question in this conversation");
      return { state };
    },
  });
  t.register({
    name: "chat.dismiss",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), question: questionOf(o) }; },
    handler: (p) => { known(p.conversation); return { dismissed: chats.dismiss(p.conversation, p.question) }; },
  });
  t.register({
    name: "chat.approvals",
    params: (raw) => ({ conversation: convOf(obj(raw)) }),
    handler: (p) => { known(p.conversation); return { approvals: chats.openApprovals(p.conversation) }; },
  });
  t.register({
    name: "chat.approve",
    params: (raw) => {
      const o = obj(raw), approval = str(o, "approval", { max: 24 }), answer = str(o, "answer", { max: 4 });
      if (!/^[0-9a-f]{24}$/.test(approval)) throw new VerbError(ERR.BAD_PARAMS, "approval: an approval's id");
      if (answer !== "once" && answer !== "chat" && answer !== "no") throw new VerbError(ERR.BAD_PARAMS, "answer: once, chat or no");
      return { conversation: convOf(o), approval, answer: answer as "once" | "chat" | "no" };
    },
    handler: (p) => { known(p.conversation); return { done: plain(() => chats.decide(p.conversation, p.approval, p.answer)) }; },
  });
  t.register({
    name: "chat.events",
    params: (raw) => {
      const o = obj(raw), short = o.brief === true;
      return { conversation: convOf(o), after: int(o, "after", { def: 0 }), max: int(o, "max", { min: 1, max: short ? 5000 : 2000, def: 500 }), bytes: int(o, "bytes", { min: 1, max: EVENTS_BYTES, def: EVENTS_BYTES }), brief: short, end: o.end === true, before: o.before === undefined ? undefined : int(o, "before", { min: 1 }), about: idsOf(o.about) };
    },
    // (a page fits the channel: at most max events and about EVENTS_BYTES of them; ask again after the last one given)
    handler: async (p) => {
      const l = known(p.conversation), as = p.brief ? brief : undefined;
      // (one made elsewhere wasn't read as it came: its log says which messages it has, all of it, whatever this page and its
      //  lead hold. Looked up first: what follows is of one moment)
      const its = p.end && p.about?.length && chats.unreadLog(p.conversation) ? await l.messages() : undefined;
      const last = l.last, said = p.brief ? { brief: true } : {};
      if (!p.end) return { events: numbered(l.after(p.after, p.max, p.bytes, as), p, last), last, ...said };
      const events = numberedEnd(l.end(p.after, p.max, p.bytes, p.before, as), p, last), first = events[0]?.seq ?? Math.min(p.before ?? Infinity, last + 1);
      const all = first <= p.after + 1, on = new Set(events.map((e) => (e.method === "chat.message" ? e.params.id : "")));
      const had = p.about?.filter((id) => chats.knows(p.conversation, id) || its?.has(id)), far = (had ?? []).filter((id) => !on.has(id));
      const more = had ? { ...said, had } : said;
      if (all && !far.length) return { events, last, ...more };
      const lead = await leadOf(l, all ? [] : events, first, all ? [] : chats.waitingIds(p.conversation), all ? [] : chats.openQuestions(p.conversation), far);
      return { events, last, ...more, lead: lead.events, ...(lead.cut ? { cut: true } : {}) };
    },
  });
  t.register({
    name: "chat.body",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), seq: int(o, "seq", { min: 1 }) }; },
    handler: (p) => {
      const l = known(p.conversation);
      if (p.seq > l.last) throw new VerbError(ERR.BAD_PARAMS, "seq: no such event in this conversation");
      return { event: l.pick([p.seq])[0] };
    },
  });
  t.register({
    name: "chat.files",
    params: (raw) => ({ conversation: convOf(obj(raw)) }),
    handler: async (p) => ({ files: await known(p.conversation).files(FILES_MAX) }),
  });
  t.register({
    name: "chat.search",
    params: (raw) => {
      const o = obj(raw), query = str(o, "query", { max: QUERY_MAX });
      if (!query.trim()) throw new VerbError(ERR.BAD_PARAMS, "query: what to look for");
      for (const k of ["matchCase", "wholeWord"]) if (o[k] !== undefined && typeof o[k] !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${k}: true or false`);
      return { query, matchCase: o.matchCase === true, wholeWord: o.wholeWord === true, max: int(o, "max", { min: 1, max: CHAT_ALL, def: CHAT_ALL }), ...(o.conversation === undefined ? {} : { conversation: convOf(o) }) };
    },
    // (one search at a time for each connection, of all and of one: a newer one ends the last)
    handler: async (p, ctx) => {
      if (p.conversation) known(p.conversation);
      const i = index?.();
      if (!i || i.problem) throw new VerbError(ERR.NOT_ALLOWED, `Sagebrush can't search its chats now${i?.problem ? `: ${i.problem}` : ""}`);
      return i.search(p, ctx.conn?.id ?? "");
    },
  });
  // (a link to a message (web/workspace/message-link.ts): the page opens a long conversation there)
  t.register({
    name: "chat.place",
    params: (raw) => {
      const o = obj(raw), part = o.part === undefined ? undefined : str(o, "part", { max: 7 });
      return { conversation: convOf(o), entry: str(o, "entry", { max: 128 }), part };
    },
    handler: (p) => { known(p.conversation); return { seq: index?.()?.seqOf(p.conversation, p.entry, p.part) ?? null }; },
  });
  t.register({
    name: "chat.interrupt",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), turn: o.turn === undefined ? undefined : str(o, "turn", { max: 64 }) }; },
    handler: (p) => { known(p.conversation); const interrupted = chats.interrupt(p.conversation, p.turn), why = archive?.unstopped?.(p.conversation); if (why) throw new Error(why); return { interrupted }; },
  });
  t.register({
    name: "chat.retry",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), turn: str(o, "turn", { max: 64 }), install: yesTo(o), ...(o.agent === undefined ? {} : { to: { agent: agentOf(o.agent), ...(o.model === undefined ? {} : { model: str(o, "model", { max: 200 }) }) } }) }; },
    handler: (p) => {
      known(p.conversation);
      if (chats.paused) throw new VerbError(ERR.NOT_ALLOWED, chats.paused);
      return { retried: plain(() => chats.retry(p.conversation, p.turn, { press: true, install: p.install, to: p.to })) };
    },
  });
  t.register({
    name: "chat.folder",
    params: (raw) => ({ folder: str(obj(raw), "folder", { max: 1024 }) }),
    handler: (p) => { const f = chats.folders; if (!f) throw new VerbError(ERR.BAD_PARAMS, "folder: there's none to choose here"); return { folder: plain(() => f.check(p.folder)) }; },
  });
  t.register({
    name: "chat.set",
    params: (raw) => {
      const o = obj(raw), install = yesTo(o);
      if (install && o.agent === undefined) throw new VerbError(ERR.BAD_PARAMS, "install: with the agent it's a yes to");
      return {
        install,
        conversation: convOf(o),
        title: o.title === undefined ? undefined : str(o, "title", { max: 200 }),
        model: o.model === undefined ? undefined : str(o, "model", { max: 64 }),
        effort: o.effort === undefined ? undefined : str(o, "effort", { max: 64 }),
        mode: o.mode === undefined ? undefined : str(o, "mode", { max: 64 }),
        from: o.from === undefined ? undefined : str(o, "from", { max: 64 }),
        folder: o.folder === undefined ? undefined : str(o, "folder", { max: 1024 }),
        temperature: numOr(o, "temperature"), maxSteps: numOr(o, "maxSteps"),
        agent: o.agent === undefined ? undefined : agentOf(o.agent),
      };
    },
    handler: (p) => {
      const l = known(p.conversation);
      if (p.agent && p.agent !== l.meta.agent && chats.isRunning(p.conversation)) throw new VerbError(ERR.NOT_ALLOWED, "a turn is running: interrupt it, or wait, before changing the agent");
      const { install, ...set } = p;
      plain(() => chats.set(p.conversation, set));
      if (install) chats.install(p.agent!);
      return { conversation: chats.list().find((c) => c.id === p.conversation) };
    },
  });
  t.register({
    name: "chat.clear",
    params: (raw) => {
      const o = obj(raw);
      if (o.stop !== undefined && typeof o.stop !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "stop: true or false");
      return { conversation: convOf(o), stop: o.stop === true };
    },
    handler: async (p) => {
      known(p.conversation);
      try { return { cleared: await chats.clear(p.conversation, p.stop) }; } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, (e as Error).message); }
    },
  });
  // (a note is a message of the person's: whoever may not call chat.send may not call this either. test-goes-back.mjs holds the two together)
  t.register({
    name: "chat.afresh",
    params: (raw) => {
      const o = obj(raw);
      if (typeof o.turn !== "string" || !o.turn || o.turn.length > 64) throw new VerbError(ERR.BAD_PARAMS, "turn: the stopped turn's id");
      if (o.again !== undefined && typeof o.again !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "again: true or false");
      const note = o.note === undefined ? "" : str(o, "note", { max: MAX_MESSAGE, def: "" });
      return { conversation: convOf(o), turn: o.turn, again: o.again === true, note: note.trim() ? note : undefined, tz: o.tz, signed: o.signed };
    },
    handler: async (p, ctx) => {
      known(p.conversation);
      const note = p.note === undefined ? undefined : { text: p.note, by: by(ctx), ...stamp(ctx, p.conversation, { id: noteId(p.turn), text: p.note }, p.signed), ...inZone(ctx, p.tz) };
      try { return await chats.clearAndGoOn(p.conversation, p.turn, p.again, note) ? { cleared: true } : { cleared: false, why: chats.whyNot(p.conversation, p.turn) }; } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, (e as Error).message); }
    },
  });
  t.register({
    name: "chat.afreshNote",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), turn: str(o, "turn", { max: 64 }) }; },
    // (a help, never in the way of clearing)
    handler: (p) => { known(p.conversation); try { return { note: chats.afreshNote(p.conversation, p.turn) }; } catch { return { note: "" }; } },
  });
  t.register({
    name: "chat.back",
    params: (raw) => {
      const o = obj(raw);
      if (typeof o.turn !== "string" || !o.turn || o.turn.length > 64) throw new VerbError(ERR.BAD_PARAMS, "turn: the stopped turn's id");
      return { conversation: convOf(o), turn: o.turn, to: o.to === undefined ? undefined : str(o, "to", { max: 64 }) };
    },
    handler: async (p) => {
      known(p.conversation);
      try { const r = await chats.backTo(p.conversation, p.turn, p.to); return r === "soon" ? { back: true, soon: true } : r ? { back: true } : { back: false, why: chats.whyNot(p.conversation, p.turn) }; } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, (e as Error).message); }
    },
  });
  t.register({
    name: "chat.remove",
    params: (raw) => ({ conversation: convOf(obj(raw)) }),
    handler: (p) => { if (chats.archivedAt(p.conversation) !== undefined) known(p.conversation); return { removed: chats.remove(p.conversation) }; },
  });
  if (archive) {
    const refused = (e: unknown) => new VerbError(ERR.NOT_ALLOWED, (e as Error).message);
    t.register({
      name: "chat.archiving",
      params: (raw) => ({ conversation: convOf(obj(raw)) }),
      handler: (p) => { known(p.conversation); return { ...chats.wouldEnd(p.conversation), ...archive.running(p.conversation) }; },
    });
    t.register({
      name: "chat.archive",
      params: (raw) => {
        const o = obj(raw), seen = o.seen;
        if (seen !== undefined && !(Array.isArray(seen) && seen.length <= 10_000 && seen.every((x) => typeof x === "string" && x.length <= 200))) throw new VerbError(ERR.BAD_PARAMS, "seen: as chat.archiving answered it");
        return { conversation: convOf(o), seen: seen as string[] | undefined };
      },
      // (archived already, from another of the person's browsers say: that's what was asked)
      handler: async (p) => {
        if (chats.archivedAt(p.conversation) !== undefined) return { archived: true };
        known(p.conversation);
        try { const r = await chats.archive(p.conversation, p.seen); return r === "changed" ? { archived: false, changed: true } : { archived: r }; } catch (e) { throw refused(e); }
      },
    });
    t.register({
      name: "chat.unarchive",
      params: (raw) => { const o = obj(raw); return { conversation: convOf(o), handle: o.handle === undefined ? undefined : str(o, "handle", { max: 41 }) }; },
      handler: (p) => {
        if (chats.archivedAt(p.conversation) === undefined) { known(p.conversation); return { unarchived: true }; }
        if (chats.paused) throw new VerbError(ERR.NOT_ALLOWED, chats.paused);
        const r = archive.returning(p.conversation, p.handle);
        if (!r.ok) return { unarchived: false, name: r.why };
        try { return { unarchived: chats.unarchive(p.conversation) }; } catch (e) { throw refused(e); }
      },
    });
  }
  t.register({
    name: "chat.models",
    params: (raw) => (obj(raw), {}),
    handler: async () => (models ? await models.get() : { claude: { models: [], efforts: [] }, codex: { models: [] } }),
  });
}
