// Ctrl-C for Python code and the engines.  The embedding (the notebook
// page, the launcher, the Jupyter kernel) requests it from another thread:
// the array lives in a SharedArrayBuffer when the page is cross-origin
// isolated, and the worker hands it to the page.  Compiled Python loops test
// it once per iteration (`if (INTR[0] & 1) interrupted();`), and the
// WebAssembly engine reads it through its `sagebrush.interrupted` import.
// Elsewhere (Node, a page without isolation) it is a plain array that stays
// 0.  INTR[1] is for the embedding: the notebook's worker skips queued runs
// up to that id.  (In Node, where shared memory is always available, it is
// shared too: the Jupyter kernel interrupts its worker thread through it.)
import { fullGc } from "./gc";
import { JS_ENGINE } from "./js-engine";

const g = globalThis as any;
// Bytes 8 to 23 of the shared buffer are the native engine's control words
// (engine/node, design N1 r3.2: VERSION, STOP_UPTO, RUN, reserved), so that a
// Ctrl-C from any thread holding this buffer also stops the native engine's
// current call (requestCtrlC below; engine.ts installs and advances them).
export const NATIVE_CONTROL_BYTE = 8;
export const INTR: Int32Array =
  typeof SharedArrayBuffer === "function" && (g.crossOriginIsolated || (typeof g.process === "object" && !!g.process.versions?.node && typeof g.window === "undefined" && typeof g.importScripts !== "function"))
    ? new Int32Array(new SharedArrayBuffer(NATIVE_CONTROL_BYTE + 16), 0, 2)
    : new Int32Array(2);

// #26771: in hot loops SpiderMonkey can keep seeing the old word for
// seconds after Stop. Pick the read once. V8 pays heavily for an atomic
// load on every pass, and SpiderMonkey for an indexed getter. Both can
// inline a function. The embedding and all writers keep the original array.
export const atomicPoll = JS_ENGINE === "spidermonkey" && typeof SharedArrayBuffer === "function" && INTR.buffer instanceof SharedArrayBuffer;
export const readIntr = atomicPoll ? () => Atomics.load(INTR, 0) : () => INTR[0];

// INTR[0] is a word of named bits, each with its own producer and consumer
// (plan-prompt-worker r3 §6).  Nothing stores to the word: a producer sets
// its bit with Atomics.or, a consumer clears its own with Atomics.and, so no
// one erases another's (a stored 0 or 1 would clear a persistent bit 3).
export const INTR_CTRL_C = 1; //    bit 0: Ctrl-C, a KeyboardInterrupt
export const INTR_FRAME = 2; //     bit 1: a CLI indicator frame is due (item E)
export const INTR_SOFT_STOP = 4; // bit 2: a soft stop of the current call (PR 5a)
export const INTR_GRADING = 8; //   bit 3: a grading allowance is armed (item G; persistent)
export const INTR_FLUSH = 16; //    bit 4: the page asks for the output written so far (a long run's print)

// (one collection per Stop: whether the latest Ctrl-C takeCtrlC took was
// followed by a collection, and whether the pending bit 0 is rearmCtrlC's
// setting of that same Stop again; module state, so a producer on another
// thread can't clear it: a fresh Ctrl-C merged into a re-armed bit is taken
// as that Stop)
let lastTakeCollected = false, rearmed = false;
// (how many Ctrl-Cs of INTR were taken this session: code that swallows the exceptions of a call into Python, as
// NumPy's PyErr_Clear does, compares it before and after, so a real Stop taken inside, the KeyboardInterrupt it
// raised, still propagates; a KeyboardInterrupt the Python code raised itself does not move it)
let ctrlCTaken = 0;
export const ctrlCTakenCount = (): number => ctrlCTaken;

/** Take a pending flush request: bit 4 cleared, the others left; true if it was set. */
export function takeFlush(intr: Int32Array = INTR): boolean {
  if ((intr[0] & INTR_FLUSH) === 0) return false;
  return (Atomics.and(intr, 0, ~INTR_FLUSH) & INTR_FLUSH) !== 0;
}

/** Request a Ctrl-C: bit 0 set, the others left; and wake a time.sleep
 * waiting on the word. */
export function requestCtrlC(intr: Int32Array = INTR): void {
  if (intr === INTR) rearmed = false;
  Atomics.or(intr, 0, INTR_CTRL_C);
  if (intr.buffer instanceof SharedArrayBuffer) Atomics.notify(intr, 0);
  if (intr.buffer instanceof SharedArrayBuffer) stopNativeRun(intr.buffer);
}
/** The native engine's Stop of its current run (STOP_UPTO = RUN), when the
 * buffer carries installed control words (VERSION 1); else nothing.  A call
 * that began meanwhile and saw the Ctrl-C stops itself (engine.ts nativeCall):
 * its own, later number stays. */
export function stopNativeRun(buffer: SharedArrayBuffer): void {
  if (buffer.byteLength < NATIVE_CONTROL_BYTE + 16) return;
  const c = new Uint32Array(buffer, NATIVE_CONTROL_BYTE, 4);
  const was = Atomics.load(c, 1);
  if (Atomics.load(c, 0) === 1) Atomics.compareExchange(c, 1, was, Atomics.load(c, 2));
}

/** Set a Ctrl-C again that Python code took and caught (the engine's
 * capacity helpers: the call it came before is interrupted, not the push),
 * as one Stop with the take before it: when that take collected, the next
 * takeCtrlC does not collect again. */
export function rearmCtrlC(): void {
  const collected = lastTakeCollected;
  requestCtrlC();
  rearmed = collected;
}

/** Whether a Ctrl-C is pending (bit 0), the others ignored. */
export function ctrlCPending(intr: Int32Array = INTR): boolean {
  return (Atomics.load(intr, 0) & INTR_CTRL_C) !== 0;
}

/** Take a pending Ctrl-C: bit 0 cleared, atomically, the others left; true
 * if it was set.  (A plain read first: an ordinary poll, bit 0 clear, stays
 * one load, not a read-modify-write; a Ctrl-C landing just after it is taken
 * at the next poll.) */
export function consumeCtrlC(intr: Int32Array = INTR): boolean {
  if ((intr[0] & INTR_CTRL_C) === 0) return false;
  const taken = (Atomics.and(intr, 0, ~INTR_CTRL_C) & INTR_CTRL_C) !== 0;
  if (taken && intr === INTR) {
    rearmed = lastTakeCollected = false;
    ctrlCTaken++;
  }
  return taken;
}

/** consumeCtrlC for a poll that raises KeyboardInterrupt when it is true
 * (Python loops, the engines' catch): a Ctrl-C taken there is followed by
 * one major collection where the host allows it (Node: the CLI, the Jupyter
 * kernel; gc.ts).  A Stop leaves what the stopped work had made, a retired
 * engine instance included, for V8's next major collection, so a run of
 * Stops could hold several runs' garbage at once (E3a: a GF(p) matrix of
 * element objects per run, about 50 MB each, 455 -> 645 MB over six Stops
 * on a spot VM, flat at 486 MB with the collection).  One per Stop: none
 * for a Ctrl-C rearmCtrlC set again after a take that collected.  None for
 * an ordinary poll; a browser worker has no such call (V8 collects under its
 * own pressure there). */
export function takeCtrlC(intr: Int32Array = INTR): boolean {
  const again = rearmed && intr === INTR;
  if (!consumeCtrlC(intr)) return false;
  let collected = again;
  try {
    collected ||= fullGc();
  } catch {
    // (no stack left for it: the Ctrl-C is taken all the same)
  }
  if (intr === INTR) lastTakeCollected = collected;
  return true;
}
