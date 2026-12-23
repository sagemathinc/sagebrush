// The Worker version DEV's site runs, by the deploy workflow's own records (records.mjs), for cloud-dev.yml's dev-probe
// job: a line for $GITHUB_OUTPUT.  It needs a read-only repository token and no Cloudflare credential.  A version put
// there any other way (a secret set by hand, a failed rollback) isn't in the records: the probe compares the version
// that answered it with this one, and fails.
//   GITHUB_TOKEN=... REPO=owner/name node web/cloud/deploy/dev-version.mjs >> "$GITHUB_OUTPUT"
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { baselineOf, WORKFLOW_CREATOR } from "./gates.mjs";
import { readRecords } from "./records.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The newest deploy's { version, cloud }: only a success the workflow itself recorded, with its Worker version. */
export async function devVersion(gh, repo) {
  const b = baselineOf((await readRecords(gh, repo)).records);
  if (!b || b.creator !== WORKFLOW_CREATOR || !UUID.test(b.worker_version ?? "")) throw new Error("no deploy's record names DEV's Worker version");
  return { version: b.worker_version, cloud: b.cloud };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { version, cloud } = await devVersion(makeGitHub({ token: process.env.GITHUB_TOKEN }), process.env.REPO);
    console.error(`DEV's last deploy: ${cloud}, Worker version ${version}`);
    process.stdout.write(`version=${version}\n`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
