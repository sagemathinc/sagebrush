// Files deleted by hand from a host's saved folder (host/src/drive/save.ts, "stillIn"; host/docs/drive.md, "Deleted by
// hand"), against the real store and the page's own core: they stay in the copy for a day of looking; then a few go, and
// much is asked about and stays till the person has said so. The host's part of it is in test-drive-host.mjs.
//   bun web/cloud/hostdrive/test-drive-gone.mjs
// ci: checks.1 order=60 runner=bun
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workshop } from "./drive-kit.mjs";
import { restore } from "../../../host/src/drive/restore.ts";
import { check } from "../../../host/test/kit.mjs";

const { ok, done } = check("drive-gone");
const root = mkdtempSync(join(tmpdir(), "sbgone-"));
const { store, core, put, saveIn, copyOf, volumeStore, PASS } = await workshop(root);

// ---- files deleted by hand: they stay in the copy until it's sure, and much of it until the person has said so
{
  const HOUR = 3600_000, DAY = 24 * HOUR;
  /** a folder saved, with a clock of its own and what the host is told */
  const made = async (l) => {
    const v = await store.volume(), D = join(root, `away-${randomBytes(4).toString("hex")}`), state = `${D}-state`, x = { t: Date.now(), away: undefined, D, v, state };
    mkdirSync(D);
    x.put = (list) => { for (const [f, n] of list) put(D, f, randomBytes(n)); };
    /** a save, `h` hours after the last */
    x.save = async (h = 0, o = {}) => { x.t += h * HOUR; const r = await saveIn(v, D, { state, away: DAY, now: () => x.t, told: (a) => { x.away = a; }, ...o }); if (r.error && !o.fails) throw r.error; return r; };
    /** a day goes by with a look every six hours */
    x.day = async () => { for (let i = 0; i < 4; i++) await x.save(6); };
    x.names = async () => Object.keys((await copyOf(v)).files).sort().join();
    x.gone = (f) => rmSync(join(D, f), { recursive: true });
    x.dir = (f) => mkdirSync(join(D, f), { recursive: true });
    x.put(l); await x.save();
    return x;
  };
  const big = Array.from({ length: 20 }, (_, i) => [`big/deep/f${i}.bin`, 60_000]), few = [["notes/a.txt", 10], ["notes/b.txt", 11], ["notes/c.txt", 12], ["one.txt", 13]], all = [...big, ...few].map(([f]) => f).sort().join(), rest = few.map(([f]) => f).sort().join();

  const a = await made([...big, ...few]);
  a.gone("big"); await a.save();
  ok((await a.names()) === all && a.away?.waits?.files === 20 && !a.away?.asks, "a big subfolder deleted: at first it's all still in the copy, and nobody is asked", a.away);
  await a.save(6); await a.save(6); await a.save(6); await a.save(5);
  ok(!a.away?.asks && (await a.names()) === all, "…for a day", a.away);
  await a.save(1);
  ok(a.away?.asks?.files === 20 && a.away?.asks?.bytes === 1_200_000 && a.away?.asks?.folders?.[0].path === "big" && a.away?.n > 0 && !a.away?.waits && (await a.names()) === all, "after a day it's asked about, and is in the copy still", a.away);
  const n = a.away?.n;
  await a.day(); await a.day();
  ok(a.away?.n === n && (await a.names()) === all, "no answer: it stays, and it's one question", a.away);
  await a.save(0, { answer: { keep: true, n } });
  ok(!a.away?.asks && a.away?.kept?.files === 20 && (await a.names()) === all, "kept in the copy, by the person's word", a.away);
  a.put([["new.txt", 9]]); await a.day(); await a.day();
  ok(a.away?.kept?.files === 20 && !a.away?.asks && (await a.names()).split(",").length === 25, "…for good, also when saving goes on", a.away);
  a.gone("notes"); a.gone("one.txt"); a.gone("new.txt");
  ok((await a.save(1, { fails: true })).error?.code === "empty", "all the rest deleted: that still stops the save");
  for (const f of ["big", "notes"]) a.dir(f);
  a.put([["one.txt", 13], [big[0][0], 60_000]]); await a.save(1);
  ok(a.away?.kept?.files === 19 && a.away?.waits?.files === 4, "one of the kept is there again: it's saved as any other", a.away);
  await a.save(0, { answer: { keep: false, kept: true } });
  ok(!a.away?.kept && (await a.names()).split(",").filter((f) => f.startsWith("big/")).length === 1, "what was kept goes when the person says so", a.away);

  const b = await made([...big, ...few]);
  b.gone("big"); await b.save(); await b.day();
  const nb = b.away?.n;
  b.gone("notes/a.txt"); await b.save(0, { answer: { keep: false, n: nb } });
  ok((await b.names()) === rest && b.away?.waits?.files === 1, "taken out of the copy by the person's word: only what they were asked about, not what went since", [b.away, await b.names()]);
  await b.day();
  ok(!b.away && (await b.names()) === "notes/b.txt,notes/c.txt,one.txt", "a file or two: a day later they go, and nobody is asked", [b.away, await b.names()]);

  const c = await made([...big, ...few]);
  c.gone("big"); c.dir("big"); await c.save(); await c.save(6);
  c.put(big); await c.save(17); await c.day();
  ok(!c.away && (await c.names()) === all, "a disk that wasn't connected is back the next day: nothing was asked, and nothing is missing", c.away);

  const d = await made([...big, ...few]);
  d.gone("big"); d.gone("notes"); await d.save(); await d.day();
  ok(d.away?.asks?.files === 23 && d.away?.asks?.folders?.map((f) => `${f.path}:${f.files}`).join() === "big:20,notes:3" && (await d.names()) === all, "all but one file deleted: asked about", d.away);

  const e = await made([...big, ...few]);
  renameSync(join(e.D, "big"), join(e.D, "other")); await e.save();
  ok(!e.away && (await e.names()) === all.replaceAll("big/", "other/").split(",").sort().join(), "a folder moved inside the folder: in the copy as it is now, at once", [e.away, await e.names()]);
  renameSync(join(e.D, "other"), `${e.D}-elsewhere`); await e.save(); await e.day();
  ok(e.away?.asks?.files === 20, "moved to somewhere else on the disk: asked about", e.away);

  const f = await made([...big, ...few]);
  f.gone("big"); await f.save(); f.put(big.slice(0, 9)); await f.save(8); f.put(big); await f.save(8); await f.day();
  ok(!f.away && (await f.names()) === all, "a program that deletes a big folder and makes it again within the day: nobody is asked", f.away);

  const g = await made([...big, ...few]);
  g.gone("notes/a.txt"); await g.save(); await g.save(72);
  ok(g.away?.waits?.files === 1 && (await g.names()) === all, "the host was off for three days: that isn't a day of looking", g.away);
  await g.save(-240); await g.save(6); await g.save(6);
  ok(g.away?.waits?.files === 1 && (await g.names()) === all, "the clock set back: no day goes by for that", g.away);
  await g.save(6);
  ok(!g.away && !(await g.names()).includes("notes/a.txt"), "…and it's over in its time all the same", g.away);

  const h = await made([...big, ...few]);
  for (let i = 0; i < 20; i += 5) { for (const [p] of big.slice(i, i + 5)) h.gone(p); await h.save(5); }
  await h.save(6); await h.save(6);
  ok(h.away?.asks?.files === 20 && (await h.names()) === all, "deleted a few at a time, over a day: taken together, and asked about", h.away);

  // (what's left out by now is there still: it goes at once. And a list that was lost asks later, never less)
  const i = await made([...big, ...few]);
  await i.save(0, { rules: { skip: ["big"] } });
  ok(!i.away && (await i.names()) === rest, "a folder the person leaves out from now on: it goes at once", i.away);
  const j = await made([...big, ...few]);
  j.gone("big"); await j.save(); await j.day();
  await j.save(0, { answer: { keep: true, n: j.away?.n } });
  for (const x of readdirSync(j.state).filter((x) => x.startsWith("saved.sqlite"))) rmSync(join(j.state, x));
  await j.save(1);
  ok(j.away?.waits?.files === 20 && (await j.names()) === all, "the host's own list lost: what was kept is waited for anew, and is in the copy", j.away);
  const k = await made([...big, ...few]);
  renameSync(join(k.D, "big"), `${k.D}-disk`); symlinkSync(`${k.D}-disk`, join(k.D, "big")); await k.save(); await k.day();
  ok(k.away?.asks?.files === 20 && (await k.names()) === all, "a folder moved to another disk, with a link in its place: asked about, as nothing is saved through a link", k.away);

  // a disk that's connected again between the walk and the look at what's gone (the clock is read between the two)
  const l = await made([...big, ...few]), disk = `${l.D}-disk`, off = () => renameSync(join(l.D, "big"), disk), on = () => renameSync(disk, join(l.D, "big"));
  /** (the clock is read once before the walk, too) */
  const between = () => { let n = 0; return () => { if (++n > 1 && !readdirSync(l.D).includes("big")) on(); return l.t; }; };
  off();
  let r = await l.save(0, { now: between() });
  ok((await l.names()) === all && r.again === true, "a disk connected while the save runs: all of it is still in the copy, and it looks again", [l.away, r.again]);
  off(); await l.save(1);
  ok(l.away?.waits?.files === 20 && (await l.names()) === all, "…and away again before that: it waits its day", l.away);
  await l.day();
  const nl = l.away?.n;
  r = await l.save(0, { answer: { keep: false, n: nl }, now: between() });
  ok(nl > 0 && (await l.names()) === all && r.again === true, "…and back in the very save that would take it out of the copy: it stays", [nl, l.away]);
  await l.save(1);
  ok(!l.away && (await l.names()) === all, "…and then nothing is asked", l.away);

  // "Save it empty" is said of what's gone then
  const m = await made([...big, ...few]), none = { mayAdd: () => ({ bytes: 0, whose: "account" }) };
  m.gone("big"); m.put([["new.bin", 5000]]);
  // (one gone is of the new one's size: it can't go while that one waits)
  m.put([["same.bin", 5000]]);
  await m.save(0);
  m.gone("same.bin"); m.put([["more.bin", 5000]]);
  ok((await m.save(0, { ...none, goes: true, fails: true })).error?.code === "QuotaExceeded" && (await m.names()).includes("same.bin") && !(await m.names()).includes("big/"), "what's gone goes at once, by the person's word, also with no room for what's new", [m.away, await m.names()]);
  m.gone("notes");
  await m.save(1, { ...none, fails: true });
  ok((await m.names()).includes("notes/a.txt") && m.away?.waits?.files === 3, "…and what's gone after that waits its day", [m.away, await m.names()]);
  await m.save(1);
  ok(!(await m.names()).includes("same.bin") && (await m.names()).includes("notes/a.txt"), "…while what it was said of goes as soon as it can", [m.away, await m.names()]);

  const p = await made([...big, ...few]);
  p.gone("big"); await p.save(); await p.day(); await p.save(0, { answer: { keep: true, n: p.away?.n } });
  p.gone("notes"); p.gone("one.txt");
  await p.save(1, { emptied: true, goes: true });
  ok(p.away?.kept?.files === 20 && !p.away?.waits && (await p.names()) === big.map(([f]) => f).sort().join(), "saved empty by the person's word: what they chose to keep only in Cloud is still there", [p.away, await p.names()]);
  p.put([["one.txt", 13]]); p.dir("big"); await p.save(1, { rules: { skip: ["big"] } });
  ok(p.away?.kept?.files === 20, "…also when that folder is there again, and left out", p.away);

  // the list lost: the host still knows that something was asked about or kept
  const q = await made([...big, ...few]);
  q.gone("notes/a.txt"); await q.save();
  for (const x of readdirSync(q.state).filter((x) => x.startsWith("saved.sqlite"))) rmSync(join(q.state, x));
  await q.save(1, { asked: true });
  ok(q.away?.asks?.files === 1 && (await q.names()) === all, "the list lost, and the host knows of files that were kept: one that's gone is asked about", q.away);
  await q.day(); await q.day();
  ok(q.away?.asks?.files === 1 && (await q.names()) === all, "…and doesn't go by itself", q.away);
  // ---- with the folders that have nothing in them (test-drive.mjs)
  /** the copy's folders with nothing in them, and what HEAD says of itself */
  const bare = async (x) => { const c = await copyOf(x.v), out = [], dirs = [""]; while (dirs.length) { const d = dirs.pop(), l = await c.repo.list(c.snap, d, c.fetch); if (d && !l.length) out.push(d); for (const n of l) if (n.type === "dir") dirs.push(d ? `${d}/${n.name}` : n.name); } return `${out.sort().join()} ${c.head.empty} ${c.head.unfinished ?? "-"}`; };
  const s1 = await made([...few, ["solo/deep/x.txt", 21]]);
  s1.dir("bare"); await s1.save();
  ok((await bare(s1)) === "bare 1 -", "a folder with nothing in it is in the copy, and HEAD says that all is", await bare(s1));
  s1.gone("solo/deep/x.txt"); await s1.save();
  ok((await s1.names()).includes("solo/deep/x.txt") && (await bare(s1)) === "bare 1 -" && s1.away?.waits?.files === 1, "a folder whose only file was deleted: the file stays its day, and the folder isn't one with nothing in it yet", [s1.away, await bare(s1)]);
  await s1.day();
  ok(!s1.away && !(await s1.names()).includes("solo") && (await bare(s1)) === "bare,solo/deep 1 -", "…and when the file goes, the folder stays in the copy, with nothing in it", [s1.away, await bare(s1)]);
  const B1 = `${s1.D}-back`, r1 = await restore({ folder: B1, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(s1.v, "ro"), core });
  ok(r1.files === few.length && !r1.bare && !r1.unfinished && statSync(join(B1, "solo/deep")).isDirectory() && readdirSync(join(B1, "solo/deep")).length === 0 && statSync(join(B1, "bare")).isDirectory(), "…and putting the copy back makes it", r1);
  s1.gone("solo"); await s1.save();
  ok((await bare(s1)) === "bare 1 -", "…till it's gone too", await bare(s1));

  // (no room: what goes all the same is saved, and the copy doesn't say that all is in it)
  const s2 = await made([...few, ["old.bin", 777]]);
  s2.gone("old.bin"); s2.put([["new.bin", 5000]]); s2.dir("later");
  const e2 = (await s2.save(0, { mayAdd: () => ({ bytes: 0, whose: "account" }), goes: true, fails: true })).error?.code;
  ok(e2 === "QuotaExceeded" && !(await s2.names()).includes("old.bin") && (await bare(s2)) === " 0 1", "no room for what's new: what's gone goes, and the copy says that it isn't whole", [e2, await bare(s2)]);
  await s2.save(1);
  ok((await s2.names()).includes("new.bin") && (await bare(s2)) === "later 1 -", "…and once there's room, that it is", await bare(s2));

  // (a file that's gone as it's to be read: the folder is looked at once more in the same save, and the word was said before that)
  const s3 = await made([...big, ...few]);
  s3.gone("big"); s3.put([["brief.bin", 4000]]);
  let clock = 0;
  await s3.save(0, { goes: true, now: () => { if (++clock === 2) { s3.gone("brief.bin"); s3.gone("notes/a.txt"); } return s3.t; } });
  ok((await s3.names()) === rest && s3.away?.waits?.files === 1 && (await bare(s3)) === " 1 -", "\"Save it empty\" and a second look: what went between the two waits its day", [s3.away, await s3.names(), await bare(s3)]);
}

done();
