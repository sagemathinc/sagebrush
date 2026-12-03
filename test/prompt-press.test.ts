import test from "node:test";
import assert from "node:assert/strict";
import { clearPress, pressAction, PRESS_GRACE, PRESS_KILL } from "../src/prompt-press";

// The prompt's Ctrl-C while an input runs (src/prompt-press.ts), without a terminal: its races played step by step.
// The word is the interrupt word's bit 0 (Ctrl-C) and bit 2 (a soft stop), which a press must leave.
const word = () => new Int32Array(new SharedArrayBuffer(4));

test("a double tap whose second tap comes after the input saw the first is one press: nothing left for the next input", () => {
  const intr = word();
  // the first tap, at 0: set, and the input's KeyboardInterrupt consumes it
  assert.equal(pressAction(false, 0, -10_000), "set");
  Atomics.or(intr, 0, 1);
  Atomics.and(intr, 0, ~1);
  // the second, 50 ms later, while the input is still ending: the same press, not a new one
  assert.equal(pressAction((Atomics.load(intr, 0) & 1) !== 0, 50, 0), "merge");
  assert.equal(Atomics.load(intr, 0) & 1, 0);
});

test("a press the input never saw is gone before the next input runs, and the word's other bits stay", () => {
  const intr = word();
  Atomics.or(intr, 0, 1 | 4);
  // (the input ends without polling: the front clears the bit when it has run, and again before the next runs)
  clearPress(intr);
  assert.equal(Atomics.load(intr, 0), 4);
  Atomics.or(intr, 0, 1);
  clearPress(intr);
  assert.equal(Atomics.load(intr, 0), 4);
  clearPress(null);
});

test("presses: within the grace one press, then a second unseen one ends the process, later a new press", () => {
  assert.equal(pressAction(true, PRESS_GRACE - 1, 0), "merge");
  assert.equal(pressAction(false, PRESS_GRACE - 1, 0), "merge");
  assert.equal(pressAction(true, PRESS_GRACE, 0), "die");
  assert.equal(pressAction(true, PRESS_KILL - 1, 0), "die");
  assert.equal(pressAction(true, PRESS_KILL, 0), "set");
  assert.equal(pressAction(false, PRESS_GRACE, 0), "set");
});
