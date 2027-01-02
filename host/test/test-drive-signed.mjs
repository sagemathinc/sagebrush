// ci: checks.1 order=79 runner=bun
// What a computer signs for its saved copy (host/src/drive/signed.ts), and how it asks a site for access (drive.ts
// credsFrom): the lines to the letter, by a test vector that the site's side has too; the grant alone only for a site from
// before; challenges that come late; a site asked by another address; asked too often; nothing signed that isn't held here.
//   bun host/test/test-drive-signed.mjs
import { createHash, createPublicKey, verify } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Drive } from "../src/drive/drive.ts";
import { accessLine, removeOldLine, heldLine, roomLine } from "../src/drive/signed.ts";
import { cloudRoom } from "../src/drive/cloud-room.ts";
import { loadKeys } from "../src/link/keys.ts";
import { b64u, idOf, signer } from "../src/relay/wire.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("drive-signed"), home = tempHome(), hex = (s) => createHash("sha256").update(s).digest("hex");
/** (by Node's own Ed25519, not the one that signed) */
const good = (pub, text, sig) => verify(null, Buffer.from(text), createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: pub }, format: "jwk" }), Buffer.from(sig, "base64url"));

// ---- the lines
{
  const k = signer(Uint8Array.from({ length: 32 }, (_, i) => i)), C = `1798761600000.${"0123456789abcdef".repeat(4)}`;
  const h = { site: "https://sagebrush.example", host: idOf(k.pub), volume: "v_" + "b".repeat(22), grant: "hd_" + "A".repeat(42) + "8" };
  const t = accessLine(h, C), sum = "e461180db205c795b534ace3391d11c8fcdc187d74ef76643ffa9d7fc580cbba";
  ok(h.host === "tx3cehomcmaxnf6uypbrjdhgdh" && t === `sb-drive/1 access https://sagebrush.example ${h.host} ${h.volume} ${sum} ${C}`, "the line for access, to the letter", t);
  ok(b64u(k.pub) === "A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg" && k.sign(t) === "AQfXHJyt2fOMRG9VkPpYugedMaQyRFYPtGNncHABxJZQF3rT7qX9q5PWOLI5PXsxYQBXG4YNuNI7NsE97e1tCQ" && good(b64u(k.pub), t, k.sign(t)), "…and its signature");
  ok(roomLine(h, C) === t.replace(" access ", " room "), "the line for how much room there is: its own word, and else the same parts", roomLine(h, C));
  const look = { generation: 41, etag: "abcDEF_-0123", id: "c".repeat(64) }, r = removeOldLine(h, look, C);
  ok(r === `sb-drive/1 remove-old https://sagebrush.example ${h.host} ${h.volume} ${sum} 41 abcDEF_-0123 ${"c".repeat(64)} ${C}` && good(b64u(k.pub), r, k.sign(r)), "the line for old versions, to the letter", r);
  const no = (f) => { try { f(); return false; } catch (e) { return /not signed/.test(e.message); } };
  const H = "0f".repeat(16), S = "a1".repeat(32), R = "b2".repeat(32), held = (step, o) => heldLine(step, h, { hold: H, ...o }, C), base = `https://sagebrush.example ${h.host} ${h.volume} ${sum} ${C} ${H}`;
  ok(held("hold", { head: "abcDEF_-0123" }) === `sb-drive/1 held-hold ${base} abcDEF_-0123` && held("look") === `sb-drive/1 held-look ${base} -` && held("take") === `sb-drive/1 held-take ${base} -` && held("final", { read: R, sealed: { epoch: 3, sum: S } }) === `sb-drive/1 held-final ${base} ${R} 3:${S}`, "the lines for a copy that is held, to the letter", held("final", { read: R, sealed: { epoch: 3, sum: S } }));
  const Y = "3c".repeat(16); ok(held("hold", { head: "abcDEF_-0123", yes: Y, days: 30 }) === `sb-drive/1 held-hold ${base} abcDEF_-0123 ${Y} 30`, "…with the person's yes and its days, where there's one", held("hold", { head: "abcDEF_-0123", yes: Y, days: 30 }));
  ok([{ yes: Y }, { days: 30 }, { yes: Y + "0", days: 30 }, { yes: Y.toUpperCase(), days: 30 }, { yes: Y, days: 0 }, { yes: Y, days: 1.5 }, { yes: Y, days: "030" }, { yes: Y, days: "3 0" }].every((x) => no(() => held("hold", { head: "abcDEF_-0123", ...x }))), "…and never with one of them alone, or in another form");
  ok([() => held("hold"), () => held("hold", { head: '"a"' }), () => held("final", { read: R }), () => held("final", { sealed: { epoch: 3, sum: S } }), () => held("final", { read: R, sealed: { epoch: -1, sum: S } }), () => held("final", { read: R, sealed: { epoch: 1.5, sum: S } }), () => held("final", { read: R, sealed: { epoch: 3, sum: S + "0" } }), () => heldLine("look", h, { hold: "x" }, C)].every(no), "…and none without all of its parts");
  const bad = [{ site: "https://sagebrush.example/" }, { site: "http://sagebrush.example" }, { site: "https://a b" }, { host: "x" }, { volume: "v b" }, { volume: "v\nb" }, { grant: "hr_" + "A".repeat(43) }, { grant: "hd_x" }].map((x) => no(() => accessLine({ ...h, ...x }, C)));
  const odd = ["", "1.2", C + " ", C + "\n", "x" + C, C.toUpperCase()].map((c) => no(() => accessLine(h, c)));
  const looks = [{ generation: -1 }, { generation: 1.5 }, { generation: NaN }, { generation: "01" }, { etag: "" }, { etag: '"a"' }, { etag: "a b" }, { etag: "a".repeat(201) }, { id: "C".repeat(64) }, { id: "c".repeat(63) }].map((x) => no(() => removeOldLine(h, { ...look, ...x }, C)));
  ok(bad.every(Boolean) && odd.every(Boolean) && looks.every(Boolean), "a part that isn't in its form: nothing is signed", [bad, odd, looks]);
}

// ---- asked for access
const keys = loadKeys(join(home, "keys")), key = { pub: b64u(keys.signPub), sign: (t) => keys.sign(t) }, grant = "hd_" + "g".repeat(43), hk = "hk_" + "g".repeat(43), V = "v_signed";
let answer, asked = [];
const web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { const a = { bearer: r.headers.get("authorization").replace("Bearer ", ""), body: await r.json(), path: new URL(r.url).pathname }; asked.push(a); return answer(a, asked.length); } });
const at = `http://127.0.0.1:${web.port}`, creds = () => Response.json({ accessKeyId: "a", secretAccessKey: "s", bucket: "b", region: "auto", expires: Date.now() / 1000 + 3600, endpoint: at });
const none = () => Response.json({ error: "no such grant" }, { status: 401 }), ch = (n) => `${1798761600000 + n}.${hex("c" + n)}`, sign = (n) => Response.json({ error: "sign for it", code: "sign", challenge: ch(n) }, { status: 401 });
const W = join(home, "folder"); mkdirSync(W); writeFileSync(join(W, "a.txt"), "a\n");
// (the saving process without the core: it asks for access and says what came of that)
const SAVER = join(home, "saver.mjs"); writeFileSync(SAVER, `let b = ""; const say = (m) => process.stdout.write(JSON.stringify(m) + "\\n"), l = []; process.stdin.on("data", (d) => { b += d; for (let i; (i = b.indexOf("\\n")) >= 0;) { l.push(JSON.parse(b.slice(0, i))); b = b.slice(i + 1); if (l.length === 1) say({ want: "creds" }); else { say({ failed: l[1].refused ?? { code: "error", message: "no core here" } }); process.exit(0); } } });`);
const open = (o = {}) => new Drive({ saver: { command: process.execPath, args: [SAVER] }, dir: join(home, "host" + Math.random()), host: keys.id, key, home, log: () => {}, times: { away: 0, quiet: 50, gap: 50, start: 50, retry: 50, retryMost: 100, site: 1000 }, ...o });
const D = open(), go = async (f, g = grant, d = D) => { answer = f; asked = []; return await d.credsFrom(at, g, V); };
const text = (c, site = at) => `sb-drive/1 access ${site} ${keys.id} ${V} ${hex(hk)} ${c}`;
{
  let r = await go((a) => (a.body.sig ? creds() : sign(1)));
  ok(r.creds && asked.length === 2 && asked.every((a) => a.bearer === hk && a.path === "/api/drive/v1/token" && a.body.parts === true) && Object.keys(asked[0].body).join() === "parts", "asked by the grant's other form, and again with the signature", asked);
  ok(asked[1].body.pub === key.pub && asked[1].body.challenge === ch(1) && good(asked[1].body.pub, text(ch(1)), asked[1].body.sig), "…which is good for exactly this site, computer, copy, grant and challenge");
  ok(!JSON.stringify(asked).includes(grant), "…and the grant as the browser gave it is never said");
  r = await go((a) => (a.bearer === hk ? none() : creds())); ok(r.creds && asked.map((a) => a.bearer).join() === [hk, grant].join() && !asked[1].body.sig, "a site from before knows no such grant: the grant alone, once");
  r = await go(none); ok(r.refused?.code === "ended" && asked.length === 2, "neither is known: ended", r);
  r = await go((a) => (a.body.sig ? none() : sign(1))); ok(r.refused?.code === "ended" && asked.length === 2 && !asked.some((a) => a.bearer === grant), "ended after it gave a challenge: the grant alone isn't tried");
  r = await go((a, n) => (n < 4 ? sign(n) : creds())); ok(r.creds && asked.length === 4 && asked.slice(1).every((a, i) => a.body.challenge === ch(i + 1) && good(key.pub, text(ch(i + 1)), a.body.sig)), "a challenge that was late or used: signed again with the new one", asked.length);
  r = await go((a, n) => sign(n)); ok(r.refused?.code === "site" && asked.length === 4, "…three times at once, then as any trouble", [r, asked.length]);
  for (const [what, f] of Object.entries({ "no challenge": () => Response.json({ code: "sign" }, { status: 401 }), "an odd challenge": () => Response.json({ code: "sign", challenge: "x y" }, { status: 401 }), "a page": () => new Response("<html>no such grant, sign</html>", { status: 401 }), "a list": () => Response.json(["no such grant"], { status: 401 }) })) { r = await go(f); ok(r.refused?.code === "site" && asked.length === 1, `${what}: nothing is signed, and nothing ends`, r); }
  r = await go((a) => (a.body.sig ? Response.json({ error: "x", code: "key", site: "https://real.example" }, { status: 403 }) : sign(1))); ok(r.refused?.code === "key" && r.refused.address === "https://real.example" && asked.length === 2, "the signature isn't taken: said, with the site's own address, and nothing else is tried", r);
  const sites = []; for (const site of [undefined, 7, "http://real.example", "javascript:alert(1)", "x", at]) { r = await go((a) => (a.body.sig ? Response.json({ code: "key", site }, { status: 403 }) : sign(1))); sites.push(r.refused?.code === "key" && !("address" in r.refused)); }
  ok(sites.every(Boolean), "…an address that's missing, odd or the same one isn't said", sites);
  r = await go((a) => (a.bearer === hk ? none() : Response.json({ error: "x", code: "program" }, { status: 403 }))); ok(r.refused?.code === "site" && asked.length === 2, "the grant alone isn't taken there: trouble, not the end", r);
  r = await go(() => new Response("", { status: 429, headers: { "retry-after": "7" } })); const r2 = await go(() => new Response("", { status: 429 })); ok(r.refused?.wait === 7 && r2.refused?.wait === 60 && asked.length === 1, "asked too often: how long to wait", [r, r2]);
  r = await go(creds, "hr_" + "g".repeat(43)); ok(r.creds && asked.length === 1 && asked[0].bearer.startsWith("hr_"), "to put a copy back: its own grant, as before");
  const old = open({ key: undefined }); r = await go(creds, grant, old); ok(r.creds && asked[0].bearer === grant, "without its key: the grant alone, as before"); old.close();
  // (a second name for the site: signed is the one it was asked by, whatever the answer says)
  const two = at.replace("127.0.0.1", "localhost"); answer = (a) => (a.body.sig ? Response.json({ code: "key", site: at }, { status: 403 }) : Response.json({ code: "sign", challenge: ch(1), site: at }, { status: 401 })); asked = [];
  r = await D.credsFrom(two, grant, V); ok(good(key.pub, text(ch(1), two), asked[1].body.sig) && !good(key.pub, text(ch(1), at), asked[1].body.sig) && r.refused?.address === at, "a site reached by a second name: signed for the address this computer was given", r);
}
// ---- as it's saved
{
  const d = open(), on = { folder: W, site: at, volume: V, grant, git: false, skip: [], rate: 0 };
  const key403 = (a) => (a.body.sig ? Response.json({ code: "key", site: "https://real.example" }, { status: 403 }) : sign(1));
  answer = key403; const said = (await d.turnOn(on).then(() => null, (e) => e))?.message ?? ""; ok(/another address of https:\/\/real\.example: open Sagebrush there/.test(said) && !d.status().on, "turned on by a second name: refused, and where to go", said);
  const unset = { error: "this site's own address isn't set yet, so no computer can sign for its access" };
  answer = () => Response.json({ ...unset, code: "unset" }, { status: 503 }); const known = (await d.turnOn(on).then(() => null, (e) => e))?.message ?? ""; answer = () => Response.json(unset, { status: 503 }); const plain = (await d.turnOn(on).then(() => null, (e) => e))?.message ?? "";
  ok(/doesn't know its own address, .* has to set SITE_ORIGIN\. Nothing is saved$/.test(known) && /can't reach/.test(plain) && !d.status().on, "…a site whose own address isn't set: said as what it is, and who can help", [known, plain]);
  answer = () => new Response("", { status: 429 }); ok(/too often just now/.test((await d.turnOn(on).then(() => null, (e) => e))?.message ?? ""), "…asked too often: said");
  answer = key403; d.on(on);
  await until(() => d.status().why === "key", 15_000); const s = d.status(); ok(s.state === "stopped" && s.on && s.address === "https://real.example", "while it saves: it stops, says why, and stays on", s);
  asked = []; ok(await until(() => asked.length >= 3, 15_000), "…and asks again by itself");
  // (an older version of this program after this one had signed)
  answer = () => Response.json({ code: "program" }, { status: 403 }); const o = open({ key: undefined }); o.on(on); await until(() => o.status().state === "offline", 15_000); ok(o.status().on && o.status().state === "offline", "an older program where this computer has signed: it keeps trying, and nothing ends", o.status());
  const dir = o.o.dir; o.close(); const n = open({ dir }); answer = (a) => (a.body.sig ? new Response("", { status: 500 }) : a.bearer === hk ? sign(1) : none()); asked = [];
  ok(await until(() => asked.some((a) => a.body.sig), 15_000), "…updated again, it signs and goes on by itself", [n.status(), asked.length]); n.close();
  d.close();
  // (one of its own, known by its grant: what those before had on its way still arrives)
  const w = open(), its = () => asked.filter((a) => a.bearer === "hk_" + "w".repeat(43)).length; answer = () => new Response("", { status: 429, headers: { "retry-after": "5" } }); asked = []; w.on({ ...on, grant: "hd_" + "w".repeat(43) });
  const told = await until(its, 15_000); await Bun.sleep(1500); ok(told && its() === 1, "asked too often: it waits as long as the site says", [its(), asked.length]); w.close();
}
// ---- how much room the cloud has for one more folder
{
  const c1 = { volume: V, grant }, c2 = { volume: "v_other", grant: "hd_" + "h".repeat(43) }, hk2 = "hk_" + "h".repeat(43), t = { now: 1e12 };
  const line = (c, v = V, k = hk) => `sb-drive/1 room ${at} ${keys.id} ${v} ${hex(k)} ${c}`, free = (n) => Response.json({ free: n });
  const ask = async (f, o = {}) => { answer = f; asked = []; const q = cloudRoom({ origin: at, host: keys.id, key, copies: () => [c1, c2], now: () => t.now, ...o }); return { q, free: await q() }; };
  let r = await ask((a) => (a.body.sig ? free(5e9) : sign(1)));
  ok(r.free === 5e9 && asked.length === 2 && asked.every((a) => a.path === "/api/drive/v1/room" && a.bearer === hk) && Object.keys(asked[0].body).length === 0 && asked[1].body.pub === key.pub && good(key.pub, line(ch(1)), asked[1].body.sig) && !good(key.pub, text(ch(1)), asked[1].body.sig) && !JSON.stringify(asked).includes(grant), "room: asked, signed for room and nothing else, and told", [r.free, asked]);
  t.now += 59e3; ok(await r.q() === 5e9 && asked.length === 2, "…within a minute: not asked again"); answer = (a) => (a.body.sig ? free(4e9) : sign(2)); t.now += 1e3;
  const both = await Promise.all([r.q(), r.q()]); ok(both.join() === "4000000000,4000000000" && asked.length === 4, "…then once for two that ask together", [both, asked.length]);
  t.now -= 3600e3; await r.q(); ok(asked.length === 6, "…and again when the clock was set back");
  r = await ask((a, n) => (n < 4 ? sign(n) : free(1))); ok(r.free === 1 && good(key.pub, line(ch(3)), asked[3].body.sig), "a challenge used up by another question: signed anew");
  r = await ask((a, n) => sign(n)); ok(r.free === null && asked.length === 4, "…three times at most", asked.length);
  r = await ask((a) => (a.bearer === hk ? none() : a.body.sig ? free(0) : sign(1))); ok(r.free === 0 && asked.length === 3 && good(key.pub, line(ch(1), "v_other", hk2), asked[2].body.sig), "a copy that the site ended: by the next one; and 0 is an answer", [r.free, asked]);
  const odd = { "not known there": () => free(null), "less than nothing": () => free(-1), "a part": () => free(1.5), "text": () => free("5"), "a page": () => new Response("<html>"), "a list": () => Response.json([5]), "a site without this": () => new Response("", { status: 404 }), "the key": () => Response.json({ code: "key" }, { status: 403 }), "busy": () => Response.json({ free: 7 }, { status: 503 }), "an odd challenge": () => Response.json({ code: "sign", challenge: "x y" }, { status: 401 }), "sent elsewhere": () => Response.redirect(at, 302) };
  for (const [what, f] of Object.entries(odd)) { r = await ask(f); ok(r.free === null && asked.length === 1, `${what}: not known, asked once`, [r.free, asked.length]); }
  r = await ask(() => new Response("", { status: 429, headers: { "retry-after": "300" } })); answer = () => free(3); t.now += 299e3; const early = await r.q(); t.now += 1e3; ok(r.free === null && early === null && await r.q() === 3 && asked.length === 2, "asked too often: not before the site says", asked.length);
  r = await ask(async () => { await Bun.sleep(1500); return free(1); }, { ms: 200 }); ok(r.free === null, "no answer in time: not known");
  r = await ask(() => free(1), { copies: () => [] }); ok(r.free === null && !asked.length, "no copy to ask by: nothing is asked");
  r = await ask(() => free(1), { copies: () => { throw new Error("x"); } }); ok(r.free === null, "…nor does it throw");
  const d = open(), k = { on: true, paused: false, folder: W, site: at, volume: V, grant, password: "p", git: false, skip: [], rate: 0, saved: { time: 1, files: 1, bytes: 1, left: {} } }, rest = (x, o = {}) => { d.kept = { ...k, ...x }; Object.assign(d, { child: null, putter: null }, o); return d.atRest(at); };
  ok(JSON.stringify(rest({})) === JSON.stringify(c1) && rest({ paused: true }), "by the folder that's saved, while nothing goes on");
  ok([rest({ on: false }), rest({ grant: null }), rest({ waits: { grant } }), rest({ saved: null }), rest({ site: "https://other.example" }), rest({}, { child: {} }), rest({}, { putter: {} })].every((x) => x === null), "…not while it's saved or put back, before its first save, turned off, or at another site"); Object.assign(d, { child: null, putter: null, kept: null }); d.close();
}
D.close(); web.stop(true);
done();
