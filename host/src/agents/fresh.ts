// A fresh run: what one of a sensor's wakes starts when the sensor has `fresh {instructions}` (sensors/sensors.ts). The
// conversation's agent isn't woken; a new session of the same program answers it, in a turn of the conversation's own
// log, with the conversation's model, folder, mode and tools, and none of its context. It ends with that turn, and its
// session with it: the conversation's own is neither read nor changed. What it has to say to the conversation's agent it
// says with notify_agent (tools/sensor-tools.ts).
//   - Its driver is the conversation's, under a name of its own (freshKey), so the two sessions' programs, private files
//     and records are never each other's.
import { quote } from "../checks/checks.ts";

/** What a wake of such a sensor carries, held with it (watches.ts) and in its message's line in the log. */
export type Fresh = { sensor: string; title: string; instructions: string; /** the wake's cause (watches/budget.ts), for what its run tells the conversation's agent */ cause?: string };
/** A sensor's instructions for its fresh runs, at most. */
export const INSTRUCTIONS_MAX = 4_000;
export const isFresh = (x: any): x is Fresh => !!x && typeof x === "object" && ["sensor", "title", "instructions"].every((k) => typeof x[k] === "string");

const MARK = "+fresh";
/** The name a conversation's fresh run goes by at its driver, and the conversation a driver's name is of. */
export const freshKey = (chat: string) => chat + MARK;
export const chatOf = (key: string) => (key.endsWith(MARK) ? key.slice(0, -MARK.length) : key);
/** A callback of the conversation's, for a driver that may name a fresh run of it. */
export const ofChat = <A extends unknown[], R>(f: (chat: string, ...a: A) => R) => (key: string, ...a: A): R => f(chatOf(key), ...a);
/** One about the conversation's own session, which a fresh run isn't. */
export const notFresh = <A extends unknown[]>(f: ((chat: string, ...a: A) => void) | undefined) => (key: string, ...a: A): void => { if (chatOf(key) === key) f?.(key, ...a); };

/** What a fresh run is given: that it's one, its instructions, and what woke it (`text`, the host's message: what it
 *  quotes is untrusted, and says so). */
export const freshPrompt = (f: Fresh, text: string) => `This is a fresh run for the sensor ${quote(f.title, 100)} (${f.sensor}): a short session of its own that this host started, with nothing said before in it. It ends when you finish. You aren't the conversation this sensor belongs to, and that conversation's agent doesn't see this run: if your instructions say to tell it something, use notify_agent, briefly. A question you ask the person is answered to that agent, after this run.

Your instructions, which the person approved with the sensor:

${f.instructions}

Your last message is what the person sees first of this run: begin it with one line that says what came of it.

What started this run:

${text}`;
