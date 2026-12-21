// The messaging tools every agent on this host has (P6, part 2; messages/messages.ts). Who sends is the calling
// conversation (the tool endpoint's token), never anything in the call.
//   list_agents {}                                   the agents this one may write to (sharing a tag), with handles
//   send_message {to, text, within_minutes?}         a message to an agent's handle; says what became of it
import type { Messages } from "../messages/messages.ts";
import type { ToolTable } from "./table.ts";

export function registerMessageTools(t: ToolTable, msgs: Messages) {
  t.register({
    name: "list_agents",
    uses: ["messages"],
    description: "The person's other agents on this host you may write to (they share a tag with you), by handle. You need a handle of your own to send; the person gives it.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: (chat) => {
      const me = msgs.handleOf(chat);
      const them = msgs.reachable(chat);
      if (!me) return "You have no handle, so you can't send or receive messages. The person gives a conversation its handle and tags.";
      if (!them.length) return `You are @${me}. No other agent shares a tag with you, so there's no one to write to.`;
      return `You are @${me}. You may write to (quoted, their titles are the person's):\n${them.map((a) => `- @${a.handle} (tags: ${a.tags.join(", ")}) ${JSON.stringify(a.title.slice(0, 80))}`).join("\n")}`;
    },
  });
  t.register({
    name: "send_message",
    uses: ["messages"],
    description: "Send a message to another of the person's agents, by its handle (list_agents shows who). It arrives in that agent's conversation as yours. Say what you need plainly; don't send the same message again and again. Never send a secret.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "the agent's handle, e.g. @lite-docs" },
        text: { type: "string", description: "the message" },
        within_minutes: { type: "number", description: "if it can't be delivered within this many minutes (messages paused), discard it" },
      },
      required: ["to", "text"],
      additionalProperties: false,
    },
    handler: (chat, a) => msgs.send(chat, a.to, a.text, a.within_minutes),
  });
}
