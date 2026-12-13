// ci: none (the cloud drive's fault rows, run by web/cloud/sync/test-cloud-two-tabs.mjs; not shipped)
// gpu3's rows (plans/cloud-drive-interfaces.md §3, §8; browser-sync-core-interface.md), each driven through VolumeSync
// (web/workspace/cloud-volume.ts) over a real Workspace folder (cloud-volume-ws.ts's workspaceFiles, "/Cloud") in real
// pages on two devices, against the real /api/cloud/v1 in Miniflare:
//   1. a tab killed mid-push (its uploads staged, the commit not sent; VolumeSync's beforeCommit gate): HEAD unchanged,
//      nothing lost locally, and that device's next sync completes;
//   2. two devices syncing from one base at once: both succeed, HEAD moves by exactly two (the loser re-read HEAD and
//      recommitted), and both end with both edits;
//   3. both edit the same file: one sync reports the conflict; both devices keep both versions (a conflict copy);
//   4. offline with edits, then reconnect: the sync fails while offline (state error, HEAD unchanged), then pushes, and
//      the other device pulls them;
//   5. a stale HEAD: a device that missed several generations pulls the right final tree;
//   6. a corrupt or a missing object on read: an error, nothing applied, no partial state left behind;
//   7a. HEAD there but unreadable (a 5xx or a throw): nothing applied or deleted, state error, no new volume;
//   7. the volume a mount names is gone (404/410): no automatic recreation; sync fails as "volume-missing", every local
//      file kept, no HEAD made, nothing deleted (a missing or unreadable HEAD is never an empty tree; sec2's condition 4,
//      §1b; host's ruling, Dec 12).
// Every wait is on an event or a condition (P.until), never a sleep. Syncs are called explicitly (never start(): its
// watch would sync at times the rows don't choose).
import { crash, device, offline, open } from "./cloud-devices.mjs";

const PASS = "correct horse battery staple, cloud rows";

/** The bundle entry the page imports. */
export function pageEntry({ workspace, client, volume, ws, core }) {
  const J = JSON.stringify;
  return [
    `export { Workspace } from ${J(workspace)};`,
    `export { CloudClient } from ${J(client)};`,
    `export { VolumeSync } from ${J(volume)};`,
    `export { workspaceFiles } from ${J(ws)};`,
    `export * as coreModule from ${J(core)};`,
  ].join("\n");
}

// The page, per tab. Paths in and out carry a leading "/" (the person's view of the folder); Files' are relative.
export const PAGE = (src) => `<!doctype html><title>cloud rows</title><script type="module">
import * as m from "${src}";
const core = m.coreModule.wasmCore ?? m.coreModule.mockCore ?? m.coreModule.core ?? m.coreModule.default;
const enc = new TextEncoder(), dec = new TextDecoder();
const rel = (p) => p.replace(/^\\/+/, "");
window.states = [];
window.makeVolume = () => m.VolumeSync.create(new m.CloudClient(location.origin), core, ${JSON.stringify(PASS)});
window.boot = async (vid, device) => {
  window.ws = await m.Workspace.open({ name: "cloud-" + device });
  if (!(await ws.stat("/Cloud"))) await ws.mkdir("/Cloud");
  window.files = m.workspaceFiles(ws, "/Cloud");
  const client = new m.CloudClient(location.origin);
  const repo = await m.VolumeSync.open(client, core, vid, ${JSON.stringify(PASS)});
  let gate = null;
  window.gate = () => { window.atGate = false; let release; gate = new Promise((r) => (release = r)); window.release = () => { gate = null; release(); }; };
  window.sync = new m.VolumeSync(files, { vid, client, repo, device,
    hooks: { beforeCommit: async (staged) => { if (!gate) return; window.staged = staged; window.atGate = true; await gate; } } });
  sync.onState((s) => states.push(s));
  return true;
};
window.put = async (p, text) => { await files.write(rel(p), enc.encode(text)); return true; };
window.del = async (p) => { await files.remove(rel(p)); return true; };
window.get = async (p) => { try { return dec.decode(await files.read(rel(p))); } catch { return null; } };
window.ls = async () => [...(await files.list()).keys()].map((p) => "/" + p).sort();
window.go = () => sync.sync().then((s) => ({ ok: s.state === "idle", ...s }), (e) => ({ ok: false, state: "threw", message: String(e?.message ?? e) }));
window.seen = (state) => states.filter((s) => s.state === state).length;
window.ready = true;
</script>`;

/**
 * Runs the rows. `h` is startCloud's handle (cloud on), `cookies` two sessions of one account (two devices),
 * `serve(cookie)` a deviceOrigin for that session with the page, `ok` the test's assertion.
 */
export async function runRows({ h, cookies, serve, ok }) {
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const origins = [await serve(cookies[0]), await serve(cookies[1])];
  const devices = [await device(), await device()];
  const tab = async (i) => { const P = await devices[i].tab(); await open(P, origins[i].origin + "/"); return P; };
  const J = JSON.stringify;
  const vols = async () => J([...new Set((await bucket.list({ prefix: "v/", delimiter: "/" })).delimitedPrefixes)].sort());
  try {
    let a = await tab(0);
    const b = await tab(1);
    const vid = await a.ev(`makeVolume()`);
    ok(/^[a-z2-7]{26}$/.test(vid ?? ""), "a volume made with VolumeSync.create", vid);
    const head = async () => { const o = await bucket.get(`v/${vid}/HEAD`); return o ? JSON.parse(await o.text()) : null; };
    await a.ev(`boot(${J(vid)}, "dev-a")`);
    await b.ev(`boot(${J(vid)}, "dev-b")`);

    // ---- 1. a tab killed mid-push: after its uploads, before its commit
    {
      await a.ev(`put("/one.txt", "one from a")`);
      const g0 = (await head()).generation;
      await a.ev(`(gate(), window.pending = go(), true)`);
      await a.until(`window.atGate === true`);
      const staged = await a.ev(`window.staged`);
      await crash(a);
      ok(staged > 0 && (await head()).generation === g0, "row 1: a tab killed after its uploads, before its commit: HEAD unchanged", { staged, g0 });
      a = await tab(0); // (the same device: its profile, its workspace and its stored base kept)
      await a.ev(`boot(${J(vid)}, "dev-a")`);
      ok((await a.ev(`get("/one.txt")`)) === "one from a", "row 1: …nothing lost locally: the edit is still in the device's folder");
      const r = await a.ev(`go()`);
      ok(r.ok && r.generation === g0 + 1 && (await head()).generation === g0 + 1, "row 1: …and that device's next sync completes", r);
      const p = await b.ev(`go()`);
      ok(p.ok && (await b.ev(`get("/one.txt")`)) === "one from a", "row 1: …and the other device pulls it", p);
    }

    // ---- 2. two devices sync from one base at once: both succeed, one recommitted after the other
    {
      const g0 = (await head()).generation;
      await a.ev(`put("/x.txt", "x from a")`);
      await b.ev(`put("/y.txt", "y from b")`);
      const [ra, rb] = await Promise.all([a.ev(`go()`), b.ev(`go()`)]);
      const g1 = (await head()).generation;
      ok(ra.ok && rb.ok && g1 === g0 + 2, "row 2: two devices sync from one base at once: both succeed, HEAD moves by exactly two (one commit each; the loser re-read HEAD)", { ra, rb, g0, g1 });
      await a.ev(`go()`);
      await b.ev(`go()`);
      const fa = await a.ev(`ls()`), fb = await b.ev(`ls()`);
      ok(J(fa) === J(fb) && fa.includes("/x.txt") && fa.includes("/y.txt"), "row 2: …and both devices end with both edits", { fa, fb });
    }

    // ---- 3. both edit the same file: both versions kept, as a conflict copy
    {
      await a.ev(`put("/shared.txt", "base")`);
      await a.ev(`go()`);
      await b.ev(`go()`);
      await a.ev(`put("/shared.txt", "edit from a")`);
      await b.ev(`put("/shared.txt", "edit from b")`);
      const [ra, rb] = await Promise.all([a.ev(`go()`), b.ev(`go()`)]);
      const conflicts = [...(ra.conflicts ?? []), ...(rb.conflicts ?? [])];
      ok(ra.ok && rb.ok && conflicts.length === 1, "row 3: both edit one file: one of the syncs reports one conflict", { ra, rb });
      await a.ev(`go()`);
      await b.ev(`go()`);
      const all = async (P) => { const out = {}; for (const f of await P.ev(`ls()`)) if (f.startsWith("/shared")) out[f] = await P.ev(`get(${J(f)})`); return out; };
      const ta = await all(a), tb = await all(b);
      ok(J(ta) === J(tb) && J(Object.values(ta).sort()) === J(["edit from a", "edit from b"]) && Object.keys(ta).some((f) => /^\/shared \(conflict, dev-[ab]\)\.txt$/.test(f)),
        "row 3: …both versions kept on both devices (shared.txt and a conflict copy), nothing lost", { ta, tb });
    }

    // ---- 4. offline with edits, then reconnect
    {
      const g0 = (await head()).generation;
      await offline(a, true);
      await a.ev(`put("/offline.txt", "written offline")`);
      const errs = await a.ev(`seen("error")`);
      const r = await a.ev(`go()`);
      ok(!r.ok && r.state === "error" && (await a.ev(`seen("error")`)) > errs && (await head()).generation === g0, "row 4: offline, the sync fails (state error) and HEAD stays", r);
      ok((await a.ev(`get("/offline.txt")`)) === "written offline", "row 4: …the edit is kept locally");
      await offline(a, false);
      const r2 = await a.ev(`go()`);
      ok(r2.ok && r2.generation === g0 + 1, "row 4: reconnected, the edit is pushed", r2);
      await b.ev(`go()`);
      ok((await b.ev(`get("/offline.txt")`)) === "written offline", "row 4: …and the other device pulls it");
    }

    // ---- 5. a stale HEAD: device b misses several generations, then pulls the right final tree
    {
      await a.ev(`put("/s1.txt", "1")`); await a.ev(`go()`);
      await a.ev(`put("/s2.txt", "2")`); await a.ev(`go()`);
      await a.ev(`del("/s1.txt")`); await a.ev(`put("/s2.txt", "2b")`); await a.ev(`go()`);
      const p = await b.ev(`go()`);
      const fa = await a.ev(`ls()`), fb = await b.ev(`ls()`);
      ok(p.ok && p.generation === (await head()).generation && J(fa) === J(fb) && !fb.includes("/s1.txt") && (await b.ev(`get("/s2.txt")`)) === "2b",
        "row 5: a device three generations behind pulls the final tree (a removed file gone, an edited one at its last version)", { p, fa, fb });
    }

    // ---- 6. a corrupt, then a missing, object on read: an error, nothing applied, no partial state
    for (const fault of ["corrupt", "missing"]) {
      const before = await b.ev(`ls()`);
      const packsBefore = new Set((await bucket.list({ prefix: `v/${vid}/data/` })).objects.map((o) => o.key));
      await a.ev(`put("/f-${fault}.txt", "content that will be ${fault}")`);
      await a.ev(`put("/g-${fault}.txt", "a second file in the same push")`);
      const r = await a.ev(`go()`);
      const fresh = (await bucket.list({ prefix: `v/${vid}/data/` })).objects.map((o) => o.key).filter((k) => !packsBefore.has(k));
      const saved = new Map();
      for (const k of fresh) saved.set(k, new Uint8Array(await (await bucket.get(k)).arrayBuffer()));
      for (const k of fresh) {
        if (fault === "missing") await bucket.delete(k);
        else { const x = saved.get(k).slice(); x[x.length >> 1] ^= 0xff; await bucket.put(k, x); }
      }
      const errs = await b.ev(`seen("error")`);
      const p = await b.ev(`go()`);
      const after = await b.ev(`ls()`);
      ok(r.ok && fresh.length > 0 && !p.ok && J(after) === J(before), `row 6: a ${fault} pack on read: the sync fails, nothing applied, no file half there`, { r, fresh: fresh.length, p, before, after });
      ok((await b.ev(`seen("error")`)) > errs, `row 6: …and the error is shown (state "error")`);
      for (const [k, x] of saved) await bucket.put(k, x);
      const p2 = await b.ev(`go()`);
      ok(p2.ok && (await b.ev(`get("/f-${fault}.txt")`)) === `content that will be ${fault}`, `row 6: …once the object is whole again, the sync applies it`, p2);
    }

    // ---- 7a. HEAD there but unreadable: nothing applied or deleted, an error, no new volume
    {
      const before = await b.ev(`ls()`);
      const saved = await (await bucket.get(`v/${vid}/HEAD`)).text();
      const volsBefore = await vols();
      await bucket.put(`v/${vid}/HEAD`, "not json {");
      const errs = await b.ev(`seen("error")`);
      await b.ev(`put("/while-unreadable.txt", "x")`);
      const p = await b.ev(`go()`);
      ok(!p.ok && (await b.ev(`seen("error")`)) > errs && J(await b.ev(`ls()`)) === J([...before, "/while-unreadable.txt"].sort()),
        "row 7a: an unreadable HEAD: the sync fails (state error), nothing applied, every local file kept", { p });
      ok((await (await bucket.get(`v/${vid}/HEAD`)).text()) === "not json {" && (await vols()) === volsBefore, "row 7a: …HEAD isn't overwritten, and no new volume is made");
      await bucket.put(`v/${vid}/HEAD`, saved);
      const p2 = await b.ev(`go()`);
      ok(p2.ok, "row 7a: …once HEAD is readable again, the sync goes on", p2);
    }

    // ---- 7. the volume the device's mount names is gone (404/410): last, it takes the volume away
    {
      const before = await b.ev(`ls()`);
      const keys = async () => (await bucket.list({ prefix: `v/${vid}/` })).objects.map((o) => o.key).sort();
      const objectsBefore = await keys(), volsBefore = await vols();
      await bucket.delete(`v/${vid}/HEAD`);
      await bucket.delete(`v/${vid}/config`);
      const missing = await b.ev(`seen("volume-missing")`);
      const p = await b.ev(`go()`);
      ok(!p.ok && p.state === "volume-missing" && J(await b.ev(`ls()`)) === J(before), "row 7: the volume gone (no HEAD, no config): the sync fails as volume-missing, every local file kept", { p, before });
      await b.ev(`put("/after-gone.txt", "edited after the volume went")`);
      const r = await b.ev(`go()`);
      const objectsAfter = await keys();
      const deleted = objectsBefore.filter((k) => !k.endsWith("/HEAD") && !k.endsWith("/config") && !objectsAfter.includes(k));
      ok(!r.ok && r.state === "volume-missing" && (await b.ev(`seen("volume-missing")`)) >= missing + 2, "row 7: …a later sync with a new edit fails the same way", r);
      ok((await head()) === null && deleted.length === 0 && (await vols()) === volsBefore,
        "row 7: …no HEAD made (never an empty tree), nothing of the volume deleted, no new volume made", { deleted });
      ok(J(await b.ev(`ls()`)) === J([...before, "/after-gone.txt"].sort()), "row 7: …and the device still has every file, the new edit included");
    }
  } finally {
    for (const d of devices) await d.close().catch(() => {});
    for (const o of origins) await o.close().catch(() => {});
  }
}
