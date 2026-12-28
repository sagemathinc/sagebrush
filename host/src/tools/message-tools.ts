// The messaging tools every agent on this host has (P6, part 2; messages/messages.ts). Who sends is the calling
// conversation (the tool endpoint's token), never anything in the call.
//   list_agents {}                                   the agents this one may write to (sharing a tag), with handles
//   send_message {to, text, within_minutes?}         a message to an agent's handle; says what became of it
import type { Messages } from "../messages/messages.ts";
import { madeBy } from "./calls.ts";
import type { ToolTable } from "./table.ts";

export function registerMessageTools(t: ToolTable, msgs: Messages) {
  t.register({
    name: "list_agents",
    uses: ["messages"], again: "reads",
    description: "The person's other agents you may write to (they share a tag with you), by handle; one on another of their hosts is handle@host. You need a handle of your own to send; the person gives it.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: async (chat) => {
      const me = msgs.handleOf(chat);
      const away = me ? await msgs.reachableAway(chat) : [], them = msgs.reachable(chat);
      if (!me) return "You have no handle, so you can't send or receive messages. The person gives a conversation its handle and tags.";
      if (!them.length && !away.length) return `You are @${me}. No other agent shares a tag with you, so there's no one to write to.`;
      return `You are @${me}. You may write to (quoted, their titles are the person's):\n${them.map((a) => `- @${a.handle} (tags: ${a.tags.join(", ")}) ${JSON.stringify(a.title.slice(0, 80))}`).concat(away.map((a) => `- @${a.to} (tags: ${a.tags.join(", ")}) on another host${a.connected ? "" : ", not connected now: a message is held until it is"}`)).join("\n")}`;
    },
  });
  t.register({
    name: "send_message",
    uses: ["messages"], again: "once",
    description: "Send a message to another of the person's agents, by its handle (list_agents shows who). It arrives in that agent's conversation as yours. Say what you need plainly; don't send the same message again and again. Never send a secret.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "the agent's handle, e.g. @lite-docs, or @lite-docs@studio on another host" },
        text: { type: "string", description: "the message" },
        within_minutes: { type: "number", description: "if it can't be delivered within this many minutes (messages paused, its host not connected), discard it" },
      },
      required: ["to", "text"],
      additionalProperties: false,
    },
    // (a call with an id is one message, whatever stops in between, and good for as long as it was when it was first asked)
    handler: (chat, a, call) => msgs.send(chat, a.to, a.text, a.within_minutes, call ? `am-${madeBy(call, "message", 8, () => "")}` : undefined, call?.again ? call.at : undefined),
  });
}
