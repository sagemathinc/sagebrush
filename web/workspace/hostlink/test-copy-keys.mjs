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

// ---- sealed, opened
let rows = new Map(), has = "keys", fresh = true, current = true, puts = 0, seen = true, unsaid = false;
const no = (x) => Object.assign(new Error("no"), x);
const chunk = async () => ({
  HOST_VOLUME_ID, hostSecret, openHostSecret,
  DeviceKeys: { load: async () => { if (has === "none") return null; if (has !== "keys") throw no({ code: has }); return {}; } },
  VolumeKeys: class {
    async open(v) { const r = rows.get(v); if (!r) throw no({ why: "no_row_for_epoch" }); if (!current && !seen) throw no({ why: "older_epoch_unseen" }); return { mk: new Uint8Array(r), current }; }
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
for (const x of ["none", "no_device", "no_chain", "forked"]) { has = x; ok((await K.seal(HOST, "v_" + ids(22), P)) === "none" && (await K.open(HOST, V)) === null && puts === 3, `no keys here (${x}): nothing sealed, nothing opened`); }
has = "keys"; unsaid = true;
ok((await K.seal(HOST, "v_" + ids(22), P)) === "none" && (await K.open(HOST, V)) === null && puts === 3, "in with the recovery code, and which browsers stay not said yet: nothing either");
unsaid = false; has = "server";
ok((await K.seal(HOST, V, P)) === "failed" && (await K.open(HOST, V).then(() => false, () => true)), "the keys can't be read now: failed, never none");
has = "keys";
ok((await K.open(HOST, ids(26))) === null && (await K.seal(HOST, "vol", P)) === "none", "a name the store doesn't give: nothing");

// ---- the copies that wait after a removal, in words; and that every removal looks at them first
globalThis.localStorage = { getItem: (k) => (k === "sb-hosts-v1" ? JSON.stringify([{ id: HOST, name: "studio", key: "L".repeat(43), port: 7000, paired: 1 }]) : null) };
const { copyWaitWords } = await import("./copy-waits.ts"), W = "v_" + ids(22), site = async () => ({ hosts: [{ host: HOST, volume: V }, { host: OTHER, volume: W }] });
const words = [await copyWaitWords([{ vid: V, why: "unseen" }], site), await copyWaitWords([{ vid: V, why: "sign_in" }, { vid: W, why: "unseen" }], site), await copyWaitWords([{ vid: V, why: "failed" }], async () => { throw new Error("no answer"); }), await copyWaitWords([], site)];
ok(/^Your saved copy of studio can't be opened in a new browser yet\. /.test(words[0]) && !/signed in there/.test(words[0]) && /^Your saved copies of studio and a host that isn't paired with this browser can't/.test(words[1]) && /signed in there again\.$/.test(words[1]) && /a host that isn't paired/.test(words[2]) && words[3] === "", "a copy that waits is named by its host, where that is known", words);
const web = new URL("../../", import.meta.url).pathname, bare = readdirSync(web, { recursive: true }).filter((f) => /\.ts$/.test(f) && !/(^|\/)(node_modules|dist)\/|(^|\/)test-/.test(f) && /[kK]eys?!?\.removeDevice\(|\bk\.removeDevice\(/.test(readFileSync(web + f, "utf8"))).sort();
ok(bare.join() === "workspace/e2e/volume-keys.ts,workspace/gpu-start.ts", "every removal goes through removeBrowser (gpu-start's is page-keys.ts's, which does)", bare);
done();
