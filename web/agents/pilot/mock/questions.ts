// Questions an agent asks the person (F1), the store both sides keep: the fleet's (mock/index.ts, the ops
// question.ask / revise / withdraw / answer / decline) and the conversation pane's stub (chat/try.ts). No DOM.
// A set of questions is asked together and answered together. Each revision keeps the earlier ones. An answer must be
// to the current revision, or to an older one whose questions haven't changed since (stale_revision otherwise); a
// closed set takes no answer (set_closed). The page keeps its drafts and what it has seen itself (questions.ts).
import type { QAnswer, Question, QuestionSet } from "./types.ts";

export class QuestionError extends Error { constructor(readonly code: string, message: string) { super(message); } }
const fail = (code: string, message: string): never => { throw new QuestionError(code, message); };

/** The rule both sides use: a question changed if its text, kind or option labels did. A new header, description or
 *  recommendation alone doesn't make an answer stale. */
export const sameQuestion = (a?: Question, b?: Question) => !!a && !!b && JSON.stringify([a.text, a.kind, a.options.map((o) => o.label)]) === JSON.stringify([b.text, b.kind, b.options.map((o) => o.label)]);
/** question qid of the set is unchanged between revision rev and now */
export const unchangedSince = (s: QuestionSet, qid: string, rev: number) => sameQuestion(s.history.find((h) => h.revision === rev)?.questions.find((q) => q.id === qid), s.questions.find((q) => q.id === qid));
// (a set's questions: at least one, each with its own id)
const checkQuestions = (questions: Question[]) => { if (!Array.isArray(questions) || !questions.length || new Set(questions.map((q) => q?.id)).size !== questions.length) fail("bad_form", "questions with distinct ids are required"); };
const answered = (v?: QAnswer) => !!v && (v.choice.length > 0 || !!v.text.trim());

/** what the agent is told: every answer, naming the revision they answer */
export const answerText = (s: QuestionSet) => `Answers to "${s.title}" (revision ${s.answer!.revision}):\n` + s.questions.map((q) => { const v = s.answer!.values[q.id]; return `- ${q.header}: ${[...v.choice, v.text.trim()].filter(Boolean).join("; ")}`; }).join("\n");
export const declineText = (s: QuestionSet) => `I declined to answer "${s.title}".`;

/** one-click approvals (an approval set): a single question whose choices are these */
export const APPROVE = "Approve", NOT_NOW = "Not now";

export class QuestionStore {
  sets: QuestionSet[] = [];
  private n = 0;
  constructor(private now: () => number, private changed: (s: QuestionSet) => void) {}
  find(id: string) { return this.sets.find((x) => x.id === id) ?? fail("not_found", `no question set ${id}`); }
  open(agent?: string) { return this.sets.filter((s) => s.state === "open" && (!agent || s.agent === agent)); }
  ask(agent: string, title: string, questions: Question[], blocking = false, approval = false) {
    if (!title) fail("bad_form", "a title is required");
    checkQuestions(questions);
    const t = this.now(), set: QuestionSet = { id: `q${(++this.n).toString(36).padStart(3, "0")}`, agent, title, blocking, created: t, updated: t, state: "open", revision: 1, questions, history: [{ revision: 1, at: t, note: "", questions }], ...(approval ? { approval: true } : {}) };
    this.sets.push(set); this.changed(set); return set;
  }
  /** an approval: one question, Approve or Not now, answered with one click */
  askApproval(agent: string, title: string, text: string) {
    return this.ask(agent, title, [{ id: "decision", header: title, text, kind: "single", options: [{ label: APPROVE }, { label: NOT_NOW }], other: false }], true, true);
  }
  /** the agent changes its questions (all of them, as they now are), saying why. A declined set opens again, and so
   *  does an answered one, unless the revision only dropped questions: the answers that remain still stand. A set that
   *  opens again keeps its earlier answer, for the page to offer as drafts. */
  revise(id: string, questions: Question[], note: string) {
    const s = this.find(id);
    if (s.state === "withdrawn") fail("set_closed", "the set was withdrawn");
    checkQuestions(questions); // (a revision keeps at least one question: withdraw the set instead)
    s.revision++; s.questions = questions; s.note = note; s.updated = this.now();
    s.history.push({ revision: s.revision, at: s.updated, note, questions });
    if (s.state === "declined" || (s.state === "answered" && s.answer && !questions.every((q) => unchangedSince(s, q.id, s.answer!.revision)))) s.state = "open";
    this.changed(s); return s;
  }
  withdraw(id: string, note: string) {
    const s = this.find(id); if (s.state === "withdrawn") return s;
    s.state = "withdrawn"; s.note = note; s.updated = this.now(); this.changed(s); return s;
  }
  /** the person's answers to revision `revision`, checked and copied: what is signed, and then stored. Every current
   *  question is answered; a choice is one of its options' labels, at most one for a single choice and exactly one
   *  for an approval, none for a text question; the person's own words may go with any. */
  canonical(id: string, revision: number, values: Record<string, QAnswer>): Readonly<Record<string, QAnswer>> {
    const s = this.find(id);
    if (s.state !== "open") fail("set_closed", `the set is ${s.state}`);
    if (!s.questions.every((q) => revision === s.revision || unchangedSince(s, q.id, revision))) fail("stale_revision", `the questions changed since revision ${revision}: read revision ${s.revision} first`);
    const v: Record<string, QAnswer> = {};
    for (const q of s.questions) {
      const a = values?.[q.id], choice = Array.isArray(a?.choice) ? a.choice.map(String) : [], text = typeof a?.text === "string" ? a.text : "";
      const labels = new Set(q.options.map((o) => o.label));
      if (choice.some((c) => !labels.has(c)) || new Set(choice).size !== choice.length) fail("bad_form", `"${q.header}": choose among its options`);
      if ((q.kind === "single" && choice.length > 1) || (q.kind === "text" && choice.length) || (s.approval && choice.length !== 1)) fail("bad_form", `"${q.header}": ${s.approval ? "one choice" : q.kind === "single" ? "at most one choice" : "words, not choices"}`);
      if (!answered({ choice, text })) fail("bad_form", `no answer to "${q.header}"`);
      v[q.id] = Object.freeze({ choice: Object.freeze(choice) as string[], text });
    }
    return Object.freeze(v);
  }
  /** the person's answers to revision `revision` (canonical() decides what they are) */
  answer(id: string, revision: number, values: Record<string, QAnswer>) {
    const v = this.canonical(id, revision, values), s = this.find(id);
    s.answer = { revision: s.revision, at: this.now(), values: structuredClone(v) as Record<string, QAnswer> }; s.state = "answered"; s.updated = this.now();
    this.changed(s); return s;
  }
  /** the answer couldn't reach the agent: the set is open again */
  unanswer(id: string) { const s = this.find(id); if (s.state !== "answered") return s; s.state = "open"; s.answer = undefined; s.updated = this.now(); this.changed(s); return s; }
  decline(id: string) {
    const s = this.find(id);
    if (s.state !== "open") fail("set_closed", `the set is ${s.state}`);
    s.state = "declined"; s.updated = this.now(); this.changed(s); return s;
  }
}
