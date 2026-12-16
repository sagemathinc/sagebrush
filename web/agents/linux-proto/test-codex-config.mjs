// The person's own Codex settings survive the page's Codex (#16909, round 2): the page never writes ~/.codex/config.toml;
// its settings are -c overrides (client.mjs CODEX_OVERRIDES). With the pinned Codex CLI, in a throwaway HOME:
//   1. a server the person added with `codex mcp add` is still there, beside the page's sagebrush server;
//   2. a valid multiline setting (developer_instructions = """…""") and an unrelated preference load, and the file is
//      byte-identical afterwards;
//   3. a server the person named "sagebrush" (a URL one) doesn't merge into the page's own (sagebrush_in_tab): the real
//      app-server starts a thread; an entry of the page's own name, disabled or with args of its own, is overridden;
//   4. the install's shell-startup line (RC_LINE): a file without a final newline keeps its last setting, a personal
//      `codex` alias is untouched, and a second install adds nothing.
//   CODEX=/path/to/codex-0.177.4 node test-codex-config.mjs
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CODEX = process.env.CODEX;
if (!CODEX) { console.log("skipped: set CODEX to the pinned Codex CLI"); process.exit(0); }
const src = readFileSync(new URL("./public/client.mjs", import.meta.url), "utf8");
const a = src.indexOf("const MCP_NAME"), b = src.indexOf("const hex = ");
const OVERRIDES = new Function("SYSTEM_NOTE", src.slice(a, b) + ";return CODEX_OVERRIDES;")('a note with "quotes" and ▶');
const r0 = src.indexOf("const RC_LINE"), r1 = src.indexOf("\n", src.indexOf("=>", r0));
const RC_LINE = new Function(src.slice(r0, r1) + "\nreturn RC_LINE;")();
let failures = 0;
const ok = (c, m, d) => { console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 400) : "")); if (!c) failures++; };
const run = (home, args) => { try { return { code: 0, out: execFileSync(CODEX, args, { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; } catch (e) { return { code: e.status ?? 1, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; } };
const T = mkdtempSync(join(tmpdir(), "codex-cfg-"));
try {
  // 1. `codex mcp add`, then the page's Codex starts again
  const h1 = join(T, "h1"); mkdirSync(join(h1, ".codex"), { recursive: true });
  ok(run(h1, ["mcp", "add", "notes", "--", "notes-server"]).code === 0, "the person adds an MCP server with `codex mcp add`");
  const l1 = run(h1, [...OVERRIDES, "mcp", "list"]);
  ok(l1.code === 0 && /^notes\s+notes-server/m.test(l1.out) && /^sagebrush_in_tab\s+sagebrush-mcp-codex/m.test(l1.out), "the page's Codex: both servers, the person's and sagebrush", l1.out);
  ok(run(h1, ["mcp", "get", "notes"]).code === 0, "…and the person's server is still theirs afterwards (`codex mcp get notes`)");
  // 2. a multiline setting and a preference: loaded, kept byte for byte
  const h2 = join(T, "h2"); mkdirSync(join(h2, ".codex"), { recursive: true });
  const mine = 'developer_instructions = """\nUse short answers.\n"""\nmodel_reasoning_effort = "low"\n';
  writeFileSync(join(h2, ".codex/config.toml"), mine);
  const l2 = run(h2, [...OVERRIDES, "mcp", "list"]);
  ok(l2.code === 0 && /^sagebrush_in_tab\s+sagebrush-mcp-codex/m.test(l2.out), "a multiline setting: the page's Codex loads the configuration, with its sagebrush server", l2.out);
  ok(readFileSync(join(h2, ".codex/config.toml"), "utf8") === mine && run(h2, ["mcp", "list"]).code === 0, "…and the person's file is byte-identical, still valid for their own codex");
  // 3. a same-named server of the person's
  const h3 = join(T, "h3"); mkdirSync(join(h3, ".codex"), { recursive: true });
  writeFileSync(join(h3, ".codex/config.toml"), '[mcp_servers.sagebrush]\nurl = "https://example.org/mcp"\n\n[mcp_servers.sagebrush_in_tab]\nenabled = false\nargs = ["personal"]\n');
  const g = run(h3, [...OVERRIDES, "mcp", "get", "sagebrush_in_tab", "--json"]);
  let got = null; try { got = JSON.parse(g.out); } catch {}
  ok(g.code === 0 && JSON.stringify(got).includes('"enabled":true') && !JSON.stringify(got).includes("personal"), "an entry of the page's own name, disabled with args of its own: the page's settings win (enabled, no stray args)", g.out.slice(0, 300));
  const thread = await new Promise((resolve) => {
    const p = spawn(CODEX, [...OVERRIDES, "app-server"], { env: { HOME: h3, PATH: "/usr/bin:/bin" }, stdio: ["pipe", "pipe", "ignore"] });
    let buf = ""; const done = (v) => { try { p.kill("SIGKILL"); } catch {} resolve(v); };
    p.stdout.on("data", (d) => { buf += d; const m = /"id":2,"(result|error)":(\{.*?\})/.exec(buf); if (m) done(m[1] === "result" ? "ok" : m[2]); });
    setTimeout(() => done("timeout"), 15000);
    for (const m of [{ id: 1, method: "initialize", params: { clientInfo: { name: "t", version: "0" } } }, { method: "initialized" }, { id: 2, method: "thread/start", params: { cwd: h3, approvalPolicy: "never", sandbox: "danger-full-access" } }]) p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
  });
  ok(thread === "ok", "with the person's own URL server named sagebrush, the page's Codex still starts a thread (no merge into its server)", thread);
  // 4. the shell startup line
  const h4 = join(T, "h4"); mkdirSync(h4, { recursive: true });
  writeFileSync(join(h4, ".bashrc"), "alias codex='codex --no-alt-screen'\nexport EDITOR=vi");
  writeFileSync(join(h4, ".profile"), "");
  const sh = (cmd) => execFileSync("bash", ["-c", cmd], { env: { HOME: h4, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  const line = RC_LINE("export DISABLE_AUTOUPDATER=1", "~/.profile ~/.bashrc");
  sh(line); sh(line);
  const seen = execFileSync("bash", ["-ic", 'echo "EDITOR=$EDITOR AU=$DISABLE_AUTOUPDATER"; alias codex'], { env: { HOME: h4, PATH: "/usr/bin:/bin" }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  ok(/EDITOR=vi AU=1/.test(seen), "a startup file without a final newline keeps its last setting; the install's line is added on its own line", seen);
  ok(/--no-alt-screen/.test(seen), "a personal `codex` alias is untouched (the page adds none)", seen);
  ok(readFileSync(join(h4, ".bashrc"), "utf8").split("\n").filter((l) => l === "export DISABLE_AUTOUPDATER=1").length === 1, "a second install adds nothing");
} finally { rmSync(T, { recursive: true, force: true }); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
