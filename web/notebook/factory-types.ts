// The notebook factory's public types, pinned (its JSDoc in notebook.js, which a helper put between it and the function
// would take from it: createNotebook then accepts anything and returns any). Checked with tsconfig.web.json; no code.
import type { createNotebook } from "./notebook.js";
import type { Notebook } from "./types";

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
export const rootTyped: Same<Parameters<typeof createNotebook>[0], HTMLElement> = true;
export const returnTyped: Same<ReturnType<typeof createNotebook>, Notebook> = true;
