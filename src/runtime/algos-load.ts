// The builtin modules of the packs' kernels (`_algos`) and of the decision trees (`_skltree`).  In the browser's worker
// web/algos-load.ts is in this file's place, which fetches their code at the first import of one: neither is in what a
// page starts with.
import { newBuiltinModule } from "./modules";
import { algos, skltree } from "./algos-chunk";

newBuiltinModule("_algos", algos);
newBuiltinModule("_skltree", skltree);
