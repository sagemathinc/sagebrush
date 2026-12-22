// ci: none (part of the stand-ins test-real-smoke.mjs starts, not a suite itself)
// What a program started through npx leaves when only its launcher is ended: a process in a session of its own, its
// parent gone, which ignores Ctrl-C and SIGTERM.  Its last argument says what it is, and whose (SMOKE_ID, the test's run).
import { spawn } from "node:child_process";
const STAYS = `process.on("SIGINT", () => {}); process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);`;
const args = () => ["-e", STAYS, "left-behind", process.env.SMOKE_ID ?? ""];
export function leaveBehind() {
  spawn("sh", ["-c", `node "$@" & exit 0`, "sh", ...args()], { detached: true, stdio: "ignore" }).unref();
}
/** The same, a child of this process, with an environment of its own. */
export const startUnmarked = () => spawn("node", args(), { env: { PATH: process.env.PATH }, detached: true, stdio: "ignore" });
