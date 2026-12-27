// An agent's turn that a passing fault cut short goes on by itself, a few times: the provider was overloaded or couldn't be
// reached (after a wait that grows), or a usage limit is reached and its program said until when (then). Never after the
// provider's filter, nor for want of credit, a sign-in or room in the chat, nor what the person stopped, nor as the host
// went, nor for an end that isn't known: those are somebody's to see to.
//   - The plan ({at, n}) is in the turn's own "turn_finished" event: it's there with the end or not at all, also after a
//     restart, and nothing else has to be kept.
//   - It's over once another turn begins, whoever's: what the person or an agent writes goes first, and its turn starts by
//     being told of the one cut short (`leftLine`). Their Stop for it, and a cleared chat, end it too.
//   - The turn that goes on is a new one, begun by the host's own message (`goOnText`): that the last was cut short, why,
//     which steps of it ran, so that none is done twice unawares, and what it had been given. Noted as any wake is, so a
//     host killed as it's given never gives it twice.
//   - What was given is given again whole, never cut: a last line lost could be the one that matters. Only past HAND_MAX
//     are messages left out, whole ones, and the agent and the person are both told.
//   - Several in a row are one try after another, till one ends well or the person writes: then it counts anew.
import { END_ROW, type EndKind } from "../../../web/workspace/agent-chat/turn-end.ts";

/** at: when it goes on (ms); n: which try that is. */
export type Again = { at: number; n: number };
/** waits: before each try after a passing fault, so there are as many; limit: after a limit is over; soon: a wait shorter
 *  than this is nobody's news; late: one this much overdue (the computer was off) isn't taken up; blocked: how soon it
 *  looks again when it can't start now; look: how often it looks at the clock at least (a computer that slept, or whose
 *  clock was set anew). */
export type GoesOnTimes = { waits: readonly number[]; limit: number; soon: number; late: number; blocked: number; look: number };
export const GOES_ON: GoesOnTimes = { waits: [30_000, 120_000, 480_000, 1_200_000, 3_600_000], limit: 60_000, soon: 600_000, late: 86_400_000, blocked: 15_000, look: 60_000 };
const WEEK = 7 * 86_400_000 + 3_600_000;

/** When a turn that ended so goes on, if it does. n: which try; free: when a sign-in for it has room again, if known.
 *  (Not all at the same moment: many agents share one provider and one limit.) */
export function planOf(kind: EndKind, n: number, free: number | null, T = GOES_ON, now = Date.now(), random = Math.random): Again | null {
  if (n > T.waits.length) return null;
  if (kind === "overloaded" || kind === "network") return { at: Math.round(now + T.waits[n - 1] * (0.8 + 0.4 * random())), n };
  if (kind !== "limit" || free === null || !Number.isFinite(free) || free > now + WEEK) return null;
  return { at: Math.round(Math.max(free, now) + T.limit * (1 + 2 * random())), n };
}
export const againOf = (x: unknown): Again | undefined => { const a = x as Again | null | undefined; return a && typeof a === "object" && Number.isFinite(a.at) && Math.abs(a.at) < 8e15 && Number.isSafeInteger(a.n) && a.n > 0 ? { at: a.at, n: a.n } : undefined; };

const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
export const LOOK = "Its commands may have run, wholly or in part: look at what is there before you do one of them again.";
/** What another turn begins with, when one that was to go on hasn't. */
export const leftLine = (left: { kind: EndKind; at: number }, person: boolean) => `[From this host, not the person's words: your last turn was cut short at ${utc(left.at)}: ${END_ROW[left.kind]}. The message below came before you could go on with it. ${LOOK} Then go on with that work too${person ? ", unless the person's message here says otherwise" : ""}.]\n\n`;

/** One step of a turn, as its agent began it, and whether it ended. */
export type Step = { what: string; done: "ok" | "error" | null };
/** how many of the last steps are told */
export const STEPS = 20;
const line = (s: string, max: number) => { const l = s.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, " ").trim(); return l.length > max ? `${l.slice(0, max - 1)}…` : l; };
export const stepOf = (ev: Record<string, unknown>): Step => ({ what: line([ev.name ?? ev.tool, ev.summary].filter(Boolean).map(String).join(": "), 200), done: null });
/** The last steps of `n`, a line each. */
export const stepLines = (steps: readonly Step[], n: number, whose: string) => `The steps ${whose} had begun, as this host saw them${n > steps.length ? ` (the last ${steps.length} of ${n})` : ""}:\n${steps.map((s) => `> ${s.what} (${s.done === "ok" ? "done" : s.done === "error" ? "failed" : "not known whether it finished"})`).join("\n")}`;
const quoted = (s: string) => s.replace(/^/gm, "> ");
/** The most that is given again, quoted: many times the longest message (chats.ts MAX_MESSAGE), and well under what an
 *  agent's program takes at once (Codex: 1,048,576 characters). */
export const HAND_MAX = 600_000;
/** A message to give again: who it's from, in words. */
export type Given = { from: string; text: string; person: boolean };
/** Messages given again, each whole and quoted. What's more than `max` is left out, whole messages (`out`), the oldest
 *  first and the person's last, and the text says so. */
export function givenAgain(given: readonly Given[], max = HAND_MAX): { text: string; out: number } {
  let l = given.map((m) => ({ person: m.person, text: `\n\n${m.from}:\n${quoted(m.text)}` })), size = l.reduce((n, m) => n + m.text.length, 0);
  const all = l.length;
  while (size > max && l.length > 1) { const x = l.find((m) => !m.person) ?? l[0]; size -= x.text.length; l = l.filter((m) => m !== x); }
  const out = all - l.length;
  return { out, text: `${out ? `\n\n[${out} earlier message${out > 1 ? "s" : ""} of those you had been given ${out > 1 ? "aren't" : "isn't"} here, as all of them together are too long. If you don't have ${out > 1 ? "them" : "it"}, say so to the person before you do what may depend on ${out > 1 ? "them" : "it"}.]` : ""}${l.map((m) => m.text).join("")}` };
}
/** The first words of the message a turn goes on with (the page knows it by them: host-chats.ts wokenBy). */
export const GO_ON_HEAD = "[From this host (Sagebrush): your last turn was cut short";
/** …and all of it. steps: the last of `begun`; given: what the turn had (givenAgain). */
export function goOnText(x: { kind: EndKind; at: number; says?: string; n: number; of: number; steps: readonly Step[]; begun: number; given: string }): string {
  return `${GO_ON_HEAD} at ${utc(x.at)}: ${END_ROW[x.kind]}. This host has you go on with it now (try ${x.n} of ${x.of}); the person hasn't written since. Lines that begin with > are quoted.]\n`
    + `${x.says ? `It ended with: ${JSON.stringify(x.says)}. ` : ""}${LOOK} Then go on from where it stopped. If all of it is done already, say so.`
    + `\n\n${x.steps.length ? stepLines(x.steps, x.begun, "that turn") : "It had begun no step that this host saw."}${x.given}`;
}
