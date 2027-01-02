// Files of a host's saved folder that were written once and are empty now (host/docs/drive.md, "Became empty"): what was in them stays in
// the copy as deleted files do, the page says so, and a copy that's put back puts it beside the empty file.
//   bun web/cloud/hostdrive/test-drive-empty.mjs
// ci: checks.1 order=60 runner=bun
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { restore } from "../../../host/src/drive/restore.ts";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-empty");
const root = mkdtempSync(join(tmpdir(), "sbempty-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const { store, core, put, saveIn, copyOf, volumeStore, PASS } = await workshop(root), HOUR = 3600_000, DAY = 24 * HOUR;
let nth = 0;
/** a folder saved, with a clock of its own and what the host is told */
const made = async (l) => {
  const v = await store.volume(), D = join(root, `d${++nth}`), state = `${D}-state`, was = new Map(l), x = { D, t: Date.now(), away: undefined, was };
  x.save = async (h = 0, o = {}) => { x.t += h * HOUR; const r = await saveIn(v, D, { state, away: DAY, now: () => x.t, told: (a) => { x.away = a; }, ...o }); if (r.error) throw r.error; return r; };
  x.day = async () => { for (let i = 0; i < 4; i++) await x.save(6); };
  x.zero = (...fs) => { for (const f of fs) writeFileSync(join(D, f), ""); };
  /** what the copy has of each: "was" (as it was saved first), "empty", or something else */
  x.has = async () => { const { files } = await copyOf(v), out = {}; for (const [f, b] of was) out[f] = !(f in files) ? "gone" : !files[f].length ? "empty" : files[f].equals(Buffer.from(b)) ? "was" : "other"; return Object.values(out).join(); };
  x.v = v;
  x.back = async (to) => restore({ folder: to, password: PASS, never: [], homes: [], generation: 1 }, { store: await volumeStore(v, "ro"), core });
  for (const [f, b] of l) put(D, f, b);
  await x.save(); return x;
};
const copyOfE = async (e) => (await copyOf(e.v)).files["fresh.txt"]?.length;
const text = (n) => new Uint8Array(Buffer.from(randomBytes(n).toString("hex").slice(0, n))), small = (n) => Array.from({ length: n }, (_, i) => [`s/f${i}.txt`, text(50 + i)]);

{ // ---- a few: a day, then they're saved empty
  const a = await made([...small(8), ["a.txt", text(9)]]);
  a.zero("a.txt"); await a.save();
  ok((await a.has()) === "was,was,was,was,was,was,was,was,was" && a.away?.waits?.files === 1 && a.away.waits.empty === 1 && a.away.waits.bytes === 9, "one file empty now: what was in it is in the copy still", [await a.has(), a.away]);
  await a.day(); await a.save(1);
  ok((await a.has()).endsWith(",empty") && !a.away, "…and a day later the copy has it empty, and nobody is asked", [await a.has(), a.away]);
  const r = await a.save(); ok(r.steps === 0, "…once", r.steps);

  // (written again before the day is over: a file like any other)
  a.zero("s/f0.txt"); await a.save(); put(a.D, "s/f0.txt", "new"); await a.save(1);
  ok((await a.has()).startsWith("other,was") && !a.away, "written again meanwhile: saved as it is now, and nothing waits", [await a.has(), a.away]);
  // (then deleted: its day goes on)
  a.zero("s/f1.txt"); await a.save(); await a.save(6); await a.save(6); rmSync(join(a.D, "s/f1.txt")); await a.save(6);
  ok((await a.has()).startsWith("other,was") && a.away?.waits?.files === 1 && !a.away.waits.empty, "empty, then deleted: still the same day", [await a.has(), a.away]);
  await a.save(6); await a.save(1); ok((await a.has()).startsWith("other,gone"), "…and it goes at its end", await a.has());
}
{ // ---- emptied while a save runs, after the folder was looked at
  const e = await made([...small(8), ["a.txt", text(9)], ["old.txt", text(20)]]), race = (...fs) => { let n = 0; return { mayAdd: () => { if (!n++) e.zero(...fs); return undefined; } }; };
  put(e.D, "a.txt", "changed"); let r = await e.save(1, race("a.txt"));
  ok((await e.has()).endsWith("was,was") && r.again, "emptied between the look and the reading: what was in it stays, and it's looked at again", [await e.has(), r.again]);
  await e.save(); ok(e.away?.waits?.files === 1 && e.away.waits.empty === 1, "…and then it has its day", e.away);
  put(e.D, "a.txt", "there again"); renameSync(join(e.D, "old.txt"), join(e.D, "new.txt")); await e.save(1, race("new.txt"));
  ok((await e.has()) === [...Array(8).fill("was"), "other", "was"].join(), "renamed, and emptied then: the copy has it under its old name", await e.has());
  put(e.D, "fresh.txt", "x"); await e.save(1, race("fresh.txt")); ok((await copyOfE(e)) === 0, "one that was never saved is saved empty");
}
{ // ---- much: asked about; kept, or saved empty, by the person's word
  const l = small(6), names = l.map(([f]) => f), all = (x) => Array(6).fill(x).join();
  const b = await made(l);
  b.zero(...names); await b.save(); ok((await b.has()) === all("was"), "all of them empty at once: the copy has what was in them");
  await b.day();
  ok(b.away?.asks?.files === 6 && b.away.asks.empty === 6 && b.away.asks.folders[0].path === "s" && (await b.has()) === all("was"), "after a day it's asked about, with how many are empty", b.away);
  await b.day(); ok((await b.has()) === all("was"), "no answer: it stays");
  await b.save(0, { answer: { keep: true, n: b.away.n } }); await b.day(); await b.day();
  ok(b.away?.kept?.files === 6 && b.away.kept.empty === 6 && !b.away.asks && (await b.has()) === all("was"), "kept in Cloud by the person's word", b.away);
  put(b.D, "new.txt", "new"); await b.save(1); ok(b.away?.kept?.files === 6 && Object.keys((await b.has()).split(",")).length === 6 && (await b.has()) === all("was"), "…also when something else is saved", b.away);
  await b.save(0, { answer: { keep: false, kept: true } }); ok((await b.has()) === all("empty") && !b.away, "…until the person says otherwise", [await b.has(), b.away]);
  const c = await made(l); c.zero(...names.slice(0, 5)); rmSync(join(c.D, names[5])); await c.save(); await c.day();
  ok(c.away?.asks?.files === 6 && c.away.asks.empty === 5, "deleted and empty ones: one question", c.away);
  await c.save(0, { answer: { keep: false, n: c.away.n } }); ok((await c.has()) === "empty,empty,empty,empty,empty,gone" && !c.away, "not kept: saved as they are now", [await c.has(), c.away]);
}
{ // ---- what isn't a loss
  const d = await made([["log", text(400)], ["log.1", text(300)], ["was-empty", new Uint8Array(0)]]);
  renameSync(join(d.D, "log"), join(d.D, "log.1")); d.zero("log"); await d.save();
  ok((await d.has()) === "empty,other,empty" && !d.away, "renamed, and a new empty one in its place: at once, as what was in it has another name", [await d.has(), d.away]);
}
{ // ---- put back: beside the empty file, never in its place
  const e = await made([["x/film.txt", text(90)], ["x/plain", text(80)], [".hidden", text(70)], ["full.txt", text(60)]]), get = (f) => { try { return readFileSync(join(e.D, f), "utf8"); } catch { return null; } }, was = (f) => new TextDecoder().decode(e.was.get(f));
  e.zero("x/film.txt", "x/plain", ".hidden"); await e.save();
  let r = await e.back(e.D);
  ok(r.files === 3 && r.beside === 3 && r.had === 1 && !r.kept && get("x/film.txt") === "" && get("x/plain") === "", "the empty files are as they were", r);
  ok(get("x/film (from Cloud).txt") === was("x/film.txt") && get("x/plain (from Cloud)") === was("x/plain") && get(".hidden (from Cloud)") === was(".hidden"), "…and beside each is what the copy has of it", [readdirSync(e.D), readdirSync(join(e.D, "x"))]);
  r = await e.back(e.D); ok(!r.files && r.had === 4 && r.beside === 3 && readdirSync(join(e.D, "x")).length === 4, "put back again: they're there already", r);
  put(e.D, "x/film (from Cloud).txt", "mine"); r = await e.back(e.D);
  ok(r.files === 1 && get("x/film (from Cloud).txt") === "mine" && get("x/film (from Cloud 2).txt") === was("x/film.txt"), "something else has that name by now: it stays, and the next name is taken", r);
  put(e.D, "full.txt", "other"); r = await e.back(e.D); ok(r.kept === 1 && r.names[0] === "full.txt" && get("full.txt") === "other", "a file with something else in it: left as it is, as before", r);
}

done();
