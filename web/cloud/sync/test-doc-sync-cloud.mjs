// ci: none (core's notebook-sync browser test against this server, run by hand; the cloud repository's CI didn't run it either)
// SERVER=cloud's entry for core's notebook-sync browser test (core's web/workspace/test-doc-sync.mjs).  Core imports
// no server code, so the harness is imported here, on the cloud side, and the test is given
// startCloud before it is loaded; run directly, the test stops under SERVER=cloud without it.  Under with-core.sh:
//   scripts/with-core.sh -- env SERVER=cloud CHROME=chromium bun web/cloud/sync/test-doc-sync-cloud.mjs
import { startCloud } from "./test-harness.mjs";

if (process.env.SERVER !== "cloud") {
  console.error("test-doc-sync-cloud.mjs runs core's test against cloud's server only: set SERVER=cloud");
  process.exit(2);
}
globalThis.__docSyncCloud = Object.freeze({
  // (clearing a document's history: taken in tests only, web/sync/env.ts clearsHistory)
  startCloud: (o) => startCloud({ ...o, bindings: { SYNC_TEST_PIN_MS: "60000", SYNC_TEST_CLEAR_HISTORY: "on", ...o.bindings } }),
});
await import("../../workspace/test-doc-sync.mjs");
