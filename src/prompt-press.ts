// A Ctrl-C at the prompt's front (src/cli.ts promptFront) while an input runs: what it does to the interrupt word
// the input's code polls (src/runtime/interrupt.ts, bit 0).  Pure, so that its races are tested without a terminal.

/** ms: a press this close to an unseen first is that press (a double tap lands both before any call could have
 * polled): four times the 250 ms in which a polling call honours a press. */
export const PRESS_GRACE = 1000;
/** ms: a press this close to a first the input has already seen is still that press, a double tap's second tap
 * (the 250 ms in which a polling call honours a press); a later one is a press of its own and raises again, as
 * CPython's second Ctrl-C does. */
export const PRESS_TAP = 250;
/** ms: a second press within this of an unseen first ends the process as SIGINT's default action would. */
export const PRESS_KILL = 2000;

/** What a press at `now` does, the last press having been at `last` and the Ctrl-C bit being `bitSet`: "merge", the
 * same press as the last (within PRESS_GRACE of it while the input hasn't seen that one yet, within PRESS_TAP once
 * it has: a double tap's second tap, after its KeyboardInterrupt while the input was still ending, would otherwise be
 * left set for the next input); "die", a second press while the first is still unseen; "set", a new press. */
export function pressAction(bitSet: boolean, now: number, last: number): "merge" | "die" | "set" {
  if (now - last < (bitSet ? PRESS_GRACE : PRESS_TAP)) return "merge";
  if (bitSet && now - last < PRESS_KILL) return "die";
  return "set";
}

/** The Ctrl-C bit cleared, the word's other bits left. */
export function clearPress(intr: Int32Array | null): void {
  if (intr !== null) Atomics.and(intr, 0, ~1);
}

/** The prompt's presses over its inputs: `intr`, the worker's interrupt word once it has handed it over; `last`,
 * the time of the last press that counted. `last` carries across inputs: a double tap's second tap that reaches the
 * front only after the next input has started is still the first press's (the cost: a deliberate press within
 * PRESS_TAP of the last, in this input or the next, is that press too). */
export class PressGate {
  intr: Int32Array | null = null;
  last = -Infinity;
  /** A press at `now` while an input runs: what pressAction says, the bit set (and a time.sleep woken) for "set". */
  press(now: number): "merge" | "die" | "set" {
    if (this.intr === null) return "die";
    const action = pressAction((Atomics.load(this.intr, 0) & 1) !== 0, now, this.last);
    if (action !== "set") return action;
    this.last = now;
    Atomics.or(this.intr, 0, 1); // (bit 0, Ctrl-C: the word's other bits left, src/runtime/interrupt.ts)
    Atomics.notify(this.intr, 0); // (a time.sleep waits on the flag)
    return action;
  }
  /** Before an input runs: no press left from before it. */
  inputStarts(): void {
    clearPress(this.intr);
  }
  /** When it has run: a press it never saw (one in its last moment, or during a call that doesn't poll) ends with it,
   * not in the next input; at the prompt a Ctrl-C only redraws, as CPython's. */
  inputEnded(): void {
    clearPress(this.intr);
  }
}
