// ci: checks.3 order=165 runner=bun
// web/own-home.mjs, the empty home of a suite that starts a host: a suite started by such a suite keeps that home and leaves
// it there, however it is started, and a suite stopped in its first moments leaves none behind.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { runFolder } from "./run-folder.mjs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

let bad = 0;
const check = (name, ok, got = "") => { console.log(`${ok ? "ok" : "FAIL"} ${name}${ok ? "" : ` ${JSON.stringify(got)}`}`); if (!ok) bad++; };
runFolder();
const T = mkdtempSync(join(tmpdir(), "own-home-test-")), helper = JSON.stringify(fileURLToPath(new URL("./own-home.mjs", import.meta.url)));
const env = { ...process.env }; delete env.SB_TEST_OWN_HOME; delete env.KEEP;
process.on("exit", () => rmSync(T, { recursive: true, force: true }));

// (longer than the half second after which a suite looks for the process that started it)
writeFileSync(join(T, "inner.mjs"), `import ${helper};
import { homedir } from "node:os";
await new Promise((r) => setTimeout(r, 700));
console.log("inner " + homedir());
`);
writeFileSync(join(T, "outer.mjs"), `import ${helper};
import * as cp from "node:child_process"; import { existsSync } from "node:fs"; import { homedir } from "node:os";
const a = [process.execPath, ["inner.mjs"]], o = { stdio: "inherit" }, how = process.argv[2];
console.log("outer " + homedir());
let code;
if (how === "spawn") code = await new Promise((r) => cp.spawn(...a, o).on("exit", (n, s) => r(n ?? s)));
else if (how === "spawnSync") { const r = cp.spawnSync(...a, o); code = r.status ?? r.signal; }
else if (how === "a shell") { const r = cp.spawnSync("sh", ["-c", '"$1" inner.mjs', "sh", process.execPath], o); code = r.status ?? r.signal; }
else { const r = Bun.spawnSync([process.execPath, "inner.mjs"], { stdio: ["ignore", "inherit", "inherit"] }); code = r.signalCode ?? r.exitCode; }
console.log("ended " + code + ", home " + (existsSync(homedir()) ? "there" : "gone"));
`);
const run = (args) => { const p = spawn(process.execPath, args, { cwd: T, env, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "inherit"] }); let out = ""; p.stdout.on("data", (d) => { out += d; }); return { p, done: new Promise((r) => p.on("close", (code, sig) => r({ code: code ?? sig, out }))) }; };

for (const how of ["spawn", "spawnSync", "a shell", ...(globalThis.Bun ? ["Bun.spawnSync"] : [])]) {
  const r = await run(["outer.mjs", how]).done, home = /^outer (.*)$/m.exec(r.out)?.[1] ?? "";
  check(`${how}: a suite started by a suite runs to its end, in the same home`, r.code === 0 && home.includes("sb-home-") && r.out.includes(`inner ${home}\nended 0, home there`), r);
  check(`${how}: the home is gone after`, home !== "" && !existsSync(home), home);
}

// stopped as soon as the home is there, before the suite itself has begun, both processes at once as Ctrl+C in a terminal does
// (own-home.mjs's own choice: the run's folder, unless its path is long)
const homes = process.platform === "win32" || tmpdir().length < 30 ? tmpdir() : "/tmp";
for (const sig of ["SIGTERM", "SIGINT"]) {
  // (the file that says whose home it is is there for a few milliseconds: missed on a busy machine, the suite is run again.
  //  The folder is watched, not listed: it may have very many files)
  let home = "", r;
  for (let tries = 0; !home && tries < 20; tries++) {
    const made = new Set(), w = watch(homes, (_, d) => { if (d?.startsWith("sb-home-")) made.add(d); });
    const { p, done } = run(["inner.mjs"]); let ended = false; done.then(() => { ended = true; });
    for (; !home && !ended; await new Promise((next) => setTimeout(next, 1))) for (const d of made) {
      try { if (readFileSync(join(homes, d, ".sb-test-first-process"), "utf8") === String(p.pid)) { home = join(homes, d); break; } } catch { /* another's, or taken */ }
    }
    if (home) { if (process.platform === "win32") p.kill(sig); else process.kill(-p.pid, sig); }
    r = await done; w.close();
  }
  check(`${sig} as soon as the home is there: the suite never ends as if it had passed, and no home is left`, home !== "" && r.code !== 0 && !r.out.includes("inner") && !existsSync(home), { home, r });
}
console.log(bad ? `${bad} FAILED` : "own-home: all ok");
process.exit(bad ? 1 : 0);
