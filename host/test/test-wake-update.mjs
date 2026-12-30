// A wake (a watch's, a sensor's) as an update of the host ends its turn, with Claude's and Codex's stand-ins: whenever that
// is, and whatever the agent's own record has of it, the agent is told of it once, and its turn goes on to an answer.
//   bun host/test/test-wake-update.mjs
// ci: checks.1 order=62 runner=bun
import { chmodSync, cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("wake-update");
const home = tempHome("sbwake-"), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, at = dir) => startHost({ dir: join(home, at), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 50, tick: 60_000 } } });
/** how often an agent's program was given this wake */
const told = (w) => { try { return readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").filter((l) => JSON.parse(l).text.includes(w)).length; } catch { return 0; } };
/** the agent's own record of it: without the wake's lines, or gone (`how` not given: only whether there's one); `only`: the lines with that too */
function strip(how, w, only = w) {
  let n = 0;
  for (const d of ["claude", "codex"]) {
    let all = []; try { all = readdirSync(join(home, d), { recursive: true }).map((f) => join(home, d, String(f))).filter((f) => statSync(f).isFile()); } catch {}
    for (const f of all) { const s = readFileSync(f, "utf8"); if (!s.includes(w)) continue; n++; if (how === "gone") rmSync(f); else if (how) writeFileSync(f, s.split("\n").filter((l) => !(l.includes(w) && l.includes(only))).join("\n")); }
  }
  return n;
}
const answered = (H, id) => H.chats.get(id).after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished" && e.params.event.outcome === "completed").length;
let k = 0;
/** The update comes `ms` after the wake went to its agent (-1: at once); `look`: the watches look once more before the
 *  host ends; `rec`: what becomes of the agent's record meanwhile (its program holds its reply back then, and the update comes once it has the wake
 *  there); `kill`: the host is killed in the update, right after it noted that the turn is to go on; `twice`: the next host ends as the turn that goes on
 *  has begun and its agent was told, before its watches looked; `killed`: that one is killed too, right after it noted the same, and then the
 *  agent's record has that turn ("has") or hasn't ("hasnt"). */
async function run(kind, ms, { look = false, rec, kill = false, twice = false, killed } = {}) {
  const k0 = ++k, dir = `s${k0}`, held = !!rec || kill, w = `${held ? `do:gate-w${k0} ` : ""}WAKE${String(k0).padStart(3, "0")}Z`; let H = start(dir), cut = null, from = dir;
  const recorded = () => until(() => strip(null, w) > 0, 10_000);
  const id = H.chats.create(kind, "t").id, go = async () => { if (held) { await recorded(); if (kill) H.watches.tick(); } H.chats.paused = "restarting"; H.chats.interruptAll(); }, cuts = () => { const L = H.chats.get(id), ap = L.append; cut = null;
    L.append = function (m, p, ...r) { const x = ap.call(L, m, p, ...r); if (m === "chat.receipt" && p.state === "dispatching" && !cut) cut = ms < 0 ? Promise.resolve().then(go) : sleep(ms).then(go); return x; }; };
  const over = () => until(() => !H.chats.isRunning(id), 10_000), stop = async () => { await cut; await over(); };
  // (what the disk has right after it's noted that the turn goes on: the next host starts on that)
  const noted = (at, to) => { const L = H.chats.get(id), save = L.saveWaits; L.saveWaits = function (x) { const r = save.call(this, x); if (x?.on && from === at) { from = to; cpSync(join(home, at), join(home, to), { recursive: true }); } return r; }; };
  if (kill) noted(dir, `${dir}k`);
  cuts(); H.watches.wake(id, w); await until(() => { H.watches.tick(); return !!cut; }, 10_000); await stop();
  if (look) { H.watches.tick(); await sleep(30); H.watches.tick(); }
  const before = answered(H, id); H.stop(); await sleep(100);
  // (its stand-in writes a message into its own record, and then into the tally that's counted here: ended between the two, it had it all
  //  the same, and it isn't to be told again)
  const lost = strip(null, w) && !told(w) ? 1 : 0, given = () => told(w) + lost;
  const records = rec ? strip(rec, w) : 1, first = given();
  const open = () => { if (held) writeFileSync(join(home, `gate-w${k0}`), ""); };
  let mid = 0;
  if (twice) {
    H = start(dir, from); const last = from; if (killed) noted(last, `${dir}m`);
    // (its reply is held back still, so the update comes while it runs)
    await until(() => given() > first, 10_000); if (!H.chats.isRunning(id)) throw new Error("the turn that goes on doesn't run"); await go(); await over(); H.stop(); await sleep(100); mid = given() - first;
    if (killed) { if (from === last) throw new Error("nothing was noted in the second"); // (that turn's line only: a record that's shorter than the host saw it says nothing)
      if (killed === "hasnt") strip("hasnt", w, "your last turn was cut off"); }
  }
  open();
  if (kill && from === dir) throw new Error("nothing was noted");
  H = start(dir, from); await sleep(200);
  for (let i = 0; i < 6; i++) { H.watches.tick(); await sleep(120); await over(); }
  const r = { first, mid, then: given() - first - mid, answered: answered(H, id), before, records, notices: H.chats.get(id).after(0, 1e9).filter((e) => e.method === "chat.notice").map((e) => e.params.text) };
  H.stop();
  return r;
}
/** at most four at a time: more of them, and the moments are the machine's */
async function all(cases) { const out = []; for (let i = 0; i < cases.length; i += 4) out.push(...await Promise.all(cases.slice(i, i + 4).map(async (c) => [c, await run(...c)]))); return out; }

const looks = [false, true], kinds = ["claude", "codex"], recs = ["hasnt", "gone"];
let r = await all(kinds.flatMap((kind) => [-1, 0, 3, 10, 30, 80].flatMap((ms) => looks.map((look) => [kind, ms, { look }]))));
let bad = r.filter(([, x]) => x.first + x.then !== 1 || !x.answered);
ok(!bad.length, "an update at any moment after a wake went to its agent: told once, and answered", bad);
const again = (x) => x.records > 0 && !x.before && x.first === 1 && x.mid + x.then === 1 && x.answered > 0;
r = await all(kinds.flatMap((kind) => recs.flatMap((rec) => looks.map((look) => [kind, 0, { look, rec }]))));
bad = r.filter(([, x]) => !again(x));
ok(!bad.length, "…and its agent's own record doesn't have it: given again, by the turn that goes on or by its watch, never by both", bad);
r = await all(kinds.flatMap((kind) => [...recs, undefined].map((rec) => [kind, 0, { look: true, rec, kill: true }])));
// (nor is the person told that it isn't given again)
bad = r.filter(([c, x]) => x.notices.length || (c[2].rec ? !again(x) : x.first !== 1 || x.then || !x.answered));
ok(!bad.length, "…also with the host killed in that update, as it had noted that the turn goes on", bad);
r = await all(kinds.map((kind) => [kind, 0, { rec: "gone", twice: true }]));
bad = r.filter(([, x]) => !again(x));
ok(!bad.length, "…and with another update as that turn begins, before the watches looked", bad);
r = await all(kinds.flatMap((kind) => ["has", "hasnt"].map((killed) => [kind, 0, { rec: "gone", twice: true, killed }])));
bad = r.filter(([c, x]) => !(x.records > 0 && !x.before && x.first === 1 && x.mid === 1 && x.then === (c[2].killed === "has" ? 0 : 1) && x.answered > 0 && !x.notices.length));
ok(!bad.length, "…and with the host killed in that second update: given again only if its agent's record doesn't have that turn", bad);
done();
