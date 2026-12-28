// The agents chat's conversation, apart from any page that draws it (the Agents page, and the chat panel to come): the
// threads, the person's messages and their queue, the paired agent's turns and permission cards, and a scripted turn
// where the page offers one. Drawing, persistence and the page's words are the host's, passed in.
import { messageKey, splitPreface, withPreface } from "./preface";
import { apply, awayTurn, chatAgent, dropWithheldInputs, newThread, type Draft, type Gap, type RunPlace, type Thread, type Turn, type TurnEvent, type UserEntry } from "./events";
import { priced } from "./prices";
import { UNTITLED, isNamed, retitle, titled, titleOf } from "./title";
import { putRuns, runsOf } from "./thread-merge";
import type { AgentPairing } from "../agent-pair";
import { PermissionCards } from "../agent-cards";
import { digestGate, DIGEST_CHARGE } from "../agent-gate";

// The rules for a conversation with an agent that keeps a log:
//  1. What comes is of one run of the agent, over one connection (`run`). As soon as either changes, all that waits is
//     dropped and every log is asked for anew: no event, number or answer of an earlier run says anything in a later one.
//  2. A live event is applied once: only if its number is above the thread's last (agent_seq). What was missed before
//     that comes from the log alone (agent_gap).
//  3. Nothing the person wrote is sent while the thread's log is awaited, nor while a turn is running, on the page or by
//     the agent's word (goOn is the only way out of the queue).
//  4. A message that waits is written for one agent, and one run of it (UserEntry.to). It goes to no other by itself (may),
//     and to that one only over the connection it was written over, or once that same run's log, asked over the connection
//     there is now, says it hasn't gone (sure). Else it waits, or is left to the person, who can send or remove it.
//  5. A message that couldn't go is never kept as sent (notGone).
//  6. A chat may have two turns running, the paired agent's (liveRunning) and one the page runs itself (local, `here`),
//     when it has just changed from one to the other. What the paired agent says is about its own turns alone; the queue
//     waits for both.
//  7. The kept chats may be merged with what another tab of this browser wrote (merged): a message it sent has left this
//     tab's queue too; one waiting there is taken over only by a tab connected to the agent it was written for, as in 4. What
//     a merge says of the agent's turns that this connection didn't is asked of the log.
//  8. Two tabs may be connected to two agents at once. The chat keeps its place in the log of each run (cursor); which run a
//     tab is connected to is known to that tab alone, and it says nothing of the other agent's turns (foreign).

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
   *  without interrupting it; false when it can't take it now (then it is queued); a promise: whether its agent was
   *  given it, once that's known */
  steer?(text: string): boolean | Promise<boolean>;
}

export interface SessionHost {
  /** the kept threads, or null for a first visit (or a format this can't read) */
  load(): Saved | null;
  /** keep them (the session calls it after every change; the host may debounce) */
  store(s: Saved): void;
  /** the page's pairing with an agent, if any */
  pairing(): AgentPairing | null;
  /** a scripted turn for a prompt, where the page has one */
  demo?(prompt: string, emit: (d: Draft) => void, chat?: string, opened?: OpenFiles, by?: () => string | null, zone?: string | null): LocalTurn;
  /** the files open beside a chat now, for an agent that is told them: taken as the person sends a message and given to
   *  its turn (demo), which may start later, once a running one has ended */
  opened?(chat: string): OpenFiles | undefined;
  /** the time zone the person is in as they send a message (null: not known), given to the turn that answers it, wherever they
   *  are once it starts */
  zone?(): string | null;
  /** who sends a message in a chat now, given to the turn that answers it; none: nobody asks */
  sender?(chat: string): (() => string | null) | undefined;
  /** the name of a real agent that answers the local turns (the /linux/ prototype's Claude in browser), else the demo */
  /** the in-browser agent of a chat (by its id), or null: none, or not this page's prototype */
  localAgent?(threadId: string): string | null;
  /** whether a thread may still be answered by the scripted turn (never once a real agent was in it) */
  mayDemo(t: Thread): boolean;
  /** a chat whose agent runs in this page (demo answers it), whatever is connected: its messages never go to the paired
   *  agent */
  inPage?(t: Thread): boolean;
  /** a chat that isn't this browser's: kept and run on one of the person's hosts (page/host-agents.ts), by its id; it's
   *  never among the session's threads, nor stored with them */
  hosted?(id: string): Thread | null;
  /** how such a chat is run: its host's, never the paired agent's nor this page's; null for this browser's own chats */
  remote?(t: Thread): RemoteChat | null;
  /** what other tabs of this browser run now, where they share the kept chats: their turns' ids, and their chats' */
  elsewhere?(): ReadonlySet<string>;
  /** a turn of this browser's whose page ended without a word, as one the browser ended itself */
  cutOff?(turn_id: string): boolean;
  /** an event was applied to a thread (the page draws it, opens an artifact, ...); `replayed`: it came from the agent's
   *  log after a reconnect, not live (the page records it but doesn't move the pane for it) */
  emitted(thread: Thread, d: Draft, replayed?: boolean): void;
  /** what the composer shows changed (running, queued); `all`: the thread and its list too */
  changed(all: boolean): void;
  /** a message didn't go to the agent: it's over the connection's limit, or the agent is gone */
  notSent(why: "over" | "disconnected"): void;
  /** What to tell the agent in front of the person's next message, taken once (the Agents page: task updates since
   *  its last message); none: null */
  preface?(thread: Thread): { text: string; /** it went, with the message of this key (preface.ts) */ sent?(key: string): void; done(ok: boolean): void } | null;
  /** A message with such a note, maybe one a page before this one sent, was taken by the agent (its turn began, or it says
   *  so) or refused. */
  prefaceEnd?(key: string, ok: boolean): void;
}

/** A chat on one of the person's hosts, as the session needs it. */
export interface RemoteChat {
  running(): boolean;
  /** the person's message, sent to the host as the composer says: false when it can't be taken (the draft stays) */
  submit(text: string, mode: UserEntry["mode"]): boolean;
  interrupt(): void;
}

/** What says that a message waiting hasn't gone, beside a connection (ChatSession.sure). */
const HERE = { here: true }, CHOSEN = { chosen: true }, WRITTEN = { written: true };
const bound = (e: UserEntry) => JSON.stringify([e.v ?? 0, e.to?.agent, e.to?.run, e.to?.here]);
const agentName = (p: AgentPairing) => p.hello?.agent?.name ?? "agent";
const id = () => Math.random().toString(36).slice(2, 10);
/** Live messages kept back for one thread while its log is asked for, at most; how long they wait for it (ms); how long
 *  before what didn't go is tried again (ms); and how many logs are asked for at once. */
export const HELD_MAX = 1000, HELD_MS = 30_000, AGAIN_MS = 1000, ASKS = 32;
/** How long till a chat another tab runs a turn in is looked at again (ms): a tab that is gone without a word is said to
 *  run it for LIVE_MS (thread-store.ts). */
export const ELSEWHERE_MS = 95_000;
interface Live { method: string; params: unknown; seq: number }
/** A thread's wait for its log: from which run of the agent; whether it is still in line to be asked for, asked, or was
 *  refused (then what comes live isn't kept back); and what came live meanwhile, by number. */
interface Held {
  /** the messages of this page's chat its log has */
  has?: Set<UserEntry>;
  /** how far its log was read */
  read?: number;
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
  /** a part of the log said that it doesn't reach back to where the chat was: it can't say what hasn't gone */
  reset?: true;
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
  private readonly zoneAt = new WeakMap<UserEntry, string | null>(); // …and the person's time zone
  private readonly sentBy = new WeakMap<UserEntry, () => string | null>(); // who sent it
  private readonly liveRunning = new Set<string>(); // threads with a turn of the paired agent running, as far as the agent has said
  private readonly runningId = new Map<string, string>(); // (which turn that is, by thread, once the agent has said)
  private readonly atEnd = new Map<string, () => void>(); // what stopThen does as a thread's turn ends
  /** what comes now is applied before the log's earlier messages (beforeLog): which turn was the last isn't known till those
   *  are in */
  private early = false;
  /** the connection and the run of the agent the page follows (undefined: an agent without a log), and the runs before
   *  it over the same connection */
  private run: { pairing: AgentPairing; instance: string | undefined; name: string; before: Set<string> } | undefined;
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
  private readonly again = new Set<string>(); // (threads whose next message is tried again in a moment: refused, or perhaps another tab's to send)
  private askAgain: ReturnType<typeof setTimeout> | undefined;
  private readonly over = new Set<string>(); // (threads with what the agent's run before this one, over the same connection, ran: over)
  private readonly theirs = new Set<string>(); // (threads another tab runs a turn in, to be looked at again)
  private lookAgain: ReturnType<typeof setTimeout> | undefined;
  /** what is known to say that a message waiting here hasn't gone: the connection it was written over or whose log says so
   *  (`run`), HERE (written in this page, for an agent in it), or CHOSEN, the person's own Send. (WRITTEN: written in this
   *  page with no one connected, which says nothing to an agent) */
  private readonly sure = new Map<string, object>();
  /** what `sure` said of a message as the person wrote it, or sent it, in this tab */
  private readonly fresh = new WeakMap<UserEntry, object>();
  /** what the person chose with Send (CHOSEN), by message: whom it was for then, as last said (bound) */
  private readonly chose = new Map<string, string>();
  private readonly logged = new Set<string>(); // (threads whose log is in, or given up, over this connection)
  private together = 0; // (changes under way that are kept as one, atOnce)
  private unkept = false;
  private pageOver = false; // (end)
  private paused = false; // (pause)

  /** the kept chats held what may not be kept (dropWithheldInputs): written again without it, once the host can draw */
  private readonly rewrite: boolean = false;

  constructor(private readonly host: SessionHost) {
    const kept = host.load();
    if (kept && Array.isArray(kept.threads) && kept.threads.length > 0) {
      this.state = kept;
      this.rewrite = kept.threads.map(dropWithheldInputs).includes(true);
    }
    else {
      const t = newThread(id(), UNTITLED);
      this.state = { threads: [t], current: t.id };
    }
    // (the messages that were waiting when the page closed wait again, in the same order; a chat kept from before
    //  title.ts called "hi", though more was said in it since, gets its title)
    for (const t of this.state.threads) {
      retitle(t);
      if (!Array.isArray(t.queue)) continue;
      const users = t.entries.filter((e): e is UserEntry => e.kind === "user");
      this.setQueue(t, t.queue.flatMap((q) => users.find((e) => e.id === q) ?? []));
      for (const e of this.waiting(t)) e.mode = "queued";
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
      if (this.orphans(t, skip) || skip?.(t.id)) { this.look(t); this.queues.delete(t.id); continue; }
      this.unnamed(t);
      if (this.host.inPage?.(t)) this.goOn(t);
    }
    if (this.rewrite) this.save();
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
      // (a page's word: a tab that ran it may yet say how it ended)
      if (!resumes || this.host.inPage?.(t)) { r.left = true; if (this.host.cutOff?.(r.turn_id)) r.cutOff = true; r.v = (r.v ?? 0) + 1; }
      if (resumes && !r.left) this.setAway(t, r);
      else this.emit(t, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    }
    return theirs;
  }
  /** Whether another tab of this browser runs a turn in the thread now. */
  busyElsewhere(t: Thread, elsewhere = this.host.elsewhere?.()): boolean {
    const busy = !!elsewhere?.size && (elsewhere.has(t.id) || t.entries.some((e) => e.kind === "turn" && !e.outcome && elsewhere.has(e.turn_id)));
    if (busy) this.look(t);
    return busy;
  }
  /** Whether this turn is one another tab runs, by its own connection: nothing this tab's says, or its end, ends it. */
  private runsThere(t: Thread, r: Turn, elsewhere = this.host.elsewhere?.()): boolean {
    if (!elsewhere?.has(r.turn_id) || this.turnsHere(t).includes(r.turn_id)) return false;
    this.look(t);
    return true;
  }
  /** Look at a thread another tab runs a turn in again in a while, as if that tab had written: it may be gone. */
  private look(t: Thread) {
    this.theirs.add(t.id);
    this.lookAgain ??= setTimeout(() => this.lookNow(), ELSEWHERE_MS);
  }
  /** Look at them now: a tab is known to be gone. */
  lookNow() {
    clearTimeout(this.lookAgain);
    this.lookAgain = undefined;
    const ids = [...this.theirs];
    this.theirs.clear();
    this.merged(ids);
    this.host.changed(true);
  }

  /** The chat's agent is another now (the person chose one that runs in this page, or stopped using it): what they wrote
   *  here for the last one, and hasn't gone, is for it now, and goes if nothing runs. */
  agentChanged(t: Thread) {
    const now = this.whom(t);
    // (not one written over a connection that is gone: another tab may have sent it since, or do so now. Nor does one written
    //  with no one connected go while another tab is at work there (ready))
    if (now) for (const e of this.waiting(t)) { const by = this.sure.get(e.id); if (by && (by === this.run ? this.live() : by === HERE || by === CHOSEN || by === WRITTEN)) this.address(e, now, this.fresh.get(e) === by && by !== WRITTEN); }
    this.save();
    this.lastRunOver(t);
    this.goOn(t);
  }
  /** Who a message written in the chat now is for, and what says it hasn't gone; undefined: no one is connected. */
  private whom(t: Thread): { to: NonNullable<UserEntry["to"]>; by: object } | undefined {
    if (this.host.inPage?.(t)) return { to: { here: true }, by: HERE };
    this.follow();
    if (this.live() && this.run) return { to: { agent: this.run.name, ...(this.run.instance !== undefined ? { run: this.run.instance } : {}) }, by: this.run };
    return this.host.demo && this.host.mayDemo(t) && !this.isAway(t) ? { to: { here: true }, by: HERE } : undefined;
  }
  private address(e: UserEntry, { to, by }: { to: NonNullable<UserEntry["to"]>; by: object }, fresh = true) {
    if (JSON.stringify(e.to) !== JSON.stringify(to)) { e.to = to; e.v = (e.v ?? 0) + 1; }
    this.sure.set(e.id, by);
    if (fresh) this.fresh.set(e, by); else this.fresh.delete(e);
  }
  /** Whether a message waiting here may go now by itself (rule 4), as far as whom it is for goes. */
  private may(t: Thread, e: UserEntry): boolean {
    const by = this.sure.get(e.id);
    if (this.host.inPage?.(t) || !this.live()) return !!e.to?.here && by === HERE;
    if (!e.to || e.to.here || !this.run || e.to.agent !== this.run.name) return false;
    return by === CHOSEN || (by === this.run && e.to.run === this.run.instance);
  }
  /** A chat whose agent runs in this page doesn't wait for the paired agent's log to hear that a turn of its last run is
   *  over. */
  private lastRunOver(t: Thread) {
    const instance = this.resumable();
    if (!instance || !this.host.inPage?.(t)) return;
    // (also where the chat has gone on with another agent, in another tab)
    this.runOver(t);
    if (!t.agent_instance || this.cursor(t, instance) || this.others(t)) return;
    this.newRun(t, instance);
    this.save();
    this.goOn(t);
  }

  /** The chat's place in the log of a run it has followed. */
  private cursor(t: Thread, instance: string | undefined): RunPlace | undefined {
    return instance === undefined ? undefined : t.agent_instance === instance ? t : t.agent_runs?.[instance];
  }
  /** Whether the chat was last with a paired agent of another name than the one connected here. */
  private others(t: Thread): boolean {
    const was = chatAgent(t);
    return was !== undefined && this.run !== undefined && was !== this.run.name;
  }
  /** Whether a turn is another paired agent's than the one connected here (or last connected). */
  private foreign(e: Turn): boolean {
    return !e.here && e.agent !== undefined && this.run !== undefined && e.agent !== this.run.name;
  }
  /** The last turn of the agent connected here, if it is running, or if it is away. */
  private lastOwn(t: Thread): Turn | undefined {
    return t.entries.findLast((e): e is Turn => e.kind === "turn" && !e.here && !this.foreign(e));
  }
  private running(t: Thread): Turn | undefined {
    const e = this.lastOwn(t);
    return e && !e.outcome && !e.away ? e : undefined;
  }
  private away(t: Thread): Turn | undefined {
    // (with no one connected, whoever's it is)
    if (!this.live()) return awayTurn(t);
    const e = this.lastOwn(t);
    return e && !e.outcome && e.away ? e : undefined;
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
    for (const e of this.queues.get(id) ?? []) this.sure.delete(e.id);
    this.logged.delete(id);
    this.liveRunning.delete(id);
    for (const m of [this.over, this.local, this.runningId, this.asked, this.left, this.atEnd, this.queues]) m.delete(id);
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
      const was = this.waiting(t), waiting = was.filter((e) => e.mode === "queued" && !e.unsent && t.entries.includes(e));
      if (waiting.length < was.length) {
        for (const e of was) if (!waiting.includes(e)) this.sure.delete(e.id);
        this.queues.set(id, waiting);
      }
      // (nor does the person's Send here say anything of one that tab has since given another agent, or run)
      for (const e of waiting) if (this.sure.get(e.id) === CHOSEN && this.chose.get(e.id) !== bound(e)) { this.sure.delete(e.id); this.fresh.delete(e); }
      // (the agent's turn here has ended, by that tab's copy, further on in the agent's log than this one: its own end,
      //  should it still come, says nothing new)
      const r = this.runningId.get(id);
      if (r !== undefined && t.entries.some((e) => e.kind === "turn" && e.turn_id === r && e.outcome && !e.left)) {
        this.runningId.delete(id);
        if (!this.blind.has(id)) this.liveRunning.delete(id);
      }
      // (one that runs here does, whatever a tab that didn't know it wrote)
      for (const e of t.entries) if (e.kind === "turn" && (e.away || e.left) && this.turnsHere(t).includes(e.turn_id)) {
        for (const k of ["away", "left", "outcome", "finished"] as const) delete e[k];
        e.state = "running";
        e.v = (e.v ?? 0) + 1;
        this.save();
      }
      if (this.liveRunning.has(id)) this.runningLast(t);
      // (that tab may have changed the chat's agent)
      this.lastRunOver(t);
      if (!this.busyElsewhere(t, elsewhere)) {
        // (a turn that ran in a tab gone since: as one that ran as this page was closed)
        this.orphans(t);
        this.unnamed(t);
        // (what this connection hasn't said: a chat of the agent's it never asked about, a gap that tab left, a turn not
        //  running here, a message waiting there. The log says how each is)
        const more = this.live() && !this.host.inPage?.(t) && this.adopt(t);
        const away = t.entries.some((e) => e.kind === "turn" && !e.here && !e.outcome && e.away && !this.foreign(e));
        if (instance && this.marked(t) && !this.held.has(id) && (more || !this.logged.has(id) || this.cursor(t, instance)?.agent_gap || away)) this.hold(t, instance);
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
    if (at >= 0) for (const e of t.entries.slice(at + 1)) if (e.kind === "turn" && !e.here && (e.agent || e.away) && !this.foreign(e)) {
      over.add(e);
      const u = e.answers === undefined ? undefined : t.entries.slice(at + 1).find((x) => x.kind === "user" && messageKey(x.id) === messageKey(e.answers!));
      if (u) over.add(u);
    }
    if (!over.size) return;
    // (its place is where it is put)
    for (const e of over) delete e.pos;
    t.entries = [...t.entries.slice(0, at), ...t.entries.filter((e) => over.has(e)), ...t.entries.slice(at).filter((e) => !over.has(e))];
    this.save();
  }
  /** The messages waiting in the kept chat that aren't this session's (queued in another tab, or before this page) wait
   *  here from now on, but for those written for another agent than the one connected here: each goes only once this
   *  agent's log says it hasn't gone. Whether there were any. */
  private adopt(t: Thread): boolean {
    // (what waits in the kept chats is the next page's to send, once this one is over)
    if (this.pageOver) return false;
    const own = this.waiting(t), more = this.queued(t, own).filter((e) => this.host.inPage?.(t) || e.to?.agent === undefined || e.to.agent === this.run?.name);
    if (more.length) this.queues.set(t.id, [...own, ...more]);
    return more.length > 0;
  }
  /** The messages waiting in the kept chat beside these. */
  private queued(t: Thread, own: UserEntry[]): UserEntry[] {
    return (t.queue ?? []).flatMap((q) => (own.some((e) => e.id === q) ? [] : t.entries.find((e): e is UserEntry => e.kind === "user" && e.id === q && e.mode === "queued" && !e.unsent) ?? []));
  }
  /** Whether the chat's place in the agent's log is this session's: it is connected to the run the chat follows. */
  follows(t: Thread): boolean {
    return !!t.agent_instance && t.agent_instance === this.resumable();
  }
  /** The turns running in this session: the page's own, and the paired agent's as this connection says (never guessed
   *  from what is open in the chat: another tab's agent may have a turn there). */
  turnsHere(t: Thread): string[] {
    const own = this.local.get(t.id)?.turn_id, agent = this.liveRunning.has(t.id) ? this.runningId.get(t.id) : undefined;
    return [own, agent].filter((x): x is string => x !== undefined);
  }
  /** A wait for the log of a chat that is gone ends: its place among those asked for is another's. */
  private dropGone() {
    const some = this.held.size + this.gaveUp.size + this.blind.size;
    if (!some) return;
    let there = 0;
    for (const t of this.state.threads) there += +this.held.has(t.id) + +this.gaveUp.has(t.id) + +this.blind.has(t.id);
    if (there === some) return;
    const all = new Set(this.state.threads.map((t) => t.id));
    for (const m of [this.held, this.gaveUp, this.blind]) for (const id of [...m.keys()]) {
      if (all.has(id)) continue;
      if (m === this.held) this.endHold(id);
      m.delete(id);
    }
  }

  private setAway(t: Thread, r: Turn) {
    r.away = true;
    r.v = (r.v ?? 0) + 1;
    this.save();
    this.host.changed(true);
  }

  /** The thread's agent turns that haven't ended can't go on (another run of the agent, or one without a log): they end
   *  interrupted here. */
  private endTurns(t: Thread) {
    // (one that runs in this page goes on, as one of another agent's or in another tab)
    const elsewhere = this.host.elsewhere?.(), own = this.turnsHere(t);
    for (const e of [...t.entries]) if (e.kind === "turn" && !e.outcome && (e.agent || e.away) && !e.here && !this.foreign(e) && (own.includes(e.turn_id) || !elsewhere?.has(e.turn_id))) this.emit(t, e.turn_id, { type: "turn_finished", outcome: "interrupted" });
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
    if (was?.instance && was.instance !== instance) { before.add(was.instance); for (const id of [...this.liveRunning, ...this.left.keys()]) this.over.add(id); }
    if (instance) before.delete(instance);
    this.run = was && was.instance === instance ? was : { pairing, instance, name: agentName(pairing), before };
    this.dropHeld();
    const elsewhere = this.host.elsewhere?.();
    for (const t of this.state.threads) {
      // (what waits there from another tab too, unless that tab runs a turn there, or an agent in the page answers it)
      if (!this.host.inPage?.(t) && !this.busyElsewhere(t, elsewhere)) this.adopt(t);
      if (!this.marked(t)) {
        // (none of an agent's yet, so there is no log to ask for: a message waiting since before is left to the person)
        if (this.waiting(t).length) { this.goOn(t); this.host.changed(true); }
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
      this.run = { pairing, instance: this.resumable(), name: agentName(pairing), before: new Set() };
    } else if (this.run.instance !== this.resumable()) this.resume();
  }

  /** Ask for the logs next in line, the chat shown first, then those with a turn or a message waiting. An ask that can't
   *  go now is tried again; till then the chats in line show what comes live at once, and only their queues wait. */
  private askNext() {
    this.follow();
    this.dropGone();
    const pairing = this.host.pairing();
    if (!pairing || !this.resumable()) return;
    if (!this.held.size) return;
    let asked = 0, line: { t: Thread; h: Held; rank: number }[] = [];
    for (const h of this.held.values()) if (h.ask === "asked") asked++;
    if (asked >= ASKS || asked === this.held.size) return;
    for (const t of this.state.threads) {
      const h = this.held.get(t.id);
      if (h && h.ask !== "asked") line.push({ t, h, rank: t.id === this.state.current ? 0 : this.isAway(t) || this.waiting(t).length ? 1 : 2 });
    }
    line = [0, 1, 2].flatMap((r) => line.filter((x) => x.rank === r));
    for (const { t, h } of line) {
      if (asked >= ASKS) return;
      // (its time from its first request, not from joining the line: so a message kept back in line and then for the
      //  answer waits less than twice HELD_MS)
      if (!h.requested) {
        h.requested = true;
        clearTimeout(h.text);
        h.text = setTimeout(() => this.timeOver(t, h), HELD_MS);
      }
      // (from before anything applied without the log; of a run the chat hasn't followed, the agent says so itself)
      const own = this.cursor(t, h.instance), from: RunPlace = own ?? t, run = own ? h.instance : t.agent_instance;
      // (and from before a message that nothing says came: what the agent wrote since came live, its place with it)
      const on = own ? this.unheard(t, h).flatMap((e) => { const w = this.went.get(e); return w?.run === h.instance ? [w.seq] : []; }) : [], since = on.length ? [h.read ?? Math.min(...on)] : [];
      if (pairing.notifyWhy("chat.resume", { conversation: t.id, after: Math.min(from.agent_gap?.after ?? from.agent_seq ?? 0, ...since), ...(run ? { instance: run } : {}) }) !== "ok") {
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
    const c = this.at(t, instance);
    if (x.seq <= (c.agent_seq ?? 0)) return;
    const gap = (c.agent_gap ??= { after: c.agent_seq ?? 0, turns: [] });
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
    gap.top = c.agent_seq;
    this.save();
  }
  /** The log isn't coming (not as it should be, or not in time): what waited is applied as it came. What it would have
   *  said of the queue isn't known either: a message waiting since before this page is left to the person. */
  private release(t: Thread) {
    const h = this.endHold(t.id);
    if (!h) return;
    this.gaveUp.add(t.id);
    this.logged.add(t.id);
    this.unproved(t, h.instance);
    this.runOver(t);
    // (its turns were an earlier run's: whatever the log would have said, they can't go on)
    if (t.agent_instance && !this.cursor(t, h.instance) && !this.others(t)) this.newRun(t, h.instance);
    for (const x of h.items) this.onLive(x.method, x.params);
    // (a part of the log did come: the turn it says runs does, unless its end came live)
    if (h.running !== undefined) this.runs(t, h.running);
    delete this.cursor(t, h.instance)?.agent_gap;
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
    this.logged.clear();
    clearTimeout(this.askAgain);
    this.askAgain = undefined;
  }
  /** Whether the thread is still one of the chats (the person may have deleted it meanwhile). */
  private has(t: Thread): boolean {
    return this.state.threads.includes(t);
  }

  current(): Thread {
    return this.chat(this.state.current) ?? this.state.threads[0];
  }
  /** A chat by its id: this browser's, or one on a host. */
  chat(id: string): Thread | undefined {
    return this.state.threads.find((t) => t.id === id) ?? this.host.hosted?.(id) ?? undefined;
  }
  /** a new, empty chat, made current */
  newThread(): Thread {
    const t = newThread(id(), UNTITLED);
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
    if (this.together) this.unkept = true;
    else this.host.store(this.state);
  }
  /** Changes that are one, kept once, as they are at its end: no other tab sees a message gone from the queue and nothing
   *  running, nor one said to be sent that couldn't go. */
  private atOnce<T>(f: () => T): T {
    this.together++;
    try { return f(); } finally { if (!--this.together && this.unkept) { this.unkept = false; this.save(); } }
  }

  live(): boolean {
    return this.host.pairing()?.state === "granted";
  }
  isRunning(t: Thread): boolean {
    const r = this.host.remote?.(t);
    if (r) return r.running();
    return this.local.has(t.id) || this.liveRunning.has(t.id) || (this.left.has(t.id) && !this.host.inPage?.(t));
  }
  /** Whether the thread waits for a turn that is away: the paired agent's last one, not connected; there is no one to
   *  stop. Not while the page runs a turn of its own there, nor in a chat whose agent runs in this page. */
  isAway(t: Thread): boolean {
    if (this.host.remote?.(t)) return false;
    return !this.local.has(t.id) && !this.host.inPage?.(t) && !!this.away(t);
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
    if (this.host.remote?.(t)) return false;
    return !this.live() && !this.host.mayDemo(t);
  }
  /** whether a message may be taken now: connected (or a demo chat), or the chat's last turn is away, when the message
   *  waits in the queue for that turn's end, which the agent's log says once the page is connected again */
  canSend(t: Thread): boolean {
    return !this.inert(t) || this.isAway(t);
  }

  /** An event, applied to its thread and kept. */
  emit(thread: Thread, turn_id: string, d: Draft, replayed = false, seq?: number | "page") {
    // (what a turn used is kept with what it came to by the prices of the day)
    const e = { ...(d.type === "turn_usage" ? priced(d) : d), seq: thread.applied_seq + 1, turn_id } as TurnEvent;
    // (what the agent goes on to say in a turn the page ended by itself goes in, and the turn stays ended)
    const left = thread.entries.findLast((x): x is Turn => x.kind === "turn" && x.turn_id === turn_id && !!x.left && !!x.outcome), end = left && { state: left.state, outcome: left.outcome, finished: left.finished };
    if (left) delete left.outcome;
    apply(thread, e);
    if (left) Object.assign(left, end);
    if (d.type === "turn_started") {
      const turn = thread.entries.findLast((x): x is Turn => x.kind === "turn" && x.turn_id === turn_id);
      for (const id of this.steeredEarly.get(turn_id) ?? []) if (turn && !turn.parts.some((p) => p.kind === "steer" && p.id === id)) turn.parts.push({ kind: "steer", id });
      this.steeredEarly.delete(turn_id);
    }
    // (which event it is: of two copies of the turn, the one with the later is further on. What the page says of an
    //  agent's turn by itself isn't one of its events)
    if (seq !== undefined) {
      const n = seq === "page" ? e.seq : seq, turn = thread.entries.findLast((x): x is Turn => x.kind === "turn" && x.turn_id === turn_id);
      if (turn) turn.seq = Math.max(turn.seq ?? 0, n);
      const art = d.type === "artifact" ? thread.artifacts.find((a) => a.id === d.id) : undefined;
      if (art) art.seq = n;
    }
    // (a turn of the agent's ended: a steer still waiting for its receipt is no longer said to be on its way)
    if (d.type === "turn_finished" && this.local.get(thread.id)?.turn_id !== turn_id) for (const x of thread.entries) if (x.kind === "user" && x.mode === "steer" && x.receipt !== "delivered" && x.receipt !== "rejected" && x.receipt !== "queued") x.settled = true;
    this.host.emitted(thread, d, replayed);
    this.save();
  }

  /** The steers the page's own turns took before they said they had begun (their agent's code still loading): marked in
   *  the turn as it begins, by its id. */
  private steeredEarly = new Map<string, string[]>();
  /** A steer delivered: marked in the parts of the turn it went into, so the turn shows it in its place. That is the turn
   *  the receipt names; without one, the paired agent's last turn, if it still runs, of those that hadn't begun after the receipt (one
   *  numbered `seq` in a log that came late). */
  private steeredInto(thread: Thread, entry: UserEntry, named?: unknown, seq = Infinity) {
    const later = new Set((this.cursor(thread, this.resumable())?.agent_gap?.turns ?? []).filter((g) => g.from !== undefined && g.from > seq).map((g) => g.id));
    // (before the log's earlier messages are in, which turn was its last isn't known, but for one that came live)
    const c = this.early ? this.cursor(thread, this.resumable()) : undefined, live = c && new Set(c.agent_gap?.turns.map((g) => g.id));
    const turns = thread.entries.filter((e): e is Turn => e.kind === "turn" && !later.has(e.turn_id) && (typeof named === "string" || !live || live.has(e.turn_id)));
    const turn = typeof named === "string" ? turns.find((e) => e.turn_id === named) : turns.findLast((e) => !e.here && !this.foreign(e));
    if (turn && (named !== undefined || !turn.outcome) && !turn.parts.some((p) => p.kind === "steer" && p.id === entry.id)) turn.parts.push({ kind: "steer", id: entry.id });
  }

  /** Whether a message to this thread now can steer its running turn: the turn is the paired agent's, running, and
   *  that agent said it takes steers (chat.steer). */
  canSteer(thread: Thread): boolean {
    const r = this.host.remote?.(thread);
    if (r) return r.running();
    // (a local agent's running turn that takes steers: the /linux/ prototype's agent in browser)
    if (this.localSteer(thread)) return true;
    // (a chat whose agent now runs in this page: never a steer to the paired agent, whose turn may still be ending)
    if (this.host.inPage?.(thread)) return false;
    return this.live() && this.liveRunning.has(thread.id) && !this.away(thread) && !!this.host.pairing()?.hello?.features?.includes("chat.steer");
  }
  /** The page's own turn there, if it takes steers and is still the chat's agent's (not one the person has just changed
   *  the chat from, whose turn is ending). */
  private localSteer(thread: Thread) {
    const own = this.local.get(thread.id);
    return own?.turn.steer && own.agent === (this.host.localAgent?.(thread.id) ?? null) ? own : undefined;
  }

  /** The person's message in the current thread: false when it can't be taken (the draft stays). */
  submit(text: string, mode: UserEntry["mode"]): boolean {
    return this.atOnce(() => this.submit1(text, mode));
  }
  private submit1(text: string, mode: UserEntry["mode"]): boolean {
    text = text.trim();
    if (!text) return false;
    const thread = this.current();
    const remote = this.host.remote?.(thread);
    if (remote) return remote.submit(text, mode);
    if (mode !== "note" && !this.canSend(thread)) return false;
    // (one that waits there from a page that is gone is said to be not sent before this one goes ahead of it)
    if (mode !== "note") this.strays(thread);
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
    if (mode !== "note") { const a = this.host.localAgent?.(thread.id); if (a) entry.agent = a; const o = this.host.opened?.(thread.id); if (o) this.openedAt.set(entry, o); if (this.host.zone) this.zoneAt.set(entry, this.host.zone()); this.from(thread, entry); }
    thread.entries.push(entry);
    // (whom it is for, while it waits: the agent there is now, or the one whose turn is away)
    const now = this.whom(thread), r = now ? undefined : this.away(thread);
    if (now) this.address(entry, now);
    else if (mode === "queued") { this.sure.set(entry.id, WRITTEN); this.fresh.set(entry, WRITTEN); entry.to = { agent: r?.agent ?? chatAgent(thread), ...(thread.agent_instance ? { run: thread.agent_instance } : {}) }; }
    delete entry.v;
    const own = mode === "steer" ? this.localSteer(thread) : undefined;
    if (own) {
      // (into the local agent's running turn, never interrupting it; if it can't take it now, it runs next)
      const took = own.turn.steer!(entry.text), into = (e: UserEntry) => {
        e.receipt = "delivered";
        if (thread.entries.some((x) => x.kind === "turn" && x.turn_id === own.turn_id)) this.steeredInto(thread, e, own.turn_id);
        else this.steeredEarly.set(own.turn_id, [...(this.steeredEarly.get(own.turn_id) ?? []), e.id]);
      };
      if (took === true) into(entry);
      else if (took) {
        // (said to be delivered once it is: till then it's one of those that haven't gone, on its way, so a copy of the
        //  chat kept meanwhile, or another tab's, never says more)
        entry.mode = "queued";
        entry.steers = true;
        void took.catch(() => false).then((ok) => this.atOnce(() => {
          const e = this.has(thread) ? thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === entry.id && !!x.steers) : undefined;
          if (!e) return;
          if (!ok) return this.leave(thread, [e], "turn");
          delete e.steers;
          e.mode = "steer";
          this.gone(e);
          into(e);
          this.save();
          this.host.changed(true);
        }));
      }
      else { entry.mode = "queued"; this.setQueue(thread, [...this.waiting(thread), entry]); }
    } else if (mode === "steer") {
      // (into the running turn, never interrupting it: the agent's receipts say what became of it)
      const pairing = this.host.pairing();
      const sent = pairing && this.message(pairing, thread, entry);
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
      entry.ahead = entry.time;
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
    if (entry.mode !== "queued") this.gone(entry);
    retitle(thread);
    this.save();
    return true;
  }
  /** A message that has gone, or waits for no one: whom it was for says nothing more. */
  private gone(entry: UserEntry) {
    delete entry.to;
    delete entry.ahead;
    this.sure.delete(entry.id);
  }

  /** Whoever is here sends it, now. */
  private from(thread: Thread, entry: UserEntry) {
    const by = this.host.sender?.(thread.id);
    if (by) this.sentBy.set(entry, by);
  }

  /** The paired agent has a message the page has as the person's, by its log or by a turn it runs for it: it waits no more. */
  private taken(thread: Thread, entry: UserEntry) {
    delete entry.unsent;
    delete entry.unsent_why;
    if (entry.mode === "queued") entry.mode = "sent";
    this.gone(entry);
    // (one that waits in another tab too: a page opened later would have it wait again)
    if (this.waiting(thread).includes(entry) || thread.queue?.includes(entry.id)) this.setQueue(thread, this.waiting(thread).filter((x) => x !== entry));
  }

  private startLocal(thread: Thread, entry: UserEntry) {
    // (the paired agent's turn that is away, in a chat answered in the page: no agent here will say how it went, so it
    //  ends interrupted)
    if (this.host.inPage?.(thread) && awayTurn(thread)) {
      for (const r of [...thread.entries]) if (r.kind === "turn" && r.away && !r.outcome) {
        r.left = true;
        r.v = (r.v ?? 0) + 1;
        this.emit(thread, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
      }
      this.endTurns(thread);
    }
    this.gone(entry);
    const turn_id = `turn-${id()}`;
    // (the agent that runs it: its chat's own, as the message goes out; never the chat shown now)
    const local = this.host.localAgent?.(thread.id) ?? entry.agent ?? null;
    const turn = this.host.demo!(entry.text, (d) => {
      // (the chat deleted meanwhile)
      if (!this.has(thread)) return;
      this.emit(thread, turn_id, d, false, "page");
      // (marked as the page's own, with the message it answers, and a real agent's local turn as its, as a paired one is;
      //  kept at once)
      const t = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === turn_id);
      if (t && !t.here) { t.here = true; t.answers = entry.id; if (local) t.agent = local; this.save(); }
    }, thread.id, this.openedAt.get(entry), this.sentBy.get(entry), this.zoneAt.get(entry));
    this.local.set(thread.id, { turn, turn_id, agent: this.host.localAgent?.(thread.id) ?? null });
    this.host.changed(false);
    turn.done.then(() => {
      this.atOnce(() => {
        if (this.local.get(thread.id)?.turn === turn) this.local.delete(thread.id);
        this.goOn(thread);
        this.save();
      });
      this.host.changed(true);
    });
  }

  private waiting(thread: Thread): UserEntry[] {
    return this.queues.get(thread.id) ?? [];
  }
  private setQueue(thread: Thread, queue: UserEntry[]) {
    // (those another tab has waiting there stay)
    const all = [...queue, ...this.queued(thread, [...this.waiting(thread), ...queue])];
    this.queues.set(thread.id, queue);
    if (all.length) thread.queue = all.map((e) => e.id);
    else delete thread.queue;
  }

  private goOnLater(thread: Thread) {
    if (this.again.has(thread.id)) return;
    this.again.add(thread.id);
    setTimeout(() => { this.again.delete(thread.id); this.goOn(thread); }, AGAIN_MS);
  }
  /** The first message waiting that may go now: while another tab is at work in the chat, only one written here that no
   *  other tab could have taken over (over a connection lost since, it could). */
  private ready(thread: Thread): UserEntry | undefined {
    const may = this.waiting(thread).filter((e) => this.may(thread, e));
    return may.length && this.busyElsewhere(thread) ? may.find((e) => this.fresh.get(e) === this.sure.get(e.id)) : may[0];
  }
  /** The next queued message that may go (goOn says there is one). */
  private next(thread: Thread) {
    const queue = this.waiting(thread), entry = this.ready(thread);
    if (entry) this.atOnce(() => {
      this.setQueue(thread, queue.filter((e) => e !== entry));
      entry.mode = "sent";
      this.send(thread, entry, true);
      if (entry.mode === "sent") this.gone(entry);
      this.save();
    });
    this.host.changed(true);
  }
  /** The thread's queue goes on if nothing it waits for is left: no turn running (the paired agent's or the page's own)
   *  or away, someone to answer it, and no log awaited. */
  private goOn(thread: Thread) {
    if (this.paused) return;
    // (an agent that started again meanwhile: its log first)
    this.follow();
    this.ended(thread);
    // (a message queued in a tab gone since, in a chat answered in the page: with nothing running there, no tab sends it)
    if ((thread.queue?.length ?? 0) > this.waiting(thread).length && this.host.inPage?.(thread) && !this.isRunning(thread) && !this.busyElsewhere(thread)) this.adopt(thread);
    if (!this.has(thread) || !this.waiting(thread).length) return;
    this.settle(thread);
    if (this.isRunning(thread) || !this.waiting(thread).some((e) => this.may(thread, e))) return;
    // (one that another tab may be sending just now, its copy of the chat still to be written, waits for that)
    if (!this.ready(thread)) return this.goOnLater(thread);
    if (this.host.inPage?.(thread)) {
      // (one whose agent runs in this page needs no connection, and no log of the paired agent's)
    } else if (this.live()) {
      if (this.held.has(thread.id) || this.isAway(thread)) return;
    } else if (this.isAway(thread) || !this.host.demo || !this.host.mayDemo(thread)) return;
    this.next(thread);
  }
  /** The messages waiting here that no one here will send by itself, whatever comes, are left to the person: one whose
   *  agent has started again, or whose agent's log is in and can't say whether it has it, or one kept from a page that
   *  didn't say whom it was for. One for an agent that may yet be connected waits for it. */
  private settle(thread: Thread) {
    const inPage = !!this.host.inPage?.(thread), live = this.live();
    if (!inPage && (live ? this.held.has(thread.id) : this.isAway(thread) || !this.host.demo || !this.host.mayDemo(thread))) return;
    const lost = this.waiting(thread).filter((e) => !this.may(thread, e) && (inPage || e.to?.agent === undefined || (live && e.to.agent === this.run?.name)));
    this.leave(thread, lost);
  }
  /** The messages waiting in the kept chat that don't say whom they are for, as a page before this one wrote them (it kept
   *  its queue in memory alone, so none is in the chat's either): no one will send them, so they are the person's, whoever
   *  is connected. The agent's log may yet say that one went. Nor will anyone send one that waited in a page that is gone
   *  for an agent of that page's own (the scripted demo, Claude or Codex in the browser), once there is somebody the
   *  person could send it to. (An open model's: goOn) A word that was on its way into a turn of such a page is the
   *  person's at once: that turn is over. */
  private unnamed(thread: Thread) {
    const here = !this.host.inPage?.(thread) && (this.live() || this.host.mayDemo(thread));
    this.leave(thread, thread.entries.filter((e): e is UserEntry => e.kind === "user" && e.mode === "queued" && !e.unsent && !this.sure.has(e.id) && (e.steers || (e.to?.here ? here : e.to?.agent === undefined))));
  }
  /** Those of a page that is gone, looked for again (unnamed): not while another tab is at work in the chat. */
  strays(thread: Thread) {
    if (thread.entries.some((e) => e.kind === "user" && e.mode === "queued" && !e.unsent && !this.sure.has(e.id)) && !this.busyElsewhere(thread)) this.unnamed(thread);
  }
  private leave(thread: Thread, lost: UserEntry[], why?: UserEntry["unsent_why"]) {
    if (!lost.length) return;
    const inPage = !!this.host.inPage?.(thread), live = this.live();
    for (const e of lost) {
      e.mode = "queued";
      e.unsent = true;
      e.v = (e.v ?? 0) + 1;
      if (live && !inPage && e.to?.run !== undefined && e.to.run !== this.run?.instance) e.unsent_why = "run";
      else if (why) e.unsent_why = why;
      // (one that was on its way to a running turn as its page went: nobody knows)
      else if (!inPage && e.to?.here && !e.steers && !this.sure.has(e.id)) e.unsent_why = "page";
      delete e.steers;
      this.sure.delete(e.id);
    }
    this.setQueue(thread, this.waiting(thread).filter((e) => !lost.includes(e)));
    this.save();
    this.host.changed(true);
  }

  // A successful socket write can still be followed by a busy rejection. Settle each
  // message's note independently, against the queue it came from: a steer's on its final
  // receipt, any other's as its turn begins or it's refused.
  private pending = new WeakMap<UserEntry, (ok: boolean) => void>();
  /** Those the agent said it has, by the run that said so: a log asked for from after that has them no more. */
  private arrived = new WeakMap<UserEntry, string>();
  /** Where the chat was in which run's log as each went: the log is asked for from there, so that it says whether it came. */
  private went = new WeakMap<UserEntry, { run: string; seq: number }>();
  /** Those of this run that neither its log nor a receipt has spoken of. */
  private unheard(t: Thread, h: Held): UserEntry[] {
    return t.entries.filter((e): e is UserEntry => e.kind === "user" && this.pending.has(e) && !h.has?.has(e) && this.arrived.get(e) !== h.instance);
  }
  private noted(entry: UserEntry, ok: boolean) {
    const done = this.pending.get(entry);
    this.pending.delete(entry);
    if (done) done(ok); else if (entry.context) this.host.prefaceEnd?.(messageKey(entry.id), ok);
  }

  /** Sends a message to the paired agent, with the page's note in front of it if there is one. Its id says so only once it
   *  has gone: one that couldn't go waits, or is left to the person, under the id it had. */
  private message(pairing: AgentPairing, thread: Thread, entry: UserEntry) {
    const steer = entry.mode === "steer", plain = messageKey(entry.id);
    const say = (id: string, text: string) => pairing.notifyWhy("chat.message", { conversation: thread.id, id, author: "person", text, ...(steer ? { steer: true } : {}) });
    const note = this.host.preface?.(thread), text = note && withPreface(note.text, entry.text);
    let sent: ReturnType<typeof say> = "over";
    if (note && text) {
      const id = `sbp.${note.text.length}.${plain}`;
      sent = say(id, text);
      if (sent === "ok") {
        // (what was kept under its first id is done with)
        this.sure.delete(plain);
        this.chose.delete(plain);
        entry.id = id;
        entry.context = note.text;
        note.sent?.(plain);
        this.pending.set(entry, note.done);
        const run = this.resumable();
        if (run) this.went.set(entry, { run, seq: this.cursor(thread, run)?.agent_seq ?? 0 });
        return sent;
      }
    }
    note?.done(false);
    // (over this connection's limit with the note: alone, and the note waits for the next one)
    return sent === "over" ? say(entry.id, entry.text) : sent;
  }

  /** A part of this run's log is lost to the chat, and its place goes on past it: what the log says from there on no longer
   *  tells whether a message written for the run before has gone. Kept with the message, as the next to ask may be another
   *  tab. (One this tab knows hasn't gone still hasn't) */
  private unproved(thread: Thread, instance: string) {
    for (const e of thread.entries) {
      if (e.kind !== "user" || e.mode !== "queued" || e.unsent || e.to?.run !== instance || this.sure.get(e.id) === this.run || this.sure.get(e.id) === CHOSEN) continue;
      e.to = { agent: e.to.agent };
      e.v = (e.v ?? 0) + 1;
    }
  }

  /** What stopThen waits to do, if nothing runs in the thread now. */
  private ended(thread: Thread) {
    const then = this.atEnd.get(thread.id);
    if (!then || this.isRunning(thread) || this.isAway(thread)) return;
    this.atEnd.delete(thread.id);
    then();
  }

  /** What the page says of a message that waits for an agent that isn't the one connected here: that agent's name; `free`:
   *  no other tab says it is at work in the chat, so the person may send it from here, or remove it. */
  waitsFor(thread: Thread, entry: UserEntry): { agent: string; free: boolean } | undefined {
    if (entry.mode !== "queued" || entry.unsent || entry.steers || entry.to?.agent === undefined) return undefined;
    if (this.live() && this.run && entry.to.agent === this.run.name && entry.to.run === this.run.instance) return undefined;
    const free = !this.host.elsewhere?.().has(thread.id);
    if (!free) this.look(thread);
    return { agent: entry.to.agent, free };
  }
  /** The name of the agent the person's Send would give it to now, if it isn't the one it was written for. */
  sendsTo(thread: Thread, entry: UserEntry): string | undefined {
    const w = this.whom(thread)?.to, now = w?.agent;
    // (one of this page's own for another of them: the demo's for Claude, say)
    if (w?.here && entry.to?.here && !this.host.inPage?.(thread)) { const a = this.host.localAgent?.(thread.id) ?? undefined; return a !== entry.agent ? a : undefined; }
    return now !== undefined && entry.to?.agent !== undefined && entry.to.agent !== now ? now : undefined;
  }
  /** The person sends a message the page wouldn't by itself (`unsent`, or waiting for another agent): to the agent there
   *  is now, at once or after the turn that runs; with none connected, to the one it was written for, once it is. False: no
   *  one to send it to. */
  sendUnsent(thread: Thread, entryId: string): boolean {
    const entry = thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === entryId && e.mode === "queued");
    if (!entry || (!entry.unsent && !this.waitsFor(thread, entry))) return false;
    const now = this.whom(thread), agent = entry.to?.agent ?? chatAgent(thread);
    if (!now && agent === undefined) { this.host.notSent("disconnected"); return false; }
    this.atOnce(() => {
      delete entry.unsent;
      delete entry.unsent_why;
      entry.to = now?.to ?? { agent, ...(entry.to?.run !== undefined ? { run: entry.to.run } : {}) };
      entry.v = (entry.v ?? 0) + 1;
      // (the person's choice: it goes, whatever a log says later)
      const by = now?.to.here ? HERE : CHOSEN;
      this.sure.set(entry.id, by);
      this.chose.set(entry.id, bound(entry));
      this.from(thread, entry);
      // (with no one connected here, another tab may send it first)
      if (now) this.fresh.set(entry, by); else this.fresh.delete(entry);
      this.setQueue(thread, [...this.waiting(thread).filter((e) => e !== entry), entry]);
      this.save();
      this.goOn(thread);
    });
    this.host.changed(true);
    return true;
  }
  /** The person removes a message that hasn't gone: in every tab. */
  removeUnsent(thread: Thread, entryId: string) {
    const entry = thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === entryId && e.mode === "queued");
    if (!entry) return;
    this.sure.delete(entry.id);
    const named = isNamed(thread);
    thread.entries.splice(thread.entries.indexOf(entry), 1);
    if (!named) titled(thread, titleOf(thread));
    thread.removed = [...(thread.removed ?? []), entry.id].sort();
    this.setQueue(thread, this.waiting(thread).filter((e) => e !== entry));
    this.save();
    this.host.changed(true);
  }

  /** Why a message didn't go, in the page's words: it may be too big for the connection; else the agent is gone. */
  private why(sent: "over" | "closed"): "over" | "disconnected" {
    return sent === "over" ? "over" : "disconnected";
  }
  /** A message that couldn't go: said, and kept as not sent, for the person to send again. */
  private notGone(entry: UserEntry, why: "over" | "disconnected") {
    entry.mode = "queued";
    entry.unsent = true;
    entry.unsent_why = why;
    entry.v = (entry.v ?? 0) + 1;
    this.sure.delete(entry.id);
    this.save();
    this.host.notSent(why);
  }

  /** A message goes to whom it is for (may), all as one change (atOnce). */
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
      if (instance) this.at(thread, instance);
      this.liveRunning.add(thread.id);
      this.runningId.delete(thread.id);
      const sent = this.message(pairing, thread, entry);
      if (sent !== "ok") {
        this.liveRunning.delete(thread.id);
        // (a queued message that can't go now is still queued, first, and tried again; one over the connection's limit
        //  never can: it is said, and the queue goes on)
        if (fromQueue && sent !== "over") {
          entry.mode = "queued";
          this.setQueue(thread, [entry, ...this.waiting(thread)]);
          this.save();
          this.goOnLater(thread);
          return this.host.changed(false);
        }
        this.notGone(entry, this.why(sent));
        if (fromQueue) this.goOn(thread);
        return this.host.changed(true);
      }
      this.asked.set(thread.id, entry.id);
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
      entry.to ??= { agent: chatAgent(thread), ...(thread.agent_instance ? { run: thread.agent_instance } : {}) };
      this.setQueue(thread, [entry, ...this.waiting(thread)]);
      this.save();
    }
  }

  /** Whether a failed or interrupted turn's message can be sent again now (Retry): nothing running or away in its chat,
   *  and its agent in this page (an open model, an agent in browser, the scripted demo); never the paired agent's,
   *  which keeps its own log of the conversation. As any message to an agent in the page, it waits for no log. */
  canRetry(thread: Thread): boolean {
    if (this.host.remote?.(thread)) return false;
    if (this.isRunning(thread) || this.isAway(thread) || !this.host.demo) return false;
    return !!this.host.inPage?.(thread) || (!this.live() && this.host.mayDemo(thread));
  }
  /** Retry: the person's message `entry` sent again, as a new turn (never a second copy of the message), to the chat's
   *  agent in this page, as it is now. False when it can't now. */
  retry(thread: Thread, entry: UserEntry): boolean {
    if (!this.canRetry(thread)) return false;
    this.from(thread, entry);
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

  /** The page is over (gone into the back/forward cache, its chats kept by then): the turns that run in it are stopped,
   *  and no message waiting behind one begins another. The paired agent's go on, at the agent. */
  end() {
    this.pageOver = true;
    this.queues.clear();
    this.atEnd.clear();
    for (const l of [...this.local.values()]) l.turn.interrupt();
  }

  /** The chats are shut (page/chats-shut.ts): each turn is stopped, and what waits stays. What came is in its chat as this
   *  is done (a turn that doesn't end in `ms` is left). */
  async pause(ms = 3000): Promise<void> {
    this.paused = true;
    for (const t of this.state.threads) if (this.isRunning(t)) this.interrupt(t);
    for (const end = Date.now() + ms; Date.now() < end && this.state.threads.some((t) => this.local.has(t.id)); ) await new Promise((r) => setTimeout(r, 20));
  }
  /** …and open again. */
  goOnAll() { this.paused = false; for (const t of [...this.state.threads]) this.goOn(t); }

  interrupt(thread: Thread) {
    const r = this.host.remote?.(thread);
    if (r) return r.interrupt();
    // (both, where the chat has just changed from one to the other)
    this.local.get(thread.id)?.turn.interrupt();
    if (this.left.has(thread.id) || this.liveRunning.has(thread.id)) this.host.pairing()?.notify("chat.interrupt", { conversation: thread.id });
  }

  /** Whether a turn, the page's own or a paired agent's, runs in another tab: its permission prompts are answered there. */
  inOtherTab(thread: Thread, turn: Turn): boolean {
    if (turn.outcome || turn.away || this.turnsHere(thread).includes(turn.turn_id)) return false;
    return !!turn.here || !!this.host.elsewhere?.().has(turn.turn_id);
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
    if (x.seq <= (this.cursor(t, h.instance)?.agent_seq ?? 0)) return;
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
      this.at(thread, instance);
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
        this.at(thread, instance);
      }
    }
    const c = this.cursor(thread, this.resumable());
    if (c && seqOk(p.seq)) {
      if (p.seq <= (c.agent_seq ?? 0)) return;
      c.agent_seq = p.seq;
    }
    const run = this.resumable(), its = p.state === "rejected" ? undefined : thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === p.id);
    if (run && its) this.arrived.set(its, run);
    const entry = thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === p.id && e.mode === "steer");
    // ("delivered" and "rejected" are final: no late or repeated receipt brings a steer back)
    if (entry && entry.receipt !== "delivered" && entry.receipt !== "rejected") {
      entry.receipt = p.state;
      if (p.state !== "steering") this.noted(entry, p.state !== "rejected");
      if (typeof p.reason === "string") entry.receipt_reason = p.reason.slice(0, 16);
      if (p.state === "delivered") this.steeredInto(thread, entry, typeof p.turn_id === "string" ? p.turn_id : undefined, seqOk(p.seq) ? p.seq : undefined);
    }
    // (a message refused before its turn is said not to have been delivered; the note it went with waits for the next one)
    const plain = p.state === "rejected" && !entry && thread.entries.find((e): e is UserEntry => e.kind === "user" && e.id === p.id && e.mode === "sent" && e.receipt !== "rejected");
    if (plain && !thread.entries.some((e) => e.kind === "turn" && !!e.answers && messageKey(e.answers) === messageKey(plain.id))) { this.noted(plain, false); plain.receipt = "rejected"; if (typeof p.reason === "string") plain.receipt_reason = p.reason.slice(0, 16); }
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
    if (this.runningId.has(thread.id) || (blind && busy)) return;
    this.liveRunning.delete(thread.id);
    if (!replayed) this.goOn(thread);
  }

  /** The run named by the live pairing's hello, if that agent said it keeps a log (chat.resume); else undefined. */
  private resumable(): string | undefined {
    const pairing = this.host.pairing();
    if (!this.live() || !pairing?.hello?.features?.includes("chat.resume")) return undefined;
    return pairing.hello.log?.instance;
  }

  /** The thread's place in the log of this run, begun if it is the first the page hears of it. */
  private at(thread: Thread, instance: string): RunPlace {
    // (nothing of it here, and no log awaited: what is said from now on is all there is)
    this.runOver(thread);
    if (!this.cursor(thread, instance)) { this.newRun(thread, instance); if (!this.held.has(thread.id)) this.logged.add(thread.id); }
    const c = this.cursor(thread, instance)!;
    // (a gap that a page before this one, which knows none, went on from: what it had put in since isn't noted, so what was
    //  missing stays so, rather than twice)
    const g = c.agent_gap;
    if (g && (c.agent_seq ?? 0) > (g.top ?? Math.max(g.after, ...g.turns.map((x) => x.last), ...(g.items ?? []).map((x) => x.last)))) delete c.agent_gap;
    return c;
  }
  /** What the agent's run before this one ran here, over the same connection, is over. */
  private runOver(thread: Thread) {
    if (!this.over.delete(thread.id)) return;
    const r = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === this.runningId.get(thread.id));
    if (r && !r.outcome) this.emit(thread, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    for (const m of [this.liveRunning, this.runningId, this.left]) m.delete(thread.id);
  }
  /** The thread now follows another run: of the same agent, the turns of the earlier one end interrupted; of another
   *  agent, those are that one's. The chat keeps its place in the log of the run before. */
  private newRun(thread: Thread, instance: string) {
    if (thread.agent_instance && !this.others(thread)) this.endTurns(thread);
    this.blind.delete(thread.id);
    this.left.delete(thread.id);
    const runs = runsOf(thread), last = Math.max(0, ...[...runs.values()].map((x) => x.agent_since ?? 0));
    runs.set(instance, { agent_seq: 0, agent_since: Math.max(Date.now(), last + 1), ...(this.run ? { agent_name: this.run.name } : {}) });
    putRuns(thread as unknown as Record<string, unknown>, runs);
  }

  /** One turn event of the agent's, live or replayed: once (by the agent's number), never reopening a finished turn. */
  private agentEvent(thread: Thread, params: unknown, replayed: boolean) {
    const p = params as { seq?: unknown; turn_id?: unknown; in_reply_to?: unknown; event?: { type?: unknown } } | null;
    if (typeof p?.turn_id !== "string" || !p.event || typeof p.event.type !== "string") return;
    const c = this.cursor(thread, this.resumable());
    if (c && seqOk(p.seq)) {
      if (p.seq <= (c.agent_seq ?? 0)) return;
      c.agent_seq = p.seq;
    }
    const known = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === p.turn_id);
    // (a message still waiting here that the agent runs a turn for has gone, though no log said so)
    const of = typeof p.in_reply_to === "string" && p.in_reply_to.length <= 200 ? p.in_reply_to : "";
    const asks = of && !known?.here ? thread.entries.find((e): e is UserEntry => e.kind === "user" && messageKey(e.id) === messageKey(of) && e.mode === "queued") : undefined;
    if (asks) this.taken(thread, asks);
    // (its turn begins: the agent has the note it went with. An agent that doesn't say which message a turn is for: the
    //  one that waits for a turn)
    if (!known) {
      const key = of ? messageKey(of) : p.event.type === "turn_started" ? messageKey(this.asked.get(thread.id) ?? "") : "";
      const its = key ? thread.entries.find((e): e is UserEntry => e.kind === "user" && !!e.context && messageKey(e.id) === key && e.mode !== "steer") : undefined;
      if (its) this.noted(its, true);
    }
    const left = !!known?.left && p.event.type !== "turn_finished";
    if (left) {
      // (nor one the page ended by itself; but the agent runs it until it says it ended, and what it says is kept)
      if (!replayed) this.left.set(thread.id, p.turn_id);
      if (p.event.type === "attention") return this.save();
    } else if (known?.left) {
      delete known.left;
      this.left.delete(thread.id);
      if (this.runningId.get(thread.id) === p.turn_id) this.runningId.delete(thread.id);
      if (!this.blind.has(thread.id) && !this.runningId.has(thread.id)) this.liveRunning.delete(thread.id);
      if (!replayed) { this.goOn(thread); this.host.changed(true); }
    }
    // (one that another tab's copy, merged since, doesn't have as ended by the page)
    if (p.event.type === "turn_finished" && this.left.get(thread.id) === p.turn_id) this.left.delete(thread.id);
    if ((known?.outcome && !left) || known?.here) return this.save(); // (a turn the page has as finished is never reopened, nor is its own the agent's to change)
    this.mark(thread);
    // (a permission card: shown as the cards make it from its admitted action, or not at all)
    const ev = p.event.type === "attention" ? this.cards.view(thread.id, p.turn_id, p.event) : p.event;
    if (!ev) {
      // (its turn runs all the same)
      if (!replayed) this.runs(thread, p.turn_id);
      return this.save();
    }
    const was = this.running(thread), n = seqOk(p.seq) ? p.seq : "page";
    // (text of a message whose start the page missed, and may never get: shown from here on)
    const d = ev as { type: string; message?: unknown; revision?: unknown };
    if (seqOk(p.seq) && d.type === "text_delta" && typeof d.message === "string" && typeof d.revision === "number") {
      const part = known?.parts.find((x) => x.kind === "message" && x.id === d.message);
      if (!part || (part.kind === "message" && part.revision < d.revision)) this.emit(thread, p.turn_id, { type: "message_revised", message: d.message, revision: d.revision }, replayed, n);
    }
    this.emit(thread, p.turn_id, ev as Draft, replayed, n);
    const turn = thread.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === p.turn_id);
    // (the message it answers is what the agent says, on each of its events, live and from its log; never guessed from
    //  the order they went in. One that doesn't say, or a turn it began on its own: none, whatever an
    //  earlier version of the page guessed, and it's shown by itself)
    if (turn && turn.answers !== of) { turn.answers = of; this.save(); }
    if (left) return;
    // (kept at once: a page loaded again just then knows it for the agent's, which its log can go on with)
    if (turn && !turn.agent) { turn.agent = this.host.pairing()?.hello?.agent.name ?? "agent"; this.save(); }
    const blind = this.blind.get(thread.id);
    if (blind && p.event.type === "turn_started" && (!replayed || blind.logged)) this.blind.delete(thread.id);
    if (p.event.type === "turn_finished") {
      // (unless another turn of the agent's runs, or a message has gone whose turn is still to begin: this end was in the log, late)
      if (this.runningId.get(thread.id) === p.turn_id) this.runningId.delete(thread.id);
      if (!blind && (!replayed ? !this.runningId.has(thread.id) : was?.turn_id === p.turn_id)) this.liveRunning.delete(thread.id);
      // (an end in the log: the queue goes on once that is all in)
      if (!replayed) this.goOn(thread);
      this.host.changed(true);
    } else if (!replayed && turn && !turn.outcome) {
      // (a live event of a turn the page didn't start here, or had as away: it is running)
      if (turn.away) { delete turn.away; turn.v = (turn.v ?? 0) + 1; }
      const began = !this.liveRunning.has(thread.id) || this.runningId.get(thread.id) !== p.turn_id;
      this.liveRunning.add(thread.id);
      this.runningId.set(thread.id, p.turn_id);
      // (kept now, as other tabs are told of the turns running here as the chats are kept: the turn may say no more for long)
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
    // (a chat of another agent's that this one has nothing of stays as it is: no word of this connection is kept with it)
    const none0 = p.done === true && !p.events.length && !h.items.length && !this.cursor(thread, p.instance) && this.others(thread);
    if (none0) this.runOver(thread);
    const c: RunPlace = none0 ? {} : this.at(thread, p.instance);
    // (a log that no longer reaches back)
    if ((p as { reset?: unknown }).reset === true) { h.reset = true; this.unproved(thread, p.instance); }
    const gap = c.agent_gap, top = c.agent_seq ?? 0;
    if (gap) c.agent_seq = gap.after;
    for (const e of p.events as Entry[]) {
      // (a message the page has is the person's: the log says it went, wherever its number is)
      const mine = e.method === "chat.message" ? thread.entries.find((x): x is UserEntry => x.kind === "user" && messageKey(x.id) === messageKey(e.params.id as string)) : undefined;
      const blind = this.blind.get(thread.id);
      if (blind && blind.id === e.params.id) blind.logged = true;
      if (mine) {
        (h.has ??= new Set()).add(mine);
        this.taken(thread, mine);
        // (a copy kept from before it went out with a note: the same message, now under the id the agent knows)
        const sp = mine.id === e.params.id ? undefined : splitPreface(e.params.id as string, e.params.text as string);
        if (sp?.context) { mine.id = e.params.id as string; mine.context = sp.context; }
      }
      liveBefore(e.seq);
      if (h.items[0]?.seq === e.seq) liveBefore(e.seq + 1);
      if (e.seq <= (c.agent_seq ?? 0)) continue;
      const before = thread.entries.length;
      if (gap && this.outOfPlace(gap, e)) {
        // (in already, or it has no place now)
      } else if (e.method === "turn.event") this.agentEvent(thread, { ...e.params, seq: e.seq }, true);
      else if (e.method === "chat.receipt") this.onReceipt({ ...e.params, seq: e.seq }, true);
      else if (e.method === "chat.rejected") this.onReceipt({ ...rejection(e.params), seq: e.seq }, true);
      else {
        const m = e.params as { id: string; text: string };
        // (a message the person sent from another tab: shown as sent; never queued again, never sent again)
        if (e.method === "chat.message" && !mine) {
          // (the person's own words, and apart from them the note the page put in front, if it did)
          const sp = splitPreface(m.id, m.text);
          thread.entries.push({ kind: "user", id: m.id, text: sp.text, ...(sp.context ? { context: sp.context } : {}), mode: (e.params as { steer?: unknown }).steer === true ? "steer" : "sent", time: Date.now() });
        }
      }
      c.agent_seq = Math.max(c.agent_seq ?? 0, e.seq);
      if (gap) this.place(thread, gap, e.seq, before);
    }
    const last = p.last as number, at = c.agent_seq ?? 0;
    if (p.events.length) h.read = (p.events as Entry[])[p.events.length - 1].seq;
    if (gap) { gap.after = at; gap.top = c.agent_seq = Math.max(top, at); }
    if (at >= top) delete c.agent_gap;
    if (p.done === true || (at >= last && ((h.read ?? last) >= last || !this.unheard(thread, h).length))) {
      liveBefore(Infinity);
      delete c.agent_gap;
      // (what waits for this run and isn't in its log hasn't gone, unless the log no longer reaches back)
      if (!h.reset) for (const e of this.waiting(thread)) if (this.run && e.to?.agent === this.run.name && e.to.run === p.instance && this.sure.get(e.id) !== CHOSEN) this.sure.set(e.id, this.run);
      this.logged.add(thread.id);
      // (a message this page sent that isn't in it, and that the agent hadn't said it has, never got there: the note it went with waits for the next)
      if (!this.blind.has(thread.id)) for (const e of this.unheard(thread, h)) this.noted(e, false);
      // (the log has nothing more. An away turn the agent says it is still running goes back to running here (only
      //  that exact turn, already in this thread: `running` never makes or binds another, D8); any other away turn,
      //  and any with a later one after it, can't go on, and ends interrupted, the safety net for an agent that ended it
      //  without the page seeing. So does one a part of the log left open, if the agent says it runs none and none is
      //  live)
      const none = "running" in p && !this.liveRunning.has(thread.id);
      const back = running[0] === undefined ? undefined : this.runs(thread, running[0]);
      const lastTurn = this.lastOwn(thread);
      for (const e of thread.entries) if (e.kind === "turn" && !e.outcome && e !== back && !e.here && !this.foreign(e) && (e.away || (e.agent && (none || e !== lastTurn))) && !this.runsThere(thread, e)) this.emit(thread, e.turn_id, { type: "turn_finished", outcome: "interrupted" });
      // (an agent that doesn't say what it runs: the turn its log leaves open)
      const open = "running" in p ? undefined : this.running(thread);
      if (open && !this.runsThere(thread, open)) { this.liveRunning.add(thread.id); this.runningId.set(thread.id, open.turn_id); }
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
      turn.v = (turn.v ?? 0) + 1;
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
   *  paired again; otherwise they end here, as interrupted. One of another tab's isn't this pairing's: it goes on there
   *  (also as an attempt to connect here fails). */
  endLive(resumable = false) {
    const ran = this.liveRunning.size > 0, elsewhere = this.host.elsewhere?.();
    this.dropHeld();
    // (nor will an agent without a log say what became of a message on its way: the note it went with is told again)
    if (!resumable) for (const thread of this.state.threads) for (const e of thread.entries) if (e.kind === "user" && this.pending.has(e)) this.noted(e, false);
    for (const thread of this.state.threads) {
      // (also one a part of its log began, the rest still to come, and one beside a turn of the page's own)
      const r = this.running(thread);
      if (!r || !(r.agent || this.liveRunning.has(thread.id))) continue;
      if (this.runsThere(thread, r, elsewhere)) continue;
      if (resumable && thread.agent_instance) this.setAway(thread, r);
      else this.emit(thread, r.turn_id, { type: "turn_finished", outcome: "interrupted" });
    }
    this.liveRunning.clear();
    this.runningId.clear();
    this.asked.clear();
    this.over.clear();
    this.left.clear();
    // (a message that waited for such a turn, in a chat whose agent runs in this page, waits for nothing now)
    for (const thread of [...this.state.threads]) if (this.host.inPage?.(thread)) this.goOn(thread); else this.ended(thread);
    // (kept now, as other tabs are told that nothing of the agent's runs here any more; an attempt to connect that failed
    //  changes nothing and writes nothing: in the classic page a write is every chat, over what another tab wrote)
    if (ran) this.save();
  }
}
