// The host's program as it's built (host/build.ts): it reads no settings from the folder it starts in.
//   bun host/test/test-program.mjs
// ci: checks.1 order=78 runner=bun
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildHost, checkCarried, checkNotices, sourceCommit } from "../build.ts";
import { releaseProgram } from "../release/own-bun.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("program");
const home = tempHome("sbhost-program-");
const native = `${process.platform}-${process.arch}`, keys = { active: Buffer.alloc(32, 7).toString("base64"), recovery: "" };
const [exe] = buildHost({ out: join(home, "out"), targets: [native], keys, licences: true });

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
ok(lic.status === 0 && lic.stdout.length > text.length && !/\{\{[A-Z]+\}\}/.test(lic.stdout) && lic.stdout.startsWith("Notice: sagebrush-host is made with Bun ") && lic.stdout.includes(text.trimEnd().slice(-2000)), "`licenses` prints the whole text", [lic.status, lic.stdout.length, lic.stderr]);
ok(lic.stdout.includes(`sagebrush, commit ${of ?? "(not said"}`) && lic.stdout.includes("    pnpm install --frozen-lockfile --ignore-scripts\n    bun host/build.ts --own-bun"), "…with the commit it's built from, and how to make it again", lic.stdout.slice(0, 1200));
// (with a person's own Bun, here one that differs in a text of its help: that one is in the program, not one fetched for it)
if (process.platform === "linux") {
  const was = "a fast JavaScript runtime", its = "A FAST JAVASCRIPT RUNTIME", mine = join(home, "bun"), b = readFileSync(process.execPath);
  let n = 0;
  for (let i; (i = b.indexOf(was)) >= 0; n++) b.write(its, i);
  writeFileSync(mine, b, { mode: 0o755 });
  const r = spawnSync(mine, [new URL("../build.ts", import.meta.url).pathname, "--own-bun", "--out", join(home, "own"), "--keys", `${keys.active},`], { env: { PATH: process.env.PATH, HOME: home }, encoding: "utf8", timeout: 60_000 }), own = r.stdout.trim(), l = r.status === 0 ? start(own, ["licenses"]).stdout : "";
  ok(n && r.status === 0 && readFileSync(own).includes(its) && !readFileSync(own).includes(was), "--own-bun: the Bun that builds is the one in the program", [n, r.status, r.stderr.slice(-400)]);
  ok(l.startsWith("This sagebrush-host was made with another Bun than Sagebrush's releases") && l.includes("Notice: sagebrush-host is made with Bun "), "…and its `licenses` says so", l.slice(0, 300));
}
const why0 = (f, ...v) => { try { releaseProgram("it", readFileSync(f), ...v); return ""; } catch (e) { return e.message; } };
ok(why0(exe) === "" && (process.platform !== "linux" || /made with --own-bun: it's never published/.test(why0(join(home, "own", `sagebrush-host-${native}`)))) && /doesn't have the notices for Bun 9\.9\.9/.test(why0(exe, "9.9.9")), "the release's step takes a program made with its Bun, and refuses one made with a person's own", [why0(exe)]);
const refused = (o) => { try { buildHost({ out: join(home, "no"), keys, ownBun: true, ...o }); return false; } catch (e) { return /for this computer only, and never a release/.test(e.message); } };
ok(refused({ targets: [native], version: "0.1.99" }) && refused({ targets: ["linux-x64", "darwin-arm64"] }) && refused({ targets: [native === "darwin-x64" ? "linux-x64" : "darwin-x64"] }), "…never for a release, nor for another computer");
ok(spawnSync("git", ["grep", "-l", "own-bun", "--", ".github"], { cwd: new URL("../..", import.meta.url).pathname, encoding: "utf8" }).stdout === "", "…and no workflow uses it");
// (…then the npm packages and the core's crates: each package at its version, the texts whole. The build above has compared
//  the list with what Bun bundled: here it's shown to refuse another version, one not listed, and one no longer there)
{
  const root = fileURLToPath(new URL("../..", import.meta.url)), more = readFileSync(join(root, "host/THIRD-PARTY-NOTICES.txt"), "utf8");
  const { packages } = JSON.parse(readFileSync(join(root, "host/js-dependencies.json"), "utf8"));
  ok(lic.stdout.trimEnd().endsWith(more.trimEnd()) && packages.length > 5 && packages.every((p) => more.includes(`\n${p.name} ${p.version}: `) && more.includes(`\n${p.name} ${p.version} (`)), "…and that of each package in the program", packages.map((p) => p.name));
  const top = join(home, "carried"), put = (p, version = p.version) => { mkdirSync(join(top, p.path), { recursive: true }); writeFileSync(join(top, p.path, "package.json"), JSON.stringify({ name: p.name, version, license: p.license })); };
  mkdirSync(join(top, "host"), { recursive: true });
  for (const f of ["js-dependencies.json", "THIRD-PARTY-NOTICES.txt"]) writeFileSync(join(top, "host", f), readFileSync(join(root, "host", f)));
  for (const p of packages) put(p);
  const files = packages.flatMap((p) => [`${p.path}/index.js`, ...(p.vendored ?? []).map((v) => `${p.path}/_vendor/${v}/a.mjs`)]);
  const says = (list) => { try { checkCarried({ inputs: Object.fromEntries(list.map((f) => [f, {}])) }, "it", top); return "fine"; } catch (e) { return e.message; } };
  const x = { name: "x", version: "1.0.0", license: "MIT", path: "node_modules/x" }, [p] = packages; put(x);
  ok(says(files) === "fine", "the list is what's in it: fine", says(files));
  ok(says([...files, "node_modules/x/a.js"]).includes("x 1.0.0 is in it, and not in the list"), "a package not in the list is refused", says([...files, "node_modules/x/a.js"]));
  ok(says(files.slice(1)).includes(`${p.name} ${p.version} is in the list, and not in it`), "…one that isn't there any more", says(files.slice(1)));
  ok(says([...files, `${p.path}/vendor/y/a.js`]).includes("with y is in it"), "…and a copy of another's code inside one", says([...files, `${p.path}/vendor/y/a.js`]));
  put(p, "99.0.0");
  ok(says(files).includes(`${p.name} 99.0.0 is in it, and not in the list`), "…another version", says(files));
  put(p);
  writeFileSync(join(top, "host/THIRD-PARTY-NOTICES.txt"), more.replace(/js-dependencies\.json [0-9a-f]{16}/, "js-dependencies.json 0123456789abcdef"));
  ok(/isn't made from host\/js-dependencies\.json/.test(says(files)), "…and texts of another list", says(files));
}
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
