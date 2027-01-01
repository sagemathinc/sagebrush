// ci: web-runner order=617 runner=bun
// What opens a host's saved copy, kept under the account's key chain (copy-keys.ts, e2e/host-secret.ts), against a
// stand-in for the chain's rows: sealed once, opened by a browser that never met the host, only as that host's; the
// host's word when what's there is another's, or is for an epoch that is over; and nothing at all without keys.
//   bun web/workspace/hostlink/test-copy-keys.mjs
import { readdirSync, readFileSync } from "node:fs";
import { check } from "../../../host/test/kit.mjs";
import { HOST_VOLUME_ID, KEYED_VOLUME_ID, VOLUME_ID } from "../e2e/volume-key.mjs";
import { hostSecret, openHostSecret } from "../e2e/host-secret.ts";
import { VolumeKeys } from "../e2e/volume-keys.ts";
import { copyKeys } from "./copy-keys.ts";

const { ok, done } = check("copy-keys"), B32 = "abcdefghijklmnopqrstuvwxyz234567";
const ids = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => B32[x & 31]).join("");
const pass = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const HOST = ids(26), OTHER = ids(26), V = "v_" + ids(22), P = pass(), why = (f) => { try { f(); return null; } catch (e) { return e.why; } };

// ---- the form
const s = hostSecret(P, HOST);
ok(s.length === 64 && openHostSecret(s, HOST) === P, "a password and its host in 64 bytes, and back");
ok(why(() => openHostSecret(s, OTHER)) === "other_host", "never as another host's");
const with1 = (at, x) => { const c = new Uint8Array(s); c[at] = x; return c; };
ok(why(() => openHostSecret(with1(32, 2), HOST)) === "unknown_format" && why(() => openHostSecret(with1(63, 1), HOST)) === "unknown_format" && why(() => openHostSecret(s.subarray(1), HOST)) === "unknown_format", "a form this doesn't know, or a byte where there's none: refused");
ok([why(() => hostSecret(P.slice(1), HOST)), why(() => hostSecret(P + "=", HOST)), why(() => hostSecret(P, "host"))].join() === "bad_input,bad_input,bad_input", "what isn't a host's password or id isn't sealed");
ok(HOST_VOLUME_ID.test(V) && !VOLUME_ID.test(V) && KEYED_VOLUME_ID.test(V) && !HOST_VOLUME_ID.test(ids(26)), "a copy's name is never a name of the other volumes, nor the other way round");
{
  // (which volume My files is, is the site's word: a copy's, whose host knows what opens it, is refused before it's asked for)
  let asked = 0;
  const keys = { account: ids(26), device: {}, chain: async () => { asked++; throw new Error("asked"); } }, t = async () => { asked++; return { status: 500, json: {} }; };
  const no = async (k, f, v) => k[f](v, new Uint8Array(64)).then(() => null, (e) => e.why);
  const own = new VolumeKeys(keys, t), hosts = new VolumeKeys(keys, t, HOST_VOLUME_ID);
  const r = [await no(own, "open", V), await no(own, "store", V), await no(own, "openOlder", V), await no(hosts, "open", ids(26))];
  ok(r.every((x) => x === "bad_input") && asked === 0, "the key of a volume that browsers write to is never asked for by a copy's name, nor a copy's by such a volume's", r);
}

// ---- "Delete the copy", signed
{
  let asked = "";
  const signed = [], dev = { get account() { return asked; }, device: { id: "dev1", sign: async (b) => { signed.push(new TextDecoder().decode(b)); return new Uint8Array(64).fill(251); } } };
  const of = (load) => copyKeys({ account: "somebody", undecided: async () => false, chunk: async () => ({ HOST_VOLUME_ID, hostSecret, openHostSecret, DeviceKeys: { load }, VolumeKeys }) });

  const p = await of(async (id) => ((asked = id), dev)).press(V, 1798736000);
  ok(p.at === 1798736000 && p.signer === "dev1" && /^[\w-]{86}$/.test(p.sig) && asked.length > 10 && signed.join() === ["sagebrush-folder-delete-v1", asked, V, 1798736000, "dev1"].join("\n"), "the press names what it's for, the account, the copy, the time and the browser", [p, signed]);
  ok((await of(async () => null).press(V, 1)) === null && (await of(async () => dev).press(ids(26), 1)) === null && signed.length === 1, "without keys, or for what isn't a host's copy: nothing is signed");
}

// ---- sealed, opened
let rows = new Map(), has = "keys", fresh = true, current = true, puts = 0, older = 0, seen = true, unsaid = false, device = {}, chain = "none";
const no = (x) => Object.assign(new Error("no"), x);
const chunk = async () => ({
  HOST_VOLUME_ID, hostSecret, openHostSecret,
  DeviceKeys: { load: async () => { if (has === "none") return null; if (has !== "keys") throw no({ code: has }); return device; }, standing: async () => { if (chain === "silent") throw new Error("no answer"); return chain; } },
  VolumeKeys: class {
    async open(v) { const r = rows.get(v); if (!r) throw no({ why: "no_row_for_epoch" }); if (!current && !seen) throw no({ why: "older_epoch_unseen" }); return { mk: new Uint8Array(r), current, sealed: `row ${current}` }; }
    async openOlder(v) { const r = rows.get(v); if (!r) throw no({ why: "no_row_for_epoch" }); if (current) throw no({ code: "finished" }); older++; return { mk: new Uint8Array(r) }; }
    async store(v, mk) { if (!fresh) throw no({ code: "fresh_auth_required" }); puts++; if (!rows.has(v)) rows.set(v, new Uint8Array(mk)); current = true; return new Uint8Array(rows.get(v)); }
  },
});
const K = copyKeys({ account: "somebody", chunk, undecided: async () => unsaid });
console.warn = () => {};
ok((await K.open(HOST, V)) === null && puts === 0, "none sealed: none");
fresh = false;
ok((await K.seal(HOST, V, P)) === "sign_in" && rows.size === 0, "the sign-in too long ago: said, nothing sealed");
fresh = true;
ok((await K.seal(HOST, V, P)) === "sealed" && (await K.seal(HOST, V, P)) === "sealed" && puts === 1, "sealed, once");
ok((await K.open(HOST, V)) === P, "opened without the host");
ok((await K.open(OTHER, V).then(() => null, (e) => e.why)) === "other_host", "…and not as another host's");
ok((await K.seal(HOST, V, pass())) === "other" && puts === 1 && (await K.open(HOST, V)) === P, "another password for the same copy: said, and what was sealed first stays");
current = false; seen = false;
ok((await K.seal(HOST, V, P)) === "sealed" && puts === 2, "sealed for an epoch that's over, and never opened here: the host's word seals it again");
current = false; seen = true;
ok((await K.open(HOST, V)) === P && (await new Promise((r) => setTimeout(() => r(puts), 20))) === 3, "opened under an epoch that's over: sealed again");
{ // ---- a removal that isn't finished, by the person's word
  const n = puts; current = false; seen = false;
  ok((await K.open(HOST, V).then(() => null, (e) => e.why)) === "older_epoch_unseen" && (await K.openOlder(HOST, V)) === P && older === 1 && puts === n && !current, "sealed for keys that are over, never opened here: opened to look at only by the call for that, and nothing is sealed");
  ok((await K.openOlder(OTHER, V).then(() => null, (e) => e.why)) === "other_host" && (await K.openOlder(HOST, "v_" + ids(22))) === null, "…not as another host's; none sealed: none");
  current = true; ok((await K.openOlder(HOST, V).then(() => null, (e) => e.code)) === "finished", "…and once it's finished, not that way"); seen = true;
}
{ // ---- as the account keeps it now
  const J = JSON.stringify, n = puts; current = true;
  ok(J(await K.kept(HOST, V)) === J({ password: P, row: "row true" }) && puts === n, "what the account keeps, sealed for the keys that count now");
  current = false; fresh = false; ok((await K.kept(HOST, V)) === "sign_in" && puts === n, "sealed for keys that are over, and the sign-in too long ago: said, and no password");
  fresh = true; ok(J(await K.kept(HOST, V)) === J({ password: P, row: "row true" }) && puts === n + 1 && current, "…else it's sealed for those of now first, and asked for anew");
  const was = rows.get(V), Q = pass(); rows.set(V, hostSecret(Q, HOST)); ok(J(await K.kept(HOST, V)) === J({ password: Q, row: "row true" }), "another one there by now: that one, never one from before"); rows.set(V, was);
  ok((await K.kept(HOST, "v_" + ids(22))) === null && (await K.kept(OTHER, V).then(() => null, (e) => e.why)) === "other_host", "none sealed, or another host's: none");
  puts = n;
}
for (const x of ["none", "no_device", "no_chain", "forked"]) { has = x; ok((await K.seal(HOST, "v_" + ids(22), P)) === "none" && (await K.open(HOST, V)) === null && puts === 3, `no keys here (${x}): nothing sealed, nothing opened`); }
has = "keys"; unsaid = true;
ok((await K.seal(HOST, "v_" + ids(22), P)) === "none" && (await K.open(HOST, V)) === null && puts === 3, "in with the recovery code, and which browsers stay not said yet: nothing either");
unsaid = false; has = "server";
ok((await K.seal(HOST, V, P)) === "failed" && (await K.open(HOST, V).then(() => false, () => true)), "the keys can't be read now: failed, never none");
has = "keys";
ok((await K.open(HOST, ids(26))) === null && (await K.seal(HOST, "vol", P)) === "none", "a name the store doesn't give: nothing");

// ---- before the first save: does a recovery code that the person has open it?
{
  const say = async (h, more = {}) => { has = h; ({ device = {}, chain = "exists", unsaid = false } = more); return K.ready(); }, before = puts;
  const all = {
    ready: await say("keys", { device: { recoveryUnconfirmed: false, codeUnfinished: false } }), unsaved: await say("keys", { device: { recoveryUnconfirmed: true } }), half: await say("keys", { device: { recoveryUnconfirmed: true, codeUnfinished: true } }), stay: await say("keys", { unsaid: true }),
    none: await say("none", { chain: "none" }), other: await say("none"), gone: await say("none", { chain: "gone" }), silent: await say("none", { chain: "silent" }), removed: await say("no_device"), pending: await say("enroll_pending"),
  };
  ok(JSON.stringify(all) === JSON.stringify({ ready: "ready", unsaved: "unsaved", half: "unfinished", stay: "unfinished", none: "no_code", other: "not_approved", gone: "failed", silent: "failed", removed: "not_approved", pending: "unfinished" }), "whether a recovery code opens it: each case by its name", all);
  const odd = []; for (const x of ["no_chain", "forked", "chain_fork", "chain_reset", "chain_unanchored", "unsupported_op", "plaintext_log", "server"]) odd.push(await say(x));
  ok(odd.every((x) => x === "failed") && puts === before, "a chain that's gone, can't be checked or can't be read: failed, never no code, and nothing is sent", odd);
}

// ---- the copies that wait after a removal, in words; and that every removal looks at them first
globalThis.localStorage = { getItem: (k) => (k === "sb-hosts-v1" ? JSON.stringify([{ id: HOST, name: "studio", key: "L".repeat(43), port: 7000, paired: 1 }]) : null) };
const { copiesThere, copyWaitWords } = await import("./copy-waits.ts"), W = "v_" + ids(22), site = async () => ({ hosts: [{ host: HOST, volume: V }, { host: OTHER, volume: W }] });
const words = [await copyWaitWords([{ vid: V, why: "unseen" }], site), await copyWaitWords([{ vid: V, why: "sign_in" }, { vid: W, why: "unseen" }], site), await copyWaitWords([{ vid: V, why: "failed" }], async () => { throw new Error("no answer"); }), await copyWaitWords([], site)];
ok(/^Your saved copy of studio can't be opened in a new browser yet\. /.test(words[0]) && !/signed in there/.test(words[0]) && /^Your saved copies of studio and a host that isn't paired with this browser can't/.test(words[1]) && /signed in there again\.$/.test(words[1]) && /^Your saved copy of a host can't/.test(words[2]) && words[3] === "", "a copy that waits is named by its host, where that is known; that a host isn't paired is said only where the site says whose copy it is", words);
{
  // the site as it is for an account with a key chain: without this browser's token its list doesn't say which copies they are
  const asked = [], list = (await site()).hosts, serve = (token) => async (u, i = {}) => {
    asked.push([i.method ?? "GET", String(u).split("/").pop(), i.headers?.authorization ?? null, !!i.signal]);
    if (String(u).endsWith("/device")) return i.method === "POST" ? (token ? Response.json({ token }) : Response.json({ code: "device" }, { status: 403 })) : Response.json({ challenge: "c" });
    return Response.json({ hosts: i.headers?.authorization === "Bearer t" ? list : list.map(({ volume: _, ...h }) => h) });
  };
  const dev = async () => ({ cloudProof: async () => ({ device: "d", sig: "s" }) }), both = [{ vid: V, why: "unseen" }, { vid: W, why: "unseen" }], quiet = console.warn; console.warn = () => {};
  const full = await copyWaitWords(both, () => copiesThere(dev, serve("t")));
  ok(/^Your saved copies of studio and a host that isn't paired with this browser can't/.test(full) && asked.length === 4 && asked[0][2] === null && asked[3][2] === "Bearer t" && asked.every((x) => x[3]), "the first list doesn't say whose the copies are: asked again as this browser, and the paired host has its name", { full, asked });
  const none = await copyWaitWords(both, () => copiesThere(dev, serve(null))), one = await copyWaitWords(both.slice(0, 1), () => copiesThere(async () => null, serve(null)));
  ok(/^Your saved copies of 2 hosts can't/.test(none) && /^Your saved copy of a host can't/.test(one), "it can't be asked as this browser: no host is said not to be paired", { none, one });
  const t0 = Date.now(), slow = await copyWaitWords(both, () => copiesThere(() => new Promise(() => {}), serve("t"), 50));
  ok(/^Your saved copies of 2 hosts can't/.test(slow) && Date.now() - t0 < 4000, "nothing comes of it in its time: said without names, and nobody waits longer", slow);
  console.warn = quiet;
}
const web = new URL("../../", import.meta.url).pathname, bare = readdirSync(web, { recursive: true }).filter((f) => /\.ts$/.test(f) && !/(^|\/)(node_modules|dist)\/|(^|\/)test-/.test(f) && /[kK]eys?!?\.removeDevice\(|\bk\.removeDevice\(/.test(readFileSync(web + f, "utf8"))).sort();
ok(bare.join() === "workspace/e2e/volume-keys.ts,workspace/gpu-start.ts", "every removal goes through removeBrowser (gpu-start's is page-keys.ts's, which does)", bare);
done();
