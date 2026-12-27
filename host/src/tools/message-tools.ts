// The messaging tools every agent on this host has (P6, part 2; messages/messages.ts). Who sends is the calling
// conversation (the tool endpoint's token), never anything in the call.
//   list_agents {}                                   the agents this one may write to (sharing a tag), with handles, and
//                                                    what each does now (messages/ends.ts)
//   send_message {to, text, within_minutes?, expect_reply?, tell_after_minutes?}
//                                                    a message to an agent's handle; says what became of it
//   clear_agent {to, text}                           a project's coordinator has an agent of it start afresh whose provider
//                                                    refuses whatever it's asked (messages/unstick.ts), and gives it `text`
import type { Messages } from "../messages/messages.ts";
import type { Unstick } from "../messages/unstick.ts";
import type { ToolTable } from "./table.ts";

/** `also`: lines about the projects an agent is in (who coordinates one: global/coordinator.ts). */
export function registerMessageTools(t: Pick<ToolTable, "register">, msgs: Messages, also: (chat: string) => string[] = () => [], unstick?: Unstick) {
  if (unstick) t.register({
    name: "clear_agent",
    uses: ["messages"],
    description: "Only for a project's coordinator, and only for an agent of that project of which list_agents says that its provider refuses every message till its context is cleared: clear its context and give it work. It then knows nothing said in its chat before (the person still sees it all, and that you did this); its notes stay. In the text say what it's to do, whole, and truthfully: this isn't a way round the filter. If it's refused again, ask the person.",
    inputSchema: { type: "object", properties: { to: { type: "string", description: "the agent's handle, as in send_message" }, text: { type: "string", description: "its work now, with all it needs to know" } }, required: ["to", "text"], additionalProperties: false },
    handler: (chat, a) => unstick.clear(chat, a.to, a.text),
  });
  t.register({
    name: "list_agents",
    uses: ["messages"],
    description: "The person's other agents you may write to (they share a project or a tag with you), by handle, and what each does now: works, is idle, waits for the person, or was stopped, and why; what it wrote last, and whose messages it hasn't answered; one on another of their hosts is handle@host, one that runs outside all of them is handle@outside. You need a handle of your own to send; the person gives it in the page.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: async (chat) => {
      const me = msgs.handleOf(chat);
      const away = me ? await msgs.reachableAway(chat) : [], outside = me ? msgs.outside.reachable(chat) : [], them = msgs.reachable(chat);
      if (!me) return "You have no handle, so you can't send or receive messages. The person gives a conversation its name and its project, in the page.";
      const more = also(chat).map((l) => `\n${l}`).join("");
      if (!them.length && !away.length && !outside.length) return `You are @${me}. No other agent shares a tag with you, so there's no one to write to.${more}`;
      return `You are @${me}. You may write to (quoted, their titles are the person's):\n${them.map((a) => `- @${a.handle} (tags: ${a.tags.join(", ")}) ${JSON.stringify(a.title.slice(0, 80))}${a.state ? `; ${a.state}` : ""}`).concat(away.map((a) => `- @${a.to} (tags: ${a.tags.join(", ")}) on another host${a.connected ? a.state ? `; ${a.state}` : "" : ", not connected now: a message is held until it is"}`), outside.map((a) => `- @${a.to} (tags: ${a.tags.join(", ")}) outside, on ${JSON.stringify(a.computer)}${a.ended ? ", let in no longer: its last day has passed" : a.left ? ", which it left: it can't be written to till it's connected again" : a.connected ? "" : `, not connected now${a.seen}: a message is held until it is`}${a.unread ? `; ${a.unread} of yours ${a.unread === 1 ? "is" : "are"} on its computer and not read yet` : ""}`)).join("\n")}${more}`;
    },
  });
  t.register({
    name: "send_message",
    uses: ["messages"],
    description: "Send a message to another of the person's agents, by its handle (list_agents shows who). It arrives in that agent's conversation as yours. Say what you need plainly; don't send the same message again and again. Never send a secret. If its turn is cut short, or it never gets the message, this host tells you: don't ask it again and again whether it's there.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "the agent's handle, e.g. @lite-docs, or @lite-docs@studio on another host" },
        text: { type: "string", description: "the message" },
        within_minutes: { type: "number", description: "if it can't be delivered within this many minutes (messages paused, its host not connected), discard it" },
        expect_reply: { type: "boolean", description: "true when you need an answer or a result: if that agent's turn ends and it sent you nothing, this host tells you. Leave it out for thanks, notices and answers" },
        tell_after_minutes: { type: "number", description: "if that agent hasn't even begun on it after this many minutes, this host tells you" },
      },
      required: ["to", "text"],
      additionalProperties: false,
    },
    handler: (chat, a) => msgs.send(chat, a.to, a.text, a.within_minutes, { expects: a.expect_reply, after: a.tell_after_minutes }),
  });
}
