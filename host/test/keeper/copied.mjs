// A host's folder copied, or moved, while an agent of its runs on without it: a host on the copy leaves that agent alone, and
// one on the moved folder goes on with it.    KEEPER=<sb-keeper> bun host/test/keeper/copied.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endAll, nap, until, world } from "./host-kit.mjs";

const home = mkdtempSync(join(tmpdir(), "sbkc-")), { KEEPER } = process.env;
let bad = 0;
const ok = (c, what, x) => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 1500)}` : ""}`); };
const lives = (pid) => { try { return !/^State:\tZ/m.test(readFileSync(`/proc/${pid}/status`, "utf8")); } catch { return false; } };
const a = world(home, "a", KEEPER);
await a.up();
const chat = await a.do("create", {}), other = await a.do("create", {}), of = (w, chat) => ({ page: () => w.do("page", { chat }), pid: async () => (await w.do("programs", { chat }))[0] });
await a.do("send", { chat, id: "m1", text: "do:gate-one" }); await a.do("send", { chat: other, id: "m1", text: "hello" });
await until(async () => (await of(a, chat).page()).events.some((e) => e.params.event?.effort) && !(await of(a, other).page()).running); await nap(200);
const pid = await of(a, chat).pid(), idle = await of(a, other).pid();
await a.kill();
// (cp doesn't take sockets with it without -a)
spawnSync("cp", ["-a", a.dir, join(home, "b")]); spawnSync("cp", ["-a", `${a.dir}-home`, join(home, "b-home")]);
const b = world(home, "b", KEEPER);
await b.up(); await nap(1500);
ok(lives(pid) && lives(idle), "a host on a copy of the folder: the agents of the first one's go on", [pid, idle]);
ok(!(await b.do("programs", { chat })).includes(pid), "it doesn't take them for its own");
ok(!(await of(b, chat).page()).running, "there, the turn that ran in the copied conversation is over (cut off)");
await b.do("send", { chat: other, id: "m2", text: "hello there" });
await until(async () => { const p = await of(b, other).page(); return !p.running && p.events.filter((e) => e.params.event?.type === "turn_finished").length === 2; });
ok(lives(pid) && lives(idle) && (await of(b, other).pid()) !== idle, "the copied conversation goes on there with a program of its own");
await b.do("stop", { chat }); await nap(200);
ok(lives(pid), "a Stop there doesn't reach the first one's agent");
await b.leave();
// moved, on its disk
renameSync(a.dir, join(home, "c"));
const c = world(home, "c", KEEPER, { HOME: `${a.dir}-home` });
await c.up(); await nap(500);
ok((await of(c, chat).pid()) === pid && (await of(c, chat).page()).running, "a host on the moved folder goes on with the turn, in the same program", [pid, await of(c, chat).pid()]);
writeFileSync(join(home, "gate-one"), "");
await until(async () => !(await of(c, chat).page()).running);
ok((await of(c, chat).page()).events.at(-1)?.params.event?.outcome === "completed" || (await of(c, chat).page()).events.some((e) => e.params.event?.outcome === "completed"), "…to its end");
const pids = [pid, idle, await of(b.alive ? b : c, other).pid()];
await c.leave();
for (const w of ["b", "c"]) endAll(KEEPER, join(home, w));
await nap(200);
ok(!pids.some((p) => p && lives(p)), "nothing is left");
if (!bad) rmSync(home, { recursive: true, force: true }); else console.log(home);
console.log(bad ? `${bad} wrong` : "all right");
process.exit(bad ? 1 : 0);
