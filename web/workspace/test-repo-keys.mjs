// ci: web-runner order=352 runner=bun chrome
// This device's copies of the student's pod backup keys (repo-keys.ts; plans/pod-e2e-backup.md B2), in headless Chromium
// with real WebCrypto and IndexedDB: the module bundled by Bun and served on loopback (a secure context).
//   CHROME=google-chrome bun web/workspace/test-repo-keys.mjs
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };

const built = await Bun.build({ entrypoints: [join(here, "repo-keys.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error("repo-keys.ts didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = `<!doctype html><script type="module">import * as m from "/repo-keys.js"; window.rk = m; window.ready = true;</script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => new URL(r.url).pathname === "/repo-keys.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(html, { headers: { "content-type": "text/html" } }) });
const site = `http://127.0.0.1:${server.port}`;

const F1 = "a".repeat(25) + "a", F2 = "b".repeat(25) + "e";
const FP = (c) => c.repeat(42) + "A";
// (repo ids are rustic's: 64 lowercase hex, as the chain's repo op takes them)
const REPO = { repoA: "a".repeat(64), repoB: "b".repeat(64), repoEvil: "e".repeat(64), r: "c".repeat(64) };
const bind = (repo, fp) => JSON.stringify({ repo_id: REPO[repo], key_fp: FP(fp) });
const key = (n) => `Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + ${n}) & 255)`;
const B = await browser();
const settle = async (P, before) => { for (const t = Date.now(); P.loads === before && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50)); await P.until(`window.ready === true`, 10000); };
const go = async (P, url) => { const n = P.loads; await P.send("Page.navigate", { url }); await settle(P, n); };
const reload = async (P) => { const n = P.loads; await P.send("Page.reload", {}); await settle(P, n); };
const page = async () => { const P = await B.tab(); await go(P, site + "/"); return P; };
const err = (P, expr) => P.ev(`(async () => { try { await (${expr}); return null; } catch (e) { return String(e?.message ?? e); } })()`);
try {
  {
    const P = await page();
    const names = await P.ev(`Object.keys(rk).sort().join()`);
    ok(names === "forgetRepoKeys,repoBinding,repoKey,storeRepoKey", "R-1: the module is storage only: store, read, binding, forget (no export of the wrapping key)", names);
    ok((await P.ev(`rk.repoKey("${F1}", "proj1", "m1")`)) === null, "R-1: nothing held for a machine before a store");
    ok((await P.ev(`rk.storeRepoKey("${F1}", "proj1", "m1", ${bind("repoA", "a")}, ${key(1)})`)) === "stored", "R-2: a key is stored for (fleet, project, machine)");
    const got = await P.ev(`rk.repoKey("${F1}", "proj1", "m1").then((k) => ({ repo_id: k.repo_id, key_fp: k.key_fp, key: [...k.key] }))`);
    const want = await P.ev(`[...${key(1)}]`);
    ok(got.repo_id === REPO.repoA && got.key_fp === FP("a") && JSON.stringify(got.key) === JSON.stringify(want), "R-2: it reads back: the key and its binding", got);
    await reload(P);
    ok((await P.ev(`rk.repoBinding("${F1}", "proj1", "m1").then((b) => b?.repo_id)`)) === REPO.repoA, "R-2: it survives a reload (this origin's IndexedDB)");
    ok((await P.ev(`rk.repoKey("${F1}", "proj1", "m2")`)) === null && (await P.ev(`rk.repoKey("${F2}", "proj1", "m1")`)) === null, "R-2: keys are per machine and per fleet");
  }
  {
    // (B2: a stored key is never replaced)
    const P = await page();
    ok((await P.ev(`rk.storeRepoKey("${F1}", "proj1", "m1", ${bind("repoA", "a")}, ${key(1)})`)) === "same", "R-3: the same key and binding again: same, nothing changes");
    ok((await err(P, `rk.storeRepoKey("${F1}", "proj1", "m1", ${bind("repoA", "a")}, ${key(2)})`)) === "different", "R-3: another key for the machine is refused, never replacing the stored one");
    ok((await err(P, `rk.storeRepoKey("${F1}", "proj1", "m1", ${bind("repoB", "a")}, ${key(1)})`)) === "different", "R-3: the same key under another repo id is refused");
    ok((await err(P, `rk.storeRepoKey("${F1}", "proj1", "m1", ${bind("repoA", "b")}, ${key(1)})`)) === "different", "R-3: the same key under another key_fp is refused");
    const still = await P.ev(`rk.repoKey("${F1}", "proj1", "m1").then((k) => [...k.key])`);
    ok(JSON.stringify(still) === JSON.stringify(await P.ev(`[...${key(1)}]`)), "R-3: after the refusals the first key is still the one held");
  }
  {
    // (the stored form: ciphertext under a non-extractable wrapping key, bound to its binding)
    const P = await page();
    const stored = await P.ev(`new Promise((done) => { const r = indexedDB.open("sagebrush-repo-keys-v1"); r.onsuccess = () => { const tx = r.result.transaction(["wrap", "keys"]); const w = tx.objectStore("wrap").get("${F1}"); const k = tx.objectStore("keys").get("${F1}/proj1/m1"); tx.oncomplete = async () => { let exported; try { await crypto.subtle.exportKey("raw", w.result.key); exported = "exported"; } catch (e) { exported = e.name; } done({ extractable: w.result.key.extractable, alg: w.result.key.algorithm.name, exported, fields: Object.keys(k.result).sort().join(), ctLen: k.result.ct.length, wrapId: w.result.id === k.result.wrap }); }; }; })`);
    ok(stored.extractable === false && stored.alg === "AES-GCM" && stored.exported === "InvalidAccessError", "R-4: the wrapping key is a non-extractable AES-GCM key; exporting it fails", stored);
    ok(stored.fields === "ct,iv,key_fp,repo_id,stored,wrap" && stored.ctLen === 48 && stored.wrapId, "R-4: the record holds ciphertext (32 bytes and the tag), never the key, and names its wrapping key's id", stored);
    const plain = await P.ev(`new Promise((done) => { const r = indexedDB.open("sagebrush-repo-keys-v1"); r.onsuccess = () => { const g = r.result.transaction("keys").objectStore("keys").get("${F1}/proj1/m1"); g.onsuccess = () => { const ct = g.result.ct, k = ${key(1)}; done([...Array(ct.length - k.length + 1).keys()].some((i) => k.every((x, j) => ct[i + j] === x))); }; }; })`);
    ok(plain === false, "R-4: the key's bytes appear nowhere in the stored ciphertext");
    // (a record whose binding was changed in storage doesn't open: never released under another binding)
    await P.ev(`new Promise((done) => { const r = indexedDB.open("sagebrush-repo-keys-v1"); r.onsuccess = () => { const tx = r.result.transaction("keys", "readwrite"); const s = tx.objectStore("keys"); const g = s.get("${F1}/proj1/m1"); g.onsuccess = () => { s.put({ ...g.result, repo_id: "${REPO.repoEvil}" }, "${F1}/proj1/m1"); }; tx.oncomplete = () => done(true); }; })`);
    ok(/doesn't open under its binding/.test((await err(P, `rk.repoKey("${F1}", "proj1", "m1")`)) ?? ""), "R-5: a record whose repo_id was changed in storage doesn't decrypt: an error, never the key");
  }
  {
    const P = await page();
    ok((await err(P, `rk.storeRepoKey("${F1}", "a/b", "m1", ${bind("r", "a")}, ${key(1)})`)) === "not a project id" && (await err(P, `rk.storeRepoKey("${F1}", "p", "m\\n1", ${bind("r", "a")}, ${key(1)})`)) === "not a machine id", "R-6: project and machine ids are the core's REPO_ID_PART (no / or newline to make two slots alike)");
    ok((await err(P, `rk.storeRepoKey("${F1}", "p", "m", ${bind("r", "a")}, new Uint8Array(31))`)) === "a repo key is 32 bytes", "R-6: a key is 32 bytes");
    ok((await err(P, `rk.storeRepoKey("${F1}", "p", "m", { repo_id: "repoA", key_fp: "${FP("a")}" }, ${key(1)})`)) === "not a repo binding", "R-6: a repo id is rustic's 64 lowercase hex, as the chain takes it");
    await P.ev(`rk.storeRepoKey("${F2}", "p", "m", ${bind("r", "a")}, ${key(3)})`);
    await P.ev(`rk.forgetRepoKeys("${F1}")`);
    ok((await P.ev(`rk.repoBinding("${F1}", "proj1", "m1")`)) === null && (await P.ev(`rk.repoBinding("${F2}", "p", "m").then((b) => b?.repo_id)`)) === REPO.r, "R-7: forgetting a fleet's keys removes its keys only");
  }
  {
    // (R-8: two identical stores at once: one stored, one same, never "different" for the same key and binding)
    const P = await page();
    const r = await P.ev(`Promise.all([0, 1].map(() => rk.storeRepoKey("${F1}", "race", "m1", ${bind("repoA", "a")}, ${key(5)}).catch((e) => e.message))).then((x) => x.sort())`);
    ok(JSON.stringify(r) === '["same","stored"]', "R-8: two identical stores at once: one stored, one same", r);
    const r2 = await P.ev(`Promise.all([${key(6)}, ${key(7)}].map((k) => rk.storeRepoKey("${F1}", "race2", "m1", ${bind("repoA", "a")}, k).catch((e) => e.message))).then((x) => x.sort())`);
    ok(JSON.stringify(r2) === '["different","stored"]', "R-8: two different keys at once: one stored, the other refused", r2);
  }
  {
    // (R-9: a fleet reset between a store's encryption and its write: the store is refused, nothing unreadable is kept,
    //  and storing again works; the pause is made by gating WebCrypto's encrypt)
    const P = await page();
    const r = await P.ev(`(async () => {
      const orig = crypto.subtle.encrypt.bind(crypto.subtle); let open; const gate = new Promise((g) => { open = g; });
      let entered; const inEncrypt = new Promise((e) => { entered = e; });
      crypto.subtle.encrypt = async (...a) => { entered(); await gate; return orig(...a); };
      const store = rk.storeRepoKey("${F1}", "reset", "m1", ${bind("repoA", "a")}, ${key(8)}).then(() => "stored", (e) => e.message);
      await inEncrypt; await rk.forgetRepoKeys("${F1}"); open();
      const out = await store; crypto.subtle.encrypt = orig;
      const after = await rk.repoBinding("${F1}", "reset", "m1");
      const again = await rk.storeRepoKey("${F1}", "reset", "m1", ${bind("repoA", "a")}, ${key(8)}).catch((e) => e.message);
      const read = await rk.repoKey("${F1}", "reset", "m1").then((k) => k && k.repo_id, (e) => e.message);
      return { out, after, again, read };
    })()`);
    ok(/reset meanwhile/.test(r.out) && r.after === null && r.again === "stored" && r.read === REPO.repoA, "R-9: a reset during a store refuses it, leaves the slot empty, and a store after works and reads back", r);
  }
  {
    // (R-10: a store paused after encrypting; meanwhile a reset and a fresh store of the same key (another tab); then the
    //  first resumes: it reports the reset (never "same" for a slot another store refilled), and the fresh key stays)
    const P = await page();
    const r = await P.ev(`(async () => {
      const orig = crypto.subtle.encrypt.bind(crypto.subtle); let open; const gate = new Promise((g) => { open = g; });
      let entered; const encrypted = new Promise((e) => { entered = e; }); let first = true;
      crypto.subtle.encrypt = async (...a) => { const out = await orig(...a); if (first) { first = false; entered(); await gate; } return out; };
      const slow = rk.storeRepoKey("${F1}", "refill", "m1", ${bind("repoA", "a")}, ${key(9)}).then((x) => x, (e) => e.message);
      await encrypted;
      await rk.forgetRepoKeys("${F1}");
      const fresh = await rk.storeRepoKey("${F1}", "refill", "m1", ${bind("repoA", "a")}, ${key(9)}).catch((e) => e.message);
      open(); const out = await slow; crypto.subtle.encrypt = orig;
      const read = await rk.repoKey("${F1}", "refill", "m1").then((k) => k && k.repo_id, (e) => e.message);
      return { out, fresh, read };
    })()`);
    ok(/reset meanwhile/.test(r.out) && r.fresh === "stored" && r.read === REPO.repoA, "R-10: a store a reset overtook reports the reset even when another store refilled the slot; the fresh key stays readable", r);
  }
  {
    // (R-11: two identical stores, the slower one's final transaction followed at once by a queued reset, before its
    //  re-read: it reports the reset, never a false "different"; the slot ends empty, and a store after works)
    const P = await page();
    const r = await P.ev(`(async () => {
      const orig = crypto.subtle.encrypt.bind(crypto.subtle); let open; const gate = new Promise((g) => { open = g; });
      let entered; const paused = new Promise((e) => { entered = e; });
      crypto.subtle.encrypt = async (...a) => { entered(); await gate; return orig(...a); };
      const slow = rk.storeRepoKey("${F1}", "between", "m1", ${bind("repoA", "a")}, ${key(10)}).then((x) => x, (e) => e.message);
      await paused; crypto.subtle.encrypt = orig;
      const fast = await rk.storeRepoKey("${F1}", "between", "m1", ${bind("repoA", "a")}, ${key(10)});
      // (the next readwrite wrap+keys transaction is the slow store's final one: a reset is queued right behind it)
      const tx = IDBDatabase.prototype.transaction; let armed = true, forgot;
      IDBDatabase.prototype.transaction = function (stores, mode) {
        const t = tx.call(this, stores, mode);
        if (armed && mode === "readwrite" && Array.isArray(stores) && stores.includes("wrap") && stores.includes("keys")) { armed = false; forgot = rk.forgetRepoKeys("${F1}"); }
        return t;
      };
      open(); const out = await slow; await forgot; IDBDatabase.prototype.transaction = tx;
      const after = await rk.repoBinding("${F1}", "between", "m1");
      const again = await rk.storeRepoKey("${F1}", "between", "m1", ${bind("repoA", "a")}, ${key(10)}).catch((e) => e.message);
      return { fast, out, after, again };
    })()`);
    ok(r.fast === "stored" && /reset meanwhile/.test(r.out) && r.after === null && r.again === "stored", "R-11: a reset between the final transaction and the re-read is reported as the reset, not \"different\"; a store after works", r);
  }
  for (const [name, refill] of [["matching", 12], ["different", 13]]) {
    // (R-12: the slower of two stores finds the slot taken in its final transaction and is paused just after (in the
    //  decrypt of what it found); a reset and a refill come in between; it reports the reset, never an answer read off
    //  the refill: "same" for a refill of its own bytes, "different" for another's; the refill stays)
    const P = await page();
    const r = await P.ev(`(async () => {
      const enc = crypto.subtle.encrypt.bind(crypto.subtle), dec = crypto.subtle.decrypt.bind(crypto.subtle);
      let openE; const gateE = new Promise((g) => { openE = g; }); let inE; const pausedE = new Promise((e) => { inE = e; });
      crypto.subtle.encrypt = async (...a) => { inE(); await gateE; return enc(...a); };
      const slow = rk.storeRepoKey("${F1}", "${name}", "m1", ${bind("repoA", "a")}, ${key(12)}).then((x) => x, (e) => e.message);
      await pausedE; crypto.subtle.encrypt = enc;
      const fast = await rk.storeRepoKey("${F1}", "${name}", "m1", ${bind("repoA", "a")}, ${key(11)});
      let openD; const gateD = new Promise((g) => { openD = g; }); let inD; const pausedD = new Promise((e) => { inD = e; });
      crypto.subtle.decrypt = async (...a) => { crypto.subtle.decrypt = dec; inD(); await gateD; return dec(...a); };
      openE(); await pausedD;
      await rk.forgetRepoKeys("${F1}");
      const fresh = await rk.storeRepoKey("${F1}", "${name}", "m1", ${bind("repoA", "a")}, ${key(refill)}).catch((e) => e.message);
      openD(); const out = await slow;
      const read = await rk.repoKey("${F1}", "${name}", "m1").then((k) => k && [...k.key].join(), (e) => e.message);
      return { fast, out, fresh, read: read === [...${key(refill)}].join() };
    })()`);
    ok(r.fast === "stored" && /reset meanwhile/.test(r.out) && r.fresh === "stored" && r.read === true, `R-12 (${name} refill): a reset and refill after the final transaction is the reset, never an answer read off the refill; the refill stays readable`, r);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  server.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
