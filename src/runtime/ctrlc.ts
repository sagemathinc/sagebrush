// The runtime's check for a Ctrl-C (interrupt.ts has the request itself; the pages that send one don't load the object
// model).
import { T, handledExceptions, newException, setContext } from "./object";
import { POLL_INTR as INTR, INTR_CTRL_C, takeCtrlC } from "./interrupt";

/** Raise a pending Ctrl-C as KeyboardInterrupt; else nothing. The exception is made before the Ctrl-C is taken: where
 * the stack runs out in the making, the Ctrl-C stays pending for the next check (#24668). */
export function raiseCtrlC(take: () => boolean = takeCtrlC): void {
  if ((INTR[0] & INTR_CTRL_C) === 0) return;
  const e = newException(T.KeyboardInterrupt, []);
  if (handledExceptions.length !== 0) setContext(e);
  if (take()) throw e;
}
