// What a message of an agent outside has come to, in words (program.ts; and cli.ts, which loads little else).
import type { Out } from "./disk.ts";

/** answers: the numbers of the messages that answer it. */
export function stateWords(m: Pick<Out, "state" | "went" | "why" | "became" | "no" | "unsure" | "to" | "place" | "expires">, answers: number[] = []): string {
  const to = `${m.to}@${m.place}`, re = answers.length ? ` It answered: ${answers.map((n) => `message ${n}`).join(", ")}.` : "";
  if (m.no) return m.unsure ? `It may not have arrived: ${m.no}.` : `Not delivered: ${m.no}.`;
  if (m.state === "waits") return `${m.went ? "Sent, with no answer yet" : "Waits here"}${m.why ? `: ${m.why}` : ""}. It goes by itself${m.expires ? `, if that's before ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}.`;
  const b = m.became;
  if (b?.state === "queued") return `Delivered: it waits in ${to}'s queue, which is busy.`;
  switch (b?.turn) {
    case "runs": return `Delivered: ${to} is working on it.${re}`;
    case "ended": return `Delivered: ${to} read it, and its turn is over.${re}`;
    case "failed": return `${to} had it, but its turn failed.${re}`;
    case "stopped": return `${to} had it, but the person stopped its turn.${re}`;
    case "cut": return `${to} had it, but its turn was cut off as its host or its program stopped.${re}`;
    default: return `Delivered to ${to}.${re}`;
  }
}
