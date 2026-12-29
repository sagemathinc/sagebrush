// An agent's file holds the chat as the person sees it, and is taken in whole or not at all (host/src/agentfile/), against
// an assembled host with stand-ins for the programs. A message taken back is in no file and no agent is told it; one that
// never reached the agent is said to be such; a sensor's own run isn't what the chat's agent knows. A host that stops at
// any point of an import has all of it or nothing, and a long chat doesn't hold it up.
//   bun host/test/test-agent-file.mjs
// ci: checks.1 order=100 runner=bun
import { appendFileSync, chmodSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { open } from "../../web/zip/read.ts";
import { openImport } from "../src/agentfile/take.ts";
import { make } from "../src/agentfile/make.ts";
import { AgentFile } from "../src/agentfile/write.ts";
import { ConversationLog } from "../src/chats/log.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("agent-file");
process.exitCode = 1;
const home = tempHome("sbaf-"), STUBS = new URL("./stubs/", import.meta.url).pathname, CLI = new URL("../src/cli.ts", import.meta.url).pathname;
const at = (h) => ({ dir: join(h, "state"), work: join(h, "work"), att: join(h, "Attachments") }), { dir, work, att } = at(home);
for (const d of [work, att]) mkdirSync(d);
const LOG = process.env.STUB_LOG = join(home, "stub.log");
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx"), STUB_STRICT_RESUME: "1" });
const start = (h = home) => startHost({ dir: at(h).dir, name: "attic", home: h, work: at(h).work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.0.0-dev", service: false }, log: () => {} });
let H = start();
const cli = async (h, ...a) => { const p = Bun.spawn(["bun", CLI, "agent", ...a, "--dir", at(h).dir], { stdout: "pipe", stderr: "pipe", env: { ...process.env, HOME: h } }); const [out, err] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()]; return { code: await p.exited, out, err }; };
let n = 0, files = 0;
const idle = async (chat, host = H) => { if (!await until(() => !host.chats.isRunning(chat), 20_000)) throw new Error("the turn didn't end"); };
const say = async (chat, text, host = H) => { host.chats.send(chat, { id: `m${++n}`, text }); await idle(chat, host); };
const told = () => JSON.parse(readFileSync(`${LOG}.told`, "utf8").trim().split("\n").at(-1)).text;
const evs = (c, host = H) => host.chats.get(c).after(0, 1e9), newest = (t, host = H) => host.chats.list().filter((c) => c.title === t).sort((a, b) => a.created - b.created).at(-1)?.id, list = (d) => (existsSync(d) ? readdirSync(d).sort() : []);
const unzip = async (f) => { const z = open(new Uint8Array(readFileSync(f)), { accept: () => true, caps: { entries: 100, perEntry: () => 1e8, total: 1e9 } }), o = {}; for (const e of z.entries) o[e.name] = Buffer.from(await z.read(e.name)); return o; };
const T0 = Date.parse("2026-11-01T10:00:00Z"), J = (l) => l.map((x) => JSON.stringify(x)).join("\n") + "\n", KEY = "ghp_" + "k".repeat(36);
const msg = (id, text, more = {}) => ({ t: T0 + n++, method: "chat.message", params: { id, author: "person", text, ...more } });
const receipt = (id, state, more = {}) => ({ t: T0 + n++, method: "chat.receipt", params: { id, state, ...more } });
const turn = (turn_id, event, more = {}) => ({ t: T0 + n++, method: "turn.event", params: { turn_id, agent: "claude", event, ...more } });
const answer = (i, to, ...texts) => [turn(i, { type: "turn_started" }, { messages: to }), ...texts.flatMap((t, r) => [turn(i, { type: "message_revised", message: `a${i}`, revision: r + 1 }), turn(i, { type: "text_delta", message: `a${i}`, revision: r + 1, text: t })]), turn(i, { type: "turn_finished", outcome: "completed" })];
/** a file as another maker could have written it */
const craft = (title, log, { name, parts = {}, counts } = {}) => {
  const path = join(home, `f${++files}.sbagent`), f = new AgentFile(path); f.add("log.jsonl", J(log)); for (const [k, v] of Object.entries(parts)) f.add(k, v);
  f.finish({ made: T0, by: "test", from: { kind: "sagebrush", name: "old", id: createHash("sha256").update(path).digest("hex") }, agent: { program: "claude", title, ...(name ? { name } : {}) }, counts: counts ?? { messages: log.filter((e) => e.method === "chat.message").length, events: log.length }, left_out: [] });
  return path;
};
/** the chat out as a file, without what its agent has in its context, so that a new agent gets the chat's end */
const out = async (chat, ...how) => { rmSync(join(dir, "chats", chat, "agent"), { recursive: true, force: true }); const f = join(home, `o${++files}.sbagent`), r = await cli(home, "export", chat, f, ...how); if (r.code) throw new Error(r.err); return { f, r, z: await unzip(f) }; };
const whole = (z) => Object.values(z).map(String).join("\n"), count = (s, w) => String(s).split(w).length - 1;

try {
  // ================= the chat as the person sees it
  const A = H.chats.create("claude", "Numbats").id;
  await say(A, "Where are they?");
  H.chats.send(A, { id: "slow", text: "slow and steady" }); await until(() => H.chats.isRunning(A), 5000);
  H.chats.send(A, { id: "back", text: "TAKEN BACK" });
  const w = H.chats.withdraw(A, "back"); await idle(A);
  H.chats.send(A, { id: "slow2", text: "slow again" }); await until(() => H.chats.isRunning(A), 5000);
  H.chats.send(A, { id: "never", text: "NEVER HAD" }); H.chats.interrupt(A); await idle(A);
  H.chats.wake(A, { id: "wk", text: "WAKE WORDS", fresh: { sensor: "s1234567", title: "CI", instructions: "look at it" } }); await idle(A);
  await say(A, "The last thing");
  const own = await out(A), seen = await cli(home, "import", own.f);
  ok(w === "withdrawn" && !whole(own.z).includes("TAKEN BACK") && count(own.z["transcript.md"], "**Person**, ") === 4, "a message the person took back is in no part of the file", own.z["transcript.md"].toString());
  ok(/last +stub reply to: The last thing/.test(seen.out) && !seen.out.includes("TAKEN BACK"), "…nor is it shown of the file", seen.out);
  ok(count(own.z["transcript.md"], "echo: Where are they?") <= 1 && count(own.z["transcript.md"], "Where are they?") === 2, "an answer is in the chat for people once, though it came in pieces and then whole", own.z["transcript.md"].toString());
  ok(/\*\*Person \(it never reached the agent\)\*\*[^\n]*\n\nNEVER HAD/.test(own.z["transcript.md"]) && /\*\*What started a run of its own, for a sensor\*\*[^\n]*\n\nWAKE WORDS/.test(own.z["transcript.md"]) && /\*\*That run\*\*/.test(own.z["transcript.md"]), "one that never reached the agent and a sensor's own run are there, said to be what they are", own.z["transcript.md"].toString());
  await cli(home, "import", own.f, "--mine", "--copy"); const B = newest("Numbats");
  await say(B, "hi");
  ok(B !== A && ["Where are they?", "slow and steady", "The last thing"].every((x) => told().includes(x)) && !/TAKEN BACK|NEVER HAD|WAKE WORDS/.test(told()), "the new agent is told what the old one knew: not what it never had, nor a sensor's own run", told());
  const their = await out(A, "--for-other");
  ok(!/TAKEN BACK|NEVER HAD|WAKE WORDS/.test(whole(their.z)) && /1 message of yours that never reached the agent/.test(their.r.out) && /its sensors' own runs/.test(their.r.out) && JSON.parse(their.z["manifest.json"]).counts.messages === 4, "for someone else, neither is in it, and that's said", [their.r.out, whole(their.z).match(/.{80}(TAKEN BACK|NEVER HAD|WAKE WORDS).{80}/)]);
  await cli(home, "import", their.f, "--theirs", "--again"); await say(newest("Numbats"), "hi");
  ok(told().includes("The last thing") && !/TAKEN BACK|NEVER HAD|WAKE WORDS/.test(told()), "…and their agent isn't told either", told());

  // ---- a message that waits and hasn't reached its agent yet
  const waiting = H.chats.create("claude", "While updating").id, kept = join(home, "kept");
  await say(waiting, "Before the update");
  cpSync(join(dir, "chats", waiting), kept, { recursive: true }); mkdirSync(join(kept, "chunks"), { recursive: true });
  writeFileSync(join(att, "later.txt"), "LATER FILE");
  const upTo = evs(waiting).at(-1).seq;
  appendFileSync(join(kept, "live.jsonl"), J([msg("later", `AFTER THE UPDATE: \`${att}/later.txt\``), receipt("later", "queued")].map((e, i) => ({ seq: upTo + 1 + i, ...e }))));
  const made = async (other) => { const f = join(home, `o${++files}.sbagent`), r = make({ chat: kept, out: f, attachments: att, other, context: false, known: [], agent: { program: "claude", title: "While updating" }, from: { name: "here", id: "1".repeat(64) }, by: "test" }); return { r, z: await unzip(f) }; };
  const mine = await made(false), shared = await made(true);
  ok(/\*\*Person \(not sent yet\)\*\*[^\n]*\n\nAFTER THE UPDATE/.test(mine.z["transcript.md"]) && String(mine.z["files/later.txt"]) === "LATER FILE" && JSON.parse(mine.z["manifest.json"]).counts.messages === 2, "for oneself, the waiting message is marked and has its attachment", String(mine.z["transcript.md"]));
  ok(!/AFTER THE UPDATE|later\.txt|LATER FILE|"id":"later"/.test(whole(shared.z)) && JSON.parse(shared.z["manifest.json"]).counts.messages === 1 && shared.r.messages === 1, "for someone else, neither the waiting message nor its file travels or counts", shared.r);

  // ---- a file that has them all the same (made by an earlier host, or by anyone)
  const raw = [msg("p1", "One"), ...answer("t1", ["p1"], "FIRST WORDS", "Better words"), msg("p2", "GONE"), receipt("p2", "queued"), receipt("p2", "dropped", { reason: "withdrawn" }), msg("p3", "UNSENT"), receipt("p3", "dropped", { reason: "restart" }),
    msg("p4", "Held up"), receipt("p4", "dropped"), msg("p4", "Held up"), ...answer("t4", ["p4"], "Fine"), msg("h1", "SENSOR SAYS", { author: "host", fresh: { sensor: "s1", title: "x", instructions: "PRIVATE ORDERS" }, turn_id: "th" }), ...answer("th", ["h1"], "RUN SAYS").toSpliced(1, 0, { t: T0 + n++, method: "chat.ask", params: { id: "qh", text: "RUN ASKS", turn_id: "th" } }), msg("p5", "Steer", { steer: true }), receipt("p5", "possibly_delivered")];
  const c1 = await cli(home, "import", craft("Raw", raw), "--mine", "--copy"), R = newest("Raw"), rl = JSON.stringify(evs(R));
  ok(c1.code === 0 && !/GONE|FIRST WORDS|PRIVATE ORDERS/.test(rl) && count(rl, "Held up") === 1 && count(rl, "Better words") === 1 && /UNSENT/.test(rl) && evs(R).some((e) => e.params.id === "h1" && e.params.fresh), "taken in, it's the same: nothing taken back or written over, each message once, a sensor's run marked as one", rl);
  await say(R, "hi");
  ok(["One", "Better words", "Held up", "Fine", "Steer"].every((x) => told().includes(`> ${x}`)) && !/GONE|FIRST WORDS|UNSENT|SENSOR SAYS|RUN SAYS/.test(told()), "…and its agent is told no more than that", told());
  const ro = whole((await out(R, "--for-other")).z);
  ok(ro.includes("Better words") && !/SENSOR SAYS|RUN SAYS|RUN ASKS|UNSENT/.test(ro), "…nor does someone else get more, also not what that run asked", ro.match(/.{80}(SENSOR SAYS|RUN SAYS|RUN ASKS|UNSENT).{40}/));

  // ================= no key, also in the title
  const K = H.chats.create("claude", `Key ${KEY}`).id; await say(K, "Hello");
  const kz = await out(K);
  ok(!whole(kz.z).includes("kkkk") && kz.z["transcript.md"].toString().startsWith("# Key [key]\n") && /in 1 place: it says \[key\]/.test(kz.r.out) && JSON.parse(kz.z["manifest.json"]).left_out.some((s) => /in 1 place/.test(s)), "a key in the title is in no part of the file, and it's counted, in the file too", [kz.r.out, whole(kz.z).slice(0, 300)]);

  // ================= what's attached
  writeFileSync(join(att, "report.pdf"), "REPORT"); writeFileSync(join(att, "gone.pdf"), "GONE");
  const F = H.chats.create("claude", "Files").id; await say(F, `Read \`${att}/report.pdf\` and \`${att}/gone.pdf\``); rmSync(join(att, "gone.pdf"));
  const fz = await out(F);
  ok(/1 attached file: not there any more/.test(fz.r.out) && fz.z["files/report.pdf"]?.toString() === "REPORT", "a file attached that isn't there any more: said", fz.r.out);
  await cli(home, "import", fz.f, "--mine", "--copy"); const G = newest("Files"), said = evs(G).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("");
  ok(said.includes(`${att}/report (2).pdf`) && !JSON.stringify(evs(G)).includes("agentfile:") && existsSync(join(att, "report (2).pdf")) && !list(att).some((f) => f.startsWith(".")), "one that an answer names too is found from there as well", said);

  writeFileSync(join(att, "report"), "DIFFERENT");
  const prefix = H.chats.create("claude", "Missing attachment").id;
  await say(prefix, `File: \`${att}/report final.pdf\``);
  const missing = await out(prefix);
  ok(!missing.z["files/report"] && /1 attached file: not there any more/.test(missing.r.out), "a missing attachment never picks up a different file whose name ends at the space", missing.r.out);

  const quoted = H.chats.create("claude", "Quoted path").id;
  await say(quoted, `Read '${att}/report.pdf'`);
  const archive = await out(quoted);
  await cli(home, "import", archive.f, "--mine", "--copy");
  const copy = newest("Quoted path"), message = evs(copy).find((e) => e.method === "chat.message");
  ok(message.params.text === `Read '${att}/report (3).pdf'`, "single quotes around an attachment survive a round trip with the new path", message.params.text);

  writeFileSync(join(att, "it's.txt"), "ITS"); writeFileSync(join(att, "naïve 図 (final).png"), "PNG");
  const plainly = H.chats.create("claude", "Plain names").id;
  await say(plainly, `See ![](<${att}/naïve 図 (final).png>)`); await say(plainly, `Read \`${att}/it's.txt\``);
  const names = await out(plainly), shownOf = await cli(home, "import", names.f);
  ok(names.z["files/it's.txt"]?.toString() === "ITS" && names.z["files/naïve 図 (final).png"] && /last +stub reply to: Read it's\.txt/.test(shownOf.out) && !shownOf.out.includes("agentfile:"), "a file goes out under its own name, and what's shown of the file says that name", [Object.keys(names.z), shownOf.out]);
  await cli(home, "import", names.f, "--mine", "--copy"); const texts = evs(newest("Plain names")).filter((e) => e.method === "chat.message").map((e) => e.params.text);
  ok(texts[0] === `See ![](<${att}/naïve 図 (final) (2).png>)` && texts[1] === `Read \`${att}/it's (2).txt\`` && readFileSync(join(att, "it's (2).txt"), "utf8") === "ITS" && readFileSync(join(att, "it's.txt"), "utf8") === "ITS", "…and arrives as \"it's (2).txt\" where there's one of that name", texts);
  await cli(home, "import", craft("Bare address", [msg("p1", "See ![](agentfile:files/a%20b.png)")], { parts: { "files/a b.png": "PNG" } }), "--mine", "--copy");
  ok(evs(newest("Bare address"))[0].params.text === `See ![](<${att}/a b.png>)`, "…an address with a space in it still an address", evs(newest("Bare address"))[0].params.text);

  // ================= whole, or refused
  // Another writer takes the name after finish checked it, just before it places the file.
  {
    const path = join(att, "arrived.txt");
    const messages = { handleFree() { writeFileSync(path, "Here", { flag: "wx" }); return true; }, directory: () => [] };
    const reader = openImport({ dir: join(home, "race"), work, attachments: att, chats: H.chats, messages, host: "here", log() {} });
    const p = reader.begin({ program: "claude", source: "race", name: "away", title: "Race" });
    mkdirSync(join(p.chat, "files"));
    writeFileSync(join(p.chat, "files", "arrived.txt"), "There");
    let code;
    try { await reader.finish(p.conversation, { events: 0, messages: 0, asked: 0, files: 1, context: false }); } catch (e) { code = e.code; }
    ok(code === "EEXIST" && readFileSync(path, "utf8") === "Here" && !existsSync(p.chat) && !H.chats.exists(p.conversation), "a file that arrived during import keeps its name and contents", code);
  }

  const good = [msg("p1", "One"), msg("p2", "Two")], bad = async (what, f, re) => { const before = H.chats.list().length, x = [await cli(home, "import", f), await cli(home, "import", f, "--mine", "--copy")]; ok(x.every((r) => r.code === 1 && re.test(r.err)) && H.chats.list().length === before && list(join(dir, "incoming")).every((s) => s.startsWith("brief-")), `${what}: refused, also only to look at`, x); };
  const other = craft("Changed", good, { parts: { "transcript.md": "# The chat as it was\n" } }), bytes = readFileSync(other), zip = await unzip(other), was = JSON.parse(zip["manifest.json"]).files["transcript.md"].sha256, now = createHash("sha256").update("# The chat as it is.\n").digest("hex"), m = bytes.lastIndexOf(was);
  if (m >= 0) { bytes.write(now, m); writeFileSync(other, bytes); }
  // (a manifest is packed, so the same file with one byte of its text other than what the manifest says is made anew)
  else { rmSync(other); const f = new AgentFile(other), { files: _, format: _f, version: _v, ...rest } = JSON.parse(zip["manifest.json"]); f.add("log.jsonl", zip["log.jsonl"]); f.add("transcript.md", "# The chat as it is.\n"); f.files["transcript.md"].sha256 = was; f.finish(rest); }
  await bad("the chat for people changed by a letter", other, /"transcript\.md" isn't what its manifest says/);
  const cut = join(home, "cut.sbagent"), cf = new AgentFile(cut); cf.add("log.jsonl", J(good).slice(0, -20)); cf.finish({ made: T0, by: "test", from: { kind: "sagebrush" }, agent: { program: "claude", title: "Cut" }, counts: { messages: 2, events: 2 }, left_out: [] });
  await bad("a log whose last line is cut", cut, /"log\.jsonl" in it isn't whole/);
  await bad("a log with fewer messages than the file says", craft("Fewer", good, { counts: { messages: 3, events: 3 } }), /isn't whole: 2 messages and 2 events, and its manifest says 3 and 3/);
  await bad("a context with a line cut", craft("Half", good, { parts: { "context/claude.jsonl": '{"type":"user"}\n{"type":"us' } }), /"context\/claude\.jsonl" in it isn't whole/);

  // ================= a host that stops in the middle
  const src = craft("Crash", [msg("p1", "See ![](agentfile:files/a.png)"), ...answer("t1", ["p1"], "Yes, I SAW IT")], { name: "wombat", parts: { "files/a.png": "PNG" } });
  // (a copy's files are each its own: the two names of the one that comes are made one file again)
  const shot = (to) => { cpSync(home, to, { recursive: true, filter: (p) => p !== to && !lstatSync(p).isSocket() }); const s = list(at(to).att).find((f) => /^\.[a-z2-7]{16}-0$/.test(f)); if (s) { rmSync(join(at(to).att, "a.png")); linkSync(join(at(to).att, s), join(at(to).att, "a.png")); } }, homes = [tempHome("sbaf1-"), tempHome("sbaf2-")], adopt = H.chats.adopt;
  H.chats.adopt = function (...a) { shot(homes[0]); adopt.apply(this, a); shot(homes[1]); };
  const cr = await cli(home, "import", src, "--mine", "--copy", "--name", "numbat"); delete H.chats.adopt;
  ok(cr.code === 0 && H.messages.handleOf(newest("Crash")) === "numbat", "(taken in here, two copies of the host's folder made on the way)", cr);
  const [h0, h1] = homes, before = newest("Crash");
  { const h = start(h0);
    try {
      ok(!newest("Crash", h) && !list(at(h0).att).some((f) => f === "a.png" || f.startsWith(".")) && !list(join(at(h0).dir, "incoming")).some((f) => f.includes(before)), "stopped just before the chat was there: nothing of it is left", [list(at(h0).att), list(join(at(h0).dir, "incoming"))]);
      const again = await cli(h0, "import", src, "--mine", "--copy", "--name", "numbat");
      ok(again.code === 0 && h.messages.handleOf(newest("Crash", h)) === "numbat", "…and it can be taken in again, under that name", again);
    } finally { h.stop(); } }
  { const h = start(h1);
    try {
      const c = newest("Crash", h);
      ok(!!c && h.messages.handleOf(c) === "numbat" && evs(c, h).some((e) => e.method === "chat.notice" && /came from a Sagebrush host/.test(e.params.text)) && existsSync(join(at(h1).att, "a.png")) && !list(at(h1).att).some((f) => f.startsWith(".")), "stopped just after: it's whole, with its name, its files and where it came from", c && evs(c, h).at(-1));
      await say(c, "hi", h);
      ok(/you are a copy of @wombat/.test(told()) && told().includes("You are now @numbat on") && told().includes("I SAW IT"), "…and its agent is told what it is and what it knew", told());
    } finally { h.stop(); } }

  // ---- one worker left behind, and a folder an older worker restored after this host started
  const stale = "a".repeat(16), leftover = join(dir, "incoming", stale);
  const ended = Bun.spawn([process.execPath, "--version"], { stdout: "ignore" });
  await ended.exited;
  const late = async (parent) => {
    const child = Bun.spawn([process.execPath, new URL("../src/agentfile/worker.ts", import.meta.url).pathname], { stdin: "pipe", stdout: "pipe" });
    child.stdin.write(JSON.stringify({ parent, unpack: src, known: [], place: { chat: leftover, files: att, conversation: stale, session: crypto.randomUUID(), cwd: work } }));
    await child.stdin.end();
    return child.exited;
  };
  ok(await late(ended.pid) !== 0 && !existsSync(leftover), "a worker whose host has exited stops before it can recreate the import folder");
  await late(process.pid);
  ok(!existsSync(leftover), "even with its host still running, unpacking cannot restore a cancelled import folder");
  const leave = () => { mkdirSync(leftover, { recursive: true }); writeFileSync(join(leftover, "left"), "old"); };
  leave();
  await out(A);
  ok(!existsSync(leftover), "the next export clears a late worker's leftover folder");
  leave();
  const retry = await cli(home, "import", src, "--mine", "--copy", "--again");
  ok(!retry.code && !existsSync(leftover), "the next import also clears a late folder and can finish", retry);

  // ---- what can't be written
  const removed = () => list(join(dir, "chats", ".removed")).length, r0 = removed(), chats = H.chats.list().length;
  const block = async (f) => { const p = cli(home, "import", f, "--mine", "--copy"); let id; await until(() => (id = list(join(dir, "incoming")).find((x) => /^[a-z2-7]{16}$/.test(x))), 10_000, 1); mkdirSync(join(dir, "incoming", `brief-${id}.json`, "x"), { recursive: true }); return [await p, id]; };
  const nb = craft("No brief", [msg("p1", "One"), ...answer("t1", ["p1"], "Yes")], { parts: { "files/b.png": "PNG" } }), [b1, id] = await block(nb);
  ok(b1.code === 1 && H.chats.list().length === chats && removed() === r0 && !list(join(dir, "incoming")).includes(id) && !list(att).some((f) => f === "b.png" || f.startsWith(".")), "what its agent is to be told can't be kept: not taken in, and nothing is left, nor among the removed", [b1, removed() - r0, list(join(dir, "incoming"))]);
  const b2 = await cli(home, "import", nb, "--mine", "--copy");
  ok(b2.code === 0 && !!newest("No brief"), "…and it can be tried again", b2);
  const mdir = join(dir, "messages"), modes = [mdir, ...list(mdir).map((f) => join(mdir, f))].map((p) => [p, lstatSync(p).mode & 0o777]); chmodSync(mdir, 0o500);
  let nn; try { nn = await cli(home, "import", craft("Nameless", good), "--mine", "--copy", "--name", "bilby"); } finally { for (const [p, mode] of modes) chmodSync(p, mode); }
  ok(nn.code === 0 && H.messages.handleOf(newest("Nameless")) === undefined && /couldn.t have the name it was to have: [^]*You can give it another in the Agents page/.test(nn.out) && !/@bilby,/.test(nn.out), "its name can't be written: the person is told that it has none, and why", nn);
  await say(newest("Nameless"), "hi"); ok(/You are now an agent with no name yet on/.test(told()), "…and so is its agent", told());

  // ================= a long one doesn't hold the host up
  const long = []; for (let i = 0; i < 10_000; i++) long.push(msg(`q${i}`, `Question ${i}`), turn(`l${i}`, { type: "turn_started" }, { messages: [`q${i}`] }), turn(`l${i}`, { type: "text_delta", message: "a", revision: 1, text: `Answer ${i}` }), turn(`l${i}`, { type: "turn_finished", outcome: "completed" }));
  const lf = craft("Long", long), after = ConversationLog.prototype.after; let most = 0, gap = 0, last = performance.now();
  ConversationLog.prototype.after = function (...a) { const r = after.apply(this, a); most = Math.max(most, r.length); return r; };
  const beat = setInterval(() => { const t = performance.now(); gap = Math.max(gap, t - last); last = t; }, 2);
  const lr = await cli(home, "import", lf, "--mine", "--copy"); clearInterval(beat); ConversationLog.prototype.after = after;
  console.log(`  (40,000 events: at most ${most} read at once, the longest pause ${Math.round(gap)} ms)`);
  ok(lr.code === 0 && most <= 2000, "a chat of 40,000 events is never read by the host at once", [lr, most, gap]);
  const sizes = () => H.chats.list().map((c) => `${c.title} ${evs(c.id).length}`).sort().join(), had = sizes(); H.stop(); const t0 = performance.now(); H = start(); const took = Math.round(performance.now() - t0);
  console.log(`  (started again with it in ${took} ms)`);
  ok(sizes() === had, "…nor has it anything to write into any of these when it starts again", [had, sizes()]);
  { const o1 = await out(R), o2 = join(home, "twice.sbagent"); await cli(home, "import", o1.f, "--mine", "--copy", "--again"); const R2 = newest("Raw"); await cli(home, "export", R2, o2);
    const l = (z) => String(z["log.jsonl"]).split("\n").filter((x) => !x.includes('"chat.notice"')); ok(R2 !== R && l(o1.z).join() === l(await unzip(o2)).join(), "out, in and out again: the same log, nothing added each time", [l(o1.z).length, l(await unzip(o2)).length]); }
  await say(newest("Long"), "hi");
  ok(told().includes("Answer 9999") && told().includes("Question 9990"), "…and its agent gets its end", told().slice(-600));
} finally { H.stop(); }
process.exitCode = 0;
done();
