// ci: none (core's test of notebooks that go on as new documents against this server, run by hand; the cloud repository's CI didn't run it either)
// SERVER=cloud's entry for core's test of notebooks that go on as new documents (core's web/workspace/test-notebook-new-doc.mjs).  Core imports
// no server code, so the harness is imported here, on the cloud side, and the test is given
// startCloud before it is loaded; run directly, the test stops under SERVER=cloud without it.  Under with-core.sh:
//   scripts/with-core.sh -- env SERVER=cloud CHROME=chromium bun web/cloud/sync/test-notebook-new-doc-cloud.mjs
import { startCloud } from "./test-harness.mjs";

if (process.env.SERVER !== "cloud") {
  console.error("test-notebook-new-doc-cloud.mjs runs core's test against cloud's server only: set SERVER=cloud");
  process.exit(2);
}
globalThis.__docSyncCloud = Object.freeze({ startCloud });
await import("../../workspace/test-notebook-new-doc.mjs");
