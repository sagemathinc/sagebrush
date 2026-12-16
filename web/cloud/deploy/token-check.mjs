// The DEV credential's pre-live check (plan-auto-dev-deploy r2 §7, a reviewer's AD-S1; dev-auto-deploy r3 §4): harmless
// reads only, GET, never a write.  What DEV's deploy needs must answer; what PROD holds must be denied.  The automatic
// deploy holds one Cloudflare credential, the per-Worker Editor token on sagebrush-site-dev, and no R2 key (it never
// publishes an engine):
//   - sagebrush-site-dev's settings, deployments and secret names readable (the deploy and its recovery read them);
//   - sagebrush-site's and sagebrush-files's settings not.
// A read check shows only what the token can read; the owner checks its whole scope on Cloudflare's summary screen.
// And the files Worker's URL key: DEV's site signs a device's read URL with SYNC_URL_KEY and sagebrush-files-dev checks
// it with its own copy, so the two must be the same key. One GET of a URL signed with the environment's key, for a
// random object that doesn't exist, must reach the object lookup ("not found", 404: the signature was accepted); the
// same URL with a broken signature must be refused ("not a valid link", 403). No session and no object are needed.
// Prints each check's status code and verdict only, never a credential or a body.
//   runChecks({ cf, account }) -> [{ name, status, want, ok }]
//   filesKeyChecks({ key, origin, get, now, rand }) -> [{ name, status, want, ok }]
//   node web/cloud/deploy/token-check.mjs     (env CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, SYNC_URL_KEY)
//   node web/cloud/deploy/token-check.mjs --files-only     (env SYNC_URL_KEY: the post-deploy smoke)
import { createHmac, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const DENIED = [401, 403];

export async function runChecks({ cf, account }) {
  const out = [];
  const add = (name, status, want) => out.push({ name, status, want, ok: want === "allowed" ? status === 200 : DENIED.includes(status) });
  const dev = `/accounts/${account}/workers/scripts/sagebrush-site-dev`;
  for (const part of ["settings", "deployments", "secrets"]) add(`worker token: GET sagebrush-site-dev/${part}`, await cf(`${dev}/${part}`), "allowed");
  for (const script of ["sagebrush-site", "sagebrush-files"]) add(`worker token: GET ${script}/settings`, await cf(`/accounts/${account}/workers/scripts/${script}/settings`), "denied");
  return out;
}

export const FILES_ORIGIN = "https://files.cocalcusercontent.dev";
// (the sync server's device-URL signature: HMAC-SHA256 under SYNC_URL_KEY of "p\n<key>\n<exp>", hex; its key shape
//  s/<32 hex>/<36 hex>; web/cloud/sync/server.ts, handleSyncFiles)
const sign = (key, path, exp) => createHmac("sha256", key).update(`p\n${path}\n${exp}`).digest("hex");
export async function filesKeyChecks({ key, origin = FILES_ORIGIN, get, now = Date.now(), rand = (n) => randomBytes(n).toString("hex") }) {
  const path = `s/${rand(16)}/${rand(18)}`, exp = now + 60_000, sig = sign(key, path, exp);
  const bad = sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0");
  const url = (s) => `${origin}/p/${path}?exp=${exp}&sig=${s}`;
  const good = await get(url(sig)), broken = await get(url(bad));
  return [
    { name: "files key: a URL signed with SYNC_URL_KEY reaches the object lookup", status: good.status, want: "404 not found", ok: good.status === 404 && good.text.trim() === "not found" },
    { name: "files key: the same URL with a broken signature is refused", status: broken.status, want: "403 not a valid link", ok: broken.status === 403 && broken.text.trim() === "not a valid link" },
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const e = process.env;
  try {
    const filesOnly = process.argv.includes("--files-only");
    const need = filesOnly ? ["SYNC_URL_KEY"] : ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "SYNC_URL_KEY"];
    for (const k of need) if (!e[k]) throw new Error(`${k} isn't set`);
    const res = [];
    if (!filesOnly) {
      if (!/^[0-9a-f]{32}$/.test(e.CLOUDFLARE_ACCOUNT_ID)) throw new Error("CLOUDFLARE_ACCOUNT_ID isn't 32 hex digits");
      const cf = async (path) => (await fetch(`https://api.cloudflare.com/client/v4${path}`, { method: "GET", headers: { authorization: `Bearer ${e.CLOUDFLARE_API_TOKEN}` } })).status;
      res.push(...(await runChecks({ cf, account: e.CLOUDFLARE_ACCOUNT_ID })));
    }
    // (the body is read only to tell the two refusals apart, and is never printed)
    const get = async (u) => { const r = await fetch(u, { method: "GET", redirect: "error", cache: "no-store" }); return { status: r.status, text: (await r.text()).slice(0, 100) }; };
    res.push(...(await filesKeyChecks({ key: e.SYNC_URL_KEY, get })));
    for (const r of res) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}: ${r.status} (want ${r.want})`);
    const bad = res.filter((r) => !r.ok).length;
    console.log(bad ? `FAILED: ${bad} of ${res.length} checks` : `all ${res.length} checks as expected${filesOnly ? ": the files Worker holds DEV's URL key" : ": DEV reachable, PROD denied, the files Worker holds DEV's URL key"}`);
    process.exit(bad ? 1 : 0);
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
