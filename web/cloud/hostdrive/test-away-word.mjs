// The second copy's signed word about a folder that is put away (host/src/drive/away-word.ts): believed only as it was signed, and only of
// what this computer knows by itself.
//   bun web/cloud/hostdrive/test-away-word.mjs
// ci: checks.1 order=60 runner=bun
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { check } from "../../../host/test/kit.mjs";
import { storeList } from "../../../host/src/drive/away-store.ts";
import { chainSays, wordKey, wordNo, wordSays } from "../../../host/src/drive/away-word.ts";

const { ok, done } = check("away-word"), is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a), sha = (b) => createHash("sha256").update(b).digest("hex");
const pair = () => { const { publicKey, privateKey } = generateKeyPairSync("ed25519"); return { key: wordKey(publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64")), privateKey }; };
const old = pair(), now = pair(), stranger = pair(), keys = [old.key, now.key];

// ---- the store, made up: the list
const piece = "made-up sealed piece", files = { [`repo/data/${sha(piece).slice(0, 2)}/${sha(piece)}`]: piece, "repo/config": "made-up config", HEAD: '{"generation":7}', [`repo/keys/${sha("k")}`]: "k" };
const store = (f = files) => ({ all: async () => new Map(Object.entries(f).map(([k, b]) => [k, { bytes: b.length, at: 0 }])), get: async (k) => (k in f ? { body: new TextEncoder().encode(f[k]), etag: `"${sha(f[k]).slice(0, 32)}"` } : null) });
const list = await storeList(store()), names = Object.keys(files).sort();
is([list.sum, list.files, list.bytes, list.head.sum], [sha(names.map((k) => `${sha(files[k])} ${files[k].length} ${k}\n`).join("")), 4, names.reduce((n, k) => n + files[k].length, 0), sha(files.HEAD)], "the list: each file's sum, length and name, in the order of the names");
is(names.map((k) => k[0]).join(""), "Hrrr", "…capitals first");
const fails = (f) => storeList(f).then(() => "a list", (e) => e.code);
is(await fails(store(Object.fromEntries(Object.entries(files).filter(([k]) => k !== "HEAD")))), "broken", "no HEAD there");
is(await fails(store({ ...files, "a b": "x" })), "broken", "a name that no line can have");
is(await fails({ ...store(), all: async () => new Map([...(await store().all()), ["HEAD", { bytes: 5, at: 0 }]]) }), "moved", "HEAD is another by the time it's read");
{ const k = `repo/data/00/${sha(piece)}`; ok((await storeList(store({ HEAD: "h", [k]: "not that" }))).sum === sha(`${sha("h")} 1 HEAD\n${sha("not that")} 8 ${k}\n`), "a piece that lies in another's folder is read, and not believed by its name"); }

// ---- the word
const W = { site: "https://site.example", folder: "v_" + "ab".repeat(11), hold: "cd".repeat(16), generation: 7, made: 1798740000, list };
const said = { folder: W.folder, head: list.head.sum, hold: W.hold, made: W.made, generation: 7, written: true, read: { sum: list.sum, files: list.files, bytes: list.bytes, from: "2026-12-31T20:00:00.000Z" }, sealed: { epoch: 3, sum: sha("row") }, chain: { seq: 4, head: "c".repeat(43) } };
const word = (x = said, o = {}) => { const body = Buffer.from([o.first ?? "sagebrush-copy-has-folder-v2", o.what ?? "here", o.site ?? W.site, "2026-12-31T20:03:00.000Z", "12", typeof x === "string" ? x : JSON.stringify(x)].join("\n")); return new Uint8Array(Buffer.concat([Buffer.from(sign(null, body, (o.by ?? now).privateKey).toString("base64") + "\n"), body])); };
const no = (x, o, w = W) => wordNo(word(x, o), keys, w);
is(no(), null, "all of it is so: believed"); is(no(said, { by: old }), null, "…also by the older of the two keys");
is(no(said, { by: stranger }), "form", "signed by another key");
{ const b = word(); b[b.length - 30] ^= 1; is(wordNo(b, keys, W), "form", "one byte of it changed"); }
{ const b = Buffer.from(word()), i = b.indexOf(10); is(wordNo(new Uint8Array(Buffer.concat([b.subarray(0, i), Buffer.from("AAAA"), b.subarray(i)])), keys, W), "form", "something more in the signature's line"); }
is([wordNo(new Uint8Array(), keys, W), wordNo(new TextEncoder().encode("no"), keys, W), wordNo(word(), [], W), no("no JSON"), no("null"), no({ ...said, read: undefined }), no({ ...said, more: "x".repeat(5000) })], Array(7).fill("form"), "nothing, no word, no key, no JSON, too long");
is([no(said, { what: "gone" }), no(said, { first: "sagebrush-records-v1" })], ["form", "form"], "signed by the same key for something else");
is([no(said, { site: "https://other.example" }), ...[{ folder: "v_" + "ac".repeat(11) }, { hold: "ce".repeat(16) }, { head: sha("another") }, { generation: 6 }, { generation: "7" }, { made: 1798740001 }].map((x) => no({ ...said, ...x }))], Array(7).fill("other"), "another site, folder, hold, HEAD, number, or an earlier store of the same name");
is([{ written: false }, { written: "true" }, { read: { ...said.read, sum: sha("x") } }, { read: { ...said.read, files: 3 } }, { read: { ...said.read, bytes: list.bytes - 1 } }].map((x) => no({ ...said, ...x })), Array(5).fill("read"), "it isn't written down yet, or what was read isn't what lies there");
is(wordNo(word(), keys, { ...W, made: undefined }), null, "when the store was made isn't known here: not asked");
// ---- what opens it there
is(wordSays(word(), keys, W), { sealed: said.sealed, chain: said.chain }, "a good word says which sealed row is there, and where the key chain ends");
is(no(said, { first: "sagebrush-copy-has-folder-v1" }), "form", "the earlier form, signed well, and with all that the new one has: no word");
is([{ sealed: undefined }, { sealed: null }, { sealed: { ...said.sealed, epoch: "3" } }, { sealed: { ...said.sealed, epoch: -1 } }, { sealed: { ...said.sealed, sum: "ab" } }, { chain: undefined }, { chain: null }, { chain: { ...said.chain, seq: "4" } }, { chain: { ...said.chain, seq: -1 } }, { chain: { ...said.chain, seq: 1.5 } }, { chain: { ...said.chain, head: "c".repeat(44) } }, { chain: { ...said.chain, head: "+".repeat(43) } }].map((x) => no({ ...said, ...x })), Array(12).fill("form"), "without the row or the chain's end, or with something else there: no word");
{ const L = "mnopcefgh", e = (seq, head = L[seq]) => ({ seq, head: head.repeat(43) }), own = (last, adds = last, base = 0) => ({ base, hashes: [...L].slice(base, last + 1).map((x) => x.repeat(43)), adds }), s = (w, shown, o, recent = true) => chainSays(e(...[w].flat()), e(...[shown].flat()), o, recent);
  is([s(4, 4, own(4)), s(4, 4, own(4), false), s(0, 0, own(0)), s(4, 4, own(4, 4, 4))], Array(4).fill("same"), "the same end in all three, the first entry too, and where a chain was begun anew");
  is([s(5, 4, own(5, 4)), s(7, 4, own(7, 4)), s(4, 4, own(7, 4)), s(5, 6, own(7, 4)), s(4, 7, own(7, 4), false)], Array(5).fill("same"), "only browsers let in since, one or more, whoever of the two has heard of them");
  is([s(5, 4, own(5)), s(7, 4, own(7, 6)), s(7, 5, own(7, 6)), s(4, 4, own(5)), s(5, 4, own(5, 4), false), s(5, 3, own(5, 4, 4))], Array(6).fill("again"), "anything else since, a day gone by, or so long ago that the chain begins later: a browser looks again");
  is([s(4, 5, own(4)), s(5, 4, own(4)), s(4, [4, "d"], own(4)), s(5, [4, "d"], own(5, 4))], Array(4).fill("again"), "this computer's chain is shorter, or hasn't what the browser saw: asked too");
  is([s(3, 4, own(4)), s(5, 7, own(7, 6)), s(3, 4, own(4, 4, 4)), s(4, 4, null)], Array(4).fill("wait"), "the second place is behind by more than that, or there's no chain to look at: a newer word has to come");
  is([s([4, "d"], 4, own(4)), s([5, "d"], 4, own(7, 4)), s([7, "d"], 7, own(7, 4)), s([4, "d"], 4, own(5, 4))], Array(4).fill("other"), "the second place has another entry at that number: another chain"); }
done();
