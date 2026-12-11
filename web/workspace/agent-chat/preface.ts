// The note the Agents page puts in front of the person's message (agents/delegate.ts taskNewsText): how it starts, the
// one text the agent is sent, and how a message the agent gives back (a replay into another tab, its mirror) is split
// again into the person's own words and the note. Every string inside the note is JSON-quoted, so no raw line break
// is in it: its first "]\n\n" is its end.

export const PREFACE_START = "[Sagebrush, for context (not typed by the person";
/** the protocol's bound on a chat.message's text, UTF-8 (design/workspace-agent-protocol.md) */
export const CHAT_TEXT_BYTES = 256 * 1024;

/** The text the agent is sent: the note, then the person's text; null when together they'd be over the protocol's
 *  bound (the message then goes alone, and the note waits for the next one). */
export function withPreface(pre: string, text: string): string | null {
  const all = `${pre}\n\n${text}`;
  return new TextEncoder().encode(all).length <= CHAT_TEXT_BYTES ? all : null;
}

/** A message as the agent has it, split into the person's words and the note in front of them, if there is one. */
export function splitPreface(text: string): { text: string; context?: string } {
  if (!text.startsWith(PREFACE_START)) return { text };
  const end = text.indexOf("]\n\n");
  return end < 0 ? { text } : { text: text.slice(end + 3), context: text.slice(0, end + 1) };
}
