// ci: web-sync.4 order=52 runner=bun
// A private link's sealing (web/workspace/e2e/link-seal.ts): what goes up opens with the link's key and nothing else, and
// nothing cut short, reordered, changed, or taken from another file or link opens.
//   bun web/workspace/test-e2e-link-seal.mjs
import { linkKey, newLinkKey, openFile, openManifest, plainSize, sealedSize, sealFile, sealManifest } from "./e2e/link-seal.ts";
import { CHUNK } from "./e2e/chunks.ts";

let count = 0, failures = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 400) : "")); if (!c) failures++; };
const refused = (p) => Promise.resolve().then(p).then(() => false, () => true);
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const bytes = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(n, i + 65536))); return b; };

const { text, key } = await newLinkKey(), other = await newLinkKey();
{
  const back = await linkKey(text), f = await sealFile(key, "a.txt", bytes(10));
  ok(/^[A-Za-z0-9_-]{43}$/.test(text) && text !== other.text && back && back.extractable === false && same(await openFile(back, f.file, f.sealed), await openFile(key, f.file, f.sealed)), "a key as it stands in the link opens what it sealed, and can't be read out again", text);
  const last = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", odd = text.slice(0, 42) + last[last.indexOf(text[42]) + 1];
  const no = [undefined, null, "", text.slice(1), text + "A", text.slice(0, 42) + "+", " " + text.slice(1), odd];
  ok((await Promise.all(no.map(linkKey))).every((k) => k === null), "what isn't a link's key, or is one written another way, is none");
}
const sizes = [0, 1, 1000, CHUNK - 1, CHUNK, CHUNK + 1, 3 * CHUNK + 5];
for (const n of sizes) {
  const b = bytes(n), { sealed, file } = await sealFile(key, "x", b);
  ok(sealed.length === sealedSize(n) && plainSize(sealed.length) === n && file.size === n && same(await openFile(key, file, sealed), b), `${n} bytes: sealed, and opened as they were`);
}
ok([0, 32, 47, 32 + CHUNK + 16 + 1, 32 + CHUNK + 16 + 16].every((n) => plainSize(n) === null || sealedSize(plainSize(n)) === n) && [0, 32, 47, 32 + CHUNK + 16 + 1].every((n) => plainSize(n) === null), "a size nothing sealed has is none");

{
  const b = bytes(2 * CHUNK + 9), one = await sealFile(key, "x", b), two = await sealFile(key, "x", b), size = CHUNK + 16;
  ok(!same(one.sealed, two.sealed) && one.file.id !== two.file.id && one.file.sha256 === two.file.sha256, "the same file twice: nothing in what goes up says so");
  const change = (f) => { const c = one.sealed.slice(); f(c); return c; };
  const piece = (i) => one.sealed.slice(32 + i * size, 32 + (i + 1) * size);
  const wrong = {
    "a bit of the seal id": change((c) => { c[3] ^= 1; }), "a bit of a chunk": change((c) => { c[32 + size + 7] ^= 1; }), "a bit of the last tag": change((c) => { c[c.length - 1] ^= 1; }),
    "two chunks changed about": change((c) => { c.set(piece(1), 32); c.set(piece(0), 32 + size); }),
    "its last chunk gone": one.sealed.slice(0, 32 + 2 * size), "a byte gone": one.sealed.slice(0, -1), "a byte more": (() => { const c = new Uint8Array(one.sealed.length + 1); c.set(one.sealed); return c; })(),
    "a chunk of the same file's other sealing": change((c) => { c.set(two.sealed.subarray(32, 32 + size), 32); }), "the same file's other sealing": two.sealed, "nothing": new Uint8Array(0),
  };
  const opened = [];
  for (const [what, c] of Object.entries(wrong)) if (!(await refused(() => openFile(key, one.file, c)))) opened.push(what);
  ok(!opened.length, "changed, cut short, put in another order, or another's: doesn't open", opened);
  ok(await refused(() => openFile(other.key, one.file, one.sealed)), "another link's key doesn't open it");
  ok((await refused(() => openFile(key, { ...one.file, size: b.length - 1 }, one.sealed))) && (await refused(() => openFile(key, { ...one.file, sha256: "0".repeat(64) }, one.sealed))), "nor as a file of another size or hash");
  const mine = b.slice(), p = sealFile(key, "x", mine);
  mine.fill(7);
  const r = await p;
  ok(same(await openFile(key, r.file, r.sealed), b), "the bytes changed by the page while they are sealed: what was given is what is in it");
}

{
  const a = await sealFile(key, "notes/été 数.ipynb", bytes(50)), b = await sealFile(key, "b.py", bytes(20));
  const m = { title: "My plans", license: "CC-BY-4.0", author: "Ada", created: "2027-01-02T03:04:05.000Z", files: [a.file, b.file] };
  const up = await sealManifest(key, m), back = await openManifest(key, up);
  ok(JSON.stringify(back) === JSON.stringify({ title: m.title, created: m.created, files: m.files, license: m.license, author: m.author }), "the list of files, its title and who it's by, back as they were", back);
  const seen = Buffer.concat([up, a.sealed, b.sealed]).toString("latin1");
  ok(!["My plans", "Ada", "notes", "b.py", "CC-BY", a.file.id, a.file.sha256].some((w) => seen.includes(w)), "nothing of it can be read in what goes up");
  ok((await refused(() => openManifest(other.key, up))) && (await refused(() => openManifest(key, a.sealed))) && (await refused(() => openFile(key, a.file, up))) && (await refused(() => openFile(key, a.file, b.sealed))), "a file isn't taken for the list, nor the list for a file, nor one file for another");
  const bads = [{ ...m, title: "" }, { ...m, files: [] }, { ...m, files: [a.file, a.file] }, ...["/etc/x", "../x", "a//b", "a/./b", "a\\b", "", "a\nb", "\ud800"].map((path) => ({ ...m, files: [{ ...a.file, path }] })), { ...m, files: [{ ...a.file, id: "x" }] }, { ...m, files: [{ ...a.file, size: -1 }] }, { ...m, files: [{ ...a.file, extra: 1, sha256: "zz" }] }];
  const taken = [];
  for (const x of bads) if (!(await refused(() => sealManifest(key, x)))) taken.push(x);
  ok(!taken.length, "a list with no files, one file twice, or a path out of its folder isn't made", taken);
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
