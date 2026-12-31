// The program's own list, for a program built without what ends it with its starter: the rows about that have to be red. The rows
// that end the program's own first process only have to be run: Windows ends what that one has started along with it, whoever
// asks. A starter of another kind, ended in the same way, leaves it running: that row is one of the red ones.
//   node scripts/windows-without.mjs PROGRAM
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
// (each with what it has to have seen: that the program did run on, and not that the row couldn't be made)
const RED = {
  "its starter ended from outside while it runs: it ends": (r) => r.out === "beside it, on" && r.signal === "SIGKILL" && r.after > 30000,
  "its starter over after 0 ms: it ends": (r) => r.out === "left it running, on" && r.ms > 30000,
  "its starter over after 100 ms: it ends": (r) => r.out === "left it running, on" && r.ms > 30000,
  "its starter there for six seconds: it runs until then": (r) => r.out === "left it running, on" && r.ms > 30000,
  "a process of that number that began at another time isn't its starter: it ends at once": (r) => r.out === "it went on, on",
};
const RUN = ["ended from outside, nothing of it goes on", "ended from outside after 0 ms, nothing of it goes on", "ended from outside after 100 ms, nothing of it goes on"];
const r = spawnSync(process.execPath, [fileURLToPath(new URL("test-bun-exe.mjs", import.meta.url)), process.argv[2], "--native"], { encoding: "utf8", timeout: 900000, maxBuffer: 64e6 });
const rows = r.stdout.split(/\r?\n/).map((l) => /^(ok  |FAIL) (.*)$/.exec(l)).filter(Boolean).map(([, how, what]) => ({ red: how === "FAIL", what }));
let bad = 0;
for (const name of [...Object.keys(RED), ...RUN]) {
  const mine = rows.filter((x) => x.what === name || x.what.startsWith(name + ": ")), saw = RED[name];
  let got = null;
  try { got = JSON.parse(mine[0].what.slice(name.length + 2)); } catch {}
  const ok = mine.length === 1 && (!saw || (mine[0].red && got !== null && got.err === "" && saw(got)));
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} without it, ${saw ? "red, and running on" : "run"}: ${name} (${mine.length === 1 ? (mine[0].red ? "red" : "green") : `${mine.length} rows`})`);
  if (mine[0]?.red) console.log("       " + mine[0].what.slice(name.length, 400));
}
console.log("others that are red without it:");
for (const x of rows) if (x.red && ![...Object.keys(RED), ...RUN].some((n) => x.what.startsWith(n))) console.log("       " + x.what.slice(0, 400));
if (r.stderr) console.log(r.stderr.slice(-2000));
process.exit(bad ? 1 : 0);
