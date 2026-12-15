// ci: web-sync.10 order=47
// The browser's sync adapter (web/workspace/cloud-volume.ts) on two devices of one account, against the real
// /api/cloud/v1 route in Miniflare, with the core's stand-in (cloud-core-mock.ts): a volume made and unlocked by its
// passphrase; files written on one device appear on the other; changes on both sides merge; the same file changed on
// both keeps both (the remote's under the name, ours as "name (conflict, <device>).ext"); a remote removal goes to
// Trash; two devices pushing at once both land. And what it never does: a volume that answers 404 is "volume-missing"
// with every local file kept; an unreadable HEAD or a corrupted object applies nothing and deletes nothing.
//
//   node web/cloud/sync/test-cloud-volume.mjs
import { buildEntry, startCloud } from "./test-harness.mjs";

const M = await import("data:text/javascript," + encodeURIComponent(buildEntry("test-cloud-volume-entry.ts")));
const { VolumeSync, CloudClient, CoreError, mockCore, conflictName, sha256, mountCloud, cloudParam, passphraseProblem, PASSPHRASE_COPY } = M;

const A = "c1c1c1c1-0005-4c1c-8c1c-c1c1c1c1c105", B = "c1c1c1c1-0006-4c1c-8c1c-c1c1c1c1c106";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const enc = new TextEncoder(), dec = new TextDecoder();
const refused = async (p) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
};

/** A folder in memory, as the workspace's would be: Trash keeps what's removed. */
function memFiles() {
  const files = new Map(), trash = [];
  let watcher = null;
  const f = {
    files, trash,
    async list() {
      const out = new Map();
      for (const [p, b] of files) out.set(p, await sha256(b));
      // (a test's edit landing just after the listing, as a person typing during a sync would)
      if (f.afterList) {
        const g = f.afterList;
        f.afterList = null;
        g();
      }
      return out;
    },
    async sha(p) {
      return files.has(p) ? sha256(files.get(p)) : null;
    },
    async read(p) {
      if (!files.has(p)) throw new Error("no " + p);
      return files.get(p);
    },
    async write(p, b) {
      files.set(p, new Uint8Array(b));
    },
    async remove(p) {
      trash.push([p, files.get(p)]);
      files.delete(p);
    },
    async rename(a, b) {
      files.set(b, files.get(a));
      files.delete(a);
    },
    watch(fn) {
      watcher = fn;
      return () => (watcher = null);
    },
    put(p, text) {
      files.set(p, enc.encode(text));
    },
    text(p) {
      return files.has(p) ? dec.decode(files.get(p)) : undefined;
    },
    names() {
      return [...files.keys()].sort().join(",");
    },
  };
  return f;
}
const memStore = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) };
};

const h = await startCloud({ accounts: [A, B], cloud: true });
try {
  const browser = (cookie, o = {}) => (u, init = {}) => {
    const path = u.slice(h.url.length);
    if (o.fail?.(path, init)) return Promise.resolve(new Response(JSON.stringify({ error: { code: "unavailable", message: "injected" } }), { status: 503 }));
    const headers = { ...(init.headers ?? {}), cookie, origin: h.url };
    if (init.body !== undefined) headers["content-length"] = String(Buffer.byteLength(init.body));
    return h.fetchAt(h.url, path, { ...init, headers });
  };
  const cA1 = await h.signIn(A), cA2 = await h.signIn(A), cB = await h.signIn(B);
  const client1 = new CloudClient(h.url, { fetch: browser(cA1) }), client2 = new CloudClient(h.url, { fetch: browser(cA2) });
  const pass = "correct horse battery staple";

  // ---- a volume: made with its key file, unlocked by its passphrase, not by another
  const vid = await VolumeSync.create(client1, mockCore, pass);
  ok(/^[a-z2-7]{26}$/.test(vid), "a volume made: " + vid);
  const repo1 = await VolumeSync.open(client1, mockCore, vid, pass), repo2 = await VolumeSync.open(client2, mockCore, vid, pass);
  ok(repo1 && repo2, "unlocked by its passphrase on both devices");
  const bad = await refused(VolumeSync.open(client2, mockCore, vid, "wrong"));
  ok(bad instanceof CoreError && bad.kind === "BadKey", "a wrong passphrase: BadKey: " + bad);
  const weak = await refused(mockCore.createKey(pass, { N: 1024, r: 8, p: 1 }));
  ok(weak instanceof CoreError && weak.kind === "WeakKey", "a key below the KDF floor is refused: " + weak);

  const f1 = memFiles(), f2 = memFiles();
  let commits = 0;
  const s1 = new VolumeSync(f1, { vid, client: client1, repo: repo1, device: "dev-a", store: memStore(), hooks: { beforeCommit: async () => void commits++ } });
  const s2 = new VolumeSync(f2, { vid, client: client2, repo: repo2, device: "dev-b", store: memStore() });
  const states = [];
  s1.onState((s) => states.push(s.state));

  // ---- one device's files appear on the other
  f1.put("notes.txt", "hello from a");
  f1.put("dir/deep.txt", "deep");
  let r = await s1.start();
  ok(r.state === "idle" && r.generation === 1, "device A's first sync: generation 1: " + JSON.stringify(r));
  ok(states.includes("pulling") && states.includes("pushing") && commits === 1, "…it pulled, then pushed (states seen, beforeCommit called once)");
  r = await s2.sync();
  ok(r.state === "idle" && r.generation === 1 && f2.text("notes.txt") === "hello from a" && f2.text("dir/deep.txt") === "deep", "device B pulls both files: " + f2.names());
  r = await s2.sync();
  ok(r.state === "idle" && r.generation === 1, "nothing changed: no new commit");

  // ---- changes on both sides, different files: both land on both
  f2.put("notes.txt", "edited on b");
  f1.put("b.txt", "new on a");
  await s1.sync();
  r = await s2.sync();
  ok(r.state === "idle" && r.generation === 3 && f2.text("b.txt") === "new on a" && f2.text("notes.txt") === "edited on b", "B merges A's new file and pushes its edit: " + JSON.stringify(r));
  await s1.sync();
  ok(f1.text("notes.txt") === "edited on b" && f1.text("b.txt") === "new on a", "A gets B's edit");

  // ---- the same file changed on both: both kept, the remote's under the name
  f1.put("notes.txt", "a's version");
  f2.put("notes.txt", "b's version");
  await s1.sync();
  r = await s2.sync();
  ok(f2.text("notes.txt") === "a's version" && f2.text("notes (conflict, dev-b).txt") === "b's version", "a conflict on B: A's under the name, B's as a conflict copy: " + f2.names());
  ok(r.state === "idle" && JSON.stringify(r.conflicts) === JSON.stringify(["notes (conflict, dev-b).txt"]), "…reported: " + JSON.stringify(r.conflicts));
  await s1.sync();
  ok(f1.text("notes (conflict, dev-b).txt") === "b's version" && f1.text("notes.txt") === "a's version", "A gets the conflict copy too");

  // ---- a remote removal: to Trash, not gone
  f1.files.delete("b.txt");
  await s1.sync();
  await s2.sync();
  ok(f2.text("b.txt") === undefined && f2.trash.some(([p]) => p === "b.txt"), "a file removed on A goes to B's Trash");

  // ---- removed here, changed there: the change is kept
  f2.files.delete("dir/deep.txt");
  f1.put("dir/deep.txt", "deep, edited on a");
  await s1.sync();
  await s2.sync();
  ok(f2.text("dir/deep.txt") === "deep, edited on a", "removed on B, edited on A: A's edit comes back to B");

  // ---- removed there, changed here: the change is kept and pushed back
  f1.put("keep.txt", "v1");
  await s1.sync();
  await s2.sync();
  f1.files.delete("keep.txt");
  f2.put("keep.txt", "edited on b");
  await s1.sync();
  await s2.sync();
  ok(f2.text("keep.txt") === "edited on b" && !f2.trash.some(([p]) => p === "keep.txt"), "removed on A, edited on B: B keeps its edit, nothing to Trash");
  await s1.sync();
  ok(f1.text("keep.txt") === "edited on b", "…and A gets the edit back");

  // ---- both push at once: one commits, the other pulls, merges and commits after it
  f1.put("race-a.txt", "a");
  f2.put("race-b.txt", "b");
  const [ra, rb] = await Promise.all([s1.sync(), s2.sync()]);
  ok(ra.state === "idle" && rb.state === "idle", "two devices syncing at once both finish: " + ra.state + " " + rb.state);
  await s1.sync();
  await s2.sync();
  ok(f1.names() === f2.names() && f1.text("race-b.txt") === "b" && f2.text("race-a.txt") === "a", "…and both end with both files: " + f1.names());

  // ---- a local edit landing during the sync, on a file the remote changed: both kept, never overwritten
  f1.put("live.txt", "v1");
  await s1.sync();
  await s2.sync();
  f1.put("live.txt", "v2 from a");
  await s1.sync();
  f2.afterList = () => f2.put("live.txt", "typed on b during the sync");
  await s2.sync();
  ok(f2.text("live.txt") === "v2 from a" && f2.text("live (conflict, dev-b).txt") === "typed on b during the sync", "an edit made after the listing isn't overwritten: kept as a conflict copy: " + f2.names());
  await s1.sync();

  // ---- a staged object gone before the commit (410): uploaded again under a new push, then committed
  {
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    let lost = 0;
    const s5 = new VolumeSync(f1, { vid, client: client1, repo: repo1, device: "dev-a", store: memStore(), hooks: { beforeCommit: async () => {
      if (lost++ > 0) return;
      const listed = await bucket.list({ prefix: `up/${vid}/` });
      for (const o of listed.objects) await bucket.delete(o.key);
    } } });
    await s5.sync();
    f1.put("after-410.txt", "survives a lost staging");
    const before = (await client1.head(vid)).generation;
    r = await s5.sync();
    ok(r.state === "idle" && r.generation === before + 1 && lost === 2, "staging lost before the commit: 410, uploaded again once, committed: " + JSON.stringify(r) + " rounds " + lost);
    await s2.sync();
    ok(f2.text("after-410.txt") === "survives a lost staging", "…and the other device gets the file");
  }

  // ---- a push too large for the core (TooLarge past its packs per snapshot): split, every file lands, two commits
  {
    const small = {
      ...repo1,
      loadIndex: (...a) => repo1.loadIndex(...a), snapshot: (...a) => repo1.snapshot(...a), list: (...a) => repo1.list(...a),
      read: (...a) => repo1.read(...a), diff: (...a) => repo1.diff(...a),
      edit: (base, changes, ...rest) => (changes.length > 2 ? Promise.reject(new CoreError("TooLarge", "over the core's packs per snapshot")) : repo1.edit(base, changes, ...rest)),
    };
    const s6 = new VolumeSync(f1, { vid, client: client1, repo: small, device: "dev-a", store: memStore() });
    await s6.sync();
    for (const n of [1, 2, 3, 4, 5]) f1.put(`bulk-${n}.txt`, "bulk " + n);
    const before = (await client1.head(vid)).generation;
    r = await s6.sync();
    ok(r.state === "idle" && r.generation === before + 3, "five files, at most two per push: split into three commits: " + JSON.stringify(r) + " from " + before);
    await s2.sync();
    ok([1, 2, 3, 4, 5].every((n) => f2.text(`bulk-${n}.txt`) === "bulk " + n), "…every file reaches the other device");
  }

  // ---- a volume at the index-file limit: nothing pushed, no file blamed, pulls still fine; a file over the per-file
  // limit is kept here and named, the others pushed
  {
    const fake = Array.from({ length: 1000 }, (_, i) => i.toString(16).padStart(64, "f"));
    const full = Object.create(client1);
    full.head = async (v) => {
      const h = await client1.head(v);
      return { ...h, index: [...h.index, ...fake].slice(0, 1000) };
    };
    const realIds = new Set();
    const loose = {
      loadIndex: (ids, f) => repo1.loadIndex(ids.filter((id) => !id.startsWith("ffff") || realIds.has(id)), f),
      snapshot: (...a) => repo1.snapshot(...a), list: (...a) => repo1.list(...a), read: (...a) => repo1.read(...a),
      diff: (...a) => repo1.diff(...a), edit: (...a) => repo1.edit(...a),
    };
    for (const id of (await client1.head(vid)).index) realIds.add(id);
    const fs = memFiles();
    const s7 = new VolumeSync(fs, { vid, client: full, repo: loose, device: "dev-x", store: memStore() });
    r = await s7.sync();
    ok(r.state === "idle", "at the index limit, nothing of ours to push: a pull is fine: " + JSON.stringify(r).slice(0, 120));
    fs.put("blocked.txt", "can't go yet");
    r = await s7.sync();
    ok(r.state === "needs-compaction" && r.index_files === 1000 && fs.text("blocked.txt") === "can't go yet", "at the index limit with a change: needs-compaction, the file kept, none blamed: " + JSON.stringify(r));

    const huge = new Uint8Array((64 << 20) + 1);
    f1.files.set("huge.bin", huge);
    f1.put("small-beside.txt", "goes");
    r = await s1.sync();
    ok(r.state === "idle" && JSON.stringify(r.too_large) === '["huge.bin"]', "a file over 64 MiB: kept here, named in too_large: " + JSON.stringify(r.too_large));
    await s2.sync();
    ok(f2.text("small-beside.txt") === "goes" && !f2.files.has("huge.bin"), "…the other changes pushed, the large file not");
    f1.files.delete("huge.bin");
  }

  // ---- never empty: a volume that's gone, a HEAD that can't be read, a corrupted object
  {
    const before = f1.names();
    const lost = new VolumeSync(f1, { vid: "aaaaaaaaaaaaaaaaaaaaaaaaaa", client: client1, repo: repo1, device: "dev-a", store: memStore() });
    r = await lost.sync();
    ok(r.state === "volume-missing" && (r.status === 404 || r.status === 403), "a volume that isn't there: volume-missing: " + JSON.stringify(r));
    ok(f1.names() === before && f1.trash.length === 0, "…every local file kept, nothing to Trash");

    const flaky = new CloudClient(h.url, { fetch: browser(cA1, { fail: (p) => p.endsWith("/head") }) });
    const s3 = new VolumeSync(f1, { vid, client: flaky, repo: repo1, device: "dev-a", store: memStore() });
    r = await s3.sync();
    ok(r.state === "error" && f1.names() === before && f1.trash.length === 0, "HEAD unreadable (503): error, nothing applied or removed: " + JSON.stringify(r));

    // (a later snapshot whose bytes no longer match its name: CorruptBlob, nothing applied)
    f2.put("after.txt", "later");
    await s2.sync();
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    const head = await client1.head(vid);
    await bucket.put(`v/${vid}/snapshots/${head.snapshot}`, '{"v":1,"tree":{}}');
    const fresh = memFiles();
    fresh.put("mine.txt", "local only");
    const s4 = new VolumeSync(fresh, { vid, client: client1, repo: await VolumeSync.open(client1, mockCore, vid, pass), device: "dev-c", store: memStore() });
    r = await s4.sync();
    ok(r.state === "error" && /CorruptBlob/.test(r.message) && fresh.names() === "mine.txt" && fresh.trash.length === 0, "a corrupted snapshot: error (CorruptBlob), nothing applied, nothing removed: " + JSON.stringify(r));
  }

  // ---- the page's ?cloud= hook: a new volume needs a strong passphrase; a wrong one asks again; cancel is null
  {
    ok(cloudParam("?cloud=new") === "new" && cloudParam("?cloud=" + vid) === vid && cloudParam("?cloud=../x") === null && cloudParam("") === null, "?cloud= parsed: new, a volume id, nothing else");
    ok(passphraseProblem("short1A!") !== null && passphraseProblem("alllowercaseletters") !== null && passphraseProblem("Tr0ub4dor&3xyz") === null && passphraseProblem("correct horse battery staple") === null && passphraseProblem(" correct horse battery staple") !== null && passphraseProblem("aaaaaaaaaaaaaaaaaaaaaaaa") !== null,
      "passphrase strength: short or one-kind refused; 12+ of three kinds or 20+ varied accepted; edge spaces refused");
    ok(/unlocks this drive/.test(PASSPHRASE_COPY) && /guess/.test(PASSPHRASE_COPY), "the copy says what unlocks the drive and that it can be guessed offline");
    const asked = [];
    const ask = (answers) => async (o) => (asked.push(o), answers.shift() ?? null);
    const mf = memFiles();
    mf.put("first.txt", "mounted");
    let url = null;
    const made = await mountCloud("new", { core: mockCore, client: client1, files: mf, device: "dev-m", askPassphrase: ask(["weak", pass]), setVolumeInUrl: (v) => (url = v) });
    ok(made && /^[a-z2-7]{26}$/.test(made.vid) && url === made.vid && asked.length === 2 && asked[1].creating && /12 characters/.test(asked[1].again ?? ""), "a new volume: a weak passphrase asked again, then made, its id put in the address");
    let st = await made.sync.sync();
    ok(st.state === "idle" && st.generation === 1, "…and the folder synced to it: " + JSON.stringify(st));
    asked.length = 0;
    const mf2 = memFiles();
    const opened = await mountCloud(made.vid, { core: mockCore, client: client2, files: mf2, device: "dev-n", askPassphrase: ask(["not it", pass]) });
    st = await opened.sync.sync();
    ok(asked.length === 2 && /doesn't open/.test(asked[1].again ?? "") && mf2.text("first.txt") === "mounted", "opening it elsewhere: a wrong passphrase asked again, then its files arrive");
    ok((await mountCloud(made.vid, { core: mockCore, client: client2, files: memFiles(), device: "dev-n", askPassphrase: ask([]) })) === null, "cancelled: null, nothing mounted");

    // (a volume opened here for the first time, its folder already holding files: asked how many would go up; no answer
    // or no, and nothing is mounted or sent; yes, and they sync; once synced, never asked again)
    const genOf = async () => (await client1.head(made.vid)).generation;
    const g0 = await genOf();
    const held = memFiles();
    held.put("other-a.txt", "not this drive's");
    held.put("other-b.txt", "nor this");
    const storeP = memStore(), confirms = [];
    const confirmWith = (answer) => async (o) => (confirms.push(o), answer);
    const openP = (confirmFirstSync) => mountCloud(made.vid, { core: mockCore, client: client2, files: held, device: "dev-p", store: storeP, askPassphrase: ask([pass]), ...(confirmFirstSync ? { confirmFirstSync } : {}) });
    ok((await openP(confirmWith(false))) === null && confirms.length === 1 && confirms[0].vid === made.vid && confirms[0].files === 2 && (await genOf()) === g0,
      "first open with 2 files already in its folder: asked (2 files), declined: nothing mounted, nothing sent: " + JSON.stringify(confirms));
    ok((await openP(null)) === null && (await genOf()) === g0, "…no one to ask: refused the same way, nothing sent");
    const yes = await openP(confirmWith(true));
    st = await yes.sync.sync();
    ok(yes && st.state === "idle" && st.generation === g0 + 1 && confirms.length === 2, "…accepted: mounted, the folder's files synced: " + JSON.stringify(st));
    confirms.length = 0;
    const again = await openP(confirmWith(false));
    ok(again && confirms.length === 0, "a volume this device has synced before: opened without asking");

    // (one folder per volume: the host's folder for each volume id, asked for by that id)
    const folders = new Map(), wanted = [];
    const folderFor = async (v) => (wanted.push(v), folders.get(v) ?? (folders.set(v, memFiles()), folders.get(v)));
    const madeB = await mountCloud("new", { core: mockCore, client: client1, files: folderFor, device: "dev-q", store: memStore(), askPassphrase: ask([pass]), setVolumeInUrl() {} });
    folders.get(madeB.vid)?.put("b-only.txt", "volume B");
    await madeB.sync.sync();
    const openA = await mountCloud(made.vid, { core: mockCore, client: client1, files: folderFor, device: "dev-q", store: memStore(), askPassphrase: ask([pass]) });
    await openA.sync.sync();
    ok(JSON.stringify(wanted) === JSON.stringify([madeB.vid, made.vid]) && folders.get(made.vid)?.text("b-only.txt") === undefined && folders.get(made.vid)?.text("first.txt") === "mounted" && (await client1.head(madeB.vid)).generation === 1,
      "each volume its own folder: B's file stays in B's, A's folder gets only A's files: " + JSON.stringify(wanted));
  }

  // ---- a pull that fails partway (one pack corrupted): no removal applied, every local file kept, the base not moved
  {
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    const fa = memFiles(), fb = memFiles();
    const va = await VolumeSync.create(client1, mockCore, pass);
    const sa = new VolumeSync(fa, { vid: va, client: client1, repo: await VolumeSync.open(client1, mockCore, va, pass), device: "dev-a", store: memStore() });
    const storeB = memStore();
    const sb = new VolumeSync(fb, { vid: va, client: client2, repo: await VolumeSync.open(client2, mockCore, va, pass), device: "dev-b", store: storeB });
    fa.put("aa-gone.txt", "removed on a later");
    await sa.sync();
    await sb.sync();
    ok(fb.text("aa-gone.txt") === "removed on a later", "(b has the file a will remove)");
    const baseBefore = storeB.get(`sagebrush-cloud-volume:${va}:dev-b`);
    const before = new Set((await bucket.list({ prefix: `v/${va}/data/` })).objects.map((o) => o.key));
    fa.put("bad.txt", "this pack gets corrupted");
    fa.files.delete("aa-gone.txt");
    await sa.sync();
    let bad = null;
    for (const o of (await bucket.list({ prefix: `v/${va}/data/` })).objects) {
      if (before.has(o.key)) continue;
      if ((await (await bucket.get(o.key)).text()).includes("this pack gets corrupted")) bad = o.key;
    }
    ok(bad !== null, "(the new pack found)");
    await bucket.put(bad, "not the bytes its name says");
    for (let i = 1; i <= 2; i++) {
      const rb = await sb.sync();
      ok(rb.state === "error" && /CorruptBlob/.test(rb.message) && fb.text("aa-gone.txt") === "removed on a later" && fb.trash.length === 0 && storeB.get(`sagebrush-cloud-volume:${va}:dev-b`) === baseBefore,
        `pull ${i} fails partway: error, the remote removal NOT applied, nothing to Trash, the base unchanged: ` + JSON.stringify(rb) + " " + fb.names());
    }
  }

  // ---- conflict names
  const none = () => false;
  ok(conflictName("a/notes.txt", "dev-a", none) === "a/notes (conflict, dev-a).txt", "conflict name keeps the extension");
  ok(conflictName("Makefile", "dev-a", none) === "Makefile (conflict, dev-a)", "no extension: the suffix at the end");
  ok(conflictName(".env", "dev-a", none) === ".env (conflict, dev-a)", "a dotfile keeps its leading dot in the name");
  ok(conflictName("x.tar.gz", "d", (p) => p === "x.tar (conflict, d).gz") === "x.tar (conflict, d 2).gz", "a taken name: numbered");
} finally {
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
