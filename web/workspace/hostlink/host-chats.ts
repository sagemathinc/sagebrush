// The conversations on one of the person's hosts, as this browser sees them (P2, the page's side): the host's chat.*
// verbs (host/src/verbs/chat.ts) over one connection (host-client.ts), and each conversation's events turned into the
// page's own Thread (agent-chat/events.ts), so the page draws them as it draws every chat.
//
// - The host numbers each conversation's events (seq, from 1, never reused). This keeps the last one applied per
//   conversation, and asks for "everything after it" (chat.events) when it opens a conversation, when the connection
//   comes back, and whenever a notified event isn't the next one: nothing is applied twice or out of order.
// - A message is sent with this browser's own id for it, so sending it again (a retry after a dropped connection or a
//   timeout, which reuses the id of the same text's failed send) is harmless: the host answers "duplicate".
// - A notification that comes while a catch-up is under way makes it ask again when it's done, so none is lost; a page
//   too big for the connection is asked for again in smaller pages, and one that still fails is said (problem()).
// - The thread is drawn as the page draws its own: a steer the agent took shows inside its turn, where it went in; a
//   message Stop dropped (the host's "dropped" receipt) is shown as not sent; a steer that ran as its own turn, or
//   whose turn ended, is settled; each turn names the agent the host says ran it; a turn the host never finished (it
//   stopped while the turn ran) ends when the next one starts.
// - An agent's questions to the person (ask_person) are the host's: which are open is what its list says (in short;
//   questions() has them whole), and one closes only by its own answer or by being dismissed. A host from before each
//   question had an id says only the last one's words (`asking`), which the person's next message answers.
// - Nothing here touches the page: it calls `on.list` and `on.change(conversation)` and the page draws.
import { writtenOut } from "./hidden";
import { apply, newThread, runningTurn, type Thread, type Turn, type UserEntry } from "../agent-chat/events";
import type { Reply } from "./host-client";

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
  id: string; title: string; agent: AgentKind; created: number; updated: number;
  model?: string; effort?: string; asking?: string; questions?: ShortQuestion[];
  /** its mode, if not its agent's default, and the folder the person chose for it; what its agent waits to be allowed */
  mode?: string; folder?: string; approvals?: ShortApproval[];
  running?: boolean; queued?: number; last?: number;
};
export type ModelChoice = { slug: string; name: string; efforts?: string[]; isDefault?: boolean };
export type Models = { claude: { models: ModelChoice[]; efforts: string[] }; codex: { models: ModelChoice[] } };
/** A Claude model the host offers by its exact ID (chat.list's claudeModels, the default first): a Claude
 *  conversation's model is always one of their ids */
export type ClaudeModel = { id: string; label: string; line?: string };
export type LogEvent = { seq: number; t: number; method: string; params: Record<string, unknown> };
type Caller = { call(method: string, params?: unknown, ms?: number): Promise<Reply> };
/** A conversation as this browser keeps it: its thread, and the last event in it. */
export type KeptChat = { thread: Thread; last: number; turnSeq: number };
type Conv = { thread: Thread; last: number; turnSeq: number; loading: Promise<void> | null; asking?: string; again?: boolean; problem?: string; sending?: Set<string> };

const EVENTS_PAGE = 500;
/** at most this many sends without an answer are remembered in a conversation */
const PENDING_MAX = 50;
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
export const inShort = (q: { text: string; title?: string }, max = ASKED_MAX) => { const s = [...writtenOut(`${q.title ? `${q.title}: ` : ""}${q.text.trim().split("\n")[0]}`).replace(/\s+/g, " ")]; return s.length > max ? `${s.slice(0, max - 1).join("")}…` : s.join(""); };
const isEvent = (e: any): e is LogEvent => !!e && Number.isSafeInteger(e.seq) && e.seq >= 1 && typeof e.method === "string"
  && !!e.params && typeof e.params === "object" && typeof e.params.conversation === "string" && CHAT_ID_RE.test(e.params.conversation);

/** Why a call didn't give a result, in words. */
export const why = (r: Reply) => r.error?.message ?? (r.closed ? `the host's connection closed (${r.closed.reason || r.closed.code})` : r.timeout ? "the host didn't answer in time" : "no answer");

export class HostChats {
  chats: ChatSummary[] = [];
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
  /** each conversation's sends that got no answer, oldest first: the same text sent again goes with the same id */
  private pending = new Map<string, { text: string; id: string }[]>();

  constructor(private client: Caller, public on: { list?: () => void; change?: (conversation: string) => void; landed?: (conversation: string, text: string) => void } = {}) {}

  /** A notification from the host (wire it to the connection's onNotify). */
  notify(method: string, params: unknown) {
    const p = params as { chats?: unknown; event?: unknown } | null;
    if (method === "chat.list" && Array.isArray(p?.chats)) { this.chats = p.chats as ChatSummary[]; this.on.list?.(); return; }
    if (method === "chat.event" && isEvent(p?.event)) {
      const e = p.event, c = this.convs.get(e.params.conversation as string);
      if (!c) return; // (not opened here: it's fetched when it is)
      if (e.seq === c.last + 1 && !c.loading) { this.ingest(c, e); this.on.change?.(e.params.conversation as string); }
      // (one that isn't the next: what's missing is fetched first; during a catch-up, it asks again once it's done)
      else if (e.seq > c.last) { if (c.loading) c.again = true; else void this.catchUp(e.params.conversation as string); }
    }
  }

  /** The host's list, asked again. */
  async refresh(): Promise<string | null> {
    const r = await this.client.call("chat.list", {});
    if (!r.result) return why(r);
    this.chats = ((r.result as { chats?: ChatSummary[] }).chats ?? []);
    const cm = (r.result as { claudeModels?: unknown }).claudeModels;
    if (Array.isArray(cm)) this.claudeModels = cm.filter((x): x is ClaudeModel => !!x && typeof x.id === "string" && typeof x.label === "string");
    const ms = (r.result as { modes?: Record<string, unknown> }).modes;
    this.modes = ms && typeof ms === "object" ? Object.fromEntries(Object.entries(ms).filter(([a, m]) => Object.hasOwn(AGENT_NAMES, a) && isModes(m))) : {};
    const at = r.result as { home?: unknown; work?: unknown; folder?: unknown };
    this.folder = typeof at.folder === "string" || at.folder === null ? at.folder : undefined;
    this.home = typeof at.home === "string" ? at.home : "";
    this.work = typeof at.work === "string" ? at.work : at.work === null ? null : "/";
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
    await this.catchUp(conversation);
    return c.thread;
  }

  /** A conversation as this browser kept it, shown before the host has answered; the host's own events come after it. */
  seed(conversation: string, k: KeptChat): Thread {
    let c = this.convs.get(conversation);
    if (!c) this.convs.set(conversation, (c = { thread: k.thread, last: k.last, turnSeq: k.turnSeq, loading: null }));
    return c.thread;
  }
  /** The same, for a conversation already shown, still empty: into its own thread. */
  adopt(conversation: string, k: KeptChat) {
    const c = this.convs.get(conversation);
    if (!c || c.last) return;
    const mine = c.thread.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id));
    c.thread.entries = [...k.thread.entries, ...mine];
    c.thread.artifacts = k.thread.artifacts; c.thread.closed = k.thread.closed; c.thread.applied_seq = k.thread.applied_seq; c.thread.asked = k.thread.asked;
    c.last = k.last; c.turnSeq = k.turnSeq;
  }
  /** What to keep of a conversation: null while a message in it hasn't reached the host. */
  kept(conversation: string): KeptChat | null {
    const c = this.convs.get(conversation);
    return !c || c.sending?.size ? null : { thread: c.thread, last: c.last, turnSeq: c.turnSeq };
  }
  /** One is let go: it was removed on the host. */
  close(conversation: string) { this.convs.delete(conversation); this.pending.delete(conversation); }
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
   *  it was answered or dismissed meanwhile (elsewhere, or the agent took it back), and nothing was sent. */
  async answer(conversation: string, question: string, text: string, id: string): Promise<{ state: string } | { failed: string }> {
    const no = await this.unsettled(conversation);
    if (no !== null) return { failed: no };
    const r = await this.client.call("chat.answer", { conversation, question, id, text }), state = (r.result as { state?: string } | undefined)?.state;
    return state ? { state } : { failed: why(r) };
  }
  /** A question closed without an answer: the agent hears it with its next message. */
  async dismiss(conversation: string, question: string): Promise<string | null> { const r = await this.client.call("chat.dismiss", { conversation, question }); return r.result ? null : why(r); }

  /** What the conversation's agent waits to be allowed, whole, in the order asked. */
  async approvals(conversation: string): Promise<Approval[] | { failed: string }> {
    const r = await this.client.call("chat.approvals", { conversation }), l = (r.result as { approvals?: unknown } | undefined)?.approvals;
    return Array.isArray(l) ? l.filter(isApproval) : { failed: why(r) };
  }
  /** The person's answer to one; done: false when it no longer waits, and nothing was allowed. */
  async decide(conversation: string, approval: string, answer: "once" | "chat" | "no"): Promise<{ done: boolean } | { failed: string }> {
    const r = await this.client.call("chat.approve", { conversation, approval, answer });
    return r.result ? { done: (r.result as { done?: unknown }).done === true } : { failed: why(r) };
  }

  /** What the conversation's agent asked, on a host whose questions have no ids: until the person's next message. */
  asking(conversation: string): string | undefined {
    if (this.waiting(conversation).length) return undefined;
    return this.convs.get(conversation)?.asking ?? this.chats.find((x) => x.id === conversation)?.asking;
  }

  /** Everything after the last event applied (again after a dropped connection: call it for each open conversation). */
  catchUp(conversation: string): Promise<void> {
    const c = this.convs.get(conversation);
    if (!c) return Promise.resolve();
    if (c.loading) return c.loading;
    c.loading = (async () => {
      try {
        let max = EVENTS_PAGE;
        do {
          c.again = false;
          for (;;) {
            const r = await this.client.call("chat.events", { conversation, after: c.last, max });
            const res = r.result as { events?: unknown[]; last?: number } | undefined;
            if (!res) {
              // (a reply too big for the connection: smaller pages, down to one event; anything else is said)
              if (r.error?.code === INTERNAL && max > 1) { max = Math.max(1, Math.floor(max / 8)); continue; }
              c.problem = `Not all of this chat could be read: ${why(r)}`;
              break;
            }
            c.problem = undefined;
            // (the host's record is shorter than what's here: it isn't the one this was read from. Read again whole)
            if (typeof res.last === "number" && res.last < c.last) {
              c.last = 0; c.turnSeq = 0;
              c.thread.entries.splice(0, c.thread.entries.length, ...c.thread.entries.filter((x) => x.kind === "user" && c.sending?.has(x.id)));
              c.thread.artifacts.splice(0, c.thread.artifacts.length, ...c.thread.artifacts.filter((a) => !a.turn_id)); // (the files the person opened beside it stay)
              c.thread.applied_seq = 0; delete c.thread.asked;
              continue;
            }
            const events = (res.events ?? []).filter(isEvent);
            const had = c.last;
            for (const e of events) if (e.seq === c.last + 1) this.ingest(c, e);
            // (a page may be short of max when its events are big (the host keeps a page to a few MiB): ask again
            //  until the host's last is reached, or a page brings nothing new)
            if ((res.last ?? 0) <= c.last || c.last === had) break;
          }
        } while (c.again);
        // (a send from before the page was loaded again that was in the kept copy already)
        for (const p of [...(this.pending.get(conversation) ?? [])]) if (!c.sending?.has(p.id) && c.thread.entries.some((x) => x.kind === "user" && x.id === p.id)) { this.answered(conversation, p.id); this.on.landed?.(conversation, p.text); }
      } finally { c.loading = null; }
      this.on.change?.(conversation);
    })();
    return c.loading;
  }

  /** After the connection comes back: the list, and each open conversation's events since. */
  async resume() { await this.refresh(); await Promise.all([...this.convs.keys()].map((k) => this.catchUp(k))); }

  /** A new conversation. `key`: the same one again gives the one it made, when the answer was lost on the way. */
  async create(agent: AgentKind, title = "", key?: string): Promise<{ id: string; agent: AgentKind; title: string } | { failed: string }> {
    const r = await this.client.call("chat.create", { agent, title, ...(key ? { key } : {}) });
    const c = (r.result as { conversation?: { id?: string; agent?: AgentKind; title?: string } } | undefined)?.conversation;
    if (!c?.id) return { failed: why(r) };
    await this.refresh();
    return { id: c.id, agent: c.agent ?? agent, title: c.title ?? title };
  }

  /** Send the person's message: it starts a turn, is steered into the running one (steer, when the agent takes it),
   *  or waits for the next. `id`: the message's own id, to send the same message again harmlessly. */
  async send(conversation: string, text: string, o: { steer?: boolean; id?: string } = {}): Promise<{ state: string; id: string } | { failed: string; id: string }> {
    const id = o.id ?? this.idFor(conversation, text), no = await this.unsettled(conversation);
    if (no !== null) return { failed: no, id };
    // (shown at once; its own event from the host then says where it goes)
    const c = this.convs.get(conversation), known = c?.thread.entries.some((x) => x.kind === "user" && x.id === id);
    if (c && !known) {
      c.thread.entries.push({ kind: "user", id, text, mode: o.steer && runningTurn(c.thread) ? "steer" : "sent", time: Date.now() });
      (c.sending ??= new Set()).add(id);
      this.on.change?.(conversation);
    }
    const r = await this.client.call("chat.send", { conversation, id, text, ...(o.steer ? { steer: true } : {}) });
    const state = (r.result as { state?: string } | undefined)?.state;
    if (state) { this.answered(conversation, id); return { state, id }; }
    // (its event came, though its answer didn't: the host has it)
    if (c && !known && !c.sending?.has(id) && c.thread.entries.some((x) => x.kind === "user" && x.id === id)) { this.answered(conversation, id); return { state: "sent", id }; }
    this.unanswered(conversation, text, id);
    // (not taken, as far as this knows: no longer shown as sent. If the host has it after all, its event brings it back)
    if (c?.sending?.delete(id)) { c.thread.entries = c.thread.entries.filter((x) => !(x.kind === "user" && x.id === id)); this.on.change?.(conversation); }
    return { failed: why(r), id };
  }

  /** The id a message goes with: that of the same text's send that got no answer (if the host took that one, it says
   *  "duplicate"), else a new one. */
  idFor(conversation: string, text: string): string { return this.pending.get(conversation)?.find((x) => x.text === text)?.id ?? newId(); }
  /** A send whose answer never came (also one from before the page was loaded again): known by its id when it turns out
   *  that the host has it. */
  unanswered(conversation: string, text: string, id: string) {
    const l = this.pending.get(conversation) ?? [];
    if (l.some((x) => x.id === id)) return;
    this.pending.set(conversation, [...l, { text, id }].slice(-PENDING_MAX));
  }
  /** Whether a send in it got no answer: what the host says next may be that it has it. */
  waitsForAnswer(conversation: string): boolean { return this.pending.has(conversation); }
  /** The sends that got no answer, for the page to keep as it goes. */
  unansweredAll(): { conversation: string; id: string; text: string }[] { return [...this.pending].flatMap(([conversation, l]) => l.map((x) => ({ conversation, ...x }))); }
  private answered(conversation: string, id: string): { text: string } | undefined {
    const l = this.pending.get(conversation), p = l?.find((x) => x.id === id);
    if (p) { const rest = l!.filter((x) => x !== p); if (rest.length) this.pending.set(conversation, rest); else this.pending.delete(conversation); }
    return p;
  }

  async interrupt(conversation: string): Promise<string | null> { const r = await this.client.call("chat.interrupt", { conversation }); return r.result ? null : why(r); }

  /** What a conversation's agent may do is being changed: nothing is sent there till `kept` says it is (null), and one
   *  message is given back when it isn't, `said` or not: it would run under what the person had just changed. */
  changing(conversation: string, kept: Promise<{ no: string | null; said: boolean }>) {
    this.choosing.set(conversation, kept);
    const over = () => { if (this.choosing.get(conversation) === kept) this.choosing.delete(conversation); };
    void kept.then((r) => { over(); if (r.no === null || r.said) this.unkept.delete(conversation); else this.unkept.set(conversation, r.no); }, over);
  }
  /** Is such a change on its way? (its end) */
  changes(conversation: string): Promise<unknown> | undefined { return this.choosing.get(conversation); }
  /** null once nothing is: else why a message isn't to go now, said once. */
  async unsettled(conversation: string): Promise<string | null> {
    let no: string | null = null;
    for (let p; (p = this.choosing.get(conversation)); ) no = (await p.then((r) => r.no, (e) => String(e?.message ?? e))) ?? no;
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

  /** `from`: the mode the person changed it from: not changed if it's another by now. `folder`: "" the usual one. */
  async set(conversation: string, change: { title?: string; model?: string; effort?: string; mode?: string; from?: string; folder?: string; agent?: AgentKind }): Promise<string | null> {
    const r = await this.client.call("chat.set", { conversation, ...change });
    if (!r.result) { if (change.from !== undefined) await this.refresh(); return why(r); }
    // (as the host has it now, though the list doesn't come)
    const now = (r.result as { conversation?: ChatSummary }).conversation;
    if (now) this.chats = this.chats.map((c) => (c.id === conversation ? { ...c, agent: now.agent ?? c.agent, model: now.model, effort: now.effort, mode: now.mode, folder: now.folder } : c));
    await this.refresh();
    // (a host from before modes takes no notice of one: never taken for done)
    if (change.mode !== undefined && ((r.result as { conversation?: { mode?: unknown } }).conversation?.mode ?? "") !== change.mode) return "this host is too old for that: update it first";
    return null;
  }

  async remove(conversation: string): Promise<string | null> {
    const r = await this.client.call("chat.remove", { conversation });
    if (!r.result) return why(r);
    this.convs.delete(conversation);
    await this.refresh();
    return null;
  }

  async models(): Promise<Models | null> { const r = await this.client.call("chat.models", {}); return (r.result as Models | undefined) ?? null; }

  // ---- one event into the conversation's thread
  private ingest(c: Conv, e: LogEvent) {
    c.last = e.seq;
    const t = c.thread, p = e.params;
    const user = (id: unknown) => t.entries.find((x): x is UserEntry => x.kind === "user" && x.id === id);
    switch (e.method) {
      case "chat.message": {
        if (p.author !== "person" || typeof p.id !== "string" || typeof p.text !== "string") break;
        // (a steer with no turn running started one: it's an ordinary message; one into a running turn waits for the
        //  agent's receipt)
        // (one this browser showed as it was sent: now in its place)
        // (one whose answer was lost, and is here after all: the same words said again are a message of their own)
        if (this.answered(t.id, p.id)) this.on.landed?.(t.id, p.text);
        if (c.sending?.delete(p.id)) t.entries = t.entries.filter((x) => !(x.kind === "user" && x.id === p.id));
        const steer = p.steer === true && !!runningTurn(t);
        const entry: UserEntry = { kind: "user", id: p.id, text: p.text, mode: steer ? "steer" : "sent", time: e.t };
        if (steer) entry.receipt = "steering";
        if (typeof p.answers === "string" && QUESTION_ID_RE.test(p.answers)) entry.answers = t.asked?.[p.answers]?.text ?? p.answers;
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
        const u = user(p.id);
        if (!u) break;
        if (p.state === "delivered") {
          u.mode = "steer"; u.receipt = "delivered"; delete u.settled;
          // (it went into the running turn: shown there, where it went in, before what the agent says after it)
          const turn = runningTurn(t);
          if (turn && !turn.parts.some((x) => x.kind === "steer" && x.id === u.id)) turn.parts.push({ kind: "steer", id: u.id });
        } else if (p.state === "queued") {
          if (u.mode === "steer") { u.receipt = "queued"; if (typeof p.reason === "string") u.receipt_reason = p.reason; }
          else u.mode = "queued";
        } else if (p.state === "dropped") dropped(u); // (Stop dropped it before it ran: the host says which, each one)
        break;
      }
      // (dismissed, or taken back: one asked without an id is no longer open either)
      case "chat.dismiss": c.asking = undefined; break;
      case "chat.ask":
        if (typeof p.text !== "string") break;
        // (a question with an id stays open until the host's list says it isn't; here, only what was asked and where)
        if (typeof p.id === "string" && QUESTION_ID_RE.test(p.id)) (t.asked ??= {})[p.id] = { text: inShort({ text: p.text, ...(typeof p.title === "string" ? { title: p.title } : {}) }), ...(typeof p.turn_id === "string" ? { turn: p.turn_id } : {}) };
        else c.asking = p.text;
        break;
      case "turn.event": {
        const ev = p.event as Record<string, unknown> | undefined;
        if (!ev || typeof ev.type !== "string" || typeof p.turn_id !== "string") break;
        if (ev.type === "turn_started") {
          // (a turn the host never finished (it stopped while the turn ran) isn't running any more)
          for (const x of t.entries) if (x.kind === "turn" && !x.outcome && x.turn_id !== p.turn_id) unfinished(x, e.t);
          // (what waited for this turn runs in it: messages queued behind the last one, and steers it queued)
          for (const x of t.entries) if (x.kind === "user" && (x.mode === "queued" || (x.mode === "steer" && x.receipt === "queued"))) { x.mode = "sent"; delete x.receipt; delete x.receipt_reason; }
        }
        c.turnSeq += 1;
        apply(t, { ...ev, seq: c.turnSeq, turn_id: p.turn_id } as Parameters<typeof apply>[1], e.t);
        const turn = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id);
        // (each turn names the agent the host logged with it; a log from before that, the conversation's own)
        if (turn && !turn.agent) {
          const kind = (typeof p.agent === "string" ? p.agent : this.chats.find((x) => x.id === t.id)?.agent) as AgentKind | undefined;
          turn.agent = (kind && AGENT_NAMES[kind]) || "the host's agent";
        }
        if (ev.type === "turn_finished") {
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

/** A message that waited and was dropped (its turn was stopped): shown as not sent. */
function dropped(u: UserEntry) {
  if (u.mode === "steer") { u.receipt = "rejected"; delete u.receipt_reason; }
  else u.mode = "note";
}
/** A turn the host's log never finished: ended, with why. */
function unfinished(turn: Turn, time: number) {
  turn.outcome = "error"; turn.state = "error"; turn.finished = time;
  turn.error ??= { code: "unfinished", message: "This turn didn't finish: the host stopped while it ran." };
  for (const tool of Object.values(turn.tools)) if (tool.status === "running") tool.status = "unknown";
}
