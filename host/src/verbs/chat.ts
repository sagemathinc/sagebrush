// The verbs of conversations (P2): what the person's clients do with the host's chats (chats/chats.ts). Every call is
// from a paired device of the person's (the transport checks that before any verb runs); a peer host can't call these.
//   chat.create {agent: "claude"|"codex"|"open", title?, key?} -> {conversation}   (its meta; "open": an open model,
//                                                             chat.set model: its id; key: the client's own name for
//                                                             it: the same one again gives the conversation it made)
//   chat.list {}                                           -> {chats: [meta + last, running, turn?, queued, cut?, activeSince, lastReply?],
//                                                             claudeModels,
//                                                             modes, folder, home, work}   (turn: the one that runs; cut: {turn, by, why?}, the
//                                                             last turn, if it was cut off and none has run since, and
//                                                             who did it: person, host, program or nobody (the host was
//                                                             killed);
//                                                             activeSince: when the turn started or, if idle, ended
//                                                             (creation before the first turn), lastReply: the first
//                                                             line of the latest reply, shortened;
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
//   chat.send {conversation, id, text, steer?, turn?, context?} -> {state: started|delivered|queued|duplicate}  (context:
//                                                             what's open beside the chat, xchat/context-note.ts;
//                                                             turn: the one a steer is for: refused if another runs, or none.
//                                                             While an update waits for the turns that run: queued, until the
//                                                             host has started again)
//   chat.questions {conversation}                         -> {questions: [{id, text, title?, options?, multiple?, at,
//                                                             turn?}]}   (its agent's open questions, whole, in the
//                                                             order asked; chat.list has them in short, `questions`)
//   chat.answer {conversation, question, id, text, context?} -> {state: as chat.send, or closed}  (id: the message's own,
//                                                             as chat.send; closed: that question was answered or
//                                                             dismissed already, and nothing was sent)
//   chat.dismiss {conversation, question}                  -> {dismissed}   (false: it wasn't open)
//   chat.approvals {conversation}                         -> {approvals: [{id, what, text, cwd?, why?, chat?, at}]}
//                                                             (what its agent waits to be allowed, whole, in the order
//                                                             asked; chat.list has them in short, `approvals`)
//   chat.approve {conversation, approval, answer: "once"|"chat"|"no"} -> {done}   (false: it no longer waits, and nothing
//                                                             was allowed; "chat": what its `chat` says, again too)
//   chat.events {conversation, after, max?, bytes?, end?, before?, waiting?, brief?} -> {events, last, waiting?, brief?}   (in order, a page at most max events
//                                                             and about `bytes` (4 MiB), always one at least; ask again
//                                                             after the last one given. end: true, the last such page
//                                                             instead of the first; before: …of those before that one)
//                                                             (end, and events before the first of them aren't given, or
//                                                             waiting: true: with `waiting`, of the messages before those
//                                                             the ones that still wait, each as its event and a receipt)
//   chat.body {conversation, seq}                          -> {event}   (that log event whole)
//   chat.follow {conversations, brief?}                    -> {brief?}   (this connection is told the events of these only, from
//                                                             now on; one that never asks is told them all)
//   chat.files {conversation}                              -> {files}   (the latest event of each of its agent's files, the
//                                                             latest FILES_MAX of them)
//   chat.search {query, matchCase?, wholeWord?, conversation?, max?}
//                                                          -> {hits, more, cut, reading?, unread?}   (every conversation's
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
//   chat.retry {conversation, turn}                        -> {retried}   (the conversation's last turn, whose agent's
//                                                             program couldn't be installed, or isn't signed in: its
//                                                             messages, in a new turn; false: nothing to try again,
//                                                             or it was already)
//   chat.folder {folder}                                    -> {folder}   (a folder an agent that may not do everything
//                                                             could work in, "~/proj": its whole path, or why not)
//   chat.set {conversation, title?, model?, effort?, mode?, from?, folder?, temperature?, maxSteps?, goBack?, agent?} -> {conversation}   (from: the mode
//                                                             it had as the person chose: refused if it's another by
//                                                             now; folder: as chat.folder, "" the host's own again; a Claude conversation's model: kept as
//                                                             its line's exact id, "opus" or an older id as its line's;
//                                                             temperature, maxSteps: an open model's, 0 steps for no limit; goBack: whether its
//                                                             agent goes back by itself (chat.back) once its provider's
//                                                             filter stopped two turns in a row, as it does unless this is
//                                                             false; chat.list says which)
//   chat.clear {conversation, stop?}                       -> {cleared}   (its agent starts afresh at the next message;
//                                                             the log stays, with a chat.cleared event; stop: a running
//                                                             turn is stopped first, else it's refused while one runs)
//   chat.afresh {conversation, turn, again?}               -> {cleared}   (one whose last turn, `turn`, the provider's filter
//                                                             stopped, or whose chat is too long for its model: cleared, and its agent told by the host
//                                                             who it is and to go on; again: with what that turn had)
//   chat.back {conversation, turn}                         -> {back}   (one whose last turn, `turn`, the provider's filter stopped,
//                                                             and whose list entry says it can (stopped.back): its agent's context is
//                                                             that of its last turn that ended well again. The log stays, with a chat.back event)
//   chat.remove {conversation}                             -> {removed}
//   chat.models {}                                         -> what chat.set may choose, per agent (agents/models.ts)
// Notifications to every paired client: chat.event {event} (each new event, as chat.events gives it) and chat.list
// {chats} (when the list changes); and accounts.changed {} when an agent's program was installed here (its models may be
// asked for now, chat.models). A client that missed some (it was offline) asks chat.events after its last seq.
import type { Chats } from "../chats/chats.ts";
import type { ListChanges } from "../chats/list-changes.ts";
import { CHAT_ID_RE } from "../chats/log.ts";
import { QUESTION_ID_RE } from "../chats/questions.ts";
import { claudeModelList } from "../agents/claude-models.ts";
import { MODES } from "../agents/modes.ts";
import { CHAT_AGENTS, type ChatAgent } from "../agents/programs.ts";
import { ERR } from "../protocol.ts";
import { AccountError } from "../agents/accounts.ts";
import { int, obj, str, VerbError, type VerbTable } from "../verbs.ts";
import { MAX_MESSAGE, TurnOver } from "../chats/chats.ts";
import { CHAT_ALL, QUERY_MAX, type ChatIndex } from "../chats/search-index.ts";
import type { Models } from "../agents/models.ts";
import { validateContext } from "../xchat/context-note.ts";

const MSG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** a chat.events page's JSON, at most (well under the channel's 16 MiB, whatever the events hold) */
export const EVENTS_BYTES = 4 * 1024 * 1024;
/** as many chats' events one page follows at most; as many of a chat's files it's told */
export const FOLLOW_MAX = 200, FILES_MAX = 100;
const agentOf = (v: unknown): ChatAgent => {
  if (!CHAT_AGENTS.includes(v as ChatAgent)) throw new VerbError(ERR.BAD_PARAMS, `agent: one of ${CHAT_AGENTS.join(", ")}`);
  return v as ChatAgent;
};
const convOf = (o: Record<string, unknown>) => {
  const c = str(o, "conversation", { max: 16 });
  if (!CHAT_ID_RE.test(c)) throw new VerbError(ERR.BAD_PARAMS, "conversation: a conversation's id");
  return c;
};
const flag = (o: Record<string, unknown>, k: string): boolean | undefined => {
  if (o[k] !== undefined && typeof o[k] !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${k}: true or false`);
  return o[k] as boolean | undefined;
};
const num = (o: Record<string, unknown>, k: string): number | undefined => {
  if (o[k] !== undefined && typeof o[k] !== "number") throw new VerbError(ERR.BAD_PARAMS, `${k}: a number`);
  return o[k] as number | undefined;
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
const plain = (f: () => unknown) => { try { return f(); } catch (e) { if (e instanceof VerbError) throw e; throw new VerbError(ERR.BAD_PARAMS, (e as Error).message); } };

export function registerChatVerbs(t: VerbTable, chats: Chats, models?: { get(): Promise<Models> }, where: { home: string; work: string | null } = { home: "", work: "/" }, index?: () => ChatIndex | null, changes?: () => ListChanges | null) {
  const known = (c: string) => { const l = chats.get(c); if (!l) throw new VerbError(ERR.BAD_PARAMS, "no such conversation on this host"); return l; };

  t.register({
    name: "chat.create",
    params: (raw) => { const o = obj(raw); return { agent: agentOf(o.agent), title: str(o, "title", { max: 200, def: "" }), key: o.key === undefined ? undefined : keyOf(o) }; },
    handler: (p) => ({ conversation: plain(() => chats.create(p.agent, p.title, p.key)) }),
  });
  t.register({ name: "chat.list", params: (raw) => ({ changes: obj(raw).changes === true }), handler: (p, ctx) => ({ ...(changes?.()?.whole(ctx.conn, p.changes) ?? { chats: chats.list() }), claudeModels: claudeModelList(), modes: MODES, folder: chats.folders?.none() ?? null, ...where }) });
  t.register({
    name: "chat.send",
    params: (raw) => {
      const o = obj(raw);
      if (o.steer !== undefined && typeof o.steer !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "steer: true or false");
      return { conversation: convOf(o), steer: o.steer === true, turn: o.turn === undefined ? undefined : str(o, "turn", { max: 64 }), m: messageOf(o) };
    },
    handler: (p) => {
      known(p.conversation);
      if (chats.paused && chats.refuses) throw new VerbError(ERR.NOT_ALLOWED, chats.paused);
      try { return { state: chats.send(p.conversation, { ...p.m, steer: p.steer, turn: p.turn }) }; }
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
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), question: questionOf(o), m: messageOf(o) }; },
    handler: (p) => {
      known(p.conversation);
      if (chats.paused && chats.refuses) throw new VerbError(ERR.NOT_ALLOWED, chats.paused);
      const state = chats.answer(p.conversation, p.question, p.m);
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
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), brief: o.brief === true, after: int(o, "after", { def: 0 }), max: int(o, "max", { min: 1, max: o.brief === true ? 5000 : 2000, def: 500 }), bytes: int(o, "bytes", { min: 1, max: EVENTS_BYTES, def: EVENTS_BYTES }), end: o.end === true, before: o.before === undefined ? undefined : int(o, "before", { min: 1 }), waiting: o.waiting === true }; },
    // (a page fits the channel: at most max events and about EVENTS_BYTES of them; ask again after the last one given)
    handler: (p) => {
      const l = known(p.conversation), events = p.end ? l.end(p.after, p.max, p.bytes, p.before, p.brief) : l.after(p.after, p.max, p.bytes, p.brief), first = events[0]?.seq ?? l.last + 1;
      // (what waits, known here whatever the page has of the log: where it asks for it, or won't have what's between)
      return { events, last: l.last, ...(p.brief ? { brief: true } : {}), ...(p.end && p.before === undefined && (p.waiting || first > p.after + 1) ? { waiting: chats.waitingBefore(p.conversation, first) } : {}) };
    },
  });
  t.register({
    name: "chat.body",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), seq: int(o, "seq", { min: 1 }) }; },
    handler: (p) => {
      const l = known(p.conversation);
      if (p.seq > l.last) throw new VerbError(ERR.BAD_PARAMS, "no such event in this conversation");
      return { event: l.pick([p.seq])[0] };
    },
  });
  t.register({
    name: "chat.follow",
    params: (raw) => { const o = obj(raw), l = o.conversations; if (!Array.isArray(l) || l.length > FOLLOW_MAX) throw new VerbError(ERR.BAD_PARAMS, `conversations: a list of at most ${FOLLOW_MAX}`); return { all: l.map((c) => convOf({ conversation: c })), brief: o.brief === true }; },
    handler: (p, ctx) => { if (ctx.conn) changes?.()?.follow(ctx.conn, p.all, p.brief); return p.brief ? { brief: true } : {}; },
  });
  t.register({ name: "chat.files", params: (raw) => ({ conversation: convOf(obj(raw)) }), handler: async (p) => ({ files: await known(p.conversation).files(FILES_MAX) }) });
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
      if (!i || i.problem) throw new VerbError(ERR.NOT_ALLOWED, `this host can't search its chats now${i?.problem ? `: ${i.problem}` : ""}`);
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
    handler: (p) => {
      known(p.conversation);
      const i = index?.(), seq = i?.seqOf(p.conversation, p.entry, p.part) ?? null;
      // (gone: it isn't in it, not only not found yet; then the page needn't read all of it to know)
      return { seq, ...(seq === null && i?.readAll(p.conversation) ? { gone: true } : {}) };
    },
  });
  t.register({
    name: "chat.interrupt",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), turn: o.turn === undefined ? undefined : str(o, "turn", { max: 64 }) }; },
    handler: (p) => { known(p.conversation); return { interrupted: chats.interrupt(p.conversation, p.turn) }; },
  });
  t.register({
    name: "chat.retry",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), turn: str(o, "turn", { max: 64 }) }; },
    handler: (p) => {
      known(p.conversation);
      if (chats.paused) throw new VerbError(ERR.NOT_ALLOWED, chats.paused);
      return { retried: chats.retry(p.conversation, p.turn) };
    },
  });
  t.register({
    name: "chat.folder",
    params: (raw) => ({ folder: str(obj(raw), "folder", { max: 1024 }) }),
    handler: (p) => { const f = chats.folders; if (!f) throw new VerbError(ERR.BAD_PARAMS, "folder: this host has none to choose"); return { folder: plain(() => f.check(p.folder)) }; },
  });
  t.register({
    name: "chat.set",
    params: (raw) => {
      const o = obj(raw);
      return {
        conversation: convOf(o),
        title: o.title === undefined ? undefined : str(o, "title", { max: 200 }),
        model: o.model === undefined ? undefined : str(o, "model", { max: 64 }),
        effort: o.effort === undefined ? undefined : str(o, "effort", { max: 64 }),
        mode: o.mode === undefined ? undefined : str(o, "mode", { max: 64 }),
        from: o.from === undefined ? undefined : str(o, "from", { max: 64 }),
        folder: o.folder === undefined ? undefined : str(o, "folder", { max: 1024 }),
        temperature: num(o, "temperature"), maxSteps: num(o, "maxSteps"), goBack: flag(o, "goBack"),
        agent: o.agent === undefined ? undefined : agentOf(o.agent),
      };
    },
    handler: (p) => {
      const l = known(p.conversation);
      if (p.agent && p.agent !== l.meta.agent && chats.isRunning(p.conversation)) throw new VerbError(ERR.NOT_ALLOWED, "a turn is running: interrupt it, or wait, before changing the agent");
      plain(() => chats.set(p.conversation, p));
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
  t.register({
    name: "chat.afresh",
    params: (raw) => {
      const o = obj(raw);
      if (typeof o.turn !== "string" || !o.turn || o.turn.length > 64) throw new VerbError(ERR.BAD_PARAMS, "turn: the stopped turn's id");
      if (o.again !== undefined && typeof o.again !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "again: true or false");
      return { conversation: convOf(o), turn: o.turn, again: o.again === true };
    },
    handler: async (p) => {
      known(p.conversation);
      try { return { cleared: await chats.clearAndGoOn(p.conversation, p.turn, p.again) }; } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, (e as Error).message); }
    },
  });
  t.register({
    name: "chat.back",
    params: (raw) => { const o = obj(raw); return { conversation: convOf(o), turn: str(o, "turn", { max: 64 }) }; },
    handler: async (p) => {
      known(p.conversation);
      try { return { back: await chats.backTo(p.conversation, p.turn) }; } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, (e as Error).message); }
    },
  });
  t.register({
    name: "chat.remove",
    params: (raw) => ({ conversation: convOf(obj(raw)) }),
    handler: (p) => ({ removed: chats.remove(p.conversation) }),
  });
  t.register({
    name: "chat.models",
    params: (raw) => (obj(raw), {}),
    handler: async () => (models ? await models.get() : { claude: { models: [], efforts: [] }, codex: { models: [] } }),
  });
}
