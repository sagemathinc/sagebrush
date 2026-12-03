// A Ctrl-C at the prompt's front (src/cli.ts promptFront) while an input runs: what it does to the interrupt word
// the input's code polls (src/runtime/interrupt.ts, bit 0).  Pure, so that its races are tested without a terminal.

/** ms: taps this close are one press (a double tap lands both before any call could have polled): four times the
 * 250 ms in which a polling call honours a press. */
export const PRESS_GRACE = 1000;
/** ms: a second press within this of an unseen first ends the process as SIGINT's default action would. */
export const PRESS_KILL = 2000;

/** What a press at `now` does, the last press having been at `last` and the Ctrl-C bit being `bitSet`: "merge", the
 * same press as the last (within PRESS_GRACE of it, whether or not the input has seen that one yet: a tap that came
 * after its KeyboardInterrupt, while the input was still ending, would otherwise be left set for the next input);
 * "die", a second press while the first is still unseen; "set", a new press. */
export function pressAction(bitSet: boolean, now: number, last: number): "merge" | "die" | "set" {
  if (now - last < PRESS_GRACE) return "merge";
  if (bitSet && now - last < PRESS_KILL) return "die";
  return "set";
}

/** The Ctrl-C bit cleared, the word's other bits left: before an input runs and when it has run, so that a press
 * never outlives its input (at the prompt a Ctrl-C only redraws, as CPython's). */
export function clearPress(intr: Int32Array | null): void {
  if (intr !== null) Atomics.and(intr, 0, ~1);
}
