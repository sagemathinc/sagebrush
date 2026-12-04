import test from "node:test";
import assert from "node:assert/strict";
import { clearPress, PressGate, pressAction, PRESS_GRACE, PRESS_KILL, PRESS_TAP } from "../src/prompt-press";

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
  assert.equal(pressAction(true, PRESS_GRACE, 0), "die");
  assert.equal(pressAction(true, PRESS_KILL - 1, 0), "die");
  assert.equal(pressAction(true, PRESS_KILL, 0), "set");
  // (once the input has seen the first, only a double tap's second tap is that press)
  assert.equal(pressAction(false, PRESS_TAP - 1, 0), "merge");
  assert.equal(pressAction(false, PRESS_TAP, 0), "set");
});

test("a deliberate second Ctrl-C after the first was seen raises again, as CPython's: 350 ms later, in the handler or the next input", () => {
  const gate = new PressGate();
  gate.intr = word();
  gate.inputStarts();
  // (the first press, which the input sees: its KeyboardInterrupt consumes it)
  assert.equal(gate.press(0), "set");
  Atomics.and(gate.intr, 0, ~1);
  // (a second, 350 ms later, while the except handler's time.sleep runs: a press of its own)
  assert.equal(gate.press(350), "set");
  assert.equal(Atomics.load(gate.intr, 0) & 1, 1);
  Atomics.and(gate.intr, 0, ~1);
  // (and in a next input, 350 ms after that one)
  gate.inputEnded();
  gate.inputStarts();
  assert.equal(gate.press(700), "set");
  assert.equal(Atomics.load(gate.intr, 0) & 1, 1);
});

test("the gate: a press in an input's last moment, which it never saw, is gone when it ends", () => {
  const gate = new PressGate();
  gate.intr = word();
  gate.inputStarts();
  // (a first press the input sees and consumes)
  assert.equal(gate.press(0), "set");
  Atomics.and(gate.intr, 0, ~1);
  // (a new press past the grace, in the input's last moment: set, and the input ends without seeing it)
  assert.equal(gate.press(PRESS_GRACE + 500), "set");
  assert.equal(Atomics.load(gate.intr, 0) & 1, 1);
  gate.inputEnded();
  assert.equal(Atomics.load(gate.intr, 0) & 1, 0);
});

test("the gate: a press left set before an input starts is cleared by its start, the soft-stop bit kept", () => {
  const gate = new PressGate();
  gate.intr = word();
  Atomics.or(gate.intr, 0, 1 | 4);
  gate.inputStarts();
  assert.equal(Atomics.load(gate.intr, 0), 4);
});

test("the gate: no word yet is SIGINT's default; a double tap is one press; a second unseen one is 'die'", () => {
  const gate = new PressGate();
  assert.equal(gate.press(0), "die");
  gate.intr = word();
  assert.equal(gate.press(10_000), "set");
  assert.equal(gate.press(10_050), "merge");
  assert.equal(gate.press(10_000 + PRESS_GRACE + 1), "die");
  // (last carries across inputs: a double tap's second tap after the next input started is still the first's)
  gate.inputEnded();
  gate.inputStarts();
  assert.equal(gate.press(10_000 + 10), "merge");
});
