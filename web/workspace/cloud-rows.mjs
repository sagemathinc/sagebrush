// ci: none (the cloud drive's fault rows, run by test-cloud-two-tabs.mjs once VolumeSync exists; not shipped)
// gpu3's six rows (plans/cloud-drive-interfaces.md §3, §8), each driven through VolumeSync (web/workspace/cloud-volume.ts)
// in real pages on two devices, against the real /api/cloud/v1 in Miniflare:
//   1. a tab killed mid-push (its uploads staged, the commit not sent): HEAD unchanged, nothing lost locally, and the
//      next push from that device completes;
//   2. two devices committing from one base at once: exactly one wins, the other gets 409, merges, recommits; both end
//      with both edits;
//   3. both edit the same file: both versions kept (a conflict copy), nothing lost;
//   4. offline with edits, then reconnect: they push, and the other device pulls them;
//   5. a stale HEAD: a device that missed several generations pulls the right final tree;
//   6. a corrupt or a missing object on read: an error is shown, nothing applied, no partial state left behind;
//   7. the volume a mount names is gone (404/410): every local file kept, an error shown, nothing destructive pushed
//      (a missing or unreadable HEAD is never an empty tree; sec2's condition 4, §1b).
// Every wait is on an event or a condition (P.until), never a sleep.
//
// The page (PAGE below) is a bundle of Workspace, CloudClient, VolumeSync and the core, exposing per tab:
//   boot(vid, device)  a Workspace (one per device: its profile's IndexedDB), a VolumeSync, started; states recorded
//   put(path, text), get(path), files()     the local tree
//   push(), pull()     VolumeSync's, each as { ok, ...result } or { ok: false, error }
//   gate()             arms beforeCommit: the next push waits at the gate (window.atGate, window.staged) until release()
import { crash, device, offline, open } from "./cloud-devices.mjs";

/** The bundle entry the page imports (paths filled in when the modules land; see the caller). */
export function pageEntry({ workspace, client, volume, core }) {
  const J = JSON.stringify;
  return [
    `export { Workspace } from ${J(workspace)};`,
    `export { CloudClient } from ${J(client)};`,
    `export { VolumeSync } from ${J(volume)};`,
    `export * as core from ${J(core)};`,
  ].join("\n");
}

export const PAGE = (src) => `<!doctype html><title>cloud rows</title><script type="module">
import * as m from "${src}";
const dec = (c) => typeof c === "string" ? c : new TextDecoder().decode(c);
window.states = [];
window.boot = async (vid, device) => {
  window.ws = await m.Workspace.open({ name: "cloud-" + device });
  let gate = null;
  window.gate = () => { window.atGate = false; let release; const p = new Promise((r) => (release = r)); gate = p; window.release = () => { gate = null; release(); }; };
  window.sync = new m.VolumeSync(ws, { vid, device, client: new m.CloudClient(location.origin), core: m.core,
    hooks: { beforeCommit: async (staged) => { if (!gate) return; window.staged = staged; window.atGate = true; await gate; } } });
  sync.onState((s) => states.push(s));
  await sync.start();
  return true;
};
window.put = async (p, text) => { await ws.write(p, text); return true; };
window.get = async (p) => { try { return dec((await ws.read(p)).content); } catch { return null; } };
window.files = async () => (await ws.list("/", { recursive: true })).filter((e) => e.kind === "file").map((e) => e.path).sort();
window.push = () => sync.push().then((r) => ({ ok: true, ...r }), (e) => ({ ok: false, error: String(e?.name ?? e) + ": " + String(e?.message ?? "") }));
window.pull = () => sync.pull().then((r) => ({ ok: true, ...r }), (e) => ({ ok: false, error: String(e?.name ?? e) + ": " + String(e?.message ?? "") }));
window.ready = true;
</script>`;

/**
 * Runs the six rows. `h` is startCloud's handle (cloud on), `cookies` two sessions of `account` (two devices),
 * `serve(cookie)` a deviceOrigin for that session with the page, `ok` the test's assertion.
 */
export async function runRows({ h, cookies, serve, ok }) {
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const origins = [await serve(cookies[0]), await serve(cookies[1])];
  const devices = [await device(), await device()];
  const tab = async (i) => { const P = await devices[i].tab(); await open(P, origins[i].origin + "/"); return P; };
  const J = JSON.stringify;
  try {
    let a = await tab(0);
    const b = await tab(1);
    // (the volume, made on device a through the raw route: VolumeSync works on an existing one)
    const vid = await a.ev(`(async () => { const t = (await (await fetch("/api/cloud/v1/token")).json()).token;
      return (await (await fetch("/api/cloud/v1/volumes", { method: "POST", headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: JSON.stringify({ sealed_meta: "sealed", config: btoa("config"), key_commitment: "kc" }) })).json()).vid; })()`);
    const head = async () => JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text());
    await a.ev(`boot(${J(vid)}, "dev-a")`);
    await b.ev(`boot(${J(vid)}, "dev-b")`);

    // ---- 1. a tab killed mid-push: after its uploads, before its commit
    {
      await a.ev(`put("/one.txt", "one from a")`);
      const g0 = (await head()).generation;
      await a.ev(`(gate(), window.pending = push(), true)`);
      await a.until(`window.atGate === true`);
      const staged = await a.ev(`window.staged`);
      await crash(a);
      ok(staged > 0 && (await head()).generation === g0, "row 1: a tab killed after its uploads, before its commit: HEAD unchanged", { staged, g0 });
      a = await tab(0); // (the same device, its profile and its workspace kept)
      await a.ev(`boot(${J(vid)}, "dev-a")`);
      ok((await a.ev(`get("/one.txt")`)) === "one from a", "row 1: …nothing lost locally: the edit is still in the device's workspace");
      const r = await a.ev(`push()`);
      ok(r.ok && r.generation === g0 + 1 && (await head()).generation === g0 + 1, "row 1: …and the next push completes", r);
      const p = await b.ev(`pull()`);
      ok(p.ok && (await b.ev(`get("/one.txt")`)) === "one from a", "row 1: …and the other device pulls it", p);
    }

    // ---- 2. two devices commit from one base at once: one wins, the other merges and recommits
    {
      const g0 = (await head()).generation;
      await a.ev(`put("/x.txt", "x from a")`);
      await b.ev(`put("/y.txt", "y from b")`);
      const [ra, rb] = await Promise.all([a.ev(`push()`), b.ev(`push()`)]);
      ok(ra.ok && rb.ok && [ra.merged, rb.merged].filter(Boolean).length === 1, "row 2: two devices push from one base: both succeed, exactly one merged (its first commit got 409)", { ra, rb });
      ok((await head()).generation === g0 + 2, "row 2: …two generations: the winner's, then the merged recommit", await head());
      await a.ev(`pull()`);
      await b.ev(`pull()`);
      const fa = await a.ev(`files()`), fb = await b.ev(`files()`);
      ok(J(fa) === J(fb) && fa.includes("/x.txt") && fa.includes("/y.txt"), "row 2: …and both devices end with both edits", { fa, fb });
    }

    // ---- 3. both edit the same file: both versions kept, as a conflict copy
    {
      await a.ev(`put("/shared.txt", "base")`);
      await a.ev(`push()`);
      await b.ev(`pull()`);
      await a.ev(`put("/shared.txt", "edit from a")`);
      await b.ev(`put("/shared.txt", "edit from b")`);
      const [ra, rb] = await Promise.all([a.ev(`push()`), b.ev(`push()`)]);
      const loser = ra.merged ? ra : rb;
      ok(ra.ok && rb.ok && (loser.conflicts ?? []).length === 1, "row 3: both edit one file: the second push reports one conflict", { ra, rb });
      await a.ev(`pull()`);
      await b.ev(`pull()`);
      const all = async (P) => { const out = {}; for (const f of await P.ev(`files()`)) if (f.startsWith("/shared")) out[f] = await P.ev(`get(${J(f)})`); return out; };
      const ta = await all(a), tb = await all(b);
      const values = Object.values(ta).sort();
      ok(J(ta) === J(tb) && J(values) === J(["edit from a", "edit from b"]) && Object.keys(ta).some((f) => /^\/shared \(conflict, dev-[ab]\)\.txt$/.test(f)),
        "row 3: …both versions kept on both devices (shared.txt and a conflict copy), nothing lost", { ta, tb });
    }

    // ---- 4. offline with edits, then reconnect
    {
      const g0 = (await head()).generation;
      await offline(a, true);
      await a.ev(`put("/offline.txt", "written offline")`);
      const r = await a.ev(`push()`);
      ok(!r.ok && (await head()).generation === g0, "row 4: offline, a push fails and HEAD stays", r);
      ok((await a.ev(`states.some((s) => s.state === "offline")`)) === true, "row 4: …and the device shows offline");
      await offline(a, false);
      const r2 = await a.ev(`push()`);
      ok(r2.ok && r2.generation === g0 + 1, "row 4: reconnected, the edit is pushed", r2);
      await b.ev(`pull()`);
      ok((await b.ev(`get("/offline.txt")`)) === "written offline", "row 4: …and the other device pulls it");
    }

    // ---- 5. a stale HEAD: device b misses several generations, then pulls the right final tree
    {
      await offline(b, true);
      await a.ev(`put("/s1.txt", "1")`); await a.ev(`push()`);
      await a.ev(`put("/s2.txt", "2")`); await a.ev(`push()`);
      await a.ev(`ws.remove("/s1.txt")`); await a.ev(`put("/s2.txt", "2b")`); await a.ev(`push()`);
      await offline(b, false);
      const p = await b.ev(`pull()`);
      const fa = await a.ev(`files()`), fb = await b.ev(`files()`);
      ok(p.ok && p.generation === (await head()).generation && J(fa) === J(fb) && !fb.includes("/s1.txt") && (await b.ev(`get("/s2.txt")`)) === "2b",
        "row 5: a device three generations behind pulls the final tree (a removed file gone, an edited one at its last version)", { p, fa, fb });
    }

    // ---- 6. a corrupt, then a missing, object on read: an error, nothing applied, no partial state
    for (const fault of ["corrupt", "missing"]) {
      const before = await b.ev(`files()`);
      await a.ev(`put("/f-${fault}.txt", "content that will be ${fault}")`);
      await a.ev(`put("/g-${fault}.txt", "a second file in the same push")`);
      const r = await a.ev(`push()`);
      // (the push's new data packs: every data object written since the last generation)
      const packs = (await bucket.list({ prefix: `v/${vid}/data/` })).objects.map((o) => o.key);
      const saved = new Map();
      for (const k of packs) saved.set(k, new Uint8Array(await (await bucket.get(k)).arrayBuffer()));
      for (const k of packs) {
        if (fault === "missing") await bucket.delete(k);
        else { const x = saved.get(k).slice(); x[x.length >> 1] ^= 0xff; await bucket.put(k, x); }
      }
      const p = await b.ev(`pull()`);
      const after = await b.ev(`files()`);
      ok(r.ok && !p.ok && J(after) === J(before), `row 6: a ${fault} object on read: the pull fails, nothing applied, no file half there`, { p, before, after });
      ok((await b.ev(`states.some((s) => s.state === "error")`)) === true, `row 6: …and the error is shown (state "error")`);
      for (const [k, x] of saved) await bucket.put(k, x);
      const p2 = await b.ev(`pull()`);
      ok(p2.ok && (await b.ev(`get("/f-${fault}.txt")`)) === `content that will be ${fault}`, `row 6: …once the object is whole again, the pull applies it`, p2);
    }

    // ---- 7a. HEAD there but unreadable (the server can't parse it: a 5xx or a throw, not the volume gone): nothing
    // applied, nothing deleted, the error shown, and no new volume made. An unreadable HEAD is never an empty tree.
    {
      const before = await b.ev(`files()`);
      const saved = await (await bucket.get(`v/${vid}/HEAD`)).text();
      const vols = async () => new Set((await bucket.list({ prefix: "v/", delimiter: "/" })).delimitedPrefixes);
      const volsBefore = await vols();
      await bucket.put(`v/${vid}/HEAD`, "not json {");
      const errorsBefore = await b.ev(`states.filter((s) => s.state === "error").length`);
      const p = await b.ev(`pull()`);
      ok(!p.ok && J(await b.ev(`files()`)) === J(before), "row 7a: an unreadable HEAD: the pull fails, nothing applied, every local file kept", { p });
      ok((await b.ev(`states.filter((s) => s.state === "error").length`)) > errorsBefore, "row 7a: …the error is shown (state \"error\")");
      const r = await b.ev(`push()`);
      ok(!r.ok && (await (await bucket.get(`v/${vid}/HEAD`)).text()) === "not json {" && J([...(await vols())].sort()) === J([...volsBefore].sort()),
        "row 7a: …a push fails too: HEAD isn't overwritten, and no new volume is made", { r });
      await bucket.put(`v/${vid}/HEAD`, saved);
    }

    // ---- 7. the volume the device's mount names is gone (404/410: its config and HEAD deleted; sec2's condition 4,
    // §1b): every local file kept, an error shown, nothing destructive pushed. A missing or unreadable HEAD is never an
    // empty tree. (Last: it takes the volume away.) PENDING gpu3 and sync-client agreeing: gpu3 pins "the push fails, no
    // HEAD" (no recreation this week); sync-client's VolumeSync recreates (a new vid holding every local file, the old vid
    // never written again). Until they agree the row accepts either, never an empty or partial tree, never a deletion.
    {
      const before = await b.ev(`files()`);
      const keys = async () => (await bucket.list({ prefix: `v/${vid}/` })).objects.map((o) => o.key).sort();
      const objectsBefore = await keys();
      await bucket.delete(`v/${vid}/HEAD`);
      await bucket.delete(`v/${vid}/config`);
      const p = await b.ev(`pull()`);
      ok(!p.ok && J(await b.ev(`files()`)) === J(before), "row 7: the volume gone (no HEAD, no config): the pull fails and every local file is kept", { p, before });
      ok((await b.ev(`states.some((s) => s.state === "error")`)) === true, "row 7: …and the error is shown (state \"error\")");
      await b.ev(`put("/after-gone.txt", "edited after the volume went")`);
      const r = await b.ev(`push()`);
      const objectsAfter = await keys();
      const lost = objectsBefore.filter((k) => !k.endsWith("/HEAD") && !k.endsWith("/config") && !objectsAfter.includes(k));
      const all = J([...before, "/after-gone.txt"].sort());
      ok(lost.length === 0, "row 7: …nothing of the volume deleted by the device", { lost });
      // Either outcome is safe (gpu3 to pin one): the push fails and no HEAD appears; or the adapter recreates the
      // volume and the new HEAD's tree holds EVERY local file (read back by device a, which kept its own copies).
      // Never a HEAD with an empty or partial tree.
      if (!r.ok) ok((await bucket.get(`v/${vid}/HEAD`)) === null, "row 7: …the push fails, and no HEAD is made (never an empty tree)", r);
      else {
        const pa = await a.ev(`pull()`);
        ok(pa.ok && J(await a.ev(`files()`)) === all, "row 7: …or the volume is recreated: the new HEAD holds every local file, none lost (another device reads it whole)", { r, pa });
      }
      ok(J(await b.ev(`files()`)) === all, "row 7: …and the device still has every file, the new edit included");
    }
  } finally {
    for (const d of devices) await d.close().catch(() => {});
    for (const o of origins) await o.close().catch(() => {});
  }
}
