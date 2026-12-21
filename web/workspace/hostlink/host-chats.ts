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
//   message queued behind a turn that was stopped is shown as not sent; a steer that ran as its own turn, or whose turn
//   ended, is settled; each turn names its agent; a turn the host never finished (it stopped while the turn ran) ends
//   when the next one starts.
// - Nothing here touches the page: it calls `on.list` and `on.change(conversation)` and the page draws.
import { apply, newThread, runningTurn, type Thread, type Turn, type UserEntry } from "../agent-chat/events";
import type { Reply } from "./host-client";

export type AgentKind = "claude" | "codex";
export type ChatSummary = {
  id: string; title: string; agent: AgentKind; created: number; updated: number;
  model?: string; effort?: string; asking?: string;
  running?: boolean; queued?: number; last?: number;
};
export type ModelChoice = { slug: string; name: string; efforts?: string[]; isDefault?: boolean };
export type Models = { claude: { models: ModelChoice[]; efforts: string[] }; codex: { models: ModelChoice[] } };
export type LogEvent = { seq: number; t: number; method: string; params: Record<string, unknown> };
type Caller = { call(method: string, params?: unknown, ms?: number): Promise<Reply> };
type Conv = { thread: Thread; last: number; turnSeq: number; loading: Promise<void> | null; asking?: string; again?: boolean; problem?: string };

const EVENTS_PAGE = 500;
/** the agents' names, as a turn says who ran it */
export const AGENT_NAMES: Record<AgentKind, string> = { claude: "Claude Code", codex: "Codex" };
/** the host's code for a reply too big for the connection (a page of events: asked again in smaller pages) */
const INTERNAL = -32603;
const CHAT_ID_RE = /^[a-z2-7]{16}$/;
const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const isEvent = (e: any): e is LogEvent => !!e && Number.isSafeInteger(e.seq) && e.seq >= 1 && typeof e.method === "string"
  && !!e.params && typeof e.params === "object" && typeof e.params.conversation === "string" && CHAT_ID_RE.test(e.params.conversation);

/** Why a call didn't give a result, in words. */
export const why = (r: Reply) => r.error?.message ?? (r.closed ? `the host's connection closed (${r.closed.reason || r.closed.code})` : r.timeout ? "the host didn't answer in time" : "no answer");

export class HostChats {
  chats: ChatSummary[] = [];
  private convs = new Map<string, Conv>();
  /** each conversation's last send that didn't get an answer: the same text sent again goes with the same id */
  private pending = new Map<string, { text: string; id: string }>();

  constructor(private client: Caller, public on: { list?: () => void; change?: (conversation: string) => void } = {}) {}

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

  thread(conversation: string): Thread | undefined { return this.convs.get(conversation)?.thread; }
  /** Why the conversation's history couldn't all be read, if it couldn't. */
  problem(conversation: string): string | undefined { return this.convs.get(conversation)?.problem; }
  /** What the conversation's agent asked the person (ask_person), until the person's next message. */
  asking(conversation: string): string | undefined {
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
            const events = (res.events ?? []).filter(isEvent);
            const had = c.last;
            for (const e of events) if (e.seq === c.last + 1) this.ingest(c, e);
            // (a page may be short of max when its events are big (the host keeps a page to a few MiB): ask again
            //  until the host's last is reached, or a page brings nothing new)
            if ((res.last ?? 0) <= c.last || c.last === had) break;
          }
        } while (c.again);
      } finally { c.loading = null; }
      this.on.change?.(conversation);
    })();
    return c.loading;
  }

  /** After the connection comes back: the list, and each open conversation's events since. */
  async resume() { await this.refresh(); await Promise.all([...this.convs.keys()].map((k) => this.catchUp(k))); }

  async create(agent: AgentKind, title = ""): Promise<{ id: string } | { failed: string }> {
    const r = await this.client.call("chat.create", { agent, title });
    const id = (r.result as { conversation?: { id?: string } } | undefined)?.conversation?.id;
    if (!id) return { failed: why(r) };
    await this.refresh();
    return { id };
  }

  /** Send the person's message: it starts a turn, is steered into the running one (steer, when the agent takes it),
   *  or waits for the next. `id`: the message's own id, to send the same message again harmlessly. */
  async send(conversation: string, text: string, o: { steer?: boolean; id?: string } = {}): Promise<{ state: string; id: string } | { failed: string; id: string }> {
    // (the same text as a send that got no answer goes again with its id: if the host took it, it says "duplicate")
    const p = this.pending.get(conversation);
    const id = o.id ?? (p && p.text === text ? p.id : newId());
    const r = await this.client.call("chat.send", { conversation, id, text, ...(o.steer ? { steer: true } : {}) });
    const state = (r.result as { state?: string } | undefined)?.state;
    if (state) { this.pending.delete(conversation); return { state, id }; }
    this.pending.set(conversation, { text, id });
    return { failed: why(r), id };
  }

  async interrupt(conversation: string): Promise<string | null> { const r = await this.client.call("chat.interrupt", { conversation }); return r.result ? null : why(r); }

  async set(conversation: string, change: { title?: string; model?: string; effort?: string; agent?: AgentKind }): Promise<string | null> {
    const r = await this.client.call("chat.set", { conversation, ...change });
    if (!r.result) return why(r);
    await this.refresh();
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
        const steer = p.steer === true && !!runningTurn(t);
        const entry: UserEntry = { kind: "user", id: p.id, text: p.text, mode: steer ? "steer" : "sent", time: e.t };
        if (steer) entry.receipt = "steering";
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
        } else if (p.state === "dropped") dropped(u);
        break;
      }
      case "chat.ask":
        if (typeof p.text === "string") c.asking = p.text;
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
        // (each turn names its agent: the one the host says, else the conversation's own)
        if (turn && !turn.agent) {
          const kind = (typeof p.agent === "string" ? p.agent : this.chats.find((x) => x.id === t.id)?.agent) as AgentKind | undefined;
          turn.agent = (kind && AGENT_NAMES[kind]) || "the host's agent";
        }
        if (ev.type === "turn_finished") {
          for (const x of t.entries) {
            if (x.kind !== "user") continue;
            // (a steer still without its receipt when the turn ended is no longer said to be on its way)
            if (x.mode === "steer" && (!x.receipt || x.receipt === "steering")) x.settled = true;
            // (stopping a turn drops what waited for it: not sent)
            if (turn?.outcome === "interrupted" && (x.mode === "queued" || (x.mode === "steer" && x.receipt === "queued"))) dropped(x);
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
