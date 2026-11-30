// The DEV files probe, after every DEV deploy (cloud-dev.yml's post-deploy checks): a synced file's whole path, from
// the site to the user-content Worker.  As one of DEV's synthetic test accounts (SYNC_TEST_ACCOUNTS, which sync with the
// fixed test plan whatever SYNC_ACCOUNTS says), it signs in by DEV sign-in, turns sync on, uploads one small file,
// asks the site for it (a 303 to a URL the site signs with SYNC_URL_KEY, on FILES_ORIGIN), fetches that URL from the
// files Worker (which checks the signature with its own SYNC_URL_KEY) and compares the bytes, then signs out.  A
// mismatch of the two Workers' keys, a files Worker that isn't serving, or a broken upload or read path fails it.
//   DEV_AUTH_TOKEN=… node web/cloud/deploy/dev-files-probe.mjs        (exit 0 only on PASS)
// The token is read from the environment only, sent only in the sign-in request's body, and never printed.  The file is
// always the same bytes, so the account holds one small file however many deploys run it.  PROBE_ORIGIN and
// PROBE_FILES_ORIGIN (defaults: DEV's) are for tests.
//   filesProbe({ origin, filesOrigin, token, account, fetchImpl }) -> { ok, steps: [{ step, ok, detail }], reason }
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const DEV = "https://dev.sagebrush.space";
// (DEV's FILES_ORIGIN, filesOrigin("dev") in web/content-domains.mts, written out: this file imports nothing outside
// the deploy scripts, which a job holding DEV's secrets runs (test-dev-files-probe.mjs checks the two agree))
export const DEV_FILES = "https://files.cocalcusercontent.dev";
// (the first of DEV's synthetic test accounts, web/cloud/site/cloudflare.config.ts)
export const PROBE_ACCOUNT = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5";
export const PROBE_BYTES = Buffer.from("sagebrush DEV files probe, v1: the site signs this file's URL and the files Worker serves it\n");
const SESSION = "__Host-sb_session";
const sha = (b) => createHash("sha256").update(b).digest("hex");

export async function filesProbe({ origin = DEV, filesOrigin = DEV_FILES, token, account = PROBE_ACCOUNT, fetchImpl = fetch } = {}) {
  const steps = [];
  const step = (name, ok, detail) => (steps.push({ step: name, ok, detail }), ok);
  const done = (reason) => ({ ok: steps.every((s) => s.ok) && !reason, steps, reason: reason ?? "PASS: the file went up, its signed URL is on the files origin, and the files Worker served its exact bytes" });
  const go = (path, init = {}) => fetchImpl(origin + path, { redirect: "manual", signal: AbortSignal.timeout(30_000), ...init });
  if (typeof token !== "string" || !token) return done("no DEV_AUTH_TOKEN");
  let cookie = null;
  try {
    // (a short session: it ends by itself even if the sign-out below doesn't run)
    const si = await go("/auth/dev", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token, account_id: account, ttl: 300 }) });
    cookie = si.headers.getSetCookie?.().map((c) => c.split(";")[0]).find((c) => c.startsWith(SESSION + "=")) ?? null;
    if (!step("sign in", si.status === 200 && !!cookie, `${si.status}`)) return done(`DEV sign-in answered ${si.status}`);
    const h = { cookie, origin };
    const en = await go("/api/sync/v1/enable", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: "{}" });
    const enb = await en.json().catch(() => null);
    if (!step("enable", en.status === 200 && enb?.state === "active", `${en.status} ${JSON.stringify(enb)?.slice(0, 200)}`)) return done(`enable answered ${en.status}`);
    const hash = sha(PROBE_BYTES);
    const up = await go(`/api/sync/v1/blob/${hash}`, { method: "PUT", headers: { ...h, "content-type": "application/octet-stream", "x-sb-ct-sha256": hash }, body: PROBE_BYTES });
    // (201: stored now; 200: already there, from an earlier run)
    if (!step("upload", up.status === 201 || up.status === 200, `${up.status} ${(await up.text().catch(() => "")).slice(0, 200)}`)) return done(`the upload answered ${up.status}`);
    const rd = await go(`/api/sync/v1/blob/${hash}`, { headers: { ...h, "sec-fetch-site": "same-origin" } });
    const loc = rd.headers.get("location") ?? "";
    let u = null;
    try { u = new URL(loc); } catch {}
    if (!step("signed URL", rd.status === 303 && u?.origin === filesOrigin && u.pathname.startsWith("/p/s/"), `${rd.status} ${u ? u.origin + u.pathname.slice(0, 8) + "…" : JSON.stringify(loc.slice(0, 40))}`))
      return done(rd.status === 303 ? `the read's URL isn't on ${filesOrigin}` : `the read answered ${rd.status}, not 303`);
    // (the signed URL, as a browser fetches it: no cookie; the signature is the whole authority)
    const f = await fetchImpl(u, { redirect: "manual", signal: AbortSignal.timeout(30_000), headers: { origin } });
    const body = Buffer.from(await f.arrayBuffer().catch(() => new ArrayBuffer(0)));
    if (!step("files Worker", f.status === 200 && body.equals(PROBE_BYTES), `${f.status}, ${body.length} bytes`))
      return done(f.status === 403 ? "the files Worker refused the site's signature (403): the two Workers' SYNC_URL_KEY differ" : `the files Worker answered ${f.status}${f.status === 200 ? " with other bytes" : ""}`);
    step("headers", f.headers.get("content-disposition") === "attachment" && f.headers.get("x-content-type-options") === "nosniff", `${f.headers.get("content-disposition")}, ${f.headers.get("x-content-type-options")}`);
    return done(steps.every((s) => s.ok) ? undefined : "the file isn't served as an attachment with nosniff");
  } catch (e) {
    step("transport", false, String(e?.name ?? "") + ": " + String(e?.message ?? e).slice(0, 200));
    return done(`a request failed: ${e?.name ?? e}`);
  } finally {
    if (cookie) await go("/auth/logout", { method: "POST", headers: { cookie, origin } }).catch(() => {});
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await filesProbe({ origin: process.env.PROBE_ORIGIN || DEV, filesOrigin: process.env.PROBE_FILES_ORIGIN || DEV_FILES, token: process.env.DEV_AUTH_TOKEN ?? "" });
  for (const s of r.steps) console.log(`${s.ok ? "ok  " : "FAIL"} ${s.step}: ${s.detail}`);
  console.log(r.ok ? r.reason : `FILES PROBE FAILED: ${r.reason}`);
  process.exit(r.ok ? 0 : 1);
}
