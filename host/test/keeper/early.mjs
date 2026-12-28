// A turn with a question open that its agent asked the person (Allow?), a message of theirs waiting to be read and a command
// running goes on over the host's death, and a page shows it as if nothing had been.
//   KEEPER=<sb-keeper> bun host/test/keeper/early.mjs
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differ, endAll, nap, shown, until, world } from "./host-kit.mjs";

const home = mkdtempSync(join(tmpdir(), "sbke-")), { KEEPER } = process.env;
let bad = 0;
const ok = (c, what, x) => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 1500)}` : ""}`); };
async function run(name, kills) {
  const w = world(home, name, KEEPER);
  await w.up();
  const chat = await w.do("create", { mode: "default" }), page = () => w.do("page", { chat });
  await w.do("send", { chat, id: "m1", text: "both gate-one touch made-it" });
  await until(async () => (await page()).asks.length === 1);
  await nap(300);
  await w.do("send", { chat, id: "m2", text: "and this too", steer: true });
  const before = await page(), pid = (await w.do("programs", { chat }))[0];
  if (kills) { await w.kill(); await nap(400); await w.up(); }
  const after = await page();
  if (kills) {
    ok(after.running && after.asks.length === 1, "the turn runs, and waits for the person", [before.asks, after.asks]);
    ok(JSON.stringify(after.asks) === JSON.stringify(before.asks), "what it asks is the same, by the same name", [before.asks, after.asks]);
    ok(!differ(shown(after.events), shown(before.events)), "the page's events are the same", differ(shown(after.events), shown(before.events)));
    ok((await w.do("programs", { chat }))[0] === pid && pid > 0, "its program is the same process", pid);
  }
  // (the tools' key: nowhere anybody but this user can read, and never in what systemd shows)
  const args = (p) => readFileSync(`/proc/${p}/cmdline`, "utf8"), keeperOf = Number(/PPid:\t(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1]), run = join(w.dir, "run");
  ok(pid > 0 && !/sbr_tool_/.test(args(pid) + args(keeperOf)) && /sb-keeper/.test(args(keeperOf)), "neither its keeper's arguments nor its own have the tools' key", [args(keeperOf), args(pid)]);
  ok(!readdirSync(run, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).some((e) => readFileSync(join(e.parentPath, e.name), "utf8").includes("sbr_tool_")), "nor has any file of the keeper's, or the journal");
  { const at = join(run, readdirSync(run).find((n) => /\.\d+$/.test(n))), { of } = JSON.parse(readFileSync(join(at, "about"), "utf8")), s = statSync(w.dir, { bigint: true });
    ok(of?.dir === realpathSync(w.dir) && of.dev === String(s.dev) && of.ino === String(s.ino), "its folder says of which host's folder it is (`of`)", of); }
  if (process.env.UNIT) {
    const unit = JSON.parse(readFileSync(join(run, readdirSync(run).find((n) => /\.\d+$/.test(n)), "about"), "utf8")).cgroup?.split("/").at(-1), said = spawnSync("systemctl", ["--user", "show", unit ?? "none"], { encoding: "utf8" }).stdout;
    ok(!!unit && /ActiveState=active/.test(said) && !/sbr_tool_/.test(said), `nor does systemd say it of its unit (${unit})`, said.slice(0, 300));
  }
  const list = join(w.dir, "programs"), listed = existsSync(list) ? readdirSync(list).filter((f) => f.endsWith(".json")).flatMap((f) => JSON.parse(readFileSync(join(list, f), "utf8")).runs.map((x) => x.pid)) : [];
  ok(!listed.includes(pid), "it isn't on the list of what the next host is to end", listed);
  // (the button the page showed before the host's end)
  ok(await w.do("allow", { chat, id: before.asks[0].id, r: "once" }) === true, "the person's answer is taken, by the name it had");
  if (kills > 1) { await w.kill(); await w.up(); ok((await page()).asks.length === 0, "answered, and the host killed again: it isn't asked again"); }
  ok((await page()).running, "the command goes on");
  writeFileSync(join(home, "gate-one"), "");
  await until(async () => !(await page()).running);
  const end = await page();
  // (and the program goes on for the next one)
  await w.do("send", { chat, id: "m3", text: "hello again" });
  await until(async () => { const p = await page(); return !p.running && p.events.some((e) => e.params.event?.type === "turn_finished" && e.seq > end.events.at(-1).seq); });
  ok((await w.do("programs", { chat }))[0] === pid, "the next turn is the same program's");
  const last = await page();
  ok(w.asked().length === 3, "its agent had each message once", w.asked());
  ok(!w.early().length, "a message's number was on the disk itself before each was sent", w.early());
  await w.leave(); endAll(KEEPER, w.dir);
  return shown(last.events);
}
if (process.env.SHOW) process.on("exit", () => console.log(once.map((x) => JSON.stringify(x)).join("\n")));
const plain = await run("whole", 0); rmSync(join(home, "gate-one"), { force: true });
const once = await run("killed", 1); rmSync(join(home, "gate-one"), { force: true });
const twice = await run("killed2", 2);
ok(!differ(once, plain), "from its beginning to its end, what the page shows is what it shows without a kill", differ(once, plain));
ok(!differ(twice, plain), "…and killed twice", differ(twice, plain));
{
  // a sensor's fresh run, a session of its own, is still at it: its tools' key is its conversation's, good after the host's
  // death too, and ends with it
  const w = world(home, "fresh", KEEPER, { STUB_HOLD: join(home, "hold") }); writeFileSync(join(home, "hold"), "disk at 91%");
  await w.up();
  const chat = await w.do("create", { mode: "default" }), run = join(w.dir, "run"), agents = () => readdirSync(run).filter((n) => /_fresh-\d+\.\d+$/.test(n)), keys = () => JSON.parse(readFileSync(join(w.dir, "state", "tool-keys.json"), "utf8")).data.keys.filter((k) => k.chat === chat).map((k) => k.hash);
  await w.do("wake", { chat, id: "w1", text: "disk at 91%", fresh: { sensor: "s01234567", title: "disk", instructions: "Look at it." } });
  await until(() => existsSync(run) && agents().length && existsSync(join(run, agents()[0], "agent")) && w.asked().length); const before = keys(), pid = readFileSync(join(run, agents()[0], "agent"), "utf8");
  await w.kill(); await nap(200); await w.up(); await nap(300);
  ok(before.length === 1 && keys().join() === before.join() && readFileSync(join(run, agents()[0], "agent"), "utf8") === pid, "a sensor's fresh run goes on over the host's death, and has its tools", [before, keys(), agents()]);
  writeFileSync(join(home, "hold"), "-none-");
  await until(async () => !(await w.do("page", { chat })).running); await until(() => !keys().length, 10_000).catch(() => {});
  ok(!keys().length && !agents().length, "…and with it its key ends", [keys(), agents()]);
  // (and one that ends while its host is there)
  writeFileSync(join(home, "hold"), "disk at 92%"); await w.do("wake", { chat, id: "w2", text: "disk at 92%", fresh: { sensor: "s01234567", title: "disk", instructions: "Look at it." } });
  await until(() => keys().length === 1 && agents().length); writeFileSync(join(home, "hold"), "-none-");
  await until(async () => !(await w.do("page", { chat })).running); await until(() => !keys().length, 10_000).catch(() => {});
  ok(!keys().length, "…also the key of one whose host was there all the time", keys());
  await w.leave(); endAll(KEEPER, w.dir);
}
if (bad) console.log(home); else rmSync(home, { recursive: true, force: true });
console.log(bad ? `${bad} wrong` : "all right");
process.exit(bad ? 1 : 0);
