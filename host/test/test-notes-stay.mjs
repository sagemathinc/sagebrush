// The person's notes and shared pages that went with a message (chat.given `added`, memory/added.ts) stay with the person's
// own devices: on an assembled host with a real note and a real page, every way by which a chat gets to somebody else, or to
// another agent, is gone once, and none has their words. Each row also looks for words of the chat itself there.
// With SB_REAL_CLAUDE=PATH and SB_REAL_CODEX=PATH the real programs too: each goes on from such a file, against a stand-in
// for its service that keeps what it's sent. To be run with each new version of them.
//   bun host/test/test-notes-stay.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { clonePreamble } from "../../web/agents/chat-clone.ts";
import { findMessage } from "../../web/agents/find-message.ts";
import { fieldsOf } from "../../web/workspace/agent-chat/search.ts";
import { snapshotOf } from "../../web/workspace/agent-chat/snapshot.ts";
import { handoffMarkdown, threadMarkdown } from "../../web/workspace/agent-chat/transcript.ts";
import { foldEvents } from "../../web/workspace/hostlink/host-chats.ts";
import { open } from "../../web/zip/read.ts";
import { contextOf, rolloutName } from "../src/agentfile/context.ts";
import { make } from "../src/agentfile/make.ts";
import { startHost } from "../src/main.ts";
import { withoutNotes } from "../src/memory/taken-out.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("notes-stay");
process.exitCode = 1;
const home = realpathSync(tempHome("sbns-")), work = join(home, "work"), dir = join(home, "state"), pages = join(home, "pages"), STUBS = new URL("./stubs/", import.meta.url).pathname;
mkdirSync(work); mkdirSync(pages, { mode: 0o755 });
for (const [f, t] of [["index.md", "# What is where\n\n---\n\n- walrus-engine.md: the INDEXWORD\n"], ["walrus-engine.md", "# The walrus engine\n\n**At a glance.** It starts cold, GLANCEWORD.\n"]]) writeFileSync(join(pages, f), t, { mode: 0o644 });
// (the stand-ins answer with what they were asked, all of it; here they have an answer of their own)
const stubs = join(home, "stubs"); cpSync(STUBS, stubs, { recursive: true });
for (const [f, re] of [["claude", /`stub reply to: \$\{said\}`/g], ["codex", /`codex reply to: \$\{[^`]*`/g]]) { const s = readFileSync(join(stubs, f), "utf8"), t = s.replace(re, '"Cold. ANSWERWORD"'); if (s === t) throw new Error(`the stand-in for ${f} answers in another way now`); writeFileSync(join(stubs, f), t); }
const LOG = (process.env.STUB_LOG = join(home, "stub.log"));
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx") });
const WORDS = ["NOTEWORD", "PINWORD", "INDEXWORD", "GLANCEWORD", "HANDWORD"], has = (s) => WORDS.filter((w) => String(s).includes(w)), J = (l) => l.map((x) => JSON.stringify(x)).join("\n") + "\n";
const unzip = async (f) => { const z = open(new Uint8Array(readFileSync(f)), { accept: () => true, caps: { entries: 100, perEntry: () => 1e7, total: 1e8 } }), o = {}; for (const e of z.entries) if (!e.name.endsWith("/")) o[e.name] = Buffer.from(await z.read(e.name)).toString(); return o; };
const H = startHost({ dir, name: "attic", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(stubs, "claude"), codex: join(stubs, "codex") }, release: { version: "0.0.0-dev", service: false }, log: () => {} });
try {
  const client = (await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code })).client;
  const call = async (m, p) => { const r = await client.call(m, p); if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.result; };
  const other = H.chats.create("claude", "Other").id;
  // (texts with a line of dashes between empty ones, as what sets the parts of a message apart)
  const dashes = (w) => `${w} one\n\n---\n\n${w} two`;
  await H.tools.call(other, "memory_write", { kind: "lesson", description: "The walrus engine wants NOTEWORD first", body: "x" });
  await call("memory.write", { kind: "decision", description: "Always PINWORD", body: dashes("PINWORD"), pinned: true });
  await call("memory.messages.set", { folder: (await call("memory.messages.look", { folder: pages })).folder });
  let n = 0;
  const turn = async (agent) => {
    const chat = H.chats.create(agent, `Engines ${agent}`).id;
    await call("memory.write", { kind: "handoff", to: `engines-${agent}`, description: "The engine is apart", body: dashes("HANDWORD") });
    H.chats.send(chat, { id: `m${++n}`, text: "How does the walrus engine start? ASKWORD" });
    if (!await until(() => !H.chats.isRunning(chat) && H.chats.get(chat).after(0, 1e9).some((e) => e.params.event?.type === "turn_finished"), 15_000)) throw new Error("the turn didn't end");
    return { chat, evs: H.chats.get(chat).after(0, 1e9), told: JSON.parse(readFileSync(`${LOG}.told`, "utf8").trim().split("\n").at(-1)).text };
  };
  const C = await turn("claude"), X = await turn("codex");
  for (const [who, t] of [["Claude Code", C], ["Codex", X]]) {
    const given = t.evs.find((e) => e.params.added);
    ok(["NOTEWORD", "INDEXWORD", "GLANCEWORD"].every((w) => t.told.includes(w) && given?.params.added.text.includes(w)), `${who} is given the note and the pages, and the log keeps it: there's something to pass on`, t.told);
  }
  ok([C, X].every((t) => t.told.includes("HANDWORD two")) && X.told.includes("PINWORD two") && X.told.startsWith("[The person's standing notes"), "a handoff, and for Codex the standing notes, have their lines of dashes in them", X.told);
  // ---- what the person's own page has, and what it makes of it
  const seen = (await call("chat.events", { conversation: C.chat, after: 0 })).events, T = foldEvents(C.chat, "Engines", "claude", seen, true);
  ok(has(JSON.stringify(T.given ?? {})).length >= 3, "the person's own page has it", T.given);
  const o = { agentName: () => "Claude Code", now: new Date() }, first = T.entries.find((e) => e.kind === "user").id;
  const page = {
    "the chat copied": () => threadMarkdown(T, o), "the chat given to another agent": () => handoffMarkdown(T, o), "a snapshot for a link": () => snapshotOf(T).json,
    "the page's search": () => JSON.stringify([...fieldsOf(T)]), "a clone's summary": () => clonePreamble(T, 5), "find_message in the browser": () => findMessage(T, { words: "walrus" }).text,
  };
  for (const [what, f] of Object.entries(page)) { let s; try { s = f(); } catch (e) { s = `THREW ${e.message}`; } ok(/ASKWORD|walrus engine start/.test(s) && !has(s).length, `${what}: the chat's words, none of the notes' or the pages'`, s); }

  // ---- other agents, and the searches on the host
  const tool = async (name, a) => (await H.tools.call(other, name, a)).text, hits = (r) => JSON.stringify(r);
  const read = await tool("chat_read", { conversation: X.chat, last: 50, tools: true });
  ok(read.includes("ASKWORD") && read.includes("ANSWERWORD") && !has(read).length, "chat_read by another agent: the chat, and none of the notes' or the pages' words", read);
  for (const w of ["INDEXWORD", "GLANCEWORD", "NOTEWORD"]) {
    const by = [await tool("chat_search", { query: w }), await tool("find_message", { words: w, conversation: C.chat }), hits(await call("chat.search", { query: w })), hits(await call("xchat.search", { query: w }))];
    ok(by.every((s) => /\(no(?:thing|ne) found\)|"hits":\[\]/.test(s)), `no search of chats finds ${w}`, by);
  }
  ok((await tool("chat_search", { query: "ASKWORD" })).includes("walrus") && hits(await call("chat.search", { query: "ASKWORD" })).includes(C.chat), "…though they find the chat by its own words");
  const clone = (await call("clone.make", { from: C.chat, summary: true })).conversation;
  H.chats.send(clone, { id: "c1", text: "hello" }); await until(() => !H.chats.isRunning(clone) && H.chats.get(clone).after(0, 1e9).some((e) => e.params.event?.type === "turn_finished"), 15_000);
  const brief = JSON.parse(readFileSync(`${LOG}.told`, "utf8").trim().split("\n").at(-1)).text, its = brief.split("\n\n---\n")[0];
  ok(its.includes("ASKWORD") && !has(its).length, "a clone's summary on the host", its);

  // ---- an agent as a file
  const at = (c) => join(dir, "chats", c), line = (k, type, content) => ({ parentUuid: null, type, message: { role: type, content }, uuid: `aaaaaaaa-0000-4000-8000-${String(k).padStart(12, "0")}`, timestamp: "2026-11-01T10:00:00.000Z" });
  const file = async (t, program, text, who, context = true) => {
    mkdirSync(join(at(t.chat), "agent"), { recursive: true });
    writeFileSync(join(at(t.chat), "agent", program === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl"), text);
    const out = join(home, `${++n}.sbagent`), made = make({ out, chat: at(t.chat), other: who === "other", context, attachments: join(home, "Attachments"), known: [], agent: { program, title: "Engines" }, from: { name: "attic", id: "f".repeat(64) }, by: "test" });
    return { ...(await unzip(out)), left: made.left_out.join("\n") };
  };
  // (as each program keeps a message: whole; in parts, as it was given it; in Codex also cut in pieces anywhere, and shortened)
  const parts = JSON.parse(readFileSync(`${LOG}.parts`, "utf8").trim().split("\n").find((l) => l.includes("GLANCEWORD") && l.includes("ASKWORD"))), input = (...t) => ({ type: "message", role: "user", content: t.map((text) => ({ type: "input_text", text })) });
  const claude = J([line(1, "user", C.told), line(2, "assistant", [{ type: "text", text: "Cold. ANSWERWORD" }]), line(3, "user", parts.content ?? parts.message?.content ?? parts)]);
  const mid = X.told.indexOf("GLANCEWORD") + 3, pieces = [X.told.slice(0, mid - 200), X.told.slice(mid - 200, mid), X.told.slice(mid)];
  const codex = J([{ type: "compacted", payload: { message: "", replacement_history: [input(X.told), input(`ASKWORD at first…812 tokens truncated…${X.told.slice(mid - 20)}`)] } }, { type: "response_item", payload: input(X.told) }, { type: "response_item", payload: input(...pieces) }]);
  for (const [program, t, text, many] of [["claude", C, claude, 2], ["codex", X, codex, 4]]) {
    const z = await file(t, program, text, "other"), c = z[`context/${program}.jsonl`] ?? "", rows = c.trim().split("\n").map((l) => JSON.parse(l));
    ok((c.match(/ASKWORD/g) ?? []).length === many && !/NOTEWORD|PINWORD|INDEXWORD|GLANCEWORD|HANDWORD|WORD first|shared page|standing notes|person's memory/.test(c), `${program}, a file for someone else with what the agent knows: each message, without what was sent with it`, c);
    ok(rows.length >= 3 && !/"text":""/.test(c) && /notes and shared pages that were sent with messages/.test(z.left) && /read in your notes or pages itself/.test(z.left), "…no message is empty, and the file says what's left out and what may be in it", z.left);
    const none = await file(t, program, text, "other", false), mine = await file(t, program, text, "me");
    for (const [what, f] of [["for someone else", none], ["for the person", mine]]) ok(f["log.jsonl"].includes("ASKWORD") && !f["log.jsonl"].includes('"added"') && !has(f["transcript.md"]).length && !f["log.jsonl"].includes("chat.given"), `${program}, a file ${what}: its log and its transcript haven't got it`, f["transcript.md"]);
    ok(!none[`context/${program}.jsonl`] && mine[`context/${program}.jsonl`].includes("GLANCEWORD"), "…(the person's own copy of the context is whole)");
  }
  // ---- sessions from host 0.1.38, whose notes had other headings (old-sessions.json: made-up chats and notes, a stand-in
  //      service, the real Claude Code 2.1.354 and Codex 0.177.4; each program's own lines, of messages and calls only)
  const old38 = JSON.parse(readFileSync(new URL("./old-sessions.json", import.meta.url), "utf8"));
  for (const [program, t] of [["claude", C], ["codex", X]]) {
    const was = old38[program].join("\n") + "\n", z = await file(t, program, was, "other"), c = z[`context/${program}.jsonl`], mine = await file(t, program, was, "me");
    ok(has(was).length === 3 && !has(c).length && (c.match(/ASKWORD/g) ?? []).length === 2 && (c.match(/ANSWERWORD/g) ?? []).length === 2 && c.includes("(left out: a note"), `${program}, a session from host 0.1.38: no note in it, and the chat is whole`, c);
    // ---- what the file says of itself, at each end
    const alone = await file(t, program, was, "other", false), says = (f) => /its project, notes, sensors/.test(f.left);
    ok(!says(z) && /notes and shared pages that were sent with messages/.test(z.left) && says(alone) && !has(alone["log.jsonl"]).length && !says(mine) && /looked up, are in the file/.test(mine.left) && has(mine[`context/${program}.jsonl`]).length === 3, `${program}: a file says that notes stay behind only where they do`, [z.left, alone.left, mine.left]);
  }
  const files = {};
  // ---- what it asked the memory tools (each program's form, as they record it)
  {
    const N = "NOTEWORD first", use = (k, id, name, input) => line(k, "assistant", [{ type: "tool_use", id, name, input }]), res = (k, id, content) => line(k, "user", [{ type: "tool_result", tool_use_id: id, content }]);
    const a = await file(C, "claude", J([line(1, "user", "ASKWORD"), use(2, "t1", "mcp__sagebrush_host__memory_search", { query: N }), res(3, "t1", [{ type: "text", text: N }]), use(4, "t2", "mcp__sagebrush_host__memory_write", { body: N }), res(5, "t2", "Kept: " + N), use(6, "t3", "Bash", { command: "ls LISTWORD" }), res(7, "t3", "FILEWORD")]), "other");
    const ac = (files.claude = a["context/claude.jsonl"]), ar = ac.trim().split("\n").map((l) => JSON.parse(l)), ids = ar.flatMap((l) => (Array.isArray(l.message.content) ? l.message.content : []).map((b) => b.id ?? b.tool_use_id));
    ok(!ac.includes("NOTEWORD") && ac.includes("LISTWORD") && ac.includes("FILEWORD") && ids.join() === "t1,t1,t2,t2,t3,t3" && /what it asked your memory/.test(a.left), "claude: what the memory tools were asked and answered is out, each call still has its answer, and another tool's stay", ac);
    const call = (call_id, name, x) => ({ type: "response_item", payload: { type: x.input === undefined ? "function_call" : "custom_tool_call", call_id, name, ...x } }), out = (call_id, output, type = "custom_tool_call_output") => ({ type: "response_item", payload: { type, call_id, output } }), T = (...t) => t.map((text) => ({ type: "input_text", text })), fo = "function_call_output";
    const rows = [{ type: "response_item", payload: input("ASKWORD") }, call("d", "memory_read", { arguments: `{"id":"${N}"}` }), out("d", N, fo),
      call("s", "exec", { input: `text(await tools.mcp__sagebrush_host__memory_write({body: "${N}"}))` }), out("s", T("Script completed\n", N)),
      call("l", "exec", { input: "text(await tools.mcp__sagebrush_host__memory_search({}))" }), out("l", "Script running with cell ID 7\n" + N), call("w", "wait", { arguments: '{"cell_id":"7"}' }), out("w", T("Script running with cell ID 8\n", N), fo), call("w2", "wait", { arguments: '{"cell_id":"8"}' }), out("w2", T("Script completed\n", N), fo),
      call("o", "exec", { input: "LISTWORD" }), out("o", "Script running with cell ID 9\n"), call("ow", "wait", { arguments: '{"cell_id":"9"}' }), out("ow", T("FILEWORD"), fo)];
    files.codex = (await file(X, "codex", J(rows), "other"))["context/codex.jsonl"];
    const b = (await file(X, "codex", J([{ type: "compacted", payload: { message: "", replacement_history: rows.slice(0, 3).map((r) => r.payload) } }, ...rows]), "other"))["context/codex.jsonl"];
    ok(!b.includes("NOTEWORD") && b.includes("LISTWORD") && b.includes("FILEWORD") && (b.match(/"call_id"/g) ?? []).length === 16, "codex: the same, called by name, in a script, in one that's waited for, and before a compaction", b);
    const old = (await file(X, "codex", J([{ type: "response_item", payload: input("ASKWORD") }, call("x", "wait", { arguments: '{"cell_id":"3"}' }), out("x", T("Script completed\n", N), fo)]), "other"))["context/codex.jsonl"];
    ok(!old.includes("NOTEWORD") && old.includes('"cell_id'), "codex: the answer of a wait for a script that began before a compaction is out", old);
    const kept = (await file(X, "codex", J([{ type: "response_item", payload: input("ASKWORD") }, call("k0", "exec", { input: 'load("EARLYWORD")' }), out("k0", "FILEWORD"), call("k1", "exec", { input: 'store("a", await tools.mcp__sagebrush_host__memory_read({}))' }), out("k1", "kept"), call("k2", "exec", { input: 'text(load("a"))' }), out("k2", N), call("k3", "exec", { input: "LISTWORD" }), out("k3", "LASTWORD")]), "other"))["context/codex.jsonl"];
    ok(!kept.includes("NOTEWORD") && ["EARLYWORD", "FILEWORD", "LISTWORD", "LASTWORD"].every((w) => kept.includes(w)), "codex: an answer that a script keeps for a later one is out there too", kept);
    const before = (await file(X, "codex", J([{ type: "compacted", payload: { message: "", replacement_history: [input("ASKWORD")] } }, call("b", "exec", { input: 'text(load("a"))' }), out("b", N), call("b2", "exec", { input: "LISTWORD" }), out("b2", "FILEWORD")]), "other"))["context/codex.jsonl"];
    ok(!before.includes("NOTEWORD") && before.includes("FILEWORD"), "codex: after a compaction, a script that loads something is out: what was stored before isn't known", before);
    const again = (await file(X, "codex", J([...rows, call("g", "exec", { input: "text(await tools.mcp__sagebrush_host__memory_index({}))" }), out("g", "Script running with cell ID 9\n"), call("gw", "wait", { arguments: '{"cell_id":"9"}' }), out("gw", N, fo)]), "other"))["context/codex.jsonl"];
    ok(!again.includes("NOTEWORD") && again.includes("FILEWORD"), "codex: a cell's number that a later script has again is that one's", again);
    ok((await file(X, "codex", J(rows), "me"))["context/codex.jsonl"].includes("NOTEWORD"), "…the person's own copy has them");
  }
  // ---- the real programs go on from it
  {
    const asked = { claude: [], codex: [] }, sse = (l) => new Response(l.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
    const S = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(r) {
      const way = new URL(r.url).pathname.split("/").at(-1), b = await r.text();
      if (way === "responses") { asked.codex.push(b); return sse([{ type: "response.created", response: { id: "r1" } }, { type: "response.output_item.done", output_index: 0, item: { type: "message", id: "m1", role: "assistant", content: [{ type: "output_text", text: "WENTON" }] } }, { type: "response.completed", response: { id: "r1", usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }]); }
      if (way !== "messages") return Response.json({ data: [], models: [] });
      asked.claude.push(b);
      return sse([{ type: "message_start", message: { id: "m1", type: "message", role: "assistant", model: JSON.parse(b).model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "WENTON" } }, { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }, { type: "message_stop" }]);
    } });
    const id = "bbbbbbbb-0000-4000-8000-000000000001", now = Date.now(), put = (f, text) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); };
    /** what it's sent for one more message, as its service takes it: each call with its answer */
    const goesOn = (program, args, env) => new Promise((done) => {
      const p = spawn(process.env[`SB_REAL_${program.toUpperCase()}`], args, { cwd: work, env: { PATH: "/usr/bin:/bin", HOME: join(home, `real-${program}`), ...env }, stdio: ["ignore", "pipe", "pipe"] }); let out = "";
      for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; });
      const t = setTimeout(() => p.kill("SIGKILL"), 15_000); p.on("error", () => done({ out: "not started", sent: "" })); p.on("close", () => { clearTimeout(t); done({ out, sent: asked[program].find((b) => b.includes("GOONWORD")) ?? "" }); });
    });
    const fits = ({ out, sent }, calls) => out.includes("WENTON") && ["ASKWORD", "LISTWORD", "FILEWORD", "(left out: a note"].every((w) => sent.includes(w)) && !/NOTEWORD|GLANCEWORD|INDEXWORD/.test(sent) && calls.length > 1;
    const claudeOn = async () => {
      const at = join(home, "real-claude", ".claude"), x = contextOf("claude", files.claude, { id, cwd: work, now });
      put(join(at, "projects", work.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`), x.text);
      const r = await goesOn("claude", ["-p", "GOONWORD", "--resume", id, "--strict-mcp-config", "--tools", ""], { CLAUDE_CONFIG_DIR: at, ANTHROPIC_API_KEY: "made-up", ANTHROPIC_BASE_URL: `http://127.0.0.1:${S.port}`, DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });
      const bs = r.sent ? JSON.parse(r.sent).messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])) : [], u = bs.filter((b) => b.type === "tool_use").map((b) => b.id), a = bs.filter((b) => b.type === "tool_result").map((b) => b.tool_use_id);
      ok(fits(r, u) && u.join() === a.join(), "the real Claude Code goes on from such a file: it has the chat, and each call its answer", [r.out.slice(-400), u, a, r.sent.slice(0, 300)]);
    };
    const codexOn = async () => {
      const at = join(home, "real-codex", ".codex"), x = contextOf("codex", files.codex, { id, cwd: work, now, provider: "stand" });
      put(join(at, rolloutName(id, now)), x.text);
      put(join(at, "config.toml"), `model = "gpt-5"\nmodel_provider = "stand"\n[model_providers.stand]\nname = "stand"\nbase_url = "http://127.0.0.1:${S.port}/v1"\nwire_api = "responses"\nenv_key = "STAND_KEY"\n[analytics]\nenabled = false\n`);
      const r = await goesOn("codex", ["exec", "--skip-git-repo-check", "resume", id, "GOONWORD"], { CODEX_HOME: at, STAND_KEY: "made-up" });
      const is = r.sent ? JSON.parse(r.sent).input : [], u = is.filter((i) => /_call$/.test(i.type)).map((i) => i.call_id), a = is.filter((i) => /_call_output$/.test(i.type)).map((i) => i.call_id);
      ok(fits(r, u) && u.toSorted().join() === a.toSorted().join(), "the real Codex goes on from such a file: it has the chat, and each call its answer", [r.out.slice(-400), u, a, r.sent.slice(0, 300)]);
    };
    try { await Promise.all([["Claude Code", "SB_REAL_CLAUDE", claudeOn], ["Codex", "SB_REAL_CODEX", codexOn]].map(([who, name, f]) => (process.env[name] ? f() : ok(true, `the real ${who}: skipped (${name} names it)`)))); } finally { S.stop(true); }
  }
  const S = "\n\n---\n", txt = (...t) => withoutNotes(t).join("|"), P = "[The person's standing notes from memory, as they are now (quoted, theirs):]\n- a\n  > ---\n  > b", M = "[Memory that may be relevant to this message: x]\n- c\n", F = "[From the shared page p/x.md, y]\n> z";
  const cut = [txt(`${P}${S}Hello${S}${M}${S}${F}${S}[You run as m.]`), txt(`Hello${S}${M}${S}${F}`), txt(`[The host says.]${P}${S}Hel`, `lo${S}${M.slice(0, 9)}`, M.slice(9) + S, "[You run as m.]")];
  ok(cut[0] === `Hello${S}[You run as m.]` && cut[1] === "Hello" && cut[2].replaceAll("|", "") === `[The host says.]Hello${S}[You run as m.]`, "what stands before, between and after the parts stays, also where a message is in pieces", cut);
  const gap = withoutNotes([`ASKWORD and mo…812 tokens truncated…ail of NOTEWORD${S}[This computer's shared pages: x]\n> y`], true)[0];
  ok(gap === "ASKWORD and mo…812 tokens truncated…", "a shortened message where another part begins after the gap: nothing from the gap on stays", gap);
  ok(txt(`Hello${S}[Notes from memory aren't added to messages on this computer, as the person set it: z]${S}[You run as m.]`) === `Hello${S}[You run as m.]`, "the line that says no notes come goes too");
  ok(txt("I read [The person's memory: 3 notes] there", " and more") === "I read [The person's memory: 3 notes] there| and more" && txt("") === "", "a message that only speaks of them stays as it is");
  process.exitCode = 0;
} catch (e) { ok(false, "the test ran to its end", e.stack); }
finally { await H.stop?.(); }
done();
