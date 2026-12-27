/** the protocol's bound on a chat.message's text, UTF-8 (design/workspace-agent-protocol.md) */
export const CHAT_TEXT_BYTES = 256 * 1024;

/** The text the agent is sent: the note, then the person's text; null when together they'd be over the protocol's
 *  bound (the message then goes alone, and the note waits for the next one). */
export function withPreface(pre: string, text: string): string | null {
  const all = `${pre}\n\n${text}`;
  return new TextEncoder().encode(all).length <= CHAT_TEXT_BYTES ? all : null;
}

// Replay preserves the opaque message id. Only the sender marks it with the length
// in UTF-16 units. A person's words alone can never turn into a disclosure.
export function splitPreface(id: string, text: string): { text: string; context?: string } {
  const n = Number(/^sbp\.([1-9]\d*)\.[a-z0-9]+$/.exec(id)?.[1]);
  if (!(n < text.length - 2) || text.slice(n, n + 2) !== "\n\n") return { text };
  return { text: text.slice(n + 2), context: text.slice(0, n) };
}

/** What stays the same of a message's id: a queued message has its plain id until it goes out with a note (`sbp.N.id`),
 *  so two copies of one chat (another tab's, a journal's) may name the same message either way. */
export const messageKey = (id: string): string => id.replace(/^sbp\.[1-9]\d*\./, "");
