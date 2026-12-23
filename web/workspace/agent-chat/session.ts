// The agents chat's conversation, apart from any page that draws it (the Agents page, and the chat panel to come): the
// threads, the person's messages and their queue, the paired agent's turns and permission cards, and a scripted turn
// where the page offers one. Drawing, persistence and the page's words are the host's, passed in.
import { apply, awayTurn, newThread, runningTurn, type Draft, type Gap, type Thread, type Turn, type TurnEvent, type UserEntry } from "./events";
import type { AgentPairing } from "../agent-pair";
import { PermissionCards } from "../agent-cards";
import { digestGate, DIGEST_CHARGE } from "../agent-relay";

// The rules for a conversation with an agent that keeps a log:
//  1. What comes is of one run of the agent, over one connection (`run`). As soon as either changes, all that waits is
//     dropped and every log is asked for anew: no event, number or answer of an earlier run says anything in a later one.
//  2. A live event is applied once: only if its number is above the thread's last (agent_seq). What was missed before
//     that comes from the log alone (agent_gap).
//  3. Nothing the person wrote is sent while the thread's log is awaited, nor while a turn is running, on the page or by
//     the agent's word (goOn is the only way out of the queue).
//  4. A message that waited since before the page was opened is sent only if the log says it hasn't gone (restored).
//  5. A message that couldn't go is never kept as sent (notGone).
//  6. A chat may have two turns running, the paired agent's (liveRunning) and one the page runs itself (local, `here`),
//     when it has just changed from one to the other. What the paired agent says is about its own turns alone; the queue
//     waits for both.
//  7. The kept chats may be merged with what another tab of this browser wrote (merged): a message it sent has left this
//     tab's queue too, one waiting there is that tab's to send, and what a merge says of the agent's turns that this
//     connection didn't is asked of the log.

export interface Saved {
  threads: Thread[];
  current: string;
}

/** The files open beside a chat, by address, the one the person was looking at marked. */
export type OpenFiles = { address: string; shown?: boolean }[];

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
  demo?(prompt: string, emit: (d: Draft) => void, chat?: string, opened?: OpenFiles): LocalTurn;
  /** the files open beside a chat now, for an agent that is told them: taken as the person sends a message and given to
   *  its turn (demo), which may start later, once a running one has ended */
  opened?(chat: string): OpenFiles | undefined;
  /** the name of a real agent that answers the local turns (the /linux/ prototype's Claude in browser), else the demo */
  /** the in-browser agent of a chat (by its id), or null: none, or not this page's prototype */
  localAgent?(threadId: string): string | null;
  /** whether a thread may still be answered by the scripted turn (never once a real agent was in it) */
  mayDemo(t: Thread): boolean;
  /** a chat whose agent runs in this page (demo answers it), whatever is connected: its messages never go to the paired
   *  agent */
  inPage?(t: Thread): boolean;
  /** what other tabs of this browser run now, where they share the kept chats: their turns' ids, and their chats' */
  elsewhere?(): ReadonlySet<string>;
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
/** How long till a chat another tab runs a turn in is looked at again (ms): a tab that is gone without a word is said to
 *  run it for LIVE_MS (thread-store.ts). */
export const ELSEWHERE_MS = 95_000;
interface Live { method: string; params: unknown; seq: number }
/** A thread's wait for its log: from which run of the agent; whether it is still in line to be asked for, asked, or was
 *  refused (then what comes live isn't kept back); and what came live meanwhile, by number. */
interface Held {
  instance: string;
  ask: "line" | "asked" | "refused";
  items: Live[];
  /** what comes live is kept back until then: HELD_MS from joining the line, then from the first request, refused or
   *  not. Nothing starts it again: not a refusal, nor the ask for the rest of the log */
  text: ReturnType<typeof setTimeout>;
  requested?: true;
  /** that time is over: nothing is kept back any more */
  over?: true;
  /** the turn the agent runs, as the last part of its log said (undefined: none, or nothing said) */
  running?: string;
  /** an answer is given up HELD_MS after the first ask that went (if one is still awaited then) */
  answer?: ReturnType<typeof setTimeout>;
}
/** One of the agent's log numbers: a positive safe integer. */
const seqOk = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
/** A chat.rejected as a receipt: "rejected", with why as one of the agent's codes this page words (busy: too many
 *  messages waiting; anything else: the turn ended), never its message text. */
const rejection = (params: unknown) => {
  const q = (params && typeof params === "object" ? params : {}) as { reason?: { code?: unknown } };
  return { ...q, state: "rejected", reason: q.reason?.code === "busy" ? "busy" : "cancelled" };
};
/** The key of a steer's receipts. */
const receiptKey = (id: unknown) => JSON.stringify([id, null, "receipt"]);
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
  private readonly local = new Map<string, { turn: LocalTurn; turn_id: string; agent: string | null }>(); // the page's own turns, by thread, and which local agent runs each
  private readonly openedAt = new WeakMap<UserEntry, OpenFiles>(); // the files open as each message was sent
  private readonly liveRunning = new Set<string>(); // threads with a turn of the paired agent running, as far as the agent has said
  private readonly runningId = new Map<string, string>(); // (which turn that is, by thread, once the agent has said)
  private readonly atEnd = new Map<string, () => void>(); // what stopThen does as a thread's turn ends
  /** the messages that went to the paired agent and no turn has begun for, by thread, in the order it runs them, each with
   *  the run of the agent it went to: the turn that begins next answers the first (`has`: the agent said it has it; one
   *  only sent may be lost with the connection, and is the agent's again once its log says so; `steer`: a steer whose
   *  receipt hasn't come, holding its place: no turn answers it unless the agent says it queued it) */
  private readonly went = new Map<string, { id: string; run?: string; has: boolean; steer?: true }[]>();
  /** what comes now is applied before the log's earlier messages (beforeLog): which message its turn answers isn't known
   *  till those are in */
  private early = false;
  /** the connection and the run of the agent the page follows (undefined: an agent without a log), and the runs before
   *  it over the same connection */
  private run: { pairing: AgentPairing; instance: string | undefined; before: Set<string> } | undefined;
  // (threads whose log (chat.resume) isn't in whole yet. What comes live for one meanwhile waits for
  //  the log's earlier messages, which would otherwise be skipped (the numbers are one counter's for all the agent's
  //  conversations, so a gap in a thread's says nothing), and its queue doesn't go on: the log may say that a message
  //  in it was taken already)
  private readonly held = new Map<string, Held>();
  private readonly gaveUp = new Set<string>(); // (threads whose log didn't come in its time, over this connection)
  /** a message sent without that log: the agent may have been in a turn the page doesn't know, so an end that comes says
   *  nothing of this one until a turn has begun after it (`logged`: a log had the message, so a turn it begins later is
   *  one) */
  private readonly blind = new Map<string, { id: string; logged?: true }>();
  private readonly asked = new Map<string, string>(); // (the last message sent to the paired agent to begin a turn, by thread)
  private readonly left = new Map<string, string>(); // (a turn the page has ended by itself (Turn.left) that the agent still runs, by thread)
  private readonly again = new Set<string>(); // (threads with a refused message to try again)
  private askAgain: ReturnType<typeof setTimeout> | undefined;
  private readonly theirs = new Set<string>(); // (threads another tab runs a turn in, to be looked at again)
  private lookAgain: ReturnType<typeof setTimeout> | undefined;
  // (messages waiting since before this page: another may have sent them, or may yet, while this one isn't connected, so
  //  one stays here until it goes or the person sends it, however often a log was in)
  private readonly restored = new Set<string>();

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
      for (const e of this.waiting(t)) { e.mode = "queued"; this.restored.add(e.id); }
    }
    // (the chat is where a web card's "for this turn" is offered: its pairing says egress.turn, egressTurn below)
    this.cards = new PermissionCards({ current: () => host.pairing(), gate: digestGate, charge: DIGEST_CHARGE, egressTurn: true });
  }

  /** A turn that was running when the page closed (the host calls this once it can draw): an agent's turn in a thread
   *  whose agent keeps a log (chat.resume) is away until the page is paired again and the log says how it went; any
   *  other ends interrupted, as it can't go on. */
  endInterrupted(skip?: (id: string) => boolean) {
    for (const t of [...this.state.threads]) {
      // (what waits behind another tab's turn is that tab's to send)
      if (this.orphans(t, skip) || skip?.(t.id)) { this.look(t); for (const e of this.waiting(t)) this.restored.delete(e.id); this.queues.delete(t.id); }
      else if (this.host.inPage?.(t)) this.goOn(t);
    }
  }
  /** The thread's turns that no session runs any more (`skip`: another tab does: left to it, never ended here; whether
   *  there was one). */
  private orphans(t: Thread, skip?: (id: string) => boolean): boolean {
    const own = this.turnsHere(t);
    let theirs = false;
    for (const r of [...t.entries]) {
      if (r.kind !== "turn" || r.outcome || r.away || own.includes(r.turn_id)) continue;
      if (skip?.(r.turn_id)) { theirs = true; continue; }
      // (one the page ran itself ended with the page, and no agent's log will say otherwise)
      const resumes = r.agent && !r.here && t.agent_instance;
      if (resumes && this.host.inPage?.(t)) r.left = true;
      if (resumes && !r.left) this.setAway(t, r);
      else this.emit(t, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    }
    return theirs;
  }
  /** Whether another tab of this browser runs a turn in the thread now. */
  private busyElsewhere(t: Thread, elsewhere = this.host.elsewhere?.()): boolean {
    const busy = !!elsewhere?.size && (elsewhere.has(t.id) || t.entries.some((e) => e.kind === "turn" && !e.outcome && elsewhere.has(e.turn_id)));
    if (busy) this.look(t);
    return busy;
  }
  /** Look at a thread another tab runs a turn in again in a while, as if that tab had written: it may be gone. */
  private look(t: Thread) {
    this.theirs.add(t.id);
    this.lookAgain ??= setTimeout(() => {
      this.lookAgain = undefined;
      const ids = [...this.theirs];
      this.theirs.clear();
      this.merged(ids);
    }, ELSEWHERE_MS);
  }

  /** The chat's agent is another now (the person chose one that runs in this page, or stopped using it): what waited for
   *  the last one goes to it, if nothing runs. */
  agentChanged(t: Thread) {
    this.lastRunOver(t);
    this.goOn(t);
  }
  /** A chat whose agent runs in this page doesn't wait for the paired agent's log to hear that a turn of its last run is
   *  over. */
  private lastRunOver(t: Thread) {
    const instance = this.resumable();
    if (!instance || !t.agent_instance || t.agent_instance === instance || !this.host.inPage?.(t)) return;
    this.newRun(t, instance);
    this.save();
    this.goOn(t);
  }

  /** The person deleted the chat: it is gone, with all that was kept for it. */
  remove(t: Thread) {
    // (a turn that began while the person was asked)
    if (this.isRunning(t)) this.interrupt(t);
    this.state.threads = this.state.threads.filter((x) => x !== t);
    this.forget(t.id);
    this.save();
    this.askNext();
  }
  private forget(id: string) {
    for (const e of this.queues.get(id) ?? []) this.restored.delete(e.id);
    this.liveRunning.delete(id);
    for (const m of [this.local, this.runningId, this.asked, this.left, this.went, this.atEnd, this.queues]) m.delete(id);
    this.dropGone();
  }

  /** What another tab of this browser wrote was merged into these chats here (thread-store.ts), each kept as the same
   *  object, or the chat was new here; `gone`: chats that tab deleted, out of the list already. */
  merged(ids: string[], gone: string[] = []) {
    for (const id of gone) {
      // (as remove: what runs there is stopped)
      this.local.get(id)?.turn.interrupt();
      if (this.left.has(id) || this.liveRunning.has(id)) this.host.pairing()?.notify("chat.interrupt", { conversation: id });
      this.forget(id);
    }
    const elsewhere = this.host.elsewhere?.(), instance = this.run?.pairing === this.host.pairing() ? this.resumable() : undefined;
    for (const id of ids) {
      const t = this.state.threads.find((x) => x.id === id);
      if (!t) continue;
      // (a message another tab sent, or left to the person, waits here no more)
      const was = this.waiting(t), waiting = was.filter((e) => e.mode === "queued" && !e.unsent);
      if (waiting.length < was.length) {
        for (const e of was) if (!waiting.includes(e)) this.restored.delete(e.id);
        this.queues.set(id, waiting);
      }
      // (the agent's turn here has ended, by that tab's copy, further on in the agent's log than this one: its own end,
      //  should it still come, says nothing new)
      const r = this.runningId.get(id);
      if (r !== undefined && t.entries.some((e) => e.kind === "turn" && e.turn_id === r && e.outcome && !e.left)) {
        this.runningId.delete(id);
        if (!this.blind.has(id)) this.liveRunning.delete(id);
      }
      if (this.liveRunning.has(id)) this.runningLast(t);
      // (that tab may have changed the chat's agent)
      this.lastRunOver(t);
      if (!this.busyElsewhere(t, elsewhere)) {
        // (a turn that ran in a tab gone since: as one that ran as this page was closed)
        this.orphans(t);
        // (what this connection hasn't said: a chat of the agent's it never asked about, a gap that tab left, a turn not
        //  running here, a message waiting there. The log says how each is)
        const more = this.live() && !this.host.inPage?.(t) && this.adopt(t);
        if (more && !this.marked(t)) { this.unsure(t); this.save(); }
        const away = t.entries.some((e) => e.kind === "turn" && !e.here && !e.outcome && e.away);
        if (instance && this.marked(t) && !this.held.has(id) && (more || t.agent_instance !== instance || t.agent_gap || away)) this.hold(t, instance);
      }
      this.goOn(t);
    }
    this.askNext();
  }
  /** The agent's turn running here is its last in the chat: one that a merge put after it had begun before (the agent runs
   *  one at a time), so it goes before it, with its message. */
  private runningLast(t: Thread) {
    const at = t.entries.findIndex((e) => e.kind === "turn" && e.turn_id === this.runningId.get(t.id));
    const over = new Set<Thread["entries"][number]>();
    if (at >= 0) for (const e of t.entries.slice(at + 1)) if (e.kind === "turn" && !e.here && (e.agent || e.away)) {
      over.add(e);
      const u = e.answers === undefined ? undefined : t.entries.slice(at + 1).find((x) => x.kind === "user" && x.id === e.answers);
      if (u) over.add(u);
    }
    if (!over.size) return;
    t.entries = [...t.entries.slice(0, at), ...t.entries.filter((e) => over.has(e)), ...t.entries.slice(at).filter((e) => !over.has(e))];
    this.save();
  }
  /** The messages waiting in the kept chat that aren't this session's (queued in another tab) wait here from now on, as
   *  one waiting since before the page does: it goes only if the log says it hasn't gone. Whether there were any. */
  private adopt(t: Thread): boolean {
    const own = this.waiting(t), more = this.others(t, own);
    for (const e of more) this.restored.add(e.id);
    if (more.length) this.queues.set(t.id, [...own, ...more]);
    return more.length > 0;
  }
  /** The messages waiting in the kept chat beside these. */
  private others(t: Thread, own: UserEntry[]): UserEntry[] {
    return (t.queue ?? []).flatMap((q) => (own.some((e) => e.id === q) ? [] : t.entries.find((e): e is UserEntry => e.kind === "user" && e.id === q && e.mode === "queued" && !e.unsent) ?? []));
  }
  /** Whether the chat's place in the agent's log is this session's: it is connected to the run the chat follows. */
  follows(t: Thread): boolean {
    return !!t.agent_instance && t.agent_instance === this.resumable();
  }
  /** The turns running in this session: the page's own, and the paired agent's as this connection says. */
  turnsHere(t: Thread): string[] {
    const own = this.local.get(t.id)?.turn_id, agent = this.liveRunning.has(t.id) ? this.runningId.get(t.id) ?? runningTurn(t, "agent")?.turn_id : undefined;
    return [own, agent].filter((x): x is string => x !== undefined);
  }
  /** A wait for the log of a chat that is gone ends: its place among those asked for is another's. */
  private dropGone() {
    for (const m of [this.held, this.gaveUp, this.blind]) for (const id of [...m.keys()]) {
      if (this.state.threads.some((t) => t.id === id)) continue;
      if (m === this.held) this.endHold(id);
      m.delete(id);
    }
  }

  private setAway(t: Thread, r: Turn) {
    r.away = true;
    this.save();
    this.host.changed(true);
  }

  /** The thread's agent turns that haven't ended can't go on (another run of the agent, or one without a log): they end
   *  interrupted here. */
  private endTurns(t: Thread) {
    // (one that runs in this page goes on)
    for (const e of [...t.entries]) if (e.kind === "turn" && !e.outcome && (e.agent || e.away) && !e.here) this.emit(t, e.turn_id, { type: "turn_finished", outcome: "interrupted" });
    this.liveRunning.delete(t.id);
    this.runningId.delete(t.id);
  }

  /** The pairing is granted, or its agent started again: ask the agent for what each of its threads missed, from the
   *  last number the page has, some at a time (an agent without a log: the away turns end interrupted). */
  resume() {
    const pairing = this.host.pairing();
    if (!pairing || !this.live()) return;
    const instance = this.resumable(), was = this.run?.pairing === pairing ? this.run : undefined;
    const before = was?.before ?? new Set<string>();
    if (was?.instance && was.instance !== instance) before.add(was.instance);
    if (instance) before.delete(instance);
    this.run = { pairing, instance, before };
    this.dropHeld();
    const elsewhere = this.host.elsewhere?.();
    for (const t of this.state.threads) {
      // (what waits there from another tab too, unless that tab runs a turn there, or an agent in the page answers it)
      if (!this.host.inPage?.(t) && !this.busyElsewhere(t, elsewhere)) this.adopt(t);
      if (!this.marked(t)) {
        // (none of the agent's yet, so there is no log to ask for: what waits goes to it now, but for a message waiting
        //  since before this page, which is left to the person)
        if (this.waiting(t).length) { this.unsure(t); this.save(); this.goOn(t); this.host.changed(true); }
        continue;
      }
      this.lastRunOver(t);
      if (instance) this.hold(t, instance);
      else { this.endTurns(t); this.goOn(t); }
    }
    this.askNext();
  }

  /** The page's pairing, checked against the run followed: the page calls this whenever the pairing says something new
   *  of its agent, and the session before it reads anything against it. An agent that started again behind a runner's
   *  connection is asked for its logs at once, though nothing live has come from it. */
  follow() {
    const pairing = this.host.pairing();
    if (!pairing || !this.live()) return;
    if (this.run?.pairing !== pairing) {
      this.dropHeld();
      this.run = { pairing, instance: this.resumable(), before: new Set() };
    } else if (this.run.instance !== this.resumable()) this.resume();
  }

  /** Ask for the logs next in line, the chat shown first, then those with a turn or a message waiting. An ask that can't
   *  go now is tried again; till then the chats in line show what comes live at once, and only their queues wait. */
  private askNext() {
    this.follow();
    this.dropGone();
    const pairing = this.host.pairing();
    if (!pairing || !this.resumable()) return;
    const all = this.state.threads.flatMap((t) => { const h = this.held.get(t.id); return h ? [{ t, h }] : []; });
    let asked = all.filter((x) => x.h.ask === "asked").length;
    const rank = (t: Thread) => (t.id === this.state.current ? 0 : this.isAway(t) || this.waiting(t).length ? 1 : 2);
    const line = all.filter((x) => x.h.ask !== "asked").sort((a, b) => rank(a.t) - rank(b.t));
    for (const { t, h } of line) {
      if (asked >= ASKS) return;
      // (its time from its first request, not from joining the line: so a message kept back in line and then for the
      //  answer waits less than twice HELD_MS)
      if (!h.requested) {
        h.requested = true;
        clearTimeout(h.text);
        h.text = setTimeout(() => this.timeOver(t, h), HELD_MS);
      }
      // (from before anything applied without the log)
      if (pairing.notifyWhy("chat.resume", { conversation: t.id, after: t.agent_gap?.after ?? t.agent_seq ?? 0, ...(t.agent_instance ? { instance: t.agent_instance } : {}) }) !== "ok") {
        for (const x of line) if (x.h.ask === "line") this.open(x.t, x.h);
        return this.askLater();
      }
      asked++;
      h.ask = "asked";
      h.answer ??= setTimeout(() => this.unanswered(t, h), HELD_MS);
    }
  }
  private askLater() {
    this.askAgain ??= setTimeout(() => { this.askAgain = undefined; this.askNext(); }, AGAIN_MS);
  }
  /** The thread's wait for its log: the one it has (its time goes on), else a new one, in line. */
  private hold(t: Thread, instance: string): Held {
    let h = this.held.get(t.id);
    if (!h) {
      const n: Held = { instance, ask: "line", items: [], text: setTimeout(() => this.timeOver(t, n), HELD_MS) };
      // (a log that comes after all, in parts: its time is over already)
      if (this.gaveUp.has(t.id)) n.requested = n.over = true;
      this.held.set(t.id, (h = n));
    }
    return h;
  }
  private endHold(id: string): Held | undefined {
    const h = this.held.get(id);
    if (h) { clearTimeout(h.text); clearTimeout(h.answer); }
    this.held.delete(id);
    return h;
  }
  /** HELD_MS on, in line or since the first request: what comes live is no longer kept back. */
  private timeOver(t: Thread, h: Held) {
    this.follow();
    if (this.held.get(t.id) !== h) return;
    if (h.requested) h.over = true;
    this.open(t, h);
  }
  /** HELD_MS since the first ask that went: an answer still awaited is given up; the queue goes on waiting for an ask
   *  that can't go yet. */
  private unanswered(t: Thread, h: Held) {
    this.follow();
    if (this.held.get(t.id) !== h) return;
    if (h.ask === "asked") this.release(t);
    else h.answer = undefined;
  }
  /** What waited is applied, and nothing more is kept back until an ask goes (or at all, its time over); the thread's
   *  queue still waits for the log. */
  private open(t: Thread, h: Held) {
    if (h.ask === "line") h.ask = "refused";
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
    this.early = true;
    try { this.onLive(x.method, x.params); } finally { this.early = false; }
    if (shown()) {
      const turn = gap.turns.find((g) => g.id === id);
      if (turn) turn.last = x.seq;
      else gap.turns.push({ id: id as string, last: x.seq, ...(had ? {} : { from: x.seq }) });
    }
    // (only what it did change: a card settled here though never shown isn't in yet)
    const ev = (x.params as { event?: { type?: unknown; id?: unknown; state?: unknown; body?: unknown } }).event;
    const key = x.method === "turn.event" ? itemOf(id, ev) : receiptKey((x.params as { id?: unknown }).id);
    const turn = t.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === id);
    const steer = () => t.entries.some((e) => e.kind === "user" && e.mode === "steer" && e.id === (x.params as { id?: unknown }).id);
    if (key !== undefined && (x.method !== "turn.event" ? steer() : ev!.type === "artifact" ? t.artifacts.some((a) => a.id === ev!.id && a.body === ev!.body) : turn && Object.hasOwn(turn.attention, ev!.id as string) && turn.attention[ev!.id as string].state === ev!.state)) {
      const items = (gap.items ??= []), item = items.find((i) => i.key === key);
      if (item) item.last = x.seq;
      else items.push({ key, last: x.seq });
    }
    this.save();
  }
  /** The log isn't coming (not as it should be, or not in time): what waited is applied as it came. What it would have
   *  said of the queue isn't known either: a message waiting since before this page is left to the person. */
  private release(t: Thread) {
    const h = this.endHold(t.id);
    if (!h) return;
    this.gaveUp.add(t.id);
    this.unsure(t);
    // (nor which of the messages that went have had their turn)
    this.went.delete(t.id);
    // (its turns were an earlier run's: whatever the log would have said, they can't go on)
    if (t.agent_instance && t.agent_instance !== h.instance) this.newRun(t, h.instance);
    for (const x of h.items) this.onLive(x.method, x.params);
    // (a part of the log did come: the turn it says runs does, unless its end came live)
    if (h.running !== undefined) this.runs(t, h.running);
    delete t.agent_gap;
    this.goOn(t);
    this.save();
    this.host.changed(true);
    this.askNext();
  }
  /** The pairing the logs were asked over is gone: so is what came over it (the next one's log has it). */
  private dropHeld() {
    for (const h of this.held.values()) { clearTimeout(h.text); clearTimeout(h.answer); }
    this.held.clear();
    this.gaveUp.clear();
    this.blind.clear();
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
    return this.local.has(t.id) || this.liveRunning.has(t.id) || (this.left.has(t.id) && !this.host.inPage?.(t));
  }
  /** Whether the thread waits for a turn that is away: the paired agent's last one, not connected; there is no one to
   *  stop. Not while the page runs a turn of its own there, nor in a chat whose agent runs in this page. */
  isAway(t: Thread): boolean {
    return !this.local.has(t.id) && !this.host.inPage?.(t) && !!awayTurn(t);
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
    // (a turn of the agent's ended: a steer still waiting for its receipt is no longer said to be on its way)
    if (d.type === "turn_finished" && this.local.get(thread.id)?.turn_id !== turn_id) for (const x of thread.entries) if (x.kind === "user" && x.mode === "steer" && x.receipt !== "delivered" && x.receipt !== "rejected" && x.receipt !== "queued") x.settled = true;
    this.host.emitted(thread, d, replayed);
    this.save();
  }

  /** A steer delivered: marked in the parts of the turn it went into, so the turn shows it in its place. That is the turn
   *  the receipt names; without one, the paired agent's last turn, if it still runs, of those that hadn't begun after the receipt (one
   *  numbered `seq` in a log that came late). */
  private steeredInto(thread: Thread, entry: UserEntry, named?: unknown, seq = Infinity) {
    const later = new Set((thread.agent_gap?.turns ?? []).filter((g) => g.from !== undefined && g.from > seq).map((g) => g.id));
    const turns = thread.entries.filter((e): e is Turn => e.kind === "turn" && !later.has(e.turn_id));
    const turn = typeof named === "string" ? turns.find((e) => e.turn_id === named) : turns.findLast((e) => !e.here);
    if (turn && (named !== undefined || !turn.outcome) && !turn.parts.some((p) => p.kind === "steer" && p.id === entry.id)) turn.parts.push({ kind: "steer", id: entry.id });
  }

  /** Whether a message to this thread now can steer its running turn: the turn is the paired agent's, running, and
   *  that agent said it takes steers (chat.steer). */
  canSteer(thread: Thread): boolean {
    // (a local agent's running turn that takes steers: the /linux/ prototype's agent in browser)
    if (this.localSteer(thread)) return true;
    // (a chat whose agent now runs in this page: never a steer to the paired agent, whose turn may still be ending)
    if (this.host.inPage?.(thread)) return false;
    return this.live() && this.liveRunning.has(thread.id) && !awayTurn(thread) && !!this.host.pairing()?.hello?.features?.includes("chat.steer");
  }
  /** The page's own turn there, if it takes steers and is still the chat's agent's (not one the person has just changed
   *  the chat from, whose turn is ending). */
  private localSteer(thread: Thread) {
    const own = this.local.get(thread.id);
    return own?.turn.steer && own.agent === (this.host.localAgent?.(thread.id) ?? null) ? own : undefined;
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
    // (the thread's log still to come: what the agent runs isn't known yet, so a message waits for that too)
    const h = busy || away || this.host.inPage?.(thread) ? undefined : this.held.get(thread.id);
    if ((away || h) && mode === "sent") mode = "queued";
    // (a steer only where it can go into the running turn now; otherwise as Queue would be, or a send with no turn)
    if (mode === "steer" && !this.canSteer(thread)) mode = busy || away || h ? "queued" : "sent";
    if (mode === "queued" && !busy && !away && !h) mode = "sent";
    const entry: UserEntry = { kind: "user", id: id(), text, mode, time: Date.now() };
    // (bound now, for its chat: a queued message keeps this agent even if the person switches chats before it goes out)
    if (mode !== "note") { const a = this.host.localAgent?.(thread.id); if (a) entry.agent = a; const o = this.host.opened?.(thread.id); if (o) this.openedAt.set(entry, o); }
    thread.entries.push(entry);
    if (thread.title === "New chat") thread.title = text.split("\n")[0].slice(0, 48);
    const own = mode === "steer" ? this.localSteer(thread) : undefined;
    if (own) {
      // (into the local agent's running turn, never interrupting it; if it can't take it now, it runs next)
      if (own.turn.steer!(entry.text)) { entry.receipt = "delivered"; this.steeredInto(thread, entry, own.turn_id); }
      else { entry.mode = "queued"; this.setQueue(thread, [...this.waiting(thread), entry]); }
    } else if (mode === "steer") {
      // (into the running turn, never interrupting it: the agent's receipts say what became of it)
      const sent = this.host.pairing()?.notifyWhy("chat.message", { conversation: thread.id, id: entry.id, author: "person", text: entry.text, steer: true });
      if (sent !== "ok") {
        thread.entries.pop();
        this.host.notSent(this.why(sent));
        return false;
      }
    } else if (mode === "queued") {
      this.setQueue(thread, [...this.waiting(thread), entry]);
    } else if (mode === "sent" && busy) {
      // Sending while a turn runs interrupts it, as in Claude Code; this goes first once it has stopped (queued until
      // then: not said to any turn before its own).
      entry.mode = "queued";
      this.setQueue(thread, [entry, ...this.waiting(thread)]);
      this.interrupt(thread);
    } else if (mode === "sent" && this.host.inPage?.(thread) && this.waiting(thread).length) {
      // (behind what waited there for an agent this chat no longer has)
      entry.mode = "queued";
      this.setQueue(thread, [...this.waiting(thread), entry]);
      this.goOn(thread);
    } else if (mode === "sent") {
      this.send(thread, entry);
    }
    this.save();
    return true;
  }

  /** A message is the agent's to run (sent to it, or in its log): kept until its turn begins. A steer still without its
   *  receipt went before it: should the agent have queued it (its turn ended first), the agent runs it first, though its
   *  receipt comes after this message went; so its place is kept here. A steer has only those written before it ahead;
   *  `after`: steers the agent's log has after this message, so not ahead of it. */
  private goes(thread: Thread, message: string, has: boolean, after?: ReadonlySet<string>) {
    const run = this.resumable(), q = (this.went.get(thread.id) ?? []).filter((x) => x.run === run);
    const add = (x: { id: string; has: boolean; steer?: true }) => { if (!q.some((y) => y.id === x.id) && !thread.entries.some((e) => e.kind === "turn" && e.answers === x.id)) q.push({ ...x, run }); };
    const kept = q.find((x) => x.id === message);
    if (kept) { kept.has ||= has; delete kept.steer; }
    else {
      const at = thread.entries.findIndex((e) => e.kind === "user" && e.id === message && e.mode === "steer");
      for (const e of at < 0 ? thread.entries : thread.entries.slice(0, at)) if (e.kind === "user" && e.mode === "steer" && e.id !== message && !after?.has(e.id) && (!e.receipt || e.receipt === "steering")) add({ id: e.id, has: false, steer: true });
      add({ id: message, has });
    }
    this.went.set(thread.id, q);
  }
  /** A turn of the paired agent's began: it answers the first of the messages that went and have had none (in another
   *  tab's copy either, if that was merged in). */
  private begun(thread: Thread, turn: Turn) {
    const run = this.resumable(), q = (this.went.get(thread.id) ?? []).filter((x) => x.run === run && !thread.entries.some((e) => e.kind === "turn" && e.answers === x.id));
    const k = turn.answers ? -1 : q.findIndex((x) => !x.steer);
    if (k >= 0) turn.answers = q.splice(k, 1)[0].id;
    this.went.set(thread.id, q);
  }

  private startLocal(thread: Thread, entry: UserEntry) {
    // (the paired agent's turn that is away, in a chat answered in the page: no agent here will say how it went, so it
    //  ends interrupted)
    if (this.host.inPage?.(thread) && awayTurn(thread)) { awayTurn(thread)!.left = true; this.endTurns(thread); }
    const turn_id = `turn-${id()}`;
    // (the agent that runs it: its chat's own, as the message goes out; never the chat shown now)
    const local = this.host.localAgent?.(thread.id) ?? entry.agent ?? null;
    const turn = this.host.demo!(entry.text, (d) => {
      // (the chat deleted meanwhile)
      if (!this.has(thread)) return;
      this.emit(thread, turn_id, d);
      // (marked as the page's own, with the message it answers, and a real agent's local turn as its, as a paired one is;
      //  kept at once)
      const t = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === turn_id);
      if (t && !t.here) { t.here = true; t.answers = entry.id; if (local) t.agent = local; this.save(); }
    }, thread.id, this.openedAt.get(entry));
    this.local.set(thread.id, { turn, turn_id, agent: this.host.localAgent?.(thread.id) ?? null });
    this.host.changed(false);
    turn.done.then(() => {
      if (this.local.get(thread.id)?.turn === turn) this.local.delete(thread.id);
      this.goOn(thread);
      this.save();
      this.host.changed(true);
    });
  }

  private waiting(thread: Thread): UserEntry[] {
    return this.queues.get(thread.id) ?? [];
  }
  private setQueue(thread: Thread, queue: UserEntry[]) {
    // (those another tab has waiting there stay)
    const all = [...queue, ...this.others(thread, [...this.waiting(thread), ...queue])];
    this.queues.set(thread.id, queue);
    if (all.length) thread.queue = all.map((e) => e.id);
    else delete thread.queue;
  }

  /** The next queued message (goOn says it may go). */
  private next(thread: Thread) {
    const [entry, ...rest] = this.waiting(thread);
    if (entry) {
      this.setQueue(thread, rest);
      entry.mode = "sent";
      this.save();
      this.send(thread, entry, true);
    }
    this.host.changed(true);
  }
  /** The thread's queue goes on if nothing it waits for is left: no turn running (the paired agent's or the page's own)
   *  or away, someone to answer it, and no log awaited. */
  private goOn(thread: Thread) {
    this.ended(thread);
    // (a message queued in a tab gone since, in a chat answered in the page: with nothing running there, no tab sends it)
    if ((thread.queue?.length ?? 0) > this.waiting(thread).length && this.host.inPage?.(thread) && !this.isRunning(thread) && !this.busyElsewhere(thread)) this.adopt(thread);
    if (!this.has(thread) || !this.waiting(thread).length) return;
    if (this.host.inPage?.(thread)) {
      // (one whose agent runs in this page needs no connection, and no log of the paired agent's; so none will say
      //  whether a message waiting since before this page has gone (from another tab): it is left to the person)
      if (this.isRunning(thread)) return;
      if (this.waiting(thread).some((e) => this.restored.has(e.id))) { this.unsure(thread); this.save(); this.host.changed(true); }
      if (!this.waiting(thread).length) return;
    } else if (this.live()) {
      if (this.held.has(thread.id) || this.isRunning(thread) || this.isAway(thread)) return;
    } else if (this.isRunning(thread) || this.isAway(thread) || !this.host.demo || !this.host.mayDemo(thread)) return;
    this.next(thread);
  }

  /** What stopThen waits to do, if nothing runs in the thread now. */
  private ended(thread: Thread) {
    const then = this.atEnd.get(thread.id);
    if (!then || this.isRunning(thread) || this.isAway(thread)) return;
    this.atEnd.delete(thread.id);
    then();
  }

  /** The person sends a message the page wouldn't by itself (`unsent`): now, or after the turn that runs. */
  sendUnsent(thread: Thread, entryId: string) {
    const entry = thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === entryId && !!e.unsent);
    if (!entry) return;
    delete entry.unsent;
    delete entry.unsent_why;
    // (the person's choice: it goes, whatever a log says later)
    this.restored.delete(entry.id);
    this.setQueue(thread, [...this.waiting(thread), entry]);
    this.save();
    this.goOn(thread);
    this.host.changed(true);
  }
  /** The agent's log doesn't say what came after this page's last number (it no longer reaches back, or didn't come):
   *  whether a message that was waiting since before this page has gone can't be known, so it is left to the person. */
  private unsure(thread: Thread) {
    const queue = this.waiting(thread);
    for (const e of queue) if (this.restored.has(e.id)) { e.mode = "queued"; e.unsent = true; }
    this.setQueue(thread, queue.filter((e) => !e.unsent));
  }

  /** Why a message didn't go, in the page's words: over a runner its queue may be full; over any connection it may be
   *  too big; else the agent is gone. */
  private why(sent: "full" | "over" | "closed"): "full" | "over" | "disconnected" {
    return sent === "over" ? "over" : sent === "full" && this.host.pairing()?.link ? "full" : "disconnected";
  }
  /** A message that couldn't go: said, and kept as not sent, for the person to send again. */
  private notGone(entry: UserEntry, why: "full" | "over" | "disconnected") {
    entry.mode = "queued";
    entry.unsent = true;
    entry.unsent_why = why;
    this.save();
    this.host.notSent(why);
  }

  private send(thread: Thread, entry: UserEntry, fromQueue = false) {
    const pairing = this.host.pairing();
    if (this.host.demo && this.host.inPage?.(thread)) {
      const now = this.host.localAgent?.(thread.id);
      if (now) entry.agent = now;
      this.startLocal(thread, entry);
    } else if (this.live() && pairing) {
      this.mark(thread);
      // (the run it goes to, kept before that run has answered: a page opened again can tell a later run from it)
      const instance = this.resumable();
      if (instance && thread.agent_instance !== instance) this.newRun(thread, instance);
      this.liveRunning.add(thread.id);
      this.runningId.delete(thread.id);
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
        this.notGone(entry, this.why(sent));
        if (fromQueue) this.goOn(thread);
        return this.host.changed(true);
      }
      this.asked.set(thread.id, entry.id);
      this.goes(thread, entry.id, false);
      // (now the paired agent's message, though it may have been queued under another)
      delete entry.agent;
      if (this.gaveUp.has(thread.id)) this.blind.set(thread.id, { id: entry.id });
      this.host.changed(false);
    } else if (this.host.demo && this.host.mayDemo(thread)) {
      // (it goes to this chat's agent as it is now, which runs it: if the chat switched agents while it was queued,
      //  the message and its turn are the new agent's, never the one it was queued under)
      const now = this.host.localAgent?.(thread.id);
      if (now) entry.agent = now;
      this.startLocal(thread, entry);
    } else {
      // (a chat a real agent was in never goes to the demo: the message waits, pending, until it's connected again)
      entry.mode = "queued";
      this.setQueue(thread, [entry, ...this.waiting(thread)]);
      this.save();
    }
  }

  /** Whether a failed or interrupted turn's message can be sent again now (Retry): nothing running or away in its chat,
   *  and its agent in this page (an open model, an agent in browser, the scripted demo); never the paired agent's,
   *  which keeps its own log of the conversation. As any message to an agent in the page, it waits for no log. */
  canRetry(thread: Thread): boolean {
    if (this.isRunning(thread) || this.isAway(thread) || !this.host.demo) return false;
    return !!this.host.inPage?.(thread) || (!this.live() && this.host.mayDemo(thread));
  }
  /** Retry: the person's message `entry` sent again, as a new turn (never a second copy of the message), to the chat's
   *  agent in this page, as it is now. False when it can't now. */
  retry(thread: Thread, entry: UserEntry): boolean {
    if (!this.canRetry(thread)) return false;
    this.startLocal(thread, entry);
    this.save();
    return true;
  }

  /** The thread's running turn stopped (both, where the chat has just changed agents), and `then` done as it ends, before
   *  a message waiting in the queue starts; at once if nothing runs. False if the turn hasn't ended in `ms`: `then` isn't
   *  done, now or later. */
  stopThen(thread: Thread, then: () => void, ms = 10_000): Promise<boolean> {
    if (!this.isRunning(thread)) { then(); return Promise.resolve(true); }
    return new Promise((done) => {
      const f = () => { clearTimeout(timer); then(); done(true); };
      const timer = setTimeout(() => { if (this.atEnd.get(thread.id) === f) this.atEnd.delete(thread.id); done(false); }, ms);
      this.atEnd.set(thread.id, f);
      this.interrupt(thread);
    });
  }

  interrupt(thread: Thread) {
    // (both, where the chat has just changed from one to the other)
    this.local.get(thread.id)?.turn.interrupt();
    if (this.left.has(thread.id) || this.liveRunning.has(thread.id)) this.host.pairing()?.notify("chat.interrupt", { conversation: thread.id });
  }

  /** A permission prompt's answer: true when the thread changed (the card now shows the answer). */
  answer(thread: Thread, attention: string, approve: boolean | "turn", turnId: string, instance: string): boolean {
    const own = this.local.get(thread.id), of = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === turnId);
    // (the page's own turn's card, never the paired agent's, which may have a turn beside it)
    if (own && (!of || of.turn_id === own.turn_id)) {
      own.turn.answer(attention, approve !== false);
      return false;
    }
    // (a card of a turn that's away, or of no turn here, answers nothing: nothing claimed, nothing sent; once the turn
    //  is back, its card can be answered)
    const turn = of?.attention[attention] ? of : undefined;
    if (!turn || turn.away || turn.here) return false;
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
    this.follow();
    if (method === "chat.replay") return this.onReplay(params);
    // (numbered, for a thread whose log is awaited: it waits for the log, unless too much does)
    const q = params as { conversation?: unknown; seq?: unknown } | null;
    const t = this.state.threads.find((t) => t.id === q?.conversation), h = t && this.held.get(t.id);
    if (!h || !seqOk(q?.seq)) return this.onLive(method, params);
    const x = { method, params, seq: q.seq };
    // (one applied already says nothing now: what was missed before it comes from the log alone)
    if (t.agent_instance === h.instance && x.seq <= (t.agent_seq ?? 0)) return;
    if (h.items.length >= HELD_MAX) { h.over = true; this.open(t, h); }
    if (h.over || h.ask === "refused") return this.beforeLog(t, x);
    let i = h.items.length;
    while (i && h.items[i - 1].seq > x.seq) i--;
    if (h.items[i - 1]?.seq !== x.seq) h.items.splice(i, 0, x);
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
    const p = params as { conversation?: unknown; id?: unknown; state?: unknown; reason?: unknown; seq?: unknown; turn_id?: unknown } | null;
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
      if (p.state === "delivered") this.steeredInto(thread, entry, typeof p.turn_id === "string" ? p.turn_id : undefined, seqOk(p.seq) ? p.seq : undefined);
      if (p.state === "queued" && !this.early) this.goes(thread, entry.id, true);
    }
    // (refused: no turn will answer it)
    if (p.state === "rejected") this.went.set(thread.id, (this.went.get(thread.id) ?? []).filter((x) => x.id !== p.id));
    if (p.state === "rejected" && !entry) this.refused(thread, p.id, p.reason === "busy", replayed);
    this.save();
    if (!replayed) this.host.changed(true);
  }

  /** The agent refused a message that was to begin a turn: none will begin for it, so the chat no longer waits for one.
   *  Another may run that the page doesn't know, where the message went without the log (blind) and the agent said it had
   *  too many waiting: then the next end says so. */
  private refused(thread: Thread, id: string, busy: boolean, replayed: boolean) {
    const blind = this.blind.get(thread.id)?.id === id;
    if (blind) this.blind.delete(thread.id);
    else if (this.asked.get(thread.id) !== id) return;
    // (once: the same refusal again says nothing)
    if (this.asked.get(thread.id) === id) this.asked.delete(thread.id);
    if (runningTurn(thread, "agent") || this.runningId.has(thread.id) || (blind && busy)) return;
    this.liveRunning.delete(thread.id);
    if (!replayed) this.goOn(thread);
  }

  /** The run named by the live pairing's hello, if that agent said it keeps a log (chat.resume); else undefined. */
  private resumable(): string | undefined {
    const pairing = this.host.pairing();
    if (!this.live() || !pairing?.hello?.features?.includes("chat.resume")) return undefined;
    return pairing.hello.log?.instance;
  }

  /** The thread now follows another run of the agent: the turns of the earlier one end interrupted. */
  private newRun(thread: Thread, instance: string) {
    if (thread.agent_instance) { this.unsure(thread); this.endTurns(thread); }
    this.blind.delete(thread.id);
    this.left.delete(thread.id);
    thread.agent_instance = instance;
    thread.agent_since = Date.now();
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
    if (known?.left) {
      // (nor one the page ended by itself; but the agent runs it until it says it ended)
      if (p.event.type !== "turn_finished") { if (!replayed) this.left.set(thread.id, p.turn_id); return this.save(); }
      delete known.left;
      this.left.delete(thread.id);
      if (this.runningId.get(thread.id) === p.turn_id) this.runningId.delete(thread.id);
      if (!this.blind.has(thread.id) && !runningTurn(thread, "agent")) this.liveRunning.delete(thread.id);
      if (!replayed) { this.goOn(thread); this.host.changed(true); }
    }
    if (known?.outcome || known?.here) return this.save(); // (a turn the page has as finished is never reopened, nor is its own the agent's to change)
    this.mark(thread);
    // (a permission card: shown as the cards make it from its admitted action, or not at all)
    const ev = p.event.type === "attention" ? this.cards.view(thread.id, p.turn_id, p.event) : p.event;
    if (!ev) {
      // (its turn runs all the same)
      if (!replayed) this.runs(thread, p.turn_id);
      return this.save();
    }
    const was = runningTurn(thread, "agent");
    // (text of a message whose start the page missed, and may never get: shown from here on)
    const d = ev as { type: string; message?: unknown; revision?: unknown };
    if (seqOk(p.seq) && d.type === "text_delta" && typeof d.message === "string" && typeof d.revision === "number") {
      const part = known?.parts.find((x) => x.kind === "message" && x.id === d.message);
      if (!part || (part.kind === "message" && part.revision < d.revision)) this.emit(thread, p.turn_id, { type: "message_revised", message: d.message, revision: d.revision }, replayed);
    }
    this.emit(thread, p.turn_id, ev as Draft, replayed);
    const turn = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === p.turn_id);
    // (kept at once: a page loaded again just then knows it for the agent's, which its log can go on with)
    if (turn && !turn.agent) { turn.agent = this.host.pairing()?.hello?.agent.name ?? "agent"; this.save(); }
    if (turn && !known && !this.early) { this.begun(thread, turn); this.save(); }
    const blind = this.blind.get(thread.id);
    if (blind && p.event.type === "turn_started" && (!replayed || blind.logged)) this.blind.delete(thread.id);
    if (p.event.type === "turn_finished") {
      // (unless another turn of the agent's runs, or a message has gone whose turn is still to begin: this end was in the log, late)
      const r = runningTurn(thread, "agent");
      if (!blind && (!replayed ? !r : was?.turn_id === p.turn_id)) this.liveRunning.delete(thread.id);
      if (this.runningId.get(thread.id) === p.turn_id) this.runningId.delete(thread.id);
      // (an end in the log: the queue goes on once that is all in)
      if (!replayed) this.goOn(thread);
      this.host.changed(true);
    } else if (!replayed && turn && !turn.outcome) {
      // (a live event of a turn the page didn't start here, or had as away: it is running)
      if (turn.away) delete turn.away;
      const began = !this.liveRunning.has(thread.id);
      this.liveRunning.add(thread.id);
      this.runningId.set(thread.id, p.turn_id);
      // (kept now, as other tabs are told of the turns running here as the chats are kept)
      if (began) this.save();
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
    // (the answer of a run before this one, still on its way: the wait is for this one's)
    if (typeof p?.instance === "string" && this.run?.before.has(p.instance)) return;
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
    const h = this.hold(thread, p.instance);
    h.running = running[0] as string | undefined;
    const liveBefore = (n: number) => { while (h.items.length && h.items[0].seq < n) { const x = h.items.shift()!; this.onLive(x.method, x.params); } };
    if (thread.agent_instance !== p.instance) this.newRun(thread, p.instance);
    // (a log that no longer reaches back: nor does it say which messages have had their turn)
    if ((p as { reset?: unknown }).reset === true) { this.unsure(thread); this.went.delete(thread.id); }
    const gap = thread.agent_gap, top = thread.agent_seq ?? 0;
    if (gap) thread.agent_seq = gap.after;
    for (const [i, e] of (p.events as Entry[]).entries()) {
      // (a message the page has is the person's: the log says it went, wherever its number is)
      const mine = e.method === "chat.message" ? thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === e.params.id) : undefined;
      const blind = this.blind.get(thread.id);
      if (blind && blind.id === e.params.id) blind.logged = true;
      if (mine) {
        delete mine.unsent;
        delete mine.unsent_why;
        if (mine.mode === "queued") mine.mode = "sent";
        if (this.waiting(thread).includes(mine)) this.setQueue(thread, this.waiting(thread).filter((x) => x !== mine));
      }
      liveBefore(e.seq);
      if (h.items[0]?.seq === e.seq) liveBefore(e.seq + 1);
      if (e.seq <= (thread.agent_seq ?? 0)) continue;
      const before = thread.entries.length;
      if (gap && this.outOfPlace(gap, e)) {
        // (in already, or it has no place now; but which message a turn answers is known only here, in the log's order)
        const event = e.params.event as { type?: unknown } | undefined, of = e.method === "turn.event" && event?.type === "turn_started" ? e.params.turn_id : undefined;
        const turn = of === undefined ? undefined : thread.entries.find((x): x is Turn => x.kind === "turn" && !x.here && x.turn_id === of);
        if (turn) this.begun(thread, turn);
        if (e.method === "chat.receipt" && e.params.state === "queued") this.goes(thread, e.params.id as string, true);
      }
      else if (e.method === "turn.event") this.agentEvent(thread, { ...e.params, seq: e.seq }, true);
      else if (e.method === "chat.receipt") this.onReceipt({ ...e.params, seq: e.seq }, true);
      else if (e.method === "chat.rejected") this.onReceipt({ ...rejection(e.params), seq: e.seq }, true);
      else {
        const m = e.params as { id: string; text: string };
        // (a message the person sent from another tab: shown as sent; never queued again, never sent again)
        if (e.method === "chat.message" && !mine) thread.entries.push({ kind: "user", id: m.id, text: m.text, mode: (e.params as { steer?: unknown }).steer === true ? "steer" : "sent", time: Date.now() });
        if (e.method === "chat.message" && (e.params as { steer?: unknown }).steer !== true)
          this.goes(thread, m.id, true, new Set((p.events as Entry[]).slice(i + 1).filter((x) => x.method === "chat.message" && x.params.steer === true).map((x) => x.params.id as string)));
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
      //  that exact turn, already in this thread: `running` never makes or binds another, D8); any other away turn,
      //  and any with a later one after it, can't go on, and ends interrupted, the safety net for an agent that ended it
      //  without the page seeing. So does one a part of the log left open, if the agent says it runs none and none is
      //  live)
      const none = "running" in p && !this.liveRunning.has(thread.id);
      const back = running[0] === undefined ? undefined : this.runs(thread, running[0]);
      const lastTurn = thread.entries.findLast((e) => e.kind === "turn" && !e.here);
      for (const e of thread.entries) if (e.kind === "turn" && !e.outcome && e !== back && !e.here && (e.away || (e.agent && (none || e !== lastTurn)))) this.emit(thread, e.turn_id, { type: "turn_finished", outcome: "interrupted" });
      // (an agent that doesn't say what it runs: the turn its log leaves open)
      if (!("running" in p) && runningTurn(thread, "agent")) this.liveRunning.add(thread.id);
      this.endHold(thread.id);
      this.goOn(thread);
    } else if (h.ask === "asked") {
      // (stopped early: ask again from the last number this page has)
      h.ask = "line";
    }
    this.askNext();
    this.save();
    this.host.changed(true);
  }

  /** The agent says it runs this turn: unless it ended here, the thread is running (Stop is for it, and its end moves the
   *  queue on), also with a turn the page has never seen, for which none is made. One that was away is back. */
  private runs(thread: Thread, id: string): Turn | undefined {
    const turn = thread.entries.find((e): e is Turn => e.kind === "turn" && !e.here && e.turn_id === id);
    if (turn?.left) this.left.set(thread.id, id);
    if (turn?.outcome) return turn;
    this.liveRunning.add(thread.id);
    this.runningId.set(thread.id, id);
    if (turn?.away) {
      delete turn.away;
      // (as an event of its own, so the page draws the turn as running again)
      this.emit(thread, id, { type: "turn_state", state: "running" }, true);
    }
    return turn;
  }

  /** Whether a late entry of the log is in already, or has no place left. The page keeps a turn's text joined, not by
   *  number, so what is missing inside a turn that went on here can't be put back. An artifact or a card is one thing
   *  with a newest state: its event goes in unless a later one of the same is in. */
  private outOfPlace(gap: Gap, e: { seq: number; method: string; params: Record<string, unknown> }): boolean {
    const last = (key: string) => gap.items?.find((i) => i.key === key)?.last ?? 0;
    if (e.method === "chat.receipt" || e.method === "chat.rejected") return last(receiptKey(e.params.id)) >= e.seq;
    if (e.method !== "turn.event") return false;
    const key = itemOf(e.params.turn_id, e.params.event as { type?: unknown; id?: unknown } | undefined);
    return (key !== undefined ? last(key) : gap.turns.find((g) => g.id === e.params.turn_id)?.last ?? 0) >= e.seq;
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
    const ran = this.liveRunning.size > 0;
    this.dropHeld();
    for (const thread of this.state.threads) {
      // (also one a part of its log began, the rest still to come, and one beside a turn of the page's own)
      const r = runningTurn(thread, "agent");
      if (!r || !(r.agent || this.liveRunning.has(thread.id))) continue;
      if (resumable && thread.agent_instance) this.setAway(thread, r);
      else this.emit(thread, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    }
    this.liveRunning.clear();
    this.runningId.clear();
    this.asked.clear();
    this.left.clear();
    // (what the agent didn't say it has: its log says, if it keeps one, once connected again)
    for (const [tid, q] of this.went) this.went.set(tid, resumable ? q.filter((x) => x.has || x.steer) : []);
    // (a message that waited for such a turn, in a chat whose agent runs in this page, waits for nothing now)
    for (const thread of [...this.state.threads]) if (this.host.inPage?.(thread)) this.goOn(thread); else this.ended(thread);
    // (kept now, as other tabs are told that nothing of the agent's runs here any more; an attempt to connect that failed
    //  changes nothing and writes nothing: in the classic page a write is every chat, over what another tab wrote)
    if (ran) this.save();
  }
}
