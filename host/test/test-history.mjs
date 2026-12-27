// TimeTravel's versions of a host's files, kept by the host for every browser paired with it (host/src/history/history.ts,
// verbs/history.ts), over the real transport and the page's own side (web/workspace/tt-host.ts): what one browser makes the
// other reads; only what the host read back is answered; renames, the Trash, copies and moves by programs; a restart; and what
// a program put or changed in the folder is never followed, shown as whole, or taken for "no history".
//   bun host/test/test-history.mjs
// ci: checks.1 order=59 runner=bun
import "../../web/workspace/tt-on-suites.mjs";
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { ERR } from "../src/protocol.ts";
import { Histories, HistoryError, LIMITS } from "../src/history/history.ts";
import { addTo, bigName, docFolder, newId, pack, packOne } from "../../web/workspace/tt-logs.ts";
import { Changed, parted } from "../../web/workspace/tt-store.ts";
import { snapFolder } from "../../web/workspace/tt-snap.ts";
import { hostTimeTravel } from "../../web/workspace/tt-host.ts";
import { all, browser, host, idsOf, line, linesOf, md, same, start, why } from "./history-kit.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("history");
const root = tempHome("sbhist-"), home = join(root, "home"), dir = join(home, ".sagebrush-host"), store = join(dir, "history");
mkdirSync(join(home, "notes"), { recursive: true });
let H = (host.now = start(home));
const put = (p, text) => writeFileSync(join(home, p), text);
const A = await browser("Laptop"), B = await browser("Tablet");

// ---- two browsers
put("notes/a.md", "one\n");
ok((await A.tt.read(md("/notes/a.md"))) === null, "a file without versions: none, said as null");
const a1 = [line("one"), line("two")], b1 = [line("three")];
ok(same(await A.tt.add(md("/notes/a.md"), a1), a1.map((l) => l.id)), "versions sent: the host answers the ids it read back");
ok(same(await B.tt.add(md("/notes/a.md"), b1), b1.map((l) => l.id)), "another browser's, of the same file");
const both = [...a1, ...b1].map((l) => l.id);
ok(same(await idsOf(await A.tt.read(md("/notes/a.md"))), both) && same(await idsOf(await B.tt.read(md("/notes/a.md"))), both), "each browser reads both browsers' versions");
{
  const p = parted(await linesOf(await A.tt.read(md("/notes/a.md"))));
  ok(same(p.who.values(), ["Laptop", "Tablet"]) && same(p.kinds, ["text"]) && same(p.versions.lines.keys(), both), "each log says whose it is, and the history what it is of", [[...p.who], p.kinds]);
}
const C = await browser("New one");
ok(same(await idsOf(await C.tt.read(md("/notes/a.md"))), both), "a browser paired later reads them all");
{
  const before = all(store).map((f) => f + readFileSync(f).length).join();
  ok(same(await A.tt.add(md("/notes/a.md"), a1), a1.map((l) => l.id)) && all(store).map((f) => f + readFileSync(f).length).join() === before, "sent again: answered as there, and nothing is written");
}
ok(all(home).filter((f) => !f.startsWith(dir + "/")).map((f) => f.slice(home.length)).join() === "/notes/a.md", "nothing is written among the person's files", all(home).filter((f) => !f.startsWith(dir + "/")));
ok(all(store).every((f) => (statSync(f).mode & 0o077) === 0) && (statSync(store).mode & 0o077) === 0, "the folder and its files are for this user alone");
{
  const told = [], off = B.tt.watch((p) => told.push(p));
  await until(() => B.calls.includes("history.watch"), 3000); await B.tt.read(md("/notes/a.md"));
  const l = line("live"); await A.tt.add(md("/notes/a.md"), [l]); both.push(l.id);
  ok(await until(() => told.includes("/notes/a.md"), 3000), "a browser that watches is told when another one's versions come", told);
  const n = told.length, own = line("own"); await B.tt.add(md("/notes/a.md"), [own]); both.push(own.id);
  await A.tt.read(md("/notes/a.md")); await new Promise((r) => setTimeout(r, 60));
  ok(told.length === n, "but not of its own", told);
  off();
}

// ---- long ones
{
  const pic = Array.from({ length: 40 }, () => newId()).join("").repeat(8), rnd = Buffer.from(crypto.getRandomValues(new Uint8Array(65536))).toString("base64");
  let huge = ""; while (huge.length < 13e6) huge += Buffer.from(crypto.getRandomValues(new Uint8Array(65536))).toString("base64");
  const l = [line(pic), line(rnd), line(huge)];
  put("notes/big.md", "big\n");
  ok(same(await A.tt.add(md("/notes/big.md"), l), l.map((x) => x.id)) && A.calls.includes("history.put"), "a version longer than one call carries goes over in parts");
  const got = await linesOf(await B.tt.read(md("/notes/big.md")));
  ok(got.lines.get(l[2].id)?.at.patch[0] === huge && got.lines.get(l[0].id)?.at.patch[0] === pic && !got.damaged.length, "…and comes back as it was");
  const n = all(store).length;
  ok(same(await B.tt.add(md("/notes/big.md"), l), l.map((x) => x.id)) && all(store).length === n, "sent again by another browser: there already, its long text too");
}
{
  const l = Array.from({ length: 5000 }, (_, i) => line("v" + i));
  put("notes/many.md", "many\n");
  ok((await A.tt.add(md("/notes/many.md"), l)).size === 5000 && (await idsOf(await B.tt.read(md("/notes/many.md")))).length === 5000, "5,000 versions at once: all there");
  const h = (await B.client.call("history.read", { path: join(home, "notes/many.md") })).result;
  const n = B.calls.length; await B.tt.read(md("/notes/many.md"));
  ok(B.calls.slice(n).join() === "history.read" && h.files.length < 40, "read again: only what changed is fetched, and there are few files", [B.calls.slice(n), h.files.length]);
}

// ---- what becomes of the file
const fs = async (m, p) => { const r = await A.client.call(m, p, 20000); if (!r.result) throw new Error(JSON.stringify(r)); return r.result; };
await fs("fs.rename", { from: join(home, "notes/a.md"), to: join(home, "notes/b.md") });
ok(same(await idsOf(await B.tt.read(md("/notes/b.md"))), both), "renamed: its history goes along");
{
  const l = line("late"); both.push(l.id);
  ok((await B.tt.add(md("/notes/a.md"), [l])).has(l.id) && same(await idsOf(await A.tt.read(md("/notes/b.md"))), both), "versions of a browser that doesn't know of it yet, sent under the old name, are in the same history");
}
// (changed by a program, so that no history is found by contents)
put("notes/b.md", "one, changed\n"); put("notes/many.md", "many, changed\n");
await fs("fs.rename", { from: join(home, "notes"), to: join(home, "papers") });
ok(same(await idsOf(await B.tt.read(md("/papers/b.md"))), both) && (await idsOf(await B.tt.read(md("/papers/many.md")))).length === 5000, "its folder renamed: all that is in it goes along");
{
  await fs("fs.copy", { from: join(home, "papers/b.md"), to: join(home, "papers/copy.md") });
  ok((await B.tt.read(md("/papers/copy.md"))) === null, "a copy has no history");
  const l = line("copy"); await B.tt.add(md("/papers/copy.md"), [l]);
  ok(same(await idsOf(await A.tt.read(md("/papers/copy.md"))), [l.id]), "…until its own first version");
}
const t = await fs("fs.trash", { path: join(home, "papers/b.md") });
put("papers/b.md", "another file\n");
ok((await B.tt.read(md("/papers/b.md"))) === null, "to the Trash, and a new file under its name: that one has no history");
{ const l = line("new"); await B.tt.add(md("/papers/b.md"), [l]); ok(same(await idsOf(await A.tt.read(md("/papers/b.md"))), [l.id]), "…and then its own"); }
{
  writeFileSync(join(dir, "trash", t.id), "changed there\n");
  const r = await fs("fs.restore", { id: t.id }), p = r.path.slice(home.length);
  ok(p !== "/papers/b.md" && same(await idsOf(await B.tt.read(md(p))), both), "back from the Trash, under another name: with its history", p);
  await A.tt.read(md(p));
  renameSync(join(home, p), join(home, "moved.md"));
  ok(same(await idsOf(await B.tt.read(md("/moved.md"))), both), "moved by a program: found by its contents");
  put("moved.md", "changed\n"); renameSync(join(home, "moved.md"), join(home, "unknown.md"));
  ok((await B.tt.read(md("/unknown.md"))) === null, "moved and changed at once: not guessed");
  ok(same(await idsOf(await B.tt.read(md("/moved.md"))), both), "…and still there under the name it had");
}
{
  put("x1.md", "the same\n"); put("x2.md", "the same\n");
  const l1 = line("x1"), l2 = line("x2"); await A.tt.add(md("/x1.md"), [l1]); await A.tt.add(md("/x2.md"), [l2]);
  unlinkSync(join(home, "x1.md")); renameSync(join(home, "x2.md"), join(home, "x3.md"));
  ok((await B.tt.read(md("/x3.md"))) === null, "two histories it could be: not guessed");
}
{
  mkdirSync(join(home, "real")); put("real/f.md", "f\n"); symlinkSync(join(home, "real"), join(home, "link"));
  const l = line("f"); await A.tt.add(md("/link/f.md"), [l]);
  ok(same(await idsOf(await B.tt.read(md("/real/f.md"))), [l.id]), "a file reached through a link has one history");
}

// ---- who may, and what is taken
{
  const r = await A.client.call("history.read", { path: join(dir, "host-keys.json") }), s = await A.client.call("history.add", { path: join(dir, "x.md"), kind: "text", files: [] });
  ok(r.error?.data?.reason === "denied" && s.error?.data?.reason === "denied", "the host's own folder has no histories to give", [r, s]);
  const g = await A.client.call("history.get", { h: "../".repeat(10), want: [] }), n = await A.client.call("history.get", { h: newId(), want: [{ name: "../../state.json" }] });
  ok(g.error?.code === ERR.BAD_PARAMS && n.error?.code === ERR.BAD_PARAMS, "only a history and its files can be asked for, by the layout's names", [g, n]);
  const { write } = await addTo(new Map(), newId(), [line("t")]), [name, bytes] = [...write][0], cut = Buffer.from(bytes.subarray(0, bytes.length - 9)).toString("base64");
  const c = await A.client.call("history.add", { path: join(home, "x3.md"), kind: "text", files: [{ name, data: cut }] });
  ok(c.error?.data?.reason === "refused" && (await A.tt.read(md("/x3.md"))) === null, "what comes cut short is refused, and nothing is begun", c);
  const forged = { id: `w ${"ab".repeat(16)}`, at: { log: "ab".repeat(16), name: "The owner" } }, got = await A.tt.add(md("/x3.md"), [forged, line("y")]);
  const p = parted(await linesOf(await B.tt.read(md("/x3.md"))));
  ok(!got.has(forged.id) && same(p.who.values(), ["Laptop"]), "a browser can't say that a log is somebody else's", [...p.who]);
  const bomb = await A.client.call("history.add", { path: join(home, "x3.md"), kind: "text", files: Array.from({ length: 5 }, (_, i) => ({ name: `${newId()}.${i}.jsonl.gz`, data: gzipSync(Buffer.alloc(60 << 20, 10)).toString("base64") })) }, 60000);
  ok(bomb.error?.data?.reason === "too_large" || bomb.error?.data?.reason === "refused", "a sending that unpacks to far more than it is: refused", bomb);
  const to = newId(), part = (o) => A.client.call("history.put", { to, name, offset: 0, size: 100, data: "", ...o });
  ok((await part({ offset: 50, data: "aaaa" })).error?.data?.reason === "refused" && (await part({ size: 97 << 20 })).error?.code === ERR.BAD_PARAMS, "parts only in their order, and up to a size");
  await part({ data: "aaaa" });
  ok((await A.client.call("history.add", { path: join(home, "x3.md"), kind: "text", files: [], put: to })).error?.data?.reason === "refused", "one that isn't whole isn't added");
}

// ---- a page's own side: what isn't certain isn't said to be there
{
  const l = line("z");
  B.change = (m) => (m === "history.add" ? { timeout: true } : null);
  ok((await why(B.tt.add(md("/x3.md"), [l]))).why === "later", "no answer: not now, and nothing is said to be there");
  B.change = (m) => (m === "history.add" ? { result: { h: newId(), kept: ["e other"] } } : null);
  ok((await B.tt.add(md("/x3.md"), [l])).size === 0, "ids that weren't sent don't count");
  B.change = (m) => (m.startsWith("history.") ? { error: { code: ERR.UNKNOWN_METHOD, message: "no method" } } : null);
  const n = B.calls.length, e1 = await why(B.tt.read(md("/x3.md"))), e2 = await why(B.tt.add(md("/x3.md"), [l]));
  ok(e1.why === "old" && e2.why === "old" && B.calls.slice(n).filter((m) => m.startsWith("history.")).length === 1, "an older host: said so, asked once on a connection", B.calls.slice(n));
  B.change = null;
  B.off();
  ok((await why(B.tt.read(md("/x3.md")))).why === "later", "out of reach: not now");
  await B.connect();
  ok((await B.tt.add(md("/x3.md"), [l])).has(l.id), "…and once the host is new enough and there, they go up");
  C.tt.close();
  const m = C.calls.length;
  ok((await why(C.tt.read(md("/x3.md")))).why === "gone" && C.calls.length === m, "a place that was closed asks nothing and gives nothing");
}

// ---- by its name
{
  ok((await A.tt.byId(newId())) === null, "a history that isn't there: none");
  const bad = await A.client.call("history.read", { h: "../../state.json" }), un = await A.client.call("history.read", { h: "ab".repeat(16) }), two = await A.client.call("history.read", {});
  ok(bad.error?.code === ERR.BAD_PARAMS && two.error?.code === ERR.BAD_PARAMS && !un.error && !(un.result?.files?.length), "by id, over the wire: only an id is taken", [bad, un, two]);
}

// ---- the host's folder lost, or another file under the name
{
  put("z.md", "z\n");
  const l = [line("1"), line("2")], e = await why(A.tt.add(md("/z.md"), [l[1]], { all: false }));
  ok(e.name === "Anew" && (await A.tt.read(md("/z.md"))) === null, "some of its versions, where none of the others is: all are asked for, and nothing is begun", String(e));
  ok((await A.tt.add(md("/z.md"), l, { all: true })).size === 2 && (await A.tt.add(md("/z.md"), [line("3")], { all: false })).size === 1, "…and then only the new ones");
}

// ---- which file, by its id: a browser that was away, or doesn't know what became of it
{
  const file = (path, h) => ({ path, kind: "text", ...(h ? { h } : {}) }), add = async (P, path, l, h, all = true) => { let is = null; const got = await P.tt.add(file(path, h), l, { all, is: (x) => (is = x) }); return { is, got }; };
  const ids = async (path, P = A) => { const f = await P.tt.read(md(path)); return f && idsOf(f); }, its = async (P, h) => { const f = await P.tt.byId(h); return f && idsOf(f); }, away = [line("away 1"), line("away 2")], theirs = line("another file's");
  put("i1.md", "one\n");
  const one = await add(A, "/i1.md", [away[0]]);
  await fs("fs.rename", { from: join(home, "i1.md"), to: join(home, "i2.md") });
  put("i1.md", "quite another\n"); await add(B, "/i1.md", [theirs]);
  const late = await add(A, "/i1.md", away, one.is);
  ok(late.got.size === 2 && late.is === one.is && same(await ids("/i2.md"), away.map((l) => l.id)) && same(await ids("/i1.md"), [theirs.id]), "a file renamed while a browser was away, and another one under its name: what was made of the first goes to the first", [await ids("/i1.md"), await ids("/i2.md")]);

  put("i3.md", "never edited\n");
  const given = await A.tt.fileId("/i3.md");
  ok(/^[0-9a-f]{32}$/.test(given ?? "") && given === (await B.tt.fileId("/i3.md")) && (await A.tt.read(md("/i3.md"))) === null && (await A.tt.idOf("/i3.md")) === null, "a file without versions has an id too, the same for every browser, and no history");
  await fs("fs.rename", { from: join(home, "i3.md"), to: join(home, "i4.md") });
  put("i3.md", "quite another\n"); const t3 = line("its own"); await add(B, "/i3.md", [t3]);
  const l3 = line("the first, made away"), r3 = await add(A, "/i3.md", [l3], given);
  ok(r3.got.size === 1 && r3.is === given && same(await ids("/i4.md"), [l3.id]) && same(await ids("/i3.md"), [t3.id]), "…its first version, made away: the same", [await ids("/i3.md"), await ids("/i4.md")]);
  mkdirSync(join(home, "i5")); put("i5/x.md", "x\n"); const g5 = await A.tt.fileId("/i5/x.md");
  await fs("fs.rename", { from: join(home, "i5"), to: join(home, "i6") });
  for (const x of [A, B, C]) x.off();
  H.stop(); H = host.now = start(home); await A.connect(); await B.connect();
  const l5 = line("in a folder"); await add(A, "/i5/x.md", [l5], g5);
  ok((await A.tt.fileId("/i6/x.md")) === g5 && same(await ids("/i6/x.md"), [l5.id]), "…its folder renamed, and the host started again: the same");
  const no = newId(), l6 = line("of a history that is lost"); put("i7.md", "i7\n");
  ok((await add(A, "/i7.md", [l6], no)).got.size === 1 && same(await ids("/i7.md"), [l6.id]), "an id this host doesn't know (its folder was lost): by the name");

  // (two renames, and a browser that knows nothing of either, nor the id)
  mkdirSync(join(home, "e")); put("e/a.md", "a\n"); const e0 = line("e"); await add(A, "/e/a.md", [e0]);
  await fs("fs.rename", { from: join(home, "e"), to: join(home, "f") }); await fs("fs.rename", { from: join(home, "f"), to: join(home, "g") });
  const e1 = line("under the name between"); await add(B, "/f/a.md", [e1]);
  ok(same(await ids("/g/a.md"), [e0.id, e1.id]), "its folder renamed twice: a sending under the name it had in between finds it", await ids("/g/a.md"));

  // (a copy, where a file was that another program took away)
  put("c1.md", "gone soon\n"); const c0 = line("of the one that is gone"), c1 = await add(A, "/c1.md", [c0]);
  unlinkSync(join(home, "c1.md")); put("other.md", "nothing to do with it\n"); await fs("fs.copy", { from: join(home, "other.md"), to: join(home, "c1.md") });
  const l7 = line("the copy's"); const seen = await ids("/c1.md"); await add(B, "/c1.md", [l7]);
  ok(seen === null && same(await ids("/c1.md"), [l7.id]) && same(await its(A, c1.is), [c0.id]), "a copy where another file was: not that one's versions, which are still there by its id", [seen, await ids("/c1.md")]);
  mkdirSync(join(home, "d1")); put("d1/x.md", "gone soon\n"); await add(A, "/d1/x.md", [line("gone")]); rmSync(join(home, "d1"), { recursive: true });
  mkdirSync(join(home, "d2")); put("d2/x.md", "another\n"); await fs("fs.copy", { from: join(home, "d2"), to: join(home, "d1") });
  ok((await ids("/d1/x.md")) === null, "…a folder copied: the same", await ids("/d1/x.md"));
  put("d1/x.md", "of its own by now\n"); await add(A, "/d1/x.md", [line("gone too")]); const had = (await ids("/d1/x.md"))?.length;
  rmSync(join(home, "d1"), { recursive: true }); await fs("fs.rename", { from: join(home, "d2"), to: join(home, "d1") });
  ok(had === 1 && (await ids("/d1/x.md")) === null, "…or renamed to there", [had, await ids("/d1/x.md")]);

  // (a file made through the host where another program took one away; and no other: a program that saves over it)
  const make = (n, text) => fs("fs.write", { path: join(home, n), data: Buffer.from(text).toString("base64"), create: true });
  for (const [n, how, go] of [["m1.md", "removed", () => unlinkSync(join(home, "m1.md"))], ["m2.md", "moved away", () => renameSync(join(home, "m2.md"), join(home, "m2 away.md"))]]) {
    put(n, `the first ${n}\n`); const l0 = line("the first's"), was = await add(A, `/${n}`, [l0]), late = line("the first's, made away"), l1 = line("the new one's");
    go(); await make(n, "made anew\n");
    const at = await ids(`/${n}`), id = await B.tt.fileId(`/${n}`); await add(B, `/${n}`, [l1], id); await add(A, `/${n}`, [late], was.is);
    ok(at === null && id !== was.is && same(await ids(`/${n}`), [l1.id]) && same(await its(A, was.is), [l0.id, late.id]), `${how} by a program, and a file made anew under its name: an id and versions of its own, and the first one's stay with the first`, [at, await ids(`/${n}`), await its(A, was.is)]);
  }
  put("m3.md", "one\n"); const s1 = line("before"), kept3 = await add(A, "/m3.md", [s1]); put(".m3.tmp", "two\n"); renameSync(join(home, ".m3.tmp"), join(home, "m3.md"));
  const s2 = line("after"); await add(B, "/m3.md", [s2], await B.tt.fileId("/m3.md")); const { etag } = await fs("fs.stat", { path: join(home, "m3.md") });
  await fs("fs.write", { path: join(home, "m3.md"), data: Buffer.from("three\n").toString("base64"), etag });
  ok((await A.tt.fileId("/m3.md")) === kept3.is && same(await ids("/m3.md"), [s1.id, s2.id]), "a program that saves by writing a new file over the old one, and a save through the host: the history goes on", await ids("/m3.md"));

  // (the same for one that has only its id yet, and its first version comes when another file is in its place)
  const later = [];
  for (const how of ["copy", "rename", "make"]) {
    const n = `n-${how}.md`; put(n, "the first\n"); const h = await A.tt.fileId(`/${n}`), l0 = line("the first's first"), l1 = line("the other's");
    unlinkSync(join(home, n)); put("n.other", `another, ${how}\n`);
    if (how === "make") await make(n, "another\n"); else await fs(`fs.${how}`, { from: join(home, "n.other"), to: join(home, n) });
    const id = await B.tt.fileId(`/${n}`); await add(B, `/${n}`, [l1], id);
    later.push([n, h, l0, l1, id]);
  }
  for (const x of [A, B, C]) x.off();
  H.stop(); H = host.now = start(home); await A.connect(); await B.connect();
  for (const [n, h, l0, l1, id] of later) {
    const r = await add(A, `/${n}`, [l0], h);
    ok(r.got.size === 1 && r.is === h && h !== id && same(await ids(`/${n}`), [l1.id]) && same(await its(B, h), [l0.id]), `${n}: a first version that comes when another file has its place stays with the file it was made for`, [r.is === h, await ids(`/${n}`), await its(B, h)]);
  }
  // (…also if so many ids were given since that the host no longer knows it)
  put("o1.md", "the first\n"); const o1 = await A.tt.fileId("/o1.md"), lo = [line("of the first"), line("of the other")], given0 = LIMITS.given; LIMITS.given = 2;
  for (const n of ["o2", "o3", "o4"]) { put(`${n}.md`, n); await A.tt.fileId(`/${n}.md`); }
  LIMITS.given = given0; await fs("fs.trash", { path: join(home, "o1.md") }); await make("o1.md", "the other\n"); await add(B, "/o1.md", [lo[1]]);
  const ro = await add(A, "/o1.md", [lo[0]], o1);
  ok(ro.got.size === 1 && same(await ids("/o1.md"), [lo[1].id]) && same(await its(A, o1), [lo[0].id]), "…nor into it when the host has let go of its id", [await ids("/o1.md"), await its(A, o1)]);
  mkdirSync(join(home, "real2")); symlinkSync(join(home, "real2"), join(home, "link2")); put("s1.md", "s\n"); const s0 = line("s"); await add(A, "/s1.md", [s0]);
  await fs("fs.rename", { from: join(home, "s1.md"), to: join(home, "link2/s1.md") });
  ok(same(await ids("/link2/s1.md") ?? [], [s0.id]) && same(await ids("/real2/s1.md") ?? [], [s0.id]), "moved into a folder through a link: its history goes along");
}

// ---- a restart
{
  const n = all(store).length;
  for (const x of [A, B, C]) x.off();
  H.stop(); H = host.now = start(home);
  await A.connect(); await B.connect();
  ok(same(await idsOf(await A.tt.read(md("/moved.md"))), both) && all(store).length === n, "the host started again: all there");
  const l = line("after"); both.push(l.id); await A.tt.add(md("/moved.md"), [l]);
  ok(same(await idsOf(await B.tt.read(md("/moved.md"))), both) && parted(await linesOf(await B.tt.read(md("/moved.md")))).who.size === 2, "…and each browser goes on with its own log");
}

// ---- snapshots: what a file was at a version, made by a browser and kept beside the versions
const snapOf = async (text, bytes = null, lines = 3, id = newId()) => ({ name: `${lines}.${text.length}.300.${line().at.time.slice(0, 11)}.${id}.snap.gz`, bytes: bytes ?? (await packOne({ id: `s ${id}`, at: { form: 1, text } })) });
const b64 = (b) => Buffer.from(b).toString("base64");
{
  put("snap.md", "s\n"); const l = [line("s1"), line("s2")], f = md("/snap.md"), p = join(home, "snap.md");
  await A.tt.add(f, l); await B.tt.add(f, [line("s3")]);
  const O = await B.tt.open(f), { h } = (await A.client.call("history.read", { path: p })).result, at = (o) => A.client.call("history.snap", { h, ...o }, 60000);
  const names = O.parts.map((x) => x.name);
  ok(O.parts.length === 2 && !O.snaps.length && O.parts.every((x) => x.size > 0 && x.tag), "a history opened: its files by name and size, and no snapshots yet", O);
  const n = B.calls.length, one = await O.get([names[0]]), again = await O.get([names[0]]);
  ok(same(one.keys(), [names[0]]) && Buffer.compare(one.get(names[0]), again.get(names[0])) === 0 && B.calls.slice(n).join() === "history.get", "only the files asked for are given, and one read before isn't asked for again", B.calls.slice(n));
  ok((await B.tt.open(md("/none-yet.md"))) === null, "a file without versions: nothing to open");
  const s1 = await snapOf("as it was"), told = A.client.notes.length;
  ok((await B.tt.snap(f, s1.name, s1.bytes)) === true, "a snapshot is taken, once it was read again from the disk");
  const o2 = await A.tt.open(f), got = (await o2.get([s1.name])).get(s1.name);
  ok(same(o2.snaps.map((x) => x.name), [s1.name]) && Buffer.compare(got, s1.bytes) === 0, "…and another browser finds it by its name and gets it", o2.snaps);
  const r0 = (await A.client.call("history.read", { path: p })).result, rh = (await A.client.call("history.read", { h, snaps: true })).result;
  ok(!("snaps" in r0) && !r0.unknown && r0.files.length === 2 && same(rh.snaps.map((x) => x.name), [s1.name]), "who doesn't ask for them is told nothing of them, and nothing counts as unknown", [r0, rh]);
  ok(same(await idsOf(await A.tt.read(f)), (await idsOf(await B.tt.read(f)))) && (await linesOf(await A.tt.read(f))).unread.length === 0 && !A.client.notes.slice(told).some((x) => x.method === "history.changed"), "it is no version: the history reads as before, and nobody is told of a change");
  ok((await at({ name: s1.name, data: b64(s1.bytes) })).result?.kept === true, "the same one again: it's there");
  ok((await at({ name: s1.name, data: b64((await snapOf("other", null, 3, s1.name.split(".")[4])).bytes) })).error?.data?.reason === "refused" && Buffer.compare((await (await A.tt.open(f)).get([s1.name])).get(s1.name), s1.bytes) === 0, "another one by its name is refused, and it stays as it is");
  const long = await snapOf("x", new Uint8Array(17 << 20)), to = newId(), bad = await snapOf("cut"), two = await snapOf("two", await pack('["a","b"]\n'));
  const putLong = await A.client.call("history.put", { to, name: long.name, offset: 0, size: long.bytes.length, data: "AAAA" });
  ok(putLong.error?.data?.reason === "too_large", "one longer than 16 MB isn't taken", putLong);
  const bomb = await at({ name: (await snapOf("b")).name, data: gzipSync(Buffer.alloc(65 << 20, 32)).toString("base64") });
  const cut = await at({ name: bad.name, data: b64(bad.bytes.subarray(0, bad.bytes.length - 9)) }), sum = await at({ name: two.name, data: b64(two.bytes) });
  ok([bomb, cut, sum].every((r) => r.error?.data?.reason === "refused"), "nor one that unpacks to far more, was cut short, or isn't a snapshot", [bomb, cut, sum]);
  const form = await Promise.all(["../../state.json", `0${s1.name}`, names[0], s1.name.toUpperCase()].map((name) => at({ name, data: b64(s1.bytes) })));
  ok(form.every((r) => r.error?.code === ERR.BAD_PARAMS), "only by a snapshot's name", form);
  const none = newId(), k = await A.client.call("history.snap", { h: none, name: s1.name, data: b64(s1.bytes) });
  ok(k.result?.kept === false && !existsSync(join(store, "snap", none.slice(0, 2), none.slice(2, 4), none)), "of a history that isn't there: said so, and no folder is made", k);
  const inAdd = await A.client.call("history.add", { path: p, kind: "text", files: [{ name: s1.name, data: b64(s1.bytes) }] });
  ok(inAdd.error?.code === ERR.BAD_PARAMS, "a snapshot isn't taken for versions", inAdd);

  // one too long for a call
  const rnd = randomBytes(7 << 20).toString("base64"), big = await snapOf(rnd);
  const m = B.calls.length, kept = big.bytes.length < 16 << 20 && big.bytes.length > 4 << 20 && await B.tt.snap(f, big.name, big.bytes);
  const three = await snapOf(rnd + rnd.slice(0, 5 << 20));
  const kept3 = await B.tt.snap(f, three.name, three.bytes), calls = B.calls.slice(m), back = (await (await A.tt.open(f)).get([three.name, big.name])).get(three.name);
  ok(kept && three.bytes.length > 8 << 20 && kept3 && calls.includes("history.put") && Buffer.compare(back, three.bytes) === 0, "a long one goes in parts, and comes back whole", [big.bytes.length, three.bytes.length, calls]);
  const h1 = await snapOf("half"), t1 = newId();
  await A.client.call("history.put", { to: t1, name: h1.name, offset: 0, size: h1.bytes.length, data: b64(h1.bytes.subarray(0, 30)) });
  ok((await at({ name: h1.name, put: newId() })).error?.data?.reason === "refused" && (await at({ name: h1.name, put: t1 })).error?.data?.reason === "refused", "one that was never put, or not all of it, isn't added");

  // renamed, and another file in its place
  const ren = await A.client.call("fs.rename", { from: p, to: join(home, "snap2.md") });
  ok(!ren.error && (await A.tt.open(md("/snap2.md"))).snaps.length === 3, "a renamed file's snapshots go along with its history", ren);
  put("snap.md", "another\n"); await A.tt.add(f, [line("other")]);
  const sB = await snapOf("of the first file");
  await B.tt.snap(f, sB.name, sB.bytes);
  ok(!(await A.tt.open(f)).snaps.length && (await A.tt.open(md("/snap2.md"))).snaps.length === 4, "a snapshot goes to the history it was made of, not to the one that has its path now");
  await B.tt.open(f);
  const sC = await snapOf("of which?");
  ok((await B.tt.snap(f, sC.name, sC.bytes)) === false && !(await A.tt.open(f)).snaps.length, "…and where two were opened by one path, none is sent");

  // an older host, and changes on the way
  if (!C.client) await C.connect();
  C.tt.close(); C.tt = hostTimeTravel(C.conn, { host: "h1", account: "acc" });
  C.change = (m, p) => (m === "history.read" && p.snaps ? C.client.call(m, { path: p.path }) : m === "history.snap" ? { error: { code: ERR.UNKNOWN_METHOD, message: "no method" } } : null);
  const f2 = md("/snap2.md"), old = await C.tt.open(f2), oldSnap = await C.tt.snap(f2, s1.name, s1.bytes);
  ok(old.parts.length === 2 && !old.snaps.length && oldSnap === false && (await C.tt.read(f2)).size === 2, "a host from before snapshots: its files are all read, and it's sent none");
  C.change = null;
  await A.tt.add(f2, [line("s4")]);
  C.tt.close(); C.tt = hostTimeTravel(C.conn, { host: "h1", account: "acc" });
  const o5 = await C.tt.open(f2), folder = join(store, docFolder(h).split("/").slice(2).join("/")), last = o5.parts[0].name, bytes = readFileSync(join(folder, last));
  writeFileSync(join(folder, last), Buffer.concat([bytes, Buffer.alloc(1)]));
  const ch = await why(o5.get([last]));
  writeFileSync(join(folder, last), bytes);
  ok(ch instanceof Changed && (await why(o5.get(["f".repeat(32) + ".9.jsonl.gz"]))) instanceof Changed, "a file that is another one by now: to be opened again, never half of each", String(ch?.why ?? ch));

  // what a program does there
  const sf = join(store, snapFolder(h).split("/").slice(2).join("/")), link = (await snapOf("l")).name;
  symlinkSync(join(dir, "host-keys.json"), join(sf, link)); writeFileSync(join(sf, "notes.txt"), "mine"); writeFileSync(join(sf, (await snapOf("h")).name), Buffer.alloc((16 << 20) + 1));
  const o6 = await A.tt.open(f2), g = await A.client.call("history.get", { h, want: [{ name: link }] });
  const raw = (await A.client.call("history.read", { h, snaps: true })).result.snaps;
  A.change = (m, q) => (m === "history.read" && q.snaps ? A.client.call(m, q).then((x) => ({ result: { ...x.result, snaps: [...raw, { name: link, size: (16 << 20) + 1, etag: "e" }, { name: "../x", size: 1, etag: "e" }] } })) : null);
  ok(raw.length === 4 && (await A.tt.open(f2)).snaps.length === 4, "…by the host, nor looked at by the page if it is", raw);
  A.change = null;
  ok(o6.snaps.length === 4 && !o6.parts.some((x) => x.name === "?") && !!g.error && !JSON.stringify(g).includes("host-keys"), "a link, another file or one too long put among them: not given, and the history is as it was", [o6.snaps.length, g]);
  const away = join(root, "snaps-away"); renameSync(sf, away); symlinkSync(away, sf);
  const n0 = readdirSync(away).length, sD = await snapOf("d"), w = await A.client.call("history.snap", { h, name: sD.name, data: b64(sD.bytes) }), o7 = await A.tt.open(f2);
  ok(w.error?.data?.reason === "damaged" && readdirSync(away).length === n0 && !o7.snaps.length && o7.parts.length === 2, "their folder a link now: nothing goes through it, and the versions are all there", w);
  unlinkSync(sf); rmSync(away, { recursive: true });
  ok((await idsOf(await A.tt.read(f2))).length === 4, "without its snapshots a history reads the same");
  mkdirSync(sf); for (let i = 0; i < 1999; i++) writeFileSync(join(sf, `${i}.1.1.00000000000.${"0".repeat(32)}.snap.gz`), "");
  const reads = async () => idsOf(await A.tt.read(f2)), were = await reads(), there = () => readdirSync(sf).filter((n) => n.endsWith(".snap.gz")), give = async (k) => (await A.client.call("history.snap", { h, name: k.name, data: b64(k.bytes) })).result?.kept;
  const last2 = there().sort((a, b) => parseInt(a) - parseInt(b)).slice(-2), at2000 = (await give(sD)) && there().length, more = (await give(sC)) && there();
  ok(at2000 === 2000 && more.length === 1002 && [...last2, sC.name].every((n) => more.includes(n)) && same(await reads(), were), "more than 2,000: a new one is taken, every second older one goes, never the two newest, and the history reads the same", [at2000, more?.length]);
  rmSync(sf, { recursive: true }); mkdirSync(sf);
  const was2 = LIMITS.snapsAll, names6 = Array.from({ length: 6 }, (_, i) => `${10 + i}.1.1.0000000000${i}.${"0".repeat(32)}.snap.gz`); LIMITS.snapsAll = 700;
  for (const n of names6) writeFileSync(join(sf, n), Buffer.alloc(100));
  const o8 = await A.tt.open(f2), sE = await snapOf("e".repeat(200), null, 20), took = await give(sE), left = there(); LIMITS.snapsAll = was2;
  ok(sE.bytes.length <= 100 && took && left.length === 7, "as long together as they may be: all stay", [sE.bytes.length, left]);
  LIMITS.snapsAll = 650; const sF = await snapOf("f".repeat(200), null, 21), took2 = await give(sF), left2 = there().sort(); LIMITS.snapsAll = was2;
  ok(took2 && left2.includes(sF.name) && [names6[5], sE.name].every((n) => left2.includes(n)) && !left2.includes(names6[0]) && left2.length < 8 && same(await reads(), were), "…and longer: every second older one makes room, and the history reads the same", left2);
  ok((await why(o8.get([names6[0], o8.parts[0].name]))) instanceof Changed && (await A.tt.open(f2)).snaps.every((x) => x.name !== names6[0]), "one that went after it was listed: said, and opened again it isn't there");
  rmSync(sf, { recursive: true });
}

// ---- the folder changed by a program on this host
const secret = readFileSync(join(dir, "host-keys.json"));
const plant = async (path) => { const { h } = (await A.client.call("history.read", { path: join(home, path) })).result; return { h, folder: join(store, docFolder(h).split("/").slice(2).join("/")) }; };
{
  put("p.md", "p\n"); const l = line("p"); await A.tt.add(md("/p.md"), [l]);
  const { h, folder } = await plant("p.md"), name = bigName("0".repeat(64));
  symlinkSync(join(dir, "host-keys.json"), join(folder, name));
  const g = await A.client.call("history.get", { h, want: [{ name }] }), r = await A.client.call("history.read", { path: join(home, "p.md") });
  ok(!g.result?.files?.some((f) => Buffer.from(f.data, "base64").equals(secret)) && !!g.error && r.result.unknown === 1, "a link put among a history's files is never followed", g);
  const got = await linesOf(await B.tt.read(md("/p.md")));
  ok(got.unread.length === 1 && got.lines.has(l.id), "…and the reader is told that something there isn't known");
  unlinkSync(join(folder, name));
  const f = readdirSync(folder).find((n) => n.endsWith(".jsonl.gz")), was = readFileSync(join(folder, f));
  writeFileSync(join(folder, f), was.subarray(0, was.length - 10));
  const l2 = line("p2");
  ok((await A.tt.add(md("/p.md"), [l, l2])).size === 2 && same(await idsOf(await B.tt.read(md("/p.md"))), [l.id, l2.id]), "a part cut short: a browser that has its lines puts them back");
  ok((await linesOf(await B.tt.read(md("/p.md")))).damaged.length <= 1, "…and nothing of what is there was thrown away");
}
{
  put("q.md", "q\n"); await A.tt.add(md("/q.md"), [line("q")]);
  const { h } = await plant("q.md"), d = join(store, "doc", h.slice(0, 2), h.slice(2, 4)), away = join(root, "away");
  renameSync(d, away); symlinkSync(away, d);
  const g = await A.client.call("history.read", { path: join(home, "q.md") }), w = await A.client.call("history.add", { path: join(home, "q.md"), kind: "text", files: [...(await addTo(new Map(), newId(), [line("q2")])).write].map(([name, b]) => ({ name, data: Buffer.from(b).toString("base64") })) });
  ok(g.error?.data?.reason === "damaged" && w.error?.data?.reason === "damaged", "a folder that is a link now: an error, and nothing is written through it", [g, w]);
  unlinkSync(d); renameSync(away, d);
}
{
  const n = all(join(store, "names")).filter((f) => f.endsWith(".gz")), was = n.map((f) => [f, readFileSync(f)]);
  for (const [f, b] of was) writeFileSync(f, b.subarray(0, b.length - 6));
  const e = await why(A.tt.read(md("/moved.md"))), a = await why(A.tt.add(md("/moved.md"), [line("no")]));
  ok(e.reason === "damaged" && a.reason === "damaged", "an index that can't be read is an error, never \"no history\"", [String(e), String(a)]);
  for (const [f, b] of was) writeFileSync(f, b);
  ok(same(await idsOf(await A.tt.read(md("/moved.md"))), both), "…and it's all there once it can be");
}
{
  A.off(); B.off(); H.stop();
  const s = join(store, "state.json"), was = JSON.parse(readFileSync(s, "utf8")).data;
  rmSync(s); appendFileSync(join(store, "last.jsonl"), '{"h":"x"}\nnot json\n');
  const X = new Histories({ dir });
  put("r.md", "r\n");
  const sent = async (l) => (await addTo(new Map(), newId(), l)).write;
  await X.append(join(home, "r.md").slice(1), "text", await sent([line("r")]), { key: "k", name: "K" });
  const now = JSON.parse(readFileSync(s, "utf8")).data;
  ok(now.log !== was.log && now.head > was.head && (await X.read(join(home, "moved.md").slice(1)))?.parts.length > 0, "its state file lost: a new log, numbered after all that was said, and nothing else is lost", [was, now]);
  writeFileSync(s, JSON.stringify({ v: 2, data: now }));
  const Y = new Histories({ dir }), e = await why(Y.read(join(home, "r.md").slice(1)));
  ok(e instanceof HistoryError && e.reason === "newer" && JSON.parse(readFileSync(s, "utf8")).v === 2, "written by a newer host: refused, and left as it is", String(e));
}
// ---- a disk that is full in the middle of a rename, and names that change faster than they're written down
{
  const d4 = join(root, "h4"), who = { key: "k", name: "K" }, n = (p) => join(home, p).slice(1), sent = async (l) => (await addTo(new Map(), newId(), l)).write;
  mkdirSync(d4); let X = new Histories({ dir: d4 }); const l = line("a"), more = line("b"), last = line("c");
  put("fa.md", "a\n"); const { h } = await X.append(n("fa.md"), "text", await sent([l]), who);
  const write = X.write; let full = true;
  X.write = async function (folder, ...x) { if (full && folder.includes("/names/p/")) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); return write.call(this, folder, ...x); };
  renameSync(join(home, "fa.md"), join(home, "fb.md")); X.moved(join(home, "fa.md"), join(home, "fb.md")); await X.idle();
  const now = await X.read(n("fb.md")).catch(String);
  X = new Histories({ dir: d4 });
  const then = await X.read(n("fb.md")), r = await X.append(n("fb.md"), "text", await sent([more]), who);
  ok(now?.h === h && then?.h === h && r.h === h && r.kept.length === 1, "a disk full in the middle of writing down a rename: one history, before and after a restart", [h, now, then, r.h]);
  const Y = new Histories({ dir: d4 });
  ok((await Y.read(n("fb.md"))).h === h && !JSON.parse(readFileSync(join(d4, "history", "state.json"), "utf8")).data.say, "…and it's written down once there is room");
  renameSync(join(home, "fb.md"), join(home, "fc.md")); Y.moved(join(home, "fb.md"), join(home, "fc.md")); renameSync(join(home, "fc.md"), join(home, "fd.md")); Y.moved(join(home, "fc.md"), join(home, "fd.md"));
  put("fd.md", "changed since\n"); await Y.idle();
  ok((await Y.read(n("fd.md")))?.h === h && (await Y.append(n("fd.md"), "text", await sent([last]), who)).h === h, "renamed twice at once: its history goes along");
}
// ---- a disk that doesn't keep what it was given
{
  const d3 = join(root, "h3"), X = new Histories({ dir: d3 }), l = line("lost"), sent = (await addTo(new Map(), newId(), [l])).write, write = X.write;
  mkdirSync(d3); put("s.md", "s\n");
  X.write = async function (folder, files, remove) { if (!folder.includes("/doc/")) return write.call(this, folder, files, remove); };
  const name = join(home, "s.md").slice(1), r = await X.append(name, "text", sent, { key: "k", name: "K" });
  ok(!r.kept.length, "only what was read again from the disk is answered as there", r);
  X.write = write;
  ok((await X.append(name, "text", sent, { key: "k", name: "K" })).kept.join() === l.id, "…and it is taken the next time");
  const { h } = await X.read(name), sn = await snapOf("lost");
  X.write = async () => {};
  ok((await X.snap(h, sn.name, sn.bytes)) === false, "a snapshot isn't said to be there either");
  X.write = write;
  const away = join(root, "away2"); renameSync(join(d3, "history", "doc"), away); mkdirSync(join(root, "empty")); symlinkSync(join(root, "empty"), join(d3, "history", "doc"));
  put("s2.md", "s2\n");
  const e = await why(X.append(join(home, "s2.md").slice(1), "text", sent, { key: "k", name: "K" }));
  ok(e.reason === "damaged" && !readdirSync(join(root, "empty")).length, "a link put higher up: nothing is made through it either", String(e));
}
// ---- nothing is made where nothing is kept
{
  const d2 = join(root, "h2"); mkdirSync(d2);
  const X = new Histories({ dir: d2 }); X.moved(join(home, "r.md"), join(home, "r.md")); X.wrote(join(home, "r.md")); await X.idle();
  ok(!existsSync(join(d2, "history")), "a host without histories makes no folder for them");
}
done();
