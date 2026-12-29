// ci: checks.3 order=35
// The Agents page on the site (#869): after the default build (no flags), web/build.ts has built the page into
// web/dist/agents, and, on a build with the site (web/site, web/site-dir.mts), copied exactly its page and script into
// web/site/public/agents, byte for byte: no tarball (the help box points at the reviewed tarball's own URL) and nothing
// left from an earlier build.  Its policy: /agents/* in the site's _headers, frame-ancestors 'none'.
//   bun web/build.ts && node web/agents/test-agents-site.mjs
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const fails = [];
const ok = (c, what) => (console.log(`${c ? "ok  " : "FAIL"} ${what}`), c || fails.push(what));

// (open-models.js: the next UI's open models, a chunk of their own the page fetches only when a chat needs it;
//  webllm-worker.js: WebLLM's worker, for a model on this browser's GPU, fetched only when a chat uses one)
// (build.json: the page's build id, page/page-version.ts; chats-early.js: the next UI's chats read as the page loads)
const boardTools = ["whiteboard-tools.js", "whiteboard-history.js"];
const FILES = [...boardTools, "agents.js", "build.json", "chats-early.js", "connect.md", "connect/copy.js", "connect/index.html", "fleet/fleet.js", "fleet/host.js", "fleet/index.html", "index.html", "md-editor.js", "open-models.js", "webllm-worker.js", "board.js", "bookmarks.js", "project-window.js", "activity.js", "usage.js", "settings.js", "memory.js", "global.js", "agent-file.js", "older-files.js"].sort();
// (a directory's files, as paths under it, sorted)
const walk = (dir, rel = "") => existsSync(join(dir, rel)) ? readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(dir, rel + e.name + "/") : [rel + e.name]).sort() : [];
const dist = join(web, "dist", "agents");
ok(existsSync(dist) && FILES.every((f) => existsSync(join(dist, f)) && statSync(join(dist, f)).size > 0), "the default build (no flags) built the Agents page: dist/agents/index.html and agents.js, and connect/index.html");
const html = existsSync(join(dist, "index.html")) ? readFileSync(join(dist, "index.html"), "utf8") : "";
// (by its build's name, with which it's kept for good: a reload asks for no script. agents.js is the same file)
const named = JSON.parse(readFileSync(join(dist, "build.json"), "utf8")).build, own = `agents-${named}.js`;
ok(new RegExp(`<script[^>]+src="/agents/${own}"`).test(html) && html.includes(`<link rel="modulepreload" href="/agents/${own}">`) && !html.includes('"/agents/agents.js"') && readFileSync(join(dist, own)).equals(readFileSync(join(dist, "agents.js"))), "its page loads its own script, by its build's name");
// (what carries notebooks' contents, web/workspace/page-sync.ts: a file by the hash of its bytes, which this page's script asks
//  for once sync is on; the page itself doesn't name it)
const carriers = walk(dist).filter((f) => /^notebook-sync-/.test(f)), agentsJs = readFileSync(join(dist, own), "utf8");
ok(carriers.length === 1 && carriers[0] === `notebook-sync-${createHash("sha256").update(readFileSync(join(dist, carriers[0]))).digest("hex").slice(0, 16)}.js` && agentsJs.includes(carriers[0]) && !html.includes("notebook-sync"), `what carries notebooks is a file of its own, named by its bytes, that only the page's script asks for: ${carriers}`);
ok(readdirSync(dist).filter((f) => /^agents-/.test(f)).length === 1, "…the one there is");
ok(/^\/agents\/agents-\*\n\s+Cache-Control: public, max-age=31536000, immutable$/m.test(readFileSync(join(web, "dist", "_headers"), "utf8")), "…which a browser keeps for good");
// (and the fleet pages, /agents/fleet/: a page and a script of their own, so none of the fleet code loads elsewhere)
const fleetHtml = existsSync(join(dist, "fleet", "index.html")) ? readFileSync(join(dist, "fleet", "index.html"), "utf8") : "";
ok(/<script[^>]+src="\/agents\/fleet\/fleet\.js"/.test(fleetHtml) && !/agents\.js"/.test(fleetHtml.replace(/fleet\.js"/g, "")), "the fleet page loads its own script, /agents/fleet/fleet.js, and not the Agents page's");
ok(/<a href="\/agents\/connect\/">/.test(html), "its help box links to \"How to connect your agent\", /agents/connect/ (a directory's index: served without .html on every host)");
// (the help box and the connect page name one sagebrush-agent release, the same one, with the same sha256: a new
// release changes the URL, the sha and every "sagebrush-agent X.Y.Z" mention together, in both pages)
const reference = readFileSync(join(dist, "connect.md"), "utf8");
ok(reference.includes("**Tasks (optional):** with **Tasks** on") && !/\bDelegate\b/.test(reference), "the connection reference names the Tasks switch");
const conn0 = existsSync(join(dist, "connect", "index.html")) ? readFileSync(join(dist, "connect", "index.html"), "utf8") : "";
const release = (t) => ({ v: [...new Set([...t.matchAll(/sagebrush-agent(?:-|(?:<\/code>)?\s+)(\d+\.\d+\.\d+)/g)].map((m) => m[1]))], sha: [...new Set([...t.matchAll(/\b[0-9a-f]{64}\b/g)].map((m) => m[0]))] });
const rh = release(html), rc = release(conn0);
ok(rh.v.length === 1 && rc.sha.length === 1 && JSON.stringify(rh.v) === JSON.stringify(rc.v) && rh.sha.every((x) => rc.sha.includes(x)), `the help box and the connect page name the same one release, and the connect page its sha256 (the help box no other): ${JSON.stringify(rh)} / ${JSON.stringify(rc)}`);
// (the sha256 of each reviewed sagebrush-agent release, in web/agents/
// release-sha256.json (which the agents publisher and the app's bundle test read too): a version bump without its sha,
// or a sha copied from another release, fails here; a new release adds its line)
const RELEASE_SHA256 = JSON.parse(readFileSync(new URL("./release-sha256.json", import.meta.url), "utf8"));
const tgzVersions = [...new Set([...(html + conn0).matchAll(/sagebrush-agent-([^/"<\s]*)\.tgz/g)].map((m) => m[1]))];
ok(tgzVersions.length === 1 && JSON.stringify(tgzVersions) === JSON.stringify(rc.v), `every .tgz link on both pages names the same one version, the one the pages name: ${JSON.stringify(tgzVersions)}`);
ok(RELEASE_SHA256[rc.v[0]] !== undefined && JSON.stringify(rc.sha) === JSON.stringify([RELEASE_SHA256[rc.v[0]]]), `the connect page's sha256 is the reviewed one for sagebrush-agent ${rc.v[0]}: ${JSON.stringify(rc.sha)}`);
// (the docs the vendored agent's sagebrush_docs verb may fetch, its lib/docs-paths.json: each one a file this site
//  serves, on sagebrush.space, so the agent's list and the site can't drift apart. The agent is the release these pages
//  name, through one chain: the pages' version (rc.v) -> that release's reviewed SHA-256 (RELEASE_SHA256) -> the
//  fixture engine/py/fixtures/sagebrush-agent.json names (its version and its pin, both equal to those) -> the fixture's bytes
//  (hashed) -> the docs list read out of them.)
/** A docs path's problem, or null: it must be a canonical URL path (one URL parsing leaves byte for byte, with no query
 *  or fragment, so no dot, encoded-dot or doubled-slash segment), naming a regular file inside `distDir` (lstat: not a
 *  link or a folder) of at most 512 KiB. */
function docsPathProblem(p, distDir) {
  if (typeof p !== "string" || !/^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/.test(p)) return "not a plain URL path";
  let u;
  try { u = new URL(p, "https://sagebrush.space"); } catch { return "not a URL path"; }
  if (u.pathname !== p || u.search || u.hash || p.split("/").some((seg) => seg === "." || seg === "..")) return "not canonical";
  const f = join(distDir, p);
  if (!f.startsWith(distDir + "/")) return "outside web/dist";
  let st;
  try { st = lstatSync(f); } catch { return "not served"; }
  if (!st.isFile()) return "not a regular file";
  if (st.size > 512 * 1024) return "over 512 KiB";
  return null;
}
{
  const { createHash } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const py = join(web, "..", "engine", "py");
  const { version, sha256: pin } = JSON.parse(readFileSync(join(py, "fixtures", "sagebrush-agent.json"), "utf8"));
  const tgz = join(py, "fixtures", `sagebrush-agent-${version}.tgz`);
  const chain = { pages: rc.v[0], fixture: version, release: RELEASE_SHA256[rc.v[0]], pin };
  const bound = version === rc.v[0] && typeof pin === "string" && pin === RELEASE_SHA256[version] && existsSync(tgz) && createHash("sha256").update(readFileSync(tgz)).digest("hex") === pin;
  ok(bound, `the vendored agent is the release these pages name: its version, its pin and its bytes all that release's ${JSON.stringify(chain)}`);
  let list = null;
  if (bound) { try { list = JSON.parse(execFileSync("tar", ["-xzOf", tgz, "package/lib/docs-paths.json"], { encoding: "utf8", timeout: 30000 })); } catch { list = null; } }
  const paths = Array.isArray(list?.paths) ? list.paths : [];
  const distDir = join(web, "dist");
  const bad = paths.map((p) => [p, docsPathProblem(p, distDir)]).filter(([, why]) => why);
  ok(bound && list?.host === "sagebrush.space" && paths.length > 0 && bad.length === 0, `…its docs (lib/docs-paths.json, ${paths.length} paths on ${list?.host}) are each a regular file this site serves, at most 512 KiB: ${JSON.stringify(bad)}`);
  // (the path rule itself, against a folder of its own: what it refuses, and what it takes)
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const d = mkdtempSync(join(tmpdir(), "sb-docs-paths-"));
  try {
    writeFileSync(join(d, "ok.md"), "x");
    mkdirSync(join(d, "folder"));
    symlinkSync(join(d, "ok.md"), join(d, "link.md"));
    writeFileSync(join(d, "big.md"), "x".repeat(512 * 1024 + 1));
    writeFileSync(join(d, "a%41.md"), "x"); // (a real file whose name has a percent escape: URL parsing keeps "/a%41.md", a server decodes it)
    const refused = { "/folder": "a folder", "/link.md": "a symlink", "/big.md": "over 512 KiB", "/missing.md": "not served", "/a/../ok.md": "a dot-dot segment", "/./ok.md": "a dot segment", "/%2e%2e/ok.md": "an encoded-dot segment", "//ok.md": "a doubled slash", "/ok.md?x": "a query", "/ok.md#x": "a fragment", "ok.md": "relative", "/ok md": "a space", "/a%41.md": "a percent escape" };
    const taken = Object.entries(refused).filter(([p]) => docsPathProblem(p, d) === null).map(([, what]) => what);
    ok(docsPathProblem("/ok.md", d) === null && taken.length === 0, `…the path rule takes a regular file and refuses ${Object.values(refused).join(", ")}: ${JSON.stringify(taken)}`);
  } finally { rmSync(d, { recursive: true, force: true }); }
}
// (William, Nov 8: no wall of text in the app: the help box is one short line, its command, and Learn more)
const helpText = (/<div id="help"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "").replace(/<pre>[\s\S]*?<\/pre>/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
ok(helpText.length > 0 && helpText.length <= 100 && /Learn more/.test(helpText), `the help box is one short line with Learn more (${helpText.length} characters): ${helpText}`);
const helpLinks = [...(/<div id="help"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "").matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
ok(helpLinks.length === 1 && /href="\/agents\/connect\/"/.test(helpLinks[0]) && conn0, `the help box's one link, Learn more, is the connect page (the one whose sha256 the release check reads): ${helpLinks}`);
// (the connect page's option-2 commands, exactly: sagebrush.space's is the plain npx line (0.5.0 prints the
// sagebrush.space link itself); DEV's adds DEV's origin, which since 0.8.10 also makes the printed link DEV's)
const command = `npx -y https://github.com/sagemathinc/sagebrush-agent/releases/download/v${rc.v[0]}/sagebrush-agent-${rc.v[0]}.tgz`;
const commands = [command, `${command} --origin https://dev.sagebrush.space`];
const helpCommand = /<div id="help"[^>]*>[\s\S]*?<pre>([^<]*)<\/pre>/.exec(html)?.[1];
ok(helpCommand === command, `the help box gives the production command: ${helpCommand}`);
const cmds = [...conn0.matchAll(/<pre><code>([^<]*sagebrush-agent-[^<]*)<\/code><\/pre>/g)].map((m) => m[1]);
ok(JSON.stringify(cmds) === JSON.stringify(commands), `the connect page's two commands, exactly (sagebrush.space: plain npx; DEV: --origin): ${JSON.stringify(cmds)}`);
ok(JSON.stringify(reference.match(/^npx -y .*$/gm)) === JSON.stringify(commands), "connect.md gives the same two commands");
ok(JSON.stringify(release(reference).sha) === JSON.stringify(rc.sha), "connect.md gives the same sha256 as the connect page");

// (the digest's canon (agent-canon.ts) is in the Agents page's own script only, never in another page's: its mark, the
//  digest's domain, nowhere else in dist)
{
  const mark = "sb-agent-permission/1";
  const js = walk(join(web, "dist")).filter((f) => /\.(m?js|cjs)$/.test(f)), read = (f) => readFileSync(join(web, "dist", f), "utf8");
  const carriers = js.filter((f) => !f.startsWith("agents/") && read(f).includes(mark));
  const agents = existsSync(join(dist, "agents.js")) ? readFileSync(join(dist, "agents.js"), "utf8") : "";
  ok(js.length > 0 && agents.includes(mark) && carriers.length === 0, `the canon is in agents.js only (${js.length} scripts in dist checked; also carrying it: ${JSON.stringify(carriers)})`);
}
// (and its policy reaches the relay's agent leg on the page's own origin through 'self' (CSP Level 3 matches ws:/wss:
//  of the same host), with no wss: source of any other host added but the machines' ways in, exactly (web/csp-policy.mts
//  MACHINE_WAYS, for the fleet page's terminal on a machine; web/test-machine-csp.mjs pins that list))
{
  // (plus the relays the build names, exactly: csp-policy.mts RELAY_ORIGINS, none unless SAGEBRUSH_RELAY_ORIGINS is set)
  const WAYS = ["wss://*.proxy.runpod.net", "wss://*.trycloudflare.com", ...(await import("../csp-policy.mts")).RELAY_ORIGINS];
  const rule = /^\/agents\/\*\n((?:[ \t].*\n?)*)/m.exec(readFileSync(join(web, "dist", "_headers"), "utf8"))?.[1] ?? "";
  const connect = /connect-src ([^;]*)/.exec(rule)?.[1] ?? "";
  const words = connect.split(/\s+/), rest = words.filter((w) => !WAYS.includes(w)).join(" ");
  ok(words.includes("'self'") && WAYS.every((w) => words.includes(w)) && !/(^|\s)wss:/.test(rest) && !/wss:\/\/\*/.test(rest), `/agents/*'s connect-src: 'self', the machines' ways in, and no other host's wss: (${connect})`);
}

// (the site, as web/site-dir.mts decides it: web/site present and SAGEBRUSH_NO_SITE not 1)
const site = join(web, "site");
if (process.env.SAGEBRUSH_NO_SITE !== "1" && existsSync(site)) {
  const pub = join(site, "public", "agents");
  const have = walk(pub);
  // (the page itself is the site's first page: web/build.ts SITE_MOVED; /agents/ is sent on to it: web/agents-moved.ts)
  // The tools and history share a file of document code. Expect only the chunks their imports name.
  const shared = new Set(boardTools.flatMap((f) => existsSync(join(dist, f))
    ? [...readFileSync(join(dist, f), "utf8").matchAll(/["']\.\/(whiteboard-[\w-]+\.js)["']/g)].map((m) => m[1]) : []));
  const there = [...FILES.filter((f) => f !== "index.html"), own, ...carriers, ...shared].sort(), top = (f) => readFileSync(join(site, "public", f));
  ok(JSON.stringify(have) === JSON.stringify(there), `the site serves exactly the other pages and the scripts at /agents: ${JSON.stringify(have)}`);
  ok(top("index.html").equals(readFileSync(join(dist, "index.html"))) && top("notebook.html").equals(readFileSync(join(dist, "..", "index.html"))), "the site's first page is this one, and /notebook the notebook page");
  ok(there.every((f) => existsSync(join(pub, f)) && existsSync(join(dist, f)) && readFileSync(join(pub, f)).equals(readFileSync(join(dist, f)))), "…byte for byte as built in dist/agents");
  ok(!have.some((f) => f.endsWith(".tgz")), "…and no sagebrush-agent tarball from the site");
  const headers = existsSync(join(site, "public", "_headers")) ? readFileSync(join(site, "public", "_headers"), "utf8") : "";
  const rule = /^\/agents\/\*\n((?:[ \t].*\n?)*)/m.exec(headers)?.[1] ?? "";
  ok(/frame-ancestors 'none'/.test(rule) && /connect-src[^;]*ws:\/\/127\.0\.0\.1:\*/.test(rule), "the site's _headers give /agents/* its policy: frame-ancestors 'none', the loopback socket allowed");
  const first = /^\/\n((?:[ \t].*\n?)*)/m.exec(headers)?.[1] ?? "", CSP = /Content-Security-Policy: (.*)/;
  ok(CSP.exec(first) && /frame-ancestors 'none'/.test(first) && /^\s+X-Frame-Options: DENY$/m.test(first) && [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].every((m) => first.includes(`'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`)), "…and / the same: in nobody's frame, its own scripts allowed by their hashes");
  // ("How to connect your agent": no inline script (only its own copy.js, under 'self'), so it adds no hash to the rule,
  //  and its links stay on the site)
  const conn = existsSync(join(pub, "connect", "index.html")) ? readFileSync(join(pub, "connect", "index.html"), "utf8") : "";
  // (its one script is its own file, connect/copy.js, under 'self': no inline script, so it adds no hash to the rule)
  const scripts = [...conn.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  ok(conn.includes("<h1>How to connect your agent to Sagebrush</h1>") && scripts.length === 1 && /^<script src="\/agents\/connect\/copy\.js" defer>$/.test(scripts[0][0].replace(/<\/script>$/i, "")) && scripts[0][1] === "", "…with \"How to connect your agent to Sagebrush\", no inline script: only its own copy.js");
} else console.log("(no site in this checkout: the site's copy isn't checked)");

console.log(fails.length ? `test-agents-site: ${fails.length} failed` : "test-agents-site: all passed");
process.exit(fails.length ? 1 : 0);
