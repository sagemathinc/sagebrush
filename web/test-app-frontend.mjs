// ci: checks.3 order=30
// The desktop app's page (app/build-frontend.mjs) builds from web/dist with
// every file its worker needs, the pinned zone data's included, and its check
// fails on what does not match: a file in lib/tzdata the worker does not name,
// a zone file whose bytes are not those its index names, a missing index, the
// same for the packs' files in lib/algos, an unknown directory in lib/. (ci.yml's app check, run by the VM CI too: a
// lib/tzdata the check did not know failed only GitHub's app workflow.)
// Build web/dist first: bun web/build.ts
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const script = join(here, "..", "app", "build-frontend.mjs");
let failures = 0;
const ok = (cond, name) => { console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; };

const built = execFileSync(process.execPath, [script], { encoding: "utf8" });
ok(/its zone data's index and \d+ packs for \d+ zones/.test(built), "app/dist builds, with the zone data checked: " + built.trim());
const tz = join(here, "..", "app", "dist", "lib", "tzdata");
const files = readdirSync(tz);
ok(files.some((f) => /^index-[0-9a-f]{64}\.json$/.test(f)) && files.filter((f) => f.endsWith(".tzif")).length >= 5, `app/dist/lib/tzdata has the index and the zone files (${files.length} files)`);

// The Terminal's shell worker in the app: the app serves it with the site's own policy (web/csp-policy.mts
// shellWorkerPolicy: no fetch/XHR/WebSocket connections, no further workers, module scripts only from 'self'
// and blob:), from lib.rs's SHELL_WORKER_CSP, on its exact path
// (a closed grammar: the array holds string literals only, so no element the parse can't read drops out unseen;
// anything else, a constant, a template, a spread, and there is no policy to compare: R-380-1)
const policyOf = (mts) => {
  const m = /export function shellWorkerPolicy\(\): string \{\s*return \[([^\]]*)\]\.join\("; "\);\s*\}/.exec(mts);
  if (!m || !/^\s*"[^"\\]*"(?:\s*,\s*"[^"\\]*")*\s*,?\s*$/.test(m[1])) return null;
  return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]).join("; ");
};
// (lib.rs is compared line by line without its indentation, which says nothing)
const flat = (rs) => rs.replace(/\n[ \t]+/g, "\n");
const appServes = (rs, policy) => !!policy && /const SHELL_WORKER_CSP: &str = "([^"]*)";/.exec(rs)?.[1] === policy &&
  flat(rs).includes(`if path == "/shell/worker-boot.js" {\nheaders.retain(|(h, _)| *h != "Content-Security-Policy");\nheaders.push(("Content-Security-Policy", SHELL_WORKER_CSP.into()));`);
const libRs = readFileSync(join(here, "..", "app", "src-tauri", "src", "lib.rs"), "utf8");
const policyMts = readFileSync(join(here, "csp-policy.mts"), "utf8");
const policy = policyOf(policyMts);
ok(policyOf(policyMts.replace(`"connect-src 'none'",`, "CONNECT,")) === null && policyOf(policyMts.replace(`"connect-src 'none'",`, "`connect-src 'none'`,")) === null &&
  policyOf(policyMts.replace(`"connect-src 'none'",`, `"connect-src 'none'", ...more,`)) === null, "a shell worker policy with an element other than a string literal: no policy read (a constant, a template, a spread)");
ok(!!policy && /connect-src 'none'/.test(policy) && appServes(libRs, policy), "the app serves shell/worker-boot.js with the site's shell worker policy (lib.rs = csp-policy.mts)");
// (an example's page in File > Examples…'s sandboxed iframe, an opaque origin, loads KaTeX cross-origin: the app's
// server gives /katex/* and /examples/* CORP, as web/_headers does on the site)
const corp = (rs) => /if path\.starts_with\("\/katex\/"\) \|\| path\.starts_with\("\/examples\/"\) \|\| path == "\/sagebrush-ipc-probe\.js" \{\s*headers\.push\(\("Cross-Origin-Resource-Policy", "cross-origin"\.into\(\)\)\);/.test(rs);
ok(corp(libRs) && /^\/katex\/\*\n  Cross-Origin-Resource-Policy: cross-origin$/m.test(readFileSync(join(here, "_headers"), "utf8")), "the app serves /katex/* and /examples/* with Cross-Origin-Resource-Policy: cross-origin, as the site does /katex/* (web/_headers)");
ok(!corp(libRs.replace('"/katex/"', '"/kat/"')) && !corp(libRs.replace('"cross-origin".into()', '"same-origin".into()')), "a lib.rs rule on another path, or another policy: refused");
ok(!appServes(libRs.replace("connect-src 'none'; ", ""), policy) && !appServes(libRs.replace(`path == "/shell/worker-boot.js"`, `path == "/shell/worker.js"`), policy),
  "a lib.rs policy other than the site's, or on another path: refused");

// The app's pages' policy (A4: app/page-csp.ts writes it into app/dist/page-csp.json, lib.rs serve_page sends it with
// every page, and the page has no window.__TAURI__ global, tauri.conf.json): the notebook page's is exactly the
// site's (web/dist/_headers' "/") with Tauri's IPC, its inline scripts' hashes the same; any other page with none
// gets the policy without a hash; the server sends it with every HTML response; the desktop app has no IPC global,
// the phone apps keep theirs (their pages use its fs and dialog plugins)
const policies = JSON.parse(readFileSync(join(here, "..", "app", "dist", "page-csp.json"), "utf8"));
const siteRoot = /^\/\n  Content-Security-Policy: ([^\n]*)$/m.exec(readFileSync(join(here, "dist", "_headers"), "utf8"))?.[1];
const IPC = " ipc: http://ipc.localhost";
ok(!!siteRoot && policies["index.html"] === siteRoot.replace(/(connect-src [^;]*)/, `$1${IPC}`), "the app's notebook page has the site's policy, its scripts' hashes the same, with Tauri's IPC");
ok(!!siteRoot && !policies["*"].includes("sha256-") && policies["*"] === siteRoot.replace(/ 'sha256-[^']*'/g, "").replace(/(connect-src [^;]*)/, `$1${IPC}`), "a page with no entry: the same policy without a hash");
ok(!Object.keys(policies).some((k) => k.startsWith("signer/")), "the approvals window's pages aren't the server's (signer/, its own policy)");
// (the packaged output shell's script hash, which the site's policies list on every page that shows outputs, web/csp.ts:
// on every app page as well, merged and sorted as the site's; "*" without; a file that isn't one hash refused)
{
  const shell = "'sha256-" + "A".repeat(43) + "='";
  const bad = join(mkdtempSync(join(tmpdir(), "sb-app-shell-hash-")), "shell-script-hash");
  writeFileSync(bad, "not a hash\n");
  const probe = spawnSync("bun", ["-e", `import { pagePolicies, outputShellHashes } from ${JSON.stringify(join(here, "..", "app", "page-csp.ts"))};
    const dir = ${JSON.stringify(join(here, "..", "app", "dist"))};
    let refused = false; try { outputShellHashes(${JSON.stringify(bad)}); } catch { refused = true; }
    console.log(JSON.stringify({ with: pagePolicies(dir, [${JSON.stringify(shell)}]), without: pagePolicies(dir, []), refused }));`], { encoding: "utf8", maxBuffer: 64 << 20 });
  rmSync(join(bad, ".."), { recursive: true, force: true });
  let r = null;
  try { r = JSON.parse(probe.stdout); } catch {}
  const pages = r ? Object.keys(r.with).filter((k) => k !== "*") : [];
  const sortedIn = (p) => { const h = /script-src 'self' 'wasm-unsafe-eval' ([^;]*)/.exec(p)?.[1]?.split(" ") ?? []; return h.includes(shell) && h.join(" ") === [...h].sort().join(" "); };
  ok(!!r && pages.length > 0 && pages.every((k) => sortedIn(r.with[k])) && !r.with["*"].includes(shell) && pages.every((k) => r.without[k] === r.with[k].replace(" " + shell, "").replace("'wasm-unsafe-eval' " + shell, "'wasm-unsafe-eval'")) && r.refused,
    `the output shell's script hash on every app page, sorted in, not on "*"; without it each page's policy as before; a bad hash file refused: ${r ? pages.length + " pages" : probe.stderr.slice(0, 300)}`);
}
// (by the response's type, PageCsp::for_response: an HTML page its own policy; an SVG or XML document the one that runs
// nothing; anything else none, lib.rs's own test covers each.  The type is served_type's, Tauri's guess with an XML
// document's corrected (#4117): the response's Content-Type and its policy are both read from it, never Tauri's guess)
const sendsCsp = (rs) => flat(rs).includes(`let mime = served_type(&path, &asset.mime_type, &asset.bytes);\nlet mut headers = vec![("Content-Type", mime.clone())];`) &&
  flat(rs).includes(`if let Some(policy) = csp.for_response(&path, &mime) {\nheaders.push(("Content-Security-Policy", policy.to_string()));`) &&
  flat(rs).includes(`if m == "text/html" {\nSome(self.of(path))`) &&
  rs.includes(`let csp = PageCsp::from_json(&assets.get("/page-csp.json".into())`);
ok(sendsCsp(libRs) && !sendsCsp(libRs.replace(`m == "text/html"`, `m == "text/plain"`)) && !sendsCsp(libRs.replace(`csp.for_response(&path, &mime)`, `csp.for_response("/", &mime)`)) &&
  !sendsCsp(libRs.replace(`csp.for_response(&path, &mime)`, `csp.for_response(&path, &asset.mime_type)`)) &&
  !sendsCsp(libRs.replace(`vec![("Content-Type", mime.clone())]`, `vec![("Content-Type", asset.mime_type.clone())]`)) &&
  !sendsCsp(libRs.replace(`served_type(&path, &asset.mime_type, &asset.bytes)`, `asset.mime_type.clone()`)),
  "the app's server sends each page its policy (lib.rs), by the type served_type gives it, and a change to it is seen");
const conf = (p) => JSON.parse(readFileSync(join(here, "..", "app", "src-tauri", p), "utf8"));
ok(conf("tauri.conf.json").app.withGlobalTauri === false && conf("tauri.android.conf.json").app.withGlobalTauri === true && conf("tauri.ios.conf.json").app.withGlobalTauri === true,
  "no window.__TAURI__ in the desktop app's pages (tauri.conf.json); the phone apps keep it");

// The page's capability (app/src-tauri/capabilities/default.json, for the page's exact origin only, nav.rs): only the
// commands the page calls.  Each allow-<command> is called by name somewhere in the page's code (web/, and the app's
// settings script, which runs in each page); and of Tauri's own, only listening to events and the window's title
// (the page's event listeners, web/tauri-ipc.ts; File > Open's title), never core:default (paths, app and window
// details, menus) or a plugin's
const capability = conf(join("capabilities", "default.json"));
const pageCode = (() => {
  const out = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (!["dist", "node_modules"].includes(e.name)) walk(p); } else if (/\.(m?[jt]s|html)$/.test(e.name) && !/^test-/.test(e.name)) out.push(readFileSync(p, "utf8")); } };
  walk(here);
  out.push(readFileSync(join(here, "..", "app", "src-tauri", "src", "settings-init.js"), "utf8"));
  return out.join("\n");
})();
const called = (cmd) => new RegExp(`invoke\\(\\s*"${cmd.replace(/[|]/g, "\\|")}"`).test(pageCode);
const unused = capability.permissions.filter((p) => typeof p === "string" && p.startsWith("allow-")).map((p) => p.slice(6).replace(/-/g, "_")).filter((c) => !called(c));
ok(unused.length === 0, `every command the page's capability allows is one the page calls${unused.length ? ": not called: " + unused.join(", ") : ""}`);
const core = capability.permissions.filter((p) => typeof p !== "string" || !p.startsWith("allow-"));
ok(JSON.stringify(core) === JSON.stringify(["core:event:allow-listen", "core:event:allow-unlisten", "core:window:allow-set-title"]) && called("plugin:event|listen") && called("plugin:event|unlisten") && called("plugin:window|set_title"),
  "of Tauri's own, only listening to events and the window's title, each called: " + JSON.stringify(core));

// (each change on a copy, undone after)
const dir = mkdtempSync(join(tmpdir(), "sb-app-frontend-"));
try {
  const copy = join(dir, "dist");
  cpSync(join(here, "..", "app", "dist"), copy, { recursive: true });
  const check = () => { const r = spawnSync(process.execPath, [script, "--check", copy], { encoding: "utf8" }); return { status: r.status, out: r.stdout + r.stderr }; };
  ok(check().status === 0, "the copy passes the check");
  const ctz = join(copy, "lib", "tzdata");
  const index = readdirSync(ctz).find((f) => f.startsWith("index-"));
  const zone = readdirSync(ctz).find((f) => f.endsWith(".tzif"));

  writeFileSync(join(ctz, "extra.tzif"), "TZif");
  let r = check();
  ok(r.status === 1 && r.out.includes("lib/tzdata/extra.tzif: in app/dist but not the worker's"), "a file in lib/tzdata the worker does not name: refused");
  rmSync(join(ctz, "extra.tzif"));

  const jit = readdirSync(join(copy, "lib")).find(f => /^mod-jit\.pre\.[0-9a-f]{16}\.json$/.test(f));
  const compiler = readFileSync(join(copy, "lib", jit));
  writeFileSync(join(copy, "lib", jit), "null");
  r = check();
  ok(r.status === 1 && r.out.includes(`lib/${jit}: not the bytes the worker was built with`), "a modified JIT compiler chunk: refused");
  writeFileSync(join(copy, "lib", jit), compiler);

  const bytes = readFileSync(join(ctz, zone));
  writeFileSync(join(ctz, zone), Buffer.concat([bytes, Buffer.from([0])]));
  r = check();
  ok(r.status === 1 && r.out.includes(`lib/tzdata/${zone} (`) && r.out.includes("not the bytes the zone data's index names"), "a zone file with other bytes: refused");
  writeFileSync(join(ctz, zone), bytes);

  rmSync(join(ctz, zone));
  r = check();
  ok(r.status === 1 && r.out.includes(`lib/tzdata/${zone} (`) && r.out.includes("missing from app/dist"), "a zone file missing: refused");
  writeFileSync(join(ctz, zone), bytes);

  renameSync(join(ctz, index), join(dir, index));
  r = check();
  ok(r.status === 1 && r.out.includes(`lib/tzdata/${index}: missing from app/dist`), "the zone data's index missing: refused");
  renameSync(join(dir, index), join(ctz, index));

  // (the packs' files, lib/algos: their index, an area's module, a Python file)
  const calgos = join(copy, "lib", "algos"), packIndex = readdirSync(calgos).find((f) => f.startsWith("index-"));
  const packNames = JSON.parse(readFileSync(join(calgos, packIndex), "utf8"));
  for (const [what, f] of [["an area's module", `${Object.values(packNames.areas)[0]}.wasm`], ["a pack's Python file", `${Object.values(packNames.python)[0]}.json`]]) {
    const was = readFileSync(join(calgos, f));
    writeFileSync(join(calgos, f), Buffer.concat([was, Buffer.from([32])]));
    r = check();
    ok(r.status === 1 && r.out.includes(`lib/algos/${f} (`) && r.out.includes("not the bytes the packs' index names"), `${what} with other bytes: refused`);
    rmSync(join(calgos, f));
    r = check();
    ok(r.status === 1 && r.out.includes(`lib/algos/${f} (`) && r.out.includes("missing from app/dist"), `${what} missing: refused`);
    writeFileSync(join(calgos, f), was);
  }
  const packBytes = readFileSync(join(calgos, packIndex));
  writeFileSync(join(calgos, packIndex), Buffer.concat([packBytes, Buffer.from([32])]));
  r = check();
  ok(r.status === 1 && r.out.includes(`lib/algos/${packIndex}: not the bytes the worker was built with`), "the packs' index with other bytes: refused");
  rmSync(join(calgos, packIndex));
  r = check();
  ok(r.status === 1 && r.out.includes(`lib/algos/${packIndex}: missing from app/dist`), "the packs' index missing: refused");
  writeFileSync(join(calgos, packIndex), packBytes);
  writeFileSync(join(calgos, "extra.wasm"), "");
  r = check();
  ok(r.status === 1 && r.out.includes("lib/algos/extra.wasm: in app/dist but not the worker's"), "a file in lib/algos the packs' index does not name: refused");
  rmSync(join(calgos, "extra.wasm"));

  mkdirSync(join(copy, "lib", "other"));
  r = check();
  ok(r.status === 1 && r.out.includes("lib/other: in app/dist but not the worker's"), "a directory in lib/ the worker does not name: refused");
  rmSync(join(copy, "lib", "other"), { recursive: true });

  // the examples gallery (app/build-examples.ts), File > Examples…'s only list: its catalog and each example's
  // files.json, each refused when the copy leaves it out
  ok(/the examples gallery with [1-9]\d*\)/.test(check().out), "the examples gallery is in app/dist and checked");
  renameSync(join(copy, "examples", "index.json"), join(dir, "index.json"));
  r = check();
  ok(r.status === 1 && r.out.includes("examples/index.json: missing from app/dist"), "the gallery's catalog left out: refused");
  renameSync(join(dir, "index.json"), join(copy, "examples", "index.json"));
  const ex0 = JSON.parse(readFileSync(join(copy, "examples", "index.json"), "utf8")).examples[0].id;
  renameSync(join(copy, "examples", ex0, "files.json"), join(dir, "files.json"));
  r = check();
  ok(r.status === 1 && r.out.includes(`examples/${ex0}/files.json: missing from app/dist`), "an example's files.json left out: refused");
  renameSync(join(dir, "files.json"), join(copy, "examples", ex0, "files.json"));

  // the Terminal (William, Oct 30: in the desktop and Android apps): the page's module, its worker and the bash set,
  // each refused when the copy leaves it out (#358 shipped the menu item without them)
  ok(/checked, [1-9]\d* by a relative path; the Terminal's set with [1-9]\d* packages?[;)]/.test(check().out), "the Terminal's module, worker and set are in app/dist and checked");
  const page = join(copy, "index.html");
  const html = readFileSync(page, "utf8");
  // (the page's script is its own file, sagebrush-app.js (web/build.ts): the import is there, and the check reads it too)
  ok(readFileSync(join(copy, "sagebrush-app.js"), "utf8").includes(`"./shell/terminal.js"`) && /<script src="\/sagebrush-app\.js\?h=[0-9a-f]{16}" integrity="sha384-[A-Za-z0-9+\/]{64}"><\/script>/.test(html), "the page's script imports ./shell/terminal.js (the check's case)");
  const moveAway = (f) => { renameSync(join(copy, f), join(dir, "moved")); return () => renameSync(join(dir, "moved"), join(copy, f)); };
  let back = moveAway("shell/terminal.js");
  r = check();
  ok(r.status === 1 && r.out.includes("./shell/terminal.js: the page names it, but app/dist has no shell/terminal.js"), "shell/terminal.js left out of the copy: refused");
  back();
  back = moveAway("shell/worker-boot.js");
  r = check();
  ok(r.status === 1 && r.out.includes("shell/worker-boot.js: missing from app/dist"), "shell/worker-boot.js left out: refused");
  back();
  const S = JSON.parse(readFileSync(join(copy, "shell", "preview-set.json"), "utf8")).S;
  back = moveAway(`pkgset/${S}.json`);
  r = check();
  ok(r.status === 1 && r.out.includes(`pkgset/${S}.json: missing from app/dist`), "the set's index left out: refused");
  back();
  // (the package the Terminal's set pins: pkg/ holds other sets' packages too, so not merely its first file)
  const shellSet = JSON.parse(readFileSync(join(copy, "pkgset", `${S}.json`), "utf8"));
  const pkg = `${Object.values(shellSet.packages)[0].js.sha256}.json`;
  back = moveAway(`pkg/${pkg}`);
  r = check();
  ok(r.status === 1 && r.out.includes(`pkg/${pkg} (`) && r.out.includes("missing from app/dist"), "the set's package left out: refused");
  back();
  const pbytes = readFileSync(join(copy, "pkg", pkg));
  writeFileSync(join(copy, "pkg", pkg), Buffer.concat([pbytes.subarray(0, -1), Buffer.from(" ")]));
  r = check();
  ok(r.status === 1 && r.out.includes(`pkg/${pkg} (`) && r.out.includes("not the bytes its set pins"), "the set's package with other bytes: refused");
  writeFileSync(join(copy, "pkg", pkg), pbytes);
  writeFileSync(page, html.replace("</body>", `<script>const later = () => import("./more/feature.js");</script></body>`));
  r = check();
  ok(r.status === 1 && r.out.includes("./more/feature.js: the page names it, but app/dist has no more/feature.js"), "a page import of a module the app doesn't ship: refused");
  writeFileSync(page, html);
  // the math frame's KaTeX (#4884): the page names output-shell-math.js and .css (web/build.ts __SB_OUTPUT_MATH__); each
  // left out of the copy is refused, not found only by a remote kernel's math quietly shown as its text
  // (and the licence texts the worker's first line names)
  back = moveAway("sagebrush-licenses.txt");
  r = check();
  ok(r.status === 1 && r.out.includes("sagebrush-licenses.txt: the worker's first line names it"), "sagebrush-licenses.txt left out of the copy: refused");
  back();
  for (const f of ["output-shell-math.js", "output-shell-math.css"]) {
    back = moveAway(f);
    r = check();
    ok(r.status === 1 && r.out.includes(`${f}: the page names it, but app/dist has no ${f}`), `${f} left out of the copy: refused`);
    back();
  }

  // (each page's policy: a page's inline script changed after page-csp.json was written, refused; and the file left out)
  writeFileSync(page, html.replace("</body>", "<script>window.added = 1;</script></body>"));
  r = check();
  ok(r.status === 1 && r.out.includes("page-csp.json: ") && r.out.includes("not the pages' policies"), "a page's inline script not in page-csp.json: refused");
  writeFileSync(page, html);
  back = moveAway("page-csp.json");
  r = check();
  ok(r.status === 1 && r.out.includes("page-csp.json: "), "page-csp.json left out: refused");
  back();

  ok(check().status === 0, "the copy, each change undone, passes again");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
