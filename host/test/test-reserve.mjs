// ci: checks.1 order=71 runner=bun
// What the host keeps back for a full disk (host/src/drive/reserve.ts): made only where there's room, given up when it's full, back by itself.
//   bun host/test/test-reserve.mjs
// With RESERVE_DISK=<an empty folder on a small disk of its own, 300 MB to 2 GB> that disk is really filled too.
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync, statfsSync, truncateSync, writeFileSync, writeSync } from "node:fs";
import { open as openFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { openReserve, RESERVE, reserveSize, sameDisk } from "../src/drive/reserve.ts";
import { ownEntries } from "../src/release/own.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("reserve"), MB = 1e6, MIN = 60_000;
ok(reserveSize(500e9) === 2e9 && reserveSize(100e9) === 2e9 && reserveSize(20e9) === 400e6, "2 GB, or 2 % of the disk if that's less");

const err = (code, more = {}) => Object.assign(new Error(code), { code, ...more });
/** A made-up disk of 1 GB: the reserve is 20 MB, full is under 2 MB, back at 60 MB. What the file takes is taken from it. */
function disk(more = {}) {
  const d = { total: 1000 * MB, others: 500 * MB, t: Date.now(), full: 0, log: [], off: false, asked: 0, dir: tempHome(), ...more };
  d.file = join(d.dir, "drive", "reserve");
  const size = (p) => { try { return lstatSync(p).blocks * 512; } catch { return 0; } };
  // (pin: what a snapshot holds of it)
  d.free = () => Math.max(0, d.total - d.others - Math.max(size(d.file), d.pin ?? 0) - size(d.file + ".part"));
  d.open = () => (d.r = openReserve({ file: d.file, now: () => d.t, everyMs: 1e9, settleMs: 1, restMs: d.rest ?? 0, ...(d.cut ? { cut: d.cut } : {}), tries: async () => { d.tried = (d.tried ?? 0) + 1; if (d.limit) throw err("EDQUOT", { syscall: "write" }); }, off: () => d.off, log: (x) => d.log.push(x), space: async () => { d.asked++; d.each?.(); if (d.broken) throw new Error("EIO"); return { free: Math.max(0, d.free() - (d.admin ?? 0)), total: d.total, all: d.free(), ...(d.files === undefined ? {} : { filesFree: d.files }) }; }, full: () => { d.full++; d.at = { held: d.r.held(), full: d.r.full(), free: d.free() }; } }));
  d.step = async (ms = 0) => { d.t += ms; await d.r.look(); await d.r.made(); return size(d.file); };
  d.open(); return d;
}
{
  const d = disk();
  ok(d.r.state().none === "unknown" && d.r.full() === null && d.r.space() === null, "before the first look nothing is said");
  ok(await d.step() === 0 && await d.step(9 * MIN) === 0 && d.r.state().none === "waits", "not made at once: there has to be room for ten minutes");
  const had = d.free(); ok(await d.step(2 * MIN) >= 20 * MB && had - d.free() >= 20 * MB && !existsSync(d.file + ".part") && (lstatSync(d.file).mode & 0o777) === 0o600, "then it's made, and takes its room", d.log);
  const b = readFileSync(d.file), z = Bun.gzipSync(b); ok(z.length > b.length * 0.99, "bytes that can't be pressed together", [b.length, z.length]);
  ok(d.r.held() >= 20 * MB && d.r.state().held === d.r.held() && !("none" in d.r.state()) && d.r.full() === null, "what's held is said");
  const n = lstatSync(d.file).mtimeMs; await d.step(60 * MIN); ok(lstatSync(d.file).mtimeMs === n, "it isn't made again while it's there");
  d.others = 977.5 * MB; ok(await d.step(5000) >= 20 * MB && !d.full, "nearly full: it stays");
  d.others = 979 * MB; ok(await d.step(5000) === 0 && existsSync(d.file) && d.full === 1, "full: it's given up, and that's told once", d.log);
  ok(d.at.held === 0 && d.at.free >= 20 * MB && d.at.full.gave >= 20 * MB && d.at.full.free === d.at.free, "it's told after it was given up, with what's free then", d.at);
  ok(await d.step(5000) === 0 && d.full === 1 && d.r.full() && d.r.state().used > 0 && d.r.state().none === "room", "still little room: the state says that it was used", d.r.state());
  d.others = 960 * MB; await d.step(5000); ok(d.r.full() === null && d.r.state().used > 0, "twice its size free: no longer full, and not back yet");
  await d.step(60 * MIN); ok(d.r.held() === 0, "…also after an hour");
  d.others = 900 * MB; await d.step(); await d.step(9 * MIN); d.others = 950 * MB; await d.step(MIN); d.others = 900 * MB; ok(await d.step(MIN) === 0 && await d.step(9 * MIN) === 0, "ten minutes without a break");
  ok(await d.step(2 * MIN) >= 20 * MB && !("used" in d.r.state()), "back by itself");
  d.others = 980 * MB; ok(await d.step(5000) === 0 && d.full === 2, "full a second time: given up and told again");
  // a restart
  d.r.end(); d.open(); await d.r.look(); ok(d.r.full()?.gave === null && d.r.state().used > 0 && d.full === 2, "started anew: it knows that it was used, and doesn't call again", d.r.full());
}
{
  // a snapshot holds what was removed
  const d = disk(); await d.step(); await d.step(11 * MIN); d.pin = 20 * MB; d.others = 979 * MB; await d.step(5000);
  ok(d.full === 1 && d.at.held === 0 && d.at.full.gave < MB && d.at.full.held === true && d.at.full.free === d.free(), "a snapshot holds its room: that nothing came free is said", [d.at, d.log]);
  d.others = 500 * MB; await d.step(5000); await d.step(20 * MIN); ok(d.r.held() === 0 && d.r.state().none === "snapshots", "…and none is made there again", d.r.state());
  d.r.end(); d.open(); await d.step(); ok(await d.step(20 * MIN) === 0 && d.r.state().none === "snapshots", "…nor by a host that starts anew");
  d.others = 979 * MB; await d.step(5000); ok(d.full === 2 && d.r.full().held === true, "full again: it's still told");
  d.pin = 0; d.others = 500 * MB; await d.step(8 * 24 * 60 * MIN); ok(await d.step(11 * MIN) >= 20 * MB && d.r.full() === null, "a week later it's tried again: the snapshot may be gone");
  // ZFS: a file can't be cut when it's full, only removed; and what it takes is known later
  { const d = disk({ cut: () => { throw err("ENOSPC"); } }); await d.step(); await d.step(11 * MIN); d.others = 979 * MB; await d.step(5000);
    ok(d.full === 1 && d.at.full?.gave >= 19 * MB && d.r.state().used > 0 && existsSync(d.file), "it couldn't be cut, so it's removed: told all the same, and noted", [d.at, d.r.state()]); }
  // what the disk keeps for the administrator was used up too
  { const d = disk({ admin: 50 * MB }); await d.step(); await d.step(11 * MIN); d.others = 980 * MB; await d.step(5000); const f = d.r.full();
    ok(d.full === 1 && d.r.held() === 0 && f.gave === 0 && f.free === 0 && !f.held && d.asked < 9, "what came free went to the administrator's part: nothing is said to have come free, and it's no snapshot", [f, d.asked, d.log]);
    d.others = 500 * MB; await d.step(5000); ok(await d.step(11 * MIN) >= 20 * MB, "…and it's back when there's room"); }
  const e = disk(); await e.step(); await e.step(11 * MIN); e.pin = 20 * MB; e.others = 979 * MB; let k = 0; e.each = () => { if (++k === 4) e.pin = 0; };
  await e.step(5000); ok(e.full === 1 && e.at.full.gave >= 19 * MB && !e.at.full.held, "a disk that gives the room back a little later: it's waited for", [e.at, e.log]);
}
{
  // full again before it's back; it can't be given up
  const d = disk(); await d.step(); await d.step(11 * MIN); d.others = 985 * MB; await d.step(5000); d.others = 950 * MB; for (let i = 0; i < 20; i++) await d.step(10 * MIN);
  d.others = 999.5 * MB; for (let i = 0; i < 5; i++) await d.step(5000); ok(d.full === 2 && d.r.held() === 0, "full again before it was back: told again, once", [d.full, d.r.full()]);
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    const e = disk(); await e.step(); await e.step(11 * MIN); chmodSync(e.file, 0o400); chmodSync(join(e.dir, "drive"), 0o500); e.others = 979 * MB; e.log.length = 0; for (let i = 0; i < 6; i++) await e.step(5000);
    ok(e.full === 1 && e.r.held() >= 20 * MB && e.log.length === 1 && e.log[0].includes("can't be given up") && e.r.full().gave === 0, "it can't be given up: told and noted once, and not called given up", [e.full, e.log]); chmodSync(join(e.dir, "drive"), 0o700);
  }
}
{
  // sec: it's given up only for a real lack of room on its own disk
  const made = async (more) => { const d = disk(more); await d.step(); await d.step(11 * MIN); d.own = join(d.dir, "chats", "x", "log"); return d; };
  { const d = await made(), n = lstatSync(d.file).mtimeMs;
    for (const c of ["EACCES", "EPERM", "EIO", "EROFS", "EMFILE", "ENFILE", "EFBIG", "ENOENT", "ENOTDIR", "EBUSY", "ETIMEDOUT", undefined]) await d.r.failed(err(c), d.own);
    await d.r.failed(null, d.own); await d.r.failed("ENOSPC", d.own); ok(d.r.held() >= 20 * MB && lstatSync(d.file).mtimeMs === n && !d.full && d.r.full() === null, "a write that failed for any other reason: it stays, and nobody is told");
    await d.r.failed(err("ENOSPC", { syscall: "watch" }), d.own); await d.r.failed(err("ENOSPC", { syscall: "inotify_add_watch" }), d.own); ok(d.r.held() >= 20 * MB && !d.full, "too many watched folders, which has the same name: it stays");
    if (process.platform === "linux") { await d.r.failed(err("ENOSPC"), "/proc/none/of/that"); await d.r.failed(err("EDQUOT"), "/proc/x"); ok(d.r.held() >= 20 * MB && !d.full, "no room, or a limit, on another disk: it stays"); }
    d.files = 0; await d.r.failed(err("ENOSPC"), d.own); ok(d.r.held() >= 20 * MB && !d.full, "no more files can be made: it stays"); d.files = undefined;
    await d.r.failed(err("ENOSPC"), d.own); ok(d.r.held() === 0 && d.full === 1, "no room on its own disk, for a file whose folder isn't there yet: it's given up"); }
  // sec: none is made while others are short. A person's limit: the disk says that there's room
  { const d = await made(); await d.r.failed(err("EDQUOT"), d.own); ok(d.r.held() === 0 && d.full === 1 && d.at.full.limit === true && d.at.full.gave >= 19 * MB, "a write met the person's limit: it's given up, and that's told", d.at);
    await d.r.failed(err("EDQUOT"), d.own); await d.step(5000); await d.r.failed(err("ENOSPC"), d.own); ok(d.full === 1, "more such writes: told once");
    let most = 0; for (let i = 0; i < 6 * 24; i++) most = Math.max(most, await d.step(60 * MIN)); ok(most === 0 && d.r.state().none === "limit" && d.r.full() === null, "none is made for days, as it would take from what they have left", d.r.state());
    d.r.end(); d.open(); await d.step(); ok(await d.step(11 * MIN) === 0 && d.r.state().none === "limit", "…nor by a host that starts anew");
    await d.step(2 * 24 * 60 * MIN); ok(await d.step(11 * MIN) >= 20 * MB, "a week later it's tried again"); }
  { const d = await made(); await d.r.failed(err("ENOSPC"), d.own); ok(d.r.held() === 0 && d.full === 1 && d.at.full.limit === true, "no room for a write though the disk says so: given up");
    await d.step(MIN); await d.step(11 * MIN); ok(d.r.held() >= 20 * MB, "once may have been a moment without room: it's made again");
    await d.r.failed(err("ENOSPC"), d.own); for (let i = 0; i < 12; i++) await d.step(10 * MIN); ok(d.r.held() === 0 && d.r.state().none === "limit" && d.r.full() === null, "a second time: none is made again while this host runs", d.r.state());
    d.r.end(); d.open(); await d.step(); ok(await d.step(11 * MIN) >= 20 * MB, "a host that starts anew tries it"); }
  { const d = await made(); d.others = 979 * MB; await d.step(1000); const was = d.full; d.others = 500 * MB; d.t += 8 * 24 * 60 * MIN; await d.r.failed(err("EDQUOT"), d.own); d.r.end(); d.open(); await d.step(); ok(was === 1 && await d.step(11 * MIN) === 0 && d.r.state().none === "limit", "a limit met long after it was given up: the week begins then", d.r.state()); }
  { const d = await made(); d.others = 979 * MB; let once = false; Object.defineProperty(d, "files", { get() { if (!once && lstatSync(d.file).size === 0) { once = true; void d.r.failed(err("EDQUOT"), d.own); } } }); await d.r.look(); d.others = 500 * MB; await d.step(5000); await d.step(20 * MIN); ok(await d.step(20 * MIN) === 0 && once && d.r.state().none === "limit" && d.full === 1, "a limit met while it's given up isn't forgotten", [d.full, d.r.state()]); }
  // agents meet the limit, and no write of the host's own does
  { const d = await made(); await d.step(MIN); const n = d.tried; for (let i = 0; i < 300; i++) await d.step(MIN); ok(n === 1 && d.tried === n, "where nobody writes, nothing is tried: the disk can sleep", [n, d.tried]);
    d.others += 5 * MB; await d.step(MIN); d.others += 5 * MB; await d.step(5000); d.others += 5 * MB; await d.step(5000); ok(d.tried === n + 1 && d.r.held() >= 20 * MB && !d.full, "others write: once a minute it's tried whether this person can still write", [n, d.tried]);
    d.limit = true; await d.step(5000); const was = d.full; await d.step(MIN); ok(!was && d.full === 1 && d.r.held() === 0 && d.at.full.limit === true && d.at.full.gave >= 19 * MB && d.r.state().none === "limit", "they can't: it's given up, and that's told", d.at);
    for (let i = 0; i < 90; i++) await d.step(MIN); ok(d.full === 1 && d.r.full()?.limit === true, "as long as they can't, it isn't over, and it's told once", d.r.full());
    d.limit = false; d.others -= 5 * MB; await d.step(MIN); ok(d.r.full() === null && d.r.held() === 0, "they can again: it's over"); d.limit = true; d.others += 5 * MB; await d.step(MIN); ok(d.full === 2 && d.at.full.gave === 0 && d.r.full().limit === true, "once more they can't: told again, without a reserve", d.r.full());
    const e = disk({ limit: true }); await e.step(); await e.step(5 * MIN); ok(!e.tried && !e.full, "where there never was one, nothing is tried"); }
  { const d = disk(), at = d.file + ".try"; d.r.end(); let w = false; const r = openReserve({ file: d.file, now: () => d.t, everyMs: 1e9, restMs: 0, off: () => w, space: async () => ({ free: d.free(), total: d.total }) }); await r.look(); d.t += 11 * MIN; await r.look(); await r.made(); const had = r.held(); ok(had >= 20 * MB && existsSync(at), "the file for trying is there as soon as the reserve is");
    await r.look(); const s = lstatSync(at); ok(had >= 20 * MB && r.held() === had && s.size === 0 && s.mtimeMs > 0 && (s.mode & 0o777) === 0o600 && ownEntries(d.dir).other.length === 0, "what's tried leaves an empty file of the host's own", [s.size, ownEntries(d.dir)]); w = true; await r.look(); ok(!existsSync(at) && !existsSync(d.file), "not wanted any more: both are removed"); r.end(); }
  { const d = await made(), no = (syscall) => d.r.failed(err("EDQUOT", { syscall }), d.own); await no("open"); await no("mkdir"); ok(d.r.held() >= 20 * MB && !d.full, "no new file may be made, and there's room to write: it stays"); d.limit = true; await no("open"); ok(d.r.held() === 0 && d.full === 1, "no new file, and no room either: it's given up"); }
  { const d = disk({ others: 500 * MB }); await d.step(); let most = 0; for (let i = 0; i < 60; i++) { d.others = i % 9 === 8 ? 941 * MB : 500 * MB; most = Math.max(most, await d.step(MIN)); } ok(most === 0, "others are short again and again: none is made between"); }
  const e = disk({ rest: 50 }); await e.step(); e.t += 11 * MIN; await e.r.look(); await until(() => e.r.held() > 0, 5000); await e.r.failed(err("EDQUOT"), e.file); ok(!existsSync(e.file + ".part") && e.r.held() === 0 && e.full === 1, "met while it's written: what was written is given back", e.log);
  // (the disk was full, and the host's own writes failed in the same moment: heard of after it was given up, and while that's measured)
  const g = disk(); await g.step(); await g.step(11 * MIN); g.others = 979 * MB; let k = 0; g.each = () => { if (++k === 2) void g.r.failed(err("ENOSPC"), g.file); }; await g.step(5000); await g.r.failed(err("ENOSPC"), g.file); await g.step(5000); g.others = 500 * MB; await g.step(MIN); await g.r.failed(err("ENOSPC"), g.file);
  ok(g.full === 1 && !g.r.full()?.limit && await g.step() === 0 && await g.step(11 * MIN) >= 20 * MB, "writes that failed as the disk was full are no limit: it comes back", [g.full, g.r.state(), g.log]);
  // (its own writing meets it: made up, for this one reserve)
  const f = disk(), h = await openFile(join(f.dir, "a"), "w"), P = Object.getPrototypeOf(h), w = P.write; await h.close(); let n = 0;
  P.write = function (...a) { if (++n === 2) throw err("EDQUOT"); return w.apply(this, a); };
  try { await f.step(); await f.step(11 * MIN); await f.step(5000); await f.step(20 * MIN); } finally { P.write = w; }
  ok(n === 2 && f.r.held() === 0 && f.r.state().none === "limit" && !existsSync(f.file + ".part"), "its own writing meets it: given back, and not tried again", [n, f.r.state(), f.log]);
  f.r.end(); f.open(); await f.step(); ok(await f.step(20 * MIN) === 0 && f.r.state().none === "limit" && !("used" in f.r.state() && f.full), "…nor by a host that starts anew", f.r.state());
}
{
  const dir = tempHome(), log = [], r = openReserve({ file: join(dir, "drive", "reserve"), log: (x) => log.push(x), everyMs: 1e9 }); await r.look(); ok(r.space()?.total > 0 && !log.length, "a host whose folder has no drive/ yet: the disk is asked all the same", log); r.end();
}
{
  const t = tempHome(), looks = (free) => new Promise((done) => { let n = 0; const r = openReserve({ file: join(t, "x"), everyMs: 5000, space: async () => { n++; return { free, total: 1000 * MB }; } }); void r.look().then(() => setTimeout(() => { r.end(); done(n); }, 7500)); });
  const [near, far] = await Promise.all([looks(25 * MB), looks(500 * MB)]); ok(near >= 3 && far === 2, "little free: it looks each second; else every five", [near, far]);
}
{
  const d = disk({ others: 945 * MB }); await d.step(); ok(await d.step(60 * MIN) === 0 && d.r.state().none === "room", "it isn't made where it would bring the disk near full");
  d.others = 999 * MB; await d.step(5000); await d.step(5000); ok(d.full === 1 && d.r.full().gave === 0, "full, and there's nothing to give: told once too", d.r.full());
  d.others = 500 * MB; await d.step(5000); d.others = 999 * MB; await d.step(5000); ok(d.full === 2, "…and again the next time");
}
{
  const d = disk(); await d.step(); let k = 0; d.each = () => { if (++k === 3) d.others = 985 * MB; };
  ok(await d.step(11 * MIN) === 0 && !existsSync(d.file) && !existsSync(d.file + ".part") && d.log.some((x) => x.includes("the room is needed")), "the room goes while it's written: it isn't made, and leaves nothing", d.log);
  const e = disk({ rest: 100 }); await e.step(); e.t += 11 * MIN; await e.r.look(); await until(() => e.r.held() > 0, 5000); e.others = 999 * MB; await e.r.look(); ok(e.full === 1 && e.at.held === 0 && !existsSync(e.file + ".part"), "full while it's written: what was written is given back before it's told", e.at);
}
{
  const d = disk(); await d.step(); d.t += 11 * MIN; let k = 0; d.each = () => { if (++k === 3) d.r.end(); };
  await d.r.look(); await d.r.made(); ok(!existsSync(d.file) && !existsSync(d.file + ".part"), "the host ends while it's written: nothing stays");
  mkdirSync(join(d.dir, "drive"), { recursive: true }); writeFileSync(d.file + ".part", "x"); d.each = null; d.open(); ok(!existsSync(d.file + ".part"), "half written when a host was killed: gone at the next start");
}
{
  const d = disk(); await d.step(); await d.step(11 * MIN); d.r.end(); const n = lstatSync(d.file).mtimeMs; d.open(); await d.step(); await d.step(20 * MIN); ok(lstatSync(d.file).mtimeMs === n && d.r.held() >= 20 * MB, "started anew with it there: it stays as it is");
  d.broken = true; await d.step(5000); ok(d.log.at(-1).includes("couldn't be asked") && d.r.held() >= 20 * MB, "the disk doesn't answer: nothing is done"); d.broken = false;
  if (process.platform !== "win32" && process.getuid?.() !== 0) { chmodSync(d.file, 0o400); d.others = 980 * MB; ok(await d.step(5000) === 0 && lstatSync(d.file).size === 0 && d.full === 1, "it can't be cut: then it's removed, and the note made anew"); }
}
{
  const d = disk(); d.off = true; await d.step(); ok(await d.step(20 * MIN) === 0 && d.r.state().none === "off", "the person doesn't want it: none is made");
  d.off = false; await d.step(); await d.step(11 * MIN); ok(d.r.held() >= 20 * MB, "wanted again: made"); d.off = true; await d.step(5000); ok(!existsSync(d.file) && !d.full && d.r.full() === null, "…and not again: removed, nobody is told");
}
{
  const d = disk(); closeSync(openSync(d.file, "w")); truncateSync(d.file, 20 * MB); await d.step(); ok(d.r.held() === 0 && await d.step(11 * MIN) >= 20 * MB, "a file of its size with nothing in it doesn't count: it's made");
  d.r.end(); const own = ownEntries(d.dir); ok(existsSync(d.file) && own.other.length === 0 && own.own.length > 0, "it's the host's own when it's uninstalled", own);
}
ok(sameDisk("/", "/") === true && sameDisk("/", "/none/of/that") === null && (process.platform !== "linux" || sameDisk("/", "/proc") === false), "two paths on one disk, or not");

if (process.env.RESERVE_DISK) {
  const dir = process.env.RESERVE_DISK, st = () => { const s = statfsSync(dir); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; }, x = { full: [], log: [] };
  // (the administrator can also fill the part that ext4 keeps for them; then what comes free is theirs alone)
  const s0 = statfsSync(dir), theirs = process.getuid?.() === 0 && (s0.bfree - s0.bavail) * s0.bsize > reserveSize(s0.blocks * s0.bsize);
  if (st().total > 3e9) throw new Error("RESERVE_DISK: a small disk of its own, please: it's filled");
  const fill = join(dir, "fill"), shell = () => { try { execFileSync("sh", ["-c", `head -c 1000000 /dev/urandom > "${dir}/shell" && sync "${dir}/shell"`], { stdio: "ignore" }); return true; } catch { return false; } finally { rmSync(join(dir, "shell"), { force: true }); } };
  const filled = () => { let f = openSync(fill, "a"); const b = Buffer.alloc(1 << 20), one = Buffer.alloc(4096); let code = ""; crypto.getRandomValues(b.subarray(0, 65536)); for (let i = 65536; i < b.length; i += 65536) b.copy(b, i, 0, 65536); for (const p of [b, one]) try { for (;;) { crypto.getRandomValues(p.subarray(0, 4096)); writeSync(f, p); } } catch (e) { code = e.code; }
    // (xfs sets room aside for a file that grows, and counts it in the limit until it's written: so it's written, and filled on till nothing more goes in)
    for (let i = 0, none = 0; code === "EDQUOT" && none < 2 && i < 50; i++) { fsyncSync(f); closeSync(f); f = openSync(fill, "a"); let n = 0; for (const p of [b, one]) try { for (;;) n += writeSync(f, p); } catch (e) { code = e.code; } none = n ? 0 : none + 1; }
    closeSync(f); return code; };
  const size = reserveSize(st().total), r = openReserve({ file: join(dir, "host", "drive", "reserve"), everyMs: 200, settleMs: 1000, steadyMs: 1000, restMs: 0, tryMs: 1000, log: (l) => x.log.push(l), full: () => x.full.push({ ...r.full(), shell: shell() }) });
  mkdirSync(join(dir, "host", "drive"), { recursive: true }); console.log(`a real disk: ${JSON.stringify(st())}, the reserve ${size}`);
  await until(() => r.held() >= size * 0.9 && !existsSync(join(dir, "host/drive/reserve.part")), 60_000); ok(r.held() >= size * 0.9, "a real disk: it's made", [r.state(), x.log]);
  for (const n of [1, 2]) {
    const code = filled(); await until(() => x.full.length === n, 60_000);
    const limit = code === "EDQUOT"; ok((limit ? x.full[0]?.limit === true : code === "ENOSPC") && x.full.length === n && x.full[n - 1].shell, `filled till nothing could be written (${n}${limit ? ", a limit for this person" : ""}): it's given up, and a shell can write again`, [code, x.full, x.log, st()]);
    ok(theirs ? x.full[n - 1]?.gave === 0 && !x.full[n - 1].held : x.full[n - 1]?.free > size * 0.5, theirs ? "…and the administrator's part got the room, which is no snapshot" : "…and the room is really there", x.full);
    if (limit) { rmSync(fill); await new Promise((f) => setTimeout(f, 5000)); ok(r.held() === 0 && r.state().none === "limit", "emptied: none for a week, as it counts in the limit", r.state()); break; }
    rmSync(fill); await until(() => r.held() >= size * 0.9 && !existsSync(join(dir, "host/drive/reserve.part")), 60_000); ok(r.held() >= size * 0.9, "emptied: it's back", [r.state(), x.log]);
  }
  r.end();
}
done();
