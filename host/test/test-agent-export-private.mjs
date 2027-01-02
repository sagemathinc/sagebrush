// An agent's file for someone else and the notes marked private (host/src/memory/taken-out.ts, privateOut): never in it, by the
// host's own mark; a file for oneself has them. Against an assembled host with stand-ins for the programs, and the text by itself.
//   bun host/test/test-agent-export-private.mjs
// ci: checks.1 order=99 runner=bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open } from "../../web/zip/read.ts";
import { PRIVATE_OUT as OUT, privateOut } from "../src/memory/taken-out.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("agent-export-private");
process.exitCode = 1;
const home = tempHome("sbxp-"), work = join(home, "work"), dir = join(home, "state"), STUBS = new URL("./stubs/", import.meta.url).pathname;
mkdirSync(work);
const LOG = process.env.STUB_LOG = join(home, "stub.log");
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx") });
const H = startHost({ dir, name: "attic", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.0.0-dev", service: false }, log: () => {} });
// (not the mark itself)
const PRIV = /.{0,60}PRIV(?!ATE).{0,60}/g, OPEN = ["SHARED line", "SHARED text", "GLOBAL line", "GLOBAL text"], J = (l) => l.map((x) => JSON.stringify(x)).join("\n") + "\n";
// (the mark in each form that records have: with a note and in the list of them, by hosts up to 0.1.37, by those from 0.1.38 on, and since)
const MARKS = ["PRIVATE: never quote it in a PR, commit, issue or anything that leaves this host", "PRIVATE: never quote it in anything that leaves this host",
  "PRIVATE: never quote it in a PR, commit, issue or anything that leaves this computer", "PRIVATE: never quote it in anything that leaves this computer", "NOT FOR OTHER PEOPLE: never quote it in a PR, commit, issue or anything they may see"];
let n = 0;
try {
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  const call = async (m, p = {}) => { const r = await client.call(m, p); if (r.error) throw new Error(r.error.message); return r.result; };
  const tool = async (c, t, a) => { const r = await H.tools.call(c, t, a); return typeof r === "string" ? r : r.text; };
  const say = async (chat, text) => { H.chats.send(chat, { id: `m${++n}`, text }); if (!await until(() => !H.chats.isRunning(chat), 20_000)) throw new Error("the turn didn't end"); return readFileSync(`${LOG}.told`, "utf8").trim().split("\n").map((l) => JSON.parse(l)).at(-1).text; };
  const file = async (conversation, w) => {
    const m = await call("agentfile.export", { conversation, other: false, context: false, ...w }); let b = Buffer.alloc(0);
    while (b.length < m.size) b = Buffer.concat([b, Buffer.from((await call("agentfile.read", { id: m.id, offset: b.length, length: 60_000 })).data, "base64")]);
    await call("agentfile.drop", { id: m.id });
    const z = open(new Uint8Array(b), { accept: () => true, caps: { entries: 100, perEntry: () => 1e7, total: 1e8 } }), o = {};
    for (const e of z.entries) if (!e.name.endsWith("/")) o[e.name] = Buffer.from(await z.read(e.name)).toString();
    return { o, all: Object.values(o).join("\n"), left: m.left_out.join("\n") };
  };

  const writer = H.chats.create("claude", "Writer").id, id = {}, asked = { kind: "fact", description: "Quokka census PRIVLINE", body: "The PRIVBODY count\n\nwas \"PRIVQUOTED\" at noon", private: true };
  for (const [k, a] of Object.entries({ priv: asked, shared: { kind: "fact", description: "Quokka census SHARED line", body: "SHARED text of it" }, all: { kind: "fact", description: "Quokka census GLOBAL line", body: "GLOBAL text of it", scope: "global" } }))
    id[k] = /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(await tool(writer, "memory_write", a))[0];
  await call("memory.write", { kind: "decision", scope: "host", description: "Count quokkas PRIVRULE", body: "Only with PRIVRULEBODY here", private: true });
  await call("memory.write", { kind: "profile", scope: "host", description: "Likes PRIVPERSON", body: "and PRIVHABIT", private: true });

  const brief = (await call("memory.write", { kind: "brief", scope: "host", name: "clinic", description: "PRIVBRIEF visits", body: "PRIVVISIT on the fourth", private: true })).note;
  H.memory.change(brief.id, { approve: true }, { by: "person" });
  // (as the host itself says each now, whatever the words: these go red when its mark and the one looked for part)
  for (const [what, t, a, kept] of [["memory_read", "memory_read", { id: id.priv }], ["memory_index", "memory_index", {}, "SHARED line"], ["memory_search", "memory_search", { query: "quokka census" }, "SHARED line"], ["memory_brief", "memory_brief", { name: "clinic" }]]) {
    const had = await tool(writer, t, a), x = privateOut().text(had); ok(!!had.match(PRIV) && !x.match(PRIV) && x.includes(OUT) && (!kept || x.includes(kept)), `what ${what} says of a private note is found by its mark`, [had, x]); }
  for (const agent of ["claude", "codex"]) {
    const c = H.chats.create(agent, `Zoo ${agent}`).id, first = await say(c, "How did the quokka census go?"), read = [await tool(c, "memory_read", { id: id.priv }), await tool(c, "memory_read", { id: id.shared }), await tool(c, "memory_read", { id: id.all }), await tool(c, "memory_brief", { name: "clinic" })];
    ok(/PRIVVISIT/.test(read[3]), "(a brief is read too)", read[3]);
    ok(/PRIVLINE/.test(first) && (agent === "claude" || /PRIVPERSON[\s\S]*clinic[^\n]*PRIVBRIEF/.test(first)) && read[0].includes("PRIVBODY"), `${agent}: the agent is given the private notes' lines, and reads one`, first);
    // (its context, as the program keeps it: what it was given, what a command showed, a note it wrote, and its own words)
    const U = (k) => `aaaaaaaa-0000-4000-8000-${String(k).padStart(12, "0")}`, cl = (k, type, content) => ({ type, uuid: U(k), parentUuid: k > 1 ? U(k - 1) : null, isSidechain: false, message: { role: type, content } }), it = (payload) => ({ timestamp: "2026-11-01T10:00:00.000Z", type: "response_item", payload });
    // (by a command and not by a tool of memory: those are left out for someone else whatever they said)
    const SIGNED = { type: "thinking", thinking: `I was told:\n${read[0]}`, signature: "s1" }, says = `As it stands there:\n${read[0]}\n\n${MARKS.map((m, i) => `- [my4z023g-9f2b511${i}] fact (by an agent, today; ${m}): PRIVFORM${i}\n  > PRIVUNDER${i}`).join("\n")}\nIt was REPEATED at noon. KEPT WORDS`;
    const ctx = agent === "claude"
      ? [cl(1, "user", first), cl(2, "assistant", [SIGNED, { type: "tool_use", id: "t1", name: "Bash", input: { command: "cat out.txt" } }]), cl(3, "user", [{ type: "tool_result", tool_use_id: "t1", content: read.map((text) => ({ type: "text", text })) }]), cl(4, "assistant", [{ type: "tool_use", id: "t2", name: "mcp__sagebrush_host__memory_write", input: asked }]), cl(5, "user", [{ type: "tool_result", tool_use_id: "t2", content: "Kept." }]), cl(6, "assistant", [{ type: "text", text: says }])]
      : [it({ type: "message", role: "user", content: [{ type: "input_text", text: first }] }), it({ type: "function_call", call_id: "t1", name: "shell", arguments: '{"command":"cat out.txt"}' }), it({ type: "function_call_output", call_id: "t1", output: `Wall time: 0.1 seconds\nOutput:\n${JSON.stringify(read.map((text) => ({ type: "text", text })))}` }),
        it({ type: "function_call", call_id: "t2", name: "memory_write", arguments: JSON.stringify(asked) }), it({ type: "function_call_output", call_id: "t2", output: "Kept." }), it({ type: "message", role: "assistant", content: [{ type: "output_text", text: says }] })];
    writeFileSync(join(dir, "chats", c, "agent", agent === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl"), J(ctx));
    const at = `context/${agent}.jsonl`, me = await file(c, {}), them = await file(c, { other: true, context: true }), plain = await file(c, { other: true }), x = them.o[at] ?? "";
    ok(!them.all.match(PRIV) && !plain.all.match(PRIV), `${agent}, for someone else, with what the agent knows or without: no word of a private note`, [them.all.match(PRIV), plain.all.match(PRIV)]);
    MARKS.forEach((m, i) => ok(me.o[at].includes(`PRIVFORM${i}`) && !them.all.includes(`PRIVFORM${i}`) && !them.all.includes(`PRIVUNDER${i}`) && !them.all.includes(m), `…one chat with the mark in all its forms: nothing of the note with "${m}"`, x));
    ok(OPEN.every((w) => x.includes(w)) && ["KEPT WORDS", "REPEATED", "How did the quokka census go?"].every((w) => x.includes(w)) && x.split(OUT).length > 5 && plain.o["log.jsonl"].includes(OUT), "…what a command showed of the other notes, and all else, is there", x);
    ok([them, plain].every((z) => z.left.includes('Notes marked "Not for other people" are taken out where Sagebrush can find them. They can still be in it: in the agent\'s own words, shown by a command in another form, read from a file, or from an older brief. Look through the file before you give it away; it\'s an ordinary zip file') && z.o["manifest.json"].includes('Notes marked \\"Not for other people\\" are taken out where')), "…and the file says so", [them.left, plain.left]);
    if (agent === "codex") ok(JSON.parse(JSON.parse(x.split("\n").find((l) => l.includes("Wall time"))).payload.output.split("Output:\n")[1]).length === 4, "codex: an answer in JSON is still JSON", x);
    ok(["PRIVLINE", "PRIVBODY", "PRIVVISIT", ...MARKS.flatMap((_, i) => [`PRIVFORM${i}`, `PRIVUNDER${i}`]), ...(agent === "codex" ? ["PRIVPERSON", "PRIVBRIEF"] : [])].every((w) => me.o[at].includes(w)) && (agent === "codex" || me.o[at].includes(JSON.stringify(SIGNED))) && /PRIVLINE/.test(me.o["log.jsonl"]) && !me.all.includes(OUT) && !/Notes marked/.test(me.left) && /looked up, are in the file, those marked "Not for other people" too/.test(me.left), `${agent}, for oneself: they're in it, and it says so`, me.left);
  }
} catch (e) { ok(false, "it ran to the end", String(e?.stack ?? e)); } finally { H.stop(); }

// ---- the text by itself, with the mark in each form
for (const M of MARKS) {
  const L = (d) => `[my4z023g-9f2b511c] fact (by an agent, today; ${M}): ${d}`, READ = `${L("a")}\nscope: host\ntext (quoted):\n  > b\n  > c`;
  const one = (s) => privateOut().text(s), is = (had, want, what) => ok(one(had) === want, what, one(had));
  is(`- ${L("a")}\n  > b\n  > c\n- [my4z023g-9f2b511d] fact (by an agent): kept\n  > kept too`, `- ${OUT}\n- [my4z023g-9f2b511d] fact (by an agent): kept\n  > kept too`, "in a list: its line and what's under it, and not the next");
  is(`- [my4z023g-9f2b511c] decision (confirmed by the person; ${M}): a\nAfter`, `- ${OUT}\nAfter`, "as the list of notes says it");
  is(`${READ}\n\nAfter it`, `${OUT}\n\nAfter it`, "one that was read: all that's said of it, and not what comes after");
  is(READ.split("\n").map((l, i) => `${String(i + 1).padStart(6)}\t${l}`).join("\n") + "\n     6\tAfter", `     1\t${OUT}\n     6\tAfter`, "…shown with the lines' numbers");
  is(READ.split("\n").map((l, i) => `out.txt:${i + 1}:${l}`).join("\n"), `out.txt:1:${OUT}`, "…with the file's name and the number");
  is(READ.split("\n").map((l, i) => `${i + 1}| ${l}`).join("\n"), `1| ${OUT}`, "…with the number and a space");
  is(READ.split("\n").map((l) => `> ${l}`).join("\n") + "\nAfter", `> ${OUT}\nAfter`, "…quoted");
  is(READ.replaceAll("\n", "\r\n") + "\r\nAfter", `${OUT}\r\nAfter`, "…with the line ends of Windows");
  is(`Output: ${JSON.stringify({ t: JSON.stringify({ text: `${READ}\n\n"After"` }) })}`, `Output: ${JSON.stringify({ t: JSON.stringify({ text: `${OUT}\n\n"After"` }) })}`, "…in JSON, and JSON in that");
  is(`{"text":"${READ.replaceAll("\n", "\\n")}`, `{"text":"${OUT}`, "…in JSON that was cut: the rest of that line");
  is(`The note ${L("a")}\n  my own line\nAnd more`, `The note ${OUT}\n  my own line\nAnd more`, "quoted in a sentence: to the line's end, and no more");
  is(`Brief "x" (${M}): a\n(approved by the person today)\n\nbody\n\nmore`, OUT, "a brief: whole");
  is(`About the person:\n- (${M}) Likes a: b\n- Likes c`, `About the person:\n- ${OUT}\n- Likes c`, "a line about the person");
  is(`The mark says ${M}.\nAnd [my4z023g-9f2b511c] is a note.`, `The mark says ${M}.\nAnd [my4z023g-9f2b511c] is a note.`, "words about the mark aren't a note");
  is(`${L("a")}\n  > b\nAfter`, `${OUT}\nAfter`, "a line by itself, with its text under it");
  is("- " + READ, `- ${OUT}`, "one that was read, as an item");
  is(`@other: ${READ}\nAfter`, `@other: ${OUT}\nAfter`, "…after a name");
  is(`  - ${L("a")}\n    > b\n  - kept`, `  - ${OUT}\n  - kept`, "a list that's indented");
  is(`* ${L("a")}\n  > b\nkept`, `* ${OUT}\nkept`, "a list with stars");
  is(READ.split("\n").map((l) => "    " + l).join("\n") + "\nkept", `    ${OUT}\nkept`, "one that was read, indented");
  is(READ.split("\n").map((l, i) => `a-b.txt${i ? "-" : ":"}${i + 1}${i ? "-" : ":"}${l}`).join("\n") + "\nkept", `a-b.txt:1:${OUT}\nkept`, "…as grep shows what's around a line");
  is(READ.split("\n").map((l) => `> > ${l}`).join("\n") + "\n> kept", `> > ${OUT}\n> kept`, "…quoted twice");
  is(READ.split("\n").map((l) => `+${l}`).join("\n") + "\n kept", `+${OUT}\n kept`, "…as new lines of a file");
  is(`Briefs:\n- clinic (${M}): a\n- other: kept`, `Briefs:\n- ${OUT}\n- other: kept`, "a brief in the list of them");
  is(`[{"text":"Brief \\"x\\" (${M}): a\\n(approved`, `[{"text":"${OUT}`, "a brief in JSON that was cut");
  is(`{"text":"About:\\n- (${M}) likes`, `{"text":"About:\\n- ${OUT}`, "a line about the person in JSON that was cut");
  is(`It said: Brief "x" (${M}): a\n(approved by the person today)\n\nb`, `It said: ${OUT}`, "a brief after other words");
  is(`I read Brief "x" (${M}): a\nAnd then my own.`, `I read ${OUT}\nAnd then my own.`, "…and one that's only named in a sentence: to the line's end");
  // ---- the same note as programs show it: nothing of its words is left, and the person's lines around it are
  const N = [L("SECa"), "scope: host", "source: conversation abc", "text (quoted):", "  > SECb", "  > ", "  > - SECc", "  > SECd"], I = [`- ${L("SECa")}`, "  > SECb", "  > SECc"], E = "\x1b", at = (f, l = N) => l.map(f).join("\n");
  const shown = {
    ...Object.fromEntries(["- ", "# ", "// ", "| ", "* ", "-- ", "[out] ", "INFO ", "- - ", "out.txt: ", "a/b c.txt:12: ", "my notes/a b.txt-7-"].map((p) => [`with ${JSON.stringify(p)} before each line`, at((l) => p + l)])),
    "with a path that has a blank, and the line's number": at((l, i) => `my notes/a.txt:${i + 9}:${l}`), "with a time": at((l, i) => `2026-12-31T10:00:0${i}Z ${l}`), "with a time of 12 hours": at((l, i) => `11:5${i} ${i < 4 ? "AM" : "PM"} ${l}`), "as a log": at((l, i) => `Dec 31 10:00:0${i} box app[12]: ${l}`),
    "as a list of lines in JSON": JSON.stringify(N), "…as a notebook keeps what was printed": JSON.stringify({ cells: [{ outputs: [{ text: N.map((l) => `${l}\n`) }] }] }), "…over many lines": JSON.stringify(N, null, 2), "…in JSON of its own on each line": at((l, i) => JSON.stringify({ n: i, line: l })),
    "in colour": at((l) => `${E}[32m${l}${E}[0m`), "with the mark in colour": at((l, i) => (i ? l : l.replace("never", `${E}[1mnever${E}[0m`))), "with grep's colours": at((l, i) => `${E}[35ma.txt${E}[m${E}[K:${E}[32m${i + 1}${E}[m:${l}`),
    "broken at 80 letters": N.flatMap((l) => l.match(/.{1,80}/g) ?? [""]).join("\n"), "broken between words": N.flatMap((l) => l.replace(/(.{1,60})(?: |$)/g, "$1\n").trimEnd().split("\n")).join("\n"), "broken, in JSON": JSON.stringify({ text: N.flatMap((l) => l.match(/.{1,70}/g) ?? [""]).join("\n") }),
    "cut in its mark": [N[0].slice(0, N[0].indexOf("quote it") + 5) + "…", ...N.slice(1)].join("\n"), "cut after its name": [`${N[0].slice(0, 28)}…`, ...N.slice(1)].join("\n"), "cut before its text": [N[0].slice(0, N[0].indexOf("SECa")) + "…", ...N.slice(1)].join("\n"),
    "with every second line empty": N.join("\n\n"), "with nothing before its text": at((l) => l.trimStart()), "in HTML": at((l) => `<p>${l}</p>`), "with each line's end shown": at((l) => `${l}$`), "in a list of Python's": `[${N.map((l) => `'${l}',`).join("\n ")}]`,
    "an item behind signs": at((l) => `# ${l}`, I), "an item in colour": at((l) => `${E}[32m${l}${E}[0m`, I), "an item, every second line empty": I.join("\n\n"), "an item in a list in JSON": JSON.stringify(I),
  };
  const first = (a, b, l = I) => l.map((x, i) => (i ? b : a) + x).join("\n"), box = (l, w) => l.flatMap((x) => x.match(new RegExp(`.{1,${w}}`, "g")) ?? [""]).map((x) => `│ ${x.padEnd(w)} │`).join("\n"), num = (a, b) => [a + I[0].slice(2), ...I.slice(1).map((x) => b + x)].join("\n");
  Object.assign(shown, { "an item as Claude Code shows a tool's answer": first("  ⎿  ", "     "), "an item as Codex does": first("  └ ", "    "), "an item in an answer's words": first("⏺ ", "  "), "an item behind a dot": num("• ", ""), "an item with a number": num("1. ", " "), "an item with a number, quoted": num("> 1. ", "> "), "one that was read, as Claude Code shows it": first("  ⎿  ", "     ", N),
    "in a narrow box": box(N, 76), "an item in a narrow box": box(I, 76) });
  { const x = ["bash", "-c", `a\n- ${L("SECa")}\n  > SECb\nb`], left = JSON.parse(one(JSON.stringify(x))); ok(left.length === 3 && left[2] === `a\n- ${OUT}\nb`, "a list of texts that aren't lines keeps its parts", left); }
  for (const [what, x] of Object.entries(shown)) { const left = one(`KEEP1\n\n${x}\n\nKEEP2\nKEEP3`); ok(!/SEC[a-d]/.test(left) && left.includes(OUT) && ["KEEP1", "KEEP2", "KEEP3"].every((w) => left.includes(w)), what, left); }
  // (the next of a list is another note: it stays)
  const more = ["- [my4z023g-9f2b511d] fact (by an agent): KEEP1", "  > KEEP2"];
  for (const [what, p] of [["a list", ""], ["a list behind signs", "// "], ["a list behind times", "10:00 "]]) { const left = one([...I, ...more, ...I, ...more].map((l) => p + l).join("\n")); ok(left === [`- ${OUT}`, ...more, `- ${OUT}`, ...more].map((l) => p + l).join("\n"), `${what}: the notes between stay as they are`, left); }
  { const left = one([...I.flatMap((l) => l.match(/.{1,80}/g)), ...more].join("\n")); ok(left === [`- ${OUT}`, ...more].join("\n"), "a list broken at 80 letters: the next note stays", left); }
  { const left = JSON.parse(one(JSON.stringify([...I, ...more, ...I].map((l) => `${l}\n`)))); ok(left.join("") === [`- ${OUT}`, ...more, `- ${OUT}`].map((l) => `${l}\n`).join(""), "…a list of lines in JSON is still one", left); }
  for (const x of ["- a\n  > quoted\n# head\n", `The mark reads "${M}".\nscope: host\n  > my own\n`, "[my4z023g-9f2b511c] is a note's name.\nscope: wide\n", "[my4z023g-9f2b511c] fact (by an agent): a long one that was cut…\nscope: host\n  > kept", JSON.stringify(["a", "b\n"]), `The mark says\n${M.replace("it in", "it\nin")}.\n`]) is(x, x, `no marked note: to the letter as it was (${JSON.stringify(x).slice(0, 40)})`);
  // ---- what Claude Code (2.1.358) really printed of a made-up list and a made-up note, 200 and 80 wide: as a tool's answer, and in an answer's words, where it draws ▎ for >
  const wide = (x) => x, narrow = (x) => x.replace(/^(\s*(?:⎿  )?(?:- )?)(\[.*)$/, (_, p, t) => t.replace(/(.{1,70})(?: |$)/g, `$1\n${" ".repeat(p.length)}`).trimEnd().replace(/^/, p));
  const screen = (note, list) => ["❯ Show the two files", "", "● Bash(cat list.txt)", `  ⎿  - ${note}`, ...list("       > "), "     - [my4z023g-9f2b511d] fact (by an agent): KEEP1", "       > KEEP2", "", "● Bash(cat read.txt)", `  ⎿  ${note}`, ...list("       > ", "     "),
    "", "● KEEP3 as it stands:", "", `  - ${note}`, ...list("  ▎ "), "  - [my4z023g-9f2b511d] fact (by an agent): KEEP4", "  ▎ KEEP5", "", "  KEEP6", "", `  ${note}`, ...list("    > ", "  "), "", "  KEEP7"];
  for (const [what, fold] of [["wide", wide], ["narrow", narrow]]) {
    const left = one(screen(L("SECa"), (q, p) => [...(p ? ["scope: host", "source: conversation abc", "text (quoted):"].map((x) => p + x) : []), `${q}SECb is its text`, `${q}SECc too`]).map(fold).join("\n"));
    ok(left === screen(OUT, () => []).map(fold).join("\n"), `Claude Code's own screen, ${what}: every note is gone, all else stands as it was`, left);
  }
  // (known, and the file's own warning says so: with its first line gone nothing tells that it was a note, nor whose)
  is(N.slice(1).join("\n"), N.slice(1).join("\n"), "a note's text without its first line stays");
  const long = "All sorts of words that stand in a long chat, note by note.\n".repeat(200_000) + `- ${L("a")}`, t0 = performance.now(); ok(one(long).endsWith(`- ${OUT}`) && performance.now() - t0 < 5000, "12 MB: a moment", performance.now() - t0);
}
done();
