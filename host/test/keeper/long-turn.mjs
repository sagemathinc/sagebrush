// How long a host takes to go on with a very long turn: the real host and the stand-in Claude Code, which writes MB of a
// turn's output (words in small pieces, a command with 20 KB of output after each 40) and is still in it as the host is
// killed. All that is read again as the next one starts. Numbers, and that nothing is missing or there twice.
//   KEEPER=<sb-keeper> bun host/test/keeper/long-turn.mjs [MB...]
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endAll, nap, until, world } from "./host-kit.mjs";

const { KEEPER } = process.env, home = mkdtempSync(join(tmpdir(), "sbkl-")), sizes = process.argv.slice(2).map(Number);
let bad = 0;
const agent = join(home, "claude"), at = "  const steady = ", stub = readFileSync(new URL("../stubs/claude", import.meta.url), "utf8");
if (stub.split(at).length !== 2) throw new Error("the stand-in isn't as this knows it");
writeFileSync(agent, stub.replace(at, () => `  const flood = /flood (\\d+) (\\S+)/.exec(rest);
  if (flood) {
    const put = async (m) => { if (!out({ ...m, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() })) await new Promise((r) => process.stdout.once("drain", r)); };
    let n = 0, i = 0;
    for (let part = 1; n < Number(flood[1]) * 1e6; part++) {
      const mid = \`\${id}w\${part}\`, words = [];
      await put({ type: "stream_event", event: { type: "message_start", message: { id: mid, model, usage: usageOf(1) } } });
      for (let k = 0; k < 40; k++) { const text = \`word.\${++i} and more \`; words.push(text); n += 320; await put({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } }); }
      await put({ type: "assistant", message: { id: mid, model, content: [{ type: "text", text: words.join("") }], usage: usageOf(1) } });
      await put({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: usageOf(7) } });
      await put({ type: "stream_event", event: { type: "message_stop" } });
      await put({ type: "assistant", message: { id: \`\${mid}t\`, model, content: [{ type: "tool_use", id: \`call\${mid}\`, name: "Bash", input: { command: \`make part-\${part}\` } }] } });
      await put({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: \`call\${mid}\`, content: "a line of it\\n".repeat(1540) }] } }); n += 22_000;
    }
    writeFileSync(flood[2] + ".all", String(i));
    while (!existsSync(flood[2])) await sleep(50);
    use(model, 11, 20, 3, 2, 1, 4);
    result({ type: "result", subtype: "success", is_error: false, result: "done", usage: usageOf(7), ...session_() });
    return;
  }
${at}`), { mode: 0o755 });
const most = (pid) => Math.round(Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0) / 1024);
const under = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? under(join(d, e.name)) : statSync(join(d, e.name)).size), 0);
try {
  for (const mb of sizes.length ? sizes : [0, 20, 200]) {
    const w = world(home, `l${mb}`, KEEPER), gate = join(home, `gate${mb}`), env = { CLAUDE: agent };
    await w.up(env); const chat = await w.do("create"), t0 = Date.now();
    await w.do("send", { chat, id: "m1", text: `flood ${mb} ${gate}` });
    await until(() => { try { return readFileSync(`${gate}.all`, "utf8"); } catch { return false; } }, 900_000);
    const all = Number(readFileSync(`${gate}.all`, "utf8")), words = (p) => {
      // (each message as it stands in its last form)
      const said = new Map(); for (const { params: { event: e } } of p.events) if (e?.type === "text_delta") { const x = said.get(e.message); if (x?.revision === e.revision) x.text += e.text; else said.set(e.message, { revision: e.revision, text: e.text }); }
      let n = 0, wrong = 0; for (const { text } of said.values()) for (const [, x] of text.matchAll(/word\.(\d+) /g)) if (Number(x) !== ++n) wrong++;
      return { n, wrong };
    };
    await until(async () => (await w.do("size", { chat })).commands >= all / 40, 900_000, "the host to have it all");
    const live = Date.now() - t0, liveMB = most(w.pid);
    await w.kill();
    const t1 = Date.now(); await w.up(env); const up = Date.now() - t1; await w.do("steps"); const answers = Date.now() - t1, upMB = most(w.pid);
    writeFileSync(gate, ""); await until(async () => !(await w.do("size", { chat })).running, 60_000);
    // (its keeper gives its copy up only once the conversation's log, and the journal, are on the disk itself)
    const gaveUp = mb < 2 || await until(() => existsSync(`${w.dir}.kept`), 20_000).catch(() => false), early = w.early();
    const p = await w.do("page", { chat }), got = { ...words(p), gaveUp, early }, right = got.n === all && !got.wrong && gaveUp && !early.length;
    if (!right) bad++;
    console.log(`${right ? "ok  " : "FAIL"} ${JSON.stringify({ mb, words: all, live_s: live / 1000, live_mb: liveMB, start_s: up / 1000, answers_s: answers / 1000, start_mb: upMB, chat_mb: Math.round(under(join(w.dir, "chats")) / 1e6), ...(right ? {} : got) })}`);
    await w.leave(); endAll(KEEPER, w.dir); await nap(300); rmSync(w.dir, { recursive: true, force: true });
  }
} finally { rmSync(home, { recursive: true, force: true }); }
console.log(bad ? `${bad} wrong` : "all right");
process.exit(bad ? 1 : 0);
