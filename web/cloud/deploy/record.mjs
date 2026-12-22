// One `dev-site` record from the workflow (plan-auto-dev-deploy r2 §1.4; r3), or with RECORD_ENV=prod-site one of
// cloud-prod.yml's: a deploy's success, or a stop's or a failed deploy's failure, recorded once.  GITHUB_TOKEN with
// deployments: write; no other secret.
//   node web/cloud/deploy/record.mjs <success|failure> <ref> <payload.json> <description>   (env GITHUB_TOKEN, REPO, RUN_URL, [RECORD_ENV])
import { readFileSync } from "node:fs";
import { makeGitHub } from "../auto-dev/github.mjs";
import { writeRecord } from "./records.mjs";

const [state, ref, payloadFile, description] = process.argv.slice(2);
try {
  if (!description || !process.env.REPO) throw new Error("usage: REPO=o/r node web/cloud/deploy/record.mjs <success|failure> <ref> <payload.json> <description>");
  const payload = JSON.parse(readFileSync(payloadFile, "utf8"));
  const gh = makeGitHub({ token: process.env.GITHUB_TOKEN });
  const env = process.env.RECORD_ENV || "dev-site";
  const id = await writeRecord(gh, process.env.REPO, { ref, payload, state, description, logUrl: process.env.RUN_URL, env });
  console.log(`${env} record ${id}: ${state} at ${ref.slice(0, 8)}: ${description}`);
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
