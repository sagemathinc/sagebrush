// What the person connected to their Claude and ChatGPT accounts (mail, documents): an agent gets it on an ordinary computer, and in a
// container only once the person says so; the host's own tools it always has. And Claude Code's Remote Control, the same way. With the programs' stand-ins; with SB_REAL_CLAUDE
// and SB_REAL_CODEX (their executables) also that these still take what the host gives them for it.
//   bun host/test/test-connectors.mjs
// ci: checks.1 order=121 runner=bun
import "../../web/own-home.mjs";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { registerAccountVerbs } from "../src/verbs/accounts.ts";
import { VerbTable } from "../src/verbs.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("connectors"), home = tempHome(), was = process.env.SB_HOST_CONTAINER;
delete process.env.SB_HOST_CONTAINER; delete process.env.ENABLE_CLAUDEAI_MCP_SERVERS;
/** each program's start, as the stand-in is given it */
const starts = join(home, "starts"), stub = (k) => { const f = join(home, k); writeFileSync(f, `#!/bin/sh\n{ printf '%s|' ${k} "\${ENABLE_CLAUDEAI_MCP_SERVERS-none}" "$@" | tr '\\n' ' '; was=; for a in "$@"; do [ "$was" = --settings ] && tr '\\n' ' ' <"$a"; was=$a; done; echo; } >>'${starts}'\nexec '${new URL(`./stubs/${k}`, import.meta.url).pathname}' "$@"\n`, { mode: 0o755 }); return f; };
const given = { claude: stub("claude"), codex: stub("codex") }, work = join(home, "work"); mkdirSync(work);
const open = (dir) => startHost({ dir: join(home, dir), name: "h", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given, log: () => {} });
/** the agent's program as it was last started for a chat: {off: told to leave them out, ours: it has the host's tools, n} */
const last = (k) => { const l = (existsSync(starts) ? readFileSync(starts, "utf8") : "").split("\n").filter((x) => x.startsWith(`${k}|`) && (k === "claude" ? x.includes("--mcp-config") : x.includes("|app-server|") && x.includes("mcp_servers."))), x = l.at(-1) ?? ""; return { off: k === "claude" ? x.startsWith("claude|false|") : x.includes("|-c|features.apps=false|"), far: !x.includes('"disableRemoteControl":true'), ours: !x.includes("--strict-mcp-config") && /--mcp-config|mcp_servers\.\w+\.command/.test(x), n: l.length }; };
const over = (H, c) => H.chats.get(c).after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished").length;
const turn = async (H, c) => { const k = over(H, c); H.chats.send(c, { id: `m${k}`, text: "hello" }); await until(() => over(H, c) > k, 30_000); };
const facts = async (H) => { const t = new VerbTable(); registerAccountVerbs(t, H.accounts, () => {}, () => ({ devices: [], left: 0 })); return (await t.call("host.facts", {}, { peer: { kind: "browser", id: "b" }, protocol: 1, signal: new AbortController().signal })).result; };
const kinds = ["claude", "codex"];
try {
  for (const [what, box] of [["an ordinary computer", false], ["a container", true]]) {
    if (box) process.env.SB_HOST_CONTAINER = "1";
    let H = open(box ? "box" : "plain");
    const chats = Object.fromEntries(kinds.map((k) => [k, H.chats.create(k, "t").id])), both = async (off, name) => { for (const k of kinds) { await turn(H, chats[k]); const l = last(k); ok(l.n > 0 && l.off === off && l.ours, `${what}, ${k}: ${name}, and it has the host's own tools`, l); } };
    ok(H.accounts.choice().connectors === !box, `${what}: what's connected to the accounts is ${box ? "off" : "on"} until the person says otherwise`, H.accounts.choice());
    await both(box, box ? "told to leave it out" : "started as ever");
    const n = last("claude").n; await turn(H, chats.claude); ok(last("claude").n === n, `${what}: a turn more, and the program goes on as it is`);
    H.accounts.choice({ connectors: box }); await both(!box, "changed by the person: so from its next turn");
    const f = await facts(H); ok(box ? f?.container === true : f && f.container === undefined, `${what}: its facts ${box ? "say so" : "don't say that it's in one"}`, f && Object.keys(f));
    ok(H.accounts.choice().remote === !box && last("claude").far === !box, `${what}: Remote Control ${box ? "can't be on in an agent" : "is left to the settings there"} until the person says otherwise`, last("claude"));
    H.accounts.choice({ remote: box }); await turn(H, chats.claude); ok(H.accounts.choice().remote === box && last("claude").far === box && H.accounts.choice().connectors === box, `${what}: …and after it, from the next turn; the connectors stay as they are`, last("claude"));
    H.accounts.choice({ move: true }); ok(H.accounts.choice().connectors === box && H.accounts.choice().move, `${what}: another choice leaves it as it is`);
    H.stop(); H = open(box ? "box" : "plain"); ok(H.accounts.choice().connectors === box && H.accounts.choice().remote === box, `${what}: kept over a restart`);
    H.stop();
  }
  // (the file can't be read: nothing that reaches further is on, in no place)
  delete process.env.SB_HOST_CONTAINER;
  writeFileSync(join(home, "plain", "subscriptions.json"), "{"); const H = open("plain"); ok(H.accounts.choice().connectors === false && H.accounts.choice().remote === false, "what was chosen can't be read: off"); H.stop();
  const C = process.env.SB_REAL_CLAUDE, X = process.env.SB_REAL_CODEX;
  if (C) { const s = readFileSync(C).includes("ENABLE_CLAUDEAI_MCP_SERVERS"); ok(s, "Claude Code still has the switch");
    const f = join(home, "no-remote.json"), says = (settings) => { writeFileSync(f, settings); const r = spawnSync(C, ["remote-control", "--settings", f], { encoding: "utf8", timeout: 30_000, input: "", cwd: work, env: { PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: join(home, "nobody") } }); return r.stdout + r.stderr; };
    const no = says('{"disableRemoteControl":true}'), plain = says("{}"); ok(/Remote Control is disabled/.test(no) && !/is disabled/.test(plain), "…and the one for Remote Control", [no.slice(0, 200), plain.slice(0, 200)]); } else console.log("(SB_REAL_CLAUDE isn't set: not asked of Claude Code itself)");
  if (X) { const r = spawnSync(X, ["-c", "features.apps=false", "features", "list"], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } }); ok(/^apps\s.*\sfalse$/m.test(r.stdout), "Codex still has the switch", r.stdout.slice(0, 300)); } else console.log("(SB_REAL_CODEX isn't set: not asked of Codex itself)");
} finally { if (was === undefined) delete process.env.SB_HOST_CONTAINER; else process.env.SB_HOST_CONTAINER = was; }
done();
