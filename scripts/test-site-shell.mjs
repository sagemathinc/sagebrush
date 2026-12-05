// ci: checks.3 order=154
// The hosted site serves every file the service worker precaches (web/site-shell.mjs): checked when web/build.ts
// stages the site and on the release artifact, so a missing katex/ or icons/ fails the build, not the deploy's smoke.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { missingShell, shellFile, swShell } from "../web/site-shell.mjs";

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
rmSync(d, { recursive: true, force: true });

// (the build copies KaTeX and the icons into the site and checks SHELL; the release checks it again)
const build = readFileSync(join(root, "web", "build.ts"), "utf8"), release = readFileSync(join(root, "web", "cloud", "deploy", "build-release.sh"), "utf8");
ok(/if \(hasSite\) for \(const f of KATEX\) copyFileSync\(join\(here, "dist", f\), join\(siteDir, "public", f\)\);/.test(build) && /if \(hasSite\) for \(const f of ICONS\) copyFileSync\(join\(here, "dist", f\), join\(siteDir, "public", f\)\);/.test(build), "web/build.ts copies KaTeX's files and the icons into the site");
ok(/const miss = missingShell\(SHELL, \(f\) => existsSync\(join\(siteDir, "public", f\)\)\);\n\s*if \(miss\.length\) throw/.test(build) && build.indexOf("missingShell(SHELL") > build.indexOf("for (const f of SITE_FILES) {"), "web/build.ts refuses a site without a SHELL file, after the site's files are copied");
ok(/node web\/site-shell\.mjs web\/dist\/sw\.js web\/cloud\/site\/public \|\| die/.test(release) && release.indexOf("node web/site-shell.mjs") > release.indexOf("node web/cloud/prepare-site.mjs"), "the release checks the hosted site's copy after prepare-site");
console.log(`site shell: ${n} checks ok`);
