// A site's engine (DEV's; PROD's only with --present, cloud-prod.yml's evidence job), with no credential, through the site's own routes (core's web/engines.ts serves
// /engine/<id>/<file> from the releases bucket for ANY id, not only the current one):
//   node web/cloud/deploy/engine-check.mjs <site> <manifest.json> --present
//     BEFORE the deploy (dev-auto-deploy r3 §1): the engine this artifact needs is already published: its manifest
//     there is this build's (deep-equal), and every object it lists answers 200 with exactly its size and sha256.  This
//     workflow never publishes an engine (it holds no R2 credential); anything missing or different is a stop,
//     auto-blocked:engine-unpublished (exit 3), until a person publishes it by the supervised path.
//   node web/cloud/deploy/engine-check.mjs <site> <manifest.json>
//     AFTER the deploy (ported from cloud-deploy-v3r3.sh's engine check, DEPLOY-CLOUD-1): the same, and the site's
//     latest.json names this engine.  That's a static file of the version just deployed, which a Cloudflare location may
//     answer from the version before for a while (run 51143732018: 5 s after "Deploy complete", then rolled back): read
//     again every 5 s, up to 2 minutes, by when the last read has ended too.  Nothing else here waits: the engine was
//     there before the deploy.
// 8 requests at a time.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";

export const ENGINE_UNPUBLISHED = 3;
export const LATEST_WAIT_MS = 120_000, LATEST_POLL_MS = 5_000;

/** Every problem with the site's copy of the engine `man` (empty when it is all there, exactly).  `latest`: the site's
 *  latest.json must name it too, within waitMs. */
export async function engineProblems(site, man, { latest = true, fetchImpl = fetch, waitMs = LATEST_WAIT_MS, pollMs = LATEST_POLL_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => performance.now(), log = console.log } = {}) {
  const id = man?.id;
  if (typeof id !== "string" || !/^[0-9a-f]{20}$/.test(id)) return [`the local manifest has no engine id: ${id}`];
  const get = (path, ms = 60_000) => fetchImpl(`${site}${path}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(ms) });
  if (latest) {
    const read = (ms) => get("/engine/latest.json", ms).then((r) => r.json()).catch(() => null);
    // (a monotonic clock by default; at most waitMs/pollMs further reads whatever the clock says, each cut off at waitMs)
    const t0 = now(), waited = () => Math.max(0, now() - t0);
    let l = await read(60_000), reads = 1;
    while (l?.id !== id && reads <= Math.floor(waitMs / pollMs) && waited() + pollMs < waitMs) {
      await sleep(pollMs);
      const left = Math.floor(waitMs - waited());
      if (left <= 0) break;
      reads++;
      const again = await read(Math.min(60_000, left));
      if (waited() > waitMs) break; // (an answer too late, whatever it is)
      l = again;
    }
    log(`latest.json: ${l?.id === id ? "names this engine" : "still not this engine"} after ${Math.round(waited() / 1000)} s, ${reads} read${reads === 1 ? "" : "s"}`);
    if (l?.id !== id) return [`${site}/engine/latest.json names ${l?.id}, not ${id}`];
  }
  const r = await get(`/engine/${id}/manifest.json`).catch((e) => ({ status: String(e) }));
  if (r.status !== 200) return [`engine ${id}'s manifest: ${r.status}`];
  const remote = await r.json().catch(() => null);
  if (!isDeepStrictEqual(remote, man)) return [`the site's manifest for ${id} isn't this build's`];
  const keys = Object.keys(man.files ?? {});
  let next = 0;
  const bad = [];
  async function worker() {
    while (next < keys.length) {
      const k = keys[next++];
      try {
        const res = await get(`/engine/${id}/${k}`);
        const body = Buffer.from(await res.arrayBuffer());
        const h = createHash("sha256").update(body).digest("hex");
        if (!(res.status === 200 && h === man.files[k].sha256 && body.length === man.files[k].size)) bad.push(`${k}: ${res.status}, ${body.length} bytes, sha256 ${h.slice(0, 12)}`);
      } catch (e) { bad.push(`${k}: ${e}`); }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  return bad.length ? [`${bad.length} of ${keys.length} engine objects missing or wrong`, ...bad.slice(0, 20)] : [];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [site, path, flag] = process.argv.slice(2);
  const present = flag === "--present";
  const fail = (m, code = 1) => { console.error("ENGINE CHECK FAILED: " + m); process.exit(code); };
  if (flag !== undefined && !present) fail(`unknown argument ${flag}`, 64);
  // (PROD's only before a promotion: the after-deploy form, with latest.json, is DEV's)
  if (!(site === "https://dev.sagebrush.space" || (site === "https://sagebrush.space" && present))) fail(`this check is for the DEV site, or PROD's with --present, not ${site}${present ? "" : " without --present"}`);
  const man = JSON.parse(readFileSync(path, "utf8"));
  const p = await engineProblems(site, man, { latest: !present });
  if (p.length) {
    for (const x of p.slice(1)) console.error("  " + x);
    fail(present ? `auto-blocked:engine-unpublished: engine ${man.id} isn't published as built (${p[0]}); a person publishes it by the supervised path` : p[0], present ? ENGINE_UNPUBLISHED : 1);
  }
  console.log(`engine ${man.id}: ${present ? "already published" : "deployed"}, the manifest and all ${Object.keys(man.files).length} objects as built`);
}
