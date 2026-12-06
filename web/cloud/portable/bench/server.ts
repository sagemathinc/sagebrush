// The capacity server: the portable sync and sharing server (sync-server.ts) with the benchmark's metrics on, the
// dev sign-in on (a random token, printed for the load generator; a benchmark box only), every account admitted,
// and rate limits raised for one load-generating address.  No test seams.
//   bun web/cloud/portable/bench/server.ts <data dir> [port]

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";

const dir = process.argv[2];
const port = Number(process.argv[3] ?? 8787);
const token = randomBytes(16).toString("hex");
const s = await startSyncServer({
  dataDir: dir,
  stateDir: join(dir, "state"),
  bucket: new PortableDiskBucket(join(dir, "bucket")),
  port,
  metrics: true,
  groupCommit: process.env.PORTABLE_GROUP_COMMIT !== "0",
  vars: { SESSION_KEY: randomBytes(32).toString("hex"), SHARE_DEV: "1", DEV_AUTH_TOKEN: token, SYNC_ADMIT: "all", SYNC_URL_KEY: randomBytes(16).toString("hex"), PURGE_KEY: randomBytes(16).toString("hex"), LIMITS_KEY: randomBytes(16).toString("hex") },
  limits: { SYNC_INGRESS_IP: [1_000_000, 60], SYNC_PREAUTH: [1_000_000, 60], SYNC_ACCOUNT_INGRESS: [1_000_000, 60], SYNC_ADMIN_LIMIT: [1_000_000, 60], SYNC_FILES_LIMIT: [1_000_000, 60] },
});
// (the bench's self-test only: the ready line comes late, so the driver's readiness timeout must fire)
if (process.env.SB_SERVER_READY_DELAY_MS) await Bun.sleep(Number(process.env.SB_SERVER_READY_DELAY_MS));
console.log(JSON.stringify({ ready: true, url: s.url, token, pid: process.pid, groupCommit: process.env.PORTABLE_GROUP_COMMIT !== "0" }));
// (the bench's self-test only: the server dies after it is ready, so the driver must fail the step, not hang)
if (process.env.SB_SERVER_EXIT_AFTER_READY_MS) setTimeout(() => process.exit(9), Number(process.env.SB_SERVER_EXIT_AFTER_READY_MS));
