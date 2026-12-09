// The VM drill's S3: SeaweedFS `weed mini` on loopback (the same pinned binary the portable suites use), with
// credentials made for this run, and the bucket made.  Writes ENV_FILE (0600): SAGEBRUSH_S3_ACCESS_KEY_ID,
// SAGEBRUSH_S3_SECRET_ACCESS_KEY and ENDPOINT, RUNBOOK's backup.env shape; prints "s3 up"; runs until killed.
//   SAGEBRUSH_TEST_S3_BIN=/path/to/weed s3up <run dir> <bucket> <env file>
import { chmodSync, writeFileSync } from "node:fs";
import { startTestS3 } from "../test/s3-server.ts";

const [dir, bucket, envFile] = process.argv.slice(2);
if (!dir || !bucket || !envFile) throw new Error("usage: s3up <run dir> <bucket> <env file>");
const s = await startTestS3(dir, bucket);
writeFileSync(envFile, `SAGEBRUSH_S3_ACCESS_KEY_ID=${s.config.accessKeyId}\nSAGEBRUSH_S3_SECRET_ACCESS_KEY=${s.config.secretAccessKey}\nENDPOINT=${s.config.endpoint}\n`, { mode: 0o600 });
chmodSync(envFile, 0o600);
console.log("s3 up");
const stop = async () => {
  await s.stop();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
await new Promise(() => {});
