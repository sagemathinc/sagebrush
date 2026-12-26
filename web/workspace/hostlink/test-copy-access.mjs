// ci: web-runner order=616 runner=bun
// What opens the saved copies of this browser's hosts' folders (copy-access.ts), kept sealed: read back whole or not at
// all, one host's never as another's, the newest version seen never lowered nor put over another copy's, and nothing
// kept once the hosts are forgotten, also when that comes in the middle of keeping it. IndexedDB is a stand-in here.
//   bun web/workspace/hostlink/test-copy-access.mjs
import { check } from "../../../host/test/kit.mjs";

const { ok, done } = check("copy-access"), tick = () => new Promise((r) => setTimeout(r, 0)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ---- the stand-in: databases by name, each a Map of its stores; `opened` is told of each open before it's answered
const dbs = new Map(), log = { puts: 0 };
let opened = null;
const later = (run) => { const r = {}; setTimeout(async () => { try { await run(r); } catch (e) { r.error = e; r.onerror?.(); } }); return r; };
globalThis.indexedDB = {
  open: (name) => later(async (r) => {
    if (name === HOST_COPIES_DB) await opened?.();
    const fresh = !dbs.has(name);
    if (fresh) dbs.set(name, new Map());
    const stores = dbs.get(name);
    r.result = {
      createObjectStore: (n) => stores.set(n, new Map()), close() {},
      transaction() {
        // (complete once no request is open any more, as a real one)
        const t = { open: 0 }, over = () => { if (!t.open) setTimeout(() => t.open || t.oncomplete?.()); };
        const ask = (run) => { const q = {}; t.open++; setTimeout(() => { let bad = false; try { q.result = run(); } catch (e) { q.error = t.error = e; bad = true; } if (bad) { t.open--; t.onabort?.(); return; } q.onsuccess?.(); t.open--; over(); }); return q; };
        t.objectStore = (n) => { const s = stores.get(n); return {
          get: (k) => ask(() => s.get(k)), getAllKeys: () => ask(() => [...s.keys()]), delete: (k) => ask(() => void s.delete(k)),
          put: (v, k) => ask(() => { log.puts++; s.set(k ?? v.host, v); }), add: (v, k) => ask(() => { if (s.has(k)) throw new Error("there is one"); s.set(k, v); }),
        }; };
        return t;
      },
    };
    if (fresh) r.onupgradeneeded?.();
    r.onsuccess?.();
  }),
  databases: async () => [...dbs.keys()].map((name) => ({ name })),
  deleteDatabase: (name) => later(async (r) => { dbs.delete(name); r.onsuccess?.(); }),
};
const kv = new Map();
globalThis.localStorage = { getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => void kv.set(k, String(v)), removeItem: (k) => void kv.delete(k) };
const { accessStore } = await import("./copy-access.ts"), { FORGET_CHANNEL, forgetHosts, HOST_COPIES_DB, HOSTS_KEY } = await import("./sign-out.ts");
const paired = (...ids) => kv.set(HOSTS_KEY, JSON.stringify(ids.map((id) => ({ id }))));
const S = accessStore(), rows = () => dbs.get(HOST_COPIES_DB)?.get("rows") ?? new Map(), J = JSON.stringify;
const ONE = { volume: "v1", password: "the password", folder: "/home/me/proj", home: "/home/me", generation: 3, at: 300 }, TWO = { ...ONE, volume: "v2", password: "another" };

// ---- kept sealed
paired("a", "b");
await S.put("a", ONE); await S.put("b", TWO);
ok(J(await S.get("a")) === J(ONE) && J(await S.get("b")) === J(TWO) && (await S.get("c")) === null, "what opens each host's copy is read back");
const key = dbs.get(HOST_COPIES_DB).get("keys").get("key"), at = [...rows().values()].map((r) => Buffer.from(r.sealed).toString("latin1") + J(Object.keys(r))).join();
ok(!at.includes("password") && !at.includes("/home") && (await crypto.subtle.exportKey("raw", key).catch(() => null)) === null, "at rest it's sealed, with a key no script can read out");
const a0 = rows().get("a");
rows().set("a", { ...rows().get("b"), host: "a" });
ok((await S.get("a")) === null, "one host's row under another's name isn't read as that one's");
rows().set("a", a0);
await S.put("c", { ...ONE, password: undefined }); await S.put("d", { ...ONE, generation: "4" });
ok((await S.get("c")) === null && (await S.get("d")) === null, "one that lacks something, or has it wrong: none");

// ---- the newest version seen
const now = async () => { const { generation, at: t, volume } = await S.get("a"); return [volume, generation, t].join(); };
await S.saw("a", { ...ONE, generation: 5, at: 500 });
ok((await now()) === "v1,5,500", "a newer version seen: remembered", await now());
await S.saw("a", { ...ONE, generation: 4, at: 600 }); const x = await now();
await S.saw("a", { ...ONE, generation: 7, at: 200 });
ok(x === "v1,5,600" && (await now()) === "v1,7,600", "neither its number nor its time ever goes back", [x, await now()]);
await S.saw("a", { ...ONE, generation: 8, at: undefined });
ok((await now()) === "v1,8,600", "seen without a time: the one known stays", await now());
await S.saw("a", { ...TWO, generation: 99, at: 9900 }); await S.saw("a", { ...ONE, password: "older", generation: 99 }); await S.saw("nobody", ONE);
ok((await now()) === "v1,8,600" && (await S.get("nobody")) === null, "of another copy: nothing of this one changes, and nothing is made of it", await now());
// (the host's own word of a new copy, kept by another tab between the reading and the writing)
await S.put("a", { ...TWO, generation: 1, at: 100 }); const newer = rows().get("a");
await S.put("a", ONE);
let n = 0;
opened = () => { if (++n === 3) rows().set("a", newer); };
await S.saw("a", { ...ONE, generation: 50 });
opened = null;
ok(n > 3 && J(await S.get("a")) === J({ ...TWO, generation: 1, at: 100 }), "another copy kept meanwhile: it isn't written over", [n, await S.get("a")]);

// ---- only the paired hosts'
await S.keepOnly(new Set(["a"]));
ok((await S.get("a")) !== null && (await S.get("b")) === null && rows().size === 1, "a host that's gone: what opened its copy is too", [...rows().keys()]);
kv.set(HOSTS_KEY, "{");
await S.keepOnly(new Set());
ok((await S.get("a")) !== null, "the list of hosts can't be read: nothing is forgotten for that");
paired();
await S.keepOnly(new Set());
ok(!dbs.has(HOST_COPIES_DB), "no host left: all of it goes, the key too");

// ---- forgotten while it's being kept
paired("a"); log.puts = 0;
{ const p = S.put("a", ONE), f = forgetHosts(); await p; await f; await tick(); }
ok(log.puts === 0 && !dbs.has(HOST_COPIES_DB), "the hosts forgotten before it's written: it never is", [log.puts, [...dbs.keys()]]);
paired("a"); n = 0;
// (opened for the key, to make one, for the key again, and to write the row: all of it deleted just before that; and once
//  more, to see whether anything but that row is there)
opened = async () => { if (++n === 4) await forgetHosts(); };
await S.put("a", ONE);
opened = null; await tick();
ok(n === 5 && log.puts === 1 && !dbs.has(HOST_COPIES_DB), "…as it's written: gone again", [n, [...dbs.keys()]]);
// (the host's answer came before the hosts were forgotten, and keeping it begins after: whatever this tab counts)
paired("a"); await S.put("a", ONE); await forgetHosts(); log.puts = 0;
const whole = !dbs.has(HOST_COPIES_DB);
await S.put("a", ONE); await tick();
ok(whole && log.puts === 0 && !rows().size, "forgotten long after it was kept: gone; kept again after that: not written", [whole, log.puts, [...dbs.keys()]]);
// (forgotten by another tab, which this one hasn't heard of, just as the row is written)
paired("a", "b"); await S.put("b", TWO); n = 0;
opened = () => { if (++n === 2) paired("b"); };
await S.put("a", ONE);
opened = null; await tick();
ok((await S.get("a")) === null && (await S.get("b")) !== null && n >= 3, "a host gone from the list as its row is written: that row goes again, the others stay", [n, [...rows().keys()]]);
// (another tab's sign-out, heard here later than it was)
paired("a", "b"); await S.put("a", ONE); await S.put("b", TWO);
const tab = new BroadcastChannel(FORGET_CHANNEL);
paired("b"); tab.postMessage("forget 1"); await sleep(1500);
ok((await S.get("a")) === null && (await S.get("b")) !== null, "another tab forgot the hosts: what this one kept late is taken back, but a host's paired since", [...rows().keys()]);
tab.close();

// ---- how new a copy was that was opened without its host
const M = { volume: "v1", generation: 4, at: 400, name: "lab box" };
paired(); await S.keepOnly(new Set());
await S.mark("z", M);
await S.keepOnly(new Set());
ok(J(await S.marked("z")) === J(M) && (await S.get("z")) === null && (await S.marked("a")) === null, "a mark stays with no host here, and opens nothing", await S.marked("z"));
const sealedMark = Buffer.from(rows().get("seen:z").sealed).toString("latin1");
ok(!sealedMark.includes("lab box"), "…and is sealed as the others");
await S.mark("z", { ...M, at: 300, generation: 3 }); const m1 = (await S.marked("z")).at;
await S.mark("z", { ...M, volume: "v2", at: 200, generation: 1 }); const m2 = await S.marked("z");
ok(m1 === 400 && m2.at === 400 && m2.volume === "v2", "its time never goes back, for another copy of that host's either", [m1, m2]);
paired("a"); await S.put("a", ONE); await S.keepOnly(new Set(["a"]));
ok((await S.marked("z")) !== null, "the others' hosts gone or not, it stays");
await S.drop("z");
ok((await S.marked("z")) === null, "the copy deleted: gone");
await S.mark("z", M); await forgetHosts(); await tick();
ok(!dbs.has(HOST_COPIES_DB), "signed out: all of it goes, the marks too", [...dbs.keys()]);
paired("a"); log.puts = 0; n = 0;
{ const p = S.mark("z", M), f = forgetHosts(); await p; await f; await tick(); }
ok(!dbs.has(HOST_COPIES_DB) || !rows().size, "forgotten as it's written: not kept", [...dbs.keys()]);
done();
process.exit(process.exitCode ?? 0);
