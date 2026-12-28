// The host's side alone, for the kill tests: an agent for each folder (`a,b,c`), its log a file, messages from a file. It never ends by itself.
//   bun host-side.ts <folders> <keeper>       DIE=<before|after>:<n>: kill -9 itself there, at its n-th action
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileLog, keep, nextEpoch, readEpoch, scope, writeEpoch } from "../../src/keeper/client.ts";
const [dirs, keeper] = process.argv.slice(2);
for (const dir of dirs.split(",")) one(dir);
function one(dir: string) {
const f = (n: string) => join(dir, n), read = (n: string) => (existsSync(f(n)) ? readFileSync(f(n), "utf8") : "");
const { DIE, OPTS, UNIT, FLOOR, ACTS } = process.env;
mkdirSync(f("k"), { recursive: true });
const epoch = nextEpoch(f("epoch"));
const log = fileLog(f("log")), wanted = new Set(log.entries.flatMap((e) => (e.t === "want" ? [e.id] : [])));
const [when, nth] = (DIE ?? ":").split(":"); let n = 0;
// (floors as a release would have them: a file here, `keeper version, replace, now`)
const floorsNow = () => { const [v, replace, now] = (read("floors") || "1 0 0").split(" ").map(Number); return { v, floors: { keeper: { replace, now }, programs: {} } }; };
let v = floorsNow();
const k = keep({
  root: f("k"), name: "a", keeper, epoch, readEpoch: () => readEpoch(f("epoch")), raiseEpoch: (to) => writeEpoch(f("epoch"), to), hostVersion: "test",
  get keeperVersion() { return v.v; }, floors: v.floors, log: log.entries, append: log.append, sync: log.sync, keeperOptions: OPTS?.split(" "),
  program: () => ({ argv: [process.execPath, join(import.meta.dir, "stand-in-agent.mjs"), f("session"), dir], cwd: dir, env: { ...process.env, DIE: "" } as Record<string, string>, about: { program: "stand-in", version: "1.0" } }),
  message: (id) => Buffer.from((id.startsWith("go:") ? JSON.stringify({ id, lines: 1 }) : readFileSync(f("inbox"), "utf8").split("\n").find((l) => l.includes(`"id":"${id}"`))!) + "\n"),
  line: (text) => { const o = JSON.parse(text); return { text, ...(o.z ? { done: [o.z] } : {}) }; },
  session: (ids) => { const s = new Set(read("session").split("\n")); return ids.filter((i) => s.has(i)); },
  place: async () => () => {}, unit: UNIT ? scope(UNIT) : undefined, cut: 200_000, piece: OPTS ? 3000 : undefined,
  stop: () => process.exit(7), again: (l) => { if (ACTS) appendFileSync(f("told"), `again ${l.length}\n`); }, tell: (w) => appendFileSync(f("told"), w + "\n"),
  at: (w, a) => { if (w === "before") n++; if (ACTS) appendFileSync(f("acts"), `${w} ${n} ${JSON.stringify(a).slice(0, 100)}\n`); if (w === when && n === Number(nth)) process.kill(process.pid, "SIGKILL"); },
});
const look = () => { for (const l of read("inbox").split("\n").slice(0, -1)) { const { id } = JSON.parse(l); if (!wanted.has(id)) { wanted.add(id); log.append({ t: "want", id }, true); k.want(id); } } if (existsSync(f("again"))) { rmSync(f("again")); k.end(); } const w = floorsNow(); if (JSON.stringify(w) !== JSON.stringify(v)) { v = w; k.floors(w.floors); } };
look(); k.start(); setInterval(look, dirs.includes(",") ? 200 : 20);
}
