// The host's conversations: each a folder under the host's chats folder with its log (log.ts), run on its agent's
// driver (Claude Code or Codex, agents/). What a client can do with them is in verbs/chat.ts; this is the model.
//   - A message (each with the client's own id, so sending it again is harmless) is logged, then either starts a turn,
//     or, while one runs, is steered into it (when the client asked to steer and the agent takes it), or else queued;
//     what became of it is logged as a receipt. Queued messages run together as the next turn when this one ends.
//   - A turn's events are logged as "turn.event"; its end closes the log's chunk.
//   - Interrupting ends the running turn and drops what was queued.
//   - Removing a conversation stops its agent and moves its folder aside (.removed/), never deleting it outright.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { ClaudeDriver, type ClaudeOptions } from "../agents/claude.ts";
import { CodexDriver, type CodexOptions } from "../agents/codex.ts";
import type { AgentKind } from "../agents/programs.ts";
import type { Account, Turn } from "../agents/turn.ts";
import { b32lower } from "../relay/wire.ts";
import { CHAT_ID_RE, ConversationLog, LOG_FORMAT, MAX_ASK, validOption, type ChatMeta, type LogEvent } from "./log.ts";

export type SendResult = "started" | "delivered" | "queued" | "duplicate";
export const MAX_MESSAGE = 64_000;
export const MAX_CHATS = 2000;

export type ChatsOptions = {
  /** the host's chats folder */
  dir: string;
  /** the drivers' options, but for what each conversation gives (its session, its thread, its choices) */
  claude: Omit<ClaudeOptions, "session" | "started" | "opts">;
  codex: Omit<CodexOptions, "thread" | "setThread" | "opts">;
  /** the subscription a turn runs on (the pool's choice); default: the program's own default sign-in */
  account?: (meta: ChatMeta) => Account;
  /** a turn was limited by its subscription (the pool moves the conversation) */
  onLimited?: (meta: ChatMeta) => void;
  /** each event of every conversation, after it's logged */
  onEvent?: (e: LogEvent) => void;
  /** the list changed (a conversation made, removed, renamed, or its turn started or ended) */
  onList?: () => void;
  log?: (s: string) => void;
};

export class Chats {
  private logs = new Map<string, ConversationLog>();
  private seen = new Map<string, Set<string>>();
  private running = new Map<string, Turn>();
  private queued = new Map<string, string[]>();
  /** Why no message is taken now (the host is restarting for an upgrade: release/admin.ts), or null. */
  paused: string | null = null;
  readonly claude: ClaudeDriver;
  readonly codex: CodexDriver;

  constructor(private o: ChatsOptions) {
    mkdirSync(o.dir, { recursive: true, mode: 0o700 });
    const meta = (chat: string) => this.logs.get(chat)?.meta;
    this.claude = new ClaudeDriver({
      ...o.claude,
      session: (chat) => { const m = meta(chat)!; return { id: m.session, started: m.started }; },
      started: (chat) => { const l = this.logs.get(chat); if (l && !l.meta.started) { l.meta.started = true; l.saveMeta(); } },
      opts: (chat) => { const m = meta(chat); return { model: m?.model, effort: m?.effort }; },
    });
    this.codex = new CodexDriver({
      ...o.codex,
      thread: (chat) => meta(chat)?.thread,
      setThread: (chat, thread) => { const l = this.logs.get(chat); if (l && l.meta.thread !== thread) { l.meta.thread = thread; l.saveMeta(); } },
      opts: (chat) => { const m = meta(chat); return { model: m?.model, effort: m?.effort }; },
    });
    for (const name of readdirSync(o.dir)) {
      if (!CHAT_ID_RE.test(name)) continue;
      try { this.open(new ConversationLog(join(o.dir, name))); }
      catch (e) { o.log?.(`[chats] ${name}: not opened: ${(e as Error).message}`); }
    }
  }

  private open(l: ConversationLog) {
    l.onEvent = (e) => this.o.onEvent?.(e);
    this.logs.set(l.meta.id, l);
  }
  private seenIds(l: ConversationLog): Set<string> {
    let s = this.seen.get(l.meta.id);
    if (!s) {
      s = new Set();
      for (const e of l.after(0, Number.MAX_SAFE_INTEGER)) if (e.method === "chat.message" && typeof e.params.id === "string") s.add(e.params.id);
      this.seen.set(l.meta.id, s);
    }
    return s;
  }
  private driver(agent: AgentKind) { return agent === "codex" ? this.codex : this.claude; }

  /** A new conversation, on `agent`. */
  create(agent: AgentKind, title = ""): ChatMeta {
    if (this.logs.size >= MAX_CHATS) throw new Error(`at most ${MAX_CHATS} conversations on a host`);
    let id: string;
    do id = b32lower(randomBytes(10)).slice(0, 16); while (this.logs.has(id) || existsSync(join(this.o.dir, id)));
    const now = Date.now();
    const meta: ChatMeta = { id, title: title.slice(0, 200), agent, created: now, updated: now, log: LOG_FORMAT, session: randomUUID(), started: false };
    this.open(new ConversationLog(join(this.o.dir, id), meta));
    this.o.onList?.();
    return { ...meta };
  }

  /** Every conversation, the most recently used first, with whether a turn runs and how many messages wait. */
  list() {
    return [...this.logs.values()].map((l) => ({ ...l.meta, last: l.last, running: this.running.has(l.meta.id), queued: this.queued.get(l.meta.id)?.length ?? 0 }))
      .sort((a, b) => b.updated - a.updated);
  }
  get(id: string): ConversationLog | null { return this.logs.get(id) ?? null; }
  isRunning(id: string) { return this.running.has(id); }

  /** The person's choices for a conversation: a title, a model, a thinking level ("" clears one). Takes effect at the
   *  next turn (the agent's process restarts on the same session for a new model). */
  set(id: string, c: { title?: string; model?: string; effort?: string; agent?: AgentKind }) {
    const l = this.logs.get(id);
    if (!l) return false;
    for (const k of ["model", "effort"] as const) {
      if (c[k] === undefined) continue;
      if (c[k] === "") delete l.meta[k];
      else if (validOption(c[k]!)) l.meta[k] = c[k];
      else throw new Error(`${k}: letters, digits and . _ : / - only, at most 64`);
    }
    if (c.title !== undefined) l.meta.title = c.title.slice(0, 200);
    // (another agent for the conversation: the old one's process ends; the new one starts from what's in the log)
    if (c.agent && c.agent !== l.meta.agent) { this.driver(l.meta.agent).drop(id); l.meta.agent = c.agent; }
    l.saveMeta();
    this.o.onList?.();
    return true;
  }

  /** A message from the person (`id` is the client's own, so a resend is harmless). */
  send(chat: string, m: { id: string; text: string; steer?: boolean }): SendResult {
    if (this.paused) throw new Error(this.paused);
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    const seen = this.seenIds(l);
    if (seen.has(m.id)) return "duplicate";
    seen.add(m.id);
    const text = m.text.slice(0, MAX_MESSAGE);
    l.append("chat.message", { id: m.id, author: "person", text, ...(m.steer ? { steer: true } : {}) });
    if (l.meta.asking !== undefined) { delete l.meta.asking; l.saveMeta(); this.o.onList?.(); }
    const t = this.running.get(chat);
    if (!t) { this.start(l, text); return "started"; }
    if (m.steer && t.steer(text)) { l.append("chat.receipt", { id: m.id, state: "delivered", turn_id: t.id }); return "delivered"; }
    const q = this.queued.get(chat) ?? [];
    q.push(text);
    this.queued.set(chat, q);
    l.append("chat.receipt", { id: m.id, state: "queued", ...(m.steer ? { reason: "no_steer" } : {}) });
    this.o.onList?.();
    return "queued";
  }

  /** The agent asks the person something (its ask_person tool). It never waits for the answer: the question goes in
   *  the conversation (chat.ask), the conversation is marked as waiting for the person until their next message, and
   *  the agent is told to finish its turn. */
  ask(chat: string, question: string): string {
    const l = this.logs.get(chat);
    if (!l) throw new Error("no such conversation");
    const text = question.trim().slice(0, MAX_ASK);
    if (!text) throw new Error("a question can't be empty");
    const t = this.running.get(chat);
    l.append("chat.ask", { text, ...(t ? { turn_id: t.id } : {}) });
    l.meta.asking = text;
    l.saveMeta();
    this.o.onList?.();
    return "Asked. The person sees your question in this conversation and answers in their own time: don't wait for it; finish your turn now.";
  }

  private start(l: ConversationLog, text: string) {
    const chat = l.meta.id, turnId = `t${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
    const emit = (event: Record<string, unknown>) => { l.append("turn.event", { turn_id: turnId, event }); };
    const account = this.o.account?.(l.meta) ?? { id: "default" };
    const t = this.driver(l.meta.agent).turn(chat, turnId, text, emit, account);
    this.running.set(chat, t);
    this.o.onList?.();
    void t.done.then(() => {
      if (this.running.get(chat) === t) this.running.delete(chat);
      if (t.limited) this.o.onLimited?.(l.meta);
      l.close();
      const q = this.queued.get(chat);
      this.queued.delete(chat);
      if (q?.length && this.logs.get(chat) === l) this.start(l, q.join("\n\n"));
      else this.o.onList?.();
    });
  }

  /** End the running turn, and drop what was queued. */
  interrupt(chat: string): boolean {
    this.queued.delete(chat);
    const t = this.running.get(chat);
    if (!t) return false;
    t.interrupt();
    return true;
  }

  /** Remove a conversation: its agent stopped, its folder moved aside into .removed/ (never deleted here). */
  remove(chat: string): boolean {
    const l = this.logs.get(chat);
    if (!l) return false;
    this.interrupt(chat);
    this.driver(l.meta.agent).drop(chat);
    this.logs.delete(chat);
    this.seen.delete(chat);
    l.onEvent = null;
    const aside = join(this.o.dir, ".removed");
    mkdirSync(aside, { recursive: true, mode: 0o700 });
    renameSync(l.dir, join(aside, `${chat}-${Date.now()}`));
    this.o.onList?.();
    return true;
  }

  /** How many turns are running. */
  busy() { return this.running.size; }
  /** Every running turn ended, and what was queued dropped (an upgrade that can't wait). */
  interruptAll() { for (const chat of [...this.running.keys()]) this.interrupt(chat); }

  /** Every agent process ends now (the host is stopping). */
  stopAll() {
    this.queued.clear();
    this.claude.stopAll();
    this.codex.stopAll();
  }
}
