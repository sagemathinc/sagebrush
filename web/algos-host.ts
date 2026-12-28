// What the packs' code (src/runtime/algos-chunk.ts), fetched at its first use, imports from this worker's own runtime.
// Keep these named: passing whole runtime namespaces defeats tree shaking.
export { T, builtin, callObj, raise, sig, tuple, typeName } from "../src/runtime/object";
export { fv, pollInterrupt, toArray, truth } from "../src/runtime/ops";
export { memoryGuard } from "../src/runtime/modules";
export { POLL_INTR, INTR_CTRL_C } from "../src/runtime/interrupt";
export { initialMemory, moduleAllowance } from "../src/runtime/engine";
export { ARRAY_LIMITS, NDArray, empty, toDtype } from "../src/runtime/numpy";
export { draws } from "../src/runtime/numpy_random";
export { RetiredDebt } from "../src/runtime/retired-debt";
export { assetBytes } from "../src/runtime/wasm-asset";
export { areaBytes } from "./lib-lazy";
