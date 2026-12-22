// The agents chat's conversation, apart from any page that draws it (the Agents page, and the chat panel to come): the
// threads, the person's messages and their queue, the paired agent's turns and permission cards, and a scripted turn
// where the page offers one. Drawing, persistence and the page's words are the host's, passed in.
import { apply, awayTurn, newThread, runningTurn, type Draft, type Gap, type Thread, type Turn, type TurnEvent, type UserEntry } from "./events";
import type { AgentPairing } from "../agent-pair";
import { PermissionCards } from "../agent-cards";
import { digestGate, DIGEST_CHARGE } from "../agent-relay";

export interface Saved {
  threads: Thread[];
  current: string;
}

/** A turn the page runs itself (the Agents page's scripted demo). */
export interface LocalTurn {
  interrupt(): void;
  answer(id: string, approve: boolean): void;
  done: Promise<void>;
  /** a real local agent's (the /linux/ prototype's agent in browser): the person's message into the running turn,
   *  without interrupting it; false when it can't take it now (then it is queued) */
  steer?(text: string): boolean;
}

export interface SessionHost {
  /** the kept threads, or null for a first visit (or a format this can't read) */
  load(): Saved | null;
  /** keep them (the session calls it after every change; the host may debounce) */
  store(s: Saved): void;
  /** the page's pairing with an agent, if any */
  pairing(): AgentPairing | null;
  /** a scripted turn for a prompt, where the page has one */
  demo?(prompt: string, emit: (d: Draft) => void, chat?: string): LocalTurn;
  /** the name of a real agent that answers the local turns (the /linux/ prototype's Claude in browser), else the demo */
  /** the in-browser agent of a chat (by its id), or null: none, or not this page's prototype */
  localAgent?(threadId: string): string | null;
  /** whether a thread may still be answered by the scripted turn (never once a real agent was in it) */
  mayDemo(t: Thread): boolean;
  /** an event was applied to a thread (the page draws it, opens an artifact, ...); `replayed`: it came from the agent's
   *  log after a reconnect, not live (the page records it but doesn't move the pane for it) */
  emitted(thread: Thread, d: Draft, replayed?: boolean): void;
  /** what the composer shows changed (running, queued); `all`: the thread and its list too */
  changed(all: boolean): void;
  /** a message didn't go to the agent: its queue is full, it's over the connection's limit, or the agent is gone */
  notSent(why: "full" | "over" | "disconnected"): void;
}

const id = () => Math.random().toString(36).slice(2, 10);
/** Live messages kept back for one thread while its log is asked for, at most; how long they wait for it (ms); how long
 *  before what a full queue refused is tried again (ms); and how many logs are asked for at once (over a runner the
 *  send queue holds 64 messages, the person's among them). */
export const HELD_MAX = 1000, HELD_MS = 30_000, AGAIN_MS = 1000, ASKS = 32;
interface Live { method: string; params: unknown; seq: number }
/** A thread's wait for its log: over which pairing and from which run of the agent; whether it is still in line to be
 *  asked for, asked, or was refused (then what comes live isn't kept back); what came live meanwhile; and whether the
 *  thread's queue was to go on. */
interface Held {
  pairing: AgentPairing;
  instance: string;
  ask: "line" | "asked" | "refused";
  items: Live[];
  timer?: ReturnType<typeof setTimeout>;
  /** its ask has gone: the time runs from then, and a later ask for the rest doesn't start it again */
  gone?: true;
  due: boolean;
}
/** One of the agent's log numbers: a positive safe integer. */
const seqOk = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
/** A chat.rejected as a receipt: "rejected", with why as one of the agent's codes this page words (busy: too many
 *  messages waiting; anything else: the turn ended), never its message text. */
const rejection = (params: unknown) => {
  const q = (params && typeof params === "object" ? params : {}) as { reason?: { code?: unknown } };
  return { ...q, state: "rejected", reason: q.reason?.code === "busy" ? "busy" : "cancelled" };
};
/** What an artifact's or a card's event is about, as a key (a card is its turn's); undefined for any other event. */
const itemOf = (turn: unknown, ev: { type?: unknown; id?: unknown } | undefined) =>
  typeof ev?.id !== "string" ? undefined : ev.type === "artifact" ? JSON.stringify([ev.id]) : ev.type === "attention" ? JSON.stringify([ev.id, turn]) : undefined;
const receiptOk = (v: unknown): v is NonNullable<UserEntry["receipt"]> => v === "steering" || v === "delivered" || v === "queued";

export class ChatSession {
  readonly state: Saved;
  /** queued messages, by thread (changed by setQueue alone, which keeps their order with the thread) */
  readonly queues = new Map<string, UserEntry[]>();
  /** the paired agent's permission cards (agent-cards.ts): kept as admitted, answered once, Allow with its digest */
  readonly cards: PermissionCards;
  private readonly local = new Map<string, { turn: LocalTurn; turn_id: string }>(); // scripted turns, by thread
  private readonly liveRunning = new Set<string>(); // threads with a turn of the paired agent running
  // (threads whose log (chat.resume) isn't in whole yet. What comes live for one meanwhile waits for
  //  the log's earlier messages, which would otherwise be skipped (the numbers are one counter's for all the agent's
  //  conversations, so a gap in a thread's says nothing), and its queue doesn't go on: the log may say that a message
  //  in it was taken already)
  private readonly held = new Map<string, Held>();
  private readonly again = new Set<string>(); // (threads with a refused message to try again)
  private askAgain: ReturnType<typeof setTimeout> | undefined;
  private readonly restored = new Set<string>(); // (messages waiting since before this page: another may have sent them)

  constructor(private readonly host: SessionHost) {
    const kept = host.load();
    if (kept && Array.isArray(kept.threads) && kept.threads.length > 0) this.state = kept;
    else {
      const t = newThread(id(), "New chat");
      this.state = { threads: [t], current: t.id };
    }
    // (the messages that were waiting when the page closed wait again, in the same order)
    for (const t of this.state.threads) {
      if (!Array.isArray(t.queue)) continue;
      const users = t.entries.filter((e): e is UserEntry => e.kind === "user");
      this.setQueue(t, t.queue.flatMap((q) => users.find((e) => e.id === q) ?? []));
      for (const q of t.queue ?? []) this.restored.add(q);
    }
    // (the chat is where a web card's "for this turn" is offered: its pairing says egress.turn, egressTurn below)
    this.cards = new PermissionCards({ current: () => host.pairing(), gate: digestGate, charge: DIGEST_CHARGE, egressTurn: true });
  }

  /** A turn that was running when the page closed (the host calls this once it can draw): an agent's turn in a thread
   *  whose agent keeps a log (chat.resume) is away until the page is paired again and the log says how it went; any
   *  other ends interrupted, as it can't go on. */
  endInterrupted() {
    for (const t of this.state.threads) {
      const r = runningTurn(t);
      if (!r) continue;
      if (r.agent && t.agent_instance) this.setAway(t, r);
      else this.emit(t, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    }
  }

  private setAway(t: Thread, r: Turn) {
    r.away = true;
    this.save();
    this.host.changed(true);
  }

  /** The thread's away turn, if its agent can't say how it went (another run of the agent, or one without a log):
   *  it ends interrupted here, and the thread's queue goes on. */
  endAway(t: Thread) {
    const r = awayTurn(t);
    if (!r) return;
    this.emit(t, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    this.next(t);
  }

  /** The pairing is granted: ask the agent for what each of its threads missed, from the last number the page has, some
   *  at a time (an agent without a log: the away turns end interrupted). */
  resume() {
    const pairing = this.host.pairing();
    if (!pairing || !this.live()) return;
    this.dropHeld();
    for (const t of this.state.threads) {
      if (!this.marked(t)) continue;
      if (this.resumable()) this.hold(t, pairing);
      else { this.endAway(t); this.goOn(t); }
    }
    this.askNext();
  }

  /** Ask for the logs next in line, the chat shown first, then those with a turn or a message waiting. An ask that can't
   *  go now is tried again; till then the chats in line show what comes live at once, and only their queues wait. */
  private askNext() {
    const pairing = this.host.pairing();
    if (!pairing || !this.resumable()) return;
    const all = this.state.threads.flatMap((t) => { const h = this.heldOf(t); return h ? [{ t, h }] : []; });
    let asked = all.filter((x) => x.h.ask === "asked").length;
    const rank = (t: Thread) => (t.id === this.state.current ? 0 : this.isAway(t) || this.waiting(t).length ? 1 : 2);
    const line = all.filter((x) => x.h.ask !== "asked").sort((a, b) => rank(a.t) - rank(b.t));
    for (const { t, h } of line) {
      if (asked >= ASKS) return;
      // (from before anything applied without the log)
      if (pairing.notifyWhy("chat.resume", { conversation: t.id, after: t.agent_gap?.after ?? t.agent_seq ?? 0, ...(t.agent_instance ? { instance: t.agent_instance } : {}) }) !== "ok") {
        for (const x of line) if (x.h.ask === "line") this.open(x.t, x.h);
        return this.askLater();
      }
      asked++;
      h.ask = "asked";
      // (its time from the first ask that went, not from joining the line: so a message kept back in line and then for
      //  the answer waits less than twice HELD_MS)
      if (!h.gone) { clearTimeout(h.timer); h.timer = undefined; h.gone = true; }
      h.timer ??= setTimeout(() => this.late(t), HELD_MS);
    }
  }
  private askLater() {
    this.askAgain ??= setTimeout(() => { this.askAgain = undefined; this.askNext(); }, AGAIN_MS);
  }
  /** The thread's wait for its log: the one it has (its time goes on), else a new one, in line. */
  private hold(t: Thread, pairing: AgentPairing): Held {
    let h = this.held.get(t.id);
    if (h?.pairing !== pairing) h = undefined;
    if (!h) {
      this.endHold(t);
      this.held.set(t.id, (h = { pairing, instance: this.resumable()!, ask: "line", items: [], timer: setTimeout(() => this.late(t), HELD_MS), due: false }));
    }
    return h;
  }
  /** The thread's wait, if it has one over this pairing. The agent may start again behind a runner's connection: what
   *  came from its earlier run is dropped, and the log asked for anew. */
  private heldOf(t: Thread): Held | undefined {
    const h = this.held.get(t.id), instance = this.resumable();
    if (!h || h.pairing !== this.host.pairing() || !instance) return undefined;
    if (h.instance !== instance) {
      h.instance = instance;
      h.items = [];
      if (h.ask === "asked") h.ask = "line";
      this.askLater();
    }
    return h;
  }
  private endHold(t: Thread): Held | undefined {
    const h = this.held.get(t.id);
    if (h) clearTimeout(h.timer);
    this.held.delete(t.id);
    return h;
  }
  /** HELD_MS on (in line, or since the ask went): an answer that hasn't come is no longer waited for; an ask that couldn't go yet still is, by the queue. */
  private late(t: Thread) {
    const h = this.held.get(t.id);
    if (h?.ask === "asked") this.release(t);
    else if (h) this.open(t, h);
  }
  /** What comes live is no longer kept back, and what was is applied; the thread's queue still waits for the log. */
  private open(t: Thread, h: Held) {
    clearTimeout(h.timer);
    h.timer = undefined;
    h.ask = "refused";
    for (const x of h.items.splice(0)) this.beforeLog(t, x);
  }
  /** A live message applied before the log's earlier ones: noted, so the log is still asked for from before it. */
  private beforeLog(t: Thread, x: Live) {
    const instance = this.resumable()!;
    if (t.agent_instance !== instance) this.newRun(t, instance);
    if (x.seq <= (t.agent_seq ?? 0)) return;
    const gap = (t.agent_gap ??= { after: t.agent_seq ?? 0, turns: [] });
    const id = (x.params as { turn_id?: unknown }).turn_id, shown = () => typeof id === "string" && t.entries.some((e) => e.kind === "turn" && e.turn_id === id);
    const had = shown();
    this.onLive(x.method, x.params);
    if (shown()) {
      const turn = gap.turns.find((g) => g.id === id);
      if (turn) turn.last = x.seq;
      else gap.turns.push({ id: id as string, last: x.seq, ...(had ? {} : { from: x.seq }) });
    }
    // (only what it did change: a card settled here though never shown isn't in yet)
    const ev = (x.params as { event?: { type?: unknown; id?: unknown; state?: unknown; body?: unknown } }).event, key = itemOf(id, ev);
    const turn = t.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === id);
    if (key !== undefined && (ev!.type === "artifact" ? t.artifacts.some((a) => a.id === ev!.id && a.body === ev!.body) : turn && Object.hasOwn(turn.attention, ev!.id as string) && turn.attention[ev!.id as string].state === ev!.state)) {
      const items = (gap.items ??= []), item = items.find((i) => i.key === key);
      if (item) item.last = x.seq;
      else items.push({ key, last: x.seq });
    }
    this.save();
  }
  /** The log isn't coming (not as it should be, or not in time): what waited is applied as it came. What it would have
   *  said of the queue isn't known either: a message waiting since before this page is left to the person. */
  private release(t: Thread) {
    const h = this.heldOf(t);
    this.endHold(t);
    if (!h) return;
    // (first: a turn's end among what waited moves the queue on)
    this.unsure(t);
    for (const x of h.items) this.onLive(x.method, x.params);
    delete t.agent_gap;
    if (h.due) this.goOn(t);
    this.save();
    this.host.changed(true);
    this.askNext();
  }
  /** The pairing the logs were asked over is gone: so is what came over it (the next one's log has it). */
  private dropHeld() {
    for (const h of this.held.values()) clearTimeout(h.timer);
    this.held.clear();
    clearTimeout(this.askAgain);
    this.askAgain = undefined;
  }
  /** Whether the thread is still one of the chats (the person may have deleted it meanwhile). */
  private has(t: Thread): boolean {
    return this.state.threads.includes(t);
  }

  current(): Thread {
    return this.state.threads.find((t) => t.id === this.state.current) ?? this.state.threads[0];
  }
  /** a new, empty chat, made current */
  newThread(): Thread {
    const t = newThread(id(), "New chat");
    this.state.threads.push(t);
    this.state.current = t.id;
    this.save();
    return t;
  }
  select(threadId: string) {
    this.state.current = threadId;
    this.save();
  }
  save() {
    this.host.store(this.state);
  }

  live(): boolean {
    return this.host.pairing()?.state === "granted";
  }
  isRunning(t: Thread): boolean {
    return this.local.has(t.id) || this.liveRunning.has(t.id);
  }
  /** Whether the thread's last turn is away: its agent isn't connected; there is no one to stop. */
  isAway(t: Thread): boolean {
    return !!awayTurn(t);
  }
  /** the no-demo marker: a real agent was in this chat. It holds no credential; it is kept with the chats */
  marked(t: Thread): boolean {
    return !!(t as Thread & { agent?: boolean }).agent;
  }
  mark(t: Thread) {
    if (this.marked(t)) return;
    (t as Thread & { agent?: boolean }).agent = true;
    this.save();
  }
  /** not connected, in a chat the demo may not answer: Send is inert (a note still posts) */
  inert(t: Thread): boolean {
    return !this.live() && !this.host.mayDemo(t);
  }
  /** whether a message may be taken now: connected (or a demo chat), or the chat's last turn is away, when the message
   *  waits in the queue for that turn's end, which the agent's log says once the page is connected again */
  canSend(t: Thread): boolean {
    return !this.inert(t) || this.isAway(t);
  }

  /** An event, applied to its thread and kept. */
  emit(thread: Thread, turn_id: string, d: Draft, replayed = false) {
    const e = { ...d, seq: thread.applied_seq + 1, turn_id } as TurnEvent;
    apply(thread, e);
    // (a turn ended: a steer still waiting for its receipt is no longer said to be on its way)
    if (d.type === "turn_finished") for (const x of thread.entries) if (x.kind === "user" && x.mode === "steer" && x.receipt !== "delivered" && x.receipt !== "rejected" && x.receipt !== "queued") x.settled = true;
    this.host.emitted(thread, d, replayed);
    this.save();
  }

  /** A steer delivered: marked in the running turn's parts, where it went in, so the turn shows it in its place. */
  private steeredInto(thread: Thread, entry: UserEntry) {
    const turn = [...thread.entries].reverse().find((e): e is Turn => e.kind === "turn");
    if (turn && !turn.outcome && !turn.parts.some((p) => p.kind === "steer" && p.id === entry.id)) turn.parts.push({ kind: "steer", id: entry.id });
  }

  /** Whether a message to this thread now can steer its running turn: the turn is the paired agent's, running, and
   *  that agent said it takes steers (chat.steer). */
  canSteer(thread: Thread): boolean {
    // (a local agent's running turn that takes steers: the /linux/ prototype's agent in browser)
    if (this.local.get(thread.id)?.turn.steer) return true;
    return this.live() && this.liveRunning.has(thread.id) && !this.isAway(thread) && !!this.host.pairing()?.hello?.features?.includes("chat.steer");
  }

  /** The person's message in the current thread: false when it can't be taken (the draft stays). */
  submit(text: string, mode: UserEntry["mode"]): boolean {
    text = text.trim();
    if (!text) return false;
    const thread = this.current();
    if (mode !== "note" && !this.canSend(thread)) return false;
    const busy = this.isRunning(thread);
    // (a turn away: no one to interrupt, so a message waits for its end, which the agent's log says once connected)
    const away = !busy && this.isAway(thread);
    if (away && mode === "sent") mode = "queued";
    // (a steer only where it can go into the running turn now; otherwise as Queue would be, or a send with no turn)
    if (mode === "steer" && !this.canSteer(thread)) mode = busy || away ? "queued" : "sent";
    if (mode === "queued" && !busy && !away) mode = "sent";
    const entry: UserEntry = { kind: "user", id: id(), text, mode, time: Date.now() };
    // (bound now, for its chat: a queued message keeps this agent even if the person switches chats before it goes out)
    if (mode !== "note") { const a = this.host.localAgent?.(thread.id); if (a) entry.agent = a; }
    thread.entries.push(entry);
    if (thread.title === "New chat") thread.title = text.split("\n")[0].slice(0, 48);
    const localSteer = mode === "steer" ? this.local.get(thread.id)?.turn.steer : undefined;
    if (localSteer) {
      // (into the local agent's running turn, never interrupting it; if it can't take it now, it runs next)
      if (localSteer(entry.text)) { entry.receipt = "delivered"; this.steeredInto(thread, entry); }
      else { entry.mode = "queued"; this.setQueue(thread, [...this.waiting(thread), entry]); }
    } else if (mode === "steer") {
      // (into the running turn, never interrupting it: the agent's receipts say what became of it)
      const sent = this.host.pairing()?.notifyWhy("chat.message", { conversation: thread.id, id: entry.id, author: "person", text: entry.text, steer: true });
      if (sent !== "ok") {
        thread.entries.pop();
        this.host.notSent(this.host.pairing()?.link && sent === "full" ? "full" : this.host.pairing()?.link && sent === "over" ? "over" : "disconnected");
        return false;
      }
    } else if (mode === "queued") {
      this.setQueue(thread, [...this.waiting(thread), entry]);
    } else if (mode === "sent" && busy) {
      // Sending while a turn runs interrupts it, as in Claude Code; this goes first once it has stopped.
      this.setQueue(thread, [entry, ...this.waiting(thread)]);
      this.interrupt(thread);
    } else if (mode === "sent") {
      this.send(thread, entry);
    }
    this.save();
    return true;
  }

  private startLocal(thread: Thread, prompt: string, agent?: string) {
    const turn_id = `turn-${id()}`;
    // (the agent that runs it: its chat's own, as the message goes out; never the chat shown now)
    const local = this.host.localAgent?.(thread.id) ?? agent ?? null;
    const turn = this.host.demo!(prompt, (d) => {
      this.emit(thread, turn_id, d);
      // (a real agent's local turn is marked as its own, as a paired one is)
      if (local) { const t = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === turn_id); if (t && !t.agent) t.agent = local; }
    }, thread.id);
    this.local.set(thread.id, { turn, turn_id });
    this.host.changed(false);
    turn.done.then(() => {
      if (this.local.get(thread.id)?.turn === turn) this.local.delete(thread.id);
      this.next(thread);
    });
  }

  private waiting(thread: Thread): UserEntry[] {
    return this.queues.get(thread.id) ?? [];
  }
  private setQueue(thread: Thread, queue: UserEntry[]) {
    this.queues.set(thread.id, queue);
    if (queue.length) thread.queue = queue.map((e) => e.id);
    else delete thread.queue;
  }

  /** The next queued message, once a turn has ended (while the thread's log is awaited: once it is in, onReplay). */
  next(thread: Thread) {
    const h = this.held.get(thread.id);
    const [entry, ...rest] = this.waiting(thread);
    if (h) h.due = true;
    else if (entry) {
      this.setQueue(thread, rest);
      entry.mode = "sent";
      this.save();
      this.send(thread, entry, true);
    }
    this.host.changed(true);
  }
  /** The thread's queue goes on if nothing it waits for is left: connected, no turn running or away, no log awaited. */
  private goOn(thread: Thread) {
    if (this.live() && this.has(thread) && this.waiting(thread).length && !this.held.has(thread.id) && !this.isRunning(thread) && !this.isAway(thread)) this.next(thread);
  }

  /** The person sends a message the page wouldn't by itself (`unsent`): now, or after the turn that runs. */
  sendUnsent(thread: Thread, entryId: string) {
    const entry = thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === entryId && !!e.unsent);
    if (!entry) return;
    delete entry.unsent;
    this.setQueue(thread, [...this.waiting(thread), entry]);
    this.save();
    this.goOn(thread);
    this.host.changed(true);
  }
  /** The agent's log doesn't say what came after this page's last number (it no longer reaches back, or didn't come): whether a message that was waiting since before
   *  this page has gone can't be known, so it is left to the person. */
  private unsure(thread: Thread) {
    const queue = this.waiting(thread);
    for (const e of queue) if (this.restored.has(e.id)) { e.mode = "queued"; e.unsent = true; }
    this.setQueue(thread, queue.filter((e) => !e.unsent));
  }

  private send(thread: Thread, entry: UserEntry, fromQueue = false) {
    const pairing = this.host.pairing();
    if (this.live() && pairing) {
      this.mark(thread);
      // (the run it goes to, kept before that run has answered: a page opened again can tell a later run from it)
      thread.agent_instance ??= this.resumable();
      this.liveRunning.add(thread.id);
      const sent = pairing.notifyWhy("chat.message", { conversation: thread.id, id: entry.id, author: "person", text: entry.text });
      if (sent !== "ok") {
        this.liveRunning.delete(thread.id);
        // (a queued message that can't go now is still queued, first, and tried again; one over the connection's limit
        //  never can: it is said, and the queue goes on)
        if (fromQueue && sent !== "over") {
          entry.mode = "queued";
          this.setQueue(thread, [entry, ...this.waiting(thread)]);
          this.save();
          if (!this.again.has(thread.id)) {
            this.again.add(thread.id);
            setTimeout(() => { this.again.delete(thread.id); this.goOn(thread); }, AGAIN_MS);
          }
          return this.host.changed(false);
        }
        // (over a runner, each cause in its own words: a queue that's full now, or a message over the connection's limit)
        this.host.notSent(pairing.link && sent === "full" ? "full" : pairing.link && sent === "over" ? "over" : "disconnected");
        if (fromQueue) this.goOn(thread);
      }
      this.host.changed(false);
    } else if (this.host.demo && this.host.mayDemo(thread)) {
      // (it goes to this chat's agent as it is now, which runs it: if the chat switched agents while it was queued,
      //  the message and its turn are the new agent's, never the one it was queued under)
      const now = this.host.localAgent?.(thread.id);
      if (now) entry.agent = now;
      this.startLocal(thread, entry.text, entry.agent);
    } else {
      // (a chat a real agent was in never goes to the demo: the message waits, pending, until it's connected again)
      entry.mode = "queued";
      this.setQueue(thread, [entry, ...this.waiting(thread)]);
      this.save();
    }
  }

  interrupt(thread: Thread) {
    const scripted = this.local.get(thread.id);
    if (scripted) scripted.turn.interrupt();
    else if (this.liveRunning.has(thread.id)) this.host.pairing()?.notify("chat.interrupt", { conversation: thread.id });
  }

  /** A permission prompt's answer: true when the thread changed (the card now shows the answer). */
  answer(thread: Thread, attention: string, approve: boolean | "turn", turnId: string, instance: string): boolean {
    const scripted = this.local.get(thread.id);
    if (scripted) {
      scripted.turn.answer(attention, approve !== false);
      return false;
    }
    // (a card of a turn that's away, or of no turn here, answers nothing: nothing claimed, nothing sent; once the turn
    //  is back, its card can be answered)
    const turn = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === turnId && !!e.attention[attention]);
    if (!turn || turn.away) return false;
    // (claimed: the card shows the person's answer at once, both buttons gone; a second click finds it claimed)
    if (!this.cards.answer(attention, approve, thread.id, turnId, instance)) return false;
    turn.attention[attention].state = approve !== false ? "approved" : "denied";
    return true;
  }

  /** What the paired agent says: turn events for one of these threads, live or (chat.replay) from its log. `from`: the
   *  pairing it came through; one that isn't the current pairing changes nothing (a late message from a replaced
   *  one must never be read against the new one's run). */
  onAgent(method: string, params: unknown, from?: AgentPairing) {
    if (from !== undefined && from !== this.host.pairing()) return;
    if (method === "chat.replay") return this.onReplay(params);
    // (numbered, for a thread whose log is awaited: it waits for the log, unless too much does)
    const q = params as { conversation?: unknown; seq?: unknown } | null;
    const t = this.state.threads.find((t) => t.id === q?.conversation), h = t && this.heldOf(t);
    if (!h || !seqOk(q?.seq)) return this.onLive(method, params);
    const x = { method, params, seq: q.seq };
    if (h.ask !== "refused" && h.items.length >= HELD_MAX) { this.open(t, h); this.askLater(); }
    if (h.ask === "refused") this.beforeLog(t, x);
    else h.items.push(x);
  }

  /** A live message about a conversation, applied now. */
  private onLive(method: string, params: unknown) {
    if (method === "chat.receipt") return this.onReceipt(params, false);
    if (method === "chat.rejected") return this.onReceipt(rejection(params), false);
    if (method !== "turn.event") return;
    const p = params as { conversation?: unknown } | null;
    const thread = this.state.threads.find((t) => t.id === p?.conversation);
    if (!thread) return;
    // (an agent that keeps a log numbers every event, in the run its hello names: an event without a valid number is
    //  dropped; a thread last in another run starts again. An agent without a log: events as they come, unnumbered)
    const instance = this.resumable();
    if (instance) {
      if (!seqOk((params as { seq?: unknown }).seq)) return;
      if (thread.agent_instance !== instance) this.newRun(thread, instance);
      this.agentEvent(thread, params, false);
    } else {
      const { seq: _drop, ...rest } = params as Record<string, unknown>;
      this.agentEvent(thread, rest, false);
    }
  }

  /** A steer's receipt, live or replayed: it marks the person's steer with what the agent says became of it. Only a
   *  receipt for a steer this thread has, with a known state; numbered (in the run the hello names) where the agent
   *  keeps a log, once. A "queued" steer runs next on the agent's side: the page never sends it again. */
  private onReceipt(params: unknown, replayed: boolean) {
    const p = params as { conversation?: unknown; id?: unknown; state?: unknown; reason?: unknown; seq?: unknown } | null;
    const thread = this.state.threads.find((t) => t.id === p?.conversation);
    if (!thread || !p || typeof p.id !== "string" || !(receiptOk(p.state) || p.state === "rejected")) return;
    if (!replayed) {
      const instance = this.resumable();
      // (numbered where the agent keeps a log; a refusal it never logged, "busy", comes unnumbered)
      if (instance && !(p.state === "rejected" && p.seq === undefined)) {
        if (!seqOk(p.seq)) return;
        if (thread.agent_instance !== instance) this.newRun(thread, instance);
      }
    }
    if (seqOk(p.seq)) {
      if (p.seq <= (thread.agent_seq ?? 0)) return;
      thread.agent_seq = p.seq;
    }
    const entry = thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === p.id && e.mode === "steer");
    // ("delivered" and "rejected" are final: no late or repeated receipt brings a steer back)
    if (entry && entry.receipt !== "delivered" && entry.receipt !== "rejected") {
      entry.receipt = p.state;
      if (typeof p.reason === "string") entry.receipt_reason = p.reason.slice(0, 16);
      if (p.state === "delivered") this.steeredInto(thread, entry);
    }
    this.save();
    if (!replayed) this.host.changed(true);
  }

  /** The run named by the live pairing's hello, if that agent said it keeps a log (chat.resume); else undefined. */
  private resumable(): string | undefined {
    const pairing = this.host.pairing();
    if (!this.live() || !pairing?.hello?.features?.includes("chat.resume")) return undefined;
    return pairing.hello.log?.instance;
  }

  /** The thread now follows another run of the agent: what was away from the earlier one ends interrupted. */
  private newRun(thread: Thread, instance: string) {
    if (thread.agent_instance) { this.unsure(thread); this.endAway(thread); }
    thread.agent_instance = instance;
    delete thread.agent_gap;
    thread.agent_seq = 0;
  }

  /** One turn event of the agent's, live or replayed: once (by the agent's number), never reopening a finished turn. */
  private agentEvent(thread: Thread, params: unknown, replayed: boolean) {
    const p = params as { seq?: unknown; turn_id?: unknown; event?: { type?: unknown } } | null;
    if (typeof p?.turn_id !== "string" || !p.event || typeof p.event.type !== "string") return;
    if (seqOk(p.seq)) {
      if (p.seq <= (thread.agent_seq ?? 0)) return;
      thread.agent_seq = p.seq;
    }
    const known = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === p.turn_id);
    if (known?.outcome) return this.save(); // (a turn the page has as finished is never reopened)
    // (a permission card: shown as the cards make it from its admitted action, or not at all)
    const ev = p.event.type === "attention" ? this.cards.view(thread.id, p.turn_id, p.event) : p.event;
    if (!ev) return this.save();
    this.mark(thread);
    this.emit(thread, p.turn_id, ev as Draft, replayed);
    const turn = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === p.turn_id);
    if (turn && !turn.agent) turn.agent = this.host.pairing()?.hello?.agent.name ?? "agent";
    if (p.event.type === "turn_finished") {
      // (unless a later turn runs already: this end was in the log, asked for late)
      const r = runningTurn(thread);
      if (!r || r.turn_id === p.turn_id) this.liveRunning.delete(thread.id);
      this.next(thread);
    } else if (!replayed && turn && !turn.outcome) {
      // (a live event of a turn the page didn't start here, or had as away: it is running)
      if (turn.away) delete turn.away;
      this.liveRunning.add(thread.id);
    }
  }

  /** A chat.replay: what the thread missed while the page was away, in the agent's order. Checked whole before
   *  anything is applied: from the live pairing that said chat.resume, for the run its hello named; numbers positive
   *  safe integers; every entry about this thread; a message the person's. Anything else, the replay changes nothing,
   *  and what waited for it is applied as it came. */
  private onReplay(params: unknown) {
    const p = params as { conversation?: unknown; instance?: unknown; last?: unknown; events?: unknown; done?: unknown } | null;
    const thread = this.state.threads.find((t) => t.id === p?.conversation);
    const pairing = this.host.pairing();
    if (!thread || !pairing) return;
    if (!p || typeof p.instance !== "string" || p.instance !== this.resumable()) return this.release(thread);
    if (!Number.isSafeInteger(p.last) || (p.last as number) < 0 || typeof p.done !== "boolean" || !Array.isArray(p.events)) return this.release(thread);
    type Entry = { seq: number; method: string; params: Record<string, unknown> };
    const ok = (e: unknown): e is Entry => {
      const x = e as { seq?: unknown; method?: unknown; params?: unknown } | null;
      if (!x || !seqOk(x.seq) || typeof x.method !== "string" || !x.params || typeof x.params !== "object" || Array.isArray(x.params)) return false;
      const q = x.params as Record<string, unknown>;
      if (q.conversation !== thread.id) return false;
      if (x.method === "chat.message") return q.author === "person" && typeof q.id === "string" && typeof q.text === "string";
      if (x.method === "chat.receipt") return typeof q.id === "string" && receiptOk(q.state);
      if (x.method === "chat.rejected") return typeof q.id === "string";
      return true;
    };
    if (!p.events.every(ok)) return this.release(thread);
    // (`running`, step 2: the conversation's turn the agent is still running, at most one id; absent from an agent
    //  without it (the field absent), as none. Anything else, null included: the replay changes nothing)
    const running = "running" in p ? (p as { running?: unknown }).running : [];
    if (!Array.isArray(running) || running.length > 1 || !running.every((r) => typeof r === "string")) return this.release(thread);
    // (the log and what came live meanwhile, by number, each once. One in both is applied as it came live: whole, where
    //  the log keeps only a note of a big one, and with what the page does for a live one. The queue goes on after it
    //  all, so a message the log says was taken isn't sent again)
    //  (`gap`: what was applied before this log could be asked for. The log's own from before that goes in where that
    //  is still right (late))
    const h = this.hold(thread, pairing);
    const liveBefore = (n: number) => { while (h.items.length && h.items[0].seq < n) { const x = h.items.shift()!; this.onLive(x.method, x.params); } };
    if (thread.agent_instance !== p.instance) this.newRun(thread, p.instance);
    if ((p as { reset?: unknown }).reset === true) this.unsure(thread);
    const gap = thread.agent_gap, top = thread.agent_seq ?? 0;
    if (gap) thread.agent_seq = gap.after;
    for (const e of p.events as Entry[]) {
      liveBefore(e.seq);
      if (h.items[0]?.seq === e.seq) liveBefore(e.seq + 1);
      if (e.seq <= (thread.agent_seq ?? 0)) continue;
      const before = thread.entries.length;
      if (gap && this.outOfPlace(gap, e)) { /* (in already, or it has no place now) */ }
      else if (e.method === "turn.event") this.agentEvent(thread, { ...e.params, seq: e.seq }, true);
      else if (e.method === "chat.receipt") this.onReceipt({ ...e.params, seq: e.seq }, true);
      else if (e.method === "chat.rejected") this.onReceipt({ ...rejection(e.params), seq: e.seq }, true);
      else {
        const m = e.params as { id: string; text: string };
        // (a message the person sent from another tab: shown as sent; never queued again, never sent again)
        const mine = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === m.id);
        if (e.method !== "chat.message") { /* (nothing the page knows) */ }
        else if (mine) {
          // (one this page still had as waiting: the agent has it)
          delete mine.unsent;
          if (mine.mode === "queued") mine.mode = "sent";
          if (this.waiting(thread).includes(mine)) this.setQueue(thread, this.waiting(thread).filter((x) => x !== mine));
        } else {
          thread.entries.push({ kind: "user", id: m.id, text: m.text, mode: (e.params as { steer?: unknown }).steer === true ? "steer" : "sent", time: Date.now() });
        }
      }
      thread.agent_seq = Math.max(thread.agent_seq ?? 0, e.seq);
      if (gap) this.place(thread, gap, e.seq, before);
    }
    const last = p.last as number, at = thread.agent_seq ?? 0;
    if (gap) { gap.after = at; thread.agent_seq = Math.max(top, at); }
    if (at >= top) delete thread.agent_gap;
    if (p.done === true || at >= last) {
      liveBefore(Infinity);
      delete thread.agent_gap;
      // (the log has nothing more. An away turn the agent says it is still running goes back to running here (only
      //  that exact turn, already in this thread: `running` never makes or binds another, D8); any other away turn
      //  can't go on, and ends interrupted, the safety net for an agent that ended it without the page seeing)
      const away = awayTurn(thread);
      if (away && running[0] === away.turn_id) {
        delete away.away;
        this.liveRunning.add(thread.id);
        // (as an event of its own, so the page draws the turn as running again)
        this.emit(thread, away.turn_id, { type: "turn_state", state: "running" }, true);
      }
      for (const e of thread.entries) if (e.kind === "turn" && e.away && !e.outcome) this.emit(thread, e.turn_id, { type: "turn_finished", outcome: "interrupted" });
      this.endHold(thread);
      // (what still waits hasn't gone, by the log: from here it is this page's to send)
      for (const e of this.waiting(thread)) this.restored.delete(e.id);
      // (a turn the agent is running, though not one shown as running here: its end moves the queue on)
      const other = running[0] !== undefined && !thread.entries.some((e) => e.kind === "turn" && e.turn_id === running[0] && e.outcome);
      if (!other) this.goOn(thread);
    } else if (h.ask === "asked") {
      // (stopped early: ask again from the last number this page has)
      h.ask = "line";
    }
    this.askNext();
    this.save();
    this.host.changed(true);
  }

  /** Whether a late entry of the log is in already, or has no place left. The page keeps a turn's text joined, not by
   *  number, so what is missing inside a turn that went on here can't be put back. An artifact or a card is one thing
   *  with a newest state: its event goes in unless a later one of the same is in. */
  private outOfPlace(gap: Gap, e: { seq: number; method: string; params: Record<string, unknown> }): boolean {
    if (e.method !== "turn.event") return false;
    const key = itemOf(e.params.turn_id, e.params.event as { type?: unknown; id?: unknown } | undefined);
    return ((key !== undefined ? gap.items?.find((i) => i.key === key) : gap.turns.find((g) => g.id === e.params.turn_id))?.last ?? 0) >= e.seq;
  }
  /** What a late entry of the log added goes before the first turn that began here after it. */
  private place(thread: Thread, gap: Gap, seq: number, before: number) {
    if (thread.entries.length === before) return;
    const after = new Set(gap.turns.filter((g) => g.from !== undefined && g.from > seq).map((g) => g.id));
    const i = thread.entries.findIndex((e) => e.kind === "turn" && after.has(e.turn_id));
    if (i >= 0 && i < before) thread.entries.splice(i, 0, ...thread.entries.splice(before));
  }

  /** The pairing ended. With an agent that keeps a log (`resumable`), its running turns are away until the page is
   *  paired again; otherwise they end here, as interrupted. */
  endLive(resumable = false) {
    this.dropHeld();
    for (const tid of [...this.liveRunning]) {
      const thread = this.state.threads.find((t) => t.id === tid);
      const r = thread && runningTurn(thread);
      if (!thread || !r) continue;
      if (resumable && thread.agent_instance) this.setAway(thread, r);
      else this.emit(thread, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    }
    this.liveRunning.clear();
  }
}
