// The questions a conversation's agent asked the person (its ask_person tool), and which of them are still open. Asking
// never waits: the agent goes on, and an answer comes to it as a message.
//   - The log is the only record: "chat.ask" {id, text, title?, options?, multiple?, turn_id?}, a "chat.message" with
//     `answers` (the question it answers), and "chat.dismiss" {question, by?, theirs?} (by "agent": it took it back; theirs: closed before the file was shared). What's open
//     is worked out from it one event at a time (apply), the same way as events are written and when a conversation is
//     opened, so the two can't disagree.
//   - A question stays open until its answer is taken, the person dismisses it, or the agent takes it back; no other
//     message closes it.
//   - An answer is with the agent once its turn completed, or, if the answer started the turn, once the turn said or did
//     something. One sent into a running turn may still wait while the agent goes on with what it was doing: that one is
//     with the agent once its driver says so (a receipt, "read"). An answer that never was (its message dropped, its
//     turn over before that, or a receipt "unread" from a restart) leaves its question open again. So does the note of a
//     dismissal: it's given again. When the host gives such an answer again itself, as its turn goes on, its message says
//     which questions that answers (`answering`), and it's the same with them.
//   - Ids are q1, q2, … in the order asked, never used twice in a conversation.
// (A question from a host before ids were kept has none in the log: it's given its number, and, as it was then, the
//  person's next message closes it (if that reaches the agent), or the next question.)

import { existsSync } from "node:fs";

export type QuestionOption = { label: string; description?: string };
export type Asked = { text: string; title?: string; options?: QuestionOption[]; multiple?: boolean };
export type Question = Asked & { id: string; at: number; turn?: string };

/** the longest question an agent may ask, and what goes with it */
export const MAX_ASK = 4000, MAX_ASK_TITLE = 100, MAX_OPTIONS = 8, MAX_LABEL = 200, MAX_OPTION_TEXT = 600;
/** questions in one call, asked by one turn, and open in a conversation */
export const MAX_ASK_CALL = 3, MAX_ASK_TURN = 10, MAX_OPEN = 25;
export const QUESTION_ID_RE = /^q[1-9][0-9]{0,8}$/;

const text = (v: unknown, what: string, max: number): string => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`${what} is a text`);
  const s = v.trim();
  if (s.length > max) throw new Error(`${what} is at most ${max} characters (this one has ${s.length})`);
  return s;
};
/** What an agent asks, checked: throws with what to change. Nothing is cut: a question cut short could mean another. */
export function askedOf(v: unknown): Asked {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("each question is an object: {question, title?, options?, multiple?}");
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!["question", "title", "options", "multiple"].includes(k)) throw new Error(`a question has no ${k.slice(0, 40)}: it has question, title, options and multiple`);
  const out: Asked = { text: text(o.question, "question", MAX_ASK) };
  if (o.title !== undefined && o.title !== "") out.title = text(o.title, "title", MAX_ASK_TITLE);
  if (o.multiple !== undefined && typeof o.multiple !== "boolean") throw new Error("multiple is true or false");
  if (o.options !== undefined) {
    if (!Array.isArray(o.options) || o.options.length > MAX_OPTIONS) throw new Error(`options is a list of at most ${MAX_OPTIONS}`);
    const options = o.options.map((x): QuestionOption => {
      if (typeof x === "string") return { label: text(x, "an option", MAX_LABEL) };
      if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("each option is a text, or {label, description?}");
      const d = (x as any).description;
      return { label: text((x as any).label, "an option's label", MAX_LABEL), ...(d !== undefined && d !== "" ? { description: text(d, "an option's description", MAX_OPTION_TEXT) } : {}) };
    });
    if (new Set(options.map((x) => x.label)).size !== options.length) throw new Error("two options have the same label");
    if (options.length) { out.options = options; if (o.multiple) out.multiple = true; }
  }
  return out;
}

/** A question in a line, for quoting it: its title, or its text's start. */
export function inShort(q: Pick<Question, "text" | "title">, max = 160): string {
  const s = (q.title ?? q.text).replace(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();
  const c = [...s];
  return (c.length > max ? c.slice(0, max - 1).join("") + "…" : s).replace(/"/g, "'");
}
/** What the agent is given for the person's answer. */
export const answerText = (q: Question, answer: string) => `[The person's answer to your question ${q.id}, "${inShort(q)}"]\n${answer}`;
/** Whether a message to Claude Code is a command of its own ("/compact", "/model opus"), which takes all of the message
 *  as its own: nothing is added to it, and it goes alone. A path isn't one ("/tmp/x is missing", nor "/tmp is full": a
 *  folder of this computer's, which is how Claude Code itself tells them apart). (The other agents' programs take such a
 *  message as ordinary words.) */
export function isCommand(message: string): boolean {
  const name = /^\s*\/([A-Za-z][\w:-]*)(?:\s|$)/.exec(message)?.[1];
  return !!name && !existsSync(`/${name}`);
}
/** What it's told, with the next message it gets, of the questions closed without an answer. */
export const dismissedNote = (qs: readonly Question[]) => (qs.length ? `\n\n[The person closed ${qs.length === 1 ? "your question" : "your questions"} ${qs.map((q) => `${q.id}, "${inShort(q, 80)}"`).join("; ")}, without an answer: use your own judgement there.]` : "");

type Ev = { t: number; method: string; params: Record<string, unknown> };
/** the events of a turn that show its agent at work (so it has what it was given before them) */
export const WORK = new Set(["text_delta", "thinking_delta", "message_revised", "tool_call_started", "tool_call_finished", "artifact"]);
/** Whether an event is its agent's work: not words that its program or this host shows in the chat (`notice`: a fault, or what was left out). */
export const works = (ev?: Record<string, unknown> | null) => !!ev && ev.notice !== true && WORK.has(String(ev.type));
const num = (id: string) => Number(id.slice(1));
const pick = (p: Record<string, unknown>, id: string, at: number): Question => ({
  id, text: String(p.text), ...(p.title ? { title: p.title as string } : {}), ...(p.options ? { options: p.options as QuestionOption[] } : {}), ...(p.multiple ? { multiple: true } : {}), at,
  ...(typeof p.turn_id === "string" ? { turn: p.turn_id } : {}),
});

export class Questions {
  private openQs: Question[] = [];
  /** ones without an id of their own in the log (an older host's) */
  private old = new Set<string>();
  private wasOld = new Set<string>();
  /** messages on their way that close a question: the questions, by the message's id */
  private sent = new Map<string, Question[]>();
  /** the host's messages that give answers again, and the question each answer is to: one taken back isn't given by them either */
  private again = new Set<string>();
  private answers = new Map<string, string>();
  /** answers that never reached the agent: the question of each, by the message's id */
  private failed = new Map<string, string[]>();
  /** closed by the person without an answer, and the agent not known to have heard it (by: the message it goes with) */
  private untold: { q: Question; by?: string }[] = [];
  /** the last question asked before its agent last started afresh (chat.cleared) */
  private cleared = 0;
  /** the messages a turn was given, not yet known to be with its agent; true: sent into it as it ran */
  private given = new Map<string, Map<string, boolean>>();
  /** the messages that are a command: nothing goes with them */
  private commands = new Set<string>();
  /** the last turn that ended, and whether it completed (a message's receipt can come after its turn's last event) */
  private ended: { turn: string; completed: boolean } | null = null;

  /** `changed`: what's open changed. `n`: its last question number, all earlier questions closed. */
  constructor(private changed: () => void = () => {}, private n = 0) {}

  /** One event of the log, in its order. */
  apply(e: Ev) {
    const p = e.params, id = typeof p.id === "string" ? p.id : undefined, turn = typeof p.turn_id === "string" ? p.turn_id : undefined;
    if (e.method === "turn.event") {
      const ev = p.event as { type?: string; outcome?: string } | undefined;
      if (!turn || !ev) return;
      // A continuation can carry an answer in a quote even when prompted by a
      // different message. Bind each reopened question to its original answer.
      if (ev.type === "turn_started" && Array.isArray(p.answersAgain)) {
        for (const x of p.answersAgain) if (typeof x === "string") { this.sentAgain(x); this.give(x, turn, false); }
      }
      if (works(ev)) this.verdict(turn, true, [...(this.given.get(turn) ?? [])].filter(([, into]) => !into).map(([x]) => x));
      else if (ev.type === "turn_finished") { this.ended = { turn, completed: ev.outcome === "completed" }; this.verdict(turn, this.ended.completed); }
    } else if (e.method === "chat.ask" && typeof p.text === "string") {
      // (an imported chat may omit earlier questions, such as a sensor's)
      const q = id !== undefined && QUESTION_ID_RE.test(id) ? id : `q${this.n + 1}`;
      this.n = Math.max(this.n, num(q));
      if (q !== id) { for (const x of this.closeOld()) this.settled(x); this.old.add(q); this.wasOld.add(q); }
      this.openQs.push(pick(p, q, e.t));
      this.changed();
    } else if (e.method === "chat.dismiss" && typeof p.question === "string") {
      const q = this.close(p.question);
      if (q && p.by !== "agent" && p.theirs !== true && num(q.id) > this.cleared) this.untold.push({ q });
    } else if (e.method === "chat.cleared") {
      // (its agent knows nothing of what it asked before: it isn't told of those closed)
      this.cleared = this.n;
      this.untold = [];
    } else if (e.method === "chat.message" && id !== undefined) {
      if (p.command === true) this.commands.add(id); else this.commands.delete(id);
      this.failed.delete(id);
      // (the host gives the agent answers again that it never had, in a message of its own)
      if (typeof p.answers === "string") this.answers.set(id, p.answers);
      if (Array.isArray(p.answering)) { this.again.add(id); const qs = p.answering.flatMap((x) => this.close(String(x)) ?? []); if (qs.length) this.sent.set(id, qs); }
      else if (typeof p.answers === "string") { const q = this.close(p.answers); if (q) this.sent.set(id, [q]); }
      else if (p.author === "person") { const qs = this.closeOld(); if (qs.length) this.sent.set(id, qs); }
      if (turn) this.give(id, turn, false);
    } else if (e.method === "chat.receipt" && id !== undefined) {
      if (p.state === "dropped" && p.reason === "withdrawn") this.takenBack(id);
      if (p.state === "dropped" || p.state === "unread") this.lost(id);
      // (its turn was cut off, and its agent has it after all: what it answered is closed, for good)
      else if (p.state === "read") { this.sentAgain(id); this.had(id); }
      // (an answer whose turn never had it, waiting again: its question is closed again)
      else if (p.state === "queued") { this.back(id); this.sentAgain(id); }
      else if (turn) { if (p.state === "started") this.sentAgain(id); this.give(id, turn, p.state !== "started"); }
    }
  }
  /** The messages on their way that something here waits on: an answer's question, a dismissal's note. (Of one turn; or
   *  all of them, when the conversation was just opened and no turn has them.) What became of each is for the host to
   *  log, as a receipt. */
  waiting(turn?: string): string[] {
    const ids = new Set(turn === undefined ? [...this.sent.keys(), ...[...this.given.values()].flatMap((m) => [...m.keys()])] : this.given.get(turn)?.keys() ?? []);
    for (const x of turn === undefined ? this.untold : []) if (x.by !== undefined) ids.add(x.by);
    return [...ids].filter((id) => this.sent.has(id) || this.untold.some((x) => x.by === id));
  }

  /** The open ones, in the order asked. */
  open(): Question[] { return [...this.openQs]; }
  find(id: string): Question | undefined { return this.openQs.find((q) => q.id === id); }
  /** How many count against the limits: open, or their answer on its way (they're open again if it never arrives); of
   *  one turn, or all. */
  counted(turn?: string): number { return [...new Set([...this.openQs, ...[...this.sent.values()].flat()])].filter((q) => turn === undefined || q.turn === turn).length; }
  /** The question a message on its way answers (`id`: that one of them, where it answers several). */
  answered(message: string, id?: string): Question | undefined { return this.sent.get(message)?.find((q) => id === undefined || q.id === id); }
  /** Whether that message answered that question and never reached the agent. */
  neverHad(message: string, question: string) { return !!this.failed.get(message)?.includes(question); }
  /** Whether there was ever one by that id. */
  wasAsked(id: string) { return QUESTION_ID_RE.test(id) && num(id) <= this.n; }
  /** The highest question number used so far. */
  asked() { return this.n; }
  /** The id the next one gets. */
  nextId() { return `q${this.n + 1}`; }
  /** The dismissals to tell the agent of with these messages. */
  toTell(messages: readonly string[]): Question[] { return this.untold.filter((x) => x.by === undefined || messages.includes(x.by)).map((x) => x.q); }
  /** A message that won't reach the agent (its receipt may be written later): its question is open again. */
  lost(id: string) {
    this.back(id);
    const qs = this.sent.get(id);
    if (!qs) return;
    this.sent.delete(id);
    this.failed.set(id, qs.map((q) => q.id));
    // (one that another message on its way closes too stays closed until that one's fate is known)
    const again = qs.filter((q) => !this.onItsWay(q));
    for (const q of again) if (this.wasOld.has(q.id)) this.old.add(q.id);
    this.openQs.push(...again);
    this.openQs.sort((a, b) => num(a.id) - num(b.id));
    this.changed();
  }

  /** The person took an answer back that a message of the host's was to give again: its question is open, unless another
   *  answers it. */
  private takenBack(id: string) {
    const to = this.answers.get(id);
    // (also one whose turn failed: it goes with the next try, without that answer)
    for (const [by, qs] of this.failed) if (this.again.has(by)) this.failed.set(by, qs.filter((x) => x !== to));
    for (const [by, qs] of this.sent) if (this.again.has(by)) for (const q of qs.filter((x) => x.id === to)) {
      const rest = qs.filter((x) => x !== q);
      if (rest.length) this.sent.set(by, rest); else this.sent.delete(by);
      if (!this.onItsWay(q)) { this.openQs.push(q); this.openQs.sort((a, b) => num(a.id) - num(b.id)); this.changed(); }
    }
  }
  /** One that never reached the agent goes with another turn (chats.ts retry): what it closed, and is open, closes again. */
  private sentAgain(id: string) {
    const qs = (this.failed.get(id) ?? []).flatMap((q) => this.close(q) ?? []);
    if (!qs.length) return;
    this.failed.delete(id);
    this.sent.set(id, qs);
  }
  private close(id: string): Question | undefined {
    const i = this.openQs.findIndex((q) => q.id === id);
    if (i < 0) return undefined;
    const [q] = this.openQs.splice(i, 1);
    this.changed();
    return q;
  }
  private onItsWay(q: Question) { return [...this.sent.values()].some((l) => l.includes(q)); }
  /** A question closed for good: no message's fate opens it again. */
  private settled(q: Question) { for (const [id, l] of this.sent) { const rest = l.filter((x) => x !== q); if (rest.length) this.sent.set(id, rest); else this.sent.delete(id); } }
  /** The older host's questions a message closes: the open ones, and those another message closed that may never have
   *  arrived (each stays closed if either one does). */
  private closeOld(): Question[] {
    const qs = [...this.old].flatMap((id) => this.close(id) ?? []);
    this.old.clear();
    for (const q of [...this.sent.values()].flat()) if (this.wasOld.has(q.id) && !qs.includes(q)) qs.push(q);
    return qs;
  }
  /** A message given to a turn (`into`: as it ran), with what the agent hasn't been told. */
  private give(id: string, turn: string, into: boolean) {
    if (!this.commands.has(id)) for (const x of this.untold) x.by ??= id;
    // (what the turn began with stays that: the host may note later that it's on its way to the agent)
    const its = this.given.get(turn) ?? new Map<string, boolean>();
    this.given.set(turn, its.set(id, its.get(id) ?? into));
    if (this.ended?.turn === turn) this.verdict(turn, this.ended.completed);
  }
  /** Not with a turn after all. */
  private back(id: string) {
    for (const x of this.untold) if (x.by === id) delete x.by;
    for (const [t, ids] of this.given) if (ids.delete(id) && !ids.size) this.given.delete(t);
  }
  private verdict(turn: string, had: boolean, ids = [...(this.given.get(turn)?.keys() ?? [])]) { for (const id of ids) if (had) this.had(id); else this.lost(id); }
  /** The agent has this message. */
  private had(id: string) {
    for (const q of this.sent.get(id) ?? []) this.settled(q);
    this.untold = this.untold.filter((x) => x.by !== id);
    this.back(id);
    this.commands.delete(id);
  }
}
