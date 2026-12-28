// The CLI loads the compiler when a program can come to need it: it imports _njit (numba does), marks a MATLAB function,
// or runs with SAGEBRUSH_AUTO_JIT=1. The worker build substitutes web/jit-load.ts.
import type * as compiler from "./compiler";
import { late } from "../late";
const compilerPart: () => typeof compiler = late(() => require("./compiler") as typeof compiler);
export function loadCompiler(): typeof compiler | null {
  return compilerPart();
}
/** Loads it before the first call that needs it: that call may be deep in a recursion, without room for a load. */
export const compilerAhead = (): void => void compilerPart();
