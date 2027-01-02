// The messaging tools every agent on this host has (P6, part 2; messages/messages.ts). Who sends is the calling
// conversation (the tool endpoint's token), never anything in the call.
//   list_agents {}                                   every agent that shares a project or a tag with this one, by name, and what
//                                                    each does now; of one it can't write to now, why
//   send_message {to, text, within_minutes?, person_said?, expect_reply?, tell_after_minutes?, priority?, by?, copy_to?}  a message to an agent's name; says what became of it.
//                                                    person_said: the person's own messages that it's about, by address:
//                                                    this host shows them to the other agent itself (xchat/word.ts)
//                                                    expect_reply, tell_after_minutes: what this host tells the sender
//                                                    later of the turn that has it (messages/ends.ts)
import type { Messages } from "../messages/messages.ts";
import { WORDS_MAX } from "../xchat/word.ts";
import type { ToolTable } from "./table.ts";

/** `also`: lines about the projects an agent is in (who coordinates one: global/coordinator.ts); `called`: a tag as it's told, a
 *  project by its name. */
export function registerMessageTools(t: Pick<ToolTable, "register">, msgs: Messages, also: (chat: string) => string[] = () => [], called: (tag: string) => string = (t) => t) {
  t.register({
    name: "list_agents",
    uses: ["messages"],
    description: "The person's other agents that share a project or a tag with you, by name, with what each chat is called: these you may write to (send_message). It says what each does now: works, is idle, waits for the person, or was stopped, and why; what it wrote last, if you may read that; whose messages it hasn't answered, and what beginning a turn there is likely to cost. One on another of their computers is name@computer. One you can't write to now is listed with the reason. It says your own name too.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: async (chat) => {
      const away = await msgs.reachableAway(chat), here = msgs.around(chat), me = msgs.handleOf(chat), more = [...msgs.unsure(chat), ...also(chat)].map((l) => `\n${l}`).join("");
      const you = me ? `You are @${me}.` : "You have no name yet, as Sagebrush couldn't write it down, so you can't send or receive messages now: tell the person.";
      if (!here.length && !away.length) return `${you} No other agent shares a project or a tag with you, so there's no one to write to: the person puts agents in a project together, in the page.${more}`;
      const paused = msgs.isPaused() ? " The person has paused messages between agents on this computer: what you send is held until they resume them." : "";
      const line = (a: (typeof here)[number]) => `- ${a.handle ? `@${a.handle}` : "(no name)"} (tags: ${a.tags.map(called).join(", ")}) ${JSON.stringify(a.title.slice(0, 80))}${a.why ? `: you can't write to it now, ${a.why}` : a.state ? `; ${a.state}` : ""}`;
      return `${you}${paused} ${me ? "You may write to" : "The others are"} (quoted, their titles are the person's):\n${here.map(line).concat(away.map((a) => `- @${a.to} (tags: ${a.tags.map(called).join(", ")}) on another computer${a.connected ? a.state ? `; ${a.state}` : "" : ", not connected now: a message is held until it is"}`)).join("\n")}${more}`;
    },
  });
  t.register({
    name: "send_message",
    uses: ["messages"],
    description: "Write to one of the person's other agents directly, by its name (list_agents shows who). It arrives in that agent's conversation as yours, at once or when its turn ends, and it can answer you the same way. Use this for what one agent needs to know; the message board is for what several should. Say what you need plainly; don't send the same message again and again. If it rests on something the person said, name their message in person_said instead of retelling it. Never send a secret. If its turn is cut short, or it never gets the message, Sagebrush tells you: don't ask it again and again whether it's there.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "the agent's name, e.g. @lite-docs, or @lite-docs@studio on another computer" },
        text: { type: "string", description: "the message" },
        within_minutes: { type: "number", description: "if it can't be delivered within this many minutes (messages paused, its computer not connected), discard it. Not with low, by or copy_to: those may be read much later" },
        expect_reply: { type: "boolean", description: "true when you need an answer or a result: if that agent's turn ends and it sent you nothing, Sagebrush tells you. Leave it out for thanks, notices and answers" },
        tell_after_minutes: { type: "number", description: "if that agent hasn't even begun on it after this many minutes, Sagebrush tells you" },
        priority: { type: "string", enum: ["urgent", "normal", "low"], description: "urgent only if it's wrong to wait: something breaks, or that agent is about to do harm; it's given at once, also into a turn that runs. Left out, or normal: as that agent's turn ends, or after 15 minutes. low if it's enough that it reads this with its next turn, whenever that is: it begins none (into a turn that runs, after 30 minutes). Beginning a turn in a long conversation costs far more than the message, so low is right for what's only to be known" },
        by: { type: "string", description: "with low (or alone): a time with its zone, such as 2027-01-31T15:00-08:00. If that agent had no turn by then, this begins one. Not once the person has stopped that agent meanwhile: then it goes with its next turn" },
        task: { type: "integer", description: "the number of the task this is for, if it has one (an issue's, or one your coordinator gave): what the turn it begins costs is counted for that" },
        copy_to: { type: "array", items: { type: "string" }, description: "names of other agents that only need to know this: each gets a copy that says whose it is, and begins no turn" },
        person_said: { type: "array", items: { type: "string" }, description: `the person's own messages this rests on, at most ${WORDS_MAX}, each by its address (message:<chat>/<message>, from find_message): Sagebrush shows the other agent the person's words, when they were written, and what they answered, from its own record. For an agent on another computer only what the person's browser signed can go, and Sagebrush there checks it` },
      },
      required: ["to", "text"],
      additionalProperties: false,
    },
    handler: (chat, a) => msgs.sendCopies(chat, a.to, a.text, a.within_minutes, a.person_said, { expects: a.expect_reply, after: a.tell_after_minutes, priority: a.priority, by: a.by, task: a.task }, a.copy_to),
  });
}

/** An agent's own word for how often what isn't urgent may begin a turn (chats/turn-rate.ts). What the person writes never waits. */
export function registerCollectTool(t: Pick<ToolTable, "register">, rate: { every(chat: string): number; setEvery(chat: string, ms: number): void }, changed: (chat: string) => void = () => {}) {
  t.register({
    name: "collect",
    uses: ["messages"],
    description: "Have what isn't urgent collected for you: other agents' messages and what your watches, sensors and jobs say then begin at most one turn in so many minutes, with all that came. It spares the beginning of the turns it joins, not the work in them. Off until you set it. What the person writes, and what is marked urgent, still begins a turn at once; while you work, things come as before. minutes: at most 525,600, a year; 0 ends it; without minutes, it says how it is.",
    inputSchema: { type: "object", properties: { minutes: { type: "integer", minimum: 0 } }, additionalProperties: false },
    handler: (chat, a) => {
      if (a.minutes !== undefined) {
        if (!Number.isSafeInteger(a.minutes) || (a.minutes as number) < 0) return { text: "minutes is a whole number, 0 or more.", isError: true };
        try { rate.setEvery(chat, (a.minutes as number) * 60_000); } catch (e) { return { text: `Not changed: ${(e as Error).message}.`, isError: true }; }
        changed(chat);
      }
      const m = rate.every(chat) / 60_000;
      return m ? `What isn't urgent begins at most one turn of yours in ${m} minute${m === 1 ? "" : "s"}, all of it together. What the person writes, and what is urgent, comes at once.` : "Everything comes as it's sent: nothing is collected.";
    },
  });
}
