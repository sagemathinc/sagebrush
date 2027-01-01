// ci: web-runner order=361 runner=bun chrome
// The page's lasting record of the volume keys it has seen (e2e/volume-seen.ts; the Cloud drive's interfaces, §7), in
// headless Chromium with its real IndexedDB, and with the real opening of a volume's key (e2e/volume-wrap.ts, the
// shared vector): kept over a reload and in every tab, the first of two at once, never replaced; and a store that
// can't be read opens nothing.
//   CHROME=google-chrome bun web/workspace/test-volume-seen.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 600) : "")); if (!c) failures++; };

const dir = mkdtempSync(join(tmpdir(), "sb-volume-seen-"));
writeFileSync(join(dir, "entry.ts"), [`export { firstSeen } from ${J(join(here, "e2e/volume-seen.ts"))};`, `export { openVolumeKey } from ${J(join(here, "e2e/volume-wrap.ts"))};`, `export { deriveEpochKeys } from ${J(join(here, "e2e/keys.ts"))};`, `export { b64 } from ${J(join(here, "e2e/core/sealed-prims.mjs"))};`].join("\n"));
const built = await Bun.build({ entrypoints: [join(dir, "entry.ts")], target: "browser", format: "esm" });
rmSync(dir, { recursive: true, force: true });
if (!built.success) throw new Error("the page's module didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();

const V = JSON.parse(readFileSync(join(here, "e2e/vectors/volume-key.json"), "utf8")), c = V.cases[0];
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
const un = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16)), c = ${J(c)};
window.said = async (f) => { try { return await f(); } catch (e) { return "refused: " + (e.why ?? e.message); } };
// (the vector's row opened as the page does; "other": the same volume, answered with another commitment)
window.openIt = (other) => said(async () => {
  const row = { key_gen: c.keyGen, recipient_kind: "account-epoch", recipient_id: String(c.epoch), alg: 1, commitment: other ?? c.commitment, sealed: b64(un(c.sealed)) };
  const mk = await openVolumeKey({ keys: await deriveEpochKeys(un(c.epochSecret), c.account, c.epoch), currentEpoch: c.epoch, vid: c.vid, rows: [row], seen: firstSeen(c.account) });
  return [...mk].map((x) => x.toString(16).padStart(2, "0")).join("") === c.mk ? "opened" : "another key";
});
window.ready = true;</script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => new URL(r.url).pathname === "/s.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(html, { headers: { "content-type": "text/html" } }) });

const B = await browser();
try {
  const go = async (P) => {
    const n = P.loads;
    await P.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
    for (const t = Date.now(); P.loads === n && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50));
    await P.until(`window.ready === true`, 10000);
    return P;
  };
  const P = await go(await B.tab()), Q = await go(await B.tab());
  const A1 = "a".repeat(26), A2 = "b".repeat(26), vid = (n) => "v".repeat(24) + "abcdefghijklmnopqrstuvwxyz"[n] + "a", C = (x) => x.repeat(42) + "A";
  const get = (T, a, v) => T.ev(`said(() => firstSeen(${J(a)}).get(${J(v)}))`), keep = (T, a, v, x) => T.ev(`said(() => firstSeen(${J(a)}).keep(${J(v)}, ${J(x)}))`);

  // ---- kept, and never replaced
  ok(await get(P, A1, vid(0)) === null, "a volume never seen: null");
  ok(await keep(P, A1, vid(0), C("x")) === C("x") && await get(P, A1, vid(0)) === C("x"), "the first commitment is kept");
  ok(await keep(P, A1, vid(0), C("y")) === C("x") && await get(P, A1, vid(0)) === C("x"), "another one: answered with the first, which stays");
  ok(await get(Q, A1, vid(0)) === C("x") && await keep(Q, A1, vid(0), C("y")) === C("x"), "another tab has it too");
  ok(await get(P, A2, vid(0)) === null && await get(P, A1, vid(1)) === null, "for that account and volume only");
  await go(P);
  ok(await get(P, A1, vid(0)) === C("x"), "and after a reload");
  // (two tabs at once, many times: one wins, and both are told which)
  const many = (T, x) => T.ev(`Promise.all(${J(Array.from({ length: 24 }, (_, i) => vid(i + 2)))}.map((v) => firstSeen(${J(A1)}).keep(v, ${J(C(x))})))`);
  const [p, q] = await Promise.all([many(P, "p"), many(Q, "q")]);
  ok(J(p) === J(q) && p.every((x) => x === C("p") || x === C("q")), "two tabs at once agree on each volume's first", [p, q]);

  ok(J(await P.ev(`Promise.all(${J(Array.from({ length: 24 }, (_, i) => vid(i + 2)))}.map((v) => firstSeen(${J(A1)}).get(v)))`)) === J(p), "and it is the one stored");
  const race = await P.ev(`Promise.all([${J(C("p"))}, ${J(C("q"))}].map((x) => firstSeen(${J(A2)}).keep(${J(vid(2))}, x)))`);
  ok(race[0] === C("p") && race[1] === C("p") && await get(P, A2, vid(2)) === C("p"), "two at once in one tab: the first for both, and stored", race);

  // ---- what isn't a volume, an account or a commitment
  for (const [a, v, x, what] of [["", vid(0), C("x"), "no account"], [A1 + "/", vid(0), C("x"), "an account with a slash"], [A1, "short", C("x"), "a short volume id"], [A1, vid(1), "", "an empty commitment"], [A1, vid(1), C("x") + "=", "a padded one"], [A1, vid(1), null, "null"]])
    ok(String(await keep(P, a, v, x)).startsWith("refused"), what + ": refused");
  ok(await P.ev(`said(() => firstSeen(${J(A1)}).keep(${J(vid(1))}, undefined))`) === "refused: not a commitment" && await get(P, A1, vid(1)) === null, "undefined: refused; and none of them was kept");

  // ---- with the real key: opened once, then no other for that volume, from any tab or later visit
  ok(await P.ev(`openIt()`) === "opened" && await get(P, c.account, c.vid) === c.commitment, "a volume's key opens, and its commitment is kept");
  await go(P);
  ok(await P.ev(`openIt(${J(C("z"))})`) === "refused: other_commitment" && await Q.ev(`openIt(${J(C("z"))})`) === "refused: other_commitment", "after a reload, and in another tab, another commitment is refused");
  ok(await P.ev(`openIt()`) === "opened", "the first still opens");

  // ---- replaced by the one who says what is there, and by nobody else
  { const put = (T, was, x, n) => T.ev(`said(() => firstSeen(${J(A1)}).replace(${J(vid(0))}, ${J(was)}, ${J(x)}, ${n}))`), at = (n) => P.ev(`firstSeen(${J(A1)}).get(${J(vid(0))}, ${n})`);
    await P.ev(`firstSeen(${J(A1)}).keep(${J(vid(0))}, ${J(C("k"))}, 2)`);
    ok(await at(2) === C("k") && await at(1) === C("x"), "a second key's commitment is kept beside the first's");
    ok(String(await put(P, C("z"), C("y"), 2)).startsWith("refused") && await at(2) === C("k"), "one that isn't there can't be replaced");
    ok(!String(await put(P, C("k"), C("y"), 2)).startsWith("refused") && await at(2) === C("y") && await at(1) === C("x"), "the one that is there can, and only that number's");
    ok(!String(await put(Q, C("k"), C("y"), 2)).startsWith("refused") && await at(2) === C("y"), "the same again, from another tab: nothing more"); }

  // ---- a record that can't be read: nothing opens
  const idb = (T, body) => T.ev(`new Promise((ok, no) => { const r = indexedDB.open("sagebrush-volume-seen-v1"); r.onsuccess = () => { const tx = r.result.transaction("commitments", "readwrite"); (${body})(tx.objectStore("commitments")); tx.oncomplete = () => { r.result.close(); ok(true); }; tx.onabort = () => no(tx.error); }; r.onerror = () => no(r.error); })`);
  await idb(P, `(s) => s.put({ not: "a commitment" }, ${J(c.account + "/" + c.vid)})`);
  ok(String(await P.ev(`openIt()`)).startsWith("refused: This browser's record"), "a damaged record: refused, not taken for a volume never seen");
  ok(String(await keep(P, c.account, c.vid, c.commitment)).startsWith("refused"), "nor replaced");
  // (a record there that holds nothing: get() answers as if there were none)
  const there = () => P.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-volume-seen-v1"); r.onsuccess = () => { const q = r.result.transaction("commitments").objectStore("commitments").openCursor(IDBKeyRange.only(${J(c.account + "/" + c.vid)})); q.onsuccess = () => { r.result.close(); ok(q.result ? typeof q.result.value : "none"); }; }; })`);
  await idb(P, `(s) => s.put(undefined, ${J(c.account + "/" + c.vid)})`);
  ok(await there() === "undefined", "(a record of undefined)");
  ok(String(await P.ev(`said(() => firstSeen(${J(c.account)}).get(${J(c.vid)}))`)).startsWith("refused: This browser's record"), "is not read as never seen");
  ok(String(await P.ev(`openIt()`)).startsWith("refused: This browser's record"), "nothing opens");
  ok(String(await keep(P, c.account, c.vid, c.commitment)).startsWith("refused: This browser's record") && await there() === "undefined", "nor is it replaced");
  await idb(P, `(s) => s.delete(${J(c.account + "/" + c.vid)})`);
  ok(await P.ev(`(async () => { const real = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (s, m, o) { if (m === "readwrite") throw new Error("the disk is full"); return real.call(this, s, m, o); }; try { return await openIt(); } finally { IDBDatabase.prototype.transaction = real; } })()`) === "refused: the disk is full", "a record that can't be written: the key isn't handed out");
  ok(await P.ev(`openIt()`) === "opened", "and opens once it can");
  // (the database deleted from outside, or closed by the browser: opened afresh, not stuck)
  ok(await Q.ev(`new Promise((ok) => { const r = indexedDB.deleteDatabase("sagebrush-volume-seen-v1"); r.onsuccess = () => ok(true); r.onerror = () => ok(false); })`) === true, "(site data cleared: no tab holds it open)");
  ok(await P.ev(`openIt()`) === "opened" && await get(Q, c.account, c.vid) === c.commitment, "every tab goes on with a new record");
  // (storage blocked, by a throw or by an error, and then allowed again: no reload needed)
  for (const [how, block] of [["open throws", `() => { throw new Error("storage is blocked"); }`], ["open fails", `() => { const r = {}; setTimeout(() => { r.error = new Error("storage is blocked"); r.onerror(); }); return r; }`]]) {
    await go(P);
    ok(await P.ev(`(async () => { const real = IDBFactory.prototype.open; IDBFactory.prototype.open = ${block}; try { return await openIt(); } finally { IDBFactory.prototype.open = real; } })()`) === "refused: storage is blocked", how + ": no key opens");
    ok(await P.ev(`openIt()`) === "opened", "and opens once storage is allowed");
  }
} finally {
  await B.close();
  server.stop(true);
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: the page's record of volume keys, ${count} checks`);
process.exit(failures ? 1 : 0);
