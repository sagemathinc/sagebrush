// A browser's word that it opened a copy with what the account keeps (web/workspace/hostlink/opened-word.ts), against the real store and the
// page's own core: what it names is what lies there, and there's no word where the account's key doesn't open it, where it isn't listed, or where
// it changed meanwhile. The site in between is a stand-in.
//   bun web/cloud/hostdrive/test-opened-word.mjs
// ci: checks.1 order=61 runner=bun
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCopy } from "../../workspace/copy-reader.ts";
import { openedProof, provesOpened } from "../../../host/src/drive/opened-proof.ts";
import { openedWord } from "../../workspace/hostlink/opened-word.ts";
import { workshop } from "./drive-kit.mjs";
import { check } from "../../../host/test/kit.mjs";

const { ok, done } = check("opened-word");
const root = mkdtempSync(join(tmpdir(), "sbopened-"));
const { store, put, PASS, volumeStore, saveIn } = await workshop(root);
const sum = (b) => createHash("sha256").update(b).digest("hex"), HOST = "h".repeat(26), FOLDER = "0".repeat(31) + "1";
const v = await store.volume(), D = join(root, "work"), state = join(root, "state");
for (let i = 0; i < 12; i++) put(D, `in/${i % 3}/f${i}.txt`, `file ${i} `.repeat(50 + i));
put(D, "large.bin", Buffer.alloc(9 << 20, 7)); put(D, "huge.bin", Buffer.alloc(17 << 20, 7));
await saveIn(v, D, { state });
const s = await volumeStore(v, "ro");
/** the site: the account's list, and the objects as they lie in the store */
const site = { asked: [], folders: [{ host: HOST, folder: FOLDER, volume: v.volume }], swap: {}, status: 200, short: false, after: null };
const ask = async (url, init, short) => {
  const u = new URL(url, "http://x"), q = u.searchParams; site.asked.push(u.pathname.split("/").pop() + (q.get("key") ? ` ${q.get("key")}` : ""));
  if (site.status !== 200) return new Response("no", { status: site.status });
  if (u.pathname.endsWith("/hosts")) { if (site.short) short.without(new Error("no token")); return Response.json({ hosts: [{ host: HOST, volume: "another" }], ...(site.folders ? { folders: site.folders } : {}) }); }
  if (q.get("host") !== HOST || q.get("folder") !== FOLDER) return new Response("no", { status: 404 });
  if (u.pathname.endsWith("/keys")) return Response.json({ keys: (await s.names("repo/keys/")).map((k) => k.replace(/^repo\/keys\//, "")) });
  const k = q.get("key"), b = site.swap[k] ?? (await s.get(k))?.body;
  await site.after?.(k);
  return b ? new Response(b) : new Response("no", { status: 404 });
};
const volumes = [], J = JSON.stringify, ROW = "sealed-text", NUMBER = "1".repeat(64), NAMED = ["large.bin", "in/0/f0.txt", "in/1/f4.txt"];
const word = (password = PASS, more = {}) => openedWord({ host: HOST, folder: FOLDER, number: NUMBER, files: NAMED, ask, kept: async (h, vol) => { volumes.push([h, vol]); return password && { password, row: ROW }; }, load: async () => ({ openCopy }), ...more });
const threw = (p) => p.then((x) => x, (e) => `threw: ${e.message}`);

const head = (await s.get("HEAD")).body, h = JSON.parse(new TextDecoder().decode(head)), key = (await s.get(`repo/keys/${(await s.names("repo/keys/"))[0].replace(/^repo\/keys\//, "")}`)).body;
const w = await threw(word());
ok(w.volume === v.volume && w.snapshot === h.snapshot && w.head === sum(head) && w.key === sum(key), "the copy, its version, and the sums of HEAD and of the key file, as they lie in the store", w);
ok(volumes[0]?.[0] === HOST && volumes[0]?.[1] === v.volume, "what opens it is asked of the account, for the copy that the account's own list names", volumes);
ok(J(w.sums) === J(NAMED.map((p) => { const b = readFileSync(join(D, p)); return { size: b.length, sha256: sum(b) }; })), "the files that were asked for, each by its size and the sum of the file on the disk", w.sums);
ok(!/large|in\/|\.txt/.test(J(w)) && !J(w).includes(PASS), "no file's name is in the word, nor the password", w);
const own = createHmac("sha256", PASS).update(["sagebrush folder opened v1", NUMBER, HOST, v.volume, h.snapshot, sum(head), sum(key), sum(ROW), ...w.sums.map((x) => `${x.size} ${x.sha256}`), ""].join("\n")).digest("hex");
{ const c = (x) => x.repeat(64); ok((await openedProof("correct horse", c("0"), { host: "h1", volume: "v1", snapshot: c("a"), head: c("b"), key: c("c"), row: c("d"), sums: [] })) === "7a77efcf3cee1c5661e9c7e38963a2c9a72c297212bee75eac2098b7c3a90e71", "the example that both sides are tested against"); }
ok(w.proof === own, "the proof, made anew by another program out of what the computer has", [w.proof, own]);
{ const o = { host: HOST, ...w }, is = (x = {}, pw = PASS, n = NUMBER, p = w.proof) => provesOpened(p, pw, n, { ...o, ...x });
  ok(await is(), "the computer takes it");
  const no = [await is({}, "q".repeat(43)), await is({}, PASS, "2".repeat(64)), await is({ host: "g".repeat(26) }), await is({ volume: "other" }), await is({ snapshot: "a".repeat(64) }), await is({ head: "a".repeat(64) }), await is({ key: "a".repeat(64) }), await is({ sums: w.sums.slice(1) }), await is({ sums: w.sums.toReversed() }), await is({ row: "f".repeat(64) }), await is({ row: "-" }), await is({ volume: "a\nb" }), await is({}, PASS, NUMBER, w.proof.slice(1)), await is({}, PASS, NUMBER, "")];
  ok(no.every((x) => x === false), "…and none for another password, question, computer, copy, version, HEAD, key file or sample", no); }
ok(/^threw/.test(await threw(word(PASS, { files: ["in/none"] }))), "a file that isn't in the copy: no word");
site.asked = []; ok(/isn't a small one/.test(await threw(word(PASS, { files: ["huge.bin"] }))) && /isn't a small one/.test(await threw(word(PASS, { files: ["in"] }))), "a large one, or a folder: not taken into the page's memory");

ok((await threw(word("q".repeat(43)))).no === "password", "a password that doesn't open it: that's said, and no word");
ok((await threw(word(null))).no === "keys", "nothing sealed that this browser opens: no word");
site.folders = [{ host: HOST, folder: "f".repeat(32), volume: v.volume }, { host: "g".repeat(26), folder: FOLDER, volume: v.volume }]; site.asked = [];
ok((await threw(word())).no === "none" && site.asked.join() === "hosts", "another folder's, or another computer's: not taken for it, and nothing of it fetched", site.asked);
site.folders = undefined; ok((await threw(word())).no === "none", "a site that lists no folders");
site.folders = [{ host: HOST, folder: FOLDER }]; site.short = true; ok((await threw(word())).no === "device", "a list that doesn't say which they are to this browser"); site.short = false; site.folders = [{ host: HOST, folder: FOLDER, volume: v.volume }];
site.status = 503; ok(/^threw/.test(await threw(word())), "the site can't say: no answer, neither yes nor no"); site.status = 200;

const swap = async (o) => { site.swap = o; const x = await threw(word()); site.swap = {}; return x; }, bad = (b) => { const c = Uint8Array.from(b); c[c.length >> 1] ^= 1; return c; };
const [ix] = h.index; ok(/^threw/.test(await swap({ [`repo/index/${ix}`]: bad((await s.get(`repo/index/${ix}`)).body) })), "one byte of the index changed: no word");
ok(/^threw/.test(await swap({ [`repo/snapshots/${h.snapshot}`]: bad((await s.get(`repo/snapshots/${h.snapshot}`)).body) })), "one byte of the version changed: no word");
site.asked = []; await word(); const packs = {}; for (const k of site.asked.map((x) => x.split(" ")[1]).filter((k) => k?.startsWith("repo/data/"))) packs[k] = bad((await s.get(k)).body);
ok(Object.keys(packs).length > 0 && /^threw/.test(await swap(packs)), "what the files lie in changed: no word");
// (saved anew between the first look and the last)
let once = true; site.after = async (k) => { if (once && k?.startsWith("repo/snapshots/")) { once = false; put(D, "in/new.txt", "new"); await saveIn(v, D, { state }); } };
ok(/^threw: the copy changed/.test(await threw(word())) && !once, "saved anew while it was opened: no word for either"); site.after = null;
const w2 = await word(); ok(w2.snapshot !== w.snapshot && w2.head !== w.head && w2.key === w.key, "…and asked again, the word is for the new one", w2);
{ // a folder without a file
  const v3 = await store.volume(), D3 = join(root, "only"); put(D3, "a/one.txt", ""); await saveIn(v3, D3, {}); const s3 = await volumeStore(v3, "ro"), names = (await s3.names("repo/keys/")).map((k) => k.replace(/^repo\/keys\//, ""));
  const x = await threw(openedWord({ host: HOST, folder: FOLDER, number: NUMBER, files: ["a/one.txt"], kept: async () => ({ password: PASS, row: ROW }), load: async () => ({ openCopy }), ask: async (u) => { const q = new URL(u, "http://x"); return q.pathname.endsWith("hosts") ? Response.json({ folders: [{ host: HOST, folder: FOLDER, volume: v3.volume }] }) : q.pathname.endsWith("keys") ? Response.json({ keys: names }) : new Response((await s3.get(q.searchParams.get("key"))).body); } }));
  ok(x.sums?.length === 1 && x.sums[0].size === 0 && x.sums[0].sha256 === sum(""), "a single empty file: read, and that's all there is", x);
}
store.stop();
done();
