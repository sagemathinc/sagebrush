// The questions a conversation's agent asked the person (its ask_person tool), and which of them are still open. Asking
// never waits: the agent goes on, and an answer comes to it as a message.
//   - The log is the only record: "chat.ask" {id, text, title?, options?, multiple?, turn_id?}, a "chat.message" with
//     `answers` (the question it answers), and "chat.dismiss" {question, by?} (by "agent": it took it back). What's open
//     is worked out from it one event at a time (apply), the same way as events are written and when a conversation is
//     opened, so the two can't disagree.
//   - A question stays open until its answer is taken, the person dismisses it, or the agent takes it back; no other
//     message closes it.
//   - An answer is with the agent once its turn completed, or said or did something after it. One that never was (its
//     message dropped, its turn over before that) leaves its question open again. So does the note of a dismissal: it's
//     given again.
//   - Ids are q1, q2, … in the order asked, never used twice in a conversation.
// (A question from a host before ids were kept has none in the log: it's given its number, and, as it was then, the
//  person's next message closes it, or the next question.)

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
/** Whether a message is a command of the agent's own program ("/compact", "/model opus"), which takes all of the message
 *  as its own: nothing is added to it. A path ("/tmp/x is missing") isn't one. */
export const isCommand = (message: string) => /^\/[A-Za-z][\w:-]*(?:\s|$)/.test(message);
/** What it's told, with the next message it gets, of the questions closed without an answer. */
export const dismissedNote = (qs: readonly Question[]) => (qs.length ? `\n\n[The person closed ${qs.length === 1 ? "your question" : "your questions"} ${qs.map((q) => `${q.id}, "${inShort(q, 80)}"`).join("; ")}, without an answer: use your own judgement there.]` : "");

type Ev = { t: number; method: string; params: Record<string, unknown> };
/** the events of a turn that show its agent at work (so it has what it was given before them) */
export const WORK = new Set(["text_delta", "thinking_delta", "message_revised", "tool_call_started", "tool_call_finished", "artifact"]);
const num = (id: string) => Number(id.slice(1));
const pick = (p: Record<string, unknown>, id: string, at: number): Question => ({
  id, text: String(p.text), ...(p.title ? { title: p.title as string } : {}), ...(p.options ? { options: p.options as QuestionOption[] } : {}), ...(p.multiple ? { multiple: true } : {}), at,
  ...(typeof p.turn_id === "string" ? { turn: p.turn_id } : {}),
});

export class Questions {
  private n = 0;
  private openQs: Question[] = [];
  /** ones without an id of their own in the log (an older host's) */
  private old = new Set<string>();
  /** answers on their way: their questions, by the message's id */
  private sent = new Map<string, Question>();
  /** closed by the person without an answer, and the agent not known to have heard it (by: the message it goes with) */
  private untold: { q: Question; by?: string }[] = [];
  /** the messages a turn was given, not yet known to be with its agent */
  private given = new Map<string, Set<string>>();
  /** the messages that are a command: nothing goes with them */
  private commands = new Set<string>();
  /** the last turn that ended, and whether it completed (a message's receipt can come after its turn's last event) */
  private ended: { turn: string; completed: boolean } | null = null;

  /** `changed`: what's open changed. */
  constructor(private changed: () => void = () => {}) {}

  /** One event of the log, in its order. */
  apply(e: Ev) {
    const p = e.params, id = typeof p.id === "string" ? p.id : undefined, turn = typeof p.turn_id === "string" ? p.turn_id : undefined;
    if (e.method === "turn.event") {
      const ev = p.event as { type?: string; outcome?: string } | undefined;
      if (!turn || !ev) return;
      if (WORK.has(ev.type ?? "")) this.verdict(turn, true);
      else if (ev.type === "turn_finished") this.turnOver(turn, ev.outcome === "completed");
    } else if (e.method === "chat.ask" && typeof p.text === "string") {
      this.n++;
      const q = id !== undefined && QUESTION_ID_RE.test(id) ? id : `q${this.n}`;
      if (q !== id) { this.closeOld(); this.old.add(q); }
      this.openQs.push(pick(p, q, e.t));
      this.changed();
    } else if (e.method === "chat.dismiss" && typeof p.question === "string") {
      const q = this.close(p.question);
      if (q && p.by !== "agent") this.untold.push({ q });
    } else if (e.method === "chat.message" && id !== undefined) {
      if (p.author === "person" && typeof p.text === "string" && !p.answers && isCommand(p.text)) this.commands.add(id);
      if (typeof p.answers === "string") { const q = this.close(p.answers); if (q) this.sent.set(id, q); }
      else if (p.author === "person") this.closeOld();
      if (turn) this.give(id, turn);
    } else if (e.method === "chat.receipt" && id !== undefined) {
      if (p.state === "dropped") this.lost(id);
      else if (p.state === "queued") this.back(id);
      else if (turn) this.give(id, turn);
    }
  }
  /** A turn is over: what it was given and isn't known to have had, it had if it completed; else it's given again. */
  turnOver(turn: string, completed: boolean) { this.ended = { turn, completed }; this.verdict(turn, completed); }
  /** No turn runs, and none will take what's on its way (the conversation was just opened). */
  settle() { for (const id of [...this.sent.keys()]) this.lost(id); for (const x of this.untold) delete x.by; this.given.clear(); }

  /** The open ones, in the order asked. */
  open(): Question[] { return [...this.openQs]; }
  find(id: string): Question | undefined { return this.openQs.find((q) => q.id === id); }
  /** Whether there was ever one by that id. */
  wasAsked(id: string) { return QUESTION_ID_RE.test(id) && num(id) <= this.n; }
  /** The id the next one gets. */
  nextId() { return `q${this.n + 1}`; }
  /** The dismissals to tell the agent of with these messages. */
  toTell(messages: readonly string[]): Question[] { return this.untold.filter((x) => x.by === undefined || messages.includes(x.by)).map((x) => x.q); }
  /** A message that won't reach the agent (its receipt may be written later): its question is open again. */
  lost(id: string) {
    this.back(id);
    const q = this.sent.get(id);
    if (!q) return;
    this.sent.delete(id);
    this.openQs.push(q);
    this.openQs.sort((a, b) => num(a.id) - num(b.id));
    this.changed();
  }

  private close(id: string): Question | undefined {
    const i = this.openQs.findIndex((q) => q.id === id);
    if (i < 0) return undefined;
    const [q] = this.openQs.splice(i, 1);
    this.changed();
    return q;
  }
  private closeOld() { for (const id of this.old) this.close(id); this.old.clear(); }
  /** A message given to a turn, with what the agent hasn't been told. */
  private give(id: string, turn: string) {
    if (!this.commands.has(id)) for (const x of this.untold) x.by ??= id;
    this.given.set(turn, (this.given.get(turn) ?? new Set()).add(id));
    if (this.ended?.turn === turn) this.verdict(turn, this.ended.completed);
  }
  /** Not with a turn after all. */
  private back(id: string) {
    for (const x of this.untold) if (x.by === id) delete x.by;
    for (const [t, ids] of this.given) if (ids.delete(id) && !ids.size) this.given.delete(t);
  }
  private verdict(turn: string, had: boolean) {
    const ids = this.given.get(turn);
    if (!ids) return;
    this.given.delete(turn);
    for (const id of ids) {
      this.commands.delete(id);
      if (!had) { this.lost(id); continue; }
      this.sent.delete(id);
      this.untold = this.untold.filter((x) => x.by !== id);
    }
  }
}
