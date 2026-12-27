// The messaging tools every agent on this host has (P6, part 2; messages/messages.ts). Who sends is the calling
// conversation (the tool endpoint's token), never anything in the call.
//   list_agents {}                                   the agents this one may write to (sharing a tag), with handles
//   send_message {to, text, within_minutes?}         a message to an agent's handle; says what became of it
import type { Messages } from "../messages/messages.ts";
import type { ToolTable } from "./table.ts";

/** `also`: lines about the projects an agent is in (who coordinates one: global/coordinator.ts). */
export function registerMessageTools(t: Pick<ToolTable, "register">, msgs: Messages, also: (chat: string) => string[] = () => []) {
  t.register({
    name: "list_agents",
    uses: ["messages"],
    description: "The person's other agents you may write to (they share a project or a tag with you), by handle; one on another of their hosts is handle@host, one that runs outside all of them is handle@outside. You need a handle of your own to send; the person gives it in the page.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: async (chat) => {
      const me = msgs.handleOf(chat);
      const away = me ? await msgs.reachableAway(chat) : [], outside = me ? msgs.outside.reachable(chat) : [], them = msgs.reachable(chat);
      if (!me) return "You have no handle, so you can't send or receive messages. The person gives a conversation its name and its project, in the page.";
      const more = also(chat).map((l) => `\n${l}`).join("");
      if (!them.length && !away.length && !outside.length) return `You are @${me}. No other agent shares a tag with you, so there's no one to write to.${more}`;
      return `You are @${me}. You may write to (quoted, their titles are the person's):\n${them.map((a) => `- @${a.handle} (tags: ${a.tags.join(", ")}) ${JSON.stringify(a.title.slice(0, 80))}`).concat(away.map((a) => `- @${a.to} (tags: ${a.tags.join(", ")}) on another host${a.connected ? "" : ", not connected now: a message is held until it is"}`), outside.map((a) => `- @${a.to} (tags: ${a.tags.join(", ")}) outside, on ${JSON.stringify(a.computer)}${a.ended ? ", let in no longer: its last day has passed" : a.left ? ", which it left: it can't be written to till it's connected again" : a.connected ? "" : `, not connected now${a.seen}: a message is held until it is`}${a.unread ? `; ${a.unread} of yours ${a.unread === 1 ? "is" : "are"} on its computer and not read yet` : ""}`)).join("\n")}${more}`;
    },
  });
  t.register({
    name: "send_message",
    uses: ["messages"],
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
    handler: (chat, a) => msgs.send(chat, a.to, a.text, a.within_minutes),
  });
}
