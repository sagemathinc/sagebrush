// ci: none (part of the two stand-ins test-real-smoke.mjs starts, not a suite itself)
// What a program started through npx leaves when only its launcher is ended: a process in a session of its own, its
// parent gone, which ignores Ctrl-C and SIGTERM.
import { spawn } from "node:child_process";
export function leaveBehind() {
  const code = `process.on("SIGINT", () => {}); process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);`;
  spawn("sh", ["-c", `"$0" -e '${code}' & exit 0`, process.env.SMOKE_NODE ?? "node"], { detached: true, stdio: "ignore" }).unref();
}
