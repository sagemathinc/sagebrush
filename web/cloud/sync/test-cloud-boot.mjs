// ci: web-sync.10 order=48
// The page's lazy entry, without a browser: only a valid address can touch the workspace or ask for a passphrase.
//   node web/cloud/sync/test-cloud-boot.mjs
import assert from "node:assert/strict";
import { buildEntry } from "./test-harness.mjs";

const { bootCloud } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-boot.ts")));
const device = "this browser";
for (const search of ["", "?other=new", "?cloud=", "?cloud=bad"]) {
  assert.equal(await bootCloud(null, { search, device }), null);
}

// A file in the drive's place: leave it alone and say why sync couldn't start.
for (const search of ["?cloud=new", "?cloud=" + "a".repeat(26)]) {
  const mount = {};
  const ws = { async mkdir(path) { throw new Error(path + " is a file, not a folder"); } };
  await assert.rejects(bootCloud(ws, { search, device, mount }), /\/Cloud is a file/);
  assert.equal(mount.textContent, "Cloud: couldn't sync: /Cloud is a file, not a folder");
}
console.log("cloud boot: absent and invalid addresses do nothing; both mount paths report a blocked folder");
