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
    const stored = await P.ev(`new Promise((done) => { const r = indexedDB.open("sagebrush-repo-keys-v1"); r.onsuccess = () => { const tx = r.result.transaction(["wrap", "keys"]); const w = tx.objectStore("wrap").get("${F1}"); const k = tx.objectStore("keys").get("${F1}/proj1/m1"); tx.oncomplete = async () => { let exported; try { await crypto.subtle.exportKey("raw", w.result); exported = "exported"; } catch (e) { exported = e.name; } done({ extractable: w.result.extractable, alg: w.result.algorithm.name, exported, fields: Object.keys(k.result).sort().join(), ctLen: k.result.ct.length }); }; }; })`);
    ok(stored.extractable === false && stored.alg === "AES-GCM" && stored.exported === "InvalidAccessError", "R-4: the wrapping key is a non-extractable AES-GCM key; exporting it fails", stored);
    ok(stored.fields === "ct,iv,key_fp,repo_id,stored" && stored.ctLen === 48, "R-4: the record holds ciphertext (32 bytes and the tag), never the key", stored);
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
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  server.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
