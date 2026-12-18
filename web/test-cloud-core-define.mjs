// ci: web-runner order=608 runner=bun
// bun web/test-cloud-core-define.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { checkCloudCoreDefine } from "./cloud-core-define.mts";

const pin = "0123456789abcdef".repeat(4);
async function check(entry, hash) {
  const define = hash ? { __SB_CLOUD_CORE_HASH__: JSON.stringify(hash) } : {};
  const path = entry.startsWith("/") ? entry : join(import.meta.dir, "workspace", entry);
  const r = await Bun.build({ entrypoints: [path], target: "browser", minify: true, metafile: true, define });
  assert.ok(r.success, r.logs.join("\n"));
  await checkCloudCoreDefine("fixture.js", Object.keys(r.metafile.inputs), r.outputs, pin, define);
}
// (a decoy: the loader bundled beside a manifest that carries the same digest, as wasm pins.json does)
const dir = mkdtempSync(join(tmpdir(), "cloud-core-define-"));
writeFileSync(join(dir, "pins.json"), JSON.stringify({ "sagebrush-cloud-core.wasm": { sha256: pin } }));
writeFileSync(join(dir, "decoy.ts"), `export { wasmCore } from ${JSON.stringify(join(import.meta.dir, "workspace", "cloud-core-wasm.ts"))};\nimport pins from "./pins.json";\nexport const manifest = pins;\n`);
const decoy = join(dir, "decoy.ts");

const missing = /fixture\.js includes web\/workspace\/cloud-core-wasm\.ts without the pinned SHA-256/;
await assert.rejects(check("cloud-core-wasm.ts"), missing);
await assert.rejects(check("cloud-core-wasm.ts", pin.slice(0, 16)), missing);
await check("cloud-core-wasm.ts", pin);
// A digest elsewhere in the bundle doesn't stand in for the loader's own define, missing or wrong.
await assert.rejects(check(decoy), /missing CLOUD_CORE_DEFINE/);
await assert.rejects(check(decoy, "f".repeat(64)), /not the pinned digest/);
await check(decoy, pin);
await check("cloud-core.ts");

// The shared wrapper sees even bundles that aren't collected in builds.
const build = await Bun.file(join(import.meta.dir, "build.ts")).text();
const wrapper = build.slice(build.indexOf("const build0 ="));
assert.match(wrapper.slice(0, wrapper.indexOf("return r;")), /await checkCloudCoreDefine\(.*cloudCoreSha256, o\.define\)/);
console.log("cloud core build guard passed (missing, truncated, pinned, decoy manifest with a missing or wrong define, unrelated, build wiring)");
