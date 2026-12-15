// ci: web-sync.10 order=49
// The page's lazy entry, without a browser: only a valid address can touch the workspace or ask for a passphrase.
//   node web/cloud/sync/test-cloud-boot.mjs
import assert from "node:assert/strict";
import { buildEntry } from "./test-harness.mjs";

const M = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-boot.ts")));
const { bootCloud, deviceName } = M;
const device = "this browser";
for (const search of ["", "?other=new", "?cloud=", "?cloud=bad"]) {
  assert.equal(await bootCloud(null, { search, device }), null);
}

// A file in the drive's place: leave it alone and say why sync couldn't start.
for (const search of ["?cloud=new", "?cloud=" + "a".repeat(26)]) {
  const mount = {};
  const ws = { mkdir: async (p) => { throw new Error(p + " is a file, not a folder"); } };
  await assert.rejects(bootCloud(ws, { search, device, mount }), /\/Cloud is a file/);
  assert.equal(mount.textContent, "Cloud: couldn't sync: /Cloud is a file, not a folder");
}
// This browser's name: made once, kept, and a fresh store gets a different one.
{
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const a = deviceName(store), b = deviceName(store);
  assert.match(a, /^browser-[0-9a-f]{6}$/);
  assert.equal(a, b);
  const m2 = new Map([["sagebrush-cloud-device", "not a name"]]);
  const c = deviceName({ getItem: (k) => m2.get(k) ?? null, setItem: (k, v) => m2.set(k, v) });
  assert.match(c, /^browser-[0-9a-f]{6}$/);
}
assert.equal(M.cloudFolder("abcdefghijklmnopqrstuvwxyz"), "/Cloud/abcdefgh");
// Reopening makes a missing folder again. Its old base mustn't turn that into a deletion of every file.
{
  const vid = "abcdefghijklmnopqrstuvwxyz";
  let fid = "first";
  const ws = {
    identity: { workspace: "one", generation: 1 },
    async mkdir(path) { return { path, kind: "folder", fid }; },
    async stat(path) { return { path, kind: "folder", fid }; },
    async list() { return []; },
  };
  const files = await M.cloudFiles(ws, vid);
  assert.equal((await M.cloudFiles(ws, vid)).scope, files.scope);
  fid = "replacement";
  await assert.rejects(files.list(), /folder/);
  const fresh = await M.cloudFiles(ws, vid);
  assert.notEqual(fresh.scope, files.scope);
  assert.equal((await fresh.list()).size, 0);
}
console.log("cloud boot: each volume's folder is /Cloud/<first 8 of its id>; absent and invalid addresses do nothing; both mount paths report a blocked folder; a browser's name is made once and kept");
