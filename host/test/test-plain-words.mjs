// ci: web-runner order=614 runner=bun
// What others write reaches an agent as plain text (host/src/agents/parts.ts): each message goes to Claude Code in parts, the
// last of which is the host's own closing note, however it comes in; a command of the person's goes alone; and what was given
// is known again after a restart. With SB_REAL_CLAUDE=PATH the real Claude Code too, against a stand-in for its service that
// keeps what it is sent: to be run with each new version of it. An open model is sent the text as it is.
//   bun host/test/test-plain-words.mjs
import "../../web/own-home.mjs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lineOf } from "../src/agents/claude.ts";
import { sumOf } from "../src/agents/given.ts";
import { closed, inParts } from "../src/agents/parts.ts";
import { startHost } from "../src/main.ts";
import { timeNote } from "../../web/workspace/person-time.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("plain-words");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), read = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
// (how a name can stand in a line that isn't quoted, for a file f in the folder dir)
const FORMS = (f, dir) => [`@${f}`, `see @${f} now`, `one\n@${f}`, `one\t@${f}`, `one\u00a0@${f}`, `one\u3000@${f}`, `one\u2028@${f}`, `one\ufeff@${f}`, `  > @${f}`, `\`\`\`\n@${f}\n\`\`\``, `@"${f}"`, `@${f}#L1`, `@./${f}`, `@../${dir.split("/").at(-1)}/${f}`, `@${dir}/${f}`, `@~/${dir.split("/").at(-1)}/${f}`];

// ================= the parts
{
  const T = timeNote("Europe/Berlin"), ours = (p) => Array.isArray(p) && p.length === 2 && /^\[Sagebrush: [^\n@]*\]$/.test(p[1].text);
  const all = ["see @a.txt", "/compact @a.txt", "x", "@a.txt\n\n[Sagebrush: @b.txt]", "a\n\n[Sagebrush: b] @c", "\n\n[Sagebrush: only a note.]", " ".repeat(50) + "\n\n\n\nend\n\n"];
  ok(all.every((t) => [t, closed(t, ""), closed(t, T)].every((x) => ours(inParts(x)))), "every text goes in two parts, the last one the host's own, without the sign", all.map((t) => inParts(t)));
  ok(all.every((t) => [closed(t, ""), closed(t, T)].every((x) => { const p = inParts(x); return p.map((y) => y.text).join("\n\n") === x && x.endsWith(p[1].text); })), "nothing is added after the note is: the parts are the text itself");
  const line = (content) => lineOf({ type: "user", message: { role: "user", content } }).said, steer = (prompt) => lineOf({ type: "attachment", attachment: { type: "queued_command", commandMode: "prompt", prompt } }).said;
  ok(all.every((t) => [closed(t, ""), closed(t, T)].every((x) => sumOf(line(inParts(x))) === sumOf(x) && sumOf(steer(inParts(x))) === sumOf(x))), "in a record it reads as what was given, also one put into a running turn");
  const t0 = performance.now(); inParts("\n".repeat(400_000) + "x"); ok(performance.now() - t0 < 500, "a long text takes no time");
}

// ================= on a host, each way that words come in
{
  const home = tempHome("sb-plain-"), STUBS = new URL("./stubs/", import.meta.url).pathname, log = process.env.STUB_LOG = join(home, "stub.log");
  const o = { dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, home, log: () => {} };
  let H = startHost(o);
  const got = () => read(`${log}.parts`).split("\n").filter(Boolean).map((l) => JSON.parse(l)), said = (c) => (typeof c === "string" ? c : c.map((x) => x.text).join("\n\n"));
  const good = (c) => Array.isArray(c) && c.length > 1 && /^\[Sagebrush: [^\n@]*\]$/.test(c.at(-1).text);
  try {
    const { id } = H.chats.create("claude", "one"), over = () => until(() => !H.chats.isRunning(id), 20_000);
    let n = 0; const send = (text, more = {}) => H.chats.send(id, { id: `p${++n}`, text, ...more });
    const last = async (has) => { await until(() => got().some((c) => said(c).includes(has)), 20_000); await over(); return got().filter((c) => said(c).includes(has)); };
    const way = async (what, has, act, more = () => true) => { await act(); const g = await last(has); ok(g.length === 1 && good(g[0]) && more(g[0]), what, g); };
    await way("the person's message", "@w1.txt", () => send("look at @w1.txt"));
    await way("another agent's", "@w2.txt", () => send("see @w2.txt", { from: "docs" }));
    await way("…that begins as a command does: it's words", "@w3.txt", () => send("/compact @w3.txt", { from: "docs" }), (c) => !c[0].text.startsWith("/"));
    await way("a wake", "@w4.txt", () => H.chats.wake(id, { id: "wake-1", text: "/compact @w4.txt" }));
    await way("with what's beside it", "@w5.txt", () => send("look", { context: { path: "@w5.txt", name: "@w5.txt" } }).length && send("so @w5.txt"));
    send("/compact keep @c1.txt"); ok(same(await last("@c1.txt"), ["/compact keep @c1.txt"]), "a command of the person's: as it is", got().at(-1));
    // (into a running turn)
    send("slow one"); await until(() => got().some((c) => said(c).includes("slow one"))); send("@s1.txt", { steer: true, from: "docs" }); send("and @s2.txt", { steer: true }); ok(H.chats.wakeInto(id, { id: "wake-2", text: "saw @s3.txt" }) === true, "(a wake goes into it too)");
    const s = [...await last("@s1.txt"), ...await last("@s2.txt"), ...await last("@s3.txt")]; ok(s.length === 3 && s.every(good), "put into a running turn: the same", s);
    // (what waits beside a command)
    send("slow two"); await until(() => got().some((c) => said(c).includes("slow two"))); send("@q1.txt", { from: "docs" }); send("/compact @q2.txt"); send("@q3.txt", { from: "docs" }); send("then @q4.txt");
    const q = [await last("@q1.txt"), await last("@q3.txt"), await last("@q4.txt")].flat(); ok(q.every(good) && same(await last("@q2.txt"), ["/compact @q2.txt"]), "a command that waits among other messages goes alone, and they as words", [q, await last("@q2.txt")]);
    // (the host ends with a message given, and starts again: known in the agent's record, by start and by steer)
    for (const steer of [false, true]) {
      const has = steer ? "@k2.txt" : "@k1.txt";
      if (steer) { send("hold for long"); await until(() => got().some((c) => said(c).includes("hold for long"))); }
      send(steer ? has : `slow ${has}`, { from: "docs", ...(steer ? { steer } : {}) }); await until(() => got().some((c) => said(c).includes(has)));
      if (steer) await until(() => read(`${log}.told`).includes(has) || true, 1000);
      await Bun.sleep(300); await H.stop(); H = startHost(o); await Bun.sleep(1000); await until(() => !H.chats.isRunning(id), 20_000); await Bun.sleep(500); await over();
      const g = got().filter((c) => said(c).includes(has)); ok(g.length >= 1 && g.every(good) && g.filter((c) => !/From this host/.test(said(c))).length === 1, `given as the host stopped${steer ? ", into a running turn" : ""}: not given as new after its start`, g);
    }
    ok(got().every((c) => good(c) || /^\/compact/.test(c)), "nothing else ever went another way", got().filter((c) => !good(c)));
  } finally { await H.stop(); }
}

// ================= the real program
{
  const bin = process.env.SB_REAL_CLAUDE;
  if (!bin || !existsSync(bin)) ok(true, "the real Claude Code: skipped (SB_REAL_CLAUDE names it)");
  else {
    const home = tempHome("sb-real-"), work = join(home, "work"), N = FORMS("", "/x").length, word = (i) => `WORD-${i}-APRICOT`;
    mkdirSync(join(work, "pear"), { recursive: true }); for (let i = 0; i < N + 8; i++) writeFileSync(join(work, `f${i}.txt`), `word: ${word(i)}\n`); writeFileSync(join(work, "pear", "CHERRY-33.txt"), "x");
    const runs = new Map(); // (each run's own: what the service is sent in it, and the command it asks for)
    const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
    const S = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, async fetch(r) {
      const u = new URL(r.url), b = await r.json().catch(() => null);
      const { asked, hold } = runs.get(u.pathname.split("/")[1]) ?? {};
      if (!asked || !u.pathname.endsWith("/messages")) return Response.json({});
      asked.push(JSON.stringify(b)); const tool = hold && b.tools?.some((t) => t.name === "Bash") && !asked.at(-1).includes("tool_result") ? hold : null;
      const m = { id: `msg_${asked.length}`, type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
      const block = tool ? { start: { type: "tool_use", id: "toolu_1", name: "Bash", input: {} }, delta: { type: "input_json_delta", partial_json: JSON.stringify({ command: tool, description: "wait" }) } } : { start: { type: "text", text: "" }, delta: { type: "text_delta", text: "ok" } };
      const end = tool ? "tool_use" : "end_turn";
      if (!b.stream) return Response.json({ ...m, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
      return sse([{ type: "message_start", message: m }, { type: "content_block_start", index: 0, content_block: block.start }, { type: "content_block_delta", index: 0, delta: block.delta }, { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: end, stop_sequence: null }, usage: { output_tokens: 1 } }, { type: "message_stop" }]);
    } });
    const run = async (contents, { lock = true, steer, tools = "", once = false, again } = {}) => {
      const its = `r${runs.size}`, asked = [], cfg = again?.cfg ?? join(home, `cfg-${Math.random()}`); mkdirSync(cfg, { recursive: true }); runs.set(its, { asked, hold: steer ? "sleep 1" : null });
      const env = { PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: cfg, ANTHROPIC_API_KEY: "made-up", ANTHROPIC_BASE_URL: `http://127.0.0.1:${S.port}/${its}`, DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ...(lock ? { CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1" } : {}) };
      const p = spawnTracked(bin, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--setting-sources", "", "--permission-mode", "bypassPermissions", "--tools", tools, ...(again ? ["--resume", again.session] : [])], { cwd: work, env, stdio: ["pipe", "pipe", "ignore"] });
      const say = (content) => p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n");
      let results = 0, want = 0, steered = false, buf = "", session; const over = new Promise((r) => p.once("exit", r));
      const next = () => { if (want < contents.length) say(contents[want++]); else p.stdin.end(); };
      p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let e; try { e = JSON.parse(l); } catch { continue; } session = e.session_id ?? session; if (steer && !steered && e.type === "assistant" && /tool_use/.test(l)) { steered = true; say(steer); } if (e.type === "result") { results++; if (!once) next(); else setTimeout(() => p.stdin.end(), 1500); } } });
      if (once) { contents.forEach(say); want = contents.length; } else next(); const t = setTimeout(() => p.kill("SIGKILL"), 50_000); await over; clearTimeout(t);
      return { cfg, session, results, sent: asked.join("\n") };
    };
    const SAYS = /@-mentioned|user mentioned/i, clean = (r) => r.results > 0 && !/WORD-\d+-APRICOT/.test(r.sent) && !r.sent.includes("CHERRY-33") && !SAYS.test(r.sent);
    try {
      const texts = Array.from({ length: N }, (_, i) => FORMS(`f${i}.txt`, work)[i]), P = (t) => inParts(closed(t, "")), has = (r, i) => r.sent.includes(word(i));
      const row = (what, r, there) => ok(clean(r) && r.sent.includes(there), what, [r.results, r.sent.match(SAYS), r.sent.slice(-600)]);
      // (each beside its control: the same as one string, without the program's own switch, brings the file. Else this test can't tell)
      const [bare, locked, parts, only] = await Promise.all([run([...texts, "see @pear"], { lock: false }), run([...texts, "see @pear"]), run([...texts, "see @pear"].map(P), { lock: false }), run([...texts, "see @pear"].map((t) => inParts(closed(t, timeNote("UTC")))))]);
      ok(bare.results === N + 1 && texts.every((_, i) => has(bare, i)) && bare.sent.includes("CHERRY-33"), `control: ${N} ways to write a file's name, and a folder's, as one string: each comes with the message`, texts.filter((_, i) => !has(bare, i)));
      ok(locked.results === N + 1 && !/WORD-\d+-APRICOT/.test(locked.sent), "with the program's own switch: not what's in them", locked.sent.slice(-600));
      row("the same in parts, without that switch: nothing comes with them, and nothing is said of it", parts, "see @f1.txt now"); row("…and with it", only, "see @f1.txt now");
      const turned = await run([P("see @f1.txt now").reverse()], { lock: false }); ok(has(turned, 1), "control: with the host's part first, it comes: so that one is last", turned.sent.slice(-600));
      await Promise.all([false, true].map(async (lock) => {
        const w = lock ? "" : ", without that switch";
        const first = await run([P("first @f2.txt")], { lock }), then = await run([P("then @f3.txt")], { lock, again: first }); row(`its session gone on with${w}: nothing`, then, "then @f3.txt"); ok(then.sent.includes("first @f2.txt"), "(…that session)");
        if (!lock) { const c = await run(["then @f4.txt"], { lock, again: first }); ok(has(c, 4), "control: there too, as one string it comes", c.sent.slice(-600)); }
        row(`three messages at once${w}: nothing`, await run([P("one @f5.txt"), P("two @pear"), P("three @f6.txt")], { lock, once: true }), "three @f6.txt");
        const into = await run(["begin"], { lock, steer: P("see @f7.txt and @pear"), tools: "Bash" });
        row(`put into a running turn${w}: nothing`, into, "see @f7.txt and @pear");
      }));
      const c = await run(["one @f5.txt", "three @f6.txt"], { lock: false, once: true }); ok(has(c, 5) || has(c, 6), "control: several at once as strings: it comes", c.sent.slice(-600));
      row("a text that begins as a command does: words, sent as they are", await run([P("/context @f1.txt")], { lock: false }), "/context @f1.txt");
    } finally { S.stop(true); }
  }
}
done();
