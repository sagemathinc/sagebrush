// The export's own worker (worker.ts) as a real bun Worker, for the export's unit rows (test-export-unit.mjs; not
// shipped): worker.ts itself, unchanged, with the OPFS stand-in (testing-opfs.mjs) installed over the directory and
// quota the page side names in SB_TEST_OPFS_ROOT and SB_TEST_OPFS_QUOTA (a bun Worker shares the process's
// environment). Messages cross a real thread boundary: structured clones, and buffers transferred (detached on the
// sending side). worker.ts is imported statically, so its onmessage is set as this module loads (a message sent at
// once is never dropped); it reaches navigator.storage only when a message asks, after the stand-in is installed below.
import { installOpfs } from "./testing-opfs.mjs";
import "./worker.ts";

installOpfs(process.env.SB_TEST_OPFS_ROOT, { quota: Number(process.env.SB_TEST_OPFS_QUOTA ?? 2 ** 40) });
