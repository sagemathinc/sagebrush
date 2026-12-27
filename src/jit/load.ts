// The CLI loads the compiler when it is first needed. The worker build substitutes web/jit-load.ts.
import type * as compiler from "./compiler";
import { late } from "../late";
const compilerPart = late(() => require("./compiler") as typeof compiler);
export function loadCompiler(): typeof compiler | null {
  return compilerPart();
}
