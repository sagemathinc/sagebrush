// Folders that a program makes again (host/src/drive/away-made.ts): clean only where all that lies in one is that program's, as it made it.
// Made-up ones, each like what the program leaves.
//   bun web/cloud/hostdrive/test-away-made.mjs
// ci: checks.1 order=62 runner=bun
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { cargoMade, nodeMade as made, pythonMade } from "../../../host/src/drive/away-made.ts";

const { ok, done } = check("away-made"), root = mkdtempSync(join(tmpdir(), "sbmade-")); process.on("exit", () => rmSync(root, { recursive: true, force: true }));
let nth = 0;
const put = (d, l) => { for (const [f, b] of Object.entries(l)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), b); } }, fresh = (n) => join(root, `p${++nth}`, n);
const says = (r) => (r.clean ? "clean" : r.names.map((n) => `${n.why} ${n.path}`).sort().join(", ")), is = (r, b, what) => ok(says(r) === b, what, says(r));
/** …with the installer's own list as the project's lock file too */
const nodeMade = (d, o) => { for (const [a, b] of [[".package-lock.json", "package-lock.json"], [".pnpm/lock.yaml", "pnpm-lock.yaml"]]) { rmSync(join(d, "..", b), { force: true }); if (existsSync(join(d, a))) copyFileSync(join(d, a), join(d, "..", b)); } return made(d, o); };
/** later than the rest by `s` seconds, as an ordinary change makes it */
const touch = (p, s = 300) => { const t = Date.now() / 1000 + s; utimesSync(p, t, t); };

/** a package's files, and an entry of npm's list for it */
const V = "1.0.0", pack = (at, l = {}) => Object.fromEntries([["package.json", JSON.stringify({ name: at.replace(/^.*node_modules\//, ""), version: V })], ...Object.entries(l)].map(([f, b]) => [`${at}/${f}`, b])), SUM = { version: V, resolved: "https://registry.example/x.tgz", integrity: "sha512-AAAA" };
const npmList = (names, more = {}) => JSON.stringify({ lockfileVersion: 3, packages: { ...Object.fromEntries(names.map((n) => [`node_modules/${n}`, SUM])), ...more } }), ago = (d, s = 1000) => { const t = Date.now() / 1000 - s; execFileSync("find", [d, "(", "-type", "f", "-o", "-type", "d", ")", "-exec", "touch", "-d", `@${t}`, "{}", "+"]); };
const node = (more = {}, names = [], list = {}) => { const d = fresh("node_modules"); put(d, { ".package-lock.json": npmList(["one", "@s/two", "one/node_modules/in", ...names], list), ".cache/x/y": "c", ...pack("one", { "index.js": "1", "lib/a.js": "a", "lib/b.js": "b", "test/node_modules/loose.js": "for its own tests" }), ...pack("@s/two", { "index.js": "2" }), ...pack("one/node_modules/in", { "x.js": "x" }), ...more }); mkdirSync(join(d, ".bin"), { recursive: true }); symlinkSync("../one/index.js", join(d, ".bin/tool")); return d; }, all = { all: true };
{ // ---- node_modules, npm's
  let d = node(); is(await nodeMade(d), "clean", "as it was installed: a tool's cache and what a package carries for its own tests don't count"); is(await nodeMade(d, all), "added .cache", "…where nobody is asked, a cache may have somebody's own in it"); { const a = (await nodeMade(d)).caches.join(); rmSync(join(d, ".cache/x"), { recursive: true }); const b = await nodeMade(d, all); ok(a === ".cache" && b.clean && !b.caches.length, "…it's named for the question, and an empty one isn't", [a, b]); put(d, { ".cache/x/y": "c" }); }
  touch(join(d, ".cache/x/y")); symlinkSync("../lib-of-ours", join(d, "ours")); is(await nodeMade(d), "clean", "a cache that was used since, and a link to a package of the same project");
  appendFileSync(join(d, "one/lib/a.js"), " // patched"); touch(join(d, "one/lib/a.js")); is(await nodeMade(d), "changed one/lib/a.js", "one line patched");
  touch(join(d, "@s/two/index.js"), 30); is(await nodeMade(d), "changed one/lib/a.js", "within the minute of its package: not a change");
  put(d, { ...pack("three", { "index.js": "3" }), ".package-lock.json": npmList(["one", "@s/two", "one/node_modules/in", "three"]) }); for (const f of ["three/package.json", "three/index.js", ".package-lock.json"]) touch(join(d, f), 900); is(await nodeMade(d), "changed one/lib/a.js", "patched, and then another package installed: it's seen still, and the new one isn't called changed");
  d = node(); put(d, { "one/notes.txt": "mine" }); touch(join(d, "one/notes.txt")); is(await nodeMade(d), "changed one/notes.txt", "a new file in a package");
  d = node(); put(d, { "one/notes.txt": "mine" }); touch(join(d, "one/notes.txt"), -5000); is(await nodeMade(d), "changed one/notes.txt", "one brought from elsewhere with its older date");
  d = node({ "mine/plan.txt": "mine", "@s/readme.txt": "mine", "loose.txt": "mine", ".hidden/x": "mine", "one/node_modules/bare/x.js": "mine" }); is(await nodeMade(d), "added .hidden, added @s/readme.txt, added loose.txt, added mine, added one/node_modules/bare", "a file or a folder that is no package's");
  d = node(); for (const f of ["one/package.json", "one/lib/a.js"]) touch(join(d, f)); ok(says(await nodeMade(d)).includes("changed one/lib/a.js"), "a file changed together with its package.json: by the middle time of the package", says(await nodeMade(d)));
  d = node(); for (const f of ["@s/two/package.json", "@s/two/index.js"]) touch(join(d, f)); is(await nodeMade(d), "changed @s/two", "a whole package put in the other's place: by the installer's record");
  put(d, { ".modules.yaml": "x" }); touch(join(d, ".modules.yaml"), 900); is(await nodeMade(d), "changed @s/two", "two installers' records: the earlier one counts");
  rmSync(join(d, ".modules.yaml")); rmSync(join(d, ".package-lock.json")); ok(says(await nodeMade(d)).includes("record ."), "no record of the install, and no list: not clean"); put(d, { ".yarn-integrity": "{}" }); ok(!(await nodeMade(d)).clean, "…nor with one that doesn't name what lies where");
  d = node(); symlinkSync(root, join(d, "linked")); symlinkSync("index.js", join(d, "one/alias.js")); symlinkSync("../lib-of-ours", join(d, "one/node_modules/near")); symlinkSync(root, join(d, "one/node_modules/far")); is(await nodeMade(d), "added linked, added one/alias.js, added one/node_modules/far", "a folder of the person's own, linked in from outside the project, and a link in a package");
  d = node(); await Bun.sleep(500); writeFileSync(join(d, "one/index.js"), "changed"); const t0 = lstatSync(join(d, "one/package.json")).mtimeMs / 1000; utimesSync(join(d, "one/index.js"), t0, t0); is(await nodeMade(d, { grace: 250 }), "changed one/index.js", "changed, and its date set back: by the second time that a file has");
  d = node(); for (const f of ["index.js", "lib/a.js", "lib/b.js", "test/node_modules/loose.js"]) touch(join(d, "one", f)); ok(says(await nodeMade(d)).startsWith("changed one, changed one/index.js, changed one/lib/a.js, changed one/lib/b.js, "), "most files of a package changed: by its package.json, and the record", says(await nodeMade(d)));
  d = node({ "@s/two/b.js": "2", "@s/two/c.js": "2" }); touch(join(d, "@s/two/package.json"), 50); for (const f of ["index.js", "b.js", "c.js"]) touch(join(d, "@s/two", f), 100); is(await nodeMade(d), "changed @s/two", "most files later than the installer's record, though its package.json is within the minute");
  d = node(); execFileSync("mkfifo", [join(d, "one/pipe")]); is(await nodeMade(d), "added one/pipe", "what's no file, folder or link");
}
{ // ---- a person's own work that times alone don't tell
  let d = node(); ago(d); touch(join(d, "one/lib/a.js"), 0); is(await nodeMade(d), "changed one/lib/a.js", "patched long after the install"); const two = join(root, `copy${nth}/node_modules`); mkdirSync(dirname(two)); execFileSync("cp", ["-a", d, two]); is(await nodeMade(two), "changed one/lib/a.js", "…and the project copied with its dates: still"); execFileSync("chmod", ["-R", "g+w", d]); is(await nodeMade(d), "changed one/lib/a.js", "…and all its rights changed: still");
  d = node(pack("mylib", { "index.js": "own work" })); touch(join(d, ".package-lock.json"), 900); is(await nodeMade(d), "added mylib", "an own package moved in, and another installed after it: it isn't on the installer's list");
  d = node({ ...pack("file", { "x.js": "1" }), ...pack("git", { "x.js": "1" }), ...pack("part", { "x.js": "1" }), ...pack("bare", { "x.js": "1" }) }, [], { "node_modules/bare": { version: V, resolved: SUM.resolved }, "node_modules/file": { ...SUM, resolved: "file:../x.tgz" }, "node_modules/git": { version: V, resolved: "git+ssh://x/y.git#1" }, "node_modules/part": { version: V, inBundle: true } }); is(await nodeMade(d), "added bare, added file, added git, added part", "on the list, but from a file of the person's, or without a sum");
  d = node({ ...pack("one/node_modules/part", { "x.js": "1" }) }, [], { "node_modules/one/node_modules/part": { version: V, inBundle: true } }); is(await nodeMade(d), "clean", "one that a package brings with it");
  d = node(); put(d, { "@s/two/package.json": JSON.stringify({ name: "@s/two", version: "1.0.1-mine" }) }); is(await nodeMade(d), "added @s/two", "another version than the list has");
  d = node({ ".bin/deploy": "#!/bin/sh\nmine" }); is(await nodeMade(d), "added .bin/deploy", "an own script among what starts commands");
  const like = "#!/bin/sh\nbasedir=.\nexec node  \"$basedir/../one/index.js\" \"$@\"\n"; d = node({ ".bin/a": like, ".bin/b": like }); is(await nodeMade(d), "added .bin/a, added .bin/b", "…two of one form, where the installer makes links");
  d = fresh("node_modules"); put(d, { ".modules.yaml": "x", "../lib/x": "1" }); symlinkSync("../lib", join(d, "lib")); is(await nodeMade(d), "record .", "links alone, and no list");
}
{ // ---- the project's lock file has to name each package, and what came or went in a package
  const GONE = (d) => rmSync(join(d, "one/lib/b.js")), up = (d, l) => put(join(d, ".."), l), LOCK = (names, at = "") => JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(names.map((n) => [`${at}node_modules/${n}`, SUM])) }), NAMES = ["one", "@s/two", "one/node_modules/in"];
  const none = async (d, what) => { const r = await made(d); ok(!r.clean && says(r).endsWith("record ."), what, says(r)); };
  let d = node(); await none(d, "no lock file"); up(d, { "package-lock.json": LOCK(NAMES) }); is(await made(d), "clean", "one that names all"); rmSync(join(d, "../package-lock.json"));
  up(d, { "../package-lock.json": LOCK(NAMES, `p${nth}/`) }); is(await made(d), "clean", "…also one further up, for several projects"); up(d, { ".git/HEAD": "x" }); await none(d, "…but not from outside its repository"); is(await made(d, { lock: join(root, "package-lock.json") }), "clean", "…unless it's named"); rmSync(join(root, "package-lock.json"));
  const by = join(root, `moved${nth}`); up(d, { "package-lock.json": LOCK(NAMES) }); execFileSync("mv", [d, by]); is(await made(by, { was: d }), "clean", "moved since: by where it lay");
  d = node(pack("extra", { "x.js": "1" }), ["extra"]); up(d, { "package-lock.json": LOCK(NAMES) }); is(await made(d), "added extra", "one that was installed by hand: on the installer's list alone");
  up(d, { "package-lock.json": JSON.stringify({ packages: { ...JSON.parse(LOCK([...NAMES, "extra"])).packages, "node_modules/extra": { ...SUM, version: "2.0.0" } } }) }); is(await made(d), "added extra", "…or there in another version");
  d = node(); ago(d); is(await nodeMade(d), "clean", "installed a while ago"); GONE(d); is(await nodeMade(d), "changed one/lib", "a file taken out of a package: by its folder");
  const late = async (f) => { const d = node(); await Bun.sleep(500); f(d); touch(join(d, ".package-lock.json"), 900); return nodeMade(d, { grace: 250 }); };
  is(await late(GONE), "changed one/lib", "…and another package installed after that");
  is(await late((d) => put(d, { ...pack("@s/two/node_modules/new", { "x.js": "1" }), ".package-lock.json": npmList([...NAMES, "@s/two/node_modules/new"]) })), "clean", "the installer put a package into another's own node_modules later: that's no change of it");
}
{ // ---- pnpm: its files have second names in a store, and what starts a command is a file
  const shim = (to, more = "") => `#!/bin/sh\nbasedir=$(dirname "$0")\n${more}if [ -x "$basedir/node" ]; then\n  exec "$basedir/node"  "$basedir/${to}" "$@"\nelse\n  exec node  "$basedir/${to}" "$@"\nfi\n`, at = ".pnpm/one@1.0.0/node_modules/one", LIST = (l) => `lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\npackages:\n\n${l.map(([n, r]) => `  ${n}:\n    resolution: {${r}}\n    hasBin: true\n`).join("\n")}\nsnapshots:\n\n  own@1.0.0:\n    resolution: {integrity: sha512-A}\n`;
  const pnpm = (more = {}, list = []) => { const d = fresh("node_modules"), S = join(root, `store${nth}`); put(S, { a: JSON.stringify({ name: "one", version: V }), b: "1" }); mkdirSync(join(d, at), { recursive: true }); for (const f of ["a", "b"]) utimesSync(join(S, f), 1.6e9, 1.6e9); utimesSync(join(S, "b"), 1.5e9, 1.5e9);
    linkSync(join(S, "a"), join(d, at, "package.json")); linkSync(join(S, "b"), join(d, at, "index.js")); symlinkSync(at, join(d, "one"));
    put(d, { ".modules.yaml": "x", ".pnpm/lock.yaml": LIST([["one@1.0.0", "integrity: sha512-A"], ["'@s/two@1.0.0'", "integrity: sha512-A"], ["near@1.0.0", "integrity: sha512-A, tarball: file:near.tgz"], ["git@1.0.0", "commit: 1, repo: x"], ...list]), ...pack(".pnpm/@s+two@1.0.0_one@1.0.0/node_modules/@s/two", { "x.js": "1" }), ".bin/one": shim("../one/index.js"), ".pnpm/one@1.0.0/node_modules/one/node_modules/.bin/two": shim("../../../../x/two.js"), ...more }); return { d, S }; };
  const { d, S } = pnpm(); is(await nodeMade(d), "clean", "files with a second name in the store, one of them from an earlier package, links to them, and the files that start commands"); await Bun.sleep(400); linkSync(join(S, "b"), join(S, "c"));
  is(await nodeMade(d, { grace: 200 }), "clean", "another project gets the same file from the store: no change here");
  writeFileSync(join(d, at, "index.js"), "patched"); is(await nodeMade(d), `changed ${at}/index.js`, "patched in place");
  { const e = pnpm().d; for (const f of ["index.js", "package.json"]) touch(join(e, at, f)); for (const f of [".modules.yaml", ".pnpm/lock.yaml"]) touch(join(e, f), 900); is(await nodeMade(e), `changed ${at}/index.js, changed ${at}/package.json`, "…together with its package.json, and another package installed after it: by the time of the package's folder"); }
  { const e = pnpm().d; ago(join(e, ".pnpm/one@1.0.0/node_modules")); rmSync(join(e, at, "index.js")); for (const f of [".modules.yaml", ".pnpm/lock.yaml"]) touch(join(e, f), 900); is(await nodeMade(e), `changed ${at}`, "a file taken out, and another package installed after it: by the folder that the package lies in"); }
  { const e = pnpm().d; put(join(e, ".."), { "pnpm-lock.yaml": LIST([["one@1.0.0", "integrity: sha512-A"]]) }); is(await made(e), "added .pnpm/@s+two@1.0.0_one@1.0.0/node_modules/@s/two", "one that the project's lock file doesn't name"); }
  const own = pnpm({ ...pack(".pnpm/own@1.0.0/node_modules/own", { "x.js": "1" }), ...pack(".pnpm/near@1.0.0/node_modules/near", {}), ...pack(".pnpm/git@1.0.0/node_modules/git", {}), ...pack("top", {}), ...pack(`${at}/node_modules/in`, {}), ...pack(".pnpm/one@1.0.0/node_modules/other", {}) }).d;
  is(await nodeMade(own), `added .pnpm/git@1.0.0/node_modules/git, added .pnpm/near@1.0.0/node_modules/near, added .pnpm/one@1.0.0/node_modules/other, added ${at}/node_modules/in, added .pnpm/own@1.0.0/node_modules/own, added top`.split(", ").sort().join(", "), "packages that aren't among those of its list, or come from a file or a git repository");
  const b = pnpm({ ".bin/deploy": "#!/bin/sh\nmine", ".bin/more": shim("../one/index.js", "export KEY=1\n"), ".bin/out": shim("../../../elsewhere/x.js"), ".bin/late": shim("../one/index.js") }).d; touch(join(b, ".bin/late")); is(await nodeMade(b), "added .bin/deploy, added .bin/more, added .bin/out, changed .bin/late", "an own script, one with a line of one's own, one that starts something outside the project, and one that's later");
}
{ // ---- Python
  const sum = (b) => createHash("sha256").update(b).digest("base64url"), S = "lib/python3.14/site-packages", env = () => { const d = fresh(".venv"), files = { "one/__init__.py": "1", "one/b.py": "2", "odd, name.py": "3", "../../../bin/one": "#!python" };
    put(join(d, S), { ...files, "one/__pycache__/b.cpython-314.pyc": "c", "one/__pycache__/b.cpython-314.opt-1.pyc": "c", "one-1.dist-info/RECORD": [...Object.entries(files).map(([f, b]) => `${/,/.test(f) ? `"${f}"` : f},sha256=${sum(b)},${b.length}`), "one/__pycache__/b.cpython-314.pyc,,", "one-1.dist-info/RECORD,,", ""].join("\r\n") });
    put(d, { "pyvenv.cfg": "home = /usr/bin", "bin/activate": "x", "bin/activate.fish": "x", ".gitignore": "*" }); symlinkSync("/usr/bin/python3", join(d, "bin/python3")); symlinkSync("lib", join(d, "lib64")); return d; };
  let d = env(); is(await pythonMade(d), "clean", "each file as its package's list has it, and what Python wrote beside the sources");
  put(join(d, S), { "one/b.py": "9" }); utimesSync(join(d, S, "one/b.py"), 1e9, 1e9); is(await pythonMade(d), `changed ${S}/one/b.py`, "one changed, of the same length, with its date set back");
  d = env(); put(join(d, S), { "mine.py": "m", "one/__pycache__/gone.cpython-314.pyc": "c" }); put(d, { "bin/run": "mine", "data.csv": "1" }); symlinkSync(root, join(d, "data")); is(await pythonMade(d), `added bin/run, added data, added data.csv, added ${S}/mine.py, added ${S}/one/__pycache__/gone.cpython-314.pyc`, "what no package's list has, also what was made of a source that's gone");
  d = env(); appendFileSync(join(d, "bin/activate"), "export KEY=1"); touch(join(d, "bin/activate")); is(await pythonMade(d), "changed bin/activate", "own lines in what starts it"); { const two = join(root, `copy${nth}`); execFileSync("cp", ["-a", d, two]); is(await pythonMade(two), "changed bin/activate", "…and the environment copied with its dates: still"); }
  d = env(); touch(join(d, "pyvenv.cfg")); is(await pythonMade(d), "changed pyvenv.cfg", "its settings changed since"); d = env(); await Bun.sleep(400); writeFileSync(join(d, "bin/activate"), "y"); const t1 = lstatSync(join(d, "pyvenv.cfg")).mtimeMs / 1000; utimesSync(join(d, "bin/activate"), t1, t1); is(await pythonMade(d, { grace: 200 }), "changed bin/activate", "…with its date set back");
  d = env(); for (const f of ["bin/activate", "bin/activate.fish", "bin/python3"]) rmSync(join(d, f)); is(await pythonMade(d), "record pyvenv.cfg", "nothing to tell when it was made");
  d = env(); put(join(d, S), { "one-1.dist-info/direct_url.json": "{}" }); appendFileSync(join(d, S, "one-1.dist-info/RECORD"), `one-1.dist-info/direct_url.json,sha256=${sum("{}")},2\n`); is(await pythonMade(d), `added ${S}/one-1.dist-info`, "a package that was installed from a folder of the person's");
  d = env(); rmSync(join(d, S, "one-1.dist-info"), { recursive: true }); ok(!(await pythonMade(d)).clean, "a package without a list"); rmSync(join(d, "pyvenv.cfg")); is(await pythonMade(d), "record .", "not an environment");
  d = env(); put(join(d, S), { "old.py": "1", "old-1.dist-info/RECORD": "old.py,md5=abc,1\nold-1.dist-info/RECORD,,\n" }); is(await pythonMade(d), `record ${S}/old.py`, "a list with sums of a kind that isn't known here");
}
{ // ---- cargo's target
  const H = "0123456789abcdef", target = () => { const d = fresh("target"); put(d, { "CACHEDIR.TAG": "Signature: 8a477f597d28d172789f06886806bc55\\n# This file is a cache directory tag created by cargo.", ".rustc_info.json": "{}" });
    for (const p of ["debug", "wasm32-unknown-unknown/release"]) { put(join(d, p), { ".cargo-lock": "", [`.fingerprint/one-${H}/lib-one`]: "x", [`deps/one-${H}`]: "binary", [`deps/one-${H}.d`]: "x", [`deps/libone-${H}.rlib`]: "x", "deps/web_part.wasm": "w", "deps/web_part.d": "x", [`build/two-${H}/out/made.rs`]: "x", "incremental/one-30f332z902dwa/s-x/q.bin": "x", "one.d": "x" }); linkSync(join(d, p, `deps/one-${H}`), join(d, p, "one")); }
    mkdirSync(join(d, "tmp")); return d; };
  let d = target(); is(await cargoMade(d), "clean", "what cargo makes, by its names, also for another machine");
  put(d, { "notes.txt": "mine", "debug/result.csv": "mine", "debug/deps/plan.md": "mine", "debug/build/mine/x": "mine", "debug/out/x": "mine", "wasm32-unknown-unknown/x.txt": "mine", "criterion/report": "a bench's" });
  is(await cargoMade(d), "added criterion, added debug/build/mine, added debug/deps/plan.md, added debug/out, added debug/result.csv, added notes.txt, added wasm32-unknown-unknown/x.txt", "a person's file in target, in debug and further down");
  d = target(); rmSync(join(d, "debug/one")); put(d, { "debug/one": "mine by the same name" }); ok(!(await cargoMade(d)).clean, "a file by the name of what was built, but another");
  d = target(); rmSync(join(d, "CACHEDIR.TAG")); is(await cargoMade(d), "record .", "a folder that's only called target");
  put(d, { "CACHEDIR.TAG": "Signature: 8a477f597d28d172789f06886806bc55\n# by another program" }); is(await cargoMade(d), "record .", "another program's cache");
  d = target(); put(root, { "own.txt": "mine" }); linkSync(join(root, "own.txt"), join(d, "debug/own.txt")); put(d, { "debug/deps/lone.wasm": "mine" }); is(await cargoMade(d), "added debug/deps/lone.wasm, added debug/own.txt", "a person's file that has a second name elsewhere, and a library without the list of its sources");
}
done();
