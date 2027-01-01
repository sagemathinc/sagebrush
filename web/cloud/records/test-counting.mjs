// ci: web-sync.1 order=20
// The second machine's daily look at the copy (counting.ts), with stand-ins: what it says is missing, and what it may remove.
//   node --test web/cloud/records/test-counting.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./rig.mjs";

const { count } = await load("counting.ts"), DAY = 24 * 3600_000, T0 = Date.parse("2026-01-01T03:00:00.000Z"), V = "v".repeat(26), A = "a".repeat(64), id = "b".repeat(64), n12 = (n) => String(n).padStart(12, "0");
/** So many days of good nights, one each day, and the lists of the last hours; the store locks for 14 days */
function world(days) {
  const files = new Map(), shelf = new Map(), w = { files, shelf, now: T0 + (days - 1) * DAY + 3600_000, notes: {}, list: 0 };
  const put = (name, text, at) => shelf.set(name, { b: Buffer.from(text), at });
  w.night = (n, at) => {
    put(`night/${n12(n)}/files-000001`, `{"night":${n},"part":1}\n` + JSON.stringify({ volume: V, head: "e30=", files: [["config", 3, "e"], [`data/bb/${id}`, 7, "x"]] }) + "\n" + JSON.stringify({ place: "a/", files: [["x/k", 5, "m"]] }) + "\n", at);
    put(`night/${n12(n)}/part-000001.age`, `sealed ${n}`, at); put(`night/${n12(n)}/keys`, JSON.stringify({ volumes: [[V, A, "yes"]], deleted: [], closed: [], hosts: [], unsealed: [], strange: [], parts: 1, night: n, end: "keys" }), at); put(`night/${n12(n)}/list.age`, `list ${n}`, at);
    files.set(`heads/${V}/${n12(n)}-${A}`, 2);
  };
  w.hour = (at) => put(`standing/${n12(++w.list)}.age`, `standing ${w.list}`, at);
  files.set(`v/${V}/config/e`, 3).set(`v/${V}/data/bb/${id}`, 7).set("a/x/k/m.age", 105);
  for (let n = 1; n <= days; n++) { w.night(n, T0 + (n - 1) * DAY); w.hour(T0 + (n - 1) * DAY + 1800_000); }
  w.records = { names: async function* (p) { for (const [name, x] of [...shelf]) if (name.startsWith(p)) yield { name, size: x.b.length, at: new Date(x.at) }; }, get: async (n) => shelf.get(n)?.b ?? null, remove: async (n) => { if (w.now - shelf.get(n).at < 14 * DAY) throw new Error("locked"); shelf.delete(n); } };
  w.count = async (more = {}) => { const r = await count({ files: { names: async function* () { for (const [name, size] of files) yield { name, size }; } }, records: w.records, notes: w.notes, now: new Date(w.now), remove: false, wait: async () => {}, ...more }); w.notes = r.notes; return r; };
  return w;
}
const nights = (w) => [...new Set([...w.shelf.keys()].filter((n) => n.startsWith("night/")).map((n) => Number(n.split("/")[1])))];

test("all is there: no alarm; it counts the volumes and the files", async () => {
  const r = await world(3).count(); assert.deepEqual([r.night, r.volumes, r.files, r.missing, r.alarm, r.removed], [3, 1, 3, [], [], []]);
});
test("what is missing is said by its name: a pack, one of another size, a shared file, a HEAD and why", async () => {
  const w = world(3); w.files.delete(`v/${V}/data/bb/${id}`); w.files.set(`v/${V}/config/e`, 4); w.files.delete("a/x/k/m.age"); w.files.delete(`heads/${V}/${n12(3)}-${A}`);
  const r = await w.count(); assert.deepEqual(r.missing, [`v/${V}/config (another size)`, `v/${V}/data/bb/${id}`, `volume ${V}: no HEAD for night 3`, "a/x/k"]); assert.match(r.alarm.join(), /^Missing in the copy, 4: /);
  const x = world(3); x.files.delete(`heads/${V}/${n12(3)}-${A}`); x.shelf.get(`night/${n12(3)}/keys`).b = Buffer.from(JSON.stringify({ volumes: [[V, A, "its key 2 isn't in the records"]], deleted: [], closed: [], hosts: [], unsealed: [], strange: [], parts: 1, night: 3, end: "keys" })); assert.deepEqual((await x.count()).missing, [`volume ${V}: no HEAD for night 3, as its key 2 isn't in the records`]);
  // (one that is being deleted has none by right)
  x.shelf.get(`night/${n12(3)}/keys`).b = Buffer.from(JSON.stringify({ volumes: [], deleted: [[V, 1000]], closed: [], hosts: [], unsealed: [], strange: [], parts: 1, night: 3, end: "keys" })); x.notes = {}; assert.deepEqual((await x.count()).missing, []);
  // (but not one that was brought back after that)
  x.files.set(`back/${V}/1000`, 0); assert.deepEqual((await x.count()).missing, [`volume ${V}: no HEAD for night 3, as its keys aren't in the records`]);
});
test("what a night says of the files must be of that night, and all of it", async () => {
  const at = (n, f) => `night/${n12(n)}/${f}`, first = async (f) => { const w = world(3); f(w.shelf); return (await w.count()).alarm.join(); };
  assert.match(await first((s) => s.get(at(3, "files-000001")).b = s.get(at(2, "files-000001")).b), /files-000001 is of another night, or cut/);
  assert.match(await first((s) => s.get(at(3, "keys")).b = s.get(at(2, "keys")).b), /keys is of another night/); assert.match(await first((s) => s.delete(at(3, "files-000001"))), /Night 3 has 0 of the 1 files/);
});
test("a missed night, one that wasn't finished, a number that is missing, too many: each the same day, and again the next", async () => {
  const w = world(3); w.now += 2 * 3600_000; assert.deepEqual((await w.count()).alarm.filter((a) => /missed/.test(a)), []); w.now += DAY;
  for (let i = 0; i < 2; i++) { assert.match((await w.count()).alarm.join(), /The newest night, 3, is \d+ hours old: one was missed/); w.now += DAY; }
  const x = world(5); x.shelf.delete(`night/${n12(4)}/list.age`); for (const k of [...x.shelf.keys()]) if (k.startsWith(`night/${n12(2)}/`)) x.shelf.delete(k); assert.deepEqual((await x.count()).alarm, ["Begun and not finished: night 4.", "1 night between the first and the last is missing."]);
  const y = world(3); for (const n of [4, 5]) y.night(n, y.now - 60_000); assert.match((await y.count()).alarm.join(), /More nights came in a day/); assert.match((await world(3).count({ now: new Date(T0) })).alarm.join(), /a clock is wrong/);
  const z = world(3); z.shelf.clear(); assert.deepEqual((await z.count()).alarm, ["There is no finished night in the copy."]);
});
test("a night that isn't as it was when it was new: said, by its file", async () => {
  for (const [f, says] of [[(w, n) => { w.shelf.get(n).b = Buffer.from("other"); }, /part-000001\.age isn't what it was when it was new/], [(w, n) => w.shelf.delete(n), /part-000001\.age was there and is missing/]]) {
    const w = world(18); await w.count(); f(w, `night/${n12(18)}/part-000001.age`); const r = await w.count({ remove: true }); assert.match(r.alarm.join(), says); assert.deepEqual(r.removed.filter((n) => n.startsWith("night/")), []);
  }
});
test("old nights go, the oldest first, and only with three newer ones that are whole; never one that is locked", async () => {
  const w = world(18); const r = await w.count({ remove: true }); assert.deepEqual(r.alarm, []); assert.deepEqual(nights(w), Array.from({ length: 15 }, (_, i) => i + 4)); assert.match(r.removed[0], /000001\/list\.age$/); assert.ok(!Object.keys(r.notes).some((n) => r.removed.includes(n)));
  // (without the word, none)
  const x = world(18); await x.count(); assert.equal(nights(x).length, 18);
  // (too many at once: a person looks first)
  const y = world(30); const s = await y.count({ remove: true }); assert.equal(nights(y).length, 30); assert.match(s.alarm.join(), /old nights are due at once/);
});
test("when the nightly run stands still nothing is removed, however old it is", async () => {
  const w = world(16); for (const later of [2.5, 3, 20, 400]) { w.now = T0 + (15 + later) * DAY; const r = await w.count({ remove: true }); assert.deepEqual(r.removed, []); assert.match(r.alarm.join(), /one was missed/); }
  // (and with fewer than three newer ones)
  const x = world(2); x.night(3, T0 + 40 * DAY); x.hour(T0 + 40 * DAY); x.now = T0 + 40 * DAY + 60_000; assert.deepEqual((await x.count({ remove: true })).removed.filter((n) => n.startsWith("night/")), []);
  x.shelf.delete(`night/${n12(1)}/list.age`); x.notes = {}; assert.deepEqual((await x.count({ remove: true })).removed.filter((n) => n.startsWith("night/")), [], "one that was never finished stays too");
});
test("the newest hour's list is never removed, and none while it is old", async () => {
  const w = world(18), of = () => [...w.shelf.keys()].filter((n) => n.startsWith("standing/")); await w.count({ remove: true }); assert.equal(of().length, 15); assert.ok(of().includes(`standing/${n12(18)}.age`));
  // (each day one more is old: none is taken while the newest can't be read back as it was)
  const y = world(18); await y.count(); y.shelf.get(`standing/${n12(18)}.age`).b = Buffer.from("other"); const s = await y.count({ remove: true }); assert.deepEqual(s.removed.filter((n) => n.startsWith("standing/")), []); assert.match(s.alarm.join(), /standing\/000000000018\.age can't be read back as it was/);
  const z = world(16); z.now += 2.4 * DAY; z.night(17, z.now - 60_000); assert.deepEqual((await z.count({ remove: true })).removed.filter((n) => n.startsWith("standing/")), []);
  const one = world(1); one.now += 1.5 * DAY; await one.count({ remove: true }); assert.equal(one.shelf.has(`standing/${n12(1)}.age`), true);
  w.now += 60 * DAY; const r = await w.count({ remove: true }); assert.equal(of().length, 15); assert.match(r.alarm.join(), /The newest hour's list is \d+ hours old/);
});
test("the second machine was off for days: more is due than a day's work, and a person's yes for just those names removes them", async () => {
  const w = world(18); for (let n = 19; n <= 23; n++) { w.now += DAY; w.night(n, T0 + (n - 1) * DAY); w.hour(T0 + (n - 1) * DAY + 1800_000); }
  const r = await w.count({ remove: true }); assert.deepEqual(r.removed, []); assert.equal(r.held.length, 2); assert.equal(r.alarm.filter((a) => /the yes for just these is [0-9a-f]{64}\./.test(a)).length, 2);
  assert.deepEqual((await w.count({ remove: true, yes: ["0".repeat(64)] })).removed, []); assert.deepEqual((await w.count({ yes: r.held.map((h) => h.yes) })).removed, [], "it isn't told to remove");
  const s = await w.count({ remove: true, yes: r.held.map((h) => h.yes) }); assert.deepEqual(s.removed, r.held.flatMap((h) => h.names)); assert.deepEqual([s.held, s.alarm], [[], []]); assert.equal(nights(w)[0], 9);
  w.now += DAY; w.night(24, w.now - 3600_000); w.hour(w.now - 1800_000); assert.deepEqual((await w.count({ remove: true })).alarm, []); assert.equal(nights(w)[0], 10);
});
test("a yes given some hours later is for what the person saw; what came due since waits for the next day", async () => {
  // (a list each hour)
  const w = world(1); for (let h = 1; h < 24 * 22; h++) { w.hour(T0 + h * 3600_000); if (h % 24 === 0) w.night(1 + h / 24, T0 + h * 3600_000); } w.now = T0 + (24 * 22 - 0.5) * 3600_000;
  const r = await w.count({ remove: true }); assert.deepEqual(r.held.map((h) => h.names.length > 100 || h.names.length % 4 === 0), [true, true]); const yes = r.held.map((h) => h.yes), seen = r.held.flatMap((h) => h.names);
  for (let i = 0; i < 9; i++) { w.now += 3600_000; w.hour(w.now - 1800_000); } w.night(23, w.now - 60_000);
  const s = await w.count({ remove: true, yes }); assert.deepEqual(s.removed, seen); assert.deepEqual([s.held, s.alarm], [[], []]);
  for (let i = 0; i < 15; i++) { w.now += 3600_000; w.hour(w.now - 1800_000); } const t = await w.count({ remove: true }); assert.ok(t.removed.length >= 9); assert.deepEqual([t.held, t.alarm], [[], []]);
});
test("a removal whose answer was lost is one that was done", async () => {
  const w = world(18), { remove } = w.records; w.records.remove = async (n) => { if (!w.shelf.has(n)) throw new Error("no such name"); await remove(n); throw new Error("the answer was lost"); };
  const r = await w.count({ remove: true }); assert.equal(r.alarm.length, 0); assert.ok(r.removed.length > 3); w.records.remove = remove; assert.deepEqual((await w.count()).alarm, []);
});
test("one that can't be removed is said, and so is all else that was found; one that can't be read as well; a blip costs nothing", async () => {
  const w = world(18), { remove, get } = w.records; w.files.delete(`v/${V}/data/bb/${id}`); w.records.remove = async (n) => { if (n.startsWith("night/")) throw new Error("no"); return remove(n); };
  for (let i = 0; i < 2; i++) { const r = await w.count({ remove: true }); assert.match(r.alarm.join(), /Missing in the copy, 1: .*list\.age is old and couldn't be removed/); assert.equal(r.removed.some((n) => n.startsWith("standing/")), i === 0); }
  let n = 0; w.records.remove = async (x) => { if (n++ % 3 < 2) throw new Error("503"); return remove(x); }; w.records.get = async (x) => { if (n++ % 3 < 2) throw new Error("503"); return get(x); }; const s = await w.count({ remove: true }); assert.equal(s.alarm.length, 1); assert.equal(nights(w)[0], 4);
  w.records.get = async (x) => { if (x.endsWith("part-000001.age")) throw new Error("500"); return get(x); }; const t = await w.count({ remove: true }); assert.match(t.alarm.join(), /part-000001\.age is listed and can't be read/);
});
test("an older night that lost a file it had: said each day; what was removed here isn't", async () => {
  const w = world(4); w.shelf.delete(`night/${n12(3)}/part-000001.age`); w.notes = { [`night/${n12(3)}/part-000001.age`]: "x" }; for (let i = 0; i < 2; i++) assert.deepEqual((await w.count()).alarm, [`night/${n12(3)}/part-000001.age was there and is missing.`]);
});
test("lists of one folder go when they are old and three nights came after them, their list first; none while the nightly run stands still, and not many at once", async () => {
  const world2 = (days, ats) => { const w = world(days); ats.forEach((at, i) => { for (const f of ["files", "list.age"]) w.shelf.set(`folder/${n12(i + 1)}/${f}`, { b: Buffer.from(f), at }); }); return w; }, left = (w) => [...new Set([...w.shelf.keys()].filter((n) => n.startsWith("folder/")).map((n) => Number(n.split("/")[1])))];
  const w = world2(20, [T0 + DAY, T0 + 10 * DAY]), gone = []; const rm = w.records.remove; w.records.remove = async (n) => { gone.push(n); return rm(n); };
  assert.deepEqual((await w.count()).removed, []); const r = await w.count({ remove: true }); assert.deepEqual(gone.filter((n) => n.startsWith("folder/")), [`folder/${n12(1)}/list.age`, `folder/${n12(1)}/files`]); assert.deepEqual(left(w), [2]); assert.ok(!/one folder/.test(r.alarm.join()));
  const late = world2(20, [T0 + DAY]); late.now += 3 * DAY; await late.count({ remove: true }); assert.deepEqual(left(late), [1]);
  // (only two nights since: the copy may not have the folder any other way)
  const few = world2(20, [T0 + DAY]); for (const k of [...few.shelf.keys()]) { const n = Number(/^night\/(\d+)/.exec(k)?.[1] ?? 0); if (n > 2 && n < 19) few.shelf.delete(k); } for (const n of [1, 2]) for (const f of ["files-000001", "keys", "part-000001.age", "list.age"]) few.shelf.delete(`night/${n12(n)}/${f}`);
  await few.count({ remove: true }); assert.deepEqual(left(few), [1]);
  const many = world2(20, Array.from({ length: 31 }, () => T0 + DAY)), h = await many.count({ remove: true }); assert.equal(left(many).length, 31); assert.match(h.alarm.join(), /31 old lists of one folder are due at once/); await many.count({ remove: true, yes: [h.held.find((x) => x.names[0].startsWith("folder/")).yes] }); assert.deepEqual(left(many), []);
});
