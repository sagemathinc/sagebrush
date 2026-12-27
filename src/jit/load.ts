// The CLI links the compiler. The worker build substitutes web/jit-load.ts.
import * as compiler from "./compiler";
export function loadCompiler(): typeof compiler | null {
  return compiler;
}
