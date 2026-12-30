// Worker replacement for src/jit/load.ts. Import the runtime here, never
// during lib-lazy's setup (the runtime needs the library already installed).
import * as host from "./jit-host";
import { loadJit } from "./lib-lazy";

export function loadCompiler() {
  return loadJit(host);
}
/** (the worker fetches the compiler at the first call that needs it, not before) */
export const compilerAhead = (): void => {};
