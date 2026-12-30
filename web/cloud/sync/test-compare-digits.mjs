// ci: web-sync.13 order=66 chrome
// Two of an account's browsers compared by six digits (web/workspace/e2e/compare.mjs, compare-run.ts; on the server
// web/sync/e2e-compare.ts), in headless Chromium with real keys against the sync server in Miniflare: the digits are the same
// on both sides, and only the browser to be confirmed is given them; how often they may be typed, and how many runs there may
// be; which browser may confirm which; a key chain that moves on; a message changed on its way; and that an enrollment and a
// comparison never take each other's messages.
//   CHROME=google-chrome node web/cloud/sync/test-compare-digits.mjs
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
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const acct = (n) => `9b7f0000-20${String(n).padStart(2, "0")}-4e2e-8e2e-e2e2e2e2e2${String(n).padStart(2, "0")}`;
const ACCOUNTS = Array.from({ length: 24 }, (_, i) => acct(i + 1));
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const C = await startCloud({ accounts: ACCOUNTS, cloud: true, bindings: { SYNC_E2E: "1", ...R2 } });

const dir = mkdtempSync(join(tmpdir(), "sb-compare-")), entry = join(dir, "entry.ts"), ws = join(here, "../../workspace");
writeFileSync(entry, [
  `export * as K from ${J(join(process.env.SB_KEYS_FROM ?? ws, "e2e", "device-keys.ts"))};`,
  `export { VolumeKeys, openAll, sealAgain } from ${J(join(ws, "e2e", "volume-keys.ts"))};`,
  `export { DriveKeys } from ${J(join(ws, "my-files-keys.ts"))};`,
  `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`,
  `export * as Q from ${J(join(process.env.SB_KEYS_FROM ?? ws, "e2e", "compare-run.ts"))};`,
  `export * as M from ${J(join(process.env.SB_KEYS_FROM ?? ws, "e2e", "compare.mjs"))};`,
  `export * as W from ${J(join(ws, "e2e", "enroll-wire.ts"))};`,
  `export { b64, random } from ${J(join(ws, "e2e", "core", "sealed-prims.mjs"))};`,
  `export { newId } from ${J(join(ws, "fleet", "core", "bytes.mjs"))};`,
  `export { accountHash } from ${J(join(here, "../../sync-protocol/protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.why ?? e?.code ?? String(e?.stack ?? e), message: String(e?.message), removed: e?.removed, lost: e?.lost }; } };
window.hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
window.KEY = new Uint8Array(64).fill(7);
window.acct = e2eAccountOf(await accountHash(await (await fetch("/account")).text()));
window.load = (t) => K.DeviceKeys.load(acct, t);
window.chain = async () => (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).entries.map((e) => JSON.parse(e).body.op);
window.opened = async (t) => { const k = await load(t), o = await new VolumeKeys(k, t).open(vid); return { mk: hex(o.mk) === hex(KEY), boxed: k.boxed }; };
window.via = (f) => async (m, p, b) => (await f(m, p, b)) ?? K.sameOrigin(m, p, b);
window.sent = []; window.told = via((m, p) => { if (m !== "GET") sent.push(m + " " + p); });
window.at = (s, f, ...a) => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const d = r.result, tx = d.transaction(s, "readwrite"), q = tx.objectStore(s)[f](...a); tx.oncomplete = () => { d.close(); ok(q.result); }; tx.onabort = () => { d.close(); no(tx.error); }; }; });
window.keysOf = async () => { const out = {}; for (const s of ["devices", "pins", "pending"]) out[s] = (await at(s, "getAllKeys")).length; return out; };
window.row = () => at("devices", "get", acct);
window.said = async (r) => { const f = async (x) => x instanceof CryptoKey ? [x.type, x.algorithm.name, x.extractable].join(" ") : ArrayBuffer.isView(x) ? hex(x) : x && typeof x === "object" ? Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, v]) => [k, await f(v)]))) : x; return JSON.stringify(await f(r)); };
window.ready = true;</script>`;

const servers = [];
async function site(account) {
  const cookie = await C.signIn(account);
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), chunks = [];
    if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    if (u.pathname === "/account") return res.writeHead(200).end(account);
    if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
    for await (const c of req) chunks.push(c);
    const r = await C.fetchAt(C.url, u.pathname + u.search, { method: req.method, headers: { cookie, origin: C.url, ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith("x-") || k === "authorization")), ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
const volumes = await C.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
let made = 0;
async function volume(account) {
  const vid = "abcdefghijklmnopqrstuvwxyz"[made++].repeat(26), owner = createHash("sha256").update("sagebrush-account\n" + account).digest("hex");
  const r = await volumes.get(volumes.idFromName("vol:" + vid)).create({ vid, owner, device: "one", sealed_meta: "", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
  if (r.ok?.generation !== 0) throw new Error("no volume: " + J(r));
  return vid;
}
const B = await browser();
/** A browser of its own. */
const open = async (url, vid) => {
  const P = await B.tab();
  const go = async () => { await P.send("Page.navigate", { url: "about:blank" }); await P.send("Page.navigate", { url }); await P.until(`window.ready === true`, 15000); await P.ev(`window.vid = ${J(vid)}`); };
  await go();
  return { run: (body) => P.ev(`code(async () => { ${body} })`), reload: go };
};
const begin = (b, name = "one", t = "K.sameOrigin") => b.run(`const m = await K.DeviceKeys.create(${J(name)}, acct, ${t}); await m.confirm(); await new VolumeKeys(m.keys).store(vid, KEY); return m.recoveryCode`);
const recover = (b, code, t = "K.sameOrigin") => b.run(`const r = await K.DeviceKeys.recover(${J(code)}, "back", acct, (r) => openAll(r), ${t}); await r.confirm(); await sealAgain(r.keys); return r.recoveryCode`);
/** An approval up to the new browser's last step; `t`: the new one's requests. */
const toLast = async (had, fresh, name, t = "K.sameOrigin") => {
  const s = await fresh.run(`window.en = await K.DeviceKeys.enroll(${J(name)}, acct, ${t}); return en.session`);
  if (!s.ok) return s;
  await had.run(`window.ap = await (await load()).approveEnrollment(${J(s.ok)}, { pollMs: 50 }); return 1`);
  const there = await fresh.run(`return en.code({ pollMs: 50 })`), at = await had.run(`return ap.code({ pollMs: 50 })`);
  if (!there.ok || there.ok !== at.ok) throw new Error("the digits: " + J([there, at]));
  await had.run(`await ap.approve(); window.added = ap.complete({ pollMs: 50, waitMs: 4000 }).catch((e) => ({ device: null, code: e.code })); return 1`);
  return await fresh.run(`en.confirmCode(${J(there.ok)}); await en.approved({ pollMs: 50 }); return "sent"`);
};
const enroll = async (had, fresh, name) => { const r = await toLast(had, fresh, name); if (!r.ok) return r; const f = await fresh.run(`await en.finish({ pollMs: 50 }); return 1`), d = await had.run(`return (await added).device`); return f.ok ? d : f; };
const new_ = async (n) => { const A = acct(n), vid = await volume(A); return { A, b: async () => open(await site(A), vid), seam: async (v) => (await C.fetchAt(C.url, "/__test/e2e?account=" + A, { method: "POST", body: J(v) })).json() }; };
/** One account's first browser and others that it approved; each with its device's id. */
const some = async (n, names) => { const X = await new_(n), one = await X.b(); X.code = (await begin(one)).ok; X.one = one; for (const x of names) { X[x] = await X.b(); X[x].id = (await enroll(one, X[x], x)).ok; if (!X[x].id) throw new Error("not approved: " + x); } one.id = (await one.run(`return (await load()).device.id`)).ok; return X; };
const POLL = "pollMs: 200";
const show = (n, t = "") => n.run(`window.shown = await Q.Shown.start(await load(), { ${POLL}${t && `, t: ${t}`} }); window.digits = shown.digits().then((ok) => ({ ok }), (e) => ({ code: e.code })); return 1`);
const ask = (e, id, t = "", more = "") => e.run(`window.asked = await Q.Asked.start(await load(), ${J(id)}, { ${POLL}${t && `, t: ${t}`}${more} }); return "begun"`);
const digits = (n) => n.run(`return digits`).then((r) => r.ok);
const check = (e, typed) => e.run(`return asked.check(${J(typed)})`).then((r) => r.ok ?? r);
/** A run up to the digits: what E and N got. */
const both = async (e, n, more) => { const s = await show(n); if (!s.ok) return { e: s }; const [a, d] = await Promise.all([ask(e, n.id, "", more), digits(n)]); return { e: a, d: d.ok?.digits, n: d }; };
const other = (d, k = 1) => String((Number(d) + k) % 1000000).padStart(6, "0");

const parts = {
  async run() {
    let r;
    const X = await some(1, ["two", "three"]), { one, two, three } = X, before = await one.run(`return [await chain(), (await (await load()).chain(true)).currentEpoch]`);
    r = await both(one, two);
    ok(r.e.ok === "begun" && /^[0-9]{6}$/.test(r.d) && r.n.ok.by.id === one.id && r.n.ok.by.name === "one", "CD-1: both pressed: the browser to be confirmed has six digits to show, and which browser asks", r);
    const holds = await one.run(`const seen = new Set(), walk = (x) => typeof x === "string" ? x.includes(${J(r.d)}) : x && typeof x === "object" && !seen.has(x) && (seen.add(x), Object.getOwnPropertyNames(x).some((k) => walk(x[k]))); return [walk(asked), document.documentElement.outerHTML.includes(${J(r.d)}), document.title.includes(${J(r.d)}), Object.keys(asked).some((k) => /digit/i.test(k))]`);
    ok(J(holds.ok) === J([false, false, false, false]), "CD-2: the browser that confirms isn't given the digits: not in what the page has of the run, nor in the page", holds);
    r = [await check(one, "12 34"), await check(one, `${r.d.slice(0, 3)} ${r.d.slice(3)}`), await check(one, r.d)];
    ok(J(r) === J([{ state: "not_six" }, { state: "right" }, { state: "ended", next: "start_again" }]), "CD-3: typed as they are shown, with a space: right, once; what isn't six digits doesn't count", r);
    ok((await two.run(`await shown.ended(); return "over"`)).ok === "over" && J((await one.run(`return [await chain(), (await (await load()).chain(true)).currentEpoch]`)).ok) === J(before.ok), "CD-4: then it's over on the other side too, and the key chain and its epoch are as they were");
    r = await both(one, two);
    const tries = [await check(one, other(r.d)), await check(one, other(r.d, 2)), await check(one, other(r.d, 3)), await check(one, r.d)];
    ok(J(tries) === J([{ state: "wrong", left: 2 }, { state: "wrong", left: 1 }, { state: "ended", next: "start_again" }, { state: "ended", next: "start_again" }]), "CD-5: three wrong typings end the run, and then the right digits are nothing", tries);
    r = await both(one, two);
    const at = await one.run(`return Promise.all([${J(other(r.d))}, ${J(other(r.d, 2))}, ${J(other(r.d, 3))}, ${J(r.d)}].map((x) => asked.check(x)))`);
    ok(at.ok?.filter((x) => x.state === "wrong").length === 2 && at.ok.slice(2).every((x) => x.state === "ended" && x.next === "only_remove"), "CD-6: typed at once they count one by one; after the third run with it, that browser can only be removed", at);
    r = [await ask(one, two.id), await one.run(`return (await Q.whyNot(await load(), ${J(two.id)}))?.code`), await one.run(`return (await Q.whyNot(await load(), ${J(three.id)}))?.code ?? null`)];
    ok(r[0].code === "only_remove" && r[1].ok === "only_remove" && r[2].ok === null, "CD-7: …a fourth isn't begun, and another browser is still asked", r);
    // (dropped after the other browser heard of it: it counts)
    r = await both(one, three);
    await one.run(`asked.cancel(); return 1`);
    r = await one.run(`const x = await at("pending", "get", "D:" + acct); return [x.with[${J(two.id)}], x.with[${J(three.id)}], x.at.length]`);
    ok(J(r.ok) === J([3, 1, 4]), "CD-8: a run that was dropped counts", r);
    await show(two); await show(three);
    r = await one.run(`await at("pending", "put", { role: "D", at: Array(4).fill(Date.now() - 3600e3), with: {} }, "D:" + acct); const k = await load(), go = (id) => Q.Asked.start(k, id, { ${POLL} }).then(() => "begun", (e) => [e.code, Math.round((e.until - Date.now()) / 3600e3)]); return Promise.all([go(${J(two.id)}), go(${J(three.id)})])`);
    ok(r.ok?.filter((x) => x === "begun").length === 1 && r.ok.some((x) => J(x) === J(["tomorrow", 23])), "CD-9: the fifth run of a day is the last, whoever it's with, also where two begin at once; and it's said from when on there are more", r);
    await one.run(`await at("pending", "put", { role: "D", at: Array(5).fill(Date.now() - 25 * 3600e3), with: {} }, "D:" + acct); return 1`);
    ok((await one.run(`return (await Q.whyNot(await load(), ${J(two.id)}))?.code ?? null`)).ok === null, "CD-10: the day after there are runs again");
  },
  async who() {
    const X = await some(2, []), { one } = X, back = await X.b(), third = await X.b();
    await recover(back, X.code); back.id = (await back.run(`return (await load()).device.id`)).ok;
    third.id = (await enroll(back, third, "third")).ok;
    const why = async (e, n, o = "") => (await e.run(`return (await Q.whyNot(await load(), ${J(n.id)}, { ${o} }))?.code ?? null`)).ok;
    let r = [await why(one, back), await why(back, one), await why(back, one, "answered: () => true"), await why(third, back, "answered: () => true"), await why(back, third, "answered: () => true"), await why(one, one), await why(one, { id: "a".repeat(26) })];
    ok(J(r) === J([null, "unanswered", null, "through", "same_code", "gone", "gone"]), "CD-11: one that came in after a recovery code confirms only once it was let in itself, and never the one it came in through, nor one that came in after the same code", r);
    await show(back); r = [await ask(third, back.id, "", ", answered: () => true"), await ask(one, back.id)];
    ok(r[0].code === "through" && r[1].ok === "begun" && (await third.run(`return (await at("pending", "get", "D:" + acct)) ?? null`)).ok === null, "CD-12: …which a run looks at itself, before the other browser hears of it", r);
  },
  async moves() {
    const X = await some(3, ["two", "three", "four"]), { one, two, three, four } = X;
    let r = await both(one, two);
    await one.run(`await (await load()).removeDevice(${J(three.id)}); return 1`);
    const c = await check(one, r.d);
    ok(c.state === "start_again" && (await check(one, r.d)).state === "ended", "CD-13: the account's browsers changed before the digits were typed: start again, though they are right", c);
    await show(two);
    await one.run(`await (await load()).removeDevice(${J(four.id)}); return 1`);
    r = await one.run(`return (await (await fetch("/api/sync/v1/e2e/compare")).json()).waiting`);
    ok(J(r.ok) === "[]", "CD-14: …and one that nobody answered isn't there any more", r);
    await two.run(`shown.cancel(); return 1`);
    // (a removed browser)
    r = await two.run(`window.kept = await load(); return 1`); await show(two);
    await one.run(`await (await load()).removeDevice(${J(two.id)}); return 1`);
    r = [await ask(one, two.id), await two.run(`return Q.Shown.start(kept, {})`)];
    ok(r[0].code === "gone" && !!r[1].code, "CD-15: a removed browser is asked nothing, and can't begin", r);
  },
  async between() {
    const X = await some(4, ["two", "three"]), { one, two, three } = X;
    // (somebody on the way changes one field of a message as it's read)
    const lies = (step, f) => `via(async (m, p, b) => { if (m !== "GET" || !p.endsWith("/${step}")) return null; const r = await K.sameOrigin(m, p, b); if (typeof r.json.msg === "string") { const x = JSON.parse(r.json.msg); (${f})(x); r.json.msg = M.compareText(x); } return r; })`;
    const fresh = `await at("pending", "delete", "D:" + acct); return 1`, out = {};
    for (const [name, who, step, f] of [["nonce of E", "n", 2, "(x) => { x.nonce = b64(random(32)); }"], ["device of E", "n", 2, `(x) => { x.device = ${J(three.id)}; }`], ["commitment", "e", 1, "(x) => { x.commit = b64(random(32)); }"], ["nonce of N", "e", 3, "(x) => { x.nonce = b64(random(32)); }"], ["a field more", "n", 2, "(x) => { x.more = 1; }"]]) {
      await one.run(fresh);
      await show(two, who === "n" ? lies(step, f) : "");
      const [a, d] = await Promise.all([ask(one, two.id, who === "e" ? lies(step, f) : ""), digits(two)]);
      out[name] = [who === "n" ? d.code : a.code, who === "n" ? a.code : null];
    }
    ok(Object.values(out).every(([a, b]) => a === "mismatch" && (b === null || b === "ended")), "CD-16: a message changed on its way is refused by whoever reads it, and the other side hears that it's over", out);
    // (the site gives another browser's run out as this one's)
    await one.run(fresh); await show(three);
    let r = await ask(one, two.id, `via(async (m, p, b) => { if (!p.endsWith("/compare")) return null; const r = await K.sameOrigin(m, p, b); for (const x of r.json.waiting) x.device = ${J(two.id)}; return r; })`);
    ok(r.code === "mismatch", "CD-17: another browser's run passed off as that one's: refused", r);
    await three.run(`shown.cancel(); return 1`);
    r = [await one.run(`return Q.canCompare()`), await one.run(`return Q.canCompare(async () => ({ status: 404, json: { error: "not found" } }))`), await ask(one, two.id, `via(async (m, p) => p.endsWith("/compare") ? { status: 404, json: { error: "not found" } } : null)`)];
    ok(r[0].ok === true && r[1].ok === false && r[2].code === "unavailable", "CD-18: a site without it: said so, and no run", r);
    // (the digits need all of it)
    r = await one.run(`const d = (id) => ({ id, sign: random(32), kem: random(32) }), n = d(newId()), e = d(newId()), first = { what: M.COMPARE, step: 1, session: newId(), aud: "a", account: "b", generation: "g", head: b64(random(32)), device: n.id, commit: "c", sig: "s" }, second = { ...first, step: 2, first: "f", nonce: b64(random(32)) }, nonce = random(32);
      const p = { first, second, nonce, n, e }, was = await M.compareDigits(p), same = await M.compareDigits(structuredClone(p));
      const others = [{ nonce: random(32) }, { n: { ...n, sign: random(32) } }, { n: { ...n, kem: random(32) } }, { e: { ...e, sign: random(32) } }, { n: e, e: n }, { first: { ...first, head: "x" } }, { first: { ...first, session: newId() } }, { first: { ...first, sig: "t" } }, { second: { ...second, nonce: b64(random(32)) } }, { second: { ...second, sig: "t" } }];
      let equal = 0; for (const o of others) equal += (await M.compareDigits({ ...p, ...o })) === was;
      return [was === same, equal]`);
    ok(r.ok?.[0] === true && r.ok[1] <= 1, "CD-19: the digits are made from both browsers' keys, both nonces, both messages and where the key chain stands", r);
  },
  async server() {
    const X = await some(5, ["two", "three"]), { one, two, three } = X;
    const has = `const k = await load(), v = await k.chain(true); window.msg1 = async (o = {}, by = k) => { const session = newId(), nonce = random(32), m = { what: M.COMPARE, step: 1, session, aud: k.site, account: acct, generation: v.generation, head: v.head, device: k.device.id, commit: await M.compareCommit(session, k.device.id, nonce), ...o }; return { nonce, m: { ...m, sig: b64(await by.device.sign(M.compareSigned(m))) } }; };
      window.msg2 = async (first, o = {}) => { const m = { what: M.COMPARE, step: 2, session: first.session, aud: k.site, account: acct, generation: v.generation, head: v.head, device: k.device.id, first: await M.compareHash(first), nonce: b64(random(32)), ...o }; return { ...m, sig: b64(await k.device.sign(M.compareSigned(m))) }; };
      window.send = async (s, n, msg, where = "compare") => { const r = await fetch("/api/sync/v1/e2e/" + where + "/" + s + "/" + n, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ msg }) }); return r.status; };
      window.put = (m) => send(m.session, m.step, M.compareText(m)); window.get_ = async (s, n) => (await fetch("/api/sync/v1/e2e/compare/" + s + "/" + n)).status; return 1`;
    for (const b of [one, two, three]) await b.run(has);
    let r = await two.run(`const a = await msg1(), out = {};
      out.sig = await put({ ...a.m, sig: b64(random(64)) }); out.other = await put((await msg1({ device: ${J(three.id)} })).m); out.account = await put((await msg1({ account: "acct1." + "a".repeat(20) })).m); out.site = await put((await msg1({ aud: "elsewhere" })).m); out.head = await put((await msg1({ head: b64(random(32)) })).m); out.nobody = await put((await msg1({ device: newId() })).m);
      out.route = await send(newId(), 1, M.compareText(a.m)); out.text = await send(a.m.session, 1, "m"); out.four = await send(a.m.session, 4, M.compareText(a.m)); out.five = await send(a.m.session, 5, "m"); out.none = await get_(a.m.session, 1); return out`);
    ok(J(r.ok) === J({ sig: 403, other: 403, account: 400, site: 400, head: 409, nobody: 403, route: 400, text: 400, four: 400, five: 400, none: 404 }), "CD-20: the server opens one only for a current browser's own signature, for this account and the key chain as it stands; there's no fourth or fifth message; nothing refused is kept", r);
    r = await two.run(`window.a = await msg1(); const three = { what: M.COMPARE, step: 3, session: a.m.session, nonce: b64(a.nonce) }; window.third = three; return [await put(a.m), await put(a.m), await put(three), await put(await msg2(a.m)), a.m]`);
    const first = J(r.ok?.[4]);
    ok(J(r.ok?.slice(0, 4)) === J([201, 400, 400, 400]), "CD-21: each message once and in order, and no browser answers itself", r);
    r = await one.run(`const f = ${first}; const m = await msg2(f); return [await put(await msg2(f, { first: b64(random(32)) })), await put(m), await put(m)]`);
    const m3 = await two.run(`return [await put({ ...third, nonce: b64(random(32)) }), await put(third), await put(third)]`);
    ok(J([r.ok, m3.ok]) === J([[400, 201, 400], [400, 201, 400]]), "CD-22: an answer to another message, and a nonce that wasn't committed to: refused", [r, m3]);
    // (kept apart from the enrollments)
    r = await one.run(`const f = ${first}, list = (await (await fetch("/api/sync/v1/e2e/enroll")).json()).waiting, refuses = (g) => { try { g(); return false; } catch { return true; } };
      const s = newId(), dev = { id: newId(), name: "x", kind: "browser", sign: b64(random(32)), kem: b64(random(32)) }, p1 = W.phaseText({ v: 1, account: acct, device: dev, commit: b64(random(32)) }), p2 = W.phaseText({ v: 1, device: { id: dev.id, sign: dev.sign }, head: { seq: 1, hash: b64(random(32)) }, nE: b64(random(32)) }), p3 = W.phaseText({ v: 1, nN: b64(random(32)) });
      const theirs = [W.parsePhase(1, p1), W.parsePhase(2, p2), W.parsePhase(3, p3)].length, m2 = await msg2(f), ours = [f, m2, { what: M.COMPARE, step: 3, session: f.session, nonce: b64(random(32)) }].map((m) => M.compareText(m));
      return [list.length, (await fetch("/api/sync/v1/e2e/enroll/" + f.session + "/1")).status, theirs, ours.every((t, i) => !!M.readCompare(i + 1, t)), ours.every((t) => [1, 2, 3, 4, 5].every((n) => refuses(() => W.parsePhase(n, t)))), [p1, p2, p3].every((t) => [1, 2, 3].every((n) => refuses(() => M.readCompare(n, t)))), await send(s, 1, p1), await send(s, 1, p1, "enroll"), await get_(s, 1), await put((await msg1({ session: s })).m)]`);
    ok(J(r.ok) === J([0, 404, 3, true, true, true, 400, 201, 404, 400]), "CD-23: an enrollment and a comparison never read each other's messages, aren't listed with one another, and don't share an id", r);
    // (two at once, one for each browser)
    r = [await two.run(`window.b = await msg1(); return [await put(b.m), await get_(a.m.session, 1)]`), await three.run(`return put((await msg1()).m)`), await one.run(`return put((await msg1()).m)`)];
    ok(J(r.map((x) => x.ok)) === J([[201, 404], 201, 413]), "CD-24: two at once in an account, and one for each browser: a new one ends its last", r);
    r = await two.run(`const s = b.m.session, e = await fetch("/api/sync/v1/e2e/compare/" + s + "/end", { method: "POST" }); return [e.status, await get_(s, 1), await put(b.m)]`);
    ok(J(r.ok) === J([200, 404, 400]), "CD-25: one that was ended isn't read, and its id isn't used again", r);
    r = await two.run(`window.c = await msg1(); return put(c.m)`);
    await X.seam({ shift: 11 * 60_000 });
    const late = await two.run(`return [await get_(c.m.session, 1), await put({ ...third, session: c.m.session, nonce: b64(c.nonce) }), await put(c.m)]`), waits = await one.run(`return (await (await fetch("/api/sync/v1/e2e/compare")).json()).waiting.length`);
    await X.seam({ shift: 26 * 3600_000 });
    const swept = [await two.run(`return put((await msg1()).m)`), await X.seam({})];
    await X.seam({ shift: 0 });
    ok(r.ok === 201 && J(late.ok) === J([404, 404, 400]) && waits.ok === 0 && swept[0].ok === 201 && swept[1].e2e_compare === 1, "CD-26: over after ten minutes, its id kept a day more, then swept", [r, late, waits, swept]);
  },
};
try {
  const which = process.env.SB_PARTS?.split(",") ?? Object.keys(parts);
  await Promise.all(which.map(async (n) => { try { await parts[n](); } catch (e) { ok(false, `(${n} stopped)`, String(e?.stack ?? e)); } }));
} finally {
  await B.close?.();
  for (const s of servers) s.close();
  await C.stop?.();
}
console.log(failures ? `compare digits: ${failures} of ${count} FAILED` : `compare digits: all ${count} passed`);
process.exit(failures ? 1 : 0);
