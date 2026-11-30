// The DEV credential's pre-live check (plan-auto-dev-deploy r2 §7, a reviewer's AD-S1; dev-auto-deploy r3 §4): harmless
// reads only, GET, never a write.  What DEV's deploy needs must answer; what PROD holds must be denied.  The automatic
// deploy holds one Cloudflare credential, the per-Worker Editor token on sagebrush-site-dev, and no R2 key (it never
// publishes an engine):
//   - sagebrush-site-dev's settings, deployments and secret names readable (the deploy and its recovery read them);
//   - sagebrush-site's and sagebrush-files's settings not.
// A read check shows only what the token can read; the owner checks its whole scope on Cloudflare's summary screen.
// Prints each check's status code and verdict only, never a credential or a body.
//   runChecks({ cf, account }) -> [{ name, status, want, ok }]
//   node web/cloud/deploy/token-check.mjs     (env CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const e = process.env;
  try {
    for (const k of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]) if (!e[k]) throw new Error(`${k} isn't set`);
    if (!/^[0-9a-f]{32}$/.test(e.CLOUDFLARE_ACCOUNT_ID)) throw new Error("CLOUDFLARE_ACCOUNT_ID isn't 32 hex digits");
    const cf = async (path) => (await fetch(`https://api.cloudflare.com/client/v4${path}`, { method: "GET", headers: { authorization: `Bearer ${e.CLOUDFLARE_API_TOKEN}` } })).status;
    const res = await runChecks({ cf, account: e.CLOUDFLARE_ACCOUNT_ID });
    for (const r of res) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}: ${r.status} (want ${r.want})`);
    const bad = res.filter((r) => !r.ok).length;
    console.log(bad ? `FAILED: ${bad} of ${res.length} checks` : `all ${res.length} checks as expected: DEV reachable, PROD denied`);
    process.exit(bad ? 1 : 0);
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
