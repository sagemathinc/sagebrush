// An agent's turn that a passing fault cut short goes on by itself, a few times: the provider was overloaded or couldn't be
// reached (after a wait that grows), or a usage limit is reached and its program said until when (then). Never after the
// provider's filter, nor for want of credit, a sign-in or room in the chat, nor what the person stopped, nor as the host
// stopped. The separate rules for a host update are in chats.ts.
//   - The plan ({at, n}) is in the turn's own "turn_finished" event: it's there with the end or not at all, also after a
//     restart, and nothing else has to be kept.
//   - It's over once another turn begins, whoever's: what the person or an agent writes goes first, and its turn starts by
//     being told of the one cut short (`leftLine`). Their Stop for it, and a cleared chat, end it too.
//   - After a refusal, or in a chat that's too long, the person can have the context cleared and the agent go on (chat.afresh).
//     The "chat.cleared" event then names the turn it goes on with, at once, so a host stopped just then still does it.
//   - The turn that goes on is a new one, begun by the host's own message (`goOnText`): that the last was cut short, why,
//     which steps of it ran, so that none is done twice unawares, and what it had been given. Noted as any wake is, so a
//     host killed as it's given never gives it twice.
//   - What was given is given again whole (given-again.ts).
//   - Several in a row are one try after another, till one ends well or the person writes: then it counts anew.
import { END_ROW, type EndKind } from "../../../web/workspace/agent-chat/turn-end.ts";
import { LOOK, type Step, stepLines } from "./given-again.ts";
import type { Afresh } from "./turnends.ts";

/** at: when it goes on (ms); n: which try that is. */
export type Again = { at: number; n: number };
/** waits: before each try after a passing fault, so there are as many; limit: after a limit is over;
 *  late: one this much overdue (the computer was off) isn't taken up; blocked: how soon it
 *  looks again when it can't start now; look: how often it looks at the clock at least (a computer that slept, or whose
 *  clock was set anew). */
export type GoesOnTimes = { waits: readonly number[]; limit: number; late: number; blocked: number; look: number };
export const GOES_ON: GoesOnTimes = { waits: [30_000, 120_000, 480_000, 1_200_000, 3_600_000], limit: 60_000, late: 86_400_000, blocked: 15_000, look: 60_000 };
const WEEK = 7 * 86_400_000 + 3_600_000;

/** When a turn that ended so goes on, if it does. n: which try; free: earliest time allowed by Retry-After or a reported sign-in reset.
 *  (Not all at the same moment: many agents share one provider and one limit.) */
export function planOf(kind: EndKind, n: number, free: number | null, T = GOES_ON, now = Date.now(), random = Math.random): Again | null {
  if (n > T.waits.length) return null;
  if (kind === "overloaded" || kind === "network") {
    const retryAt = free ?? 0;
    if (!Number.isFinite(retryAt) || retryAt > now + WEEK) return null;
    return { at: Math.max(retryAt, Math.round(now + T.waits[n - 1] * (0.8 + 0.4 * random()))), n };
  }
  if (kind !== "limit" || free === null || !Number.isFinite(free) || free > now + WEEK) return null;
  return { at: Math.round(Math.max(free, now) + T.limit * (1 + 2 * random())), n };
}
export const againOf = (x: unknown): Again | undefined => { const a = x as Again | null | undefined; return a && typeof a === "object" && Number.isFinite(a.at) && Math.abs(a.at) < 8e15 && Number.isSafeInteger(a.n) && a.n > 0 ? { at: a.at, n: a.n } : undefined; };

const AFRESH = { filter: "your provider's filter had refused this chat", full: "this chat had become too long for your model" };
/** What an agent has to know whose context was cleared for it to go on. `who`: its name for messages. */
export const ANEW = (who?: string) => `${who ? `You are @${who}. ` : ""}What was said here before is still in the chat for the person, but you don't have it. Look at your notes and your folder for what you were doing; if they don't say, ask the person.`;
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** What another turn begins with, when one that was to go on hasn't. */
export const leftLine = (left: { kind: EndKind; at: number; /** that was its context being cleared for it to go on */ afresh?: Afresh }, person: boolean, given: string, steps: readonly Step[], n: number, /** …or that was before the turn cut short */ cleared?: { who?: string }, /** the new message is what the person gave it with its empty context */ noted = false) => `[From this host, not the person's words: ${left.afresh ? `the person cleared your context and asked you to go on, as ${AFRESH[left.afresh]}` : `your last turn was cut short at ${utc(left.at)}: ${END_ROW[left.kind]}`}. ${left.afresh && noted ? "The message below is theirs, for you to begin with" : `The message below came before you could${left.afresh ? "" : " go on with it"}`}. ${cleared || left.afresh ? `${left.afresh ? "" : "The person had cleared your context before that turn. "}${ANEW(cleared?.who)} ` : ""}${left.afresh && !n ? "" : `${left.afresh ? `Your last turn had begun ${n === 1 ? "a step" : `${n} steps`} already. ` : ""}${LOOK} `}Then go on with that work too${person ? ", unless the person's message here says otherwise" : ""}.]\n`
  + `${steps.length ? stepLines(steps, n, "that turn") : ""}${given}\n\n[End of the earlier turn. The new message follows.]\n\n`;

/** What another turn ends with, when the last one's agent never answered what it was given. did: it had done or said something for
 *  it in a turn before that. */
export const unheardText = (given: string, did: boolean, steps: readonly Step[], n: number, anew = "") => `\n\n[From this host: the earlier request below ${did ? `isn't finished: its turn was cut short, and so was going on with it. ${LOOK} Follow the new message first, then go on with that work` : "is still unanswered: the turn it was given to failed. It may have reached you already. Follow the new message first"}. Leave out anything it supersedes.${anew && ` The person had cleared your context before that. ${anew}`}]${steps.length ? `\n${stepLines(steps, n, "that turn")}` : ""}${given}`;

/** The first words of what an agent is told after the person had its context cleared for it to go on (host-chats.ts wokenBy). */
export const AFRESH_HEAD = "[From this host (Sagebrush): the person cleared your context and asks you to go on";
/** …and all of it. `who`: its name for messages; `again`: the messages of its last turn follow; `begun`: how many steps that had begun. */
export function afreshText(x: { why: Afresh; who?: string; again: boolean; steps: readonly Step[]; begun: number }): string {
  return `${AFRESH_HEAD}${x.again ? " with your last messages" : ""}, as ${AFRESH[x.why]}. Lines that begin with > are quoted.]\n${ANEW(x.who)}`
    + `${x.begun ? ` Your last turn had begun ${x.begun === 1 ? "a step" : `${x.begun} steps`} already. ${LOOK}` : ""}${x.steps.length ? `\n\n${stepLines(x.steps, x.begun, "your last turn")}` : ""}${x.again ? "\n\nWhat your last turn had been given, to go on with now:" : ""}`;
}

/** The first words of the message a turn goes on with (the page knows it by them: host-chats.ts wokenBy). */
export const GO_ON_HEAD = "[From this host (Sagebrush): your last turn was cut short";
/** …and all of it. Steps are the last of `begun`. */
export function goOnText(x: { kind: EndKind; at: number; says?: string; n: number; of: number; steps: readonly Step[]; begun: number; /** its context was cleared before that */ afresh?: Afresh }): string {
  return `${GO_ON_HEAD} at ${utc(x.at)}: ${END_ROW[x.kind]}. Sagebrush has you go on with it now (try ${x.n} of ${x.of}); the person hasn't written since. Lines that begin with > are quoted.]\n`
    + `${x.says ? `It ended with: ${JSON.stringify(x.says)}. ` : ""}${LOOK} Then go on from where it stopped. If all of it is done already, say so.${x.afresh ? " The person had cleared your context before that turn: what was said here earlier is still in the chat for them, but you don't have it." : ""}`
    + `\n\n${x.steps.length ? stepLines(x.steps, x.begun, "that turn") : "It had begun no step that Sagebrush saw."}`;
}
