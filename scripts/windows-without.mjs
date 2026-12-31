// The program's own list, for a program built without what ends it with its starter: the rows about that have to be red. The two
// that end it after 0 and 100 ms only have to be run: it may be over before it has started anything, and then nothing is left.
//   node scripts/windows-without.mjs PROGRAM
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const RED = ["ended from outside, nothing of it goes on", "its starter over after 0 ms: it ends", "its starter over after 100 ms: it ends",
  "its starter there for six seconds: it runs until then", "a process of that number that began at another time isn't its starter: it ends at once"];
const RUN = ["ended from outside after 0 ms, nothing of it goes on", "ended from outside after 100 ms, nothing of it goes on"];
const r = spawnSync(process.execPath, [fileURLToPath(new URL("test-bun-exe.mjs", import.meta.url)), process.argv[2], "--native"], { encoding: "utf8", timeout: 900000, maxBuffer: 64e6 });
const rows = r.stdout.split(/\r?\n/).map((l) => /^(ok  |FAIL) (.*)$/.exec(l)).filter(Boolean).map(([, how, what]) => ({ red: how === "FAIL", what }));
let bad = 0;
for (const name of [...RED, ...RUN]) {
  const mine = rows.filter((x) => x.what === name || x.what.startsWith(name + ": "));
  const must = RED.includes(name), ok = mine.length === 1 && (mine[0].red || !must);
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} without it, ${must ? "red" : "run"}: ${name} (${mine.length === 1 ? (mine[0].red ? "red" : "green") : `${mine.length} rows`})`);
  if (mine[0]?.red) console.log("       " + mine[0].what.slice(name.length, 400));
}
console.log("others that are red without it:");
for (const x of rows) if (x.red && ![...RED, ...RUN].some((n) => x.what.startsWith(n))) console.log("       " + x.what.slice(0, 400));
if (r.stderr) console.log(r.stderr.slice(-2000));
process.exit(bad ? 1 : 0);
