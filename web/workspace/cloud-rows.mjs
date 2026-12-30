// ci: none (the cloud drive's fault rows, run by web/cloud/sync/test-cloud-two-tabs.mjs; not shipped)
// The drive's fault rows (plans/cloud-drive-interfaces.md §3, §8; browser-sync-core-interface.md), each driven through VolumeSync
// (web/workspace/cloud-volume.ts) over a real Workspace folder (cloud-volume-ws.ts's workspaceFiles, "/Cloud") in real
// pages on two devices, against the real /api/cloud/v1 in Miniflare:
//   1. a tab killed mid-push (its uploads staged, the commit not sent; VolumeSync's beforeCommit gate): HEAD unchanged,
//      nothing lost locally, and that device's next sync completes;
//   2. two devices staged on one base, then committing at once (both held at beforeCommit until both are there): both
//      succeed, HEAD moves by exactly two, one of them committed twice (its 409 retried), and both end with both edits;
//   3. both edit the same file, held the same way: one sync reports the conflict; both devices keep both versions;
//   4. offline with edits, then reconnect: the sync fails while offline (state error, HEAD unchanged), then pushes, and
//      the other device pulls them;
//   5. a stale HEAD: a device that has every file misses exactly three generations (an edit, an addition, a removal and
//      a second edit) and pulls the right final tree: the removed file gone from it, the edited one at its last version;
//   6. a corrupt, then a missing, pack of two on read (the second generation's), with a remote removal in the same pull:
//      the sync fails (state error); every local file is kept (the removal not applied), the device's base doesn't
//      advance, and every file written is correct (the contract on #13531: a file whose own bytes were verified may
//      stay written; nothing else changes). Whole again, the next sync applies the rest;
//   7a. HEAD there but unreadable (a 5xx or a throw): nothing applied or deleted, state error, no new volume;
//   7. the volume a mount names is gone, as 404 and as 410: no automatic recreation; sync fails as "volume-missing", every
//      local file kept, no HEAD made, nothing deleted (a missing or unreadable HEAD is never an empty tree; the security review's
//      condition 4, §1b; host's ruling, Dec 12).
//   8. the folder's own changes (write, remove, rename: Files) on the real Workspace, each with an edit landing after its
//      last look and before the workspace's change: refused, the edit kept, nothing in Trash; undisturbed, done. And names
//      the workspace won't have: one that looks the same as another, a notebook's for bytes that aren't one.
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
    `export { VolumeSync, sha256 } from ${J(volume)};`,
    `export { workspaceFiles } from ${J(ws)};`,
    `export * as coreModule from ${J(core)};`,
  ].join("\n");
}

// The page, per tab. Paths in and out carry a leading "/" (the person's view of the folder); Files' are relative.
// beforeCommit counts every commit attempt (window.commits) and, when a gate is armed, holds there until release().
export const PAGE = (src) => `<!doctype html><title>cloud rows</title><script type="module">
import * as m from "${src}";
const core = m.coreModule.wasmCore ?? m.coreModule.mockCore ?? m.coreModule.core ?? m.coreModule.default;
const enc = new TextEncoder(), dec = new TextDecoder();
const rel = (p) => p.replace(/^\\/+/, "");
window.states = [];
window.commits = 0;
window.makeVolume = () => m.VolumeSync.create(new m.CloudClient(location.origin), core, ${JSON.stringify(PASS)});
window.boot = async (vid, device) => {
  window.vid = vid; window.device = device;
  window.ws = await m.Workspace.open({ name: "cloud-" + device });
  // (the folder's entry, as the workspace gives it: its base belongs to that folder, cloud-volume-ws.ts)
  window.files = m.workspaceFiles(ws, (await ws.stat("/Cloud")) ?? (await ws.mkdir("/Cloud")));
  const client = new m.CloudClient(location.origin);
  const repo = await m.VolumeSync.open(client, core, vid, ${JSON.stringify(PASS)});
  let gate = null;
  window.gate = () => { window.atGate = false; let release; gate = new Promise((r) => (release = r)); window.release = () => { gate = null; release(); }; };
  window.sync = new m.VolumeSync(files, { vid, client, repo, device,
    hooks: { beforeCommit: async (staged) => { window.commits++; if (!gate) return; window.staged = staged; window.atGate = true; await gate; } } });
  sync.onState((s) => states.push(s));
  return true;
};
window.put = async (p, text) => { await files.write(rel(p), enc.encode(text)); return true; };
window.del = async (p) => { await files.remove(rel(p)); return true; };
window.get = async (p) => { try { return dec.decode(await files.read(rel(p))); } catch { return null; } };
window.ls = async () => [...(await files.list()).keys()].map((p) => "/" + p).sort();
window.go = () => sync.sync().then((s) => ({ ok: s.state === "idle", ...s }), (e) => ({ ok: false, state: "threw", message: String(e?.message ?? e) }));
window.seen = (state) => states.filter((s) => s.state === state).length;
// (the device's stored base: VolumeSync keeps it per volume, device and folder (Files.scope), by default in localStorage)
window.baseKey = () => files.scope === undefined ? "sagebrush-cloud-volume:" + vid + ":" + device : "sagebrush-cloud-folder:" + JSON.stringify([vid, device, files.scope]);
window.baseGeneration = () => { try { return JSON.parse(localStorage.getItem(baseKey()))?.generation ?? null; } catch { return null; } };
// (row 8, in a workspace of its own: what each change answered, then the text left there)
window.changes = async () => {
  const w = await m.Workspace.open({ name: "cloud-changes" });
  const f = m.workspaceFiles(w, (await w.stat("/D")) ?? (await w.mkdir("/D")));
  const sha = (t) => m.sha256(enc.encode(t)), put = (p, t) => w.putFile("/D/" + p, enc.encode(t));
  const text = async (p) => { try { return dec.decode(await f.read(p)); } catch { return null; } };
  const trash = async () => (await w.list("/Trash")).filter((e) => e.kind === "file").length;
  const before = (op, edit) => { w[op] = async (...a) => { delete w[op]; await edit(); return w[op](...a); }; };
  const out = {};
  await put("r", "old");
  before("write", () => put("r", "typed"));
  out.write = [await f.write("r", enc.encode("new"), await sha("old")), await text("r")];
  before("remove", () => put("r", "typed again"));
  out.remove = [await f.remove("r", await sha("typed")), await text("r"), await trash()];
  before("rename", () => put("r", "typed once more"));
  out.rename = [await f.rename("r", "moved", await sha("typed again")), await text("r"), await text("moved")];
  before("create", () => put("n", "typed"));
  out.create = [await f.write("n", enc.encode("new"), null), await text("n")];
  out.taken = [await f.rename("r", "n", await sha("typed once more")), await text("r"), await text("n")];
  out.under = [await f.write("r/y", enc.encode("new"), null), await text("r")];
  await put("x/y", "old");
  out.full = [await f.write("x", enc.encode("new"), null), await text("x/y")];
  out.removed = [await f.remove("x/y", await sha("old")), await text("x/y"), await trash()];
  before("remove", () => put("x/late", "typed"));
  out.emptied = [await f.write("x", enc.encode("new"), null), await text("x/late")];
  out.moved = [await f.rename("x/late", "kept/late", await sha("typed")), await text("kept/late")];
  out.turned = [await f.write("x", enc.encode("new"), null), await text("x")];
  out.written = [await f.write("x", enc.encode("newer"), await sha("new")), await text("x")];
  // (an e with its accent as one character, and as two)
  const one = "caf\\u00e9", two = "cafe\\u0301";
  await put(two, "there");
  out.like = [await f.write(one, enc.encode("new"), null), await text(two)];
  out.likeUnder = [await f.write(one + "/y", enc.encode("new"), null), await text(two)];
  out.likeRename = [await f.rename("x", one, await sha("newer")), await text("x")];
  await put("e\\u0301/y", "old");
  out.likeFull = [await f.write("\\u00e9/z", enc.encode("new"), null), await text("e\\u0301/y")];
  await f.remove("e\\u0301/y", await sha("old"));
  out.likeEmpty = [await f.write("\\u00e9/z", enc.encode("new"), null), await text("\\u00e9/z")];
  // (…and in Trash, where the one before it still is, and back from there)
  out.likeTrash = [];
  for (const p of [one, two, one, two]) {
    await put(p + ".t", "old");
    out.likeTrash.push(await f.remove(p + ".t", await sha("old")));
  }
  await put(one + ".t", "beside it");
  out.likeBack = (await w.restore((await w.list("/Trash")).find((e) => e.trashed?.from === "/D/" + two + ".t").path)).path;
  const kind = async (p) => (await w.stat("/D/" + p))?.kind ?? null, notebook = JSON.stringify({ cells: [{ cell_type: "code", source: "1 + 1", metadata: {}, outputs: [], execution_count: null }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  out.notebook = [await f.write("n.ipynb", enc.encode(notebook), null), await kind("n.ipynb"), (await w.read("/D/n.ipynb")).content.cells?.length];
  out.notOne = [await f.write("bad.ipynb", enc.encode("not one"), null), await kind("bad.ipynb")];
  out.odd = [await f.write("odd.ipynb", enc.encode('{"cells":[{"cell_type":"heading","level":9,"source":"x","metadata":{}}],"metadata":{},"nbformat":4,"nbformat_minor":5}'), null), await kind("odd.ipynb")];
  // (which file is there, as it is: another once it's written again, or back from Trash, with the same bytes)
  await put("v", "same");
  const versions = [await f.version("v"), await f.version("v")];
  await put("v", "same");
  versions.push(await f.version("v"));
  await f.remove("v", await sha("same"));
  out.gone = await f.version("v");
  await w.restore((await w.list("/Trash")).find((e) => e.trashed?.from === "/D/v").path);
  versions.push(await f.version("v"));
  out.versions = [await text("v"), ...versions.map((v) => versions.indexOf(v))];
  // (…also with the folder that is synced itself; and the one it was isn't there any more to be removed)
  await w.remove("/D"), await w.restore((await w.list("/Trash")).find((e) => e.trashed?.from === "/D").path);
  versions.push(await f.version("v"));
  out.folderToo = versions.indexOf(versions.at(-1));
  out.thatOne = [await f.remove("v", await sha("same"), versions.at(-2)), await text("v"), await f.remove("v", await sha("same"), versions.at(-1)), await text("v")];
  // (a notebook saved as it was: its entry says nothing of it)
  const book = await f.version("n.ipynb"), { ref } = await w.stat("/D/n.ipynb"), saved = await w.mainTx("notebooks", "readonly", (st) => st.get(ref));
  await w.mainTx("notebooks", "readwrite", (st) => st.put({ ...saved, rev: (saved.rev ?? 0) + 1 }));
  out.saved = [(await f.version("n.ipynb")) === book, (await w.stat("/D/n.ipynb")).updated > 0];
  const others = new Set(), listed = await f.list(new Set(), others);
  out.listed = [listed.has("n.ipynb"), [...others], f.unsynced("n.ipynb"), f.unsynced("x")];
  return out;
};
window.ready = true;
</script>`;

/**
 * Runs the rows. `h` is startCloud's handle (cloud on), `cookies` two sessions of one account (two devices),
 * `serve(cookie)` a deviceOrigin for that session with the page, `ok` the test's assertion. Every browser and origin
 * it starts is closed whatever happens, those started before a failed start included.
 */
export async function runRows({ h, cookies, serve, ok }) {
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const origins = [], devices = [];
  const J = JSON.stringify;
  const vols = async () => J([...new Set((await bucket.list({ prefix: "v/", delimiter: "/" })).delimitedPrefixes)].sort());
  try {
    for (const c of cookies) origins.push(await serve(c));
    for (let i = 0; i < 2; i++) devices.push(await device());
    const tab = async (i) => { const P = await devices[i].tab(); await open(P, origins[i].origin + "/"); return P; };
    let a = await tab(0);
    const b = await tab(1);
    const vid = await a.ev(`makeVolume()`);
    ok(/^[a-z2-7]{26}$/.test(vid ?? ""), "a volume made with VolumeSync.create", vid);
    const head = async () => { const o = await bucket.get(`v/${vid}/HEAD`); return o ? JSON.parse(await o.text()) : null; };
    const packs = async () => new Set((await bucket.list({ prefix: `v/${vid}/data/` })).objects.map((o) => o.key));
    await a.ev(`boot(${J(vid)}, "dev-a")`);
    await b.ev(`boot(${J(vid)}, "dev-b")`);
    // (both devices held at beforeCommit, each after its own uploads, until both are there; then let go together)
    const together = async () => {
      await a.ev(`(gate(), window.pending = go(), true)`);
      await b.ev(`(gate(), window.pending = go(), true)`);
      await a.until(`window.atGate === true`);
      await b.until(`window.atGate === true`);
      const base = (await head()).generation;
      await a.ev(`(release(), true)`);
      await b.ev(`(release(), true)`);
      return { base, ra: await a.ev(`pending`), rb: await b.ev(`pending`) };
    };

    // ---- 8. the folder's changes on the real workspace, an edit landing just before each (first: it needs no volume)
    {
      const got = await a.ev(`changes()`);
      const want = {
        write: [false, "typed"], remove: [false, "typed again", 0], rename: ["changed", "typed once more", null], create: [false, "typed"],
        taken: ["taken", "typed once more", "typed"], under: [false, "typed once more"], full: [false, "old"], removed: [true, null, 1],
        emptied: [false, "typed"], moved: ["done", "typed"], turned: [true, "new"], written: [true, "newer"],
        like: [false, "there"], likeUnder: [false, "there"], likeRename: ["taken", "newer"], likeFull: [false, "old"], likeEmpty: [true, "new"], likeTrash: [true, true, true, true], likeBack: "/D/cafe\u0301 (2).t",
        notebook: [true, "notebook", 1], notOne: [false, null], odd: [false, null], listed: [false, ["n.ipynb"], true, false],
        versions: ["same", 0, 0, 2, 3], gone: null, folderToo: 4, thatOne: [false, "same", true, null], saved: [false, true],
      };
      for (const k of Object.keys(want)) ok(J(got?.[k]) === J(want[k]), `row 8: a folder's change on the real workspace (${k})`, { got: got?.[k], want: want[k] });
    }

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

    // ---- 2. two devices staged on one base, committing at once: one wins, the other's 409 is retried
    {
      const g0 = (await head()).generation;
      await a.ev(`put("/x.txt", "x from a")`);
      await b.ev(`put("/y.txt", "y from b")`);
      const ca = await a.ev(`commits`), cb = await b.ev(`commits`);
      const { base, ra, rb } = await together();
      const da = (await a.ev(`commits`)) - ca, db = (await b.ev(`commits`)) - cb;
      const g1 = (await head()).generation;
      ok(base === g0 && ra.ok && rb.ok && g1 === g0 + 2, "row 2: both devices staged on one base, committing at once: both succeed, HEAD moves by exactly two", { g0, base, g1, ra, rb });
      ok(J([da, db].sort()) === J([1, 2]), "row 2: …one committed once, the other twice (its 409 retried after merging)", { da, db });
      await a.ev(`go()`);
      await b.ev(`go()`);
      const fa = await a.ev(`ls()`), fb = await b.ev(`ls()`);
      ok(J(fa) === J(fb) && fa.includes("/x.txt") && fa.includes("/y.txt"), "row 2: …and both devices end with both edits", { fa, fb });
    }

    // ---- 3. both edit the same file, staged on one base: both versions kept, as a conflict copy
    {
      await a.ev(`put("/shared.txt", "base")`);
      await a.ev(`go()`);
      await b.ev(`go()`);
      await a.ev(`put("/shared.txt", "edit from a")`);
      await b.ev(`put("/shared.txt", "edit from b")`);
      const { ra, rb } = await together();
      const conflicts = [...(ra.conflicts ?? []), ...(rb.conflicts ?? [])];
      ok(ra.ok && rb.ok && conflicts.length === 1, "row 3: both edit one file, staged on one base: one of the syncs reports one conflict", { ra, rb });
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

    // ---- 5. a stale HEAD: device b, holding every file, misses exactly three generations
    {
      await a.ev(`put("/s1.txt", "1")`); await a.ev(`put("/s2.txt", "2")`); await a.ev(`go()`);
      const seed = await b.ev(`go()`);
      ok(seed.ok && (await b.ev(`get("/s1.txt")`)) === "1" && (await b.ev(`get("/s2.txt")`)) === "2", "row 5: (device b holds s1 and s2 first)", seed);
      const gb = seed.generation;
      await a.ev(`put("/s2.txt", "2a")`); await a.ev(`go()`);
      await a.ev(`put("/s3.txt", "3")`); await a.ev(`go()`);
      await a.ev(`del("/s1.txt")`); await a.ev(`put("/s2.txt", "2b")`); await a.ev(`go()`);
      const g3 = (await head()).generation;
      const p = await b.ev(`go()`);
      const fa = await a.ev(`ls()`), fb = await b.ev(`ls()`);
      ok(g3 === gb + 3 && p.ok && p.generation === g3, "row 5: device b three generations behind syncs to HEAD", { gb, g3, p });
      ok(J(fa) === J(fb) && !fb.includes("/s1.txt") && (await b.ev(`get("/s2.txt")`)) === "2b" && (await b.ev(`get("/s3.txt")`)) === "3",
        "row 5: …its tree is the final one: a file it held, removed remotely, is gone; an edited one at its last version; an added one there", { fa, fb });
    }

    // ---- 6. a corrupt, then a missing, pack of two on read, with a remote removal in the same pull
    for (const fault of ["corrupt", "missing"]) {
      // (both devices hold f (original) and h; then two generations: f edited (its own pack), then g added (its own
      // pack) and h removed. Only the second generation's packs are damaged. Every content names its pass: content met
      // before is deduplicated, and a generation that adds no pack would leave nothing to damage)
      await a.ev(`put("/f-${fault}.txt", "original ${fault}")`); await a.ev(`put("/h-${fault}.txt", "to be removed ${fault}")`); await a.ev(`go()`);
      await b.ev(`go()`);
      const before = await b.ev(`ls()`), baseBefore = await b.ev(`baseGeneration()`);
      await a.ev(`put("/f-${fault}.txt", "edited ${fault}")`);
      const p1 = await packs(); await a.ev(`go()`);
      const p2 = await packs();
      await a.ev(`put("/g-${fault}.txt", "second file ${fault}")`); await a.ev(`del("/h-${fault}.txt")`);
      const r = await a.ev(`go()`);
      const second = [...(await packs())].filter((k) => !p2.has(k));
      ok(r.ok && [...p2].some((k) => !p1.has(k)) && second.length > 0, `row 6 (${fault}): (two generations, each with its own pack)`, { r, second: second.length });
      const saved = new Map();
      for (const k of second) saved.set(k, new Uint8Array(await (await bucket.get(k)).arrayBuffer()));
      for (const k of second) {
        if (fault === "missing") await bucket.delete(k);
        else { const x = saved.get(k).slice(); x[x.length >> 1] ^= 0xff; await bucket.put(k, x); }
      }
      const errs = await b.ev(`seen("error")`);
      const p = await b.ev(`go()`);
      const after = await b.ev(`ls()`);
      const f = await b.ev(`get("/f-${fault}.txt")`), g = await b.ev(`get("/g-${fault}.txt")`);
      ok(!p.ok && p.state === "error" && (await b.ev(`seen("error")`)) > errs, `row 6 (${fault}): the second generation's pack ${fault}: the sync fails (state error)`, p);
      ok(before.every((x) => after.includes(x)) && (await b.ev(`get("/h-${fault}.txt")`)) === `to be removed ${fault}`, `row 6 (${fault}): …every local file kept: the remote removal not applied`, { before, after });
      // (a base that reads as null proves nothing: it must be a generation, before and after)
      ok(Number.isInteger(baseBefore) && (await b.ev(`baseGeneration()`)) === baseBefore, `row 6 (${fault}): …the device's base doesn't advance`, { baseBefore, now: await b.ev(`baseGeneration()`) });
      ok((f === `original ${fault}` || f === `edited ${fault}`) && (g === null || g === `second file ${fault}`), `row 6 (${fault}): …every file written is correct (f original or its verified edit; g absent or whole)`, { f, g });
      for (const [k, x] of saved) await bucket.put(k, x);
      const p3 = await b.ev(`go()`);
      ok(p3.ok && (await b.ev(`get("/f-${fault}.txt")`)) === `edited ${fault}` && (await b.ev(`get("/g-${fault}.txt")`)) === `second file ${fault}` && (await b.ev(`get("/h-${fault}.txt")`)) === null,
        `row 6 (${fault}): …once the pack is whole again, the sync applies the rest, the removal included`, p3);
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

    // ---- 7. the volume the device's mount names is gone (404, then the same answer as 410): last, it takes the volume
    {
      const keys = async () => (await bucket.list({ prefix: `v/${vid}/` })).objects.map((o) => o.key).sort();
      const objectsBefore = await keys(), volsBefore = await vols();
      await bucket.delete(`v/${vid}/HEAD`);
      await bucket.delete(`v/${vid}/config`);
      for (const status of [404, 410]) {
        // (the route answers a volume with no HEAD 404; for 410, device b's origin answers that same reply as 410)
        origins[1].rewrite(status === 410 ? (path, s) => (s === 404 && path.startsWith(`/api/cloud/v1/volumes/${vid}`) ? 410 : s) : null);
        const before = await b.ev(`ls()`);
        const missing = await b.ev(`seen("volume-missing")`);
        const p = await b.ev(`go()`);
        ok(!p.ok && p.state === "volume-missing" && p.status === status && J(await b.ev(`ls()`)) === J(before),
          `row 7 (${status}): the volume gone: the sync fails as volume-missing (${status}), every local file kept`, { p, before });
        await b.ev(`put("/after-gone-${status}.txt", "edited after the volume went")`);
        const r = await b.ev(`go()`);
        const objectsAfter = await keys();
        const deleted = objectsBefore.filter((k) => !k.endsWith("/HEAD") && !k.endsWith("/config") && !objectsAfter.includes(k));
        ok(!r.ok && r.state === "volume-missing" && r.status === status && (await b.ev(`seen("volume-missing")`)) >= missing + 2, `row 7 (${status}): …a later sync with a new edit fails the same way`, r);
        ok((await head()) === null && deleted.length === 0 && (await vols()) === volsBefore,
          `row 7 (${status}): …no HEAD made (never an empty tree), nothing of the volume deleted, no new volume made`, { deleted });
        ok(J(await b.ev(`ls()`)) === J([...before, `/after-gone-${status}.txt`].sort()), `row 7 (${status}): …and the device still has every file, the new edit included`);
      }
      origins[1].rewrite(null);
    }
  } finally {
    for (const d of devices) await d.close().catch(() => {});
    for (const o of origins) await o.close().catch(() => {});
  }
}
