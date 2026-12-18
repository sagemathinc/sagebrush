// ci: web-runner order=608 runner=bun
// bun web/test-cloud-core-define.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { checkCloudCoreDefine } from "./cloud-core-define.mts";

const pin = "0123456789abcdef".repeat(4);
async function check(entry, hash) {
  const define = hash ? { __SB_CLOUD_CORE_HASH__: JSON.stringify(hash) } : {};
  const r = await Bun.build({ entrypoints: [join(import.meta.dir, "workspace", entry)], target: "browser", minify: true, metafile: true, define });
  assert.ok(r.success, r.logs.join("\n"));
  await checkCloudCoreDefine("fixture.js", Object.keys(r.metafile.inputs), r.outputs, pin);
}

const missing = /fixture\.js includes web\/workspace\/cloud-core-wasm\.ts without the pinned SHA-256/;
await assert.rejects(check("cloud-core-wasm.ts"), missing);
await assert.rejects(check("cloud-core-wasm.ts", pin.slice(0, 16)), missing);
await check("cloud-core-wasm.ts", pin);
await check("cloud-core.ts");

// The shared wrapper sees even bundles that aren't collected in builds.
const build = await Bun.file(join(import.meta.dir, "build.ts")).text();
const wrapper = build.slice(build.indexOf("const build0 ="));
assert.match(wrapper.slice(0, wrapper.indexOf("return r;")), /await checkCloudCoreDefine\(.*cloudCoreSha256\)/);
console.log("cloud core build guard passed (missing, truncated, pinned, unrelated, build wiring)");
