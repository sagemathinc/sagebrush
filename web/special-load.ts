// The worker's replacement for src/runtime/special-load.ts: the same parts, linked into the worker.
import * as chunk from "../src/runtime/special-chunk";

export const special = () => chunk;
