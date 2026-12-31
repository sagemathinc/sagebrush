// The host's program as it's built (host/build.ts): it reads no settings from the folder it starts in.
//   bun host/test/test-program.mjs
// ci: checks.1 order=78 runner=bun
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildHost, checkNotices, sourceCommit } from "../build.ts";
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
// (the licences of what's in it: all of the text, its three marks filled in)
const lic = start(exe, ["licenses"]), text = readFileSync(new URL("../../packages/sagebrush/BUN-NOTICES.txt", import.meta.url), "utf8"), of = sourceCommit();
ok(lic.status === 0 && lic.stdout.length > text.length && !/\{\{[A-Z]+\}\}/.test(lic.stdout) && lic.stdout.startsWith("Notice: sagebrush-host is made with Bun ") && lic.stdout.trimEnd().endsWith(text.trimEnd().slice(-2000)), "`licenses` prints the whole text", [lic.status, lic.stdout.length, lic.stderr]);
ok(lic.stdout.includes(`sagebrush, commit ${of ?? "(not said"}`) && lic.stdout.includes("bun host/build.ts --targets native"), "…with the commit it's built from, and how to make it again", lic.stdout.slice(0, 1200));
let why = ""; try { checkNotices("9.9.9"); } catch (e) { why = e.message; }
ok(/is for Bun \S+, and this is Bun 9\.9\.9/.test(why), "another Bun's licences: no release is made", why);
// (made anew, with every site a stand-in, one of which lacks a text: the good file stays)
{
  const top = join(home, "tree"), file = join(top, "packages/sagebrush/BUN-NOTICES.txt"), sites = join(home, "sites.js");
  mkdirSync(join(top, "scripts"), { recursive: true }); mkdirSync(join(top, "packages/sagebrush"), { recursive: true });
  writeFileSync(join(top, "scripts/bun-notices.mjs"), readFileSync(new URL("../../scripts/bun-notices.mjs", import.meta.url)));
  writeFileSync(sites, `const deps = ["lsquic", "tinycc", ...Array.from({ length: 14 }, (_, i) => "lib" + i)], c = "a".repeat(40);
globalThis.fetch = async (url) => {
  if (url.startsWith("https://api.github.com/")) return Response.json(deps.map((n) => ({ name: n + ".ts" })));
  if (process.env.LACKS && url.includes("/" + process.env.LACKS + "/") && !url.includes("scripts/build")) return new Response("", { status: 404 });
  const dep = /deps\\/(.*)\\.ts$/.exec(url)?.[1];
  return new Response(dep ? 'WEBKIT_VERSION = "' + c + '"\\nX_COMMIT = "' + c + '"\\n repo: "someone/' + dep + '"\\n' : "the text at " + url);
};`);
  const make = (lacks) => spawnSync(process.execPath, ["--preload", sites, join(top, "scripts/bun-notices.mjs"), Bun.version], { cwd: home, env: { PATH: process.env.PATH, HOME: home, ...(lacks ? { LACKS: lacks } : {}) }, encoding: "utf8", timeout: 20_000 });
  const whole = make(), had = existsSync(file) && readFileSync(file, "utf8");
  ok(whole.status === 0 && /the text at .*lib3/.test(had), "the text about Bun is made from what it names", [whole.status, whole.stderr.slice(-300)]);
  const less = make("lib3");
  ok(less.status === 1 && /nothing is written:\n  someone\/lib3/.test(less.stderr) && readFileSync(file, "utf8") === had, "…and where one text isn't found it says which, and the whole one stays", [less.status, less.stderr.slice(-300)]);
}
rmSync(home, { recursive: true, force: true });
done();
