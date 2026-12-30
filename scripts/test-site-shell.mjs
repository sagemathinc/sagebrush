// ci: checks.3 order=154
// The hosted site serves every file the service worker precaches (web/site-shell.mjs): checked when web/build.ts
// stages the site and on the release artifact, so a missing katex/ or icons/ fails the build, not the deploy's smoke.
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { missingShell, removeOldBundles, shellFile, swShell } from "../web/site-shell.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
let n = 0;
const ok = (c, name) => (assert.ok(c, name), n++);

ok(shellFile("./") === "index.html" && shellFile("sagebrush-app.js?h=0123456789abcdef") === "sagebrush-app.js" && shellFile("katex/katex.min.css") === "katex/katex.min.css", "a SHELL entry's file: the page, a query dropped");
const shell = ["./", "sagebrush-app.js?h=00", "icons/icon-192.png", "katex/katex.min.css", "katex/fonts/KaTeX_Main-Regular.woff2"];
const have = new Set(["index.html", "sagebrush-app.js"]);
ok(JSON.stringify(missingShell(shell, (f) => have.has(f))) === JSON.stringify(["icons/icon-192.png", "katex/katex.min.css", "katex/fonts/KaTeX_Main-Regular.woff2"]), "the site's missing SHELL files are named (DEV's Dec 5 404s)");
ok(missingShell(shell, () => true).length === 0, "nothing missing when the site has every file");
const sw = `const VERSION = "x";\nconst SHELL = ${JSON.stringify(shell)};\nconst LAZY = [];\n`;
ok(JSON.stringify(swShell(sw)) === JSON.stringify(shell), "sw.js's SHELL is read from its one line");
assert.throws(() => swShell("const LAZY = [];\n"), /no SHELL/); n++;

// (the CLI: exit 1 naming the missing files; 0 when served)
const d = mkdtempSync(join(tmpdir(), "site-shell-"));
writeFileSync(join(d, "sw.js"), sw);
mkdirSync(join(d, "public"));
writeFileSync(join(d, "public", "index.html"), "");
writeFileSync(join(d, "public", "sagebrush-app.js"), "");
const cli = (args) => spawnSync(process.execPath, [join(root, "web", "site-shell.mjs"), ...args], { encoding: "utf8" });
let r = cli([join(d, "sw.js"), join(d, "public")]);
ok(r.status === 1 && /katex\/katex\.min\.css/.test(r.stderr) && /icons\/icon-192\.png/.test(r.stderr), "the CLI refuses a site without katex/ and icons/, naming them");
for (const f of ["icons/icon-192.png", "katex/katex.min.css", "katex/fonts/KaTeX_Main-Regular.woff2"]) { mkdirSync(join(d, "public", f, ".."), { recursive: true }); writeFileSync(join(d, "public", f), ""); }
r = cli([join(d, "sw.js"), join(d, "public")]);
ok(r.status === 0, "the CLI passes a site with every SHELL file");
// (a directory in place of a SHELL file is not served: a static GET of it is a 404)
rmSync(join(d, "public", "icons", "icon-192.png"));
mkdirSync(join(d, "public", "icons", "icon-192.png"));
r = cli([join(d, "sw.js"), join(d, "public")]);
ok(r.status === 1 && /icons\/icon-192\.png/.test(r.stderr), "a directory in place of a SHELL file is refused, named");
// (run from a path with a space: the script still runs as a script, and refuses)
const spaced = join(d, "a b");
mkdirSync(spaced);
copyFileSync(join(root, "web", "site-shell.mjs"), join(spaced, "site-shell.mjs"));
r = spawnSync(process.execPath, [join(spaced, "site-shell.mjs"), join(d, "sw.js"), join(d, "public")], { encoding: "utf8" });
ok(r.status === 1 && /icons\/icon-192\.png/.test(r.stderr), `the CLI at a path with a space still checks and refuses (exit ${r.status})`);
rmSync(d, { recursive: true, force: true });

// (the build copies KaTeX and the icons into the site and checks SHELL)
const build = readFileSync(join(root, "web", "build.ts"), "utf8");
// (built into a folder of an earlier build: its bundle that isn't built any more goes, before the check of what is in
// web/dist and not in SITE_FILES, which it would stop)
const again = mkdtempSync(join(tmpdir(), "site-again-"));
for (const f of ["sagebrush-algos.wasm", "sagebrush-nd.wasm"]) writeFileSync(join(again, f), "");
removeOldBundles(again, (f) => rmSync(f, { force: true }));
removeOldBundles(again, (f) => rmSync(f, { force: true }));
ok(readdirSync(again).join() === "sagebrush-nd.wasm", "an earlier build's bundle is removed, and nothing else");
rmSync(again, { recursive: true, force: true });
const removal = build.indexOf("removeOldBundles(d, (f: string) => rmSync(f, { force: true }))");
ok(/for \(const d of \[DIST, \.\.\.\(hasSite \? \[join\(siteDir, "public"\)\] : \[\]\)\]\) removeOldBundles\(d,/.test(build) && removal < build.indexOf("in web/dist but not in SITE_FILES"), "web/build.ts removes it from web/dist and the site's files, before its check of them");
ok(/if \(hasSite\) for \(const f of KATEX\) copyFileSync\(join\((?:here, "dist"|DIST), f\), join\(siteDir, "public", f\)\);/.test(build) && /if \(hasSite\) for \(const f of ICONS\) copyFileSync\(join\((?:here, "dist"|DIST), f\), join\(siteDir, "public", f\)\);/.test(build), "web/build.ts copies KaTeX's files and the icons into the site");
ok(/const miss = missingShell\(SITE_WORKER\.shell, \(f\) => statSync\(join\(siteDir, "public", f\), \{ throwIfNoEntry: false \}\)\?\.isFile\(\) === true\);\n\s*if \(miss\.length\) throw/.test(build) && build.indexOf("missingShell(SITE_WORKER.shell") > build.indexOf("for (const f of SITE_FILES) {"), "web/build.ts refuses a site without a SHELL file, after the site's files are copied");
// (the release's own check of the hosted copy is pinned by the hosted service's tests, beside its script)
console.log(`site shell: ${n} checks ok`);
