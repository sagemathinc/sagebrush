// The tool an agent asks for a clone with (clones/clones.ts): a request the person decides, never a clone. Who asks is
// the calling conversation (the tool endpoint's token). Registered only on a host where cloning is on.
//   clone_agent {reason, source?, name?, authority?, summary?, sensors?}
import type { Clones } from "../clones/clones.ts";
import type { ToolTable } from "./table.ts";

export function registerCloneTools(t: Pick<ToolTable, "register">, clones: Clones) {
  t.register({
    name: "clone_agent",
    description: [
      "Ask the person for a clone of an agent on this computer (yourself, or another by its name): a new conversation with the same agent, model and settings, which knows nothing of the old one unless you ask for a summary. Nothing is made until the person approves it in the Agents page; don't wait for it, you're told what they decided.",
      "authority: the tags the clone gets, which say whom it may write to and which memory groups it reads. shared (the default): the tags you and the source both have. source: the source's. mine: yours. Or a list of tags agents here have. Ask for no more than the work needs: each tag you don't have yourself is marked for the person, and so is an agent that may do more than you may.",
      "summary: give it the end of the source's conversation. sensors: propose copies of the source's sensors in it (each still needs the person's approval).",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        reason: { type: "string", description: "what the clone is for, in a sentence or two, for the person" },
        source: { type: "string", description: "self (the default), or an agent's name" },
        name: { type: "string", description: "the clone's name (default: the source's with the next free number)" },
        authority: { type: ["string", "array"], items: { type: "string" } },
        summary: { type: "boolean" }, sensors: { type: "boolean" },
      },
      required: ["reason"],
      additionalProperties: false,
    },
    handler: (chat, a) => { const r = clones.ask(chat, a); return r.ok ? r.text : { text: `Not asked: ${r.why}.`, isError: true }; },
    // (no `uses`: never offered to an open model, which must not ask for a wider agent than itself)
  });
}
