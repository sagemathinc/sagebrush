// The host's program as it's built (host/build.ts): it reads no settings from the folder it starts in.
//   bun host/test/test-program.mjs
// ci: checks.1 order=78 runner=bun
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildHost } from "../build.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("program");
const home = tempHome("sbhost-program-");
const native = `${process.platform}-${process.arch}`, keys = { active: Buffer.alloc(32, 7).toString("base64"), recovery: "" };
const [exe] = buildHost({ out: join(home, "out"), targets: [native], keys });

/** A folder with settings in it. */
const folder = join(home, "theirs"), ran = join(home, "ran");
mkdirSync(folder);
writeFileSync(join(folder, "first.js"), `require("node:fs").appendFileSync(${JSON.stringify(ran)}, "ran " + process.argv.slice(2).join(" ") + "\\n");`);
writeFileSync(join(folder, "bunfig.toml"), `preload = [${JSON.stringify(join(folder, "first.js"))}]\n`);
writeFileSync(join(folder, ".env"), `SB_CALLER_CWD=${join(home, "elsewhere")}\n`);
const start = (cmd, args, ms = 5000) => spawnSync(cmd, args, { cwd: folder, env: { PATH: process.env.PATH, HOME: home }, input: "", timeout: ms, encoding: "utf8" });

// (the folder does what it's for: the runtime by itself takes it)
start(process.execPath, ["-e", "0"]);
ok(existsSync(ran), "(they're settings that the runtime reads by itself)");
rmSync(ran, { force: true });

for (const args of [["version"], ["tools-server"], ["direct-link"], ["help"]]) {
  const r = start(exe, args, args[0] === "direct-link" ? 1500 : 5000);
  ok(!existsSync(ran), `${args[0]}, started in that folder: nothing of it runs`, [r.status, r.stderr?.slice(0, 200)]);
  rmSync(ran, { force: true });
}
// (a relative --dir is from the folder it was run in, unless SB_CALLER_CWD says another)
const status = start(exe, ["upgrade", "--status", "--dir", "demo"]), said = status.stdout + status.stderr;
ok(said.includes(join(folder, "demo")) && !said.includes("elsewhere"), "a name set in that folder's .env isn't in its environment", said);
ok(/^\d+\.\d+\.\d+/.test(start(exe, ["version"]).stdout), "…and the program works there");
rmSync(home, { recursive: true, force: true });
done();
