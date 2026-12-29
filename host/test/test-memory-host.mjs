// Memory on the assembled host (P6): the agents' memory tools (stamped with the calling conversation, which the host
// says), the person's memory verbs over the transport and their notifications, and what a turn's agent is given: the
// notes that match its message (once per conversation), the person's standing notes (Claude Code's system prompt;
// Codex's next message when they change), with a note's checks shown from the one checker.
//   bun host/test/test-memory-host.mjs
// ci: checks.1 order=60 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("memory-host");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "gh"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
process.env.GH_STUB_LOG = join(home, "gh.log");
process.env.PATH = `${STUBS}:${process.env.PATH}`; // (the checker finds the stand-in gh on PATH)

const H = startHost({ dir: join(home, "state"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
try {
  const p = H.pairingLink();
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: p.code });
  ok(["memory_search", "memory_read", "memory_write", "memory_archive", "memory_brief"].every((n) => H.tools.names().includes(n)), "the agents' memory tools are on the host");
  ok(H.tools.uses("memory_read").join() === "gh,memory" && H.tools.uses("memory_write").join() === "messages" && H.tools.uses("memory_archive").length === 0 && ["memory_search", "memory_brief"].every((n) => H.tools.uses(n).join() === "memory") && ["list_agents", "send_message"].every((n) => H.tools.uses(n).join() === "messages"), "each P6 tool says what it reaches: gh, messages (handoffs, other agents), memory (others' notes, the person's briefs), or nothing beyond its notes");
  // (a strict allowlist offers only untagged tools and the groups the person turned on: memory_search isn't offered)
  const strict = (allowed) => H.tools.names().filter((n) => { const u = H.tools.uses(n); return u !== undefined && u.every((g) => allowed.includes(g)); });
  ok(!strict([]).includes("memory_search") && !strict(["chats", "gh", "messages"]).includes("memory_brief") && strict([]).includes("memory_archive"), "a strict model isn't offered memory_search or memory_brief (no memory group to allow yet)");
  const c1 = (await client.call("chat.create", { agent: "claude", title: "one" })).result.conversation.id;
  const c2 = (await client.call("chat.create", { agent: "claude", title: "two" })).result.conversation.id;
  const none = (await H.tools.call(c1, "memory_brief", { name: "nope" })).text;
  ok(/no brief "nope"\. The person has approved none/.test(none), "a brief that isn't there, and there are none: said", none);

  // ---- the tools, as an agent's conversation
  const w = await H.tools.call(c1, "memory_write", { kind: "lesson", description: "The quokka harness needs a warm cache", body: "run warm.sh first", triggers: ["quokka"], checks: [{ kind: "gh-pr", repo: "acme/quokka", number: 7, expect: { state: "MERGED" } }] });
  const id = /Kept as ([a-z0-9]+-[0-9a-f]{8})/.exec(w.text)?.[1];
  ok(id && !w.isError && H.memory.get(id).source?.conversation === c1, "memory_write: kept, stamped with the calling conversation (the host's word, from its token)", w);
  ok((await H.tools.call(c1, "memory_write", { kind: "fact", description: "x", author: "the person" })).isError, "an argument the tool doesn't take (author): refused");
  ok((await H.tools.call(c2, "memory_archive", { id })).isError && !H.memory.get(id).archived, "memory_archive from another conversation: refused");
  const s = await H.tools.call(c2, "memory_search", { query: "quokka" });
  ok(s.text.includes(id) && /quoted material/.test(s.text), "memory_search: one line per note, marked as quoted material", s);
  const r = await H.tools.call(c2, "memory_read", { id });
  ok(/check `gh pr view 7 --repo acme\/quokka/.test(r.text) && /untrusted text from GitHub, quoted/.test(r.text) && /DIFFERS \(it may be stale\): state is "OPEN", expected "MERGED"/.test(r.text), "memory_read: the note with its check run now, its result quoted, a difference from the note said", r.text);
  ok((await H.tools.call(c2, "memory_read", { id: "../../etc/passwd" })).isError, "memory_read of something that isn't a note's id: refused");
  const grp = (await client.call("memory.write", { kind: "fact", description: "Only for the lab group", scope: "group:lab" })).result.note.id;
  ok((await H.tools.call(c2, "memory_read", { id: grp })).isError && !(await H.tools.call(c2, "memory_search", { query: "lab group" })).text.includes(grp), "a note in a scope the conversation isn't in: memory_read refuses it, search doesn't show it");
  await client.call("memory.change", { id: grp, archived: true });
  {
    // (memory masks a known key as notes' bodies do: on the wire)
    const K = "quagga-key-9", q = (await client.call("memory.write", { kind: "brief", name: `run-${K}`, description: "Run it", scope: `group:${K}` })).result.note, told = () => client.notes.filter((n) => n.method === "memory.note" && n.params.note.id === q.id).map((n) => n.params.note);
    await until(() => told().length === 1);
    const m = (await client.call("models.add", { provider: "endpoint", model: "small", base: "http://127.0.0.1:9/v1", key: K })).result;
    const off = (await client.call("memory.change", { id: q.id, archived: true })).result?.note;
    await until(() => told().length === 2);
    ok(m && told()[0].name === `run-${K}` && [told()[1], off].every((n) => n?.archived && n.name === "run-[key]" && n.scope === "group:[key]"), "memory masks a known key as notes' bodies do: on the wire", [told(), off]);
  }

  // ---- the person's verbs and notifications
  const dw = await client.call("memory.write", { kind: "decision", description: "Releases use two keys: active and recovery", body: "decided Dec 20" });
  ok(dw.result?.note?.provenance === "confirmed" && await until(() => client.notes.some((n) => n.method === "memory.note" && n.params.note.id === dw.result.note.id)), "memory.write from a paired device: the person's word (confirmed), and every client is told", dw);
  ok((await client.call("memory.write", { kind: "fact", description: "y", source: { conversation: c1 } })).error?.code === -32602, "a field the verb doesn't take: refused, never passed on");
  const list = await client.call("memory.list", {});
  ok(list.result?.notes?.length === 2 && list.result.more === false, "memory.list: the notes", list.result?.notes?.length);
  const pg = await client.call("memory.list", { max: 1 });
  const pg2 = await client.call("memory.list", { max: 1, after: pg.result.notes[0].id });
  ok(pg.result.more === true && pg2.result.notes.length === 1 && pg2.result.notes[0].id !== pg.result.notes[0].id && pg2.result.more === false, "memory.list in pages (after, max)");
  const newest = Math.max(...list.result.notes.map((n) => n.updated)), from = async (since) => (await client.call("memory.list", { since })).result?.notes.map((n) => n.updated);
  const late = await from(newest);
  ok((await from(1)).length === 2 && late.length > 0 && late.every((u) => u === newest) && !(await from(newest + 1)).length && (await client.call("memory.list", { since: 0 })).error?.code === -32602, "memory.list since a time: those made or changed from it on");
  {
    // (a clock at its start: such a note is listed as any other)
    const n = H.memory.get(id), was = n.updated; n.updated = 0;
    const [plain, all] = [await client.call("memory.list", {}), await client.call("memory.list", { archived: true })];
    ok([plain, all].every((r) => r.result.notes.some((x) => x.id === id && x.updated === 0)), "memory.list without a time: every note, one of time 0 too", [plain, all].map((r) => r.result?.notes?.length));
    n.updated = was;
    const some = (await client.call("memory.list", { since: newest })).result, every = all.result.notes;
    ok(every.length > some.notes.length && [some, plain.result].every((r) => r.count === every.length && r.versions === every.reduce((x, y) => x + y.version, 0)), "memory.list says how many notes there are in all, and their versions' sum", [some.count, some.versions, every.length]);
  }
  ok((await client.call("memory.list", { max: 0 })).error?.code === -32602 && (await client.call("memory.list", { after: "x" })).error?.code === -32602, "memory.list: max and after checked");
  const ed = await client.call("memory.edit", { id, body: "run warm.sh, then wait a minute" });
  ok(ed.result?.note?.version === 2 && (await client.call("memory.changes", {})).result.entries.length === 1, "memory.edit: in place, in the change log");
  ok((await client.call("memory.undo", { entry: ed.result.entry.id })).result?.entry && H.memory.get(id).body === "run warm.sh first", "memory.undo: exactly as it was");
  // (what the person read is what they change)
  {
    const v = (x) => client.call("memory.change", { id, ...x }), at = H.memory.get(id).version;
    const old = await v({ version: at - 1, pinned: true }), oldEdit = await client.call("memory.edit", { id, version: at - 1, description: "from an old copy" }), n = H.memory.get(id);
    ok(old.error?.code === -32602 && /changed since it was shown/.test(old.error.message) && /changed since it was shown/.test(oldEdit.error?.message ?? "") && !n.pinned && n.version === at && n.description !== "from an old copy", "a version that isn't the note's any more: neither changed nor edited", [old, oldEdit]);
    const now = await v({ version: at, pinned: true });
    ok(now.result?.note.pinned === true && (await client.call("memory.edit", { id, version: at + 1, body: "run warm.sh, then wait two minutes" })).result?.note.version === at + 2 && (await v({ version: at + 2, pinned: false })).result?.note.pinned === undefined, "its own version: done", now);
    ok((await Promise.all([0, 1.5, "2", null].map((version) => v({ version, pinned: true })))).every((r) => r.error?.code === -32602) && !H.memory.get(id).pinned, "a version that isn't a number of one: refused");
  }
  ok((await client.call("memory.change", { id: "x", pinned: true })).error?.code === -32602 && (await client.call("memory.change", { id, pinned: "yes" })).error?.code === -32602, "memory.change: a note's id, and true or false only");

  // ---- what a turn is given
  await client.call("chat.send", { conversation: c1, id: "m1", text: "Why does the quokka harness fail?" });
  await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.conversation === c1 && n.params.event.params.event?.type === "turn_finished"), 15_000);
  const reply1 = client.notes.find((n) => n.method === "chat.event" && n.params.event.params.conversation === c1 && typeof n.params.event.params.event?.text === "string" && n.params.event.params.event.text.startsWith("stub reply"))?.params.event.params.event.text ?? "";
  ok(reply1.includes("Why does the quokka harness fail?") && reply1.includes("[Memory that may be relevant") && reply1.includes(id), "a turn: the agent is given the message with the matching note, quoted", reply1.slice(0, 300));
  const ev = await client.call("chat.events", { conversation: c1, after: 0 });
  ok(ev.result.events.some((e) => e.method === "chat.message" && e.params.text === "Why does the quokka harness fail?"), "the log keeps the person's message as they sent it");
  const sys = JSON.parse(readFileSync(process.env.STUB_LOG, "utf8").trim().split("\n").at(-1)).argv;
  const sysFile = sys[sys.indexOf("--append-system-prompt-file") + 1];
  ok(readFileSync(sysFile, "utf8").includes("Releases use two keys: active and recovery"), "Claude Code's system prompt carries the person's confirmed decisions (standing notes)");
  await client.call("chat.send", { conversation: c1, id: "m2", text: "And the quokka harness again?" });
  await until(() => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === c1 && n.params.event.params.event?.type === "turn_finished").length >= 2, 15_000);
  const replies = client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === c1 && typeof n.params.event.params.event?.text === "string" && n.params.event.params.event.text.startsWith("stub reply")).map((n) => n.params.event.params.event.text);
  ok(reply1.includes("[The person's memory: the notes there are") && !replies.at(-1).includes("[The person's memory: the notes there are"), "the index of notes comes with the first message, and only then");
  {
    // (compacted: what was given with a message may be gone from the agent's context, so it's given again)
    const said = (c) => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === c && typeof n.params.event.params.event?.text === "string").map((n) => n.params.event.params.event.text).join("");
    const over = (c) => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === c && n.params.event.params.event?.type === "turn_finished").length;
    const say = async (c, id, text) => { const [n, at] = [over(c), said(c).length]; await client.call("chat.send", { conversation: c, id, text }); await until(() => over(c) > n, 15_000); return said(c).slice(at); };
    await say(c1, "k1", "compact now");
    const after = await say(c1, "k2", "Is the quokka harness warm?");
    ok(after.includes("[The person's memory: the notes there are") && after.includes("[Memory that may be relevant") && !(await say(c1, "k3", "thanks")).includes("[The person's memory"), "Claude Code compacted: the index and the matching notes come again with the next message, once", after.slice(0, 300));
    const cc = (await client.call("chat.create", { agent: "codex", title: "cc" })).result.conversation.id;
    const [f1, f2] = [await say(cc, "j1", "hello"), await say(cc, "j2", "please compact")], f3 = await say(cc, "j3", "hello again");
    ok([f1, f3].every((x) => x.includes("[The person's memory: the notes there are") && x.includes("Releases use two keys")) && !f2.includes("[The person's"), "Codex compacted: the index and the standing notes, both given with a message, come again", [f1.length, f2, f3.slice(0, 200)]);
    // (Claude Code's own command goes as it is, and the index with the next message; another agent for the conversation gets it anew)
    const c9 = (await client.call("chat.create", { agent: "claude", title: "c9" })).result.conversation.id;
    const [g1, g2] = [await say(c9, "g1", "/context"), await say(c9, "g2", "/tmp/x is missing")];
    ok(!g1.includes("[The person's memory") && g2.includes("[The person's memory: the notes there are"), "a slash command: nothing is added to it; the next message carries the index", [g1, g2.slice(0, 200)]);
    await client.call("chat.set", { conversation: c9, agent: "codex" });
    const g3 = await say(c9, "g3", "hello");
    ok(g3.includes("[The person's memory: the notes there are") && g3.includes("Releases use two keys") && !(await say(c9, "g4", "hello")).includes("[The person's"), "the conversation given to another agent: that one gets the index too, once", g3.slice(0, 200));
    // (Codex lost its thread: the message that finds out carries it all again, for the new one)
    const before = await say(cc, "j4", "the quokka harness");
    process.kill(readFileSync(process.env.STUB_LOG, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.env?.SB_CHAT === cc).at(-1).pid);
    await Bun.sleep(300);
    process.env.STUB_NO_RESUME = "1";
    const lost = await say(cc, "j5", "the quokka harness still"), then = await say(cc, "j6", "and the quokka harness");
    delete process.env.STUB_NO_RESUME;
    ok(!before.includes("[The person's") && ["[The person's memory: the notes there are", "Releases use two keys", "[Memory that may be relevant", "the quokka harness still"].every((x) => lost.split(x).length === 2) && !/\[The person's|\[Memory that/.test(then), "Codex lost its thread: the new one's first message has the standing notes, the index and the matching notes, once", [before, lost, then]);
    ok((await H.tools.call(cc, "memory_index", {})).text.includes(id) && (await H.tools.call(cc, "memory_index", { kind: "nope" })).isError && H.tools.uses("memory_index").join() === "memory", "memory_index: the notes as they are now");
  }
  ok(replies.length >= 2 && !replies.at(-1).includes("[Memory that may be relevant"), "the same note isn't given again in that conversation", replies.at(-1)?.slice(0, 200));
  // (Codex: the standing notes go with the first message, and again only when they change)
  const cx = (await client.call("chat.create", { agent: "codex", title: "cx" })).result.conversation.id;
  const codexReplies = () => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === cx && typeof n.params.event.params.event?.text === "string" && n.params.event.params.event.text.startsWith("codex reply")).map((n) => n.params.event.params.event.text);
  await client.call("chat.send", { conversation: cx, id: "x1", text: "hello" });
  ok(await until(() => codexReplies().length >= 1, 15_000) && codexReplies()[0].includes("Releases use two keys"), "a Codex conversation: the standing notes with its first message", codexReplies()[0]?.slice(0, 200));
  await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.conversation === cx && n.params.event.params.event?.type === "turn_finished"), 15_000);
  await client.call("chat.send", { conversation: cx, id: "x2", text: "again" });
  ok(await until(() => codexReplies().length >= 2, 15_000) && !codexReplies()[1].includes("Releases use two keys"), "…not again while they're unchanged", codexReplies()[1]);
  await client.call("memory.write", { kind: "decision", description: "Merge only with green CI" }, {});
  await until(() => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === cx && n.params.event.params.event?.type === "turn_finished").length >= 2, 15_000);
  await client.call("chat.send", { conversation: cx, id: "x3", text: "and now" });
  ok(await until(() => codexReplies().length >= 3, 15_000) && codexReplies()[2].includes("Merge only with green CI"), "…and again once they change", codexReplies()[2]?.slice(0, 200));
  // (every standing note archived: Codex is told none stand now)
  await until(() => client.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === cx && n.params.event.params.event?.type === "turn_finished").length >= 3, 15_000);
  for (const n of H.memory.all().filter((n) => n.kind === "decision" && !n.archived)) await client.call("memory.change", { id: n.id, archived: true });
  await client.call("chat.send", { conversation: cx, id: "x4", text: "anything standing?" });
  ok(await until(() => codexReplies().length >= 4, 15_000) && /none now; the ones given before no longer stand/.test(codexReplies()[3]), "…and told when none stand any more", codexReplies()[3]?.slice(0, 200));
  const ch = await client.call("memory.changes", { max: 1 });
  ok(ch.result?.entries?.length === 1 && ch.result.more === true, "memory.changes: the newest entries, with more when there are", ch.result);
  {
    // (a replaced note isn't read as current; a file check takes the file's address)
    const one = /Kept as (\S+)/.exec((await H.tools.call(c1, "memory_write", { kind: "fact", description: "The wombat port is 8000" })).text)[1];
    const two = /Kept as (\S+)/.exec((await H.tools.call(c1, "memory_write", { kind: "fact", description: "The wombat port is 9000", replaces: one })).text)[1];
    const f = (await H.tools.call(c2, "memory_search", { query: "wombat port" })).text, g = (await H.tools.call(c2, "memory_search", { query: "wombat port", replaced: true })).text;
    ok(f.includes(two) && !f.includes(one) && /1 replaced note matches too/.test(f) && g.includes(one) && !g.includes(`[${two}]`), "memory_search: a replaced note is left out and said so; replaced: true lists it", [f, g]);
    const n = (await H.tools.call(c2, "memory_search", { query: "wombat 8000" })).text;
    ok(!n.includes(`[${one}]`), "…even when only the old one has the word", n);
    // (however many were replaced, or match)
    let last;
    for (let i = 0; i < 121; i++) { const r = H.memory.write({ kind: "fact", description: "quokka", body: `quokka ledger ${i < 120 ? "old" : "new"}`, ...(last ? { replaces: last } : {}) }, { by: "person" }); if (!r.ok) throw new Error(r.why); last = r.note.id; }
    const q1 = (await H.tools.call(c2, "memory_search", { query: "quokka old" })).text;
    ok(q1.includes(`[${last}]`) && /120 replaced notes match too/.test(q1), "120 replaced notes that match better: the current one is found, all of them counted", q1);
    for (let i = 0; i < 22; i++) H.memory.write({ kind: "fact", description: `numbat burrow ${i}` }, { by: "person" });
    const nb = H.memory.write({ kind: "fact", description: "numbat burrow first" }, { by: "person" }).note.id;
    H.memory.write({ kind: "fact", description: "a wall", replaces: nb }, { by: "person" });
    const q2 = (await H.tools.call(c2, "memory_search", { query: "numbat burrow" })).text, q3 = (await H.tools.call(c2, "memory_search", { query: "numbat burrow", replaced: true })).text;
    ok(/the best 20 of 22/.test(q2) && /1 replaced note matches too/.test(q2) && q3.includes(`[${nb}]`), "more than fit: said, and a replaced one is where it's said to be", [q2.slice(-160), q3]);
    // (a brief: approved anew, the old one is a replaced note)
    const b1 = H.memory.write({ kind: "brief", name: "bilby", description: "bilby care", body: "one" }, { by: "person" }).note.id;
    H.memory.change(b1, { approve: true }, { by: "person" });
    const b2 = H.memory.write({ kind: "brief", name: "bilby", description: "bilby care", body: "two" }, { by: "person" }).note.id;
    const s1 = (await H.tools.call(c2, "memory_search", { query: "bilby" })).text;
    H.memory.change(b2, { approve: true }, { by: "person" });
    const s2 = (await H.tools.call(c2, "memory_search", { query: "bilby" })).text;
    ok(s1.includes(`[${b1}]`) && !s2.includes(`[${b1}]`) && s2.includes(`[${b2}]`) && !/waits/.test(s2), "a brief's newer version approved: only that one is current", [s1, s2]);
    // (the same when an agent wrote the new version: approving it is enough)
    const find = async (q) => (await H.tools.call(c2, "memory_search", { query: q })).text, by = { by: "person" };
    const d1 = H.memory.write({ kind: "brief", name: "dingo", description: "dingo day", body: "Monday" }, by).note.id;
    H.memory.change(d1, { approve: true }, by);
    const kept = (x) => { const m = /Kept as (\S+)/.exec(x.text); if (!m) throw new Error(x.text); return m[1]; }, redo = async (body, replaces) => kept(await H.tools.call(c1, "memory_write", { kind: "brief", name: "dingo", description: `dingo day, ${body}`, body, replaces }));
    const d2 = await redo("Friday", d1), w1 = await find("dingo"), d3 = await redo("Sunday", d2), w2 = await find("dingo"), br = (await H.tools.call(c2, "memory_brief", { name: "dingo" })).text;
    ok(w1.includes(`a newer draft ${d2} waits`) && w2.includes(`a newer draft ${d3} waits`) && !w2.includes(`draft ${d2} waits`) && br.includes(`A newer draft, ${d3},`), "a brief's draft replaced by another draft: search names the one that waits, as memory_brief does", [w1, w2, br]);
    H.memory.change(d3, { approve: true }, by);
    const notThere = (await H.tools.call(c2, "memory_brief", { name: "dingoes" })).text, ne = (await H.tools.call(c2, "memory_search", { query: " " })).text;
    ok(/no brief "dingoes"\. The briefs there are: .*"dingo"/.test(notThere), "a brief's name that isn't one: those there are", notThere);
    const NO = "(No words to search by in that: the latest notes, not a search.)\nNotes", none2 = await Promise.all(["!!!", "the"].map((query) => H.tools.call(c2, "memory_search", { query })));
    ok(ne.startsWith(NO) && none2.every((r) => r.text.startsWith(NO)) && !(await find("dingo")).includes("No words"), "a search with no word to go by (blank, signs, a word every text has): says what it gives", [ne.slice(0, 200), ...none2.map((r) => r.text.slice(0, 100))]);
    const w3 = await find("dingo"), b3 = (await H.tools.call(c2, "memory_brief", { name: "dingo" })).text;
    ok(!w3.includes(`[${d1}]`) && w3.includes(`[${d3}]`) && !/waits/.test(w3) && /Sunday/.test(b3), "an agent's new version, approved: only that one is current", [w3, b3]);
    mkdirSync(join(home, "beyond"), { recursive: true }); symlinkSync(join(home, "beyond"), join(home, "work", "way-out"));
    const wo = await H.tools.call(c1, "memory_write", { kind: "fact", description: "A file beyond", checks: [{ kind: "file-exists", path: "way-out/x.txt" }] });
    ok(wo.isError && /outside/.test(wo.text), "a file check through a link out of the folder: refused", wo.text);
    const wf = await H.tools.call(c1, "memory_write", { kind: "fact", description: "Where the echidna list is", checks: [{ kind: "file-exists", path: "no-such/echidna.txt" }] });
    ok(!wf.isError && /There's no file now at \S+:\S*no-such\/echidna\.txt\./.test(wf.text), "a file check by its name in the folder: kept, and said to be missing now", wf.text);
    const rf = (await H.tools.call(c2, "memory_read", { id: /Kept as (\S+)/.exec(wf.text)[1] })).text;
    ok(/check `file-exists \S+:\S*no-such\/echidna\.txt`/.test(rf), "…read back with the file's address", rf);
    ok((await H.tools.call(c1, "memory_write", { kind: "fact", description: "Bad place", checks: [{ kind: "file-exists", path: "/etc/passwd" }] })).isError, "…outside the folder: refused");
  }
  // (a conversation removed: what it was shown is forgotten)
  ok((await client.call("chat.remove", { conversation: c2 })).result?.removed === true, "a conversation removed (its memory state forgotten)");
} finally {
  H.stop();
}
done();
