// sagebrush-notebook.js: Sagebrush's notebook as a component (web/build.ts
// bundles this file).  See web/notebook/README.md and web/embed/index.html.
export { createNotebook, highlight } from "./notebook.js";
export { highlightMatlab } from "./highlight-matlab.js";
export { highlightMagma } from "./highlight-magma.js";
export { highlightR } from "./highlight-r.js";
export { WorkerKernel } from "./worker-kernel.js";
import "./kernel-live.js"; // (every kernel without its own admission: live data's page default)
export { RunnerWorker, outsideFrame } from "./runner-worker.js";
export { pageWorkerLine, sandboxed } from "./page-worker.js";
export { MemoryStore, IdbStore, IdbPatchStore, openDb, openHistoryDb } from "./stores.js";
// TimeTravel (history.js, with patchflow: 170 kB) is its own bundle, sagebrush-history.js.
export { toIpynb, fromFile, toScript, cellId } from "./ipynb.js";
export { withMark } from "../../src/exact-json.ts";
// (a notebook that is one part of a page, printed by itself)
export { printAlone } from "./print-alone.ts";
// (the interpreter of the Agents page's notebooks: in the sealed frame, with this browser's files)
export { pageKernel, sealedWorker } from "./page-kernel.ts";
