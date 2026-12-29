// What the last turn says in the sidebar, Activity and the conversation itself.
import type { Thread } from "../../workspace/agent-chat/events";
import { againAt, END_ROW, type EndKind, hereEnd, sentence } from "../../workspace/agent-chat/turn-end";

export function stoppedHere(t: Thread): { kind: EndKind; says: string; at: number; again?: number } | null {
  const turn = t.entries.findLast((e) => e.kind === "turn");
  return turn && turn.outcome === "error" && !turn.retried && !turn.away && turn.cut?.by !== "person" ? { kind: turn.error ? hereEnd(turn.error.code, turn.error.message) : "unknown" as const, says: sentence(turn.error?.message), at: turn.finished ?? turn.started } : null;
}
/** …said of it anywhere but in its chat. */
export const stopWords = (s: { kind: EndKind; again?: number }, when = "") => `Stopped: ${END_ROW[s.kind]}${when}${s.again ? `. ${goesOn(s.again)}` : ""}`;
export const goesOn = (at: number) => `It goes on by itself ${againAt(at)}`;
