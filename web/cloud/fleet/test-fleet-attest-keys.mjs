// ci: web-sync.1 order=16
// The pinned pairing-attestation keys (web/cloud/fleet/attest-keys.ts; P1'): what SEC requires of the pin itself.
// Each environment's keys are its own (DEV's never PROD's), each a raw 32-byte Ed25519 key in base64url, at most 2 per
// environment (the current one and, during a rotation, the next), under kids of control's pattern; and aud is required
// wherever control sends it.
//   node web/cloud/fleet/test-fleet-attest-keys.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "fleet-attest-keys-"));
writeFileSync(join(tmp, "k.mjs"), execFileSync("bun", ["build", join(here, "attest-keys.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const K = await import(pathToFileURL(join(tmp, "k.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
const DEV = "https://dev.sagebrush.space", PROD = "https://sagebrush.space";

ok(JSON.stringify(Object.keys(K.CONTROL_ATTEST_KEYS).sort()) === JSON.stringify([DEV, PROD].sort()), "K-1: exactly the two environments' audiences");
for (const aud of [DEV, PROD]) {
  const keys = K.CONTROL_ATTEST_KEYS[aud];
  ok(Object.keys(keys).length <= 2, `K-2: ${aud}: at most 2 keys`, Object.keys(keys));
  for (const [kid, x] of Object.entries(keys)) {
    ok(/^[A-Za-z0-9_-]{1,64}$/.test(kid), `K-2: ${aud}: kid ${kid} is control's kid pattern`);
    ok(/^[A-Za-z0-9_-]{43}$/.test(x) && K.attestKeysFor(aud)[kid]?.length === 32, `K-2: ${aud}: ${kid} is a raw 32-byte key in base64url`, x);
    // (canonical: its last character's unused bits are 0, so no other spelling of the same 32 bytes is pinned)
    ok(Buffer.from(K.attestKeysFor(aud)[kid] ?? []).toString("base64url") === x, `K-2: ${aud}: ${kid} is in canonical base64url`, x);
  }
}
// (DEV's and PROD's keys are distinct: no key, and no kid, is pinned in both)
const dev = K.CONTROL_ATTEST_KEYS[DEV], prod = K.CONTROL_ATTEST_KEYS[PROD];
// (compared as decoded bytes, so another spelling of DEV's key under a PROD kid is caught too)
const bytesOf = (aud) => Object.values(K.attestKeysFor(aud)).map((b) => Buffer.from(b).toString("hex"));
ok(bytesOf(DEV).every((x) => !bytesOf(PROD).includes(x)) && Object.keys(dev).every((k) => !Object.hasOwn(prod, k)), "K-3: no key or kid is pinned for both DEV and PROD");
ok(Object.keys(dev).length >= 1, "K-3: DEV has its key (control's, dev-pair-20261207)");
// (the reviewed pins exactly, SEC Dec 7 2026: DEV control's one key; PROD none until its own key is generated in PROD,
// and adding one is a change to this line in the same PR)
ok(JSON.stringify(dev) === JSON.stringify({ "dev-pair-20261207": "T-zQgQvSJOQ-CM2ED3aZ9spvnZgxOrt0lFWKPZGl6eo" }), "K-6: DEV pins exactly control's reviewed kid and key", dev);
ok(JSON.stringify(prod) === "{}", "K-6: PROD pins no key yet", prod);
ok(K.ATTEST_AUD_REQUIRED[DEV] === true && K.ATTEST_AUD_REQUIRED[PROD] === true, "K-4: aud is required on DEV (control sends it since its DEV deploy) and on PROD");
ok(Object.keys(K.attestKeysFor("https://other.example")).length === 0, "K-5: an unknown audience has no keys");

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
