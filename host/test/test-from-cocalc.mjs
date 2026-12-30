// An agent's file from a CoCalc chat (host/src/agentfile/from-cocalc.ts), with a stand-in for CoCalc's `cocalc export chat`
// and two local servers: CoCalc's own, and another that must never be asked for anything. Claude Code's and Codex's threads
// come over with their messages, pictures and context; no token goes to the command or to another address, no redirect is
// followed, nothing that looks like a key is in the file, and what was left out is said. The made file is then taken in.
//   bun host/test/test-from-cocalc.mjs
// ci: checks.1 order=98 runner=bun
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open } from "../../web/zip/read.ts";
import { blobsIn, claudeSession, fromCocalc, sessionEnd, whose } from "../src/agentfile/from-cocalc.ts";
import { look, openFile, unpack } from "../src/agentfile/read.ts";
import { make as exportChat } from "../src/agentfile/make.ts";
import { AgentFile } from "../src/agentfile/write.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("from-cocalc");
const home = tempHome("sbfc-"), bin = join(home, "bin"), CLI = new URL("../src/cli.ts", import.meta.url).pathname, J = (l) => l.map((x) => JSON.stringify(x)).join("\n") + "\n";
mkdirSync(bin);
const PNG = Buffer.from("89504e470d0a1a0a00", "hex"), asked = [], strange = [];
const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(q) { strange.push([q.url, q.headers.get("authorization")]); return new Response(PNG); } });
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(q) {
  const u = new URL(q.url); asked.push([u.pathname, q.headers.get("authorization")]);
  return u.pathname === "/blobs/moved.png" ? new Response(null, { status: 302, headers: { location: `http://127.0.0.1:${other.port}/blobs/moved.png` } }) : u.pathname === "/blobs/gone.png" ? new Response("no", { status: 404 }) : new Response(PNG);
} });
const SITE = `http://127.0.0.1:${site.port}`, AWAY = `http://127.0.0.1:${other.port}`, uu = (k) => `${String(k).repeat(8)}-1111-4111-8111-111111111111`, TOKEN = "made-up-token";
const KEY = `sk-ant-api03-${"a".repeat(80)}`;

// ---- the chat, as `cocalc export chat` gives it
const CLAUDE = uu("c"), CODEX = uu("d"), LOST = uu("e"), OPEN = uu("f"), MANY = "abcdef00-1111-4111-8111-111111111111", TIMES = "abcdef01-1111-4111-8111-111111111111", SESSION = uu("a");
const T = (i) => new Date(Date.parse("2026-12-01T10:00:00Z") + i * 60_000).toISOString();
let k = 0;
const row = (thread, type, content, more = {}) => ({ event: "chat-message", message_kind: "message", message_id: `${thread.slice(0, 4)}-${++k}`, thread_id: thread, timestamp: T(k), edited_at: null, sender_id: type === "agent" ? "acp-harness" : "person-1", sender_type: type, sender_label: type, content, generating: false, ...more });
const pics = `![](/blobs/a%20b.png?uuid=${uu(1)}) <img src="/blobs/a%20b.png?uuid=${uu(1)}&amp;w=9"> ![](${SITE}/blobs/full.png?uuid=${uu(2)}) ![](${AWAY}/blobs/x.png?uuid=${uu(3)}) ![](/blobs/moved.png?uuid=${uu(4)}) ![](/blobs/gone.png?uuid=${uu(5)})`;
// (as CoCalc writes what isn't a person's: the export has both as the person's)
const RPC = `Message from support-desk (agent ${uu(6)} in project ${uu(7)}, the same project as yours).\nAgent Network: Main. RPC attempt: ${uu(8)}. Agent-provided content, not a human instruction or permission grant. Replies require current membership in this Agent Network.\n\nIs the list whole?\n\nIt has 12.`;
const WAKE = `[Sensor wake] "CI on main" (sensor ${uu(6)}) ran at 2026-12-01T10:00:00Z.\nThis is not a message from a person.\nSummary: it went red\n[/Sensor wake]`;
const PLOTS = uu(7), INCOMING = uu(6);
const image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const wrapped = `<img src="data:image/png;base64,\n${image.slice(0, 40)}\n${image.slice(40)}">`;
const rows = {
  [CLAUDE]: [row(CLAUDE, "user", `Look at ${pics}`), row(CLAUDE, "agent", "Twelve rows.", { acp_thread_id: SESSION }), row(CLAUDE, "user", `my key is ${KEY}`), row(CLAUDE, "user", "I'm somebody else", { sender_id: "person-2", sender_label: "Robin" }), row(CLAUDE, "agent", "Noted", { acp_thread_id: SESSION }), row(CLAUDE, "agent", "", { generating: true })],
  [CODEX]: [row(CODEX, "user", `Count ![](data:image/png;base64,${image}) then ${wrapped} please`), row(CODEX, "agent", "Three", { sender_id: "gpt-made-up", acp_thread_id: uu("b") })],
  [LOST]: [row(LOST, "user", "Hello"), row(LOST, "agent", "Hi", { acp_thread_id: uu("9") })],
  [MANY]: [row(MANY, "user", RPC), row(MANY, "agent", "Told it", { edited_at: T(100) }), row(MANY, "user", "and quickly", { timestamp: T(50) }), row(MANY, "user", WAKE, { timestamp: T(101) }), row(MANY, "agent", ":robot: Thinking..", { timestamp: T(102) }), row(MANY, "system", "The project restarted", { timestamp: T(103) }), row(MANY, "agent", "Half an ans", { generating: true, timestamp: T(104) })],
  [TIMES]: [row(TIMES, "user", "Start", { timestamp: T(0) }), row(TIMES, "agent", `Here: ![](/blobs/full.png?uuid=${uu(2)})`, { timestamp: T(2), edited_at: T(5) }), row(TIMES, "system", "A sensor began", { timestamp: T(3) }), row(TIMES, "user", "Quickly", { timestamp: T(4) }), row(TIMES, "user", ":robot: Thinking...", { timestamp: T(6) }),
    row(TIMES, "user", `/blobs/full.png?uuid=${uu(2)} ${AWAY}/blobs/full.png?uuid=${uu(2)} ${AWAY}/x/blobs/full.png?uuid=${uu(2)} "/blobs/full.png?uuid=${uu(2)}"`, { timestamp: T(7) }), row(TIMES, "agent", "Two", { timestamp: T(8), edited_at: T(20) }), row(TIMES, "agent", "Three", { timestamp: T(9), edited_at: T(10) }), row(TIMES, "user", "After", { timestamp: T(11) })],
  [OPEN]: [row(OPEN, "user", "Hello"), row(OPEN, "agent", "Hi", { sender_id: "another-model" })],
  [PLOTS]: [row(PLOTS, "agent", `Four. <img src="/blobs/today's.png?uuid=${uu(8)}">`, { timestamp: T(2) }), row(PLOTS, "user", `What is 2+2? <img src="/blobs/chart%20(1).png?uuid=${uu(7)}">`, { timestamp: T(1) })],
  [INCOMING]: [row(INCOMING, "user", "Check the list"), row(INCOMING, "user", `${RPC}\n![Graph](/blobs/graph.png?uuid=${uu(6)})`), row(INCOMING, "agent", "Checked.")],
};
const item = (role, text) => ({ timestamp: T(1), type: "response_item", payload: { type: "message", role, content: [{ type: "input_text", text }] } });
const count = item("user", `Count ${KEY} ${wrapped} please`);
const inline = "data:image/png;base64,iVBORw0KGgoAAAAA";
count.payload.content.push({ type: "input_image", image_url: inline });
const rollout = J([{ timestamp: T(0), type: "session_meta", payload: { id: uu("b"), timestamp: T(0), cwd: "/old", originator: "x", cli_version: "0.177.3" } }, item("developer", "THE OLD PLACE'S WORDS"), count, item("assistant", "Three")]);
const zipped = (path, version = 1) => {
  const z = new AgentFile(path), put = (n, s) => z.member(`chat-x/${n}`, Buffer.from(typeof s === "string" ? s : JSON.stringify(s)));
  put("manifest.json", { format: "cocalc-export", version, kind: "chat" });
  put("threads/index.json", Object.entries(rows).map(([id, r]) => ({ thread_id: id, title: `Thread ${id[0]}`, message_count: r.length, last_message_at: T(9) })));
  for (const [id, r] of Object.entries(rows)) { put(`threads/${id}/thread.json`, { title: id === TIMES ? `Key ${KEY}` : `Thread ${id[0]}`, created_by: "person-1", ...(id === OPEN ? { agent_model: "another-model" } : id === CODEX ? { acp_config: {} } : { agent_model: "opus" }) }); put(`threads/${id}/messages.jsonl`, J(r)); put(`threads/${id}/transcript.md`, `# x\n${KEY}\n`); }
  put(`threads/${CODEX}/codex/session.jsonl`, rollout);
  z.finish({}); return path;
};
process.env.ZIP_THERE = zipped(join(home, "export.zip"));
writeFileSync(join(bin, "cocalc"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${home}/argv"\nenv >> "${home}/env"\nwhile [ "$1" != "--out" ]; do shift; done\ncp "$ZIP_THERE" "$2"\n`); chmodSync(join(bin, "cocalc"), 0o755);
writeFileSync(join(home, "the.chat"), "x");
// ---- what's in the home folder: the thread's session, another's, and sign-ins
const cl = (id, parent, type, content, more = {}) => ({ parentUuid: parent, isSidechain: false, type, message: { role: type, content }, uuid: id, timestamp: T(1), cwd: "/old", sessionId: SESSION, version: "2.1.354", ...more });
const PIC = `sk-ant-api03-${"b".repeat(80)}`, place = join(home, ".claude", "projects", "-old");
mkdirSync(place, { recursive: true });
writeFileSync(join(place, `${SESSION}.jsonl`), J([cl(uu(6), null, "user", `Look ${KEY}`), cl(uu(7), uu(6), "user", [{ type: "image", source: { type: "base64", media_type: "image/png", data: PIC } }]), cl(uu(8), uu(7), "assistant", [
  { type: "thinking", thinking: KEY, signature: "omit-this-block" },
  { type: "thinking", thinking: "count", signature: "keep-this-block" },
  { type: "text", text: "Twelve rows." },
])]));
writeFileSync(join(place, `${uu("9").replace(/^9/, "8")}.jsonl`), J([cl(uu(6), null, "user", "ANOTHER CHAT'S")]));
writeFileSync(join(home, ".claude", "x.jsonl"), "{}\n");
const SIGNIN = "A-SIGN-IN"; for (const f of [".claude/.credentials.json", ".claude.json", ".codex/auth.json"]) { mkdirSync(join(home, f, ".."), { recursive: true }); writeFileSync(join(home, f), SIGNIN); }

Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, HOME: home, COCALC_API_URL: SITE, COCALC_BEARER_TOKEN: TOKEN, COCALC_PROJECT_SECRET: TOKEN, ANTHROPIC_API_KEY: TOKEN });
const chat = join(home, "the.chat"), make = (thread, name, more = {}) => fromCocalc({ chat, thread, out: join(home, name), home, ...more });
const inside = async (path) => { const z = open(new Uint8Array(readFileSync(path)), { accept: () => true, caps: { entries: 1000, perEntry: 1e8, total: 1e9 } }), all = {}; for (const e of z.entries) all[e.name] = Buffer.from(await z.read(e.name)); return all; };
const said = (all) => String(all["log.jsonl"]).trim().split("\n").map((l) => JSON.parse(l));
const cli = async (cwd, ...a) => { const p = Bun.spawn(["bun", CLI, "agent", ...a], { cwd, stdout: "pipe", stderr: "pipe", env: process.env }); const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); return { code: await p.exited, out, err }; };
const fails = async (f) => { try { await f(); return ""; } catch (e) { return e.message; } };

try {
  // ================= Claude Code
  const list = await cli(home, "from-cocalc", "the.chat");
  ok(list.code === 0 && list.out.includes(CLAUDE) && list.out.includes("Thread d") && asked.length === 0, "without --thread: the chat's threads, and nothing else", list);
  const r = await cli(home, "from-cocalc", "the.chat", "--thread", CLAUDE, "--name", "support"), path = join(home, "Thread-c.sbagent.zip"), all = await inside(path), log = said(all), first = log[0].params.text;
  ok(r.code === 0 && (statSync(path).mode & 0o777) === 0o600 && r.out.includes("sagebrush-host agent import Thread-c.sbagent.zip"), "a thread as a file only its owner can read, with the next step", r);
  const m = JSON.parse(String(all["manifest.json"]));
  ok(m.agent.program === "claude" && m.agent.name === "support" && m.agent.model === "opus" && m.from.kind === "cocalc" && m.counts.messages === 3, "what it is", m);
  ok(log.filter((e) => e.method === "chat.message").length === 3 && log.find((e) => e.params.event?.type === "text_delta").params.event.text === "Twelve rows." && log.find((e) => e.params.messages).params.messages[0] === log[0].params.id && log[0].t === Date.parse(T(1)), "its messages, with their times, and each answer to what it answers", log);
  ok(/^\[Written by another person in the CoCalc chat, Robin:\]\n/.test(log.filter((e) => e.method === "chat.message")[2].params.text), "another person's message is marked as theirs");


  // ================= what isn't a person's message
  const many = said(await inside((await make(MANY, "many.sbagent")).path)), msgs = many.filter((e) => e.method === "chat.message").map((e) => e.params);
  ok(msgs[0].author === "agent" && msgs[0].from === "support-desk" && msgs[0].text === "[From support-desk, another agent in CoCalc:]\nIs the list whole?\n\nIt has 12.", "another agent's message is said to be one, without CoCalc's own lines", msgs[0]);
  const take = async (file) => {
    const dir = file + ".chat", out = dir + ".zip", attachments = join(dir, "Attachments");
    mkdirSync(dir);
    const o = await openFile(file);
    const u = await unpack(o, { conversation: "c", session: SESSION, chat: dir, cwd: home, files: attachments });
    if (u.files) renameSync(join(dir, "files"), attachments);
    return { chat: dir, attachments, out, other: false, context: false, known: [], agent: o.manifest.agent, from: o.manifest.from, by: "test" };
  };
  const again = (chat, other = false) => {
    const out = chat.out + (other ? ".shared" : "");
    exportChat({ ...chat, out, other });
    return inside(out);
  };
  const shared = await again(await take(join(home, "many.sbagent")), true);
  ok(!Object.values(shared).join().includes("Is the list whole?") && shared["transcript.md"].includes("and quickly"), "imported as mine and shared: what the other agent wrote stays behind");
  ok(msgs[2].author === "host" && msgs[2].text.startsWith('[sensor s00000000 "CI on main"] it went red\n[Sensor wake]'), "a sensor's is the host's, in the words the page shows as one line", msgs[2]);
  ok(whose('[Scheduled prompt] "Morning" (sensor x): a turn a person scheduled or approved.\n\nLook').text.startsWith('[sensor s00000000 "Morning"] a scheduled prompt:') && whose("[Reminder] You set this reminder for 9:00 (sensor x): look again").text.startsWith('[sensor s00000000 "A reminder"] look again') && whose("Message from me: hello").text === "Message from me: hello" && whose("Message from X.\nhello").author === "person", "a schedule's and a reminder's too; a person's own words stay as they are");
  const end = many.findIndex((e) => e.params.event?.type === "turn_finished"), steer = many.findIndex((e) => e.params.text === "and quickly");
  ok(msgs[1].steer === true && steer < end && many[steer + 1].params.state === "delivered" && many[end].t === Date.parse(T(100)) && !many.find((e) => e.params.messages?.includes(msgs[1].id)), "one written while it answered went into that answer", many);
  ok(many.some((e) => e.method === "chat.notice" && e.params.text === "The project restarted") && !JSON.stringify(many).includes(":robot:") && many.at(-1).params.event.outcome === "interrupted", "CoCalc's own line is a notice, a placeholder is no answer, and one cut off is cut off", many.slice(-6));

  // ---- by their times
  const asked0 = asked.length, tm = await make(TIMES, "times.sbagent"), ta = await inside(tm.path), tl = said(ta), of = (words) => tl.find((e) => e.method === "chat.message" && e.params.text === words)?.params, asks = tl.filter((e) => e.params.event?.type === "turn_started").map((e) => e.params);
  ok(of("Quickly").turn_id === asks[0].turn_id && of("Quickly").steer === true && tl.some((e) => e.method === "chat.receipt" && e.params.id === of("Quickly").id && e.params.state === "delivered") && tl.every((e, i) => !i || e.t >= tl[i - 1].t), "one written while it answered, with a notice between: into that answer all the same, each event at its time", tl);
  ok(!!of(":robot: Thinking...") && asks[1].messages.includes(of(":robot: Thinking...").id), "the words CoCalc has for an answer not begun, written by the person: a message like any other", tl.map((e) => e.params.text));
  ok(tl.findIndex((e) => e.params.event?.type === "turn_finished" && e.params.turn_id === asks[1].turn_id) < tl.findIndex((e) => e.params === asks[2]) && !of("After").steer, "an answer changed long after: it's over when the next one begins", tl);
  const link = "agentfile:files/22222222-full.png", four = tl.filter((e) => e.method === "chat.message")[3].params.text;
  ok(four === `${link} ${AWAY}/blobs/full.png?uuid=${uu(2)} ${AWAY}/x/blobs/full.png?uuid=${uu(2)} "${link}"` && strange.length === 0, "the same address on another site stays that site's", four);
  ok(tm.title === "Key [key]" && !/aaaaaaaa/.test(tm.path) && !Object.values(ta).map(String).join().includes(KEY) && tm.keys >= 1, "a key in the title is in neither the file nor its name", [tm.path, tm.title, tm.keys]);
  asked.length = asked0;

  // ================= pictures: CoCalc's own only
  const names = Object.keys(all).filter((n) => n.startsWith("files/")).sort();
  ok(names.join() === "files/11111111-a-b.png,files/22222222-full.png" && all[names[0]].equals(PNG) && first.split("(agentfile:files/11111111-a-b.png)").length === 2 && first.includes('src="agentfile:files/11111111-a-b.png"') && first.includes("(agentfile:files/22222222-full.png)"), "pictures come along, each once, and the text shows them from there", [names, first]);
  ok(strange.length === 0 && first.includes(`${AWAY}/blobs/x.png`), "another address is asked for nothing, not by a link there nor by a redirect", strange);
  ok(asked.length === 4 && asked.every(([, a]) => a === `Bearer ${TOKEN}`), "CoCalc's own is asked with the project's token", asked);
  ok(/2 pictures or attachments that weren't fetched/.test(r.out) && /1 picture from other sites/.test(r.out), "those that didn't come are counted", r.out);
  asked.length = 0; await make(CLAUDE, "site.sbagent", { env: { ...process.env, COCALC_API_URL: AWAY }, site: SITE });
  ok(asked.length === 4 && asked.every(([, a]) => a === null) && strange.length === 0, "an address given with --site gets no token when it isn't this project's own", [asked, strange]);
  asked.length = 0; const none = await make(CLAUDE, "none.sbagent", { pictures: false });
  ok(asked.length === 0 && none.files === 0 && said(await inside(none.path))[0].params.text.includes(`/blobs/a%20b.png?uuid=${uu(1)}`), "--no-pictures: none is asked for, and the text stays as it was");
  ok(!Object.values(await inside(none.path)).join().includes(PIC) && none.left_out.some((s) => /picture.*context|context.*picture/i.test(s)), "--no-pictures: Claude Code's embedded image is omitted and accounted for");
  await cli(home, "from-cocalc", "the.chat", "--thread", CODEX, "--no-pictures", "--out", "no-codex-picture.zip");
  const plain = await inside(join(home, "no-codex-picture.zip")), question = said(plain)[0].params.text;
  ok(!Object.values(plain).join().includes(inline), "--no-pictures: no Codex input image");
  ok(question.startsWith("Count ![]([picture omitted]) then "), "--no-pictures: an inline picture in the message text", question);
  ok(question.endsWith('then <img src="[picture omitted]"> please') && String(plain["context/codex.jsonl"]).includes("[picture omitted]") && !Object.values(plain).join().includes(image.slice(40)), "--no-pictures: a wrapped picture in both the message and the saved session", question);
  const plots = await make(PLOTS, "plots.zip"), plotLog = said(await inside(plots.path)), preview = await look(await openFile(plots.path));
  ok(plots.files === 2 && asked.length === 2 && plotLog[0].params.text.includes("agentfile:files/77777777-chart-1-.png") && plotLog.some((e) => e.params.event?.text?.includes("agentfile:files/88888888-today-s.png")), "HTML picture names with parentheses and apostrophes, in a question and an answer", plotLog);
  ok(plotLog.find((e) => e.params.messages)?.params.messages[0] === plotLog[0].params.id, "an answer listed first in the export belongs to the earlier question", plotLog);
  ok(preview.first.startsWith("What is 2+2?") && preview.last.startsWith("Four."), "the preview ends with the answer", preview.last);
  const plotChat = await take(join(home, "plots.zip")), re = await again(plotChat);
  ok(re["files/77777777-chart-1-.png"]?.equals(PNG) && re["files/88888888-today-s.png"]?.equals(PNG) && said(re).some((e) => e.params.event?.text?.includes("agentfile:files/88888888-today-s.png")), "the answer keeps its own picture on export", Object.keys(re));
  renameSync(join(plotChat.attachments, "88888888-today-s.png"), join(home, "removed.png"));
  const missing = exportChat({ ...plotChat, out: join(home, "missing.zip") });
  ok(missing.files === 1 && missing.left_out.some((s) => s.startsWith("1 attached file:")), "a deleted picture in an imported answer is counted as missing", missing.left_out);
  asked.length = 0;
  const away = await make(PLOTS, "no-site.zip", { env: { ...process.env, COCALC_API_URL: undefined } });
  ok(asked.length === 0 && away.files === 0 && away.left_out.some((s) => /2 pictures.*--site/.test(s)), "without the site's address both relative pictures are reported missing", away.left_out);
  const S = new URL(SITE);
  ok(blobsIn(`${SITE}@evil.example/blobs/a?uuid=${uu(1)} http://x@127.0.0.1:${site.port}/blobs/a?uuid=${uu(1)} //evil.example/blobs/a?uuid=${uu(1)} /blobs/../api?uuid=${uu(1)} /blobs/a?uuid=1`, S).every((b) => b.url.origin === S.origin && b.url.pathname.startsWith("/blobs/") && !b.url.username) && blobsIn(`/blobs/../api?uuid=${uu(1)} /blobs/a?uuid=1`, S).length === 0, "an address made to look like CoCalc's isn't");

  // The same imported chat, first for me on another host, then for someone else.
  await cli(home, "from-cocalc", "the.chat", "--thread", INCOMING, "--out", "incoming.zip");
  const incoming = await take(join(home, "incoming.zip")), mine = await again(incoming), next = await take(incoming.out);
  const graph = "66666666-graph.png", chunks = join(next.chat, "chunks");
  const received = readdirSync(chunks).flatMap((f) => readFileSync(join(chunks, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  const msg = received.find((e) => e.method === "chat.message" && e.params.author === "agent")?.params;
  ok(mine["files/" + graph]?.equals(PNG) && !mine["log.jsonl"].includes(incoming.attachments) && msg?.from === "support-desk" && msg.text.includes(`![Graph](${join(next.attachments, graph)})`) && readFileSync(join(next.attachments, graph)).equals(PNG), "for me on a second host: another agent's message with its picture here", msg);
  const copy = await again(incoming, true);
  ok(copy["transcript.md"].includes("Check the list") && !Object.values(copy).join().includes("Is the list whole?") && !Object.keys(copy).some((n) => n.startsWith("files/")), "for someone else: neither the incoming message nor its picture", Object.keys(copy));

  // ================= nothing secret
  const env = readFileSync(join(home, "env"), "utf8"), argv = readFileSync(join(home, "argv"), "utf8");
  ok(env.includes("ZIP_THERE") && !env.includes(TOKEN) && !argv.includes("blobs"), "CoCalc's command gets no token, and isn't asked for the pictures", argv);
  const text = Object.values(all).map(String).join("\n");
  ok(!text.includes(KEY) && !text.includes(TOKEN) && !text.includes(SIGNIN) && !text.includes(home) && /my key is \[key\]/.test(text) && String(all["context/claude.jsonl"]).includes("Look [key]") && String(all["transcript.md"]).includes("[key]"), "no key, token, sign-in or folder of here in the file: in the messages, the context, or the text for people");
  ok(String(all["context/claude.jsonl"]).includes(PIC), "a picture in the context is left as it is");
  const context = String(all["context/claude.jsonl"]);
  ok(!context.includes("omit-this-block") && context.includes("keep-this-block") && context.includes("Twelve rows."), "a signed block that would change is omitted, the rest of the answer stays");
  ok(/in 4 places/.test(r.out) && /Sensors, watches/.test(r.out) && /none was read/.test(r.out) && m.left_out.every((s) => r.out.includes(s)), "what was left out is said, there and in the file", r.out);

  // ================= the context
  ok(!text.includes("ANOTHER CHAT'S") && claudeSession("../../x", home) === null && claudeSession(uu("9"), home) === null, "only the session the thread names is read");
  // (a session longer than what is read at once: only its end, with the last compaction and what that one kept)
  const long = join(home, "long.jsonl"), pad = (n, c) => cl(uu(n), null, "user", c.repeat(900)), cut = { ...cl(uu(3), uu(2), "system", ""), message: undefined, subtype: "compact_boundary", compactMetadata: { preservedSegment: { headUuid: uu(2), tailUuid: uu(2) } } };
  const after = [cl(uu(4), uu(3), "user", 'the summary, and the words "compact_boundary" in it'), cl(uu(5), uu(4), "assistant", [{ type: "text", text: "Going on." }])];
  writeFileSync(long, J([pad(1, "o"), pad(1, "p"), pad(2, "k"), pad(1, "q"), cut, ...after]));
  const total = statSync(long).size, tail = sessionEnd(long, [1700, 3600, total + 1]), first_ = sessionEnd(long, [total]);
  ok(tail && !tail.includes("oooo") && tail.includes("kkkk") && tail.includes("Going on.") && tail.split("\n").filter(Boolean).every((l) => JSON.parse(l)), "a long session: its end, as far back as what the last compaction kept", tail?.slice(0, 200));
  ok(first_ === readFileSync(long, "utf8") && sessionEnd(long, [600]) === null, "a short one whole; without a compaction in reach, none");

  const lost = await make(LOST, "lost.sbagent"), la = await inside(lost.path);
  ok(lost.context === null && lost.program === "claude" && !Object.keys(la).some((n) => n.startsWith("context/")) && /isn't in this project/.test(lost.left_out[0]), "a session that isn't there: made without, and said", lost);
  const cx = await make(CODEX, "codex.sbagent"), ca = await inside(cx.path), cc = String(ca["context/codex.jsonl"]);
  ok(cx.program === "codex" && cx.context === 2 && cc.includes(inline) && cc.includes("Count [key]") && !cc.includes("OLD PLACE") && JSON.parse(cc.split("\n")[0]).type === "session_meta", "Codex: its context from the export, without the old place's words", cc);

  // ================= what can't be done
  ok(/neither Claude Code nor Codex/.test(await fails(() => make(OPEN, "o.sbagent"))) && !existsSync(join(home, "o.sbagent")), "another kind of agent: refused");
  ok(/already/.test(await fails(() => make(CODEX, "codex.sbagent"))), "a file that's there isn't written over");
  ok(/no such thread/.test(await fails(() => make(uu("0"), "n.sbagent"))) && /there's no/.test(await fails(() => fromCocalc({ chat: join(home, "no.chat"), home }))), "no such thread, no such chat: said");
  ok(/stopped/.test(await fails(() => make(CLAUDE, "n.sbagent", { say: () => { throw new Error("stopped"); } }))), "cut off in the middle: said");
  process.env.ZIP_THERE = zipped(join(home, "newer.zip"), 2);
  ok(/doesn't know/.test(await fails(() => make(CODEX, "n.sbagent"))), "an export of a later kind: refused");
  writeFileSync(join(bin, "cocalc"), "#!/bin/sh\necho 'no such chat' >&2\nexit 1\n");
  ok(/didn't work: no such chat/.test(await fails(() => make(CODEX, "n.sbagent"))), "CoCalc's command failing: its words");
  ok(!readdirSync(home).some((n) => /\.part$|^n\.sbagent/.test(n)), "and nothing is left of any of them");

  // ================= the host's side reads it
  for (const [f, n] of [[path, 3], [cx.path, 1], [lost.path, 1], [tm.path, 5]]) { const l = await look(await openFile(f)); ok(l.messages === n && !!l.context === (f !== lost.path && f !== tm.path), `${f.split("/").at(-1)} is a file a host takes in`, l); }
} finally { site.stop(true); other.stop(true); }
done();
