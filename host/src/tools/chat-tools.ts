// The conversation tools every agent on this host has (the host's MCP server, endpoint.ts):
//   ask_person {questions}   ask the person 1 to 3 questions; never waits (Chats.ask): they show in the conversation and
//                            in the person's list of what waits for them, each open until it's answered or dismissed,
//                            and an answer comes to the agent as a message.
//   withdraw_question {id}   take back one that's settled otherwise (the person said it in an ordinary message).
//   turn_meta {subject?, priority?}   what the running turn is about, for the person's list of turns: an event of that
//                            turn, never of one that ended; the last call wins.
import { TURN_PRIORITIES, TURN_SUBJECT_MAX, turnSubject } from "../../../web/workspace/agent-chat/events.ts";
import type { Chats } from "../chats/chats.ts";
import { askedOf, MAX_ASK, MAX_ASK_CALL, MAX_ASK_TITLE, MAX_OPTIONS, QUESTION_ID_RE } from "../chats/questions.ts";
import type { ToolTable } from "./table.ts";

export function registerChatTools(t: ToolTable, chats: Chats) {
  t.register({
    name: "ask_person",
    description: "Ask the person who runs you one to three questions, or tell them something needs their decision, and keep working. It returns at once and never waits: each question stays open for the person until they answer it, and each answer comes to you as a message, into this turn if it still runs, or as a new one. Go on with everything that doesn't depend on the answers. Ask only what you can't reasonably decide or find out yourself, each question by itself and complete: the person may read it hours later, without the rest of the conversation in mind. Never ask for a password, key or token.",
    inputSchema: {
      type: "object",
      properties: {
        questions: {
          type: "array", minItems: 1, maxItems: MAX_ASK_CALL, description: "the questions, each answered by itself",
          items: {
            type: "object",
            properties: {
              question: { type: "string", description: `the whole question, plainly, with what's needed to answer it (at most ${MAX_ASK} characters)` },
              title: { type: "string", description: `a few words for a list of questions (at most ${MAX_ASK_TITLE} characters)` },
              options: {
                type: "array", maxItems: MAX_OPTIONS, description: "suggested answers, if there are some: the person can always write their own",
                items: { type: "object", properties: { label: { type: "string", description: "the answer" }, description: { type: "string", description: "what choosing it means" } }, required: ["label"], additionalProperties: false },
              },
              multiple: { type: "boolean", description: "whether several options can be chosen" },
            },
            required: ["question"], additionalProperties: false,
          },
        },
        question: { type: "string", description: "a single plain question, instead of `questions`" },
      },
      additionalProperties: false,
    },
    // (it reaches nothing beyond its conversation: offered to a strict open model too)
    // (the same questions asked again while they're open are those that are there)
    uses: [], again: "once",
    handler: (chat, a) => {
      if ((a.questions === undefined) === (a.question === undefined)) return { text: "ask_person needs `questions` (a list), or one plain `question`.", isError: true };
      let asked;
      try { asked = (a.questions === undefined ? [{ question: a.question }] : a.questions as unknown[]).map(askedOf); }
      catch (e) { return { text: `Nothing was asked: ${(e as Error).message}.`, isError: true }; }
      return chats.ask(chat, asked);
    },
  });
  t.register({
    name: "withdraw_question",
    description: "Take back a question you asked with ask_person that no longer needs an answer: you found it out yourself, or the person settled it in another message. It leaves their list of what waits for them.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "the question's id, as ask_person gave it (q1)" } }, required: ["id"], additionalProperties: false },
    uses: [], again: "once",
    handler: (chat, a, call) => {
      const id = String(a.id);
      if (QUESTION_ID_RE.test(id) && chats.dismiss(chat, id, "agent")) return `${id} is withdrawn.`;
      const open = chats.openQuestions(chat).map((q) => q.id);
      if (call?.again && QUESTION_ID_RE.test(id) && !open.includes(id)) return `${id} isn't open any more.`;
      return { text: `${id.slice(0, 20)} isn't an open question of yours (${open.length ? `open: ${open.join(", ")}` : "none is open"}).`, isError: true };
    },
  });
  t.register({
    name: "turn_meta",
    description: `Say what this turn is about, for the person's list of turns. subject: one line on what it did or asks, plain text, at most ${TURN_SUBJECT_MAX} characters ("" clears it). priority: high when it needs the person (a decision, results they asked for), normal, or low (for the record). Call it as often as you like while the turn runs, best near its end, when you know what came of it: the last call wins. Without a subject the list shows your reply's first line; without a priority, a turn the person started is normal and any other low. A question asked with ask_person is high by itself.`,
    inputSchema: { type: "object", properties: { subject: { type: "string" }, priority: { type: "string", enum: [...TURN_PRIORITIES] } }, additionalProperties: false },
    uses: [], again: "once",
    handler: (chat, a) => {
      if (a.subject === undefined && a.priority === undefined) return { text: "Give a subject, a priority, or both.", isError: true };
      if (a.priority !== undefined && !(TURN_PRIORITIES as readonly unknown[]).includes(a.priority)) return { text: `priority is one of ${TURN_PRIORITIES.join(", ")}.`, isError: true };
      const said = { ...(a.subject === undefined ? {} : { subject: turnSubject(a.subject as string) }), ...(a.priority === undefined ? {} : { priority: a.priority }) };
      if (!chats.inTurn(chat, { type: "turn_meta", ...said })) return { text: "Only while your turn runs.", isError: true };
      return [said.subject === undefined ? "" : said.subject ? `The list says: ${said.subject}` : "The list shows your reply's first line.", said.priority === undefined ? "" : `Priority: ${said.priority}.`].filter(Boolean).join("\n");
    },
  });
}
