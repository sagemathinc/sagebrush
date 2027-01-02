// The fs.* verbs on the assembled host (host/src/verbs/fs.ts over the real transport): a paired client reads, writes,
// lists, moves, trashes and restores the person's files; refusals are FILE errors with a reason; bad params are
// BAD_PARAMS; the host's own folder is denied; folder watches tell only the connection that asked, and end when it
// closes.
//   bun host/test/test-fs-verbs.mjs
// ci: checks.1 order=59 runner=bun
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ERR } from "../src/protocol.ts";
import { startHost } from "../src/main.ts";
import { Place } from "../src/files/place.ts";
import { Pieces } from "../src/files/pieces.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("fs-verbs");
const root = tempHome("sbfsv-");
const home = join(root, "home");
mkdirSync(join(home, "docs"), { recursive: true });
writeFileSync(join(home, "docs", "a.txt"), "hello files\n");
const STUBS = new URL("./stubs/", import.meta.url).pathname;
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "Test Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const dev = newDevice();
const { client: A, reply } = await pairedClient({ ...at, device: dev }, { kind: "browser", code: H.pairingLink().code });
ok(reply?.result?.paired === "new", "a browser pairs", reply);
const r = (c, m, p) => c.call(m, p);

const hm = await r(A, "fs.home", {});
ok(hm.result?.home === home && hm.result?.place === "test-box", "fs.home: the home folder and this host's place name", hm);
{
  // (a home folder that is a link: where it leads, too)
  const way = join(root, "way");
  symlinkSync(home, way);
  const at = new Place({ home: way, dir: join(way, ".h") });
  ok(at.home === way && at.homeReal() === realpathSync(home) && !("real" in hm.result) === (realpathSync(home) === home), "a home folder that is a link: its real path is known, and said only then", [at.home, at.homeReal(), hm.result]);
  rmSync(way);
}
const rd = await r(A, "fs.read", { path: join(home, "docs", "a.txt") });
ok(Buffer.from(rd.result?.data ?? "", "base64").toString() === "hello files\n" && rd.result?.size === 12 && typeof rd.result?.etag === "string", "fs.read: the bytes (base64), size and etag", rd);
const wr = await r(A, "fs.write", { path: join(home, "docs", "a.txt"), data: Buffer.from("changed\n").toString("base64"), etag: rd.result.etag });
ok(typeof wr.result?.etag === "string" && readFileSync(join(home, "docs", "a.txt"), "utf8") === "changed\n", "fs.write over the version read: written", wr);
const stale = await r(A, "fs.write", { path: join(home, "docs", "a.txt"), data: Buffer.from("lost\n").toString("base64"), etag: rd.result.etag });
ok(stale.result?.conflict === true && stale.result?.etag === wr.result.etag && readFileSync(join(home, "docs", "a.txt"), "utf8") === "changed\n", "fs.write with a stale etag: a conflict and the etag now, nothing written", stale);
const cr = await r(A, "fs.write", { path: join(home, "docs", "a.txt"), data: "", create: true });
ok(cr.error?.code === ERR.FILE && cr.error.data?.reason === "exists", "create over an existing file: a FILE error, reason exists", cr);
const nf = await r(A, "fs.stat", { path: join(home, "nope") });
ok(nf.error?.code === ERR.FILE && nf.error.data?.reason === "not_found" && /no such/.test(nf.error.message), "a missing path: FILE, reason not_found, said plainly", nf);
const keys = await r(A, "fs.read", { path: join(home, ".sagebrush-host", "host-keys.json") });
ok(keys.error?.code === ERR.FILE && keys.error.data?.reason === "denied" && !keys.result, "the host's own keys: denied, nothing of them sent", keys);
symlinkSync(join(home, ".sagebrush-host"), join(home, "docs", "sneaky"));
const viaLink = await r(A, "fs.list", { path: join(home, "docs", "sneaky") });
ok(viaLink.error?.data?.reason === "denied", "listing the host's folder through a link: denied", viaLink);
const ls = await r(A, "fs.list", { path: home });
ok(ls.result?.entries?.some((e) => e.name === "docs") && !ls.result.entries.some((e) => e.name === ".sagebrush-host"), "fs.list of home: never the host's folder", ls.result?.entries?.map((e) => e.name));
const pg = await r(A, "fs.list", { path: join(home, "docs"), offset: 0, limit: 10 });
ok(typeof pg.result?.version === "string" && pg.result.total >= 1, "fs.list with offset/limit: a page, with its version and total", pg);
ok((await r(A, "fs.read", { path: "docs/a.txt" })).error?.data?.reason === "refused" && (await r(A, "fs.read", {})).error?.code === ERR.BAD_PARAMS, "a relative path: refused; no path: BAD_PARAMS");
ok((await r(A, "fs.write", { path: join(home, "x"), data: "not base64!" })).error?.code === ERR.BAD_PARAMS && (await r(A, "fs.read", { path: join(home, "docs", "a.txt"), length: -1 })).error?.code === ERR.BAD_PARAMS, "data that isn't base64, a negative length: BAD_PARAMS");
const mk = await r(A, "fs.mkdir", { path: join(home, "new") });
const mv = await r(A, "fs.rename", { from: join(home, "docs", "a.txt"), to: join(home, "new", "a.txt") });
ok(mk.result?.existed === false && mv.result?.to === join(home, "new", "a.txt"), "fs.mkdir and fs.rename", [mk, mv]);
for (const [i, expect] of [null, {}, {files:-1,sum:"0".repeat(64)}, {files:1,sum:"short"}].entries()) {
  const path = join(home, "bad-expect-" + i);
  mkdirSync(path);
  const bad = await r(A, "fs.trash", {path, expect});
  ok(bad.error?.code === ERR.BAD_PARAMS && existsSync(path), "malformed folder expectation refused before moving " + i, bad);
}
const tr = await r(A, "fs.trash", { path: join(home, "new", "a.txt") });
const tl = await r(A, "fs.trashList", {});
const rs = await r(A, "fs.restore", { id: tr.result?.id });
ok(tl.result?.items?.some((i) => i.id === tr.result?.id) && rs.result?.path === join(home, "new", "a.txt") && readFileSync(join(home, "new", "a.txt"), "utf8") === "changed\n", "fs.trash, fs.trashList and fs.restore", [tr, rs]);
const sr = await r(A, "fs.search", { query: "a.txt" });
ok(sr.result?.results?.some((x) => x.path === join(home, "new", "a.txt")), "fs.search: names under home", sr);
ok((await r(A, "fs.search", { query: "" })).error?.code === ERR.BAD_PARAMS, "fs.search with no words: BAD_PARAMS");

// ================= review witnesses
// (8) data that isn't canonical base64 never empties a file
writeFileSync(join(home, "keep.txt"), "keep");
const ke = (await r(A, "fs.stat", { path: join(home, "keep.txt") })).result.etag;
const b8 = await r(A, "fs.write", { path: join(home, "keep.txt"), data: "A", etag: ke });
ok(b8.error?.code === ERR.BAD_PARAMS && readFileSync(join(home, "keep.txt"), "utf8") === "keep", "fs.write with data \"A\" (not base64): BAD_PARAMS, the file as it was", b8);
// (13) a 12 MiB file is read in slices that fit the channel; a 12 MiB write is refused plainly
writeFileSync(join(home, "big.bin"), Buffer.alloc(12 << 20, 1));
const b13 = await r(A, "fs.read", { path: join(home, "big.bin") });
ok(b13.result?.more === true && Buffer.from(b13.result.data, "base64").length === 8 << 20 && b13.result.size === 12 << 20, "fs.read of a 12 MiB file: an 8 MiB slice, with more", { more: b13.result?.more, err: b13.error });
const b13b = await r(A, "fs.read", { path: join(home, "big.bin"), offset: 8 << 20 });
ok(Buffer.from(b13b.result?.data ?? "", "base64").length === 4 << 20 && !b13b.result?.more, "…and the rest from its offset");
const w13 = await A.call("fs.write", { path: join(home, "big2.bin"), data: Buffer.alloc(10 << 20, 2).toString("base64") }, 20000);
ok(w13.error?.code === ERR.BAD_PARAMS && /8 MB/.test(w13.error.message), "fs.write of 10 MiB (it fits the channel): refused plainly, at most 8 MB a write", w13.error);
ok(!existsSync(join(home, "big2.bin")), "…nothing written");
// (round 2) the limit is 8 MiB of bytes exactly: one byte over refused, 8 MiB itself written
const w13c = await A.call("fs.write", { path: join(home, "big3.bin"), data: Buffer.alloc((8 << 20) + 1, 3).toString("base64") }, 20000);
ok(w13c.error?.code === ERR.BAD_PARAMS && !existsSync(join(home, "big3.bin")), "fs.write of 8 MiB and one byte: refused, nothing written", w13c.error);
const w13d = await A.call("fs.write", { path: join(home, "big4.bin"), data: Buffer.alloc(8 << 20, 4).toString("base64") }, 20000);
ok(typeof w13d.result?.etag === "string" && existsSync(join(home, "big4.bin")) && statSync(join(home, "big4.bin")).size === 8 << 20, "fs.write of 8 MiB exactly: written", w13d.error);
// (20) listing options without offset or limit: a page, filtered, with find
mkdirSync(join(home, "opts")); writeFileSync(join(home, "opts", ".dot"), "d"); writeFileSync(join(home, "opts", "file"), "f");
const l20 = await r(A, "fs.list", { path: join(home, "opts"), hidden: false, find: ["file"] });
ok(l20.result?.entries?.map((e) => e.name).join() === "file" && l20.result.found?.file === 0, "fs.list with hidden: false and find: dot files left out, the name's place found", l20.result);

// ================= a write whose bytes come in pieces
{
  const file = join(home, "pieces.bin"), text = () => readFileSync(file, "utf8");
  writeFileSync(file, "before");
  const etag = (await r(A, "fs.stat", { path: file })).result.etag;
  const b64 = (x) => Buffer.from(x).toString("base64"), sum = (x) => createHash("sha256").update(x).digest("hex");
  const part = (c, save, at, x) => r(c, "fs.part", { save, at, data: b64(x) }), why = (x) => x.error?.data?.reason;
  const write = (c, save, x, o = {}) => r(c, "fs.write", { path: file, save, size: Buffer.byteLength(x), sha256: sum(x), ...o });
  ok(reply.result.saves === 1, "hello says that this host takes a file in pieces", reply.result);
  const p = await Promise.all([part(A, "one", 0, "né"), part(A, "one", 3, "w te"), part(A, "one", 7, "xt\r\n")]);
  ok(p.map((x) => x.result?.have).join() === "3,7,11" && text() === "before", "three pieces, sent at once: each answered with what is there, the file as it was", p);
  ok(why(await part(A, "two", 0, "x")) === "busy" && (await r(A, "fs.drop", { save: "two" })).result?.dropped === false, "a second save on the connection: busy, and the first is untouched");
  const w = await write(A, "one", "néw text\r\n", { etag });
  ok(typeof w.result?.etag === "string" && w.result.created === false && text() === "néw text\r\n", "fs.write with their size and SHA-256: the file is what was meant", w);
  ok(why(await write(A, "one", "néw text\r\n", { etag: w.result?.etag })) === "parts", "the same save again: this host has nothing of it");
  await part(A, "old", 0, "lost");
  const st = await write(A, "old", "lost", { etag });
  ok(st.result?.conflict === true && st.result.etag === w.result?.etag && text() === "néw text\r\n", "pieces for a version that isn't the file's any more: a conflict, nothing written", st);
  await part(A, "sum", 0, "abc");
  ok(why(await write(A, "sum", "abd")) === "parts" && why(await write(A, "sum", "abc")) === "parts" && text() === "néw text\r\n", "another SHA-256: nothing written, and the save is over");
  await part(A, "len", 0, "abc");
  ok(why(await r(A, "fs.write", { path: file, save: "len", size: 4, sha256: sum("abc") })) === "parts" && text() === "néw text\r\n", "another size: nothing written");
  await part(A, "gap", 0, "abc");
  ok(why(await part(A, "gap", 4, "e")) === "parts" && why(await part(A, "gap", 3, "d")) === "parts", "a piece that doesn't begin where the last one ended ends the save");
  await part(A, "drop", 0, "abc");
  ok((await r(A, "fs.drop", { save: "drop" })).result?.dropped === true && why(await write(A, "drop", "abc")) === "parts", "fs.drop: forgotten");
  const no = await Promise.all([part(A, "a b", 0, "x"), part(A, "ok", 0, ""), r(A, "fs.part", { save: "ok", at: 0, data: "A" }), r(A, "fs.part", { save: "ok", data: "AAAA" }), r(A, "fs.write", { path: file, save: "ok", size: 1, sha256: "x" }), r(A, "fs.write", { path: file, save: "ok", size: 1, sha256: sum("x"), data: "eA==" })]);
  ok(no.every((x) => x.error?.code === ERR.BAD_PARAMS), "a name with a space, no bytes, no base64, no place, no SHA-256, data and pieces: BAD_PARAMS", no);
  const denied = join(home, ".sagebrush-host", "x");
  await part(A, "deny", 0, "abc");
  ok(why(await r(A, "fs.write", { path: denied, save: "deny", size: 3, sha256: sum("abc") })) === "denied" && !existsSync(denied), "into the host's own folder: denied, as with data");
  await part(A, "big", 0, Buffer.alloc(5 << 20));
  const over = await A.call("fs.part", { save: "big", at: 5 << 20, data: Buffer.alloc((3 << 20) + 1).toString("base64") }, 20000);
  ok(over.error?.code === ERR.BAD_PARAMS && /8 MB/.test(over.error.message), "8 MiB and one byte in pieces: refused as in one call", over);
  const { client: C } = await pairedClient({ ...at, device: dev }, { kind: "browser" });
  await part(C, "his", 0, "abc");
  ok(why(await write(A, "his", "abc")) === "parts" && (await part(C, "his", 3, "d")).result?.have === 4, "a save belongs to its connection");
  ok(H.files.pieces.bytes === 4, "4 bytes are held", H.files.pieces.bytes);
  C.close();
  ok(await until(() => H.files.pieces.bytes === 0, 4000), "the connection's end forgets them", H.files.pieces.bytes);
  const P = new Pieces(10, 12, 60), refused = (f) => { try { f(); return null; } catch (e) { return e.data?.reason; } };
  P.add("a", "s", 0, Buffer.alloc(8));
  ok(refused(() => P.add("b", "s", 0, Buffer.alloc(5))) === "busy" && P.add("b", "s", 0, Buffer.alloc(4)) === 4 && P.bytes === 12, "all connections together hold no more than they may", P.bytes);
  ok(await until(() => P.bytes === 0, 2000) && refused(() => P.take("a", "s", 8, "")) === "parts", "a save without a new piece for a while is forgotten");
}

// ================= folder watches: only the connection that asked; ended when it closes
const { client: B } = await pairedClient({ ...at, device: dev }, { kind: "browser" });
const w = await r(A, "fs.watch", { path: join(home, "new") });
ok(w.result?.watching === 1, "fs.watch: watching", w);
ok((await r(A, "fs.watch", { path: join(home, ".sagebrush-host") })).error?.data?.reason === "denied", "fs.watch of the host's folder: denied");
writeFileSync(join(home, "new", "b.txt"), "b");
ok(await until(() => A.notes.some((n) => n.method === "fs.changed" && n.params?.path === join(home, "new")), 4000), "a change: fs.changed to the watching connection");
await new Promise((res) => setTimeout(res, 300));
ok(!B.notes.some((n) => n.method === "fs.changed"), "…and not to another connection, even the same device's");
ok(H.files.hub.size === 1, "one OS watch");
A.close();
ok(await until(() => H.files.hub.size === 0, 4000), "the connection closed: its watches ended, no OS watch left", H.files.hub.size);
const un = await r(B, "fs.unwatch", { path: join(home, "new") });
ok(un.result?.removed === false, "fs.unwatch of a folder this connection never watched: removed false");
B.close();
H.stop();
done();
