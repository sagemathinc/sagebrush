// ci: none (part of the stand-ins test-real-smoke.mjs starts, not a suite itself)
// What a program started through npx leaves when only its launcher is ended: a process in a session of its own, its
// parent gone, which ignores Ctrl-C and SIGTERM.  Its last argument says what it is, and whose (SMOKE_ID, the test's run);
// once it runs it says so in the files SMOKE_SEEN names (the test's; one more for a run inside a run).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
const STAYS = `process.on("SIGINT", () => {}); process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); for (const f of process.argv[1].split(":").filter(Boolean)) require("fs").writeFileSync(f, "");`;
const args = () => ["-e", STAYS, process.env.SMOKE_SEEN ?? "", "left-behind", process.env.SMOKE_ID ?? ""];
/** (Back once it runs: a scenario may end this program a moment later.) */
export function leaveBehind() {
  spawn("sh", ["-c", `node "$@" & exit 0`, "sh", ...args()], { detached: true, stdio: "ignore" }).unref();
  const files = (process.env.SMOKE_SEEN ?? "").split(":").filter(Boolean), cell = new Int32Array(new SharedArrayBuffer(4));
  for (const end = Date.now() + 60_000; !files.every((f) => existsSync(f)) && Date.now() < end; ) Atomics.wait(cell, 0, 0, 20);
}
/** The same, a child of this process, with an environment of its own. */
export const startUnmarked = () => spawn("node", args(), { env: { PATH: process.env.PATH }, detached: true, stdio: "ignore" });
