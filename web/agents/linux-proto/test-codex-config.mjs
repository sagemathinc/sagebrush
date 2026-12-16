// The person's own Codex settings survive the page's Codex (#16909, round 2): the page never writes ~/.codex/config.toml;
// its settings are -c overrides (client.mjs CODEX_OVERRIDES). With the pinned Codex CLI, in a throwaway HOME:
//   1. a server the person added with `codex mcp add` is still there, beside the page's sagebrush server;
//   2. a valid multiline setting (developer_instructions = """…""") and an unrelated preference load, and the file is
//      byte-identical afterwards.
//   CODEX=/path/to/codex-0.177.4 node test-codex-config.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CODEX = process.env.CODEX;
if (!CODEX) { console.log("skipped: set CODEX to the pinned Codex CLI"); process.exit(0); }
const src = readFileSync(new URL("./public/client.mjs", import.meta.url), "utf8");
const a = src.indexOf("const CODEX_SETTINGS"), b = src.indexOf("const hex = ");
const OVERRIDES = new Function("SYSTEM_NOTE", src.slice(a, b) + ";return CODEX_OVERRIDES;")('a note with "quotes" and ▶');
let failures = 0;
const ok = (c, m, d) => { console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 400) : "")); if (!c) failures++; };
const run = (home, args) => { try { return { code: 0, out: execFileSync(CODEX, args, { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; } catch (e) { return { code: e.status ?? 1, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; } };
const T = mkdtempSync(join(tmpdir(), "codex-cfg-"));
try {
  // 1. `codex mcp add`, then the page's Codex starts again
  const h1 = join(T, "h1"); mkdirSync(join(h1, ".codex"), { recursive: true });
  ok(run(h1, ["mcp", "add", "notes", "--", "notes-server"]).code === 0, "the person adds an MCP server with `codex mcp add`");
  const l1 = run(h1, [...OVERRIDES, "mcp", "list"]);
  ok(l1.code === 0 && /^notes\s+notes-server/m.test(l1.out) && /^sagebrush\s+sagebrush-mcp-codex/m.test(l1.out), "the page's Codex: both servers, the person's and sagebrush", l1.out);
  ok(run(h1, ["mcp", "get", "notes"]).code === 0, "…and the person's server is still theirs afterwards (`codex mcp get notes`)");
  // 2. a multiline setting and a preference: loaded, kept byte for byte
  const h2 = join(T, "h2"); mkdirSync(join(h2, ".codex"), { recursive: true });
  const mine = 'developer_instructions = """\nUse short answers.\n"""\nmodel_reasoning_effort = "low"\n';
  writeFileSync(join(h2, ".codex/config.toml"), mine);
  const l2 = run(h2, [...OVERRIDES, "mcp", "list"]);
  ok(l2.code === 0 && /^sagebrush\s+sagebrush-mcp-codex/m.test(l2.out), "a multiline setting: the page's Codex loads the configuration, with its sagebrush server", l2.out);
  ok(readFileSync(join(h2, ".codex/config.toml"), "utf8") === mine && run(h2, ["mcp", "list"]).code === 0, "…and the person's file is byte-identical, still valid for their own codex");
} finally { rmSync(T, { recursive: true, force: true }); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
