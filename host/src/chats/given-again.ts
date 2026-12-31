// The words with which an agent is given again what a turn of its had that didn't end well (turnends.ts workOf): after its
// context was cleared, say. What was given goes in whole, never cut: a last line lost could be the one that matters. Only
// past HAND_MAX are messages left out, whole ones, and the agent and the person are both told.
export const LOOK = "Its commands may have run, wholly or in part: look at what is there before you do one of them again.";
/** One step of a turn, as its agent began it, and whether it ended. */
export type Step = { what: string; done: "ok" | "error" | null };
/** how many of the last steps are told */
export const STEPS = 20;
const line = (s: string, max: number) => { const l = s.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, " ").trim(); return l.length > max ? `${l.slice(0, max - 1)}…` : l; };
export const stepOf = (ev: Record<string, unknown>): Step => ({ what: line([ev.name ?? ev.tool, ev.summary].filter(Boolean).map(String).join(": "), 200), done: null });
/** The last steps of `n`, a line each. */
export const stepLines = (steps: readonly Step[], n: number, whose: string) => `The steps ${whose} had begun, as Sagebrush saw them${n > steps.length ? ` (the last ${steps.length} of ${n})` : ""}:\n${steps.map((s) => `> ${s.what} (${s.done === "ok" ? "done" : s.done === "error" ? "failed" : "not known whether it finished"})`).join("\n")}`;
const quoted = (s: string) => s.replace(/^/gm, "> ");
/** The most that is given again, quoted: many times the longest message (chats.ts MAX_MESSAGE), and well under what an
 *  agent's program takes at once (Codex: 1,048,576 characters). */
export const HAND_MAX = 600_000;
/** A message to give again: who it's from, in words. */
export type Given = { from: string; text: string; person: boolean; answer?: string };
/** Messages given again, each whole and quoted. What's more than `max` is left out, whole messages (`out`), the oldest
 *  first and the person's last, and the text says so. */
export function givenAgain(given: readonly Given[], max = HAND_MAX): { text: string; out: number; answers: string[] } {
  let l = given.map((m) => ({ person: m.person, answer: m.answer, text: `\n\n${m.from}:\n${quoted(m.text)}` })), size = l.reduce((n, m) => n + m.text.length, 0);
  const all = l.length;
  while (size > max && l.length > 1) { const x = l.find((m) => !m.person) ?? l[0]; size -= x.text.length; l = l.filter((m) => m !== x); }
  const out = all - l.length;
  return { out, answers: l.flatMap((m) => m.answer ?? []), text: `${out ? `\n\n[${out} earlier message${out > 1 ? "s" : ""} of those you had been given ${out > 1 ? "aren't" : "isn't"} here, as all of them together are too long. If you don't have ${out > 1 ? "them" : "it"}, say so to the person before you do what may depend on ${out > 1 ? "them" : "it"}.]` : ""}${l.map((m) => m.text).join("")}` };
}
