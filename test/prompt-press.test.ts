import test from "node:test";
import assert from "node:assert/strict";
import { clearPress, PressGate, pressAction, PRESS_GRACE, PRESS_KILL } from "../src/prompt-press";

// The prompt's Ctrl-C while an input runs (src/prompt-press.ts), without a terminal: its races played step by step.
// The word is the interrupt word's bit 0 (Ctrl-C) and bit 2 (a soft stop), which a press must leave.
const word = () => new Int32Array(new SharedArrayBuffer(4));

test("a double tap whose second tap lands as the input ends is dropped by the end's clear: nothing left for the next input", () => {
  const gate = new PressGate();
  gate.intr = word();
  gate.inputStarts();
  // the first tap, at 0: set, and the input's KeyboardInterrupt consumes it
  assert.equal(gate.press(0), "set");
  Atomics.and(gate.intr, 0, ~1);
  // the second, 50 ms later, while the input is still ending: a press of its own, which the input never sees
  assert.equal(gate.press(50), "set");
  assert.equal(Atomics.load(gate.intr, 0) & 1, 1);
  gate.inputEnded();
  assert.equal(Atomics.load(gate.intr, 0) & 1, 0);
  gate.inputStarts();
  assert.equal(Atomics.load(gate.intr, 0) & 1, 0);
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
  // (once the input has seen the first, the next is always a press of its own)
  assert.equal(pressAction(false, 50, 0), "set");
  assert.equal(pressAction(false, PRESS_GRACE - 1, 0), "set");
});

test("a deliberate second Ctrl-C after the first was seen raises again, as CPython's: 200 ms later, in the handler or the next input", () => {
  const gate = new PressGate();
  gate.intr = word();
  gate.inputStarts();
  // (the first press, which the input sees: its KeyboardInterrupt consumes it)
  assert.equal(gate.press(0), "set");
  Atomics.and(gate.intr, 0, ~1);
  // (a second, 200 ms later, while the except handler's time.sleep runs: a press of its own)
  assert.equal(gate.press(200), "set");
  assert.equal(Atomics.load(gate.intr, 0) & 1, 1);
  Atomics.and(gate.intr, 0, ~1);
  // (and in a next input, 200 ms after that one)
  gate.inputEnded();
  gate.inputStarts();
  assert.equal(gate.press(400), "set");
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
  // (the clears between inputs: a press in the next input, however soon, is its own)
  gate.inputEnded();
  gate.inputStarts();
  assert.equal(gate.press(10_000 + 10), "set");
});

test("the gate: a press ends the native engine's current call too, where its control words are installed", () => {
  const gate = new PressGate(), buffer = new SharedArrayBuffer(24), native = new Uint32Array(buffer, 8, 4);
  gate.intr = new Int32Array(buffer, 0, 2);
  native.set([1, 0xffffffff, 7, 0]);
  assert.equal(gate.press(0), "set");
  assert.deepEqual([...native], [1, 7, 7, 0]);
  // (no native engine: they are left alone)
  native.set([0, 0xffffffff, 7, 0]);
  gate.inputEnded();
  assert.equal(gate.press(PRESS_KILL + 1), "set");
  assert.deepEqual([...native], [0, 0xffffffff, 7, 0]);
});
