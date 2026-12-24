// ci: web-runner order=601
// The lease-key line (fleet-lease-line.mjs): every case in fleet-lease-line-fixtures.json (the same file the desktop
// app's Rust parser and the fleet page test against), the format's round trip, and what the line is for: a parsed
// line, put in a "lease-key" chain entry signed by a native device, is pinned by the chain (pinned(), leaseKeyAt), and
// a lease signed with the seed's key verifies against it; a DEV line for a PROD fleet is refused before anything is
// signed (SEC's H1).
//   node web/workspace/test-fleet-lease-line.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "./fleet/core/index.mjs";
import { LEASE_LINE_MAX, formatLeaseLine, leaseKeyOf, parseLeaseLine } from "./fleet-lease-line.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => JSON.parse(readFileSync(join(here, "fleet", f), "utf8"));
core.useCrypto(core.webCrypto());
const SCHEMAS = { "fleet.schema.json": read("fleet.schema.json"), "reasons.json": read("reasons.json") };
core.useSchemas((n) => SCHEMAS[n]);

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
const result = (fn) => { try { fn(); return "ok"; } catch (e) { if (e instanceof core.FleetError) return e.code; throw e; } };
const reasons = new Set(SCHEMAS["reasons.json"].reasons.map((r) => r.name));

// ---- the fixtures
const F = JSON.parse(readFileSync(join(here, "fleet-lease-line-fixtures.json"), "utf8"));
ok(F.max_bytes === LEASE_LINE_MAX, "the fixtures' byte limit is the module's", F.max_bytes);
ok(F.cases.length >= 30 && new Set(F.cases.map((c) => c.name)).size === F.cases.length, "the fixtures name every case once");
for (const c of F.cases) {
  let got;
  const r = result(() => { got = parseLeaseLine(core, c.line, c.expect_aud); });
  ok(r === c.expect, `fixture: ${c.name}`, { got: r, expect: c.expect });
  ok(c.expect === "ok" || reasons.has(c.expect), `fixture: ${c.name}: its code is a reasons.json name`);
  if (c.expect === "ok" && got) {
    ok(got.aud === c.aud && got.id === c.id && got.key === c.key && got.alg === "ed25519", `fixture: ${c.name}: the parsed fields`, got);
    ok(core.b64(got.raw) === c.key && Object.isFrozen(got), `fixture: ${c.name}: raw is the key's bytes, frozen`);
  }
}
const groups = new Set(F.cases.map((c) => c.expect));
for (const g of ["ok", "limit", "bad_form", "bad_audience", "bad_signature"]) ok(groups.has(g), `the fixtures cover ${g}`);
ok(F.cases.every((c) => c.expect_aud), "every fixture names its target audience (required)");
ok(F.cases.some((c) => c.expect === "bad_audience" && c.line.includes(` ${F.cases[0].aud} `) && c.expect_aud !== F.cases[0].aud), "the fixtures hold a line refused for another fleet's audience");
const dev0 = F.cases[0];
for (const t of [undefined, "", "https://fleet.test", null]) ok(result(() => parseLeaseLine(core, dev0.line, t)) === "bad_audience", `no target audience (${t}) refuses even a good line: the audience is required`);
ok(result(() => parseLeaseLine(core, 42, dev0.aud)) === "bad_form", "a value that isn't text is refused");
ok(result(() => parseLeaseLine(core, "x".repeat(1 << 20), dev0.aud)) === "limit", "a megabyte is refused by its length");

// ---- the round trip and the format
const DEV = "https://dev.sagebrush.space", PROD = "https://sagebrush.space";
const seed = new Uint8Array(32).fill(41);
const K = await core.keyFromSeed(seed);
const id = core.newId();
const line = formatLeaseLine(core, { aud: DEV, id, key: core.b64(K.raw) });
ok(line === `sb-lease-key v1 ${DEV} ${id} ed25519 ${core.b64(K.raw)}`, "the line's form", line);
ok(line.length <= LEASE_LINE_MAX && !line.includes("\n"), "a formatted line is within the limit, without a newline");
const P = parseLeaseLine(core, line + "\n", DEV);
ok(result(() => parseLeaseLine(core, line)) === "bad_audience", "a line parsed without its fleet's audience is refused");
ok(P.id === id && P.key === core.b64(K.raw) && P.aud === DEV, "a formatted line parses back");
ok(result(() => formatLeaseLine(core, { aud: "https://fleet.test", id, key: core.b64(K.raw) })) === "bad_audience", "formatting refuses an unknown audience");
ok(result(() => formatLeaseLine(core, { aud: DEV, id: "fleet-lease-dev-1", key: core.b64(K.raw) })) === "bad_form", "formatting refuses a non-core id (the old fixed ids)");
ok(JSON.stringify(leaseKeyOf(core, P, DEV)) === JSON.stringify({ id, alg: "ed25519", key: core.b64(K.raw) }), "leaseKeyOf is the chain's lease_key object");
for (const t of [PROD, undefined, "https://fleet.test"]) ok(result(() => leaseKeyOf(core, P, t)) === "bad_audience", `leaseKeyOf refuses a DEV line's key for another fleet (${t}): it compares the audience it drops`);
ok(result(() => leaseKeyOf(core, { ...P, aud: undefined }, DEV)) === "bad_audience", "leaseKeyOf refuses an object without its audience");
ok(result(() => leaseKeyOf(core, { ...P, aud: "https://fleet.test" }, "https://fleet.test")) === "bad_audience", "leaseKeyOf refuses a target that isn't a fleet audience, even when the object matches it");

// ---- what the line is for: the chain pins it, and a lease under it verifies
const chainOf = async (aud) => {
  const fleet = core.newId(), nId = core.newId();
  const N = await core.keyFromSeed(new Uint8Array(32).fill(5)), R = await core.keyFromSeed(new Uint8Array(32).fill(6));
  const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
  let st = null;
  const push = async (op, extra) => {
    const body = { fleet, aud, seq: st ? st.seq + 1 : 0, prev: st ? st.head : "", op, at_ms: 1, auth_time_ms: 1, ...extra };
    st = (await core.applyChainEntry(st, await core.seal("sb.device-chain.v1", sN, body, N), { aud, fleet })).state;
  };
  await push("genesis", { device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } });
  return { aud, push, state: () => st };
};
const devFleet = await chainOf(DEV);
// (the app's order: parse against the target fleet's audience, then sign the entry)
await devFleet.push("lease-key", { lease_key: leaseKeyOf(core, parseLeaseLine(core, line, devFleet.aud), devFleet.aud) });
const st = devFleet.state();
const signer = { kind: "lease", id, alg: "ed25519", key: K.key };
let pinnedRaw = null;
ok(result(() => { pinnedRaw = core.leaseKeyAt(st, signer, st.seq); }) === "ok", "the chain pinned the line's key (pinned(), leaseKeyAt)");
const msg = new TextEncoder().encode("a lease");
ok(pinnedRaw && (await core.verifyStrict(pinnedRaw, msg, await K.sign(msg))), "a lease signed with the seed's key verifies against the pinned key");
const other = await core.keyFromSeed(new Uint8Array(32).fill(42));
ok(pinnedRaw && !(await core.verifyStrict(pinnedRaw, msg, await other.sign(msg))), "one signed with another seed doesn't");
ok(result(() => core.leaseKeyAt(st, { ...signer, id: core.newId() }, st.seq)) === "bad_signature", "a lease under another id is refused");
// (SEC's H1: a DEV line is refused for a PROD fleet before anything is signed)
const prodFleet = await chainOf(PROD);
ok(result(() => parseLeaseLine(core, line, prodFleet.aud)) === "bad_audience", "a DEV line for the PROD fleet is refused");
const prodLine = formatLeaseLine(core, { aud: PROD, id: core.newId(), key: core.b64(other.raw) });
ok(result(() => parseLeaseLine(core, prodLine, devFleet.aud)) === "bad_audience", "a PROD line for the DEV fleet is refused");

console.log(`lease-key line: ${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
