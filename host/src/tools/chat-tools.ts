// The conversation tools every agent on this host has (the host's MCP server, endpoint.ts):
//   ask_person {question}   ask the person something; never waits (Chats.ask): the question shows in the
//                           conversation, which is marked as waiting for the person until their next message.
import type { Chats } from "../chats/chats.ts";
import { MAX_ASK } from "../chats/log.ts";
import type { ToolTable } from "./table.ts";

export function registerChatTools(t: ToolTable, chats: Chats) {
  t.register({
    name: "ask_person",
    description: "Ask the person who runs you a question, or tell them something needs their decision. It returns at once and never waits for the answer: the question shows in this conversation, which is marked as waiting for them. Ask only when you can't reasonably go on without them, then finish your turn; their answer comes as their next message.",
    inputSchema: { type: "object", properties: { question: { type: "string", description: `the question, plainly (at most ${MAX_ASK} characters)` } }, required: ["question"], additionalProperties: false },
    // (it reaches nothing beyond its conversation: offered to a strict open model too)
    uses: [],
    handler: (chat, a) => {
      if (typeof a.question !== "string" || !a.question.trim()) return { text: "ask_person needs a question (text).", isError: true };
      return chats.ask(chat, a.question);
    },
  });
}
