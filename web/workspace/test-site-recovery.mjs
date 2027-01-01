// ci: web-runner order=602 runner=bun
// One recovery code per site (web/workspace/site-recovery.mjs; notes fleet-key-app-flows-d2 §6.2): the derivation
// against fixed vectors made independently with node:crypto (site-recovery-fixtures.json: the key seed and its public
// key, per purpose, per site, per context), the closed lists (audiences never normalized, purposes, contexts), the one
// reader of a typed code with its one uniform refusal, and E2E's recovery keys made from the shared derivation.
//   bun web/workspace/test-site-recovery.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { useCrypto } from "./fleet/core/crypto.mjs";
import { webCrypto } from "./fleet/core/webcrypto.mjs";
import { keyFromSeed } from "./fleet/core/ed25519.mjs";
import * as SR from "./site-recovery.mjs";
import * as E from "./e2e/core/index.mjs";

useCrypto(webCrypto());
const here = dirname(fileURLToPath(import.meta.url));
const F = JSON.parse(readFileSync(join(here, "site-recovery-fixtures.json"), "utf8"));
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
const codeOf = async (f) => { try { await f(); return null; } catch (e) { return e?.code ?? String(e); } };

// ---- the vectors: every purpose, both sites, two contexts, three seeds
{
  let keys = 0, pubs = 0, codes = 0;
  for (const v of F.vectors) {
    const seed = unhex(v.seed);
    if (SR.codeOfSeed(seed) === v.code && hex(SR.readSiteCode(SR.showCode(v.code))) === v.seed) codes++;
    const k = await SR.siteRecoveryKey(seed, v.aud, v.purpose, v.context, v.after);
    if (hex(k) === v.key) keys++;
    const pub = v.purpose.startsWith("e2e-recovery-kem") ? (await E.kemFromSeed(k)).publicRaw : (v.purpose === "fleet-recovery" ? (await keyFromSeed(k)).raw : (await E.ed25519FromSeed(k)).raw);
    if (hex(pub) === v.public) pubs++;
  }
  ok(F.vectors.length === 60 && keys === 60, `every vector's key seed is HKDF-SHA256 as specified (${keys} of ${F.vectors.length})`);
  ok(pubs === 60, `every vector's public key: the fleet's keyFromSeed, E2E's ed25519FromSeed and kemFromSeed (${pubs} of 60)`);
  ok(codes === 60, `every seed's code, and the code read back to the seed (${codes} of 60)`);
}

// ---- independence: per site, per purpose, per context (no two vectors share a key)
{
  const keys = F.vectors.map((v) => v.key);
  ok(new Set(keys).size === keys.length, "no two (seed, site, purpose, context) give the same key");
  const pick = (o) => F.vectors.find((v) => Object.entries(o).every(([k, x]) => v[k] === x));
  const s0 = F.vectors[0].seed;
  const dev = pick({ seed: s0, aud: "https://dev.sagebrush.space", purpose: "fleet-recovery", context: F.vectors[0].context });
  const prod = pick({ seed: s0, aud: "https://sagebrush.space", purpose: "fleet-recovery", context: F.vectors[0].context });
  ok(dev && prod && dev.key !== prod.key, "a DEV code gives unrelated keys on PROD (the salt binds the site)");
  const sign = pick({ seed: s0, aud: "https://sagebrush.space", purpose: "e2e-recovery-sign", context: "acct-0001" });
  const kem = pick({ seed: s0, aud: "https://sagebrush.space", purpose: "e2e-recovery-kem", context: "acct-0001" });
  ok(sign && kem && sign.key !== kem.key, "the sign and KEM purposes give unrelated key seeds for the same account");
}

// ---- the closed lists: audiences exactly as the core lists them, purposes, contexts
{
  const seed = unhex(F.vectors[0].seed);
  for (const r of F.refused) ok((await codeOf(() => SR.siteRecoveryKey(seed, r.aud, r.purpose, r.context, r.after))) === r.code, `refused (${r.code}): ${r.what}`);
  ok((await codeOf(() => SR.siteRecoveryKey(new Uint8Array(16), "https://sagebrush.space", "fleet-recovery", "x"))) === "bad_form", "refused: a 16-byte seed (the old fleet code's size)");
  ok(Object.isFrozen(SR.PURPOSES) && SR.PURPOSES.length === 5, "the purposes are a closed, frozen list of five");
}

// ---- the reader: one spelling per code, one uniform refusal
{
  for (const t of F.typed) {
    let got;
    try { got = { seed: hex(SR.readSiteCode(t.typed)) }; } catch (e) { got = { code: e?.code, message: e?.message }; }
    if (t.seed) ok(got.seed === t.seed, `read: ${t.what}`, got);
    else ok(got.code === "recovery_failed" && got.message === "that recovery code doesn't open this account", `refused uniformly (recovery_failed, the same words): ${t.what}`, got);
  }
  for (const [what, v] of [["an object with no prototype", Object.create(null)], ["a number", 42], ["undefined", undefined]]) {
    let got; try { SR.readSiteCode(v); got = "read"; } catch (e) { got = e?.code; }
    ok(got === "recovery_failed", `refused uniformly (recovery_failed): ${what}, never coerced`, got);
  }
  // (the site label is registered in the one collision table, under its name)
  const { LABELS } = await import("./e2e/labels.ts");
  ok(LABELS.siteRecovery === SR.SITE_LABEL, "the site recovery label is registered in e2e/labels.ts, so the one collision check covers it");
  const fresh = SR.newSiteSeed();
  ok(fresh.length === 32 && hex(SR.readSiteCode(SR.codeOfSeed(fresh))) === hex(fresh), "a new seed's code reads back to it");
}

// ---- E2E's recovery keys come from the shared derivation (sync adopts it, d2 §6.5)
{
  const v = F.vectors.find((x) => x.purpose === "e2e-recovery-sign" && x.aud === "https://dev.sagebrush.space");
  const w = F.vectors.find((x) => x.purpose === "e2e-recovery-kem" && x.aud === v.aud && x.seed === v.seed && x.context === v.context);
  const rk = await E.recoveryKeys(unhex(v.seed), v.context, v.aud);
  ok(hex(rk.sign.raw) === v.public && hex(rk.kem.publicRaw) === w.public, "E2E recoveryKeys(seed, account, aud) = the site derivation's e2e-recovery-sign and e2e-recovery-kem keys");
  ok((await codeOf(() => E.recoveryKeys(unhex(v.seed), v.context, "https://dev.sagebrush.space/"))) === "bad_form", "E2E recoveryKeys refuses an audience that isn't exactly the core's");
  const lines = [[v.code, v.code.replace(/-/g, "")], [` ${v.code.toUpperCase().slice(-4)}\u00a0`, v.code.slice(-4)], ["ab\u212a", null], ["", ""], [null, null]].filter(([t, is]) => SR.plainCode(t) !== is);
  ok(!lines.length, "a part of a code is read as all of it is: spaces and capitals don't matter, a letter that only looks like one of its own does", lines);
  ok(E.seedOfCode === undefined || hex(E.seedOfCode(v.code)) === v.seed, "E2E's code reader reads the site code");
  let thrown = null; try { E.seedOfCode("not a code"); } catch (e) { thrown = e; }
  ok(thrown instanceof E.E2EError && thrown.code === "recovery_failed" && thrown.message === "that recovery code doesn't open this account", "E2E's code reader refuses uniformly, as the core's own error (recovery_failed, the core's words)");
}

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
