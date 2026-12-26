// patchflow's types, for the type check (tsconfig.web.json's `paths`): its own index re-exports files without their endings,
// which this check doesn't find, so every import of it had no types at all.
// (not makeClientId: doc-sync.ts, its one user here, says so itself)
export * from "../node_modules/patchflow/dist/types/types.js";
export * from "../node_modules/patchflow/dist/types/session.js";
export * from "../node_modules/patchflow/dist/types/patch-graph.js";
export * from "../node_modules/patchflow/dist/types/patch-id.js";
export * from "../node_modules/patchflow/dist/types/value-hash.js";
export * from "../node_modules/patchflow/dist/types/merge3.js";
export declare function diffMain(a: string, b: string, checklines?: boolean, deadline?: number): [number, string][];
export * from "../node_modules/patchflow/dist/types/adapters/memory-patch-store.js";
export { createImmerDbCodec } from "../node_modules/patchflow/dist/types/db-document-immer.js";
