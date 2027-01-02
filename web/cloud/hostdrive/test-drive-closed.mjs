// A folder that was closed (host/src/drive/closed.ts) in one that's saved: what's gone with it leaves the copy of the folder around it after a
// day, without a question, but only what the closed folder's own copy has; all else that's gone is asked about as ever (save.ts, "apart").
//   bun web/cloud/hostdrive/test-drive-closed.mjs
// ci: checks.1 order=61 runner=bun
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workshop } from "./drive-kit.mjs";
import { listOf } from "../../../host/src/drive/save.ts";
import { check } from "../../../host/test/kit.mjs";

const { ok, done } = check("drive-closed");
const root = mkdtempSync(join(tmpdir(), "sbclosed-"));
const { store, put, saveIn, copyOf } = await workshop(root);
// (the day that it waits is six hours here: one look)
const HOUR = 3600_000, DAY = 6 * HOUR, id = () => randomBytes(4).toString("hex");

/** a folder saved twice, so that when each of its files last changed is known; with a clock of its own, and what the host is told */
async function made(l) {
  const v = await store.volume(), D = join(root, `in-${id()}`), x = { t: Date.now(), away: undefined, D }; mkdirSync(D);
  x.put = (list) => { for (const [f, n] of list) put(D, f, randomBytes(n)); };
  x.gone = (f) => rmSync(join(D, f), { recursive: true });
  /** a save, `h` hours after the last; and a day later */
  x.save = async (h = 0, o = {}) => { x.t += h * HOUR; const r = await saveIn(v, D, { state: `${D}-state`, away: DAY, now: () => x.t, told: (a) => { x.away = a; }, ...o }); if (r.error) throw r.error; };
  x.day = (o) => x.save(6, o);
  x.all = async () => Object.keys((await copyOf(v)).files).sort();
  x.names = async () => (await x.all()).join(); x.big = async () => (await x.all()).filter((f) => f.startsWith("big")).join();
  /** `big` is stored whole as it is now: what the host then hands a save of the folder around it, with the list of what that copy has */
  x.closed = async (o = {}) => { const state = join(root, `closed-${id()}`), r = await saveIn(await store.volume(), join(D, "big"), { state, whole: { leave: [] } }); if (r.error) throw r.error; return { apart: [{ path: "big", at: Date.now() + 1000, has: listOf(state), ...o }] }; };
  x.put(l); await x.save(); await Bun.sleep(30); await x.save();
  return x;
}
const big = Array.from({ length: 20 }, (_, i) => [`big/deep/f${i}.bin`, 60_000]), few = [["notes/a.txt", 10], ["notes/b.txt", 11], ["notes/c.txt", 12], ["one.txt", 13]], more = big.map(([f, n]) => [f.replace("big/", "more/"), n]);
const names = (...l) => l.flat().map(([f]) => f).sort().join(), all = names(big, few), rest = names(few), TEXT = [["big", 90]];

// (each case has folders and a copy of its own)
await Promise.all([
  async () => {
    const x = await made([...big, ...few]), o = await x.closed(); x.gone("big"); x.put(TEXT); await x.save(0, o); const first = await x.names(); await x.day(o); await x.save(0, o);
    ok(first === all && !x.away && (await x.names()) === `big,${rest}`, "a folder in it was closed, and a text lies at its place: its files stay a day in the copy all the same, then they go, and nobody is asked", [first === all, x.away, await x.names()]);
  },
  async () => {
    const x = await made([...big, ...few]), o = await x.closed(); x.gone("big"); await x.save(0, o); const now = await x.names(), waits = x.away?.waits?.files; await x.day(o);
    ok(now === all && waits === 20 && !x.away && (await x.names()) === rest, "…the same with nothing at its place", [now === all, waits, x.away, await x.names()]);
  },
  async () => {
    const x = await made([...big, ...more, ...few]), o = await x.closed(); x.gone("big"); x.gone("more"); await x.save(0, o); await x.day(o);
    ok(x.away?.asks?.files === 20 && x.away.asks.folders.map((f) => f.path).join() === "more" && (await x.names()) === names(more, few), "…one deleted beside it is asked about, and that one alone", x.away);
  },
  async () => {
    const x = await made([...big, ...few]), o = await x.closed(); x.gone("big"); await x.save(); await x.day(); const n = x.away?.n; await x.day(o); await x.day(o);
    ok(n > 0 && x.away?.n === n && x.away.asks.files === 20 && (await x.names()) === all, "…what was asked about before that waits for its answer", x.away);
  },
  ...[false, true].map((text) => async () => {
    const x = await made([...big, ...few]), lost = big.slice(0, 15).map(([f]) => f); for (const f of lost) x.gone(f); await x.save();
    const o = await x.closed(); await x.save(3); x.gone("big"); if (text) x.put(TEXT); await x.save(1, o); await x.day(o); await x.day(o);
    ok(x.away?.asks?.files === 15 && (await x.big()) === lost.sort().join(), `what was lost some hours before it was closed is in no copy but this one: it's asked about, and the rest goes${text ? " (with the text at its place)" : ""}`, [x.away, await x.big()]);
  }),
  async () => {
    const x = await made([...big, ...few]), o = await x.closed({ at: Date.now() }), newer = Array.from({ length: 20 }, (_, i) => [`big/new/n${i}`, 60_000]); await Bun.sleep(30);
    x.put([...newer, ["big/deep/f0.bin", 61_000]]); await x.save(); x.gone("big"); await x.save(0, o); await x.day(o);
    ok((await x.big()) === names(newer, [["big/deep/f0.bin"]]) && x.away?.asks?.files === 21, "…and so is what was written there after it was closed", [x.away, await x.big()]);
  },
  async () => { // (as large and as old as before, by a program that sets the time back)
    const x = await made([...big, ...few]), o = await x.closed({ at: Date.now() + 60_000 }), f = join(x.D, "big/deep/f3.bin"), was = statSync(f); await Bun.sleep(30); writeFileSync(f, randomBytes(60_000)); utimesSync(f, was.atimeMs / 1000, was.mtimeMs / 1000); await Bun.sleep(30); await x.save();
    x.gone("big"); for (const [f] of few.slice(0, 3)) x.gone(f); await x.save(0, o); await x.day(o);
    ok(x.away?.asks?.files === 4 && (await x.big()) === "big/deep/f3.bin", "one of the same size and time that was changed since the closed copy was made isn't in it", [x.away, await x.big()]);
  },
  ...[["one whose copy no browser can open", { hold: true }], ["one whose list isn't there", { has: join(root, "none.sqlite") }]].map(([what, w]) => async () => {
    const x = await made([...big, ...few]), o = await x.closed(w); x.gone("big"); x.put(TEXT); await x.save(0, o); const first = await x.names(); await x.day(o);
    ok(first === all && (await x.names()) === all && x.away?.asks?.files === 20, `${what}: the text at its place takes nothing out, and all of it is asked about`, [first === all, x.away]);
  }),
  async () => {
    const x = await made([...big, ...few]), o = { apart: [{ path: "big", at: Date.now() + 1000, cleaned: ["deep"] }] }; x.gone("big"); await x.save(0, o); await x.day(o);
    ok(!x.away && (await x.names()) === rest, "what the person said isn't stored of it goes too", x.away);
  },
  async () => {
    const x = await made([...big, ...few]), o = await x.closed(); x.gone("big"); x.put([["big", 117]]); await x.save(0, o); const first = await x.names(); await x.day(o); await x.save(0, o);
    ok(first === all && !x.away && (await x.names()) === `big,${rest}`, "somebody wrote in the text at its place: its files stay their day all the same", [first === all, x.away, await x.names()]);
  },
  ...[false, true].map((text) => async () => {
    const x = await made([...big, ...few]), o = await x.closed(), no = { unsure: true }; x.gone("big"); x.gone("one.txt"); if (text) x.put(TEXT); await x.save(0, no); await x.day(no); await x.day(no); const now = await x.names(), away = x.away;
    await x.save(0, o); await x.day(o); await x.save(0, o);
    ok(now === all && !away?.asks && (await x.names()) === (text ? `big,${names(few.slice(0, 3))}` : names(few.slice(0, 3))), `it can't be told which were closed: nothing leaves the copy and nobody is asked, till it can be${text ? " (with the text at its place)" : ""}`, [now === all, away, await x.names()]);
  }),
].map((f) => f()));
done();
