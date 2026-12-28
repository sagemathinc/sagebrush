// The host is killed in the moment a keeper has begun and its agent hasn't, or runs and its number isn't written down yet:
// nobody can end that agent by its number then. The person's Stop, and the kill at each step after it: the agent, which
// begins only afterwards, is ended, and never has a word of what was stopped.
//   KEEPER=<sb-keeper> bun host/test/keeper/not-yet.mjs
// (The keeper stands still as it writes the number: the file it writes is a pipe nobody reads. Its agent waits at its start.
// To a host that's the same as one that isn't there: no number, and a keeper that says nothing yet)
import { constants, closeSync, existsSync, linkSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endAll, nap, until, world } from "./host-kit.mjs";

const home = mkdtempSync(join(tmpdir(), "sbky-")), { KEEPER } = process.env, STEPS = Number(process.env.STEPS ?? 24);
let bad = 0;
const ok = (c, what, x) => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 1500)}` : ""}`); };
/** after: killed so many steps after the Stop (null: no Stop, just killed); when: the agent begins before the next host does,
 *  as soon as that's up, or never */
async function one(name, after, when) {
  const hold = join(home, `${name}.hold`), keeper = join(home, `${name}.keeper`), agent = join(home, `${name}.claude`), stub = new URL("../stubs/claude", import.meta.url).pathname;
  writeFileSync(hold, "");
  writeFileSync(keeper, `#!/bin/sh\nif [ "$1" = run ] && [ -e '${hold}' ]; then mkfifo "$2/agent.tmp"; fi\nexec '${KEEPER}' "$@"\n`, { mode: 0o755 });
  writeFileSync(agent, `#!/bin/sh\nwhile [ -e '${hold}' ]; do sleep 0.02; done\nexec '${stub}' "$@"\n`, { mode: 0o755 });
  const w = world(home, name, keeper, { CLAUDE: agent }), run = join(w.dir, "run");
  await w.up();
  const chat = await w.do("create"), kay = await w.do("create"), page = () => w.do("page", { chat });
  await w.do("send", { chat, id: "m1", text: "the first" }); await w.do("send", { chat, id: "m2", text: "the second", from: "kay", fromConversation: kay });
  const f = await until(() => existsSync(run) && readdirSync(run).filter((d) => existsSync(join(run, d, "began"))).map((d) => join(run, d))[0]);
  await nap(50);
  const none = !existsSync(join(f, "agent")), mark = JSON.parse(readFileSync(join(f, "about"), "utf8")).mark;
  const its = () => readdirSync("/proc").filter((p) => { try { return Number(p) && readFileSync(`/proc/${p}/environ`, "latin1").includes(`SB_KEEPER=${mark}`) && !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${p}/stat`, "utf8")); } catch { return false; } });
  /** the keeper goes on, and the agent begins */
  const begins = () => {
    const pipe = join(f, "agent.tmp"), x = join(home, `${name}.number`), b = Buffer.alloc(100);
    rmSync(hold, { force: true });
    if (!existsSync(pipe)) return;
    linkSync(pipe, `${x}.pipe`); writeFileSync(x, ""); renameSync(x, pipe);
    const fd = openSync(`${x}.pipe`, constants.O_RDONLY | constants.O_NONBLOCK);
    for (const t = Date.now(); Date.now() - t < 5000;) { let n = 0; try { n = readSync(fd, b); } catch {} if (n) { for (const at of [pipe, join(f, "agent")]) if (existsSync(at)) { writeFileSync(at, b.subarray(0, n)); break; } break; } Bun.sleepSync(1); }
    closeSync(fd);
  };
  let killed = true;
  if (after !== null) { await w.do("dies", { after }); await w.do("stop", { chat }); await Promise.race([w.down(), nap(400)]); killed = !w.alive; }
  if (w.alive) await w.kill();
  const alive = its().length;
  if (when === "before") { begins(); await nap(150); }
  await w.up();
  if (when === "after") begins();
  const stopped = (await page()).events.some((e) => e.method === "chat.stop");
  await until(async () => !(await page()).running, 20_000);
  if (stopped) await until(() => !its().length && !existsSync(f), 25_000, "the end of the stopped one");
  rmSync(hold, { force: true });
  const had = w.asked();
  await w.do("send", { chat, id: "m3", text: "the third" });
  await until(async () => { const p = await page(); return !p.running && w.asked().some((t) => t.includes("the third")); });
  const all = w.asked(), n = (t) => all.filter((x) => x.includes(t)).length, { events } = await page(), said = (id) => events.filter((e) => e.method === "chat.receipt" && e.params.id === id).map((e) => e.params.state).at(-1);
  await w.leave(); endAll(KEEPER, w.dir);
  return { after, when, none, alive, killed, stopped, had, n: [n("the first"), n("the second"), n("the third")], said: [said("m1"), said("m2")], log: w.log().split("\n").filter((l) => /keepers/.test(l)).slice(-3) };
}
const right = (r) => r.none && r.alive >= 2 && r.n[2] === 1 && (r.stopped ? r.n[0] === 0 && r.n[1] === 0 && r.said[1] === "dropped" : r.n[0] === 1 && r.n[1] === 1 && r.said[1] === "read");
for (const when of ["before", "after"]) {
  const r = await one(`kill-${when}`, null, when); ok(right(r) && !r.stopped, `killed then, and its agent begins ${when} the next host does: the turn goes on, and has each message once`, r);
  const all = []; for (let k = 1; k <= STEPS; k += 6) all.push(...await Promise.all([0, 1, 2, 3, 4, 5].map((i) => one(`stop-${when}-${k + i}`, k + i, when))));
  const wrong = all.filter((r) => !right(r)); ok(!wrong.length && all.some((r) => r.stopped && r.killed), `the person's Stop then, the host killed at each of the ${STEPS} steps after it (${all.filter((r) => r.stopped && r.killed).length} once it was noted): its agent, which begins ${when} the next host does, is ended, was given nothing, and another agent's message on its way is said to be dropped`, wrong.slice(0, 4));
}
const r = await one("never", 3, "never"); ok(right(r) && r.stopped, "…and one that never begins: ended by its mark", r);
if (bad) console.log(home); else rmSync(home, { recursive: true, force: true });
console.log(bad ? `${bad} wrong` : "all right");
process.exit(bad ? 1 : 0);
