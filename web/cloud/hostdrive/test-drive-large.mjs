// Files over 64 MB in a host's saved folder (host/src/drive/large.ts; host/docs/drive.md, "Large files"): stored a part at a time over
// several steps, let go of and gone on with, nothing sent without room for all of it, and nothing of a file that changes.
//   bun web/cloud/hostdrive/test-drive-large.mjs
// ci: checks.1 order=61 runner=bun
import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, closeSync, constants, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { restore } from "../../../host/src/drive/restore.ts";
import { halfStored, LargeList, PIECE, storeLarge } from "../../../host/src/drive/large.ts";
import { look } from "../../../host/src/drive/look.ts";
import { bigWords, largeLine } from "../../agents/page/drive-large.ts";
import { workshop } from "./drive-kit.mjs";
import { idOf } from "../../../host/src/drive/walk.ts";

process.umask(0o022);
const { ok, done } = check("drive-large");
const root = mkdtempSync(join(tmpdir(), "sblarge-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

/** the private place of a large file that's on its way */
const part = (to) => readdirSync(to).find((n) => /^\.sb-[0-9a-f]{12}\.restoring$/.test(n));
// ---- in a folder that's saved, and back: against the real store. (A file is large over 2 MB here)
async function folders(name) {
  const { store, core, put, saveIn, copyOf, volumeStore, PASS } = await workshop(join(root, name), { parts: true }), M = PIECE, big = (n) => randomBytes(n * M + 77);
  const LARGE = { over: 2 * M, bytes: 2 * M, ms: 1e9, turn: 1e9, quiet: 0 };
  let nth = 0;
  const made = async (l) => { const v = await store.volume(), D = join(root, name, `d${++nth}`), state = `${D}-state`, x = { v, D, state };
    mkdirSync(D); x.put = (f, b) => { put(D, f, b); utimesSync(join(D, f), 1.7e9, 1.7e9); };
    x.save = async (o = {}) => { const { large, fails, index, ...rest } = o, r = await saveIn(v, D, { state, ...rest, step: { large: { ...LARGE, ...large }, ...(index ? { index } : {}) } }); if (r.error && !fails) throw r.error; return r; };
    x.names = async () => Object.keys((await copyOf(v)).files).sort().join();
    x.back = async (to = `${D}-back`, o = {}) => restore({ folder: to, password: PASS, never: [], homes: [], generation: 1 }, { store: await volumeStore(v, "ro"), core, over: 2 * M, ...o }).then((r) => ({ ...r, to }), (error) => ({ error, to }));
    for (const [f, b] of l) x.put(f, b); return x; };
  const same = (x, f, b, to = `${x.D}-back`) => { try { return readFileSync(join(to, f)).equals(b); } catch { return false; } };
  return { M, big, LARGE, saveIn, made, same, film: big(7) };
}

// ---- one file, with a stand-in for the core: it keeps names alone, and packs of 4 pieces
{
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  /** the stand-in; `index`: what is stored and named, as another process finds it */
  const core = (index = new Set()) => {
    let open = [], n = 0; const x = { index, sent: 0, adds: 0, steps: 0, most: 0, let: 0, heads: [] };
    const pack = () => ({ role: "data", key: `data/${++n}`, bytes: new Uint8Array(1), of: open.splice(0) });
    x.repo = {
      add: async (b) => { x.adds++; x.most = Math.max(x.most, b.length); const ids = [], objects = []; for (let i = 0; i < b.length; i += PIECE) { const id = sha(b.subarray(i, i + PIECE)); ids.push(id); if (!index.has(id) && !open.includes(id)) { open.push(id); x.sent++; if (open.length === 4) { const p = pack(); objects.push(p); x.waits = [...(x.waits ?? []), ...p.of]; } } } return { ids, objects }; },
      step: async (head) => { x.heads.push(head.join()); const objects = []; if (open.length) { const p = pack(); objects.push(p); x.waits = [...(x.waits ?? []), ...p.of]; } if (x.waits?.length) { objects.push({ role: "index", key: `index/${++n}`, bytes: new Uint8Array(1) }); for (const id of x.waits.splice(0)) index.add(id); x.steps++; } return { objects, index: ["i"] }; },
      missing: async (ids) => ids.flatMap((id, i) => (index.has(id) ? [] : [i])), letGo: async () => { open = []; x.waits = []; x.let++; },
    };
    return x;
  };
  let made = 0;
  const file = (bytes) => { const path = join(root, `f${++made}`); writeFileSync(path, bytes); utimesSync(path, 1e9, 1e9); return path; };
  const found = (path, name = "big.bin") => { const s = statSync(path); return { path: name, size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs, id: idOf(s), mode: s.mode & 0o7777 }; };
  const list = () => new LargeList(new Database(":memory:"));
  const run = async (path, c, o = {}) => { const log = [], fd = openSync(path, constants.O_RDONLY); try { const r = await storeLarge(fd, o.f ?? found(path), { repo: c.repo, list: o.list ?? list(), send: async (l) => { for (const x of l) log.push(x.key.split("/")[0]); await o.sent?.(log); }, index: () => ["as", "read"], named: async () => { log.push("HEAD"); return !!o.anew?.(); }, room: () => true, ...o }); return { ...r, log }; } finally { closeSync(fd); } };
  const M = PIECE, body = new Uint8Array(randomBytes(20 * M + 5)), want = Array.from({ length: 21 }, (_, i) => sha(body.subarray(i * M, (i + 1) * M)));

  let c = core(), r = await run(file(body), c);
  ok(r.end === "whole" && r.ids.join() === want.join() && c.sent === 21 && c.most <= 16 * M, "stored: its pieces in their order, never more of it at once than 16 MB", [r.end, c.sent, c.most]);
  ok(r.log.join() === "data,data,data,data,data,data,index,HEAD", "each step's objects are stored before HEAD names them", r.log);
  c = core(new Set(want.slice(3, 18))); let asked = null; r = await run(file(body), c, { room: (n) => { asked = n; return true; } });
  ok(r.end === "whole" && c.sent === 6 && asked === 5 * M + 5, "what the copy has already isn't sent, nor asked room for", [c.sent, asked]);
  c = core(); r = await run(file(body), c, { room: (n) => n < 20 * M });
  ok(r.end === "no room" && r.needs === 20 * M + 5 && !c.adds && !r.log.length, "no room for all of it: nothing is sent", r);
  c = core(); r = await run(file(body), c, { step: { bytes: 8 * M, ms: 1e9 } });
  ok(r.end === "whole" && r.log.filter((x) => x === "HEAD").length === 3 && c.sent === 21, "a step ends after so many bytes", r.log);
  ok(c.heads.length === 3 && c.heads.every((h) => h === "as,read"), "each step is told which index files HEAD names", c.heads);
  // (the index loaded anew after the second step, and what the first had stored isn't in it any more)
  c = core(); let heads = 0; r = await run(file(body), c, { step: { bytes: 4 * M, ms: 1e9 }, anew: () => { if (++heads !== 2) return false; for (const id of want.slice(0, 4)) c.index.delete(id); return true; } });
  ok(r.end === "whole" && c.sent === 25 && want.every((id) => c.index.has(id)), "the index loaded anew: all its pieces are looked up again, and what's missing is sent again", [r.end, c.sent]);
  // (…each time, and one piece is never there: it ends)
  c = core(); r = await run(file(body), c, { step: { bytes: 4 * M, ms: 1e9 }, anew: () => { c.index.delete(want[0]); return true; } });
  ok(r.end === "pause" && c.steps < 20, "…and one that's never there: it ends", [r.end, c.steps]);
  // (the core has no room for more without a step: said once, and nothing of that part is taken)
  c = core(); const add = c.repo.add; let full = 0; c.repo.add = async (b) => { if (c.sent === 16 && !c.steps && !full++) throw Object.assign(new Error("TooLarge"), { kind: "TooLarge" }); return add(b); };
  r = await run(file(body), c);
  ok(r.end === "whole" && full === 1 && c.steps === 2 && c.sent === 21, "a step has to come first: it's made, and the part goes after it", [r.end, full, c.steps, c.sent]);
  c = core(); let t = 0; r = await run(file(body), c, { now: () => (t += 100), step: { bytes: 1e12, ms: 50 } });
  ok(r.end === "whole" && r.log.filter((x) => x === "HEAD").length >= 2, "…or after so long, on a slow line", r.log);
  const same = new Uint8Array(40 * M); c = core(); asked = null; r = await run(file(same), c, { room: (n) => { asked = n; return true; } });
  ok(r.end === "whole" && r.ids.length === 40 && c.sent === 1 && asked === M, "a piece that's in it many times is sent once, and counts once", [c.sent, asked]);

  // (let go of, and gone on with by another process: the list says what the pieces are, and the index what is there)
  { const p = file(new Uint8Array(randomBytes(40 * M))), f = found(p), l = list(), index = new Set(); let time = 0; c = core(index);
    r = await run(p, c, { f, list: l, step: { bytes: 16 * M, ms: 1e9 }, now: () => time, until: 5, sent: () => { time = 10; } });
    const half = l.half(), was = c.sent;
    ok(r.end === "pause" && was === 16 && index.size === 16 && r.log.at(-1) === "HEAD" && half.length === 1 && half[0].path === "big.bin" && half[0].last === 10, "its time is up: it lets go at a step's end, and it's known as half stored", [r, was, half]);
    const d = core(index); r = await run(p, d, { f, list: l });
    ok(r.end === "whole" && d.sent === 24 && r.ids.length === 40, "gone on with: only the rest is sent", [r.end, d.sent]);
    const g = core(new Set([...index].slice(5))); r = await run(p, g, { f, list: l });
    ok(r.end === "whole" && g.sent === 5, "pieces that have gone from the copy meanwhile are sent again", g.sent);
    l.only(new Set()); ok(!l.half().length && l.begin(f, 1).length === 0, "given up: nothing of it is kept here"); }
  { // (also while it only reads)
    const p = file(body), l = list(); c = core(); let time = 0; r = await run(p, c, { list: l, now: () => time++, until: 1 });
    ok(r.end === "pause" && !c.adds && !l.half().length, "its time is up while it reads: nothing sent, and not half stored", r);
    const f = found(p); ok(l.begin(f, 1).length === 16, "…and what it read is known", l.begin(f, 1).length);
    ok(l.begin({ ...f, ctimeMs: f.ctimeMs + 1 }, 1).length === 0, "another change to it: from the start"); }

  // (a file that changes: before, between, and while it's sent)
  { const p = file(body), f = found(p); writeFileSync(p, "x"); c = core(); r = await run(p, c, { f }); ok(r.end === "changed" && !c.adds, "changed before it's opened"); }
  { const p = file(body), f = found(p), w = openSync(p, "r+"), l = list(); c = core();
    // (written over with its times set back: its ctime tells)
    writeSync(w, Buffer.from("other"), 0, 5, 3 * M); closeSync(w); utimesSync(p, 1e9, 1e9); r = await run(p, c, { f, list: l }); ok(r.end === "changed" && !c.adds, "written over, and its time set back: seen"); }
  { const p = file(body); c = core(); let once = true; r = await run(p, c, { step: { bytes: 1e12, ms: 1e9 }, sent: () => { if (once) { once = false; const w = openSync(p, "r+"); writeSync(w, Buffer.from("other"), 0, 5, 18 * M); closeSync(w); } } });
    ok(r.end === "changed" && c.let === 1 && !r.log.includes("HEAD"), "written over while it's sent: it ends, nothing of the other contents is stored, and what's open is let go", [r, c.let]); }
  { const p = file(body); c = core(); r = await run(p, c, { sent: (l) => { if (l.at(-1) === "index") writeFileSync(p, "short"); } }); ok(r.end === "changed", "…also when that's after its last piece", r); }
  { const p = file(body); c = core(); const e = await run(p, c, { sent: () => { throw new Error("the line"); } }).then(() => null, (x) => x); ok(e?.message === "the line" && c.let === 1, "a line that fails: said, and nothing stays open", String(e)); }
  // (written to all the time: what it was at one moment, as far as it reached)
  const grow = (p, b = "more") => { const w = openSync(p, "a"); writeSync(w, b); closeSync(w); }, over = (p, at) => { const w = openSync(p, "r+"); writeSync(w, Buffer.from("other"), 0, 5, at); closeSync(w); };
  { const p = file(body), f = found(p); c = core(); grow(p); r = await run(p, c, { f, moment: true, sent: () => grow(p), read: () => grow(p) });
    ok(r.end === "whole" && r.ids.join() === want.join() && c.sent === 21, "one that only grows, at every reading and sending: as it was when the save began", [r.end, c.sent]);
    c = core(); r = await run(p, c, { sent: () => grow(p) }); ok(r.end === "changed", "…and not without being asked for"); }
  // (the copy has the first pieces already, so they aren't read again to be sent: only the second reading of all can tell)
  { const p = file(body); c = core(new Set(want.slice(0, 16))); let reads = 0; r = await run(p, c, { moment: true, read: () => { if (++reads === 2) over(p, 0); } });
    ok(r.end === "changed" && !c.adds, "written over between the two readings: nothing of it is stored", [r.end, c.adds, reads]); }
  { const p = file(body); c = core(); let once = true; r = await run(p, c, { moment: true, step: { bytes: 1e12, ms: 1e9 }, sent: () => { if (once) { once = false; over(p, 18 * M); } } });
    ok(r.end === "changed" && !r.log.includes("HEAD") && c.let === 1, "…or while it's sent", [r.end, r.log]); }
  { const p = file(body), f = found(p); c = core(); truncateSync(p, 5 * M); r = await run(p, c, { f, moment: true }); ok(r.end === "changed" && !c.adds, "…or cut shorter"); }
  { const p = file(body), f = found(p); c = core(); renameSync(file(body), p); r = await run(p, c, { f, moment: true }); ok(r.end === "changed" && !c.adds, "…or another file in its place"); }
  { const l = list(); ok(l.busy("a", 5) === 5 && l.busy("a", 9) === 5 && l.busySince("b") === null && l.busy("a", 2) === 2, "since when it has waited; a clock set back begins anew"); l.busy("b", 3); l.only(new Set(["b"])); ok(l.busySince("a") === null && l.busySince("b") === 3, "one that's gone, or saved, is forgotten");
    const due = []; let t = 3; for (let i = 0; i < 8; i++) { let w = 0; while (!l.due("b", t + w, 10)) w += 10; due.push(w); l.failed("b", t += w); } ok(due.join() === "10,20,40,80,160,320,320,320" && !l.due("x", 1e9, 1), "each time that it comes to nothing it waits twice as long, up to 32 times", due); }
  { // (taken away again and again: it ends)
    const p = file(body); c = core(); const step = c.repo.step; c.repo.step = async (h) => { const s = await step(h); c.index.clear(); return s; };
    r = await run(p, c); ok(r.end === "pause" && c.sent === 63, "what it stored goes each time: after three it's left for later", [r.end, c.sent]); }
}

// ---- a large file in a folder that's saved
{
  const { M, big, made, same, film } = await folders("saved");
  const a = await made([["a.txt", "a"], ["sub/film.mov", film]]); let r = await a.save();
  ok((await a.names()) === "a.txt,sub/film.mov" && r.files === 2 && r.left.big === 0 && !r.more && !r.half && r.steps > 3, "a large file is saved with the others, over several steps", [await a.names(), r.left, r.steps]);
  r = await a.save(); ok(r.steps === 0 && r.sent === 0, "nothing changed: nothing is sent", [r.steps, r.sent]);
  let b = await a.back(); ok(b.files === 2 && same(a, "sub/film.mov", film) && Math.floor(statSync(join(b.to, "sub/film.mov")).mtimeMs) === 1.7e12 && !readdirSync(join(b.to, "sub")).some((n) => n.startsWith(".sb-")), "put back: the same bytes and time, and nothing beside it", b);
  b = await a.back(); ok(b.had === 2 && b.files === 0, "there already: compared, and left", b);
  { const w = openSync(join(b.to, "sub/film.mov"), "r+"); writeSync(w, Buffer.from([film[5 * M] ^ 0xff]), 0, 1, 5 * M); closeSync(w); utimesSync(join(b.to, "sub/film.mov"), 1.7e9, 1.7e9); }
  b = await a.back(); ok(b.kept === 1 && b.had === 1 && b.missing === 0, "of the same size and time, and other bytes: another file, which stays", b);

  // (one place in it changed, and it got a new name)
  film.write("changed", 3 * M); a.put("sub/film.mov", film); r = await a.save(); const v2 = r.sent;
  ok(v2 < 2.2 * M && (await a.back(`${a.D}-b2`)).files === 2 && same(a, "sub/film.mov", film, `${a.D}-b2`), "changed in one place: only that piece is sent", v2);
  renameSync(join(a.D, "sub/film.mov"), join(a.D, "sub/other.mov")); r = await a.save(); await a.save();
  ok((await a.names()) === "a.txt,sub/other.mov" && r.sent < M, "another name: hardly anything is sent, and the old name goes", [await a.names(), r.sent]);
  truncateSync(join(a.D, "sub/other.mov"), 1000); await a.save(); ok((await a.names()) === "a.txt,sub/other.mov" && (await a.back(`${a.D}-b3`)).bytes === 1001, "grown small: a file like any other");
  a.put("a.txt", big(3)); await a.save(); ok((await a.back(`${a.D}-b4`)).bytes === 3 * M + 77 + 1000, "a small one grown large");

}
{ // ---- very many steps, and turns
  const { M, big, made, same, film } = await folders("turns"); let r;
  // (very many steps: the lists of what's stored are put together on the way, and the index is loaded anew)
  const m = await made([["film.mov", big(20)]]); r = await m.save({ index: 3 });
  ok(r.steps > 10 && !r.more && (await m.names()) === "film.mov" && (await m.back()).files === 1 && same(m, "film.mov", readFileSync(join(m.D, "film.mov"))) && r.sent < 26 * M, "the index files put together in the middle of it: it goes on, and is there whole", [r.steps, r.more, r.sent]);

  // (its turn is over: the small ones go first, each time)
  const c = await made([["film.mov", film], ["z.txt", "z"]]); let t = 1e12; const clock = { now: () => (t += 1000), large: { turn: 5000, ms: 1e9 } };
  r = await c.save(clock);
  ok(r.more === true && r.half?.[0]?.path === "film.mov" && r.half[0].done > 0 && r.half[0].done < film.length && (await c.names()) === "z.txt" && r.left.big === 1 && r.left.bigs[0].why === "later", "its turn is over: it isn't in the copy, it's named, and it's said how much of it is there", [r.left, r.more, r.half, await c.names()]);
  ok(halfStored(c.state, t)?.last > 0 && halfStored(c.state, t + 8 * 86400e3) === null && halfStored(join(root, "none")) === null, "half stored: known to others for a week", halfStored(c.state, t));
  { const w = await made([["a.mov", film], ["b.mov", big(8)]]); let t = 1e12; const l = await w.save({ now: () => (t += 1000), large: { turn: 5000, ms: 1e9 } });
    ok(l.left.big === 2 && l.left.bigBytes === film.length + 8 * M + 77 && l.left.bigs.every((x) => x.why === "later"), "one that hasn't had its turn is named too", l.left); }
  ok(["saved.sqlite", "saved.sqlite-wal", "saved.sqlite-shm"].every((n) => { try { return (statSync(join(c.state, n)).mode & 0o077) === 0; } catch (e) { return e.code === "ENOENT"; } }), "the host's list, with the names of its pieces, is its owner's alone");
  c.put("y.txt", "y"); r = await c.save(clock); ok((await c.names()).includes("y.txt"), "what's small and new is saved in between", await c.names());
  let turns = 2; while (r.more && turns < 20) { r = await c.save(clock); turns++; }
  ok(turns > 2 && turns < 20 && !r.half && (await c.names()) === "film.mov,y.txt,z.txt" && halfStored(c.state, t) === null && (await c.back()).files === 3 && same(c, "film.mov", film), "and after some turns it's there whole", [turns, r.half]);

}
{ // ---- what isn't saved
  const { M, big, LARGE, saveIn, made, same, film } = await folders("not"); let r;
  // (no room, changes all the time, too large for the list: named, with the reason; and what was saved stays)
  const d = await made([["film.mov", film], ["z.txt", "z"]]); r = await d.save({ mayAdd: () => ({ bytes: 9 * M, left: 3 * M, whose: "account" }) });
  ok((await d.names()) === "z.txt" && r.left.bigs?.[0]?.why === "room" && r.left.big === 1 && !r.half && r.sent < M, "no room for all of it: nothing of it is sent, and it's named", [r.left, r.sent]);
  r = await d.save({ mayAdd: () => ({ bytes: 3 * M, whose: "account" }) }); ok(r.left.bigs?.[0]?.why === "room", "an older site that only says what this access may add: the same");
  await d.save({ mayAdd: () => ({ bytes: 3 * M, left: 9 * M, whose: "account" }) }); ok((await d.names()) === "film.mov,z.txt", "room for all of it, but not with one access: it's begun, and saved");
  d.put("film.mov", big(6)); r = await d.save({ large: { quiet: 60_000 } });
  ok(r.left.bigs?.[0]?.why === "changes" && r.again && (await d.back()).files === 2 && same(d, "film.mov", film), "written just now: named, looked at again soon, and the copy has what was saved before", r.left);
  { const w = bigWords(r.left); ok(w.text.startsWith("1 file over 64 MB isn't in the copy as it is now") && w.lines.length === 1 && w.lines[0].startsWith("film.mov, ") && /it was being written/.test(w.lines[0]), "…and the folder's page names it, with the reason", w); }
  // (a log, written to before each save, which comes every ten minutes)
  { const log = await made([["log", film], ["z.txt", "z"]]), at = Date.now() + 60_000, all = []; let body = film, was = null, n = 0;
    for (const minutes of [0, 10, 20, 30, 40, 50, 60]) { const more = randomBytes(M); appendFileSync(join(log.D, "log"), more); body = Buffer.concat([body, more]);
      r = await log.save({ large: { quiet: 1e12 }, now: () => at + minutes * 60_000 }); all.push(r.left.big); if (!r.left.big) { was = body; n++; } }
    ok(all.join() === "1,1,1,0,1,1,1", "a log that never rests: saved once it has waited for half an hour, and it waits anew then", all);
    ok(r.left.bigs?.[0]?.why === "changes" && !(await log.back()).error && was && same(log, "log", was), "…as it was then, and comes back so", [n, r.left]); }
  // (the clock moves as the disk is read: a turn is shorter than the two readings)
  { const slow = await made([["log", film], ["z.txt", "z"]]), at = Date.now() + 60_000, ends = [], seen = []; let t = at, reads = 0;
    const turn = (o) => slow.save({ now: () => t, large: { quiet: o.quiet, turn: 500, read: (p) => { seen.push(p); reads++; t += 400; } } });
    for (const m of [0, 31]) { t = at + m * 60_000; appendFileSync(join(slow.D, "log"), randomBytes(M)); r = await turn({ quiet: 1e12 }); ends.push([r.left.bigs?.[0]?.why, !!r.more]); }
    const first = reads; t += 60_000; r = await turn({ quiet: 1e12 }); ends.push([r.left.bigs?.[0]?.why, !!r.more]);
    ok(ends.every(([w, more]) => w === "changes" && !more) && first > 0 && reads === first, "a log that can't be read twice in a turn: named, no save follows at once, and a minute later it isn't read at all", [ends, first, reads]);
    slow.put("film.mov", Buffer.concat([film, film])); t = at + 90 * 60_000; seen.length = 0; r = await turn({ quiet: 1e12 }); const film1 = seen.includes("film.mov");
    for (let i = 0; i < 40 && !(await slow.names()).includes("film.mov"); i++) { utimesSync(join(slow.D, "film.mov"), 1, 1); r = await slow.save({ now: () => t, large: { quiet: 0, turn: 1000, read: (p) => { seen.push(p); t += p === "film.mov" ? 100 : 400; } } }); }
    ok((await slow.names()).includes("film.mov"), "…and a larger file after it is saved", [film1, r.left, await slow.names()]); }
  // (no room for it: read once, and not at each save after that)
  { const log = await made([["log", film], ["z.txt", "z"]]), at = Date.now() + 60_000, seen = []; let reads = 0;
    for (const m of [0, 31, 32, 42, 52, 92]) { appendFileSync(join(log.D, "log"), randomBytes(M)); const was = reads;
      r = await log.save({ now: () => at + m * 60_000, mayAdd: () => ({ bytes: 3 * M, left: 3 * M, whose: "account" }), large: { quiet: 1e12, read: () => { reads++; } } }); seen.push([m, reads > was, r.left.bigs?.[0]?.why, !!r.left.moments]); }
    ok(JSON.stringify(seen.map((x) => x[1])) === JSON.stringify([false, true, false, false, false, true]) && seen[1][2] === "room" && seen[2][3], "a log that there's no room for: it waits an hour before it's read again, and the page is told that it's tried again", seen); }
  { const d2 = await made([["download", film], ["z.txt", "z"]]), at = Date.now() + 60_000; let t = at, n = 0;
    await d2.save({ now: () => t, large: { quiet: 1e12 } }); t = at + 40 * 60_000;
    do { r = await d2.save({ now: () => t, large: { quiet: 0, turn: 1000, read: () => { t += 700; } } }); n++; } while (r.more && n < 40);
    ok(!r.left.big && n > 1 && !(await d2.back()).error && same(d2, "download", film), "one that was written to for long and is at rest: saved, over several turns", [n, r.left]); }
  const e = await made([["films/one.mov", film], ["films/two.mov", big(3)], ["films/z.txt", "z"]]); r = await saveIn(e.v, e.D, { state: e.state, step: { large: LARGE, list: 700 } });
  ok(!r.error && r.left.bigs?.[0]?.path === "films/one.mov" && r.left.bigs[0].why === "list" && (await e.names()) === "films/two.mov,films/z.txt", "too many pieces for its folder's list: that one is left out, and the rest is saved", [String(r.error), r.left, r.error ? "" : await e.names()]);

  // (a link in its place, a folder that can't be read)
  if (process.getuid?.() !== 0) { chmodSync(join(d.D, "film.mov"), 0); r = await d.save(); ok(r.left.unreadable === 1 && (await d.names()) === "film.mov,z.txt", "it can't be read: said, and what was saved stays", r.left); chmodSync(join(d.D, "film.mov"), 0o644); }
}
{ // ---- in the place of a folder, or in one that was a file; and a disk that fails, or a plan that's full
  const { M, big, made, same, film } = await folders("places"), DAY = 24 * 3600_000; let r;
  const t = { away: DAY };
  const b = await made([["P/x.txt", "x"], ["P/y/z.txt", "y"], ["z.txt", "z"]]); await b.save(); rmSync(join(b.D, "P"), { recursive: true }); b.put("P", film);
  r = await b.save({ ...t, fails: true }); ok(!r.error && (await b.names()) === "P,z.txt" && (await b.back()).files === 2 && same(b, "P", film), "a large file where a folder was: in one step, on the same day", [String(r.error), r.error ? "" : await b.names()]);
  const m = await made([["📁 data/x.txt", "x"], ["z.txt", "z"]]); await m.save(); rmSync(join(m.D, "📁 data"), { recursive: true }); m.put("📁 data", big(3));
  r = await m.save({ ...t, fails: true }); ok(!r.error && (await m.names()) === "z.txt,📁 data", "…also with a name that has more in it than letters", [String(r.error), r.error ? "" : await m.names()]);
  const c = await made([["Q", "q"], ["z.txt", "z"]]); await c.save(); rmSync(join(c.D, "Q")); c.put("Q/film.mov", film);
  r = await c.save({ ...t, fails: true }); ok(!r.error && (await c.names()) === "Q/film.mov,z.txt", "…and in a folder where a file was", [String(r.error), r.error ? "" : await c.names()]);
  // (while there's no room for it, the copy keeps what was there)
  const d = await made([["P/x.txt", "x"], ["z.txt", "z"]]), none = { mayAdd: () => ({ bytes: 3 * M, left: 3 * M, whose: "account" }) }; let reads = 0; const large = { read: () => { reads++; } }; await d.save();
  rmSync(join(d.D, "P"), { recursive: true }); d.put("P", film);
  r = await d.save({ ...t, ...none, large }); const first = reads; reads = 0;
  ok(first > 0 && (await d.names()) === "P/x.txt,z.txt" && r.left.bigs[0].why === "room", "no room for it: the copy has what was there before", [first, await d.names()]);
  r = await d.save({ ...t, ...none, large }); ok(reads === 0 && r.left.bigs[0].why === "room" && !r.half, "…and the next save says so without reading it again", reads);
  // (the disk fails in the middle of one)
  const e = await made([["z.txt", "z"]]); e.put("a.mov", big(4)); e.put("b.mov", film);
  r = await e.save({ fails: true, large: { read: (p) => { if (p === "a.mov") throw Object.assign(new Error("EIO"), { code: "EIO" }); } } });
  ok(!r.error && r.left.unreadable === 1 && r.left.out?.some((x) => x.why === "unreadable" && x.paths[0] === "a.mov") && (await e.names()) === "b.mov,z.txt", "one that the disk can't read: named, and the others are saved", [String(r.error), r.left]);
  // (empty now: its contents stay in the copy, and come back beside the empty one)
  const h = await made([["film.mov", film], ["z.txt", "z"]]); await h.save(); h.put("film.mov", ""); await h.save(t); await h.save(t);
  r = await h.back(h.D); ok(r.beside === 1 && r.files === 1 && same(h, "film (from Cloud).mov", film, h.D) && statSync(join(h.D, "film.mov")).size === 0, "a large file that became empty: what was in it stays in the copy, and comes back beside it", r);
}
{ // ---- put back: cut off, gone on with, and what is in its private place
  const { store, core, put, saveIn, volumeStore, PASS } = await workshop(join(root, "back"), { parts: true }), M = PIECE, big = (n) => randomBytes(n * M + 77);
  const LARGE = { over: 2 * M, turn: 1e9, quiet: 0 }, same = (x, f, b, to = `${x.D}-back`) => { try { return readFileSync(join(to, f)).equals(b); } catch { return false; } };
  const made = async (l) => { const v = await store.volume(), D = join(root, "long"), x = { D, v, save: async () => { const r = await saveIn(v, D, { step: { large: LARGE } }); if (r.error) throw r.error; } };
    for (const [f, b] of l) put(D, f, b);
    x.back = async (to = `${D}-back`, o = {}) => restore({ folder: to, password: PASS, never: [], homes: [], generation: 1 }, { store: await volumeStore(v, "ro"), core, over: 2 * M, ...o }).then((r) => ({ ...r, to }), (error) => ({ error, to }));
    return x; };
  let b;
  const long = big(40), g = await made([["long.bin", long]]); await g.save();
  let n = 0;
  b = await g.back(undefined, { disk: (w) => { if (w === "bytes" && ++n === 2) throw Object.assign(new Error("EACCES"), { code: "EACCES" }); } });
  ok(b.missing === 1 && part(b.to) && statSync(join(b.to, part(b.to))).size === 16 * M && !same(g, "long.bin", long), "cut off in the middle: nothing under its name, and what came is kept beside it", [b, part(b.to)]);
  { const w = openSync(join(b.to, part(b.to)), "r+"); writeSync(w, Buffer.from("damaged"), 0, 7, 4 * M); closeSync(w); }
  n = 0; b = await g.back(undefined, { disk: (w) => { if (w === "bytes") n++; } });
  ok(b.files === 1 && n === 3 && same(g, "long.bin", long) && !part(b.to), "gone on with: only what isn't there, and what was damaged meanwhile", [b, n]);
  b = await g.back(`${g.D}-full`, { disk: (w) => { if (w === "bytes") throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); } });
  ok(b.error?.code === "room" && !part(b.to), "the disk full: said, and nothing is left of it", String(b.error));
  const to = `${g.D}-link`; mkdirSync(to); writeFileSync(join(root, "mine"), "mine"); b = await g.back(`${g.D}-name`, { disk: (w) => { if (w === "bytes") throw Object.assign(new Error("EACCES"), { code: "EACCES" }); } }); symlinkSync(join(root, "mine"), join(to, part(b.to)));
  b = await g.back(to); ok(b.missing === 1 && readFileSync(join(root, "mine"), "utf8") === "mine", "a link at its private place: not written through", b);
  const hard = join(root, "long-hard"); mkdirSync(hard); linkSync(join(root, "mine"), join(hard, readdirSync(to).find((x) => x.endsWith(".restoring"))));
  b = await g.back(hard); ok(b.missing === 1 && readFileSync(join(root, "mine"), "utf8") === "mine", "…nor one name more of another file", b);
  // (what was written isn't what lies on the disk)
  const bad = `${g.D}-bad`; n = 0; b = await g.back(bad, { disk: (w) => { if (w === "bytes" && ++n === 2) { const f = openSync(join(bad, part(bad)), "r+"); writeSync(f, Buffer.from("rot"), 0, 3, M); closeSync(f); } } });
  ok(b.missing === 1 && !same(g, "long.bin", long, bad) && (await g.back(bad)).files === 1 && same(g, "long.bin", long, bad), "written otherwise than it was sent: it doesn't get its name; the next time that piece is brought again", b);
}
{ // ---- put back: a line that fails, a stop at the last moment, and what's left of others
  const { store, core, put, saveIn, volumeStore, PASS } = await workshop(join(root, "back2"), { parts: true }), M = PIECE, big = (n) => randomBytes(n * M + 77);
  const LARGE = { over: 2 * M, turn: 1e9, quiet: 0 }, same = (x, f, b, to = `${x.D}-back`) => { try { return readFileSync(join(to, f)).equals(b); } catch { return false; } };
  const made = async (l) => { const v = await store.volume(), D = join(root, "long2"), x = { D, v, save: async () => { const r = await saveIn(v, D, { step: { large: LARGE } }); if (r.error) throw r.error; } };
    for (const [f, b] of l) put(D, f, b);
    x.back = async (to = `${D}-back`, o = {}) => restore({ folder: to, password: PASS, never: [], homes: [], generation: 1 }, { store: await volumeStore(v, "ro"), core, over: 2 * M, ...o }).then((r) => ({ ...r, to }), (error) => ({ error, to }));
    return x; };
  let b;
  const long = big(20), g = await made([["long.bin", long]]); await g.save();
  const bad = `${g.D}-bad`; b = await g.back(bad);
  // (there already, and the line fails as that's looked at: what the lists say may have to be asked for again)
  const failing = { ...core, open: async (...a) => { const r = await core.open(...a); return { ...r, parts: { ...r.parts, pieces: async () => { throw Object.assign(new Error("503"), { status: 503 }); } } }; } };
  b = await g.back(bad, { core: failing }); ok(b.error?.status === 503, "one that's there already, and the line fails: that's said, and it isn't taken for another file", b);
  // (stopped just before it gets its name, with a mode that lets nobody write)
  const ro = `${g.D}-ro`; b = await g.back(ro, { disk: (w) => { if (w === "name") throw Object.assign(new Error("EACCES"), { code: "EACCES" }); } }); const left = part(ro); if (left) chmodSync(join(ro, left), 0o444);
  b = await g.back(ro); ok(!!left && b.files === 1 && same(g, "long.bin", long, ro), "read only by then: it's gone on with", [left, b]);
  // (what a run before this one left of a file that this version doesn't have)
  const mine = [".sb-0123456789ab.restoring.txt", ".sb-mine.restoring"]; for (const n of [".sb-0123456789ab.restoring", ...mine]) writeFileSync(join(ro, n), "part");
  await g.back(ro); ok(readdirSync(ro).sort().join() === [...mine, "long.bin"].sort().join(), "what's left of another file's parts is taken away, and nothing else", readdirSync(ro));
}

{ // ---- counted before saving is turned on, and the page's words
  const D = join(root, "count"), M = PIECE, L = { folder: D, ms: 10_000, rules: { git: false, skip: [], homes: [], never: [] } };
  mkdirSync(D); writeFileSync(join(D, "a"), "a"); writeFileSync(join(D, "film.mov"), new Uint8Array(3 * M));
  const a = await look(L, { over: 2 * M, large: true }), b = await look(L, { over: 2 * M });
  ok(a.files === 2 && a.bytes === 3 * M + 1 && !a.left.big, "counted with the rest where they're saved", a);
  ok(b.files === 1 && b.left.big === 1 && b.left.bigs[0].path === "film.mov", "…and named where they aren't", b);
  const G = 2 ** 30, w = bigWords({ big: 4, bigBytes: 9 * G, names: [], bigs: [{ path: "v/film.mov", size: 5 * G, why: "later" }, { path: "b.iso", size: 2 * G, why: "room" }, { path: "c", size: G, why: "changes" }] }, [{ path: "v/film.mov", size: 5 * G, done: 2 * G }]);
  ok(w.text === "4 files over 64 MB aren't in the copy as they are now: 9.00 GB in all." && w.lines[0] === "v/film.mov, 5.00 GB: 2.00 GB of it is there, the rest is still to be sent" && w.lines[1] === "b.iso, 2.00 GB: there's no room for all of it in Cloud" && w.lines.at(-1) === "and 1 more", "the page names each with its reason", w);
  ok(bigWords({ big: 1, bigBytes: G, names: [], bigs: [{ path: "x", size: G }] }).text === "1 file isn't in the copy: too large (over 64 MB), 1.00 GB.", "a host that stores none: as before");
  const busy = { big: 1, bigBytes: G, names: [], bigs: [{ path: "log", size: G, why: "changes" }] };
  ok(!/tried again/.test(bigWords(busy).lines[0]) && /stays the same for a minute/.test(bigWords(busy).lines[0]) && /tried again now and then/.test(bigWords({ ...busy, moments: true }).lines[0]), "only of a host that tries a busy file again is that said", bigWords(busy));
  ok(largeLine({ path: "v/film.mov", size: 5 * G, done: 2 * G }) === "saving film.mov in Cloud… 40%", "one on its way");
}

done();
