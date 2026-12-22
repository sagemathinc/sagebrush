// The release registry's check (plan force-reload r7.2 §1, RSEQ; since the hosted service moved into sagebrush): the
// committed web/cloud/sync/releases.json is the frozen list of the cloud repository's releases, n1..n63, byte for byte
// (its sha256, release-id.mjs FROZEN_SHA256), well formed: exactly {n, core} entries, n = 1, 2, 3, … with no gap, each
// core a distinct 40-hex sha.  Every later release is a master commit, its n derived from master's first-parent line,
// and the build bundles the frozen list followed by those (web/cloud/deploy/release-id.mjs registry): nothing is ever
// appended here by hand.
//   checkReleases(text) -> reasons ([] when it holds)
//   node web/cloud/sync/check-releases.mjs      (exit 0, or 1 with every reason)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FROZEN_SHA256, ANCHOR_N } from "../deploy/release-id.mjs";

const SHA = /^[0-9a-f]{40}$/;

/** The list, checked on its own: an array of exactly {n, core}, n = 1.. with no gap, cores distinct.  Returns reasons. */
export function shapeOf(list) {
  const why = [];
  if (!Array.isArray(list)) return ["releases.json isn't a list"];
  const seen = new Set();
  list.forEach((e, i) => {
    if (!e || typeof e !== "object" || Array.isArray(e) || JSON.stringify(Object.keys(e).sort()) !== JSON.stringify(["core", "n"])) return void why.push(`entry ${i}: exactly {n, core}`);
    if (e.n !== i + 1) why.push(`entry ${i}: n is ${JSON.stringify(e.n)}, not ${i + 1} (1, 2, 3, … with no gap)`);
    if (typeof e.core !== "string" || !SHA.test(e.core)) why.push(`entry ${i}: core isn't 40 lowercase hex`);
    else if (seen.has(e.core)) why.push(`entry ${i}: core ${e.core.slice(0, 12)} is registered twice`);
    seen.add(e.core);
  });
  return why;
}

export function checkReleases(text) {
  const why = [];
  if (createHash("sha256").update(text).digest("hex") !== FROZEN_SHA256) why.push("releases.json isn't the frozen registry: it never changes (later releases are derived, release-id.mjs)");
  let list;
  try { list = JSON.parse(text); } catch { return [...why, "releases.json isn't JSON"]; }
  why.push(...shapeOf(list));
  if (Array.isArray(list) && list.length !== ANCHOR_N - 1) why.push(`releases.json has ${list.length} entries, not n1..n${ANCHOR_N - 1}`);
  return why;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const why = checkReleases(readFileSync(new URL("./releases.json", import.meta.url)));
  for (const w of why) console.log(`FAIL ${w}`);
  console.log(why.length ? `FAILED: ${why.length}` : "ok: web/cloud/sync/releases.json is the frozen registry (n1..n63)");
  process.exit(why.length ? 1 : 0);
}
