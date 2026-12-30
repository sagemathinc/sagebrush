// ci: web-sync.10 order=47
// The fault rows' core choice (cloud-core-pick.mjs), case by case: which core runs, and when the run must fail.
//   node web/cloud/sync/test-cloud-core-pick.mjs
import { pickCore } from "./cloud-core-pick.mjs";

let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : ""));
  if (!c) failures++;
};

const PIN = { sha256: "2892f33291825742b190efc54b66f9d4b570f699e3c3dfd1c2bd06bfc57c18c6", bytes: 687896 };
const SAME = { ...PIN };
const OTHER = { sha256: "5ffba2d96f0913f8" + "0".repeat(48), bytes: 690000 };
const SAME_LENGTH = { sha256: "f".repeat(64), bytes: PIN.bytes };
const CI = { CI: "true" };
const row = (env, input, core, has, msg) => {
  const r = pickCore({ env, ...input });
  ok(r.core === core && (!has || r.label.includes(has)), msg, r);
};

// (CLOUD_CORE wins, whatever wasm/ holds and under CI too)
row({ CLOUD_CORE: "web/workspace/cloud-core-mock.ts" }, { bytes: null }, "override", "CLOUD_CORE=web/workspace/cloud-core-mock.ts", "CLOUD_CORE names the core, the module missing");
row({ ...CI, CLOUD_CORE: "partial-core.ts" }, { bytes: OTHER, pin: PIN, pinsState: "current" }, "override", "CLOUD_CORE=partial-core.ts", "CLOUD_CORE under CI, other bytes: still the override");

// (the pinned module, in CI or not, pins current or pending)
row({}, { bytes: SAME, pin: PIN, pinsState: "current" }, "wasm", "the pinned wasm/", "the pin's bytes: the Wasm core");
row(CI, { bytes: SAME, pin: PIN, pinsState: "current" }, "wasm", "sha256 2892f33291825742", "under CI, the pin's bytes: the Wasm core, its hash on the first line");
row(CI, { bytes: SAME, pin: PIN, pinsState: "pending" }, "wasm", "the pinned wasm/", "under CI with pins pending, the pin's bytes still read as pinned");

// (CI's fresh build under pending pins: scripts/wasm-artifact.mjs's policy)
row(CI, { bytes: OTHER, pin: PIN, pinsState: "pending" }, "wasm", "this run's fresh build", "under CI with pins pending, another build: this run's fresh build runs");
row(CI, { bytes: OTHER, pin: undefined, pinsState: "pending" }, "wasm", "no pin yet", "under CI, a module new in MODULES (no pin yet): this run's fresh build runs");
row(CI, { bytes: OTHER, pin: PIN, pinsState: "current" }, null, "not its pin", "under CI with pins current, other bytes: no core, the run fails");
row(CI, { bytes: SAME_LENGTH, pin: PIN, pinsState: "current" }, null, "not its pin", "under CI with pins current, same length and another hash: the run fails");

// (missing)
row(CI, { bytes: null, pin: PIN, pinsState: "pending" }, null, "missing", "under CI, the module missing: the run fails, even with pins pending");
row({}, { bytes: null, pin: PIN, pinsState: "current" }, "stand-in", "missing (node scripts/wasm-fetch.mjs gets it)", "outside CI, the module missing: the stand-in, saying why");

// (outside CI: other bytes, and local builds)
row({}, { bytes: OTHER, pin: PIN, pinsState: "pending" }, "stand-in", "not its pin", "outside CI, other bytes with pins pending: the stand-in (a fresh build counts only in CI)");
row({ SAGEBRUSH_WASM_LOCAL: "1" }, { bytes: OTHER, pin: PIN, pinsState: "current", local: true }, "wasm", "a local build", "SAGEBRUSH_WASM_LOCAL=1 and a matching sidecar: the local build");
row({}, { bytes: OTHER, pin: PIN, pinsState: "current", local: true }, "stand-in", "not its pin", "a local build without SAGEBRUSH_WASM_LOCAL=1: the stand-in");
row({ SAGEBRUSH_WASM_LOCAL: "1" }, { bytes: OTHER, pin: PIN, pinsState: "pending" }, null, "--mark-local", "a local build asked for, the module's bytes without a sidecar: the run fails, no stand-in");
row({ SAGEBRUSH_WASM_LOCAL: "1" }, { bytes: null, pin: PIN, pinsState: "current" }, null, "missing", "a local build asked for, the module missing: the run fails");
row({ ...CI, SAGEBRUSH_WASM_LOCAL: "1" }, { bytes: OTHER, pin: PIN, pinsState: "current", local: true }, null, "not its pin", "under CI, a local build is never used (runMode refuses it)");

console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
