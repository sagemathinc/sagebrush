// The agents' programs (host/src/agents/programs.ts) and their tool rows (tools.ts): which program a conversation runs
// (given, the host's own copy, one on the PATH new enough, else none until installed); installing the pinned version
// from a stand-in registry (the sha512 checked before anything is unpacked, a download bigger than the pin refused,
// nothing left behind on a failure, the copy moved into place whole); sign-in status read from each program's own
// words, cached; and tool calls as words.
//   bun host/test/test-agents.mjs
// ci: checks.1 order=63 runner=bun
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentPrograms, atLeast, MIN_VERSION, readStatus } from "../src/agents/programs.ts";
import PINS from "../src/agents/pins.json";
import { toolOutcome, toolWords } from "../src/agents/tools.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("agents");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
const log = () => {};

// ---- the pins: every kind, every platform, an npm tarball with an sha512 and a size
{
  const plats = ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"];
  for (const k of ["claude", "codex"]) {
    const p = PINS[k];
    ok(/^\d+\.\d+\.\d+$/.test(p.version) && atLeast(p.version, { claude: "2.1.354", codex: "0.170.0" }[k]), `${k}: pinned at a version at least the oldest the host works with (${p.version})`);
    ok(plats.every((pl) => p.platforms[pl] && /^https:\/\/registry\.npmjs\.org\//.test(p.platforms[pl].tarball) && /^sha512-[A-Za-z0-9+/]{86}==$/.test(p.platforms[pl].integrity) && p.platforms[pl].size > 0 && !p.platforms[pl].bin.startsWith("/") && !p.platforms[pl].bin.includes("..")),
      `${k}: each platform's pin is an npm registry tarball, an sha512, a size and a relative program path`);
  }
  // (Claude Code 2.1.354: the first with Opus 5.6 and Sonnet 5.6, which the host's model table names (claude-models.ts));
  //  each of the six platforms' own package at that version, its sha512 and sizes as the registry gave them)
  const c = PINS.claude, six = [...plats, "win32-x64", "win32-arm64"];
  ok(c.version === "2.1.354", "Claude Code pinned at 2.1.354", c.version);
  ok(Object.keys(c.platforms).sort().join() === [...six].sort().join() && six.every((pl) => c.platforms[pl].tarball === `https://registry.npmjs.org/@anthropic-ai/claude-code-${pl}/-/claude-code-${pl}-2.1.354.tgz`
    && c.platforms[pl].bin === (pl.startsWith("win32") ? "package/claude.exe" : "package/claude")), "…for six platforms, each its own package's 2.1.354 tarball, with its program's path");
  ok(c.platforms["linux-x64"].integrity === "sha512-+e00FMo3DM/JLED7xUdhsT7DGKgzGuCuFQ4TsRxb0OqI2YJUKj2t6T4xUln5WAm3LEb9EMXOGCgA2hiUfhMDzQ==" && c.platforms["linux-x64"].size === 165696364 && c.platforms["linux-x64"].unpacked === 326362362,
    "…linux-x64's sha512, size and unpacked size as the registry gives them for 2.1.354");
}
ok(atLeast("2.1.300", "2.1.300") && atLeast("2.2.0", "2.1.999") && !atLeast("2.1.299", "2.1.300") && atLeast("10.0.0", "9.9.9"), "versions compare by number, part by part");

// ---- which program
{
  const dir = join(home, "h1");
  const given = agentPrograms({ dir, log, given: { claude: "/opt/x/claude" }, which: () => null });
  const g = given.find("claude");
  ok(g?.how === "given" && g.bin === "/opt/x/claude" && given.isSignedIn("claude"), "a program given when the host starts: used as it is (and taken as signed in)");
  ok(given.find("codex") === null, "nothing given, nothing installed, none on the PATH: none (until installed)");

  const pathDir = join(home, "bin"); mkdirSync(pathDir);
  copyFileSync(join(STUBS, "claude"), join(pathDir, "claude")); chmodSync(join(pathDir, "claude"), 0o755);
  const onPath = agentPrograms({ dir, log, which: (n) => (n === "claude" ? join(pathDir, "claude") : null) });
  const f = onPath.find("claude");
  ok(f?.how === "path" && f.version === "2.1.354", "one on the PATH, new enough: used, with its version", f);
  const old = join(pathDir, "old-claude");
  writeFileSync(old, "#!/bin/sh\necho '2.0.1 (Claude Code)'\n", { mode: 0o755 });
  ok(agentPrograms({ dir, log, which: () => old }).find("claude") === null, "one on the PATH older than the oldest the host works with: not used");
  // (2.1.354 the oldest: the first that knows Opus 5.6 and Sonnet 5.6, and asks for their whole output budget; an older one
  //  asks for less)
  ok(MIN_VERSION.claude === "2.1.354", "the oldest Claude Code on the PATH the host works with: 2.1.354", MIN_VERSION.claude);
  for (const [v, used] of [["2.1.300", false], ["2.1.347", false], ["2.1.353", false], ["2.1.354", true], ["2.1.360", true], ["2.2.0", true]]) {
    const b = join(pathDir, `claude-${v}`);
    writeFileSync(b, `#!/bin/sh\necho '${v} (Claude Code)'\n`, { mode: 0o755 });
    const got = agentPrograms({ dir, log, which: (n) => (n === "claude" ? b : null) }).find("claude");
    ok(used ? got?.how === "path" && got.version === v : got === null, `Claude Code ${v} on the PATH: ${used ? "used" : "not used (older than 2.1.354)"}`, got);
  }
  ok(agentPrograms({ dir, log, which: () => join(pathDir, "nonexistent") }).find("claude") === null, "one that doesn't run: not used");
}

// ---- installing the pinned version, from a stand-in registry
{
  const pkg = join(home, "pkg"), pkgDir = join(pkg, "package");
  mkdirSync(join(pkgDir, "vendor"), { recursive: true });
  copyFileSync(join(STUBS, "codex"), join(pkgDir, "codex")); chmodSync(join(pkgDir, "codex"), 0o755);
  writeFileSync(join(pkgDir, "vendor", "rg"), "#!/bin/sh\n", { mode: 0o755 });
  const tgz = join(home, "codex.tgz");
  const t = Bun.spawnSync(["tar", "-czf", tgz, "-C", pkg, "package"]);
  ok(t.exitCode === 0, "(a stand-in package made)");
  const bytes = readFileSync(tgz);
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  let served = bytes;
  const reg = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => new URL(req.url).pathname === "/codex.tgz" ? new Response(served) : new Response("no", { status: 404 }) });
  const base = `http://127.0.0.1:${reg.port}`;
  const pinsWith = (over) => ({ ...PINS, codex: { version: "0.171.0", platforms: { "test-x": { tarball: `${base}/codex.tgz`, integrity, bin: "package/codex", path: "package/vendor", size: bytes.length, ...over } } } });
  const dir = join(home, "h2");
  const lines = [];
  const P = agentPrograms({ dir, log: (l) => lines.push(l), pins: pinsWith({}), platform: "test-x", which: () => null });
  ok(P.find("codex") === null && P.hostCopy("codex") === join(dir, "agents", "codex-0.171.0", "package", "codex"), "before installing: none, and where the host's copy goes");
  await P.install("codex");
  const f = P.find("codex");
  ok(f?.how === "host" && f.version === "0.171.0" && existsSync(f.bin) && f.pathDirs[0] === join(dir, "agents", "codex-0.171.0", "package", "vendor"), "installed: the host's own copy, in its folder, with its helpers' folder for its PATH", f);
  ok(lines.some((l) => /installed Codex 0\.171\.0/.test(l)) && readdirSync(join(dir, "agents")).every((n) => !n.startsWith(".install-")), "said in the log, and nothing half-made left behind");
  ok(P.status("codex").signedIn === true && P.status("codex").who === "ChatGPT", "its sign-in status, from its own words");

  // (a download that isn't what was pinned: refused, nothing unpacked, nothing left)
  served = Buffer.concat([bytes, Buffer.from("tampered")]);
  const dir3 = join(home, "h3");
  const Q = agentPrograms({ dir: dir3, log, pins: pinsWith({ size: undefined }), platform: "test-x", which: () => null });
  let e = null; try { await Q.install("codex"); } catch (x) { e = x; }
  ok(e && /doesn't match the pinned sha512/.test(e.message) && Q.find("codex") === null && readdirSync(join(dir3, "agents")).length === 0, "a download that doesn't match the pin: refused, nothing installed, nothing left", e?.message);
  const dir4 = join(home, "h4");
  served = Buffer.concat([bytes, Buffer.alloc(64 << 10)]);
  const R = agentPrograms({ dir: dir4, log, pins: pinsWith({}), platform: "test-x", which: () => null });
  e = null; try { await R.install("codex"); } catch (x) { e = x; }
  ok(e && /bigger than the pinned package/.test(e.message) && readdirSync(join(dir4, "agents")).length === 0, "a download bigger than the pinned size: refused before it's all taken", e?.message);
  // (the pin's size is the tarball's exact size: one byte over is refused while it comes, one under after)
  served = Buffer.concat([bytes, Buffer.from("x")]);
  const R2 = agentPrograms({ dir: join(home, "h4b"), log, pins: pinsWith({}), platform: "test-x", which: () => null });
  e = null; try { await R2.install("codex"); } catch (x) { e = x; }
  ok(e && /bigger than the pinned package/.test(e.message), "a download one byte over the pinned size: refused (no slack)", e?.message);
  served = bytes;
  const R3 = agentPrograms({ dir: join(home, "h4c"), log, pins: pinsWith({ size: bytes.length + 1 }), platform: "test-x", which: () => null });
  e = null; try { await R3.install("codex"); } catch (x) { e = x; }
  ok(e && /isn't the pinned package's size/.test(e.message) && readdirSync(join(home, "h4c", "agents")).length === 0, "a download shorter than the pinned size: refused, nothing left", e?.message);
  ok(Object.values(PINS).every((k) => Object.values(k.platforms).every((pl) => pl.size > 0 && pl.unpacked > pl.size)), "every pin's size is the tarball's (smaller than its unpacked size, kept beside it)");
  served = bytes;
  const S = agentPrograms({ dir: join(home, "h5"), log, pins: pinsWith({}), platform: "test-x", which: () => null });
  const [a, b] = [S.install("codex"), S.install("codex")];
  ok(a === b, "one install at a time: a second ask while it runs gets the same job");
  await a;
  e = null;
  const T = agentPrograms({ dir: join(home, "h6"), log, pins: pinsWith({}), platform: "other-y", which: () => null });
  try { await T.install("codex"); } catch (x) { e = x; }
  ok(e && /no Codex for other-y/.test(e.message) && T.hostCopy("codex") === null, "a platform with no pin: said plainly");
  reg.stop(true);
}

// ---- sign-in status, from each program's own words
{
  ok(JSON.stringify(readStatus("claude", '{"loggedIn":true,"email":"a@b.c","subscriptionType":"pro"}', "")).replace(/"mark":"[0-9a-f]{32}"/, '"mark":"…"') === '{"signedIn":true,"who":"a@b.c, pro","mark":"…"}', "Claude: signed in, with its email and plan");
  ok(readStatus("claude", '{"loggedIn":false}', "").signedIn === false && readStatus("claude", "not json", "").signedIn === false, "Claude: signed out, or words it can't read: not signed in");
  ok(readStatus("codex", "", "Logged in using an API key").signedIn && readStatus("codex", "", "Logged in using an API key").who === "an API key", "Codex: signed in, and how");
  ok(JSON.stringify(readStatus("codex", "API key configured - sk-proj-***p1234\nAuthentication is checked when you send a request.", "")) === '{"signedIn":true,"who":"an API key","paid":true}', "Codex with an API key (0.177's words): signed in, and never the key's end");
  ok(JSON.stringify(readStatus("codex", "", "Logged in using something new sk-proj-***p1234")) === '{"signedIn":true}', "…a way it doesn't know: signed in, its line not passed on");
  ok(JSON.stringify(readStatus("claude", JSON.stringify({ loggedIn: true, email: "sk-ant-oat01-secret", subscriptionType: "x\ny" }), "")).replace(/"mark":"[0-9a-f]{32}"/, '"mark":"…"') === '{"signedIn":true,"mark":"…"}', "Claude: only what looks like an address or a plan is passed on");
  const pays = (k, o, e = "") => readStatus(k, o, e).paid === true, cl = (x) => pays("claude", JSON.stringify({ loggedIn: true, ...x }));
  ok(!pays("codex", "", "Logged in using ChatGPT") && pays("codex", "", "Logged in using an API key") && !pays("codex", "", "Not logged in"), "Codex: with an API key it's paid by the piece, with ChatGPT it isn't");
  ok(cl({ authMethod: "api_key", apiKeySource: "ANTHROPIC_API_KEY" }) && cl({ authMethod: "claude.ai", email: "a@b.c", subscriptionType: "max", apiKeySource: "ANTHROPIC_API_KEY" }) && cl({ email: "a@b.c", subscriptionType: null }) && cl({ apiProvider: "bedrock" })
    && !cl({ authMethod: "claude.ai", apiProvider: "firstParty", email: "a@b.c", subscriptionType: "max" }) && !cl({ authMethod: "oauth_token", apiProvider: "firstParty" }) && !cl({}) && !pays("claude", '{"loggedIn":false,"authMethod":"api_key"}'), "Claude: a key (also beside a plan), another company, or an account without a plan is paid; a plan isn't, nor what it doesn't say");
  ok(!readStatus("codex", "Not logged in", "").signedIn, "Codex: 'Not logged in' is not signed in");
  const dir = join(home, "h7");
  const bin = join(home, "toggle-claude");
  writeFileSync(bin, `#!/bin/sh\n[ "$1" = "--version" ] && { echo "2.1.354 (Claude Code)"; exit 0; }\n[ -f "${join(home, "in")}" ] && echo '{"loggedIn":true}' || echo '{"loggedIn":false}'\n`, { mode: 0o755 });
  const P = agentPrograms({ dir, log, which: () => bin });
  ok(P.isSignedIn("claude") === false, "not signed in yet");
  writeFileSync(join(home, "in"), "");
  ok(P.isSignedIn("claude") === false, "a no is kept a few seconds (not asked again at once)");
  ok(P.isSignedIn("claude", {}, true) === true, "asked fresh: signed in now");
  ok(JSON.stringify(P.signInCommand("claude")) === JSON.stringify([bin, "auth", "login", "--claudeai"]), "the sign-in a terminal on the host runs");
  ok(P.signOut("claude") === true, "sign out: the program's own");
}

// ---- tool calls as words
{
  ok(JSON.stringify(toolWords("Bash", { command: "ls -la" })) === '["Ran command","ls -la"]', "Claude's Bash: ran a command");
  ok(JSON.stringify(toolWords("shell", "bash -lc 'make test'")) === '["Ran command","make test"]', "Codex's command: the command itself, not bash -lc");
  ok(JSON.stringify(toolWords("mcp__sagebrush_host__read", { path: "lite:~/a.py" })) === '["Read","lite:~/a.py"]' && JSON.stringify(toolWords("sagebrush_host.read", '{"path":"x"}')) === '["Read","x"]', "the host's own tools, as either agent names them");
  ok(JSON.stringify(toolWords("web_search", { action: { type: "open_page", url: "https://e.org" } })) === '["Opened","https://e.org"]', "Codex's web search by what it did");
  ok(JSON.stringify(toolWords("web_search", { action: { type: "openPage", url: "https://e.org" } })) === '["Opened","https://e.org"]' && JSON.stringify(toolWords("web_search", { action: { type: "findInPage", url: "https://e.org", pattern: "x" } })) === '["Looked in","https://e.org for “x”"]', "…as the app server names its actions (openPage, findInPage)");
  ok(JSON.stringify(toolWords("mcp__other__do_thing", {})) === '["do thing",""]', "a tool it doesn't know: its name, readable");
  ok(JSON.stringify(toolWords("mcp__sagebrush__read", { path: "x" })) === '["read",""]' && JSON.stringify(toolWords("mcp__my_own_server__do_thing", {})) === '["do thing",""]', "a server of the person's own, sagebrush-mcp too, isn't taken for the host");
  ok(toolOutcome("Bash", "line one\nline two", true) === "line one" && toolOutcome("Bash", "boom\nmore", false) === "boom" && toolOutcome("x", '{"a":1}', true) === "", "an outcome is a first line, never JSON");
  ok(toolOutcome("Write", '{"error":"disk full"}', false) === "disk full" && toolOutcome("x", '{"message":"no access"}', false) === "no access" && toolOutcome("x", '{"code":3}', false) === "failed", "a failure given as JSON: its words, never the JSON");
}
done();
