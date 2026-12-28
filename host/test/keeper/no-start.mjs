// A keeper that can't be started, for each reason there is: it's tried three times, each with its reason in the host's log;
// then the turn ends, the chat says what is wrong and what to do, the message is kept and Try again gives it once. The
// person's Stop works at every moment of that, and nothing is left. (Killed at each step: host-steps.mjs nostart, BREAK=1)
//   KEEPER=<sb-keeper> bun host/test/keeper/no-start.mjs [what...]
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endAll, nap, until, world } from "./host-kit.mjs";

const home = mkdtempSync(join(tmpdir(), "sbkn-")), { KEEPER } = process.env, only = process.argv.slice(2);
let bad = 0, rows = 0;
const ok = (c, what, x) => { rows++; if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 1500)}` : ""}`); };
/** Each reason: how it comes about, how it's put right, what the log says of it and what the chat says. */
const WHY = {
  "its file is gone": { on: (x) => renameSync(x.keeper, `${x.keeper}.gone`), off: (x) => renameSync(`${x.keeper}.gone`, x.keeper), log: /the keeper's program didn't start: ENOENT/, chat: /a file of this host is missing \(.*sb-keeper\)\. Restart the host, then try again\./ },
  "it may not be run": { on: (x) => chmodSync(x.keeper, 0o600), off: (x) => chmodSync(x.keeper, 0o700), log: /the keeper's program didn't start: EACCES/, chat: /this host isn't allowed to run .*sb-keeper\. Allow it to, then try again\./ },
  "it isn't a program": { on: (x) => { renameSync(x.keeper, `${x.keeper}.gone`); writeFileSync(x.keeper, "\0\0\0\0", { mode: 0o700 }); }, off: (x) => renameSync(`${x.keeper}.gone`, x.keeper), log: /the keeper's program didn't start: ENOEXEC/, chat: /this host can't run .*sb-keeper \(ENOEXEC\)\. Install the host again, then try again\./ },
  "it ends at once": { on: (x) => { renameSync(x.keeper, `${x.keeper}.gone`); writeFileSync(x.keeper, "#!/bin/sh\necho no such thing here >&2\nexit 4\n", { mode: 0o700 }); }, off: (x) => renameSync(`${x.keeper}.gone`, x.keeper), log: /the keeper's program didn't start: .*no such thing here/, chat: /no such thing here\. Try again; if it stays like this, restart the host\./ },
  "it never begins": { on: (x) => { renameSync(x.keeper, `${x.keeper}.gone`); writeFileSync(x.keeper, `#!/bin/sh\necho $$ >> '${x.keeper}.pids'\nexec sleep 60\n`, { mode: 0o700 }); }, off: (x) => renameSync(`${x.keeper}.gone`, x.keeper), log: /its keeper didn't begin in time/, chat: /it didn't begin in time\. Its computer may be very busy: try again in a little while\./, slow: true },
  "systemd-run fails": { on: (x) => writeFileSync(x.fault, ""), off: (x) => rmSync(x.fault, { force: true }), log: /systemd-run didn't start it \(without a unit of its own it would end with the host's service, so it isn't started that way\): Failed to connect to bus/, chat: /systemd on its computer didn't start it \(Failed to connect to bus.*\)\. Try again; if it stays like this, restart that computer\./ },
  "the disk is full": { on: (x) => x.w.do("noroom", { on: true }), off: (x) => x.w.do("noroom", { on: false }), log: /its folder can't be written: ENOSPC/, chat: /this host's disk is full\. Make some room on it, then try again\./ },
};
for (const [what, W] of Object.entries(WHY)) {
  if (only.length && !only.some((o) => what.includes(o))) continue;
  const at = join(home, what.replace(/\W/g, "_")), x = { keeper: `${at}.sb-keeper`, fault: `${at}.fault` };
  copyFileSync(KEEPER, x.keeper); chmodSync(x.keeper, 0o700);
  const w = (x.w = world(home, what.replace(/\W/g, "_"), x.keeper, { FAULT: x.fault }));
  await w.up();
  const chat = await w.do("create", {}), page = () => w.do("page", { chat }), over = async (n, ms = 60_000) => until(async () => { const p = await page(); return !p.running && p.events.filter((e) => e.params.event?.type === "turn_finished").length >= n && p; }, ms, `turn ${n}`);
  const tries = () => (w.log().match(/couldn't be started \(\d of 3\)/g) ?? []).length, clean = () => until(() => !w.left().some((f) => f !== "epoch"), 20_000, "nothing left").then(() => true, () => w.left());
  /** what was started as a keeper, and is there still */
  const hang = () => (existsSync(`${x.keeper}.pids`) ? readFileSync(`${x.keeper}.pids`, "utf8").trim().split("\n") : []).filter((p) => { try { process.kill(Number(p), 0); return true; } catch { return false; } });
  await W.on(x);
  const t0 = Date.now();
  await w.do("send", { chat, id: "m1", text: "hello one" });
  const p = await over(1), took = Date.now() - t0, evs = p.events.map((e) => e.params.event).filter(Boolean), said = evs.find((e) => e.type === "model_prep"), end = evs.at(-1);
  ok(said?.state === "failed" && said.program === "Claude Code" && W.chat.test(said.text) && said.text.startsWith("Couldn't start Claude Code: ") && end.type === "turn_finished" && end.outcome === "error", `${what}: the turn ends, and the chat says: ${said?.text}`, evs);
  const lines = w.log().split("\n").filter((l) => /couldn't be started/.test(l));
  ok(lines.length === 3 && lines.every((l, i) => W.log.test(l) && l.includes(`(${i + 1} of 3)`)), `${what}: three tries in ${(took / 1000).toFixed(1)} s, each with its reason in the host's log`, lines);
  ok((await clean()) === true && !w.asked().length, `${what}: nothing of it is left, and its agent was given nothing`, w.left());
  if (/never/.test(what)) ok(readFileSync(`${x.keeper}.pids`, "utf8").trim().split("\n").length === 3 && await until(() => !hang().length, 1000).catch(() => false), `${what}: none of the three that were started runs any more`, hang());
  // (a message sent now goes with the one that waits; Try again)
  await W.off(x);
  ok(await w.do("retry", { chat, turn: p.events.findLast((e) => e.params.event)?.params.turn_id }) === true, `${what}: put right, Try again takes it`);
  await over(2);
  ok(JSON.stringify(w.asked()) === JSON.stringify(["hello one"]), `${what}: its agent has the message, once`, w.asked());
  // Stop, at moments all over the tries; then it goes on at once
  await w.do("send", { chat, id: "m2", text: "exits 0" }).catch(() => {}); await over(3); await clean();
  const wrong = [], had = w.asked().length, moments = W.slow ? [0, 300, 5000] : [0, 5, 20, 60, 150, 400, 900, 1500, 2100, 2600, 4000, 6500];
  let n = 3;
  for (const ms of moments) {
    await W.on(x);
    await w.do("send", { chat, id: `s${ms}`, text: `stopped ${ms}` }); await nap(ms);
    const runs = (await page()).running, t = Date.now(); if (runs) await w.do("stop", { chat });
    const q = await over(++n, 5000).catch(() => null), last = q?.events.map((e) => e.params.event).filter(Boolean).at(-1), took = Date.now() - t;
    await W.off(x);
    const left = await clean(), gone = Date.now() - t;
    if (!await until(() => !hang().length, 500).catch(() => false)) wrong.push({ ms, hang: hang() });
    if (!q || runs && (last.outcome !== "interrupted" || last.ended?.by !== "person") || took > 1000 || left !== true || gone > 4000) wrong.push({ ms, runs, last, took, gone, left });
  }
  ok(!wrong.length && w.asked().length === had, `${what}: Stop at ${moments.length} moments of the tries ends it then, and nothing is left`, [wrong, w.asked().slice(had)]);
  await w.do("send", { chat, id: "m9", text: "hello again" }); await over(n + 1);
  ok(w.asked().slice(had).join("|") === "hello again" || w.asked().at(-1).endsWith("hello again"), `${what}: the next message runs`, w.asked().slice(had));
  await w.leave(); endAll(KEEPER, w.dir);
}
if (!only.length || only.includes("full")) {
  // the disk fills up after the first try, for whatever the host writes, and stays so for a while
  const keeper = join(home, "full.sb-keeper"); copyFileSync(KEEPER, keeper);
  const w = world(home, "full", keeper); await w.up();
  const chat = await w.do("create", {}), page = () => w.do("page", { chat });
  renameSync(keeper, `${keeper}.gone`);
  await w.do("send", { chat, id: "m1", text: "hello one" }); await until(() => /\(1 of 3\)/.test(w.log()));
  await w.do("full", { on: true });
  await until(async () => !(await page()).running, 20_000).then(() => ok(true, "the disk is full after the first try: the turn ends all the same"), () => ok(false, "the disk is full after the first try: the turn ends all the same"));
  await w.do("full", { on: false }); renameSync(`${keeper}.gone`, keeper);
  const n0 = (await page()).events.length;
  await w.do("send", { chat, id: "m2", text: "and two" });
  await until(async () => { const p = await page(); return !p.running && p.events.length > n0 && w.asked().join().includes("and two"); }, 20_000).catch(() => {});
  const evs = (await page()).events.map((e) => e.params.event).filter(Boolean), said = evs.find((e) => e.type === "model_prep");
  ok(/^Couldn't start Claude Code: /.test(said?.text ?? "") && w.asked().join("|").match(/hello one/g)?.length === 1 && w.asked().join("|").match(/and two/g)?.length === 1, "…with room again the chat says why, and its agent has both messages, once", [w.asked(), evs]);
  await until(() => !w.left().some((f) => /sb-keeper/.test(f)), 100).catch(() => {});
  await w.leave(); endAll(KEEPER, w.dir);
}
if (bad) console.log(home); else rmSync(home, { recursive: true, force: true });
console.log(bad ? `${bad} of ${rows} wrong` : `all right, ${rows} rows`);
process.exit(bad ? 1 : 0);
