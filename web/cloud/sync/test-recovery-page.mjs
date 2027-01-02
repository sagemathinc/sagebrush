// ci: web-sync.13 order=43 chrome
// The account's recovery and its unfinished changes (web/workspace/e2e/device-keys.ts, recovery-code.ts, volume-keys.ts),
// in headless Chromium with real WebCrypto and IndexedDB (each browser is an origin of its own), against the sync server
// in Miniflare:
//   - recovery with the code: a new browser and a new epoch, the drive opened first; the code goes on working, however often it's
//     used and wherever that is cut short, until the person makes another; one that isn't it is refused, and nothing changes;
//   - a recovery whose entry is stored late: its keys are kept until the chain has it or another in its place, whatever the
//     person does meanwhile, and only one tab does one at a time;
//   - two tabs of one browser: neither deletes the keys the other has just stored, nor takes them for tampered with (every
//     order of their requests is in test-keys-two-tabs.mjs);
//   - a key chain of several pages is read whole;
//   - a new recovery code: whichever step fails, one of the two codes opens what the page says it does, over a reload;
//   - a new recovery code begins the next epoch, once, also where it was replaced by a page that begins none: by whichever of
//     the account's browsers sees it, and only when that one can seal the drive's key for it;
//   - a browser that came in with the recovery code locked out: it and what it let in are removed, and a new code is in use,
//     in one go; stopped anywhere, what isn't done is said, and it goes on from there; the old code, and the browsers locked
//     out, open and save nothing after; and one that stays removes none that was here before it for a week;
//   - a removal brings the drive's key sealed for the next epoch: cut short anywhere, it's done whole or not at all;
//   - one whose drive key couldn't be sealed for the next epoch is unfinished, for every browser, until it is;
//   - a removal opens the hosts' saved copies it never met first. Where one doesn't open just now, or the site doesn't say which
//     there are, nothing is changed and that is said; by the person's word it goes ahead without: such a copy is said by itself, My files are whole without it, and a browser paired with its host puts it right;
//   - a removal needs nothing of the site's place for saved folders: it goes through at once where there is none, and brings a
//     folder's key along where there was one;
//   - an account whose key chain this browser has seen isn't begun anew because the server has none;
//   - My files' drive: with no keys here nothing is made; it's claimed as the account's only once its key is stored, however
//     often that fails before, and it is the same one then; one from before the key chain isn't the account's any more;
//   - a browser that was removed knows it from its own copy of the chain, and keeps its place in it.
//   CHROME=google-chrome node web/cloud/sync/test-recovery-page.mjs
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { browser } from "../../agents/a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 700) : "")); if (!c) failures++; };
const acct = (n) => `9b7f0000-00${String(n).padStart(2, "0")}-4e2e-8e2e-e2e2e2e2e2${String(n).padStart(2, "0")}`;
const ACCOUNTS = Array.from({ length: 43 }, (_, i) => acct(i + 1));
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const C = await startCloud({ accounts: ACCOUNTS, cloud: true, drives: true, bindings: { SYNC_E2E: "1", ...R2 } });

const dir = mkdtempSync(join(tmpdir(), "sb-recovery-")), entry = join(dir, "entry.ts"), ws = join(here, "../../workspace");
writeFileSync(entry, [
  `export * as K from ${J(join(ws, "e2e", "device-keys.ts"))};`,
  `export { VolumeKeys, openAll, removeBrowser, sealAgain, unfinished } from ${J(join(ws, "e2e", "volume-keys.ts"))};`,
  `export { HOST_VOLUME_ID } from ${J(join(ws, "e2e", "volume-key.mjs"))};`,
  `export { hostSecret, openHostSecret } from ${J(join(ws, "e2e", "host-secret.ts"))};`,
  `export { copyKeys } from ${J(join(ws, "hostlink", "copy-keys.ts"))};`,
  `export { DriveKeys } from ${J(join(ws, "my-files-keys.ts"))};`,
  `export { CloudClient } from ${J(join(ws, "cloud-client.ts"))};`,
  `export { mockCore } from ${J(join(ws, "cloud-core-mock.ts"))};`,
  `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`,
  `export { accountHash } from ${J(join(here, "../../sync-protocol/protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.why ?? e?.code ?? String(e?.stack ?? e), message: String(e?.message), removed: e?.removed, older: e?.older }; } };
window.hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
window.KEY = new Uint8Array(64).fill(7);
const id = await (await fetch("/account")).text();
window.acct = e2eAccountOf(await accountHash(id));
window.load = (t) => K.DeviceKeys.load(acct, t);
window.chain = async () => (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).entries.map((e) => JSON.parse(e).body.op);
window.opened = async (t) => { const o = await new VolumeKeys(await load(t), t).open(vid); return { mk: hex(o.mk) === hex(KEY), current: o.current }; };
// (every request goes through \`f\`: what it returns is the answer, and what it throws is a request that got lost)
window.via = (f) => async (m, p, b) => (await f(m, p, b)) ?? K.sameOrigin(m, p, b);
// (as a page does that doesn't send the volumes' keys with the entry, so that a removal can be cut short before they are stored)
window.apart = (f = () => {}) => via(async (m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { const x = JSON.parse(b); if (x.volume_keys) x.volume_keys = []; b = JSON.stringify(x); } return (await f(m, p, b)) ?? K.sameOrigin(m, p, b); });
window.names = async () => (await (await load()).devices()).map((d) => d.device.name).sort();
// (without its list of the setups it began, which stays a day: "O:" + account)
window.stores = () => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = async () => { const out = {}; for (const s of r.result.objectStoreNames) out[s] = await new Promise((k) => { const q = r.result.transaction(s).objectStore(s).getAllKeys(); q.onsuccess = () => k(q.result.filter((x) => !String(x).startsWith("O:"))); }); r.result.close(); ok(out); }; });
window.ready = true;</script>`;

const servers = [];
/** A browser signed in as \`account\`: an origin of its own, so its IndexedDB is too. */
async function site(account) {
  const cookie = await C.signIn(account);
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), chunks = [];
    if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    if (u.pathname === "/account") return res.writeHead(200).end(account);
    if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
    for await (const c of req) chunks.push(c);
    const r = await C.fetchAt(C.url, u.pathname + u.search, { method: req.method, headers: { cookie, origin: C.url, ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith("x-") || k === "authorization")), ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks).toString() } : {}) });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
const volumes = await C.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
let made = 0;
async function volume(account) {
  const at = "abcdefghijklmnopqrstuvwxyz234567", n = made++, vid = at[n % 32].repeat(25) + at[(n + (n >> 5)) % 32], owner = createHash("sha256").update("sagebrush-account\n" + account).digest("hex");
  const r = await volumes.get(volumes.idFromName("vol:" + vid)).create({ vid, owner, device: "one", sealed_meta: "", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
  if (r.ok?.generation !== 0) throw new Error("no volume: " + J(r));
  return vid;
}

const B = await browser();
const open = async (url, vid) => {
  const P = await B.tab();
  const go = async () => { await P.send("Page.navigate", { url: "about:blank" }); await P.send("Page.navigate", { url }); await P.until(`window.ready === true`, 15000); await P.ev(`window.vid = ${J(vid)}`); };
  await go();
  return { run: (body) => P.ev(`code(async () => { ${body} })`), reload: go };
};
/** A browser's enrollment carried through, by one the account has. */
const enroll = async (had, fresh, name) => {
  const s = await fresh.run(`window.en = await K.DeviceKeys.enroll(${J(name)}, acct); return en.session`);
  await had.run(`window.ap = await (await load()).approveEnrollment(${J(s.ok)}, { pollMs: 50 }); return 1`);
  const there = await fresh.run(`return en.code({ pollMs: 50 })`), at = await had.run(`return ap.code({ pollMs: 50 })`);
  if (there.ok !== at.ok) throw new Error("the digits differ: " + J([there, at]));
  await had.run(`await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
  await fresh.run(`en.confirmCode(${J(there.ok)}); await en.approved({ pollMs: 50 }); await en.finish({ pollMs: 50 }); return 1`);
  const r = await had.run(`return (await added).device`);
  if (!r.ok) throw new Error("not added: " + J(r));
  return r.ok;
};
const begin = (b, name = "one") => b.run(`const m = await K.DeviceKeys.create(${J(name)}, acct); await m.confirm(); await new VolumeKeys(m.keys).store(vid, KEY); return m.recoveryCode`);

try {
  let r;
  // ---- recovery
  {
    const A = acct(1), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    const code = (await begin(one)).ok;
    ok(typeof code === "string" && code.length > 20, "(an account with a drive, and its recovery code)", code);
    const recover = (typed, before = "(r) => openAll(r)", t = "K.sameOrigin") => `const r = await K.DeviceKeys.recover(${J(typed)}, "two", acct, ${before}, ${t}); return { in: true, saved: r.recoverySaved }`;
    const swapped = code.replace(/[a-z0-9]/i, (c) => (c === "7" ? "6" : "7"));
    const other = (await one.run(`return (await K.DeviceKeys.load(acct)).recoveryCode().begin()`)).ok;
    const wrong = [];
    for (const c of [other, swapped, "nonsense", ""]) wrong.push(await two.run(recover(c)));
    ok(wrong.every((x) => x.code === "recovery_failed") && new Set(wrong.map((x) => x.message)).size === 1, "a code of another form, or that isn't this account's: one refusal, the same for all", wrong);
    r = await two.run(`return { chain: await chain(), stores: await stores() }`);
    ok(J(r.ok?.chain) === J(["genesis"]) && r.ok.stores.devices.length === 0, "and nothing changed, there or here", r);
    r = await two.run(recover(code, `async () => { throw Object.assign(new Error("the drive"), { code: "drive" }); }`));
    ok(r.code === "drive" && J((await two.run(`return chain()`)).ok) === J(["genesis"]), "a drive that doesn't open: the recovery stops before anything changes", r);
    r = await two.run(recover(code, undefined, `via((m, p) => m === "POST" && p.endsWith("/e2e/chain") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined)`));
    ok(r.code === "sign_in" && (await two.run(`return stores()`)).ok.devices.length === 0, "a sign-in that isn't recent: said, and no keys are left here", r);
    r = await two.run(recover(code, `async (x) => { window.first = { chain: await chain(), n: (await x.chain()).currentEpoch }; await openAll(x); }`));
    ok(J(r.ok) === J({ in: true, saved: true }), "with the code: this browser is one of the account's, and knows that the person has the code", r);
    r = await two.run(`return { first, chain: await chain(), names: await names() }`);
    ok(J(r.ok?.first) === J({ chain: ["genesis"], n: 0 }) && J(r.ok.chain) === J(["genesis", "recover"]) && J(r.ok.names) === J(["one", "two"]), "the drive was opened first; then one entry, the lost browser still listed", r);
    r = await two.run(`const before = await unfinished(await load()), o = await opened(), s = await sealAgain(await load()); return { before, o, s, after: await unfinished(await load()), now: await opened() }`);
    ok(J(r.ok) === J({ before: [vid], o: { mk: true, current: false }, s: { left: 0 }, after: [], now: { mk: true, current: true } }), "the drive opens, and is sealed for the new epoch", r);
    const three = await open(await site(A), vid);
    r = await three.run(recover(code));
    ok(!!r.ok?.in && J((await three.run(`await sealAgain(await load()); return opened()`)).ok) === J({ mk: true, current: true }), "used again: the same code opens it in another browser", r);
    // (another device changes the chain while the drive is being opened: the recovery is done again on the chain as it is then)
    const late = await open(await site(A), vid);
    const going = late.run(recover(code, `async (x) => { await openAll(x); window.tries = (window.tries ?? 0) + 1; while (tries === 1 && !window.go) await new Promise((r) => setTimeout(r, 50)); }`));
    for (let i = 0; i < 200 && (await late.run(`return window.tries ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50));
    const removed = await three.run(`const k = await load(), d = (await k.devices()).find((x) => x.device.name === "one"); await k.removeDevice(d.device.id); return sealAgain(k)`);
    await late.run(`window.go = true; return 1`);
    r = await going;
    const after = await late.run(`await sealAgain(await load()); return { tries, chain: await chain(), names: await names(), o: await opened() }`);
    ok(J(removed.ok) === J({ left: 0 }) && !!r.ok?.in && after.ok?.tries === 2 && J(after.ok.chain.slice(-2)) === J(["remove", "recover"]) && !after.ok.names.includes("one") && after.ok.o.mk, "a change of the chain meanwhile: done again on it, and the removed device stays removed", { removed, r, after });
    // (what the removed one reads of it: by its name, and whether by one that had been there for a while. The days are the server's, and
    //  those this browser saw the other on)
    const reads = (came, first, left = 0) => one.run(`const DAY = 864e5, now = Date.now(), pins = (f) => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction("pins", "readwrite"), q = f(t.objectStore("pins")); t.oncomplete = () => { r.result.close(); ok(q.result); }; }; });
      const l = (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).entries.map((e) => JSON.parse(e)), at = l.findIndex((e) => e.body.op === "remove"), by = l[at].signer.id, was = await pins((s) => s.get(acct));
      await pins((s) => s.put({ ...was, seen: { ...was.seen, ...(${J(first)} === null ? {} : { [by]: now - ${J(first)} * DAY }) } }, acct));
      try { await load(via(async (m, p, b) => { if (m !== "GET" || !p.includes("/e2e/chain?")) return; const r = await K.sameOrigin(m, p, b); r.json.times = l.map((e, i) => (i === at ? (${J(left)} === null ? null : now - ${J(left)} * DAY) : e.body.device?.id === by ? now - ${J(came)} * DAY : now - 90 * DAY)); return r; })); } finally { await pins((s) => s.put(was, acct)); }`);
    const told = []; for (const a of [[40, 40], [40, 2], [40, null], [20, 20], [40, 40, null], [40, 40, 35]]) told.push(await reads(...a));
    ok(told.every((x) => x.code === "no_device" && x.removed === true) && J(told.map((x) => x.older)) === J([true, false, false, false, false, false]), "the removed browser reads who did it: one that had been there for a while, by the server's day and by its own; one it saw only now, one that came by the code less than 30 days before, or a day that isn't known, isn't that", told);
    r = await one.run(`return new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const q = r.result.transaction("pins").objectStore("pins").get(acct); q.onsuccess = () => { r.result.close(); ok(Object.values(q.result.seen ?? {}).map((t) => Math.abs(Date.now() - t) < 6e5)); }; }; })`);
    ok(r.ok?.length >= 1 && r.ok.every(Boolean), "…and a browser keeps with its place in the chain when it first saw each of them", r);
    // (its answer lost: whether it's there is found out at the next load)
    const four = await open(await site(A), vid);
    r = await four.run(recover(code, undefined, `via(async (m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); window.lost = true; } if (window.lost) throw new Error("lost"); })`));
    ok(r.code === "unconfirmed", "a recovery whose answers are lost: not known", r);
    r = await four.run(`const k = await load(); return { name: k.device.id !== "", saved: k.recoverySaved, o: await opened() }`);
    ok(r.ok?.saved === true && r.ok.o.mk, "it is found at the next load, the code known as the person's, and the drive opens", r);
    // (one that never got there: this browser isn't a device, and wasn't removed either)
    const never = await open(await site(A), vid), last = (await four.run(`await sealAgain(await load()); const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code); return code`)).ok;
    r = await never.run(recover(last, undefined, `via((m, p) => { if (m === "POST" && p.endsWith("/e2e/chain")) window.lost = true; if (window.lost) throw new Error("lost"); })`));
    const gone = await never.run(`return [await load(), await K.DeviceKeys.standing(acct)]`);
    ok(r.code === "unconfirmed" && J(gone.ok) === J([null, "exists"]), "a recovery that never reached the server: no device here, and not said to have been removed", { r, gone });
  }

  // ---- the code is the person's until they make another
  {
    const A = acct(35), vid = await volume(A), one = await open(await site(A), vid), code = (await begin(one)).ok;
    const go = (b, typed, t = "K.sameOrigin", before = "(r) => openAll(r)") => b.run(`try { const k = await K.DeviceKeys.recover(${J(typed)}, "x", acct, ${before}, ${t}); return { in: true, saved: k.recoverySaved }; } catch (e) { return { code: e.code ?? e.why, replaced: e.replaced === undefined ? "no" : e.replaced }; }`).then((x) => x.ok ?? x);
    const fresh = async () => open(await site(A), vid), POST = `m === "POST" && p.endsWith("/e2e/chain")`;
    const looks = async (typed) => go(await fresh(), typed, undefined, `async (r) => { await openAll(r); throw Object.assign(new Error("looked"), { code: "opens" }); }`);
    // (cut short: before the server has it, and after; the drive isn't sealed for the new epoch by then)
    const lost = (sent) => `via(async (m, p, b) => { if (${POST}) { if (${sent}) await K.sameOrigin(m, p, b); window.lost = true; } if (window.lost) throw new Error("lost"); })`;
    r = [await go(await fresh(), code, lost(false)), await looks(code), await go(await fresh(), code, lost(true)), await looks(code), (await one.run(`return chain()`)).ok];
    ok(J([r[0].code, r[1].code, r[2].code, r[3].code, r[4]]) === J(["unconfirmed", "opens", "unconfirmed", "opens", ["genesis", "recover"]]), "a recovery cut short before the server has it, and one after: the code opens everything", r);
    // (used twice in a row, then once more with a browser removed between)
    const two = await fresh(), three = await fresh();
    const first = await go(two, code), snap = (await two.run(`await sealAgain(await load()); const get = async (p) => (await K.sameOrigin("GET", "/api/sync/v1/e2e/" + p)).json; return { chain: await get("chain?from=0"), wrapper: await get("wrapper?kind=recovery&code=stays") }`)).ok;
    r = [first, await two.run(`const k = await load(); await sealAgain(k); const d = (await k.devices()).find((x) => x.device.name === "one"); await k.removeDevice(d.device.id); return sealAgain(k)`), await go(three, code), await three.run(`await sealAgain(await load()); return { o: await opened(), chain: await chain() }`)];
    ok(r[0].in && r[0].saved && r[1].ok?.left === 0 && r[2].in && J(r[3].ok) === J({ o: { mk: true, current: true }, chain: ["genesis", "recover", "recover", "remove", "recover"] }), "used again and again, also after an epoch of another kind: in each time, and the drive opens", r);
    // (what a browser that was in before knows of it)
    r = await two.run(`const k = await load(); await k.chain(true); const was = k.recoverySaved, is = await k.checkCode(${J(code)}); return { was, is, now: k.recoverySaved }`);
    ok(J(r.ok) === J({ was: false, is: "ok", now: true }), "another browser doesn't know whether the code stayed, until it's typed there", r);
    // (who may have the code: what came in with it, and what that let in; "one" and "two" had the same)
    r = await three.run(`const k = await load(), all = await k.devices({ removed: true }), of = (n) => all.filter((x) => x.device.name === n).map((x) => x.device.id); return { one: k.codeKnownTo(of("one")).length, x: k.codeKnownTo(of("x")).length, none: k.codeKnownTo(["nobody"]).length, all: all.map((x) => x.device.name).sort() }`);
    ok(J(r.ok) === J({ one: 0, x: 3, none: 0, all: ["one", "x", "x", "x"] }), "which of the browsers, removed ones too, came in with the code: known here", r);
    const older = `via(async (m, p, b) => { if (m !== "GET" || !p.includes("/e2e/chain")) return; const a = await K.sameOrigin(m, p, b); if (window.whole) return a; const e = a.json.entries.slice(0, -1); return { status: 200, json: { ...a.json, entries: p.endsWith("from=0") ? e : [], head: { ...a.json.head, seq: e.length - 1 } } }; })`;
    r = [await go(await fresh(), code, older), await looks(code)];
    ok(r[0].code === "server" && r[1].code === "opens", "a chain from before the last recovery: nothing is done, and it isn't said that the code is wrong", r);
    // (all of it as it was before a browser was removed, which the server can always give, and it takes the entry: the removed one
    //  is among the others again, with when it was added, so the person is asked about it before anything of theirs is sealed)
    const past = `via(async (m, p, b) => { const was = ${J(snap)}; if (p.includes("/e2e/chain")) return m === "POST" ? { status: 201, json: {} } : { status: 200, json: p.endsWith("from=0") ? was.chain : { ...was.chain, entries: [], times: [] } }; if (p.includes("/e2e/wrapper")) return { status: 200, json: was.wrapper }; })`;
    r = [(await (await fresh()).run(`const k = await K.DeviceKeys.recover(${J(code)}, "x", acct, async () => {}, ${past}); return (await k.devices({ asLoaded: true })).filter((d) => !d.current).map((d) => [d.device.name, d.at !== null])`)), (await three.run(`return chain()`)).ok, await looks(code)];
    ok(J(r[0].ok) === J([["one", true], ["x", true], ["x", true]]) && r[1].length === 5 && r[2].code === "opens", "an older chain with its own keys: a browser removed since is one of the others again, with when it was added; the account stays as it was", r);
    // (a new code, begun here, taken with its answer lost, and used elsewhere before this browser looks again)
    const t0 = Date.now(), made = (await three.run(`return (await load()).recoveryCode().begin()`)).ok, nine = await fresh();
    r = [await three.run(`const c = (await load(${lost(true)})).recoveryCode(); return code(() => c.finish(${J(made)}))`), await looks(code), await go(nine, made), await three.run(`window.lost = false; const c = (await load()).recoveryCode(), s = await c.status(); return { s, dropped: await c.drop(), left: (await stores()).pending.length }`), await looks(code), await looks(made), await looks("nonsense"), await nine.run(`return (await sealAgain(await load())).left`), await looks(made)];
    ok(r[0].ok?.code === "unconfirmed" && r[2].in && J(r[3].ok) === J({ s: null, dropped: "used", left: 0 }), "a new code whose answer was lost, and used elsewhere since: here it's found to have been taken", r);
    ok([r[1], r[4]].every((x) => x.code === "recovery_failed" && Math.abs(x.replaced - t0) < 600_000) && r[1].replaced === r[4].replaced && r[5].code === "older_epoch_unseen" && r[7].ok === 0 && r[8].code === "opens" && J(r[6]) === J({ code: "recovery_failed", replaced: "no" }), "the code from before opens nothing, and it's said since when; the new one opens the drive once it's sealed after it; one that never was the account's isn't said to be replaced", r);
    r = await three.run(`const k = await load(); return [await k.checkCode(${J(code)}), await k.checkCode(${J(made)}), await k.checkCode("nonsense")]`);
    const over = await three.run(`const k = await load(); return k.codeKnownTo((await k.devices({ removed: true })).map((x) => x.device.id)).length`);
    ok(over.ok === 1, "a new code made, and used once: only the browser that came in with that one may have it", over);
    ok(J(r.ok) === J(["old", "ok", "wrong"]), "checked in a browser: the one from before is an older one, and the one in use is right after it was used too", r);
  }

  // ---- a recovery cut short once its entry is stored, and that browser lost: the drive is sealed for an earlier epoch only
  {
    const A = acct(36), vid = await volume(A), one = await open(await site(A), vid), code = (await begin(one)).ok;
    const go = (b, typed, t = "K.sameOrigin", before = "(r) => openAll(r)") => b.run(`try { const k = await K.DeviceKeys.recover(${J(typed)}, "x", acct, ${before}, ${t}); return { in: true, saved: k.recoverySaved }; } catch (e) { return { code: e.code ?? e.why }; }`).then((x) => x.ok ?? x);
    const fresh = async () => open(await site(A), vid);
    const cut = `via(async (m, p, b) => { if (window.lost) throw new Error("lost"); if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); window.lost = true; throw new Error("lost"); } })`;
    const bare = `apart(async (m, p, b) => { if (window.lost) throw new Error("lost"); if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); window.lost = true; throw new Error("lost"); } })`;
    const get = async (b) => (await b.run(`const get = async (p) => (await K.sameOrigin("GET", "/api/sync/v1/e2e/" + p)).json; return { chain: await get("chain?from=0"), wrapper: await get("wrapper?kind=recovery&code=stays"), sealed: (await get("volume-key")).volumes[0].epoch }`)).ok;
    const was = await get(one);
    r = [await go(await fresh(), code, cut)];
    const mid = await get(one);
    r.push(await go(await fresh(), code, cut));
    const two = await fresh(), at = await get(one);
    // (the chain as it was after the first, served to the next one)
    const served = (x) => `via(async (m, p, b) => { const s = ${J(x)}; if (p.includes("/e2e/chain") && m === "GET") return { status: 200, json: p.endsWith("from=0") ? s.chain : { ...s.chain, entries: [], times: [] } }; if (p.includes("/e2e/wrapper")) return { status: 200, json: s.wrapper }; })`;
    const old = await fresh(), o = [await go(old, code, served(mid)), (await old.run(`return !!(await load())`)).ok, (await one.run(`return (await chain()).length`)).ok];
    ok(o[0].in !== true && o[1] === false && o[2] === 3, "an older chain served between two uses: nothing is done on it, and nothing is kept", o);
    r.push(await go(two, code));
    const then = await two.run(`const s = await sealAgain(await load()); return { left: s.left, o: await opened(), chain: await chain() }`), now = await get(one);
    ok(J([r[0].code, r[1].code]) === J(["unconfirmed", "unconfirmed"]) && was.sealed === mid.sealed && mid.sealed === at.sealed && r[2].in && r[2].saved && J(then.ok) === J({ left: 0, o: { mk: true, current: true }, chain: ["genesis", "recover", "recover", "recover"] }) && now.sealed > at.sealed, "two recoveries in a row stored and cut short, both browsers lost: the code opens everything, and it can be written to again", { r, then, sealed: [was.sealed, mid.sealed, at.sealed, now.sealed] });
    // (a removal stored, its answer lost, and nothing more done by the browser that asked for it: the others, one approved since and the
    //  code all open everything)
    {
      const ops = await one.run(`return (await chain()).length`), lostX = await two.run(`const k = await load(${cut}), d = (await k.devices({ asLoaded: true })).find((x) => x.device.name === "x" && !x.current); return code(() => k.removeDevice(d.device.id))`);
      const end = await get(one), epoch = JSON.parse(end.chain.entries.at(-1)).body, late = await open(await site(A), vid);
      const others = await one.run(`await sealAgain(await load(), via((m) => m === "PUT" ? { status: 503, json: {} } : undefined)); return { o: await opened(), todo: await unfinished(await load()) }`);
      await enroll(one, late, "late");
      r = [lostX.ok?.code, epoch.op, end.sealed === epoch.epoch.n, others.ok, (await late.run(`return opened()`)).ok, (await go(await fresh(), code, undefined, `async (r) => { await openAll(r); throw Object.assign(new Error("looked"), { code: "opens" }); }`)).code, end.chain.entries.length - ops.ok];
      ok(J(r) === J(["unconfirmed", "remove", true, { o: { mk: true, current: true }, todo: [] }, { mk: true, current: true }, "opens", 1]), "a removal stored and cut short right after: nothing is left to finish; the others, a new browser and the code open everything", r);
      await two.run(`window.lost = false; return 1`);
    }
    // (…and a browser removed in between, whose drive isn't sealed anew: whoever was removed has the keys of the epoch it's sealed for)
    const gone = await two.run(`const k = await load(${bare}), d = (await k.devices({ asLoaded: true })).find((x) => x.device.name === "one"); return code(() => k.removeDevice(d.device.id))`);
    r = [await go(await fresh(), code), await go(await fresh(), code, cut, "(r) => openAll(r, undefined, true)"), await go(await fresh(), code)];
    const waits = ["older_epoch_unseen", "no_row_for_epoch"];
    ok(waits.includes(r[0].code) && r[1].code === "unconfirmed" && waits.includes(r[2].code), "a browser removed, and nothing sealed anew: the strict rule stays, also after another recovery", { gone, r });
    // (a browser that has opened it finishes that, and the code opens it again)
    await two.reload();
    const done = await two.run(`return sealAgain(await load())`), last = await fresh();
    r = [await go(last, code), await last.run(`await sealAgain(await load()); return opened()`)];
    ok(done.ok?.left === 0 && r[0].in && J(r[1].ok) === J({ mk: true, current: true }), "…until a browser that has opened it finishes that", { done, r });
  }

  // ---- in by the code, a browser removed there before anything was sealed anew, and that browser lost in the middle of it
  for (const [n, brings] of [[37, true], [38, false]]) {
    const A = acct(n), vid = await volume(A), one = await open(await site(A), vid), code = (await begin(one)).ok, two = await open(await site(A), vid);
    const lost = `(async (m, p, b) => { if (window.lost) throw new Error("lost"); if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); window.lost = true; throw new Error("lost"); } })`;
    const came = await two.run(`const k = await K.DeviceKeys.recover(${J(code)}, "two", acct, (r) => openAll(r), K.sameOrigin); return { todo: (await unfinished(k)).length }`);
    const gone = await two.run(`const k = await load(${brings ? "via" : "apart"}${lost}), d = (await k.devices({ asLoaded: true })).find((x) => x.device.name === "one"); return code(() => k.removeDevice(d.device.id))`);
    const three = await open(await site(A), vid), back = await three.run(`const k = await K.DeviceKeys.recover(${J(code)}, "three", acct, (r) => openAll(r), K.sameOrigin); const s = await sealAgain(k); return { left: s.left, o: await opened(), chain: await chain() }`);
    if (brings) ok(came.ok?.todo === 1 && gone.ok?.code === "unconfirmed" && J(back.ok) === J({ left: 0, o: { mk: true, current: true }, chain: ["genesis", "recover", "remove", "recover"] }), "in by the code, the lost browser removed before the drive was sealed anew, and the window closed: the code opens everything again, to write too", { came, gone, back });
    else ok(came.ok?.todo === 1 && gone.ok?.code === "unconfirmed" && (back.why ?? back.code) === "older_epoch_unseen", "(its control) a removal that doesn't bring the drive's key leaves it for looking and copying only", { came, gone, back });
  }

  // ---- which browser made the code in use: known, however it came in
  {
    const A = acct(39), vid = await volume(A), one = await open(await site(A), vid), code = (await begin(one)).ok, x = await open(await site(A), vid), y = await open(await site(A), vid);
    const made = async () => (await one.run(`const k = await load(); await k.chain(true); const all = await k.devices({ removed: true }), id = (n) => all.filter((d) => d.device.name === n).map((d) => d.device.id); window.away = k.codeAway().map((d) => d.name); return Object.fromEntries(["one", "x", "y", "nobody"].map((n) => [n, [k.codeMadeBy(id(n))?.name ?? null, k.codeKnownTo(id(n)).length]]))`)).ok;
    const anew = (b) => b.run(`const c = (await load()).recoveryCode(), n = await c.begin(); await c.finish(n); await sealAgain(await load()); return n`);
    r = [await made()];
    await x.run(`const k = await K.DeviceKeys.recover(${J(code)}, "x", acct, (r) => openAll(r), K.sameOrigin); await sealAgain(k); return 1`);
    r.push(await made());
    const n = await anew(x);
    r.push(await made());
    await enroll(one, y, "y");
    const m = await anew(y);
    r.push(await made());
    await one.run(`const k = await load(), id = (await k.devices()).find((d) => d.device.name === "y").device.id; await k.removeDevice(id); return 1`);
    r.push(await made());
    const no = [null, 0], away = [(await one.run(`return away`)).ok];
    await anew(one);
    await made();
    away.push((await one.run(`return away`)).ok);
    ok(J(away) === J([["y"], []]), "a removed browser that made the code in use is known as one that may have it, until there is a new one", away);
    ok(typeof n.ok === "string" && typeof m.ok === "string" && J(r) === J([
      { one: ["one", 0], x: no, y: no, nobody: no },
      { one: ["one", 0], x: [null, 1], y: no, nobody: no },
      { one: no, x: ["x", 0], y: no, nobody: no },
      { one: no, x: no, y: ["y", 0], nobody: no },
      { one: no, x: no, y: ["y", 0], nobody: no },
    ]), "the browser that made the code in use: the first one, one that came in by the code, one that was let in, and also once it's removed; a recovery changes nothing about it", { r, n, m });
  }

  // ---- a new code cut short before its epoch began, used once in a browser that is lost before it sealed the drive's key anew
  {
    const A = acct(40), vid = await volume(A), one = await open(await site(A), vid);
    await begin(one);
    const made = (await one.run(`return (await load()).recoveryCode().begin()`)).ok;
    const cut = await one.run(`let lost = false; const c = (await load(via(async (m, p, b) => { if (lost) throw new Error("lost"); if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); lost = true; throw new Error("lost"); } }))).recoveryCode(); return code(() => c.finish(${J(made)}))`);
    const two = await open(await site(A), vid), came = await two.run(`const k = await K.DeviceKeys.recover(${J(made)}, "two", acct, (r) => openAll(r), K.sameOrigin); return { todo: (await unfinished(k)).length }`);
    const three = await open(await site(A), vid);
    const no = await three.run(`await K.DeviceKeys.recover(${J(made)}, "three", acct, (r) => openAll(r), K.sameOrigin); return "in"`), kept = (await three.run(`return (await stores()).devices.length`)).ok;
    const look = await three.run(`const k = await K.DeviceKeys.recover(${J(made)}, "three", acct, (r) => openAll(r, undefined, true), K.sameOrigin), v = new VolumeKeys(k); const older = hex((await v.openOlder(vid)).mk) === hex(KEY), s = await sealAgain(k); return { older, write: await code(() => v.open(vid)), left: s.left, why: s.why }`);
    ok(cut.ok?.code === "unconfirmed" && came.ok?.todo === 1 && (no.why ?? no.code) === "older_epoch_unseen" && kept === 0 && look.ok?.older === true && look.ok.write.code === "older_epoch_unseen" && look.ok.left === 1 && look.ok.why === "unseen",
      "a new code cut short, used once, and that browser lost: the code opens the drive to look and copy, and not to write", { cut, came, no, kept, look });
    const done = await one.run(`return (await sealAgain(await load())).left`), whole = await three.run(`return opened()`);
    ok(done.ok === 0 && J(whole.ok) === J({ mk: true, current: true }), "…until a browser that had opened it finishes: then it opens to write too", { done, whole });
  }

  // ---- a recovery whose entry is stored late
  {
    const recover = (typed, t, name = "two") => `const r = await K.DeviceKeys.recover(${J(typed)}, ${J(name)}, acct, (r) => openAll(r), ${t}); window.got = r; return { in: true, unconfirmed: r.recoveryUnconfirmed }`;
    // (as a page left it that made a new code at each recovery: nobody may have seen that one)
    const unseen = `await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction("pending", "readwrite"), c = tx.objectStore("pending").openCursor(); c.onsuccess = () => { if (!c.result) return; const { saved: _, ...v } = c.result.value; if (v.role === "R") c.result.update(v); c.result.continue(); }; tx.oncomplete = () => { r.result.close(); ok(); }; }; });`;
    // (its request kept, and everything after it lost)
    const kept = `via((m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.kept = b; window.lost = true; } if (window.lost) throw new Error("lost"); })`;
    const late = `window.lost = false; const s = (await K.sameOrigin("POST", "/api/sync/v1/e2e/chain", window.kept)).status; window.kept = null;`;
    const tries = `(await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const q = r.result.transaction("pending").objectStore("pending").getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; })).filter((k) => k.startsWith("R:")).length`;
    {
      const A = acct(8), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      r = await two.run(recover(code, kept));
      ok(r.code === "unconfirmed", "(a recovery whose request got no answer)", r);
      r = await two.run(recover(code, `via(async (m, p) => { if (m === "POST" && p.endsWith("/e2e/chain") && window.kept) { ${late} window.lateStatus = s; } })`));
      ok(J(r.ok) === J({ in: true, unconfirmed: false }), "tried again, and the first one stored just before the second: this browser is in with the first", r);
      r = await two.run(`const s = await sealAgain(await load()); return { lateStatus, chain: await chain(), left: s.left, o: await opened(), tries: ${tries} }`);
      ok(J(r.ok) === J({ lateStatus: 201, chain: ["genesis", "recover"], left: 0, o: { mk: true, current: true }, tries: 0 }), "its files open, now and at the next load, and no other try is left here", r);
      const fresh = (await two.run(`const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code); return code`)).ok, three = await open(await site(A), vid);
      r = await three.run(recover(fresh, "K.sameOrigin", "three"));
      ok(!!r.ok?.in, "and a new code from there opens them in another browser", r);
    }
    {
      // (the first stored only after the person went for an approval instead)
      const A = acct(9), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      await two.run(unseen + `return 1`);
      r = await two.run(`const en = await K.DeviceKeys.enroll("two", acct), n = ${tries}; await en.cancel(); ${late} const k = await load(); await sealAgain(k); return { n, s, unconfirmed: k.recoveryUnconfirmed, o: await opened() }`);
      ok(J(r.ok) === J({ n: 1, s: 201, unconfirmed: true, o: { mk: true, current: true } }), "one of a page that made a new code, stored after an approval was begun here: found at the next load, its code said to be one nobody saw", r);
    }
    {
      // (approved while the first is under way: what comes too late is refused, and its keys go)
      const A = acct(10), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      await enroll(one, two, "two");
      r = await two.run(`${late} const k = await load(); return { s, unconfirmed: k.recoveryUnconfirmed, o: await opened(), tries: ${tries} }`);
      ok(J(r.ok) === J({ s: 409, unconfirmed: false, o: { mk: true, current: true }, tries: 0 }), "approved instead: the late one is refused, nothing changes, and its keys go, now that the chain has another entry in its place", r);
      r = await two.run(`await K.forgetKeys(acct, "another"); const kept = !!(await load()); await K.forgetKeys(acct); return [kept, await load()]`);
      ok(J(r.ok) === J([true, null]), "keys forgotten as another device's: this one stays; as this browser's: gone", r);
    }
    {
      // (stored while an approval is under way: the approval begins anew on it)
      const A = acct(11), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); ${late} return s`);
      await one.run(`await sealAgain(await load()); return 1`);
      await one.run(`window.ap = await (await load()).approveEnrollment(${J((await two.run(`return en.session`)).ok)}, { pollMs: 50 }); return 1`);
      const six = (await two.run(`return en.code({ pollMs: 50 })`)).ok;
      await one.run(`await ap.code({ pollMs: 50 }); await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
      r = await two.run(`en.confirmCode(${J(six)}); await en.approved({ pollMs: 50 }); const k = await en.finish({ pollMs: 50 }); return { a: k.recoveryUnconfirmed, b: (await load()).recoveryUnconfirmed, chain: await chain() }`);
      ok(J(r.ok) === J({ a: false, b: false, chain: ["genesis", "recover", "add"] }), "stored while this browser was being approved: in, and the code is the one the person typed", r);
    }
    const another = `const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code); await sealAgain(await load()); return code.length`;
    {
      // (the same, and the code replaced from the other browser before this one is in)
      const A = acct(24), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); ${late} return s`);
      await one.run(`await sealAgain(await load()); window.ap = await (await load()).approveEnrollment(${J((await two.run(`return en.session`)).ok)}, { pollMs: 50 }); return 1`);
      const six = (await two.run(`return en.code({ pollMs: 50 })`)).ok;
      await one.run(`await ap.code({ pollMs: 50 }); await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
      await two.run(`en.confirmCode(${J(six)}); await en.approved({ pollMs: 50 }); return 1`);
      await one.run(`await added; return 1`);
      const n = await one.run(another);
      r = await two.run(`const k = await en.finish({ pollMs: 50 }); return { a: k.recoveryUnconfirmed, b: (await load()).recoveryUnconfirmed, chain: await chain() }`);
      ok(n.ok > 20 && J(r.ok) === J({ a: false, b: false, chain: ["genesis", "recover", "add", "replace-recovery", "epoch"] }), "and with the code replaced since: in, and nothing said of a code that opens nothing any more", { n, r });
    }
    {
      // (stored, its code replaced from the other browser, and only then found here)
      const A = acct(25), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      const s = await two.run(`${late} return s`), n = await one.run(another);
      r = await two.run(`const k = await load(); return { unconfirmed: k.recoveryUnconfirmed, o: await opened(), tries: ${tries} }`);
      ok(s.ok === 201 && n.ok > 20 && J(r.ok) === J({ unconfirmed: false, o: { mk: true, current: true }, tries: 0 }), "a recovery found here once its code was replaced: in, and nothing said of that code", { s, n, r });
    }
    {
      // (stored, and its browser removed from the other one before it was found here)
      const A = acct(26), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      const s = await two.run(`${late} return s`);
      const gone = await one.run(`const k = await load(), d = (await k.devices()).find((x) => x.device.name === "two"); await k.removeDevice(d.device.id); await sealAgain(k); return names()`);
      r = await two.run(`const k = await load(), x = await stores(); return { k, devices: x.devices.length, tries: ${tries} }`);
      ok(s.ok === 201 && J(gone.ok) === J(["one"]) && J(r.ok) === J({ k: null, devices: 0, tries: 0 }), "a recovery whose browser was removed before it was found here: this browser is none of the account's, and its keys go", { s, gone, r });
    }
    {
      // (the same while its answer is on the way, and another tab of this browser has found it)
      const A = acct(27), vid = await volume(A), one = await open(await site(A), vid), url = await site(A), a = await open(url, vid), b = await open(url, vid), code = (await begin(one)).ok;
      const going = a.run(recover(code, `via(async (m, p, x) => { if (m !== "POST" || !p.endsWith("/e2e/chain")) return; const r = await K.sameOrigin(m, p, x); window.at = 1; while (!window.go) await new Promise((k) => setTimeout(k, 20)); return r; })`));
      for (let i = 0; i < 200 && (await a.run(`return window.at ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50));
      await one.run(`const k = await load(), d = (await k.devices()).find((x) => x.device.name === "two"); await k.removeDevice(d.device.id); await sealAgain(k); return 1`);
      const there = await b.run(`return load()`);
      await a.run(`window.go = 1; return 1`);
      r = [await going, await a.run(`return load()`)];
      ok(there.ok === null && r[0].code === "unconfirmed" && r[1].ok === null, "removed while its recovery's answer was on the way: it isn't said to be in, nor to have been here already", { there, r });
      // (its id with another's keys is another's: not said to have been removed)
      await enroll(one, a, "two again");
      const id = (await one.run(`return (await load()).device.id`)).ok;
      r = await a.run(`await new Promise((ok) => { const q = indexedDB.open("sagebrush-e2e-v1"); q.onsuccess = () => { const tx = q.result.transaction("devices", "readwrite"), s = tx.objectStore("devices"), g = s.get(acct); g.onsuccess = () => { s.put({ ...g.result, id: ${J(id)} }, acct); }; tx.oncomplete = () => { q.result.close(); ok(); }; }; }); return load()`);
      ok(r.code === "no_device" && r.removed === false, "a device of this browser's id with other keys: not this one, and it isn't said to have been removed", r);
    }
    {
      // (approved on a recovery of its own that was stored late, and another tab finds that one first)
      const A = acct(28), vid = await volume(A), one = await open(await site(A), vid), url = await site(A), two = await open(url, vid), tab = await open(url, vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); ${late} return s`);
      await one.run(`await sealAgain(await load()); window.ap = await (await load()).approveEnrollment(${J((await two.run(`return en.session`)).ok)}, { pollMs: 50 }); return 1`);
      const six = (await two.run(`return en.code({ pollMs: 50 })`)).ok;
      await one.run(`await ap.code({ pollMs: 50 }); await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
      await two.run(`en.confirmCode(${J(six)}); await en.approved({ pollMs: 50 }); return 1`);
      const added = (await one.run(`return (await added).device`)).ok, found = (await tab.run(`return (await load()).device.id`)).ok;
      r = await two.run(`return (await en.finish({ pollMs: 50 })).device.id`);
      ok(!!found && found !== added && r.ok === found, "approved, and another tab found this browser's own late recovery first: the setup ends with that device", { added, found, r });
    }
    {
      // (two tabs of one browser)
      const A = acct(12), vid = await volume(A), one = await open(await site(A), vid), url = await site(A), a = await open(url, vid), b = await open(url, vid), code = (await begin(one)).ok;
      const going = a.run(recover(code, `via(async (m, p) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.at = 1; while (!window.go) await new Promise((r) => setTimeout(r, 20)); } })`));
      for (let i = 0; i < 200 && (await a.run(`return window.at ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50));
      const second = await b.run(recover(code, "K.sameOrigin"));
      await a.run(`window.go = 1; return 1`);
      const first = await going;
      r = await a.run(`await got.chain(true); const k = await load(); await sealAgain(k); return { same: k.device.id === got.device.id, unconfirmed: k.recoveryUnconfirmed, o: await opened(), chain: await chain() }`);
      ok(second.code === "busy" && !!first.ok?.in && J(r.ok) === J({ same: true, unconfirmed: false, o: { mk: true, current: true }, chain: ["genesis", "recover"] }), "two tabs at once: the second is told that another does it, and the first one's keys and code are good", { first, second, r });
    }
  }

  // ---- two tabs of one browser, one of them reading slowly
  {
    // (the first chain read of this step is answered at once and arrives when the other tab is done)
    const slow = `via(async (m, p, b) => { if (!window.at && p.includes("/e2e/chain")) { const r = await K.sameOrigin(m, p, b); window.at = 1; while (!window.go) await new Promise((k) => setTimeout(k, 20)); return r; } })`;
    const reached = async (b) => { for (let i = 0; i < 200 && (await b.run(`return window.at ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50)); };
    const pinned = `(await stores()).pins.length`;
    const pair = async (n) => { const A = acct(n), vid = await volume(A), one = await open(await site(A), vid), url = await site(A); return { one, a: await open(url, vid), b: await open(url, vid), code: (await begin(one)).ok }; };
    const state = `const k = await load(); await sealAgain(k); return { names: await names(), o: await opened() }`, fine = (r) => r.ok?.o.mk && r.ok.names.includes("two");
    for (const [n, step, says] of [[13, (code) => `await K.DeviceKeys.recover(${J(code)}, "two", acct, (r) => openAll(r), ${slow}); return 1`, "a recovery"], [14, () => `await K.DeviceKeys.enroll("two", acct, ${slow}); return 1`, "another setup"], [15, () => `return (await load(${slow})) !== null`, "a load"]]) {
      const { one, a, b, code } = await pair(n), going = b.run(step(code));
      await reached(b);
      await enroll(one, a, "two");
      await b.run(`window.go = 1; return 1`);
      const said = await going;
      r = [await a.run(state), await b.run(state)];
      ok((n === 15 ? said.ok === true : said.code === "exists") && r.every(fine), `approved in one tab while ${says} in the other still reads the older chain: the device stays, and works in both`, { said, r });
    }
    {
      // (a recovery stored after it got no answer; tried again, and the chain read just before that)
      const { a, b, code } = await pair(16);
      await b.run(`await K.DeviceKeys.recover(${J(code)}, "two", acct, (r) => openAll(r), via((m, p, x) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.kept = x; window.lost = true; } if (window.lost) throw new Error("lost"); })); return 1`);
      const going = b.run(`return (await K.DeviceKeys.recover(${J(code)}, "two", acct, (r) => openAll(r), ${slow})).device.id`);
      await reached(b);
      await b.run(`return (await K.sameOrigin("POST", "/api/sync/v1/e2e/chain", window.kept)).status`);
      const there = await a.run(`return (await load()).recoverySaved`);
      await b.run(`window.go = 1; return 1`);
      const said = await going;
      r = [await a.run(state), await b.run(state)];
      ok(there.ok === true && said.code === "exists" && r.every(fine), "a recovery found by one tab while the other tries again on the older chain: its keys stay", { there, said, r });
    }
    {
      // (its entry stored and its answer under way when the other tab loads)
      const { a, b, code } = await pair(17);
      const going = b.run(`const r = await K.DeviceKeys.recover(${J(code)}, "two", acct, (r) => openAll(r), via(async (m, p, x) => { if (m === "POST" && p.endsWith("/e2e/chain")) { const r = await K.sameOrigin(m, p, x); window.at = 1; while (!window.go) await new Promise((k) => setTimeout(k, 20)); return r; } })); return { id: r.device.id, saved: r.recoverySaved }`);
      await reached(b);
      const there = await a.run(`const k = await load(); return { id: k.device.id, saved: k.recoverySaved }`);
      await b.run(`window.go = 1; return 1`);
      const said = await going;
      r = await a.run(`const k = await load(); await sealAgain(k); return { unconfirmed: k.recoveryUnconfirmed, o: await opened(), pins: ${pinned} }`);
      ok(there.ok?.saved === true && there.ok.id === said.ok?.id && said.ok.saved && r.ok?.unconfirmed === false && r.ok.o.mk, "another tab loads before a recovery has its answer: one device, in both", { there, said, r });
    }
    {
      // (a browser that began a chain, its answer lost, and another one began it)
      const A = acct(18), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
      r = await two.run(`return K.DeviceKeys.create("two", acct, via((m, p) => { if (m === "POST" && p.endsWith("/e2e/chain")) throw new Error("lost"); }))`);
      const kept = (await two.run(`return (await stores()).pending.length`)).ok, code = (await begin(one)).ok, there = await two.run(`return load()`);
      ok(r.code === "server" && kept === 1 && there.ok === null, "(a chain that a browser wanted to begin, begun by another: this one isn't its device, nor was it removed)", { r, kept, there });
      await enroll(one, two, "two");
      ok(fine(await two.run(state)), "it can be approved");
      const three = await open(await site(A), vid);
      await three.run(`return K.DeviceKeys.create("three", acct, via((m, p) => { if (m === "POST") throw new Error("lost"); return p.includes("/e2e/chain") ? { status: 200, json: { account: acct, aud: "https://dev.sagebrush.space", entries: [] } } : undefined; })).catch(() => 0)`);
      r = await three.run(`const n = (await stores()).pending.length; const x = await K.DeviceKeys.recover(${J(code)}, "three", acct, (y) => openAll(y)); return [n, x.recoverySaved, (await stores()).pending.length]`);
      ok(J(r.ok) === J([1, true, 0]), "or recover with the code", r);
    }
  }

  {
    // (a request that gets there after all, while the person tries again)
    const A = acct(20), vid = await volume(A), one = await open(await site(A), vid);
    r = await one.run(`return K.DeviceKeys.create("one", acct, via((m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.kept = b; return { status: 408, json: {} }; } }))`);
    const again = await one.run(`return K.DeviceKeys.create("one", acct, via(async (m, p) => { if (m === "POST" && p.endsWith("/e2e/chain")) window.late = (await K.sameOrigin(m, p, window.kept)).status; }))`);
    const there = await one.run(`return { late, unconfirmed: (await load()).recoveryUnconfirmed, names: await names(), left: (await stores()).pending.length }`);
    ok(r.code === "server" && again.code === "exists" && J(there.ok) === J({ late: 201, unconfirmed: true, names: ["one"], left: 0 }), "a chain begun by a request that was answered 408 and stored later, while it is tried again: this browser is its device, its code said to be one nobody saw", { r, again, there });
  }
  {
    // (approved, the page closed at once, and removed again by the browser that approved it)
    const A = acct(21), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    await begin(one);
    const N = `(async (f) => new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction("pending", "readwrite"), s = tx.objectStore("pending"), g = s.get("N:" + acct); let was = null; g.onsuccess = () => { if (g.result) { was = g.result.commit.prev; f(g.result); s.put(g.result, "N:" + acct); } }; tx.oncomplete = () => { r.result.close(); ok(was); }; }; }))`;
    const s = await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); return en.session`);
    await one.run(`window.ap = await (await load()).approveEnrollment(${J(s.ok)}, { pollMs: 50 }); return 1`);
    const six = await two.run(`return en.code({ pollMs: 50 })`);
    await one.run(`await ap.code({ pollMs: 50 }); await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
    await two.run(`en.confirmCode(${J(six.ok)}); await en.approved({ pollMs: 50 }); return 1`);
    const id = (await one.run(`return (await added).device`)).ok;
    // (an approval made for another chain than the one shown says nothing of this one)
    const prev = (await two.run(`return ${N}((n) => { n.commit.prev = "x"; })`)).ok, other = await two.run(`return load()`);
    await two.run(`await ${N}((n) => { n.commit.prev = ${J(prev)}; }); return 1`);
    await one.run(`const k = await load(); await k.removeDevice(${J(id)}); await sealAgain(k); return 1`);
    r = await two.run(`const k = await load(); return [k, (await stores()).pending.length]`);
    ok(other.code === "enroll_pending" && J(r.ok) === J([null, 0]), "approved, and removed before it looked: not a device, and it doesn't wait for one", { other, r });
    await enroll(one, two, "two");
    ok(J((await two.run(`return opened()`)).ok) === J({ mk: true, current: true }), "it can be approved again");
    // (a try for a place in another chain than the one shown: that chain says nothing of it; in this one, its place is taken)
    const plant = (prev) => two.run(`const k = await load(), prev = ${prev}; await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction("pending", "readwrite"); tx.objectStore("pending").put({ role: "R", seq: 1, prev, code: "x", rec: { id: "x", signRaw: new Uint8Array(32), kemRaw: new Uint8Array(32) } }, "R:" + acct + ":x"); tx.oncomplete = () => { r.result.close(); ok(); }; }; }); await load(); return (await stores()).pending.length`);
    r = [await plant(`"x"`), await plant(`k.state.hashes[0]`)];
    ok(r[0].ok === 1 && r[1].ok === 0, "the keys of a try stay while the chain shown isn't the one it was made for, and go when it is and has another entry there", r);
    // (an approval asked for here goes at the person's word only, not with a device that was removed)
    r = await two.run(`const id = (await load()).device.id, at = async () => { const x = await stores(); return [x.devices.length, x.pending.filter((k) => k === "N:" + acct).length]; };
      await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction("pending", "readwrite"); tx.objectStore("pending").put({ role: "N", session: "s", phase: 1, created: Date.now() }, "N:" + acct); tx.oncomplete = () => { r.result.close(); ok(); }; }; });
      const out = []; for (const a of [["another"], [id], []]) { await K.forgetKeys(acct, ...a); out.push(await at()); } return out`);
    ok(J(r.ok) === J([[1, 1], [0, 1], [0, 0]]), "this browser's keys forgotten: with the device that was removed, an approval being asked for stays; when the person says so, it goes too", r);
    // (a new code given up in one tab while it is being put in use in the other)
    const url = await site(A), a = await open(url, vid), b = await open(url, vid);
    await enroll(one, a, "three");
    const code = (await a.run(`return (await load()).recoveryCode().begin()`)).ok;
    const going = a.run(`await (await load(via(async (m, p, x) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.at = 1; while (!window.go) await new Promise((k) => setTimeout(k, 20)); } }))).recoveryCode().finish(${J(code)}); return 1`);
    for (let i = 0; i < 200 && (await a.run(`return window.at ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50));
    const drop = b.run(`const c = (await load()).recoveryCode(), gone = await c.drop(); await c.begin(); return gone`);
    await new Promise((r) => setTimeout(r, 500));
    await a.run(`window.go = 1; return 1`);
    r = [await going, await drop, await b.run(`return (await load()).recoveryCode().status()`), await a.run(`return (await stores()).pending.length`)];
    ok(r[0].ok === 1 && r[1].ok === "used" && J(r[2].ok) === J({ has: [], left: ["files"] }) && r[3].ok === 1, "a new code given up in one tab while the other puts it in use: that says that it is in use; and one begun next is kept", r);
  }

  {
    // (approved, the page closed at once; then a recovery made on that, stored when the approval has long been finished)
    const A = acct(22), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
    const s = await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); return en.session`);
    await one.run(`window.ap = await (await load()).approveEnrollment(${J(s.ok)}, { pollMs: 50 }); return 1`);
    const six = await two.run(`return en.code({ pollMs: 50 })`);
    await one.run(`await ap.code({ pollMs: 50 }); await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
    await two.run(`en.confirmCode(${J(six.ok)}); await en.approved({ pollMs: 50 }); return 1`);
    const id = (await one.run(`return (await added).device`)).ok;
    const lost = await two.run(`await K.DeviceKeys.recover(${J(code)}, "two", acct, (r) => openAll(r), via((m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.kept = b; window.lost = true; } if (window.lost) throw new Error("lost"); })); return 1`);
    await two.run(`await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction("pending", "readwrite"), c = tx.objectStore("pending").openCursor(); c.onsuccess = () => { if (!c.result) return; const { saved: _, ...v } = c.result.value; if (v.role === "R") c.result.update(v); c.result.continue(); }; tx.oncomplete = () => { r.result.close(); ok(); }; }; }); return 1`);
    r = await two.run(`const a = await load(), was = a.recoveryUnconfirmed, s = (await K.sameOrigin("POST", "/api/sync/v1/e2e/chain", window.kept)).status, k = await load(); await sealAgain(k); return { was, s, same: k.device.id === ${J(id)}, unconfirmed: k.recoveryUnconfirmed, left: (await stores()).pending.length, o: await opened() }`);
    ok(lost.code === "unconfirmed" && J(r.ok) === J({ was: false, s: 201, same: true, unconfirmed: true, left: 1, o: { mk: true, current: true } }), "a recovery of a page that made a new code, stored after this browser was approved: the approved one stays, the keys of both are kept, and the code is said to be one nobody saw", { lost, r });
    await one.run(`const k = await load(); await k.removeDevice(${J(id)}); await sealAgain(k); return 1`);
    const out = await two.run(`return load()`);
    r = await two.run(`await K.forgetKeys(acct, ${J(id)}); const k = await load(); return { other: k.device.id !== ${J(id)}, o: await opened(), left: (await stores()).pending.length }`);
    ok(out.removed === true && J(r.ok) === J({ other: true, o: { mk: true, current: true }, left: 0 }), "and with that one removed, this browser is the other", { out, r });
  }
  {
    // (what one tab learned is there for the other at once; and an older chain than the one pinned settles nothing)
    const A = acct(23), vid = await volume(A), one = await open(await site(A), vid), url = await site(A), a = await open(url, vid), b = await open(url, vid), code = (await begin(one)).ok;
    await a.run(`await K.DeviceKeys.recover(${J(code)}, "two", acct, (r) => openAll(r), via(async (m, p, x) => { if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, x); window.lost = true; } if (window.lost) throw new Error("lost"); })); return 1`);
    const held = (n) => `via(async (m, p, x) => { if (!p.includes("/e2e/chain") || (window.reads = (window.reads ?? 0) + 1) !== ${n}) return; const r = await K.sameOrigin(m, p, x); window.at = 1; while (!window.go) await new Promise((k) => setTimeout(k, 20)); return r; })`;
    const reached = async () => { for (let i = 0; i < 200 && (await a.run(`return window.at ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50)); };
    let going = a.run(`return (await K.DeviceKeys.recover("", "two", acct, (r) => openAll(r), ${held(2)})).recoverySaved`);
    await reached();
    const seen = await b.run(`const s = await stores(); return [s.devices.length, s.pins.length]`);
    await a.run(`window.go = 1; return 1`);
    r = await going;
    ok(J(seen.ok) === J([1, 1]) && r.ok === true, "an earlier recovery found: its device is stored together with its place in the chain", { seen, r });
    await a.run(`window.reads = window.at = window.go = 0; const k = await load(); await sealAgain(k); await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction("pending", "readwrite"); tx.objectStore("pending").put({ role: "R", seq: 1, prev: k.state.hashes[0], code: "x", rec: { id: "x", signRaw: new Uint8Array(32), kemRaw: new Uint8Array(32) } }, "R:" + acct + ":x"); tx.oncomplete = () => { r.result.close(); ok(); }; }; }); return 1`);
    going = a.run(`await load(${held(1)}); return (await stores()).pending.length`);
    await reached();
    await b.run(`const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); }), tx = db.transaction("pins", "readwrite"), s = tx.objectStore("pins"), g = s.get(acct); g.onsuccess = () => s.put({ ...g.result, seq: g.result.seq + 1, hash: "later" }, acct); await new Promise((ok) => { tx.oncomplete = ok; }); db.close(); return 1`);
    await a.run(`window.go = 1; return 1`);
    r = await going;
    ok(r.ok === 1, "a chain older than the one another tab has pinned by now ends no try", r);
  }

  // ---- a key chain of more than one page
  {
    const A = acct(19), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    await begin(one);
    const accounts = await C.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync");
    await accounts.get(accounts.idFromName("acct:" + createHash("sha256").update("sagebrush-account\n" + A).digest("hex"))).testE2E({ bounds: { pageBytes: 1 } });
    r = await one.run(`const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code); return { code, page: (await chain()).length }`);
    const next = await two.run(`const x = await K.DeviceKeys.recover(${J(r.ok?.code)}, "two", acct, (y) => openAll(y)); await sealAgain(x); return 1`);
    await two.reload();
    const again = await two.run(`const k = await load(); await sealAgain(k); return { names: await names(), o: await opened(), unconfirmed: k.recoveryUnconfirmed }`);
    ok(r.ok?.page === 1 && next.ok === 1 && again.ok?.o.mk && !again.ok.unconfirmed && J(again.ok.names) === J(["one", "two"]) && J((await one.run(`return names()`)).ok) === J(["one", "two"]), "a chain that the server gives an entry at a time: recovered with the current code, and loaded again, as with one page", { r, next, again });
    r = await two.run(`return load(via((m, p) => p.includes("/e2e/chain?from=2") ? { status: 200, json: { account: acct, aud: "https://dev.sagebrush.space", entries: [], head: { seq: 2, hash: "x" } } } : undefined))`);
    ok(r.code === "server" && (await two.run(`return names()`)).ok?.length === 2, "one that ends before the head the server names isn't taken for the chain, nor for an older one", r);
  }

  // ---- a removal, its last step failing; every browser sees it
  {
    const A = acct(2), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    const code = (await begin(one)).ok;
    const id = await enroll(one, two, "two");
    ok(J((await two.run(`return opened()`)).ok) === J({ mk: true, current: true }), "a browser approved from the first opens the drive");
    const three = await open(await site(A), vid), t = await enroll(one, three, "three");
    ok(J((await three.run(`return opened()`)).ok) === J({ mk: true, current: true }), "(and a third)");
    r = await one.run(`const no = apart((m, p) => m === "PUT" && p.includes("/volume-key/") ? { status: 503, json: {} } : undefined), k = await load(no); await k.removeDevice(${J(id)}); return sealAgain(k, no).then(({ left, why }) => ({ left, why }))`);
    ok(J(r.ok) === J({ left: 1, why: "failed" }), "a removal whose drive key couldn't be stored for the next epoch: one left, to try again", r);
    r = await one.run(`return sealAgain(await load(), via((m, p) => m === "PUT" && p.includes("/volume-key/") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined)).then(({ left, why }) => ({ left, why }))`);
    ok(J(r.ok) === J({ left: 1, why: "sign_in" }), "or a sign-in to confirm", r);
    await one.reload();
    r = [await one.run(`return unfinished(await load())`), await three.run(`return unfinished(await load())`)];
    ok(r.every((x) => J(x.ok) === J([vid])), "unfinished still after a reload, and for another browser", r);
    // (a browser approved meanwhile never opened it)
    const four = await open(await site(A), vid);
    await enroll(three, four, "four");
    r = [await four.run(`return opened()`), await four.run(`return sealAgain(await load()).then(({ left, why }) => ({ left, why }))`)];
    ok(r[0].code === "older_epoch_unseen" && J(r[1].ok) === J({ left: 1, why: "unseen" }), "a browser approved meanwhile can't open the drive, nor finish it", r);
    // (nor does a recovery now, which changes nothing)
    const five = await open(await site(A), vid);
    r = await five.run(`await K.DeviceKeys.recover(${J(code)}, "five", acct, (x) => openAll(x)); return 1`);
    const n = (await five.run(`return chain()`)).ok.length;
    ok(r.code === "older_epoch_unseen" && (await five.run(`return stores()`)).ok.devices.length === 0, "a recovery stops before it changes anything", r);
    r = await three.run(`const s = await sealAgain(await load()); return { s, left: await unfinished(await load()) }`);
    ok(J(r.ok) === J({ s: { left: 0 }, left: [] }), "another browser finishes it", r);
    ok(J((await four.run(`return opened()`)).ok) === J({ mk: true, current: true }), "and the new one opens the drive");
    r = await five.run(`const x = await K.DeviceKeys.recover(${J(code)}, "five", acct, (y) => openAll(y)); return { s: await sealAgain(x), o: await opened(), n: (await chain()).length }`);
    ok(J(r.ok) === J({ s: { left: 0 }, o: { mk: true, current: true }, n: n + 1 }), "and the recovery goes through with the same code", r);

    // ---- the browser that was removed
    r = await two.run(`return load()`);
    ok(r.code === "no_device" && r.removed === true, "the removed browser finds it in its own copy of the chain", r);
    r = await two.run(`return K.DeviceKeys.load(acct, via((m, p) => p.includes("/e2e/chain") ? { status: 200, json: { account: acct, aud: "https://dev.sagebrush.space", entries: [] } } : undefined))`);
    ok(r.code !== "ok" && r.removed !== true, "a server that has no chain any more doesn't make it so", r);
    await two.run(`await new Promise((ok) => { const q = indexedDB.open("sagebrush-e2e-v1"); q.onsuccess = () => { const tx = q.result.transaction("pins", "readwrite"), s = tx.objectStore("pins"), g = s.get(acct); g.onsuccess = () => { delete g.result.forked; s.put(g.result, acct); }; tx.oncomplete = () => { q.result.close(); ok(); }; }; }); return 1`);
    r = await two.run(`await K.forgetKeys(acct); return stores()`);
    ok(r.ok?.devices.length === 0 && r.ok.pins.length === 1 && r.ok.pending.length === 0, "its keys forgotten, its place in the chain kept", r);
    ok(J((await enroll(five, two, "two again") && await two.run(`return opened()`)).ok) === J({ mk: true, current: true }), "and it can be approved again");
    void t;
  }

  // ---- a new recovery code begins the next epoch
  {
    const A = acct(29), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), three = await open(await site(A), vid);
    await begin(one);
    await enroll(one, two, "two");
    // (as a page does that begins no epoch: the code alone)
    const alone = `const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code);`, now = `const k = await load(), v = await k.chain(true)`;
    r = await one.run(`${alone} ${now}; return { chain: (await chain()).slice(2), n: v.currentEpoch, due: k.codeUnfinished, todo: (await unfinished(k)).length }`);
    ok(J(r.ok) === J({ chain: ["replace-recovery"], n: 0, due: true, todo: 1 }), "the code replaced and no epoch begun: unfinished", r);
    r = await two.run(`${now}, t = via((m, p) => m === "POST" && p.endsWith("/e2e/chain") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined), no = await sealAgain(await load(t), t); return { due: k.codeUnfinished, left: no.left, why: no.why, chain: (await chain()).slice(2), o: await opened() }`);
    ok(J(r.ok) === J({ due: true, left: 1, why: "sign_in", chain: ["replace-recovery"], o: { mk: true, current: true } }), "another of the account's browsers sees it too; its sign-in not recent: that is said, and nothing changed", r);
    r = await two.run(`const no = await sealAgain(await load(), via((m, p) => { if (m === "GET" && p.includes("/e2e/volume-key/")) throw new Error("lost"); })); return { left: no.left, why: no.why, chain: (await chain()).slice(2) }`);
    ok(J(r.ok) === J({ left: 1, why: "failed", chain: ["replace-recovery"] }), "the drive's key not to be had just then: no epoch is begun that it couldn't be sealed for", r);
    const both = await Promise.all([one, two].map((b) => b.run(`const s = await sealAgain(await load()); return s.left`)));
    if (both.some((x) => x.ok !== 0)) for (const b of [one, two]) await b.run(`await sealAgain(await load()); return 1`);
    r = [await one.run(`${now}; return { chain: (await chain()).slice(2), n: v.currentEpoch, due: k.codeUnfinished, o: await opened() }`), await two.run(`return opened()`)];
    ok(J(r[0].ok) === J({ chain: ["replace-recovery", "epoch"], n: 1, due: false, o: { mk: true, current: true } }) && J(r[1].ok) === J({ mk: true, current: true }), "finished by two browsers at once: one epoch, and the drive opens in both", { both, r });
    r = await one.run(`await sealAgain(await load()); await sealAgain(await load()); return (await chain()).length`);
    ok(r.ok === 4, "and no other is begun after it", r);
    // (another code, and the browser that opened the drive first with it)
    const code = (await one.run(`${alone} const s = await sealAgain(await load()); return s.left === 0 && code`)).ok;
    r = await three.run(`const x = await K.DeviceKeys.recover(${J(code)}, "three", acct, (y) => openAll(y)); const s = await sealAgain(x); return { left: s.left, chain: (await chain()).slice(4), o: await opened() }`);
    ok(J(r.ok) === J({ left: 0, chain: ["replace-recovery", "epoch", "recover"], o: { mk: true, current: true } }), "the new code lets a browser in after it, whose own epoch is all that is begun then", r);
    // (one more browser of the account, which hasn't opened the drive, replaces the code)
    const four = await open(await site(A), vid);
    await enroll(one, four, "four");
    r = [await four.run(`const n = (await chain()).length; ${alone} const s = await sealAgain(await load()); return { left: s.left, why: s.why, chain: (await chain()).slice(n) }`), await one.run(`return opened()`), await four.run(`return opened()`)];
    ok(J(r[0].ok) === J({ left: 0, chain: ["replace-recovery", "epoch"] }) && r.slice(1).every((x) => J(x.ok) === J({ mk: true, current: true })), "the code replaced by a browser that hasn't opened the drive: it opens it then, and the drive's key is sealed for the new epoch", r);
    // (another once more: its epoch begun, and the drive's key not stored for it)
    const at = (await one.run(`return (await chain()).length`)).ok, left = `const k = await load(); return { due: k.codeUnfinished, ofCode: k.ofCode, todo: (await unfinished(k)).length }`;
    r = [await one.run(`${alone} const no = apart((m, p) => { if (m === "PUT" && p.includes("/e2e/volume-key/")) throw new Error("lost"); }), s = await sealAgain(await load(no), no); return { left: s.left, why: s.why, chain: (await chain()).slice(${at}) }`), await one.run(left), await two.run(left)];
    ok(J(r[0].ok) === J({ left: 1, why: "failed", chain: ["replace-recovery", "epoch"] }) && r.slice(1).every((x) => J(x.ok) === J({ due: false, ofCode: true, todo: 1 })), "a new code's epoch begun and the drive's key not stored for it: every browser that loads anew says it's the code that isn't finished", r);
    r = [await two.run(`const s = await sealAgain(await load()); return s.left`), await two.run(left)];
    ok(r[0].ok === 0 && r[1].ok?.todo === 0, "…and finishes it", r);
    r = await one.run(`const k = await load(apart()), id = (await k.devices()).find((d) => d.device.name === "three").device.id; await k.removeDevice(id); return { ofCode: k.ofCode, todo: (await unfinished(k)).length }`);
    ok(J(r.ok) === J({ ofCode: false, todo: 1 }), "a browser removed after it: that is what isn't finished then", r);
  }

  // ---- a browser that came in with the recovery code, locked out
  for (const [n, stop] of [[30, false], [31, true]]) {
    const A = acct(n), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), three = await open(await site(A), vid), four = await open(await site(A), vid);
    const code = (await begin(one)).ok, recover = (typed, name) => `const r = await K.DeviceKeys.recover(${J(typed)}, ${J(name)}, acct, (y) => openAll(y)); await sealAgain(r); return ${J(typed)}`;
    await two.run(recover(code, "two"));
    await one.run(`await sealAgain(await load()); return 1`);
    const id2 = await two.run(`return (await load()).device.id`);
    await enroll(two, three, "three");
    // (what they had open before goes on being used)
    const had = `const { accountHash: h } = window; window.k = await load(); await new VolumeKeys(k).open(vid); window.cloud = new CloudClient("", { device: async () => k.device && ({ ...k.device, cloudProof: (c) => k.cloudProof(c) }) }); cloud.account = await h(await (await fetch("/account")).text()); return code(async () => (await cloud.head(vid)).generation)`;
    const before = [await two.run(had), await three.run(had)];
    r = await one.run(`const k = await load(); return k.letInBy(${J(id2.ok)}).map((d) => d.name)`);
    ok(J(r.ok) === J(["two", "three"]), "a browser in with the recovery code, and the one it let in", { r, before });
    const lock = (t = "K.sameOrigin") => `const k = await load(${t}), x = await k.lockOut({ id: ${J(id2.ok)}, name: "two" }); window.made = x.code; return { half: await k.lockedOut(), unsaved: k.recoveryUnconfirmed }`;
    const half = `const k = await load(), s = await k.lockedOut(); return s && { left: s.left, code: s.code }`;
    const n0 = (await one.run(`return (await chain()).length`)).ok;
    if (stop) {
      // (the page gone, or its sign-in not recent, before each of the three entries in turn; asked for again after each)
      const upTo = (k, how) => `via((() => { let i = 0; return (m, p) => { if (m === "POST" && p.endsWith("/e2e/chain") && i++ >= ${k}) ${how} }; })())`, lost = `throw new Error("lost");`, old = `return { status: 401, json: { error: "fresh_auth_required" } };`;
      const steps = [];
      for (const how of [old, lost]) for (const at of [0, 1]) {
        const x = await one.run(lock(upTo(at === 0 ? 0 : 1, how)));
        await one.reload();
        steps.push([x.code, (await one.run(half)).ok]);
      }
      ok(J(steps.map((s) => s[1])) === J([{ left: ["two", "three"], code: true }, { left: ["three"], code: true }, { left: ["three"], code: true }, { left: [], code: true }]) && steps[0][0] === "sign_in" && steps.every((s) => s[0]), "stopped before each entry in turn, the page loaded again: who can still open the files is said, and that the old code still works", steps);
      // (it comes in again with the code it has, before the new one is in use)
      await one.run(`await sealAgain(await load()); return 1`);
      r = await four.run(recover(code, "four"));
      const again = await one.run(half);
      ok(!!r.ok && J(again.ok) === J({ left: ["four"], code: true }), "whoever has the code comes in once more meanwhile: that one is still to go, too", { r, again });
    }
    r = await one.run(lock());
    ok(J(r.ok) === J({ half: null, unsaved: true }), stop ? "asked for again: it's done, and nobody has said yet that they saved the new code" : "locked out in one go; nobody has said yet that they saved the new code", r);
    r = await one.run(`await sealAgain(await load()); return { names: await names(), o: await opened(), ops: (await chain()).slice(${n0}) }`);
    ok(J(r.ok?.names) === J(["one"]) && J(r.ok.o) === J({ mk: true, current: true }) && J(r.ok.ops.slice(-2)) === J(["replace-recovery", "epoch"]) && (stop || J(r.ok.ops) === J(["remove", "remove", "replace-recovery", "epoch"])), "it and what it let in are gone, the new code is in use, and a new epoch has begun, for which the drive's key is sealed", r);
    const fresh = (await one.run(`return made`)).ok;
    for (const [what, c] of [["the code it came in with", code]]) {
      const five = await open(await site(A), vid);
      r = await five.run(recover(c, "five"));
      ok(r.code === "recovery_failed", `${what} opens nothing after`, r);
    }
    for (const [name, P] of [["it", two], ["the one it let in", three]]) {
      r = await P.run(`const n = ${(await one.run(`return (await (await load()).chain()).currentEpoch`)).ok}; const read = await code(() => new VolumeKeys(k).open(vid)), epoch = await code(() => k.epochKeys(n)), head = await code(() => cloud.head(vid)), save = await code(() => cloud.push(vid, 0)); return { read: !read.ok, epoch: !epoch.ok, head: !head.ok, save: !save.ok, now: (await code(load)).removed }`);
      ok(J(r.ok) === J({ read: true, epoch: true, head: true, save: true, now: true }), `${name}, with what it had open: it reads and saves nothing after, and knows that it was removed`, r);
    }
    const six = await open(await site(A), vid);
    r = await six.run(recover(fresh, "six"));
    ok(!!r.ok, "and the new code lets the person in", r);
  }
  // (one that stays, though the code it came in with was replaced by a browser from before it: for a week it removes none of those)
  {
    const A = acct(32), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), three = await open(await site(A), vid);
    const code = (await begin(one)).ok;
    await two.run(`const r = await K.DeviceKeys.recover(${J(code)}, "two", acct, (y) => openAll(y)); await sealAgain(r); return 1`);
    await one.run(`await sealAgain(await load()); return 1`);
    await enroll(two, three, "three");
    const id = (await one.run(`return (await load()).device.id`)).ok, id3 = (await three.run(`return (await load()).device.id`)).ok, renew = `const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code); return 1`;
    r = await one.run(renew);
    const n0 = (await one.run(`return (await chain()).length`)).ok, no = [];
    for (const f of [`await (await load()).removeDevice(${J(id)}); return 1`, `await (await load()).lockOut({ id: ${J(id)}, name: "one" }); return 1`, renew]) no.push((await two.run(f)).code);
    const left = await two.run(`return { half: await (await load()).lockedOut(), same: (await chain()).length === ${n0} }`), after = await two.run(`await (await load()).removeDevice(${J(id3)}); return 1`), out = await one.run(`await (await load()).removeDevice((await load()).letInBy(${J(id)})[0] && [...(await load()).state.devices.values()].find((d) => d.name === "two").id); return names()`);
    ok(!!r.ok && J(no) === J(["code_replaced", "code_replaced", "code_replaced"]) && J(left.ok) === J({ half: null, same: true }), "a browser whose code was replaced by one from before it: it can't remove that one, lock it out or replace the code, and is told why", { r, no, left });
    ok(!!after.ok && J(out.ok) === J(["one"]), "what it let in it may remove; and the one from before removes it", { after, out });
  }

  // ---- a new recovery code, for two things it opens
  {
    const A = acct(3), vid = await volume(A), one = await open(await site(A), vid);
    const code = (await begin(one)).ok;
    // (the second thing, as a fleet's would be: its key, kept by a server of its own)
    const taker = `window.more = { what: "hosts", idOf: async (s) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(s)))), now: async () => localStorage.hosts ?? "old", take: async (s) => { if (window.down) throw new Error("down"); localStorage.hosts = await more.idOf(s); if (window.deaf) throw new Error("lost"); } }; window.rc = async (t) => (await load(t)).recoveryCode([more]);`;
    await one.run(taker + `return 1`);
    r = await one.run(`return (await rc()).status()`);
    ok(r.ok === null, "no code is being replaced", r);
    const next = (await one.run(`return (await rc()).begin()`)).ok;
    r = await one.run(`return { s: await (await rc()).status(), chain: await chain(), kept: JSON.stringify(await new Promise((ok) => { const q = indexedDB.open("sagebrush-e2e-v1"); q.onsuccess = () => { const g = q.result.transaction("pending").objectStore("pending").getAll(); g.onsuccess = () => { q.result.close(); ok(g.result); }; }; })) }`);
    ok(J(r.ok?.s) === J({ has: [], left: ["files", "hosts"] }) && J(r.ok.chain) === J(["genesis"]), "a new code made: nothing has it yet, the old one opens everything", r);
    ok(r.ok.kept.includes("ids") && !r.ok.kept.includes(next) && !r.ok.kept.replace(/[^a-z0-9]/gi, "").includes(next.replace(/[^a-z0-9]/gi, "")), "and the code itself isn't kept here", r);
    r = await one.run(`return (await rc()).finish(${J(code)})`);
    ok(r.code === "other_code", "the old code typed for it: refused", r);
    // (the first step fails)
    r = await one.run(`return (await rc(via((m, p) => m === "POST" && p.endsWith("/e2e/chain") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined))).finish(${J(next)})`);
    ok(r.code === "sign_in" && J((await one.run(`return (await rc()).status()`)).ok) === J({ has: [], left: ["files", "hosts"] }), "the first step refused: the old code still opens everything", r);
    const opens = async (c) => { const x = await open(await site(A), vid); return x.run(`let n = 0; try { await K.DeviceKeys.recover(${J(c)}, "x", acct, async (y) => { await openAll(y); n = 1; throw Object.assign(new Error("enough"), { code: "enough" }); }); } catch (e) { return [n, e.code]; }`); };
    ok(J([(await opens(code)).ok, (await opens(next)).ok]) === J([[1, "enough"], [0, "recovery_failed"]]), "(as a recovery finds: the old one, not the new one)");
    // (the second fails)
    r = await one.run(`window.down = true; return (await rc()).finish(${J(next)})`);
    const half = await one.run(`return (await rc()).status()`);
    ok(r.message === "down" && J(half.ok) === J({ has: ["files"], left: ["hosts"] }), "the second step failing: the new code opens the files, the old one still the rest", { r, half });
    ok((await one.run(`return (await rc()).drop()`)).ok === "begun", "and it can't be given up any more, only finished");
    ok(J([(await opens(code)).ok, (await opens(next)).ok]) === J([[0, "recovery_failed"], [1, "enough"]]), "(as a recovery finds: the new one now)");
    await one.reload();
    await one.run(taker + `return 1`);
    ok(J((await one.run(`return (await rc()).status()`)).ok) === J({ has: ["files"], left: ["hosts"] }), "after a reload it is still said");
    r = await one.run(`await (await rc()).finish(${J(next)}); return { s: await (await rc()).status(), hosts: localStorage.hosts === await more.idOf(new Uint8Array(0)), moved: localStorage.hosts !== undefined, chain: await chain() }`);
    ok(r.ok?.s === null && r.ok.moved && J(r.ok.chain) === J(["genesis", "replace-recovery"]), "the same code typed again finishes it, the files' step not made twice", r);
    ok(J([(await opens(code)).ok, (await opens(next)).ok]) === J([[0, "recovery_failed"], [1, "enough"]]), "the new code opens the drive, the old one nothing");
    // (its answer lost)
    const third = (await one.run(`return (await rc()).begin()`)).ok;
    r = await one.run(`window.lost = false; return (await rc(via(async (m, p, b) => { if (lost) throw new Error("lost"); if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); lost = true; throw new Error("lost"); } }))).finish(${J(third)})`);
    ok(r.code === "unconfirmed", "a step whose answer is lost: not known", r);
    ok(J((await one.run(`return (await rc()).status()`)).ok) === J({ has: ["files"], left: ["hosts"] }), "and read from the chain afterwards");
    r = await one.run(`window.down = false; await (await rc()).finish(${J(third)}); const again = (await rc()); await again.begin(); return { dropped: await again.drop(), s: await again.status() }`);
    ok(r.ok?.dropped === "dropped" && r.ok.s === null, "finished; and one that nothing has yet is given up", r);
    // (a page that knows only the files)
    const fourth = (await one.run(`return (await rc()).begin()`)).ok;
    r = await one.run(`window.down = true; const f = await code(async () => (await rc()).finish(${J(fourth)})), only = (await load()).recoveryCode(); return { f: f.code ?? f.message, s: await only.status(), again: await only.finish(${J(fourth)}), drop: await only.drop(), all: await (await rc()).status() }`);
    ok(J(r.ok?.s) === J({ has: ["files"], left: ["hosts"] }) && J(r.ok.again) === J(["hosts"]) && r.ok.drop === "begun" && J(r.ok.all) === J({ has: ["files"], left: ["hosts"] }), "the second step failing, asked of a page that knows only the files: what is left stays said, there too", r);
    const fifth = (await one.run(`return (await load()).recoveryCode().begin()`)).ok;
    r = await one.run(`window.down = false; const only = (await load()).recoveryCode(), left = await only.finish(${J(fifth)}), s = await (await rc()).status(); await (await rc()).finish(${J(fifth)}); return { left, s, after: await (await rc()).status() }`);
    ok(J(r.ok) === J({ left: ["hosts"], s: { has: ["files"], left: ["hosts"] }, after: null }), "and a newer code made there is still to be given to the rest", r);
    // (one that wasn't known as the code was made, and fails as it is finished)
    const again = async () => { await one.reload(); await one.run(taker + `return 1`); }, half2 = { has: ["files"], left: ["hosts"] };
    const joined = (await one.run(`return (await load()).recoveryCode().begin()`)).ok;
    r = await one.run(`window.down = true; return (await rc()).finish(${J(joined)})`);
    await again();
    const kept1 = await one.run(`return [await (await load()).recoveryCode().status(), await (await rc()).status()]`);
    const ended = await one.run(`await (await rc()).finish(${J(joined)}); return (await rc()).status()`);
    ok(r.message === "down" && J(kept1.ok) === J([half2, half2]) && ended.ok === null, "a second thing first known as the code is finished, which fails: it stays said, on a page that knows only the files too, and is finished later", { r, kept1, ended });
    // (one that a newer code was made without, and whose answer is lost)
    r = await one.run(`window.down = true; const both = await rc(), first = await both.begin(), f = await code(() => both.finish(first)); const newer = await (await load()).recoveryCode().begin(); window.down = false; window.deaf = true; const g = await code(async () => (await rc()).finish(newer)); return [f.message, g.message]`);
    await again();
    const after = await one.run(`return [await (await rc()).status(), (await stores()).pending.length]`);
    ok(J(r.ok) === J(["down", "lost"]) && J(after.ok) === J([null, 0]), "a newer code made on a page that knows only the files, taken by the second thing, its answer lost: found to be in use, and nothing is left to do", { r, after });
    // (it has everything, though no answer said so)
    const lostAnswer = `via(async (m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { if (window.hold) window.kept = b; else await K.sameOrigin(m, p, b); window.lost = true; } if (window.lost) throw new Error("lost"); })`;
    const sixth = (await one.run(`return (await load()).recoveryCode().begin()`)).ok;
    r = await one.run(`window.lost = window.hold = false; const c = (await load(${lostAnswer})).recoveryCode(), f = await code(() => c.finish(${J(sixth)})); return { f: f.code, dropped: await (await load()).recoveryCode().drop(), s: await (await load()).recoveryCode().status() }`);
    ok(J(r.ok) === J({ f: "unconfirmed", dropped: "used", s: null }), "a new code that is in use, though its answer was lost, can't be given up, and that says so", r);
    // (or may yet be)
    const seventh = (await one.run(`return (await load()).recoveryCode().begin()`)).ok;
    r = await one.run(`window.lost = false; window.hold = true; const c = (await load(${lostAnswer})).recoveryCode(), f = await code(() => c.finish(${J(seventh)})), rc = async () => (await load()).recoveryCode(); return { f: f.code, s: await (await rc()).status(), dropped: await (await rc()).drop(), then: (await K.sameOrigin("POST", "/api/sync/v1/e2e/chain", window.kept)).status, late: await (await rc()).status() }`);
    ok(J(r.ok) === J({ f: "unconfirmed", s: { has: [], left: ["files"] }, dropped: "begun", then: 201, late: null }) && J([(await opens(sixth)).ok, (await opens(seventh)).ok]) === J([[0, "recovery_failed"], [1, "enough"]]), "nor one whose request got no answer: stored later, it is the one that opens the drive, as was said", r);
    // (nor is it the old one that is kept, where a newer one is made and given up while that isn't known)
    const eighth = (await one.run(`return (await load()).recoveryCode().begin()`)).ok;
    r = await one.run(`window.lost = window.hold = false; const c = (await load(${lostAnswer})).recoveryCode(), f = await code(() => c.finish(${J(eighth)})), rc = async () => (await load()).recoveryCode(), ninth = await (await rc()).begin(); const dropped = await (await rc()).drop(), s = await (await rc()).status(); await (await rc()).finish(ninth); return { f: f.code, dropped, s, after: await (await rc()).status() }`);
    ok(J(r.ok) === J({ f: "unconfirmed", dropped: "begun", s: { has: [], left: ["files"] }, after: null }) && J((await opens(eighth)).ok) === J([0, "recovery_failed"]), "a newer code made after one whose request got no answer can't be given up either: the old one may be dead by then", r);
    // (two tabs, each with its own copy of the keys: one shows a new code, or asks what became of one, and the other ends that)
    r = await one.run(`const rc = async () => (await load()).recoveryCode(), a = await rc(), code1 = await a.begin(), b = await rc();
      const gaveUp = [await b.status(), await b.drop(), await code(() => a.finish(code1)), await a.drop()].map((x) => x?.code ?? x);
      const code2 = await a.begin(); const c = await rc(); await c.status(); await b.finish(code2);
      const finished = [await a.finish(code2), await a.drop(), await c.drop(), (await code(async () => (await rc()).finish(code1))).code, await (await rc()).drop()];
      return { gaveUp, finished, code1, code2 }`);
    ok(J(r.ok?.gaveUp) === J([{ has: [], left: ["files"] }, "dropped", "none", "none"]), "a new code given up in another tab: finishing it here says that nothing is being replaced, not that it is in use", r);
    ok(J(r.ok?.finished) === J([[], "used", "used", "none", "none"]), "and one that another tab put in use: finishing it here is done, and keeping the old one says that the new one is in use", r);
    ok(J([(await opens(r.ok.code1)).ok, (await opens(r.ok.code2)).ok]) === J([[0, "recovery_failed"], [1, "enough"]]), "as a recovery finds");
    // (two things, and a code begun for the files only: one tab tries it, or only looks, and another ends it)
    r = await one.run(`window.down = window.deaf = false; const only = async () => (await load()).recoveryCode(), out = [];
      { const code1 = await (await only()).begin(), a = await rc(); await a.status(); window.deaf = true; const f = await code(() => a.finish(code1)); window.deaf = false;
        out.push([f.message, await (await rc()).status(), await a.drop(), await a.finish(code1)]); }
      { const code1 = await (await only()).begin(), a = await rc(); window.deaf = true; const f = await code(() => a.finish(code1)); window.deaf = false;
        out.push([f.message, await (await rc()).status(), await a.drop()]); }
      { const code1 = await (await only()).begin(), b = await rc(); await b.status(); const left = await (await rc()).finish(code1); out.push([left, await b.drop(), await b.finish(code1)]); }
      { const code1 = await (await only()).begin(), b = await rc(); await b.status(); const left = await (await only()).finish(code1); out.push([left, await b.drop(), await b.finish(code1)]); }
      { const code1 = await (await only()).begin(), b = await rc(); await b.status(); out.push([await (await only()).drop(), await b.drop(), (await code(() => b.finish(code1))).code]); }
      return out`);
    ok(J(r.ok?.slice(0, 2)) === J([["lost", null, "used", []], ["lost", null, "used"]]), "a code tried in one tab, its last answer lost, and found to be in use in another: the first says so too", r);
    ok(J(r.ok?.[2]) === J([[], "used", []]), "one that a tab only looked at as it was for the files alone, finished for both in another: it says that it is in use", r);
    ok(J(r.ok?.slice(3)) === J([[[], "used", ["hosts"]], ["dropped", "none", "none"]]), "in use for the files alone: never said to be in use for nothing, and what it doesn't open is said; given up in the other tab: in use for nothing", r);
    // (refused: nothing has it, or will)
    r = await one.run(`const c = (await load(via((m, p) => m === "POST" && p.endsWith("/e2e/chain") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined))).recoveryCode(), f = await code(async () => c.finish(await c.begin())); return [f.code, await c.drop(), await c.drop()]`);
    ok(J(r.ok) === J(["sign_in", "dropped", "none"]), "one that was refused can be given up, once", r);
    r = await one.run(`const c = (await load()).recoveryCode(); await c.begin(); const n = (await stores()).pending.length; await K.forgetKeys(acct); return [n, (await stores()).pending.length]`);
    ok(J(r.ok) === J([1, 0]), "keys forgotten here: a code being replaced too", r);
  }

  // ---- "no chain", from a server that had one
  {
    const A = acct(4), vid = await volume(A), one = await open(await site(A), vid);
    await begin(one);
    const none = `via((m, p) => p.includes("/e2e/chain") ? { status: 200, json: { account: acct, aud: "https://dev.sagebrush.space", entries: [] } } : undefined)`;
    r = await one.run(`await K.forgetKeys(acct); return K.DeviceKeys.create("one", acct, ${none})`);
    ok(r.code === "keys_gone", "an account whose chain was seen here isn't begun again when the server says it has none", r);
    r = await one.run(`await K.resetDevice(acct); return K.DeviceKeys.create("one", acct, ${none})`);
    ok(r.code === "keys_gone", "nor one whose drive's key was seen here", r);
    r = await one.run(`return [await K.DeviceKeys.standing(acct, ${none}), await K.DeviceKeys.standing(acct)]`);
    ok(J(r.ok) === J(["gone", "exists"]), "and it's told apart from an account with none yet", r);
    const fresh = await open(await site(acct(5)), vid);
    r = await fresh.run(`const s = await K.DeviceKeys.standing(acct); return { s, n: (await K.DeviceKeys.create("one", acct)).keys.device.id.length }`);
    ok(r.ok?.s === "none" && r.ok.n === 26, "(where nothing was seen, it is)", r);
  }

  // ---- My files' drive is the account's only once its key is stored
  {
    const A = acct(7), one = await open(await site(A), null), two = await open(await site(A), null);
    const drive = `window.client = new CloudClient("", { device: () => drive.device() }); client.account = ${J(createHash("sha256").update("sagebrush-account\n" + A).digest("hex"))}; window.drive = new DriveKeys({ account: ${J(A)}, core: mockCore, client, chunk: async () => ({ ...K, VolumeKeys, openAll, sealAgain, unfinished }) });
      window.calls = []; window.answer = null; const real = window.fetch; window.fetch = async (u, i) => { const m = i?.method ?? "GET", p = new URL(String(u), location.href).pathname; if (m !== "GET") calls.push(m + " " + p.replace(/[a-z2-7]{26}/, "V")); const a = m === "PUT" && p.includes("/e2e/volume-key/") ? answer : null; return a ? new Response(JSON.stringify(a.json), { status: a.status, headers: { "content-type": "application/json" } }) : real(u, i); };
      window.tries = async (own) => { try { const o = await drive.open(own); return { vid: o.vid, repo: !!o.repo }; } catch (e) { return { need: e.need ?? null, code: e.code ?? null }; } };`;
    // (a drive the account had before its key chain, whose key isn't in it)
    const before = (await one.run(`${drive} const { config } = await mockCore.newVolume(), b64 = btoa(String.fromCharCode(...config)), h = new Uint8Array(await crypto.subtle.digest("SHA-256", config)); const { vid } = await client.createVolume({ sealed_meta: "", config: b64, key_commitment: hex(h) }); return [vid, await client.claimOwnVolume(vid), await client.ownVolume()]`)).ok;
    ok(before?.[0] === before?.[1] && before?.[0] === before?.[2], "(a drive from before the key chain is the account's own)", before);
    r = await one.run(`calls.length = 0; return [await drive.need(), await tries(null), calls]`);
    ok(J(r.ok) === J(["setup", { need: "setup", code: null }, []]), "no keys yet: My files asks to be set up, and nothing is made", r);
    r = await one.run(`const m = await K.DeviceKeys.create("one", acct); await m.confirm(); return client.ownVolume()`);
    ok(r.ok === null, "with a key chain, that drive isn't the account's own any more", r);
    r = await one.run(`calls.length = 0; answer = { status: 503, json: {} }; const a = await tries(null), own1 = await client.ownVolume(); answer = { status: 401, json: { error: "fresh_auth_required" } }; const b = await tries(null), own2 = await client.ownVolume(); return { a, own1, b, own2, calls: [...calls] }`);
    ok(r.ok?.a.need === null && r.ok.own1 === null && r.ok.b.need === "sign_in" && r.ok.own2 === null && r.ok.calls.filter((c) => /\/volumes$/.test(c)).length === 1, "its key couldn't be stored, or the sign-in isn't recent: not the account's drive yet, and no second one is made", r);
    r = await one.run(`calls.length = 0; answer = null; const o = await tries(null); return { o, own: await client.ownVolume(), calls, again: await tries(o.vid) }`);
    ok(r.ok?.o.repo && r.ok.own === r.ok.o.vid && r.ok.again.repo && r.ok.calls.length === 2 && r.ok.calls[0].startsWith("PUT ") && r.ok.calls[0].includes("/e2e/volume-key/"), "then its key is stored first, and it is claimed after; and it opens again", r);
    const mine = r.ok?.own;
    ok(!!mine && mine !== before?.[0], "and it is another than the drive from before, which nothing asks about", { r, before });
    r = await one.run(`const c = (await load()).recoveryCode(); await c.finish(await c.begin()); const due = await chain(); const o = await tries(${J(mine)}); for (let i = 0; i < 100 && (await chain()).length < 3; i++) await new Promise((k) => setTimeout(k, 50)); await drive.finish(); return { due, repo: o.repo, chain: await chain(), left: drive.unfinished, ofCode: drive.ofCode }`);
    ok(J(r.ok) === J({ due: ["genesis", "replace-recovery"], repo: true, chain: ["genesis", "replace-recovery", "epoch"], left: null, ofCode: false }), "a new recovery code whose epoch isn't begun: opening My files does that", r);
    r = await one.run(`const k = await client.claimOwnVolume(${J(before?.[0])}).then((v) => v, (e) => e.status + " " + e.code); return [k, await client.ownVolume(), (await client.head(${J(before?.[0])})).generation]`);
    ok(r.ok?.[0] === "409 conflict" && r.ok[1] === mine && r.ok[2] === 0, "that one can't be the account's again, and is still stored", r);
    r = await one.run(`const { config, key } = await mockCore.newVolume(), h = new Uint8Array(await crypto.subtle.digest("SHA-256", config)); const { vid } = await client.createVolume({ sealed_meta: "", config: btoa(String.fromCharCode(...config)), key_commitment: hex(h) }); await new VolumeKeys(await load()).store(vid, key); return [await client.claimOwnVolume(vid), await client.ownVolume()]`);
    ok(J(r.ok) === J([mine, mine]), "nor can one made later, whose key is in the chain: the first stays", r);
    r = await two.run(`${drive} return [await drive.need(), await tries(${J(mine)}), calls]`);
    ok(J(r.ok) === J(["approve", { need: "approve", code: null }, []]), "another browser asks to be approved, and changes nothing", r);
  }

  // ---- the waiting list, as a browser asks for it
  {
    const A = acct(6), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    await begin(one);
    r = await one.run(`return (await load()).waitingEnrollments()`);
    ok(J(r.ok) === J([]), "no browser waits", r);
    const start = async () => (await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); return en.session`)).ok;
    const waits = async (want) => { let r; for (let i = 0; i < 40; i++) { r = await one.run(`return (await load()).waitingEnrollments()`); if (J(r.ok) === J(want)) return true; await new Promise((ok) => setTimeout(ok, 100)); } return r; };
    const first = await start();
    ok(!!first && (await waits([first])) === true, "one that asks is seen by the account's others");
    await two.run(`await en.cancel(); return 1`);
    r = await waits([]);
    ok(r === true, "and not once it gave up", r);
    r = await two.run(`let sent = 0; try { await K.DeviceKeys.enroll("two", acct, async (m, p, x) => { const r = await K.sameOrigin(m, p, x); if (m === "POST" && p.endsWith("/1")) { sent = r.status; throw new Error("no answer"); } return r; }); } catch { return sent; }`);
    ok(r.ok === 201 && (await waits([])) === true, "nor one whose request got no answer", r);
    const lost = await start();
    r = await waits([lost]);
    // (as after a reload: nobody there gave the earlier one up)
    const s = await start(), only = await waits([s]);
    ok(r === true && s !== lost && only === true, "one that begins again waits once, with its last try", [r, only]);
    await one.run(`window.ap = await (await load()).approveEnrollment(${J(s)}, { pollMs: 50 }); return 1`);
    ok(J((await one.run(`return (await load()).waitingEnrollments()`)).ok) === J([]), "and not once one of them has answered");
    {
      // (what it says as it gives up is lost too: the first try still waits when the browser is one of the account's)
      const three = await open(await site(A), vid), was = (await one.run(`return (await load()).waitingEnrollments()`)).ok;
      r = await three.run(`try { await K.DeviceKeys.enroll("three", acct, async (m, p, x) => { if (m === "POST" && p.endsWith("/2")) throw new Error("no request"); const r = await K.sameOrigin(m, p, x); if (m === "POST") throw new Error("no answer"); return r; }); } catch (e) { return String(e.message); }`);
      const its = ((await one.run(`return (await load()).waitingEnrollments()`)).ok ?? []).filter((x) => !was.includes(x));
      await enroll(one, three, "three");
      const theirs = (await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); return en.session`)).ok;
      const list = async () => [(await one.run(`return (await load()).waitingEnrollments()`)).ok, (await three.run(`return (await load()).waitingEnrollments()`)).ok];
      const now = await list();
      await three.reload();
      const later = await list();
      ok(r.ok === "no answer" && its.length === 1 && [now, later].every(([a, b]) => a?.includes(its[0]) && a.includes(theirs) && b && !b.includes(its[0]) && b.includes(theirs)), "a browser's own first try, its answer lost, still waits once it is approved: the others are told, it isn't, after a reload either; and it is told of another's", { r, its, theirs, now, later });
    }
    r = await one.run(`const k = await load(), out = []; for (const seq of [1000, 0]) { const real = k.t; k.t = async (m, p, ...a) => { const r = await real(m, p, ...a); return { ...r, json: { ...r.json, seq } }; }; await k.waitingEnrollments(); out.push(k.behind); k.t = real; } await k.waitingEnrollments(); return [...out, k.behind];`);
    ok(J(r.ok) === J([true, false, false]), "asking also tells whether the account's devices changed since this one read them", r);
  }
  // ---- the hosts' saved copies, as a browser is removed that sealed them
  {
    const A = acct(33), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    const db = await C.mf.getD1Database("SHARE_DB", "sync"), HOST = (c) => c.repeat(26), COPY = (c) => "v_" + c.repeat(22), pw = (c) => c.repeat(42) + "A";
    const has = (c) => db.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?1, ?2, ?3, 1)").bind(COPY(c), A, HOST(c)).run();
    const code = (await begin(one)).ok, id = await enroll(one, two, "two");
    await two.run(`return opened()`);
    /** what a page does for a copy: `c` its letter */
    const copy = (f, c) => `await copyKeys({ account: id, chunk: async () => window, undecided: async () => false }).${f}(${J(HOST(c))}, ${J(COPY(c))}${f === "seal" ? ", " + J(pw(c)) : ""})`;
    const by = async (b, f, c) => { const r = await b.run(`window.DeviceKeys = K.DeviceKeys; const id = await (await fetch("/account")).text(); return ${copy(f, c)}`); return r.ok ?? r.code; };
    const sealed = async () => Object.fromEntries((await one.run(`return (await (await fetch("/api/sync/v1/e2e/volume-key")).json()).volumes`)).ok.map((v) => [v.vid[2], v.epoch]));
    const S = `sealAgain(k, t).then(({ left, why, copies }) => ({ left, why, copies }))`;
    for (const c of ["m", "n", "q"]) await has(c);
    r = [await by(two, "seal", "m"), await by(two, "seal", "n"), await sealed()];
    ok(r[0] === "sealed" && r[1] === "sealed" && r[2].m === 0, "(two copies of hosts, sealed by the second browser and never met by the first)", r);
    // (one of them doesn't open just now, and a third is sealed as the entry is on its way)
    await two.run(`window.go = async () => { const id = await (await fetch("/account")).text(); window.DeviceKeys = K.DeviceKeys; return ${copy("seal", "q")}; }; return 1`);
    // (`refused`: a removal that isn't sent, what it says, and that the account's chain, browsers and keys are as they were)
    const refused = async (t, gone) => {
      const was = [(await one.run(`return [await chain(), await names()]`)).ok, await sealed()];
      const r = await one.run(`${t} const at = Date.now(), no = await removeBrowser(await load(t), ${J(gone)}).then(() => "removed", (e) => [e.code, e.message, e.own, e.folders, e.over]); return { no, ms: Date.now() - at }`);
      return { ...r.ok, ...(r.code ? r : {}), same: J([(await one.run(`return [await chain(), await names()]`)).ok, await sealed()]) === J(was) };
    };
    const NO = "some volumes' keys couldn't be brought along, so nothing was changed";
    const noN = `if (m === "GET" && p.endsWith(${J("/volume-key/" + COPY("n"))})) return { status: 503, json: {} };`;
    r = await refused(`const t = via(async (m, p) => { ${noN} });`, id);
    ok(J(r.no) === J(["keys_left", NO, false, 1, 0]) && r.same && J((await one.run(`return names()`)).ok) === J(["one", "two"]), "a copy that doesn't open before a removal: the browser isn't removed, nothing is changed, and it says that one folder's key is why", r);
    one.run(`window.t = via(async (m, p) => { ${noN} if (m === "POST" && p.endsWith("/e2e/chain")) { window.wait = true; while (window.wait) await new Promise((r) => setTimeout(r, 20)); } }); const k = window.k = await load(t); await removeBrowser(k, ${J(id)}, { anyway: true }); return 1`).then((x) => { r = x; });
    r = null;
    for (let n = 0; n < 300 && !(await one.run(`return !!window.wait`)).ok; n++) await new Promise((x) => setTimeout(x, 50));
    const between = (await two.run(`return go()`)).ok;
    await one.run(`window.wait = false; return 1`);
    for (let n = 0; n < 300 && !r; n++) await new Promise((x) => setTimeout(x, 50));
    ok(between === "sealed" && r?.ok === 1 && J((await one.run(`return names()`)).ok) === J(["one"]), "…by the person's word it is removed without that key", r);
    r = await one.run(`return ${S}`);
    ok(r.ok?.left === 0 && J(r.ok.copies?.map((x) => [x.vid[2], x.why]).sort()) === J([["n", "failed"], ["q", "unseen"]]) && (await sealed()).m === 1, "one that this browser had never met is sealed again; the one that didn't open and the one sealed meanwhile are each said by itself, and My files is finished", [r, await sealed()]);
    ok(J((await one.run(`return opened()`)).ok) === J({ mk: true, current: true }) && (await by(one, "open", "m")) === pw("m") && (await by(one, "open", "n")) === "older_epoch_unseen", "…My files opens, and so does the one; a copy that waits is still refused");
    // (the recovery code, with those two waiting)
    const three = await open(await site(A), vid);
    r = await three.run(`const x = await K.DeviceKeys.recover(${J(code)}, "three", acct, (y) => openAll(y)), k = x, t = K.sameOrigin; return { s: await ${S}, o: await opened() }`);
    ok(r.ok?.s.left === 0 && r.ok.s.copies?.length === 2 && J(r.ok.o) === J({ mk: true, current: true }) && (await by(three, "open", "m")) === pw("m"), "the recovery code while a copy waits: My files is whole, and the other copy opens", r);
    ok((await by(three, "open", "n")) === "older_epoch_unseen" && (await by(three, "seal", "n")) === "sealed" && (await by(one, "seal", "q")) === "sealed" && (await by(three, "open", "q")) === pw("q"), "…each put right by a browser that its host gave the password", await sealed());
    // (a site that doesn't answer about the volumes)
    const four = await open(await site(A), vid), id4 = await enroll(one, four, "four");
    const silent = `const t = via((m, p) => m === "GET" && p.endsWith("/e2e/volume-key") ? new Promise(() => {}) : undefined);`;
    r = await refused(silent, id4);
    ok(J(r.no) === J(["keys_left", NO, false, 0, 0]) && r.ms >= 14000 && r.ms < 30000 && r.same && (await one.run(`return names()`)).ok.includes("four"), "a site that doesn't say which there are: some seconds later the browser isn't removed, nothing is changed, and that is said", r);
    r = await one.run(`${silent} const at = Date.now(); await removeBrowser(await load(t), ${J(id4)}, { anyway: true }); return Date.now() - at`);
    ok(r.ok >= 14000 && r.ok < 30000 && !(await one.run(`return names()`)).ok.includes("four"), "…by the person's word it is removed, some seconds later", r);
    // (a site that fails once, for the list and for a copy: each is asked once more, in the same look)
    await has("s"); const put5 = await by(three, "seal", "s"), five = await open(await site(A), vid), id5 = await enroll(one, five, "five");
    r = await one.run(`const n = {}, t = via((m, p) => { const k = p.endsWith("/e2e/volume-key") ? "list" : p.endsWith(${J("/volume-key/" + COPY("s"))}) ? "copy" : null; if (m !== "GET" || !k) return; n[k] = (n[k] ?? 0) + 1; return n[k] === 1 ? { status: 503, json: {} } : undefined; }); await removeBrowser(await load(t), ${J(id5)}); return n`);
    const met5 = (await one.run(`const k = await load(), t = K.sameOrigin; return ${S}`)).ok?.copies?.map((x) => x.vid[2]) ?? null;
    ok(put5 === "sealed" && r.ok?.list === 2 && r.ok.copy === 2 && !met5?.includes("s") && (await sealed()).s === (await sealed()).m, "a site that fails once before a removal: asked once more, and the copy is sealed again after it", [put5, r, met5, await sealed()]);
    // (a new recovery code: its epoch begins with every key that can be opened, also a copy's that this browser never met, and not while one doesn't open just now)
    // (what the last removal left is put right first, by one that has met them all)
    await three.run(`const k = await load(), t = K.sameOrigin; return ${S}`);
    await has("r");
    const put = await by(three, "seal", "r"), was = (await one.run(`return (await chain()).length`)).ok, last = (await sealed()).m;
    r = await one.run(`const c = (await load()).recoveryCode(); await c.finish(await c.begin()); const t = via((m, p) => m === "GET" && p.endsWith(${J("/volume-key/" + COPY("m"))}) ? { status: 503, json: {} } : undefined), k = await load(t); return { s: await ${S}, chain: (await chain()).slice(${was}), o: await opened() }`);
    const kept = await sealed();
    ok(put === "sealed" && r.ok?.s.left === 1 && r.ok.s.why === "failed" && J(r.ok.chain) === J(["replace-recovery"]) && J(r.ok.o) === J({ mk: true, current: true }) && Object.values(kept).every((x) => x === last), "a new recovery code, while a host's copy doesn't open just now: the code is in use, its epoch isn't begun without that key, and it's said that this isn't finished", [put, r, last, kept]);
    r = await one.run(`const k = await load(), t = K.sameOrigin; return { s: await ${S}, chain: (await chain()).slice(${was}), o: await opened() }`);
    const then = await sealed();
    ok(J(r.ok?.s) === J({ left: 0 }) && J(r.ok.chain) === J(["replace-recovery", "epoch"]) && J(r.ok.o) === J({ mk: true, current: true }) && Object.keys(then).length === Object.keys(kept).length && Object.values(then).every((x) => x === last + 1) && (await by(three, "open", "m")) === pw("m") && (await by(three, "open", "r")) === pw("r"), "…the next look begins it, with My files' key and every copy's, also of one never met here", [r, last, then]);
    // (locked out: one that came in with the code, and sealed a copy that no other browser has met)
    const L = acct(34), its = await volume(L), own = await open(await site(L), its), they = await open(await site(L), its), old = (await begin(own)).ok;
    await db.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?1, ?2, ?3, 1)").bind(COPY("u"), L, HOST("u")).run();
    const theirs = (await they.run(`const x = await K.DeviceKeys.recover(${J(old)}, "they", acct, (y) => openAll(y)); await sealAgain(x); return x.device.id`)).ok;
    const by2 = await by(they, "seal", "u");
    r = await own.run(`const k = await load(), x = await k.lockOut({ id: ${J(theirs)}, name: "they" }, (id) => removeBrowser(k, id)), s = await sealAgain(await load()); return { removed: x.removed, left: s.left, copies: s.copies, names: await names() }`);
    ok(by2 === "sealed" && J(r.ok) === J({ removed: [theirs], left: 0, names: ["one"] }) && (await by(own, "open", "u")) === pw("u") && (await by(they, "open", "u")) !== pw("u"), "a browser locked out that alone had sealed a host's copy: the copy opens after, for the one that stays only", [by2, r]);
    // (a site without the store for saved folders and without any setting of it, as one that never had them; and as one that lost them
    //  with a folder saved there, which this browser has never met)
    const N = acct(41), W = acct(42), nVid = await volume(N), wVid = await volume(W);
    await db.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?1, ?2, ?3, 1)").bind(COPY("w"), W, HOST("w")).run();
    const w1 = await open(await site(W), wVid), w2 = await open(await site(W), wVid), wCode = (await begin(w1)).ok, wId = await enroll(w1, w2, "two"), wPut = await by(w2, "seal", "w");
    const X = acct(43), xVid = await volume(X);
    await db.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?1, ?2, ?3, 1)").bind(COPY("x"), X, HOST("x")).run();
    const x1 = await open(await site(X), xVid), x2 = await open(await site(X), xVid), xCode = (await begin(x1)).ok, xId = await enroll(x1, x2, "two"), xPut = [await by(x1, "seal", "x"), await by(x1, "open", "x")];
    const folders = `(await fetch("/api/drive/v1/hosts")).status`, there = (await w1.run(`return ${folders}`)).ok;
    await C.rebind({}, false);
    const n1 = await open(await site(N), nVid), n2 = await open(await site(N), nVid);
    await begin(n1);
    const nId = await enroll(n1, n2, "two"), goes = (x) => `const at = Date.now(), no = await removeBrowser(await load(), ${J(x)}).then(() => null, (e) => [e.code, e.message]), ms = Date.now() - at, s = await sealAgain(await load());
      const epochs = (await (await fetch("/api/sync/v1/e2e/volume-key")).json()).volumes.map((v) => v.epoch); return { no, soon: ms < 5000, left: s.left, copies: s.copies ?? null, epochs, names: await names(), o: await opened(), ops: (await chain()).slice(-1) }`;
    const went = (folders) => J({ no: null, soon: true, left: 0, copies: null, epochs: Array(1 + folders).fill(1), names: ["one"], o: { mk: true, current: true }, ops: ["remove"] });
    r = await n1.run(goes(nId));
    ok(J(r.ok) === went(0), "a site that has no place for saved folders and no setting of one: a browser is removed at once, and nothing is left to do", r);
    r = await w1.run(goes(wId));
    const none = (await w1.run(`return ${folders}`)).ok;
    ok(wPut === "sealed" && there !== 404 && none === 404 && J(r.ok) === went(1) && (await by(w1, "open", "w")) === pw("w"), "a folder was saved there, and that place and its settings are gone: the same, and the folder's key goes along", [wPut, there, none, r]);
    // (removed there without the folder's key, by the person's word: what is left is found once the place is back)
    const xEpochs = `Object.fromEntries((await (await fetch("/api/sync/v1/e2e/volume-key")).json()).volumes.map((v) => [v.vid === vid ? "own" : "folder", v.epoch]))`;
    r = await x1.run(`const t = via((m, p) => m === "GET" && p.endsWith(${J("/volume-key/" + COPY("x"))}) ? { status: 503, json: {} } : undefined), no = await removeBrowser(await load(t), ${J(xId)}).then(() => null, (e) => e.code), same = ${xEpochs};
      await removeBrowser(await load(t), ${J(xId)}, { anyway: true }); const s = await sealAgain(await load()); return { no, same, left: s.left, names: await names(), then: ${xEpochs}, due: (await unfinished(await load())).length }`);
    ok(J(xPut) === J(["sealed", pw("x")]) && J(r.ok) === J({ no: "keys_left", same: { own: 0, folder: 0 }, left: 0, names: ["one"], then: { own: 1, folder: 0 }, due: 1 }), "a browser removed there without the folder's key, by the person's word: My files is whole, and the folder is still to do", [xPut, r]);
    await C.rebind({}, true);
    r = await x1.run(`const s = await sealAgain(await load()); return { left: s.left, copies: s.copies ?? null, then: ${xEpochs}, due: (await unfinished(await load())).length }`);
    const x3 = await open(await site(X), xVid), xIn = await x3.run(`const k = await K.DeviceKeys.recover(${J(xCode)}, "three", acct, (y) => openAll(y)), s = await sealAgain(k); return { left: s.left, copies: s.copies ?? null, ...(await opened()) }`);
    ok(J(r.ok) === J({ left: 0, copies: null, then: { own: 1, folder: 1 }, due: 0 }) && J(xIn.ok) === J({ left: 0, copies: null, mk: true, current: true }) && (await by(x3, "open", "x")) === pw("x"), "…once the place is back, the next look seals the folder's key too, and the recovery code opens the folder", [r, xIn]);
    const w3 = await open(await site(W), wVid);
    r = await w3.run(`const k = await K.DeviceKeys.recover(${J(wCode)}, "three", acct, (y) => openAll(y)), s = await sealAgain(k); return { left: s.left, copies: s.copies ?? null, ...(await opened()) }`);
    ok(J(r.ok) === J({ left: 0, copies: null, mk: true, current: true }) && (await by(w3, "open", "w")) === pw("w"), "…and once they are back, a browser new to the account opens My files and the folder", r);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close?.();
  for (const s of servers) s.close();
  await C.stop?.();
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
