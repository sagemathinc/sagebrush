// The worker's replacement for src/runtime/algos-load.ts: the code of `_algos` and `_skltree` is fetched when one of them
// is first imported.  The runtime is imported here, never during lib-lazy's setup (it needs the library already installed).
import { newBuiltinModule } from "../src/runtime/modules";
import * as host from "./algos-host";
import { loadAlgos } from "./lib-lazy";

let code: ReturnType<typeof loadAlgos> | undefined;
function loaded() {
  try {
    return (code ??= loadAlgos(host));
  } catch (e) {
    return host.raise(host.T.ImportError, String((e as Error)?.message ?? e));
  }
}
newBuiltinModule("_algos", (m) => loaded().algos(m));
newBuiltinModule("_skltree", (m) => loaded().skltree(m));
