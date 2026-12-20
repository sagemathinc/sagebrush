// ci: web-runner order=495 runner=bun
// A mounted cloud volume gone from the server (404/410: deleted elsewhere, or swept), in the page's lazy chunk
// (web/workspace/cloud-boot.ts; plans/cloud-drive-interfaces.md §6: recreate and push again, never "empty, so delete
// local"): its sync stopped, every file kept, the person asked once; yes: a new volume (its own passphrase) and the
// gone volume's folder renamed to the new one's before its first sync; no, or the passphrase cancelled: nothing
// changed. No browser.
//   bun web/cloud-volume/test-recreate.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = mkdtempSync(join(tmpdir(), "sb-cloud-recreate-"));
const file = join(out, "sagebrush-cloud.mjs");
writeFileSync(file, execFileSync("bun", ["build", join(here, "../workspace/cloud-boot.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" }));
const { bootCloud, recreateQuestion } = await import(file);
rmSync(out, { recursive: true, force: true });
// (the pull timer: never due during this test's checks; the page hidden, so a tick does nothing)
globalThis.document = { visibilityState: "hidden" };

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const OLD = "a".repeat(26), NEW = "b".repeat(26);

// (a sync as VolumeSync shows itself: its state's listeners, stop, sync)
function fakeSync() {
  const subs = new Set();
  let last = { state: "idle", generation: 1, conflicts: [] };
  const s = { stopped: false, syncs: 0, onState(f) { subs.add(f); f(last); return () => subs.delete(f); }, stop() { s.stopped = true; }, sync() { s.syncs++; return Promise.resolve(last); }, tell(x) { last = x; for (const f of [...subs]) f(x); } };
  return s;
}
// (the workspace: only what the chunk asks of it; every call recorded)
function fakeWs() {
  const calls = [];
  return {
    calls,
    identity: { workspace: "w", generation: 1 },
    mkdir: async (p) => { calls.push(["mkdir", p]); return { path: p, kind: "folder", fid: "fid:" + p }; },
    rename: async (a, b) => { calls.push(["rename", a, b]); return { path: b, kind: "folder", fid: "fid:" + a }; },
    watch: () => () => {},
    list: async () => [],
  };
}
// (the mount: the first, the gone volume; "new", a new one, its files asked for as mountCloud does, once made)
function fakeMount(o = {}) {
  const mounts = [];
  // (as mountCloud: the host's onState follows the sync)
  const mount = async (param, host) => {
    mounts.push(param);
    const follow = (sync) => { if (host.onState) sync.onState(host.onState); return sync; };
    if (param !== "new") return { vid: param, sync: (o.first = follow(fakeSync())) };
    if (o.cancel) return null;
    const files = await host.files(NEW);
    const sync = follow(fakeSync());
    if (!o.second) o.second = sync;
    return { vid: NEW, sync, files };
  };
  return { mount, mounts, o };
}

// ---- yes: a new volume, the folder renamed to it before its first sync
{
  const ws = fakeWs(), m = fakeMount(), asked = [], line = {};
  const first = await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: line, ask: (q) => { asked.push(q); return true; }, mountWith: m.mount });
  ok(first.vid === OLD && asked.length === 0, "mounted; nothing asked while the volume is there");
  m.o.first.tell({ state: "volume-missing", status: 404 });
  ok(/no longer exists/.test(line.textContent) && /kept here/.test(line.textContent), "the volume gone: said, with its files kept", line.textContent);
  ok(m.o.first.stopped, "…its sync stopped");
  await tick(10);
  ok(asked.length === 1 && asked[0] === recreateQuestion(OLD) && asked[0].includes("/Cloud/" + OLD) && /nothing here changes/.test(asked[0]), "the person asked once, naming the folder kept and what no means", asked);
  ok(JSON.stringify(m.mounts) === JSON.stringify([OLD, "new"]), "yes: a new volume made (its own passphrase, mountCloud's)", m.mounts);
  const renamed = ws.calls.findIndex((c) => c[0] === "rename");
  ok(JSON.stringify(ws.calls[renamed]) === JSON.stringify(["rename", "/Cloud/" + OLD, "/Cloud/" + NEW]) && JSON.stringify(ws.calls[renamed + 1]) === JSON.stringify(["mkdir", "/Cloud/" + NEW]), "…the gone volume's folder renamed to the new one's, then mounted from it", ws.calls);
  m.o.first.tell({ state: "volume-missing", status: 410 });
  await tick(10);
  ok(asked.length === 1, "asked once per volume, however often it says so");
  // (the pull timer: the new volume's, never the gone one's)
  globalThis.document.visibilityState = "visible";
  await tick(2300);
  globalThis.document.visibilityState = "hidden";
  ok(m.o.first.syncs === 0 && m.o.second.syncs >= 1, "the pulls go to the new volume, never the gone one", { gone: m.o.first.syncs, now: m.o.second.syncs });
  // (the new one gone too: asked again, about it)
  m.o.second.tell({ state: "volume-missing", status: 410 });
  await tick(10);
  ok(asked.length === 2 && asked[1] === recreateQuestion(NEW) && m.o.second.stopped, "the new volume gone in turn: its own question", asked.length);
}

// ---- no: nothing changed, nothing more synced
{
  const ws = fakeWs(), m = fakeMount(), asked = [];
  await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: {}, ask: (q) => { asked.push(q); return false; }, mountWith: m.mount });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(asked.length === 1 && JSON.stringify(m.mounts) === JSON.stringify([OLD]) && !ws.calls.some((c) => c[0] === "rename") && m.o.first.stopped, "no: no new volume, no folder renamed, the gone volume's sync stopped", { mounts: m.mounts, calls: ws.calls });
  globalThis.document.visibilityState = "visible";
  await tick(2300);
  globalThis.document.visibilityState = "hidden";
  ok(m.o.first.syncs === 0, "…and no more pulls at a volume that isn't there", m.o.first.syncs);
}

// ---- yes, then the passphrase cancelled: nothing changed
{
  const ws = fakeWs(), m = fakeMount({ cancel: true });
  await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: {}, ask: () => true, mountWith: m.mount });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(JSON.stringify(m.mounts) === JSON.stringify([OLD, "new"]) && !ws.calls.some((c) => c[0] === "rename"), "the passphrase cancelled: no folder renamed", ws.calls);
}

// ---- the rename refused (the new volume's folder already there: a second tab mounted it first; the workspace refuses a
//      rename onto a taken path, test-location-browser.mjs): said, both folders kept, nothing mounted on either
{
  const ws = fakeWs(), m = fakeMount(), line = {};
  ws.rename = async (a, b) => { ws.calls.push(["rename", a, b]); throw Object.assign(new Error("/Cloud/" + NEW + " is taken"), { code: "exists" }); };
  await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: line, ask: () => true, mountWith: m.mount });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(/couldn't sync: \/Cloud\/b+ is taken/.test(line.textContent), "a rename refused: said", line.textContent);
  ok(!ws.calls.some((c) => c[0] === "mkdir" && c[1] === "/Cloud/" + NEW) && !m.o.second, "…nothing mounted on the folder already there (never merged into it)", ws.calls);
}

// ---- other states: never asked
{
  const ws = fakeWs(), m = fakeMount(), asked = [];
  await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: {}, ask: (q) => { asked.push(q); return true; }, mountWith: m.mount });
  for (const s of [{ state: "error", message: "x" }, { state: "pulling" }, { state: "needs-compaction" }]) m.o.first.tell(s);
  await tick(10);
  ok(asked.length === 0 && !m.o.first.stopped, "an error, a pull, compaction: never asked, never stopped", asked);
}

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: a cloud volume gone from the server, made again only on the person's word, ${checks} checks`);
process.exit(failures ? 1 : 0);
