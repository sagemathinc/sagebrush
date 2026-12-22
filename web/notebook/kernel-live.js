// Live data for every kernel a page makes without its own admission
// (web/notebook/live-data.js): a LiveCalls with no adapter, so FRED stays
// unavailable until the key broker exists, and seaborn's example datasets are
// fetched by the page (src/live-data.ts's seaborn.dataset).  Imported for its
// effect by the notebook bundle (index.js) and the main page (web/index.html);
// worker-kernel.js itself imports nothing, so tests load it from its text.
import { WorkerKernel } from "./worker-kernel.js";
import { LiveCalls } from "./live-data.js";

WorkerKernel.defaultLive = () => new LiveCalls(null);
