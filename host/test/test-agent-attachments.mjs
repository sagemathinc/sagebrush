// An agent's file keeps each attachment and its references together when names are long or made alike.
//   bun host/test/test-agent-attachments.mjs
// ci: checks.1 order=100 runner=bun
import { mkdirSync, readFileSync, readdirSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { make } from "../src/agentfile/make.ts";
import { look, openFile, unpack } from "../src/agentfile/read.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("agent-attachments");
const home = tempHome(), attachments = join(home, "Attachments"), chat = join(home, "chat"), out = join(home, "test.sbagent.zip");
mkdirSync(attachments); mkdirSync(join(chat, "chunks"), { recursive: true });
const repeated = "2026 " + "x".repeat(111), long = "é".repeat(116);
const names = [long + ".txt", long + " (2).txt", repeated + ".txt", repeated + " (2).txt", "𐐀" + "x".repeat(75) + ".txt", "a b.txt", "a-b.txt", "🌿.txt"];
names.forEach((n, i) => writeFileSync(join(attachments, n), String(i)));
// A sparse file over the limit, mentioned twice.
const big = "too big (2).txt";
writeFileSync(join(attachments, big), ""); truncateSync(join(attachments, big), 500_000_001);
const text = [...names, big, big].map((n) => `File: \`${join(attachments, n)}\``).join("\n");
const event = { seq: 1, t: Date.now(), method: "chat.message", params: { author: "person", id: "m1", text } };
writeFileSync(join(chat, "live.jsonl"), JSON.stringify(event) + "\n");
const made = make({ chat, out, attachments, other: false, context: false, known: [], agent: { program: "claude", title: "Files" }, from: { name: "here", id: "1".repeat(64) }, by: "test" });
const file = await openFile(out), packed = Object.keys(file.manifest.files).filter((n) => n.startsWith("files/"));
ok(made.files === names.length && packed.every((n) => n.endsWith(".txt") && Buffer.byteLength(n.slice(6)) <= 200), "the extension and a name that fits, even after numbering", packed);
ok(made.left_out.some((s) => /^1 attached file:/.test(s)), "an attachment too large to include is counted once", made.left_out);
const dest = join(home, "copy"), files = join(dest, "files"), chunks = join(dest, "chunks");
mkdirSync(dest);
await unpack(file, { chat: dest, files, conversation: "abcdef1234567890", session: crypto.randomUUID(), cwd: home });
const restored = JSON.parse(readFileSync(join(chunks, readdirSync(chunks)[0]), "utf8").split("\n")[0]);
const paths = restored.params.text.split("\n").map((s) => s.split("`")[1]);
ok(paths[5] === join(files, "a b.txt") && paths[6] === join(files, "a-b.txt") && paths[7] === join(files, "🌿.txt"), "a space, a dash and a drawing keep their names", paths);
ok(paths[4].includes("𐐀") && paths[4].endsWith(".txt"), "the imported name keeps a letter made of a surrogate pair whole", paths[4]);
ok(names.every((_, i) => paths[i].startsWith(files + "/") && Buffer.byteLength(paths[i].slice(files.length + 1)) <= 200 && readFileSync(paths[i], "utf8") === String(i)), "each line refers to its own copy, even when two names shorten or flatten alike", paths);

// A saved session can outlive the original file. Its path must follow the same copy as the message in the chat.
mkdirSync(join(chat, "agent"));
for (const program of ["claude", "codex"]) {
  const transcript = program === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl";
  const row = program === "claude" ? { type: "user", uuid: crypto.randomUUID(), message: { role: "user", content: text } }
    : { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } };
  const signed = { type: "thinking", thinking: "Consider " + join(attachments, names[5]) + " and agentfile:files/a%20b.txt", signature: "fixture" };
  const known = "test-masked-value-for-this-file";
  const thought = { type: "assistant", uuid: crypto.randomUUID(), message: { role: "assistant", content: [
    signed, { ...signed, thinking: known, signature: "omit-this-block" }, { type: "text", text: "Read the list" },
  ] } };
  const rows = program === "claude" ? [thought, row] : [row];
  writeFileSync(join(chat, "agent", transcript), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const archive = join(home, program + ".zip"), copy = join(home, program);
  mkdirSync(copy);
  writeFileSync(join(attachments, names[5]), "original");
  make({ chat, out: archive, attachments, other: false, context: true, known: [known], agent: { program, title: "Files" }, from: { name: "here", id: "2".repeat(64) }, by: "test" });
  const preview = await openFile(archive);
  await look(preview);
  ok(preview.zip.inflated === preview.bytes, program + ": preview counts each member once", [preview.zip.inflated, preview.bytes]);
  writeFileSync(join(attachments, names[5]), "unrelated");
  await unpack(await openFile(archive), { chat: copy, files: join(copy, "files"), conversation: "abcdef1234567890", session: crypto.randomUUID(), cwd: home });
  const lines = readFileSync(join(copy, "agent", transcript), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  if (program === "claude") {
    const blocks = lines[0].message.content;
    ok(JSON.stringify(blocks[0]) === JSON.stringify(signed), "signed thinking mentions a file and comes back unchanged");
    ok(blocks.length === 2 && blocks[1].text === "Read the list", "a signed block that would need masking is omitted");
  }
  const session = lines.at(-1);
  const said = program === "claude" ? session.message.content : session.payload.content[0].text;
  const path = said.split("\n")[5].split("`")[1];
  ok(path === join(copy, "files", names[5]) && readFileSync(path, "utf8") === "original", program + ": the session uses the copy of the file in this chat", path);
}
// A summary can mention a path in prose rather than in the message's backticks.
const fares = join(attachments, "fares.csv"), endings = [".", ",", ";", ":", ")", "]", "'", "’", '"', "”", "»", "?", "!", "…", "。", "，然后", "...", "", "'s first column", "’s first column", ", then", ": two columns", "—it has two columns", "/", "="];
const goesOn = [".bak", ".1", "-old", "_2", "2", "é", "~", "..bak"];
const quoted = [["`", "`"], ['"', '"'], ["'", "'"], ["<", ">"], ["“", "”"], ["‘", "’"], ["«", "»"], ["(", ")"], ["[", "]"], ["*", "*"], ["**", "**"], ["=", ";"]];
const summary = (path) => [
  ...endings.map((end) => "Read " + path + end), ...quoted.map(([a, b]) => "See " + a + path + b + ", then go on."),
  "All (" + path + ", " + path + " and " + path + ")", "From “" + path + " and the rest”.", "Both [" + path + "; " + path + "]",
  // (other files: a longer name, and a path that only ends so)
  ...goesOn.map((more) => "Keep " + fares + more), ...["my", "../", "x/", "-"].map((more) => "Keep " + more + "Attachments/fares.csv"), "Keep `" + fares + ", old.csv`",
].join("\n");
event.params.text = "See `" + fares + "`";
writeFileSync(join(chat, "live.jsonl"), JSON.stringify(event) + "\n");
for (const program of ["claude", "codex"]) {
  const claude = program === "claude", transcript = claude ? "claude-transcript.jsonl" : "codex-rollout.jsonl";
  const rows = claude ? [
    { type: "system", subtype: "compact_boundary", uuid: crypto.randomUUID() },
    { type: "user", uuid: crypto.randomUUID(), isCompactSummary: true, message: { role: "user", content: summary(fares) } },
  ] : [{ type: "compacted", payload: { message: summary(fares) } }];
  writeFileSync(join(chat, "agent", transcript), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  writeFileSync(fares, "Paris,20");
  const archive = join(home, program + "-summary.zip"), copy = join(home, program + "-summary");
  mkdirSync(copy);
  make({ chat, out: archive, attachments, other: false, context: true, known: [], agent: { program, title: "Trips" }, from: { name: "here", id: "2".repeat(64) }, by: "test" });
  writeFileSync(fares, "London,50");
  await unpack(await openFile(archive), { chat: copy, files: attachments, conversation: "abcdef1234567890", session: crypto.randomUUID(), cwd: home });
  const name = readdirSync(join(copy, "files"))[0], path = join(attachments, name);
  const last = JSON.parse(readFileSync(join(copy, "agent", transcript), "utf8").trim().split("\n").at(-1));
  const words = claude ? last.message.content : last.payload.message;
  ok(path !== fares && readFileSync(join(copy, "files", name), "utf8") === "Paris,20" && words === summary(path), program + ": the summary follows the renamed copy and leaves longer names alone", words);
}
done();
