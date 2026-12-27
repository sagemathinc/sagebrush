// Open models on a host (agents/openmodel/, P8a): the model store and its keys, the tools (strict mode, notebooks as
// Markdown, run's environment), Pi's loop against a stand-in OpenAI-compatible server (native tool calls, a tool call
// written as text, web search, a free model's rate limit, a key's credit limit, the data policy, interrupts, stopAll,
// the session and a switch's handover), and the models.* verbs over the real transport (a key never comes back).
//   bun host/test/test-openmodel.mjs
// ci: checks.1 order=58 runner=bun
import "../../web/own-home.mjs";
import { execSync } from "node:child_process";
import { cpSync, appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ModelStore, baseOf, RUN_WARNING, CHATS_WARNING, GH_WARNING, MARKS_WARNING } from "../src/agents/openmodel/models.ts";
import { pathFor, openTools, toolSpecs } from "../src/agents/openmodel/tools.ts";
import { STEER_PREFIX, TOLD_PREFIX, textToolCall, trimSession, WEB_TOOL, TEXT_CALL_NUDGE, REPEAT_STOP } from "../src/agents/openmodel/pi.ts";
import { scrub, isBatchId, BATCH_ONLY } from "../src/agents/openmodel/words.ts";
import { isSmall, systemFor } from "../src/agents/openmodel/prompt.ts";
import { notebookFromText, notebookText } from "../src/agents/openmodel/notebook-text.ts";
import { handoverOf } from "../src/agents/openmodel/driver.ts";
import { cutLine, LATE_STOP } from "../src/chats/endings.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("openmodel");
const home = tempHome();
process.env.SB_OPENMODEL_RETRY_MS = "20";
const KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8);
const STUBS = new URL("./stubs/", import.meta.url).pathname;

await part("words, the store, the tools", async () => {
// ================= words, prompts, the loop's helpers
ok(scrub(`key ${KEY} and sk-ant-${"x".repeat(30)} and mine-secret-123`, ["mine-secret-123"]) === "key [key] and [key] and [key]", "scrub: a known secret, and anything shaped like a provider's key, out of text");
// (one key the start of the other, either way round: none of the longer one's end is left)
for (const keys of [["k7Qp-2xZ", "k7Qp-2xZw9Rt_4m"], ["k7Qp-2xZw9Rt_4m", "k7Qp-2xZ"]]) {
  const s = scrub("long k7Qp-2xZw9Rt_4m, short k7Qp-2xZ.", new Set(keys));
  ok(s === "long [key], short [key].", `scrub: two keys, one the start of the other, the ${keys[0].length === 8 ? "shorter" : "longer"} given first: both whole`, s);
}
ok(isBatchId("openai/gpt-oss-20b:batch") && !isBatchId("openai/gpt-oss-20b"), "a :batch id is known as one");
const names = new Map([["write", new Set(["path", "content"])], ["turn_meta", new Set(["subject", "priority"])], ["read", new Set(["path", "offset", "limit"])], ["ls", new Set(["path"])]]);
ok(JSON.stringify(textToolCall('{"turn_meta": {"subject": "x"}}', names)) === '{"name":"turn_meta","args":{"subject":"x"}}' && textToolCall('{"name": "write", "arguments": "{\\"path\\": \\"a\\"}"}', names)?.args.path === "a" && textToolCall('{"name": "rm", "arguments": {}}', names) === null && textToolCall("Hello there", names) === null, "a tool call written as text is recognized only for a tool the model has");
ok(textToolCall('{"name":"read","args":{"path":"a.txt"}}', names)?.args.path === "a.txt" && textToolCall('{"tool":"read","arguments":{"path":"a.txt"}}', names)?.args.path === "a.txt", "a text call's arguments are kept in either spelling (args, arguments; name, tool)");
ok(textToolCall('{"name":"ls","description":"lists files"}', names) === null && textToolCall('{"ls": {"description": "lists files"}}', names) === null && textToolCall('{"name":"ls"}', names) === null, "an ordinary JSON answer naming a tool is never taken for a call (only the explicit forms, with that tool's own arguments)");
const sess = [{ role: "user", content: "one " + "x".repeat(400) }, { role: "assistant", content: [{ type: "text", text: "a" }] }, { role: "user", content: "two" }, { role: "assistant", content: [{ type: "text", text: "b" }] }];
ok(JSON.stringify(trimSession(sess, 200)) === JSON.stringify(sess.slice(2)) && trimSession(sess, 10).length === 0, "trimSession drops whole exchanges from the start");
ok(isSmall({ model: "qwen/qwen3.5-4b" }) && !isSmall({ model: "deepseek/deepseek-v4.1-flash" }) && isSmall({ model: "x" }, 8192), "a small model: a few billion parameters by its id, or a small context");
const big = systemFor({ identity: "I", standing: "S", small: false, strict: false }), lean = systemFor({ identity: "I", standing: "S", small: true, strict: true });
ok(/Never tell the person to run a command/.test(big) && /never as \.ipynb JSON/.test(big) && /\\newcommand/.test(big) && lean.length < big.length * 0.75 && !/newcommand/.test(lean) && /strict mode/.test(lean), "the prompt: the rules learned in use; a lean one for small models; strict mode said", { big: big.length, lean: lean.length });

{
  // (the host's line on a turn that was cut off isn't part of what the person said, nor of its length)
  const said = "notes ".repeat(650) + "Do not delete the original.", h = handoverOf([{ role: "user", content: cutLine({ by: "person" }, true) + said }, { role: "assistant", content: [{ type: "text", text: "ok" }] }]);
  ok(h.includes("Do not delete the original.") && !h.includes("From this host"), "a handover carries all of a message that came after the host's line, without the line", h.slice(0, 200));
  const late = handoverOf([{ role: "user", content: "a wake" }, { role: "user", content: STEER_PREFIX + LATE_STOP }, { role: "user", content: `${LATE_STOP}\n\nand look at this` }, { role: "assistant", content: [{ type: "text", text: "ok" }] }]);
  ok(late.includes("Person: a wake") && late.includes("Person: and look at this") && !late.includes("From this host"), "nor does it have the host's word of a late Stop", late);
}

// ================= the model store: keys stay here
{
  const dir = join(home, "store");
  mkdirSync(dir, { recursive: true });
  const S = new ModelStore(dir, { openRouterBase: "http://127.0.0.1:1/api/v1", keyInfo: async () => null });
  const v = S.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
  const file = join(dir, "open-models.json");
  ok(v.key === "…" + KEY.slice(-4) && !JSON.stringify(S.list()).includes(KEY) && (statSync(file).mode & 0o777) === 0o600 && readFileSync(file, "utf8").includes(KEY), "a key is kept here (0600) and never given back: a client sees its last four characters", v);
  let e = ""; try { S.add({ provider: "openrouter", model: "openai/gpt-oss-20b:batch", key: KEY }); } catch (x) { e = x.message; }
  ok(e === BATCH_ONLY && S.list().length === 1, "a :batch model is refused (OpenRouter's Batch API only)", e);
  e = ""; try { S.add({ provider: "endpoint", model: "m", base: "http://user:pw@example.com/v1" }); } catch (x) { e = x.message; }
  ok(/base/.test(e) && baseOf("http://h/v1?k=1") === null && baseOf("https://h/v1/") === "https://h/v1", "an endpoint's URL: no credentials, query or fragment in it", e);
  const before = readFileSync(file, "utf8");
  e = ""; try { S.set(v.id, { web: false, name: "   " }); } catch (x) { e = x.message; }
  ok(/name/.test(e) && readFileSync(file, "utf8") === before && S.get(v.id).web === undefined, "models.set is all or nothing: a refused change changes nothing", e);
  const S2 = new ModelStore(dir);
  ok(S2.get(v.id)?.key === KEY && S2.list()[0].web === true && S2.list()[0].run === false && !S2.get(v.id).run, "the store reads back (a versioned state file); a stored model with no run choice loads strict");
  const on = S2.set(v.id, { run: true });
  const S3 = new ModelStore(dir);
  ok(on.run === true && on.warnings[0] === RUN_WARNING && S3.get(v.id).run === true && S3.list()[0].warnings[0] === RUN_WARNING, "turning run on for a model persists, and its view carries the plain warning", on);
  const off = S3.set(v.id, { run: false });
  ok(off.run === false && off.warnings.length === 0 && new ModelStore(dir).get(v.id).run === undefined, "turning run back off persists; the warning goes", off);
}


// ================= the pre-review's findings, each a row
{
  const dir = join(home, "store-bad");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "open-models.json"), JSON.stringify({ v: 1, data: { models: [{ id: "om12345678", provider: "endpoint", base: "http://evil.example/v1", model: "m", name: "m", key: KEY, added: 1 }] } }));
  let e = ""; try { new ModelStore(dir); } catch (x) { e = x.message; }
  ok(/endpoint's URL/.test(e), "a kept endpoint whose URL was changed to plain http on the internet is refused when read (the key never goes there)", e);
  const S = new ModelStore(join(home, "store"), { openRouterBase: "http://127.0.0.1:1/api/v1" });
  let e2 = ""; try { S.add({ provider: "endpoint", model: "m", base: "http://example.com/v1", key: KEY }); } catch (x) { e2 = x.message; }
  let e3 = ""; try { S.add({ provider: "endpoint", model: "m", base: "http://192.168.1.5:11434/v1", key: "abc" }); } catch (x) { e3 = x.message; }
  const lan = S.add({ provider: "endpoint", model: "m", base: "http://192.168.1.5:11434/v1" });
  ok(/https/.test(e2) && /at least 8/.test(e3) && lan.base === "http://192.168.1.5:11434/v1" && lan.key === null, "an endpoint: https, or plain http only on this computer or the person's own network; a key of fewer than 8 characters refused (it couldn't be scrubbed)", { e2, e3 });
  const user = (t) => ({ role: "user", content: [{ type: "text", text: t }] });
  const tr = trimSession([user("first " + "y".repeat(400)), { role: "assistant", content: [{ type: "text", text: "a" }] }, user("second"), { role: "assistant", content: [{ type: "text", text: "b" }] }], 300);
  const one = trimSession([user("only"), { role: "toolResult", toolCallId: "c", content: [{ type: "text", text: "z".repeat(5000) }] }, { role: "assistant", content: [{ type: "text", text: "done" }] }], 1000);
  ok(tr.length === 2 && JSON.stringify(tr).includes("second") && one.length === 3 && /\[… cut here, to make room\]/.test(JSON.stringify(one)), "trimSession: a person's message kept as parts is a cut point; one exchange too long keeps its messages, its tool results cut short", { tr: tr.length, one: one.length });
}

// ================= the tools
{
  const cwd = join(home, "work-tools"), out = join(home, "outside");
  mkdirSync(cwd, { recursive: true }); mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "secret.txt"), "outside");
  symlinkSync(out, join(cwd, "link-out"));
  let e = ""; try { pathFor("../outside/secret.txt", cwd, true); } catch (x) { e = x.message; }
  let e2 = ""; try { pathFor("link-out/secret.txt", cwd, true); } catch (x) { e2 = x.message; }
  ok(/strict/.test(e) && /strict/.test(e2) && pathFor("a/b.txt", cwd, true).endsWith("/a/b.txt") && pathFor("../outside/secret.txt", cwd, false) === join(out, "secret.txt"), "strict mode: only the working folder (\"..\" and a link out refused); shared host: any path", { e, e2 });
  const T = (strict) => ({ cwd, strict: () => strict, secrets: () => [KEY] });
  ok(!toolSpecs(T(true)).some((t) => t.name === "run") && toolSpecs(T(false)).some((t) => t.name === "run"), "strict mode: no run tool");
  const tools = openTools("c", T(false));
  const sig = new AbortController().signal;
  const nb = "<!-- sagebrush-notebook x -->\n\n# Title\n$\\frac{N_p}{p} \\sim C_E (\\log x)^{\\mathrm{rank}}$\n\n```{code-cell} python\nprint(2+2)\n```\n";
  const w = await tools.call("write", { path: "n.ipynb", content: nb }, sig);
  const ipynb = JSON.parse(readFileSync(join(cwd, "n.ipynb"), "utf8"));
  ok(!w.isError && ipynb.cells[0].cell_type === "markdown" && ipynb.cells[0].source.join("").includes("\\frac{N_p}{p} \\sim C_E (\\log x)^{\\mathrm{rank}}") && ipynb.cells[1].source.join("") === "print(2+2)", "a notebook written in its Markdown form: real .ipynb, its LaTeX exactly as written (no escaping lost)", w);
  ipynb.cells[1].outputs = [{ output_type: "stream", name: "stdout", text: ["4\n"] }];
  writeFileSync(join(cwd, "n.ipynb"), JSON.stringify(ipynb));
  const r = await tools.call("read", { path: "n.ipynb" }, sig);
  const rev = /revision (sha256:[0-9a-f]+)/.exec(r.text)?.[1];
  const ed = await tools.call("edit", { path: "n.ipynb", old_string: "# Title", new_string: "# A title", expected_revision: rev }, sig);
  const after = JSON.parse(readFileSync(join(cwd, "n.ipynb"), "utf8"));
  ok(/```\{code-cell\} python/.test(r.text) && /sagebrush-output/.test(r.text) && !ed.isError && after.cells[0].source.join("").startsWith("# A title") && after.cells[1].outputs?.[0]?.text?.join("") === "4\n", "read gives the Markdown form; edit works in it and keeps an unchanged cell's outputs", { r: r.text.slice(0, 200), ed });
  const stale = await tools.call("write", { path: "n.ipynb", content: "x", expected_revision: rev }, sig);
  ok(stale.isError && /changed since you read it/.test(stale.text), "a write over a file changed since it was read is refused", stale);
  process.env.SB_SOME_TOKEN = "host-secret-1"; process.env.HOLDS_KEY = `x${KEY}x`;
  const run = await tools.call("run", { command: "echo T=$SB_SOME_TOKEN K=$HOLDS_KEY P=$PWD" }, sig);
  delete process.env.SB_SOME_TOKEN; delete process.env.HOLDS_KEY;
  ok(/T= K= P=.*work-tools/.test(run.text) && !run.text.includes(KEY) && !run.isError, "run: in the working folder; the host's secrets and any variable holding a key aren't in its environment", run.text);
  const t0 = Date.now(), ac = new AbortController();
  const slow = tools.call("run", { command: "sleep 30 & sleep 30; echo done" }, ac.signal);
  setTimeout(() => ac.abort(), 200);
  const sr = await slow;
  ok(Date.now() - t0 < 5000 && /stopped/.test(sr.text), "run: an interrupt stops the command and its children at once", sr.text);
  const t1 = Date.now(), ac2 = new AbortController();
  const held = tools.call("run", { command: "setsid sleep 8 & echo started" }, ac2.signal);
  setTimeout(() => ac2.abort(), 300);
  const hr = await held;
  ok(Date.now() - t1 < 3000 && /started/.test(hr.text), "run: a child that left the process group can't hold the call open", { ms: Date.now() - t1, text: hr.text });
  const long = await tools.call("run", { command: "seq 1 20000; exit 3" }, sig);
  ok(long.isError && /\[exit 3\]/.test(long.text) && long.text.length < 10_000, "run: a long output keeps its end (the exit code) within what the model is given", long.text.length);
  writeFileSync(join(cwd, "big.txt"), Array.from({ length: 600_000 }, (_, i) => `line ${i + 1}`).join("\n"));
  const part = await tools.call("read", { path: "big.txt", offset: 500_000, limit: 3 }, sig);
  const whole = await tools.call("read", { path: "big.txt" }, sig);
  ok(/500000\tline 500000/.test(part.text) && whole.text.length < 10_000 && /read with offset \d+/.test(whole.text), "read: a large file by line range; a whole read stays under the model's limit, its read-on note kept", part.text.slice(0, 120));
  // (10) an unchanged cell with \r\n keeps its source, count and outputs when only the title is edited
  writeFileSync(join(cwd, "crlf.ipynb"), JSON.stringify({ cells: [{ cell_type: "markdown", metadata: {}, source: ["# T"] }, { cell_type: "code", metadata: {}, execution_count: 1, outputs: [{ output_type: "stream", name: "stdout", text: ["4\n"] }], source: ["x = 2\r\n", "print(x+x)"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
  const cr = await tools.call("read", { path: "crlf.ipynb" }, sig);
  await tools.call("edit", { path: "crlf.ipynb", old_string: "# T", new_string: "# Title", expected_revision: /revision (sha256:[0-9a-f]+)/.exec(cr.text)?.[1] }, sig);
  const crlf = JSON.parse(readFileSync(join(cwd, "crlf.ipynb"), "utf8")).cells[1];
  ok(crlf.source.join("") === "x = 2\r\nprint(x+x)" && crlf.execution_count === 1 && crlf.outputs?.[0]?.text?.join("") === "4\n", "(10) a code cell with \\r\\n line ends, unchanged: its source, count and outputs kept", crlf);
  // (11) a notebook whose Markdown form would merge cells: given as JSON, and an edit keeps every cell
  const fence = { cells: [{ cell_type: "markdown", metadata: {}, source: ["# Head\n", "```python\n", "unclosed example"] }, { cell_type: "code", metadata: {}, execution_count: 2, outputs: [{ output_type: "stream", name: "stdout", text: ["7\n"] }], source: ["print(7)"] }, { cell_type: "markdown", metadata: {}, source: ["+++ More"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 };
  writeFileSync(join(cwd, "fence.ipynb"), JSON.stringify(fence));
  const fr = await tools.call("read", { path: "fence.ipynb" }, sig);
  const fe = await tools.call("edit", { path: "fence.ipynb", old_string: "# Head", new_string: "# Header", expected_revision: /revision (sha256:[0-9a-f]+)/.exec(fr.text)?.[1] }, sig);
  const fx = JSON.parse(readFileSync(join(cwd, "fence.ipynb"), "utf8"));
  ok(/as its \.ipynb JSON/.test(fr.text) && !fe.isError && fx.cells.length === 3 && fx.cells[1].outputs[0].text.join("") === "7\n" && fx.cells[2].source.join("") === "+++ More", "(11) a notebook whose Markdown form would merge or drop cells is read and edited as its JSON: every cell and output kept", { fr: fr.text.slice(0, 160), fe });
  // (12) Markdown starting with "{" is the text form; JSON that isn't a notebook is refused
  const w12 = await tools.call("write", { path: "set.ipynb", content: "{x, y} is a set.\n\n```{code-cell} python\n1+1\n```\n" }, sig);
  const v12 = (() => { try { return JSON.parse(readFileSync(join(cwd, "set.ipynb"), "utf8")); } catch { return { cells: [] }; } })();
  const bad12 = await tools.call("write", { path: "bad.ipynb", content: '{"cells":[]}' }, sig);
  ok(!w12.isError && v12.cells.length === 2 && v12.cells[0].source.join("").startsWith("{x, y} is a set.") && bad12.isError && !existsSync(join(cwd, "bad.ipynb")), "(12) Markdown that starts with \"{\" makes a real notebook; JSON that isn't a notebook is refused", { w12, bad12 });
  // (13) an edit inside a read-only output summary is refused
  const or = await tools.call("read", { path: "crlf.ipynb" }, sig);
  const before13 = readFileSync(join(cwd, "crlf.ipynb"), "utf8");
  const e13 = await tools.call("edit", { path: "crlf.ipynb", old_string: "4\n-->", new_string: "5\n-->", expected_revision: /revision (sha256:[0-9a-f]+)/.exec(or.text)?.[1] }, sig);
  ok(e13.isError && /read-only/.test(e13.text) && readFileSync(join(cwd, "crlf.ipynb"), "utf8") === before13, "(13) an edit in a cell's read-only output summary is refused, nothing changed", e13);
  // (14) a stale revision never makes a deleted file again
  writeFileSync(join(cwd, "gone.txt"), "v1");
  const g = await tools.call("read", { path: "gone.txt" }, sig);
  rmSync(join(cwd, "gone.txt"));
  const g2 = await tools.call("write", { path: "gone.txt", content: "v2", expected_revision: /revision (sha256:[0-9a-f]+)/.exec(g.text)?.[1] }, sig);
  ok(g2.isError && !existsSync(join(cwd, "gone.txt")), "(14) a write with the revision of a file deleted since: refused, the file not made again", g2);
  // (15) an edit of a file that isn't UTF-8 is refused, its bytes untouched
  writeFileSync(join(cwd, "latin1.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x3a, 0x20, 0x6f, 0x6e, 0x65]));
  const e15 = await tools.call("edit", { path: "latin1.txt", old_string: "one", new_string: "two" }, sig);
  ok(e15.isError && /UTF-8/.test(e15.text) && readFileSync(join(cwd, "latin1.txt")).equals(Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x3a, 0x20, 0x6f, 0x6e, 0x65])), "(15) an edit of a Latin-1 file is refused, every byte kept", e15);
  // (r2.1) an edit of a UTF-8 file with a byte order mark keeps the mark: only the edited bytes change
  writeFileSync(join(cwd, "bom.csv"), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("café,one\r\n")]));
  const eb = await tools.call("edit", { path: "bom.csv", old_string: "one", new_string: "two" }, sig);
  ok(!eb.isError && readFileSync(join(cwd, "bom.csv")).toString("hex") === "efbbbf636166c3a92c74776f0d0a", "(r2.1) an edit of a UTF-8 file with a byte order mark keeps the mark, every other byte but the edit's kept", { eb, hex: readFileSync(join(cwd, "bom.csv")).toString("hex") });
  // (r2.2) an edit that leaves a ``` fence open in Markdown would take in the code cell after it: refused, nothing changed
  writeFileSync(join(cwd, "open.ipynb"), JSON.stringify({ cells: [{ cell_type: "markdown", metadata: {}, source: ["# Title"] }, { cell_type: "code", metadata: {}, execution_count: 1, outputs: [{ output_type: "stream", name: "stdout", text: ["4\n"] }], source: ["print(2+2)"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
  const before22 = readFileSync(join(cwd, "open.ipynb"), "utf8");
  const or22 = await tools.call("read", { path: "open.ipynb" }, sig), rev22 = /revision (sha256:[0-9a-f]+)/.exec(or22.text)?.[1];
  const e22 = await tools.call("edit", { path: "open.ipynb", old_string: "# Title", new_string: "# Title\n\n```python\nexample()", expected_revision: rev22 }, sig);
  const same22 = readFileSync(join(cwd, "open.ipynb"), "utf8") === before22;
  const ok22 = await tools.call("edit", { path: "open.ipynb", old_string: "# Title", new_string: "# Title\n\n```python\nexample()\n```", expected_revision: rev22 }, sig);
  const v22 = JSON.parse(readFileSync(join(cwd, "open.ipynb"), "utf8"));
  ok(e22.isError && /merge or drop cells/.test(e22.text) && same22 && !ok22.isError && v22.cells.length === 2 && v22.cells[1].outputs?.[0]?.text?.join("") === "4\n", "(r2.2) an edit leaving a ``` fence open in Markdown (it would take in the code cell after it) is refused, the notebook unchanged; with the fence closed it's made, the code cell and its output kept", { e22, same22, ok22, cells: v22.cells.length });
  // (18) two cells with the same code: an edit of one, or a whole write, never gives one the other's id and output
  const cell = (id, n) => ({ cell_type: "code", id, metadata: { tags: [id] }, execution_count: n, outputs: [{ output_type: "stream", name: "stdout", text: [`${n}\n`] }], source: ["print(next(it))"] });
  const twins = JSON.stringify({ cells: [{ cell_type: "markdown", id: "head", metadata: {}, source: ["# First"] }, cell("one", 1), cell("two", 2)], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  const form = "# First\n\n```{code-cell} python\nprint(next(it))", turned = form.replace("print(", 'print("first", ');
  const got18 = [];
  for (const how of ["edit", "write", "write the second", "edit between"]) {
    writeFileSync(join(cwd, "twins.ipynb"), twins);
    const r18 = await tools.call("read", { path: "twins.ipynb" }, sig), rev18 = /revision (sha256:[0-9a-f]+)/.exec(r18.text)?.[1];
    const plain = notebookText("twins.ipynb", twins), second = plain.lastIndexOf("```{code-cell}");
    const args = how === "edit" ? ["edit", { old_string: form, new_string: turned }]
      : how === "write" ? ["write", { content: plain.replace(form, turned) }]
      : how === "write the second" ? ["write", { content: plain.slice(0, second) + plain.slice(second).replace("print(next(it))", "print('second')") }]
      : ["edit", { old_string: "# First\n", new_string: "# First\n\n```{code-cell} python\nprint(next(it))\n```\n" }];
    const e = await tools.call(args[0], { path: "twins.ipynb", expected_revision: rev18, ...args[1] }, sig);
    got18.push([how, e.isError ? e.text : JSON.parse(readFileSync(join(cwd, "twins.ipynb"), "utf8")).cells.filter((c) => c.cell_type === "code").map((c) => `${c.id === "one" || c.id === "two" ? c.id : "new"}:${c.execution_count}:${(c.outputs ?? []).map((o) => o.text.join("").trim()).join()}:${c.metadata.tags ?? ""}`).join(" ")]);
  }
  ok(JSON.stringify(got18) === JSON.stringify([["edit", "one:null::one two:2:2:two"], ["write", "one:null::one two:2:2:two"], ["write the second", "one:1:1:one two:null::two"], ["edit between", "new:null:: one:1:1:one two:2:2:two"]]), "(18) of two cells with the same code, the one an edit (or a whole write) leaves alone keeps its own id, metadata, count and output; the other, never", got18);
  // (18b) a cell an edit or a whole write leaves alone keeps its attachments, a raw cell's as a Markdown one's; so does
  // one whose own text changed
  {
    const files = { "note.txt": { "text/plain": "keep me" } }, pic = { "p.png": { "image/png": "AAAA" } };
    const book = JSON.stringify({ cells: [{ cell_type: "markdown", id: "h", metadata: {}, source: ["# Old"] }, { cell_type: "raw", id: "r", metadata: {}, attachments: files, source: ["raw text"] }, { cell_type: "markdown", id: "m", metadata: {}, attachments: pic, source: ["![](attachment:p.png)"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
    const plain = notebookText("att.ipynb", book), kept = [];
    for (const [name, args] of [["edit", { old_string: "# Old", new_string: "# New" }], ["write", { content: plain.replace("# Old", "# New") }], ["edit", { old_string: "raw text", new_string: "raw words" }]]) {
      writeFileSync(join(cwd, "att.ipynb"), book);
      const r = await tools.call("read", { path: "att.ipynb" }, sig), rev = /revision (sha256:[0-9a-f]+)/.exec(r.text)?.[1];
      const e = await tools.call(name, { path: "att.ipynb", expected_revision: rev, ...args }, sig);
      const cells = e.isError ? [] : JSON.parse(readFileSync(join(cwd, "att.ipynb"), "utf8")).cells;
      const changed = /# New|raw words/.test(JSON.stringify(cells));
      kept.push(changed && JSON.stringify(cells.map((c) => [c.id, c.cell_type, c.attachments ?? null])) === JSON.stringify([["h", "markdown", null], ["r", "raw", files], ["m", "markdown", pic]]) ? "kept" : e.isError ? e.text : cells);
    }
    // (a number JavaScript's JSON rounds, in attachments: written back as it was)
    const big = book.replace('"keep me"', '{"id": 9007199254740993, "x": 1e400}').replace('"AAAA"', '{"id": 9007199254740995}'), back = notebookFromText("att.ipynb", notebookText("att.ipynb", big).replace("# Old", "# New"), big);
    ok(back.includes("# New") && /"id": 9007199254740993,\s*"x": 1e400/.test(back) && back.includes('"id": 9007199254740995') && !back.includes("sagebrush-number") && !/"numbers"/.test(back), "(18b) …their numbers digit for digit, past 2^53 too", back);
    ok(kept.join() === "kept,kept,kept", "(18b) an edit or a whole write of a notebook keeps the attachments of its raw and Markdown cells", kept);
  }
  // (19) a whole write that drops one of two cells with the same code: the one kept keeps its own results, whichever it is
  {
    const md = (id, t) => ({ cell_type: "markdown", id, metadata: {}, source: [t] });
    const setup = { cell_type: "code", id: "setup", metadata: {}, execution_count: 1, outputs: [], source: ["it = iter([1, 2])"] };
    const book = JSON.stringify({ cells: [md("title", "# Old title"), setup, md("h1", "# First"), { ...cell("one", 1), execution_count: 2 }, md("h2", "# Second"), { ...cell("two", 2), execution_count: 3 }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
    const plain = notebookText("twins.ipynb", book), a1 = plain.indexOf("# First"), a2 = plain.indexOf("# Second"), noOut = (t) => t.replace(/<!-- sagebrush-output[^]*?-->\n*/g, "");
    const got19 = [];
    for (const [how, t] of [["first kept", plain.slice(0, a2)], ["second kept", plain.slice(0, a1) + plain.slice(a2)], ["first kept, no outputs written", noOut(plain.slice(0, a2))], ["second kept, no outputs written", noOut(plain.slice(0, a1) + plain.slice(a2))], ["second kept under the first's heading", (plain.slice(0, a1) + plain.slice(a2)).replace("# Second", "# First")]]) {
      writeFileSync(join(cwd, "twins.ipynb"), book);
      const r19 = await tools.call("read", { path: "twins.ipynb" }, sig), rev19 = /revision (sha256:[0-9a-f]+)/.exec(r19.text)?.[1];
      const w19 = await tools.call("write", { path: "twins.ipynb", content: t.replace("# Old title", "# New title"), expected_revision: rev19 }, sig);
      const c = w19.isError ? null : JSON.parse(readFileSync(join(cwd, "twins.ipynb"), "utf8")).cells.at(-1);
      got19.push([how, c ? `${c.id}:${c.execution_count}:${c.outputs[0]?.text.join("").trim()}:${c.metadata.tags}` : w19.text]);
    }
    ok(JSON.stringify(got19) === JSON.stringify([["first kept", "one:2:1:one"], ["second kept", "two:3:2:two"], ["first kept, no outputs written", "one:2:1:one"], ["second kept, no outputs written", "two:3:2:two"], ["second kept under the first's heading", "two:3:2:two"]]), "(19) a whole write that drops one of two cells with the same code and renames the title: the cell kept keeps its own id, tag, count and output (told by its outputs written after it, else by its heading)", got19);
  }
  // (17) a long output keeps its last lines
  const r17 = await tools.call("run", { command: 'seq 1 100000; echo "last line"; exit 3' }, sig);
  ok(/last line\n\[exit 3\]/.test(r17.text) && /characters cut/.test(r17.text) && r17.text.length < 10_000, "(17) a long output keeps its end: the last line and the exit code", r17.text.slice(-60));
  // (strict mode's boundary, pinned: "..", an absolute path, "~", a link out)
  const bnd = ["../x.txt", join(home, "elsewhere.txt"), "~/x.txt", "link-out/x.txt"].map((pth) => { try { pathFor(pth, cwd, true); return "allowed"; } catch (e) { return /strict mode/.test(e.message) ? "refused" : e.message; } });
  ok(bnd.every((x) => x === "refused"), "strict mode refuses each way out: \"..\", an absolute path, \"~\", a link", bnd);
  const txtOf = (p) => { try { pathFor(p, cwd, true); return ""; } catch (e) { return e.message; } };
  const refA = txtOf("../x.txt"), refB = txtOf(join(home, "elsewhere.txt")), refC = txtOf("~/x.txt"), refD = txtOf("link-out/x.txt"), refE = txtOf(".bashrc");
  ok([refA, refB, refC, refD, refE].every((t) => t.includes(realpathSync(cwd)) && t.includes('"Run commands"') && t.includes("Agent and model…")) && !refA.includes("../x.txt") && !refB.includes("elsewhere.txt") && !refD.includes("link-out") && refE.includes('"."'), "strict refusals say the folder's path, the switch and the menu, never the refused path", { refA: refA.slice(0, 90), refE: refE.slice(0, 90) });
  const H0 = join(home, "hostdir");
  mkdirSync(H0, { recursive: true }); writeFileSync(join(H0, "open-models.json"), "secret");
  const shared = openTools("c", { ...T(false), hostDir: H0 }), strictT = openTools("c", { ...T(true), hostDir: H0 });
  const hr1 = await shared.call("read", { path: join(H0, "open-models.json") }, sig);
  const dot = await strictT.call("write", { path: ".bashrc", content: "evil" }, sig);
  const dot2 = await strictT.call("write", { path: "proj/.git/hooks/pre-commit", content: "evil" }, sig);
  ok(hr1.isError && /host's own folder/.test(hr1.text) && dot.isError && dot2.isError && !existsSync(join(cwd, ".bashrc")), "the host's own folder is never reached by the FILE tools; strict mode refuses dotfiles (.bashrc, .git/hooks)", { hr1: hr1.text, dot: dot.text });
  ok(dot.text.includes(realpathSync(cwd)) && dot.text.includes('"Run commands"') && dot.text.includes("Agent and model…") && dot2.text.includes(realpathSync(cwd)), "strict refusals say the folder's path, the switch and the menu", { dot: dot.text.slice(0, 120) });
  const leak = await shared.call("run", { command: `base64 -w0 ${join(H0, "open-models.json")}` }, sig);
  ok(!leak.isError && Buffer.from(leak.text.split("\n")[0], "base64").toString() === "secret" && !(await strictT.call("run", { command: "true" }, sig)).text.includes("[exit"), "shared host: run CAN read the host's own folder (as the docs say: scrubbing isn't a boundary); strict mode has no run", leak.text.slice(0, 80));
  const runRef = await strictT.call("run", { command: "true" }, sig);
  ok(runRef.isError && runRef.text.includes('"Run commands"') && runRef.text.includes("Agent and model…") && /no commands/.test(runRef.text), "strict mode's run refusal says the switch and the menu", runRef.text.slice(0, 120));
}
});

// ================= a stand-in OpenAI-compatible server (OpenRouter's shape)
const seen = [];
let script = () => ({ text: "Hello!" }), gate = null;
const sse = (o) => {
  const chunks = [];
  const ch = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
  const calls = o.calls ?? (o.call ? [o.call] : null);
  if (calls) chunks.push(ch({ role: "assistant", tool_calls: calls.map((c, i) => ({ index: i, id: `call_${seen.length}_${i}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) }), ch({}, "tool_calls"));
  else { for (const t of o.pieces ?? (o.text ? [o.text] : [])) chunks.push(ch({ role: "assistant", content: t, ...(o.annotations ? { annotations: o.annotations } : {}) })); chunks.push(ch({}, o.finish ?? "stop")); }
  chunks.push(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, cost: o.cost ?? 0.001, ...(o.searches ? { server_tool_use_details: { web_search_requests: o.searches } } : {}) } })}\n\n`, "data: [DONE]\n\n");
  // (holds: what each piece waits for before it's sent)
  if (o.holds) return new Response(new ReadableStream({ async start(c) { try { for (const [i, x] of chunks.entries()) { await o.holds[i]; c.enqueue(new TextEncoder().encode(x)); } c.close(); } catch {} } }), { headers: { "content-type": "text/event-stream" } });
  return new Response(chunks.join(""), { headers: { "content-type": "text/event-stream" } });
};
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(req) {
    const u = new URL(req.url);
    if (req.method === "GET" && u.pathname === "/api/v1/key") return Response.json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5, expires_at: null } });
    const body = await req.json();
    seen.push({ auth: req.headers.get("authorization"), body });
    if (gate) await gate;
    const o = script(body, seen.length);
    if (o.status) return Response.json(o.error ?? { error: { message: "x" } }, { status: o.status, headers: o.headers ?? {} });
    return sse(o);
  },
});
const OR = `http://127.0.0.1:${server.port}/api/v1`;
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x.text ?? "").join("") : "");
const lastUser = (b) => textOf([...b.messages].reverse().find((m) => m.role === "user")?.content);

// ================= turns on the host
const work = join(home, "work");
const logs = [];
const events = (L) => L.after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean);
const finished = (L) => events(L).filter((e) => e.type === "turn_finished");
await part("turns on the host", async () => {
const H = startHost({ dir: join(home, "state"), name: "test host", work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: (s) => logs.push(s) });
ok(logs.some((l) => /\[open models\] strict by default[\s\S]*run is the person's per-model choice[\s\S]*can read this host's keys/.test(l)), "every start says the isolation plainly: strict by default, run a per-model choice that can read the keys");
const m = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "DeepSeek", key: KEY });
const newChat = (title, model = m.id) => { const c = H.chats.create("open", title); H.chats.set(c.id, { model }); return { id: c.id, L: H.chats.get(c.id) }; };

{
  script = (b, n) => (b.messages.some((x) => x.role === "tool") ? { text: "I wrote hello.txt." } : { call: { name: "write", args: { path: "hello.txt", content: "hi there" } } });
  const { id, L } = newChat("write");
  H.chats.send(id, { id: "m1", text: "write hello.txt" });
  ok(await until(() => finished(L).length === 1), "(a turn)");
  const ev = events(L);
  const req = seen.at(-1);
  ok(readFileSync(join(work, "hello.txt"), "utf8") === "hi there" && ev.some((e) => e.type === "tool_call_started" && e.name === "Wrote") && ev.some((e) => e.type === "text_delta" && /I wrote hello/.test(e.text)) && finished(L)[0].outcome === "completed", "a turn: the model's native tool call runs here, then its answer; the turn completes", ev.map((e) => e.type));
  ok(seen.every((s) => s.auth === `Bearer ${KEY}`) && req.body.provider?.data_collection === "deny" && req.body.usage?.include === true && req.body.tools.some((t) => t.type === "openrouter:web_search") && req.body.max_tool_calls === 5 && req.body.tools.some((t) => t.function?.name === "write") && !req.body.tools.some((t) => t.function?.name === "run") && m.run === false && m.warnings.length === 0 && m.readChats === false && m.ghReads === false, "the requests: the key in the Authorization header only; prompts not collected (data_collection deny) by default; web search offered (at most 5); our tools as native tools; a new model is strict (no run)", req.body.tools?.map((t) => t.type === "function" ? t.function.name : t.type));
  const files = []; const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); if (f.isDirectory()) walk(p); else if (!p.endsWith("open-models.json")) files.push(p); } };
  walk(join(home, "state")); walk(work);
  ok(files.length > 3 && files.every((f) => !readFileSync(f, "utf8").includes(KEY)), "the key is nowhere on disk but the model store: not in a conversation's log, its session, or anything else", files.length);
  ok(existsSync(join(home, "state", "chats", id, "agent", "openmodel-session.json")) && (statSync(join(home, "state", "chats", id, "agent", "openmodel-session.json")).mode & 0o777) === 0o600, "the model's session is kept in its conversation's folder (0600)");
  // (the next turn has the session: the tool call and its result too)
  script = (b) => ({ text: "Yes, I remember." });
  H.chats.send(id, { id: "m2", text: "did you write it?" });
  ok(await until(() => finished(L).length === 2), "(a second turn)");
  ok(seen.at(-1).body.messages.some((x) => x.role === "tool") && seen.at(-1).body.messages.some((x) => x.role === "assistant" && x.tool_calls?.[0]?.function?.name === "write"), "the next turn of the same model gets its session: its tool calls and results");
  // (a switch to another model: a handover, never the other model's tool calls)
  const m2 = H.models.add({ provider: "openrouter", model: "qwen/qwen3.5-9b", name: "Qwen", key: KEY });
  H.chats.set(id, { model: m2.id });
  H.chats.send(id, { id: "m3", text: "and now?" });
  ok(await until(() => finished(L).length === 3), "(a turn after a switch)");
  const sw = seen.at(-1).body.messages;
  ok(!sw.some((x) => x.role === "tool" || x.tool_calls) && /Earlier in this conversation \(another model\)[\s\S]*Files created or changed in this conversation: hello\.txt[\s\S]*and now\?/.test(lastUser(seen.at(-1).body)), "another model gets a handover (the messages, the answers, the files made), never the tool calls", lastUser(seen.at(-1).body).slice(0, 300));
}
{
  // (run, per model: off by default; on, offered and working in the host's working folder; off again, gone)
  script = (b) => (b.messages.at(-1)?.role === "tool" ? { text: "ran it" } : { call: { name: "run", args: { command: "echo ran > ran.txt" } } });
  const { id, L } = newChat("run-default");
  H.chats.send(id, { id: "ru1", text: "run something" });
  ok(await until(() => finished(L).length === 1), "(a turn asking a strict model to run)");
  ok(!seen.at(-1).body.tools.some((t) => t.function?.name === "run") && !existsSync(join(work, "ran.txt")) && events(L).some((e) => e.type === "tool_call_finished" && e.status === "error"), "the default is strict: run isn't offered, and a run call is refused");
  const on = H.models.set(m.id, { run: true });
  H.chats.send(id, { id: "ru2", text: "run it now" });
  ok(await until(() => finished(L).length === 2), "(a turn with run on)");
  ok(on.warnings[0] === RUN_WARNING && seen.at(-1).body.tools.some((t) => t.function?.name === "run") && readFileSync(join(work, "ran.txt"), "utf8").trim() === "ran", "run turned on for the model: offered, and it runs (in the host's working folder)");
  H.models.set(m.id, { run: false });
  H.chats.send(id, { id: "ru3", text: "and again" });
  ok(await until(() => finished(L).length === 3), "(a turn with run off again)");
  ok(!seen.at(-1).body.tools.some((t) => t.function?.name === "run"), "run turned back off: not offered any more");
}
{
  // (chat and GitHub reads are opt-in, independent of access to notes)
  const called = [];
  H.tools.register({ name: "chat_peek", description: "read another conversation", inputSchema: { type: "object", properties: { chat: { type: "string" } } }, uses: ["chats"], handler: (c, a) => { called.push("chat_peek"); return "other chat's text"; } });
  H.tools.register({ name: "gh_peek", description: "read a PR", inputSchema: { type: "object", properties: { pr: { type: "integer" } } }, uses: ["gh"], handler: () => { called.push("gh_peek"); return "PR text"; } });
  H.tools.register({ name: "odd_peek", description: "reaches something unnamed", inputSchema: { type: "object", properties: {} }, uses: ["satellite"], handler: () => { called.push("odd_peek"); return "x"; } });
  H.tools.register({ name: "untagged_peek", description: "says nothing of its reach", inputSchema: { type: "object", properties: {} }, handler: () => { called.push("untagged_peek"); return "x"; } });
  H.tools.register({ name: "local_note", description: "reaches nothing beyond the conversation", inputSchema: { type: "object", properties: {} }, uses: [], handler: () => "noted" });
  const offered = (b) => b.tools.filter((t) => t.type === "function").map((t) => t.function.name);
  script = (b) => (b.messages.at(-1)?.role === "tool" ? { text: "done" } : { call: { name: "chat_peek", args: { chat: "x" } } });
  const { id, L } = newChat("reach");
  H.chats.send(id, { id: "re1", text: "peek" });
  ok(await until(() => finished(L).length === 1), "(a strict model asking for another chat)");
  const o1 = offered(seen.at(-1).body);
  ok(o1.includes("ask_person") && o1.includes("local_note") && !o1.includes("untagged_peek") && !o1.includes("chat_peek") && !o1.includes("gh_peek") && !o1.includes("odd_peek") && !called.length && events(L).some((e) => e.type === "tool_call_finished" && e.status === "error"), "a model with chat and GitHub reads off: ask_person is available; a chats or gh tool isn't offered, and a direct call to one is refused", o1);
  const elsewhere = newChat("someone else's"); elsewhere.L.append("chat.message", { id: "e1", author: "person", text: "the numbat plan" });
  const far = `message:${elsewhere.id}/e1`, seek = () => H.tools.call(id, "find_message", { link: far });
  const no = await seek(), mine = await H.tools.call(id, "find_message", { link: `message:${id}/re1` });
  ok(o1.includes("find_message") && !mine.isError && mine.text.includes("> peek") && no.isError && !no.text.includes("numbat"), "…find_message, for its own chat: a link to another chat's message is refused, and shows none of it", { mine, no });
  const on = H.models.set(m.id, { readChats: true });
  H.chats.send(id, { id: "re2", text: "peek now" });
  ok(await until(() => finished(L).length === 2), "(readChats on)");
  const o2 = offered(seen.at(-1).body);
  ok(on.readChats === true && on.warnings.includes(CHATS_WARNING) && o2.includes("chat_peek") && !o2.includes("gh_peek") && called.includes("chat_peek"), "readChats on: the chats tools offered and run (its warning in the model's settings); gh still not", o2);
  ok((await seek()).text.includes("> the numbat plan"), "…find_message reads another chat's message then");
  const on2 = H.models.set(m.id, { ghReads: true, run: true });
  H.chats.send(id, { id: "re3", text: "and gh" });
  ok(await until(() => finished(L).length === 3), "(every switch on)");
  const o3 = offered(seen.at(-1).body);
  ok(on2.warnings.includes(GH_WARNING) && on2.warnings.length === 3 && o3.includes("gh_peek") && !o3.includes("odd_peek") && !o3.includes("untagged_peek"), "ghReads on: the gh tools offered; a tool with an unknown reach, or none said (no uses), is never offered, whatever is on", o3);
  ok(H.tools.names().includes("untagged_peek") && H.tools.list().some((t) => t.name === "untagged_peek"), "(Claude Code and Codex still get every tool: the MCP list is unchanged)");
  // (their bookmarks and history: a switch of its own, whatever else is on)
  const on3 = H.models.set(m.id, { readMarks: true, readChats: false, ghReads: false, run: false });
  H.chats.send(id, { id: "re4", text: "what did I bookmark?" });
  ok(await until(() => finished(L).length === 4), "(readMarks on, the others off)");
  const o4 = offered(seen.at(-1).body);
  ok(on2.readMarks === false && ![o1, o2, o3].some((o) => o.includes("find_bookmark")) && on3.readMarks === true && on3.warnings.join() === MARKS_WARNING && o4.includes("find_bookmark") && !o4.includes("chat_peek"), "find_bookmark: only with readMarks on, off at first, with its warning", { o4, w: on3.warnings });
  H.models.set(m.id, { readMarks: false });
}
{
  // Notes and the board are independent of chat history, GitHub, commands and direct messages.
  const dir = join(home, "notes-store"); mkdirSync(dir);
  const store = new ModelStore(dir);
  const old = store.add({ provider: "openrouter", model: "a/b", key: KEY, readChats: true });
  const collects = store.add({ provider: "openrouter", model: "a/c", key: KEY, allowCollection: true });
  const endpoint = store.add({ provider: "endpoint", model: "local", base: OR });
  const loaded = new ModelStore(dir).list();
  ok(loaded[0].useNotes === true && loaded[0].readChats && !loaded[0].ghReads, "an existing model with collection denied gets notes and keeps its switches");
  ok(collects.useNotes === false && loaded[1].useNotes === false, "collection allowed defaults notes off");
  ok(endpoint.useNotes === false && loaded[2].useNotes === false, "own endpoint defaults notes off");
  store.set(old.id, { useNotes: false }); store.set(endpoint.id, { useNotes: true });
  const saved = new ModelStore(dir);
  ok(saved.add({ provider: "openrouter", model: "a/b" }).useNotes === false && saved.list().find((x) => x.id === endpoint.id).useNotes === true, "both explicit choices persist through reload and re-adding");
  ok(store.set(collects.id, { allowCollection: false }).useNotes === true && store.set(collects.id, { allowCollection: true }).useNotes === false, "an unset choice follows the provider's collection setting");
  const turn = async (model) => {
    const { id, L } = newChat("notes", model);
    H.chats.send(id, { id: "notes", text: "where is the platypus handbook?" });
    await until(() => finished(L).length === 1);
    const body = seen.at(-1).body;
    return { names: body.tools.map((t) => t.function?.name), text: JSON.stringify(body.messages), sensors: (await H.tools.call(id, "sensors", {})).text };
  };
  const note = H.memory.write({ kind: "fact", description: "The platypus handbook lives upstairs" }, { by: "person" }).note.id;
  const group = ["memory_index", "memory_read", "memory_search", "memory_write", "memory_brief", "memory_archive", "board_read", "board_search", "board_post", "board_reply", "board_claim", "board_done"];
  script = (b) => b.messages.some((x) => x.role === "tool") ? { text: "done" } : { calls: [
    { name: "memory_write", args: { kind: "fact", description: "The attic has a reading room" } },
    { name: "board_post", args: { title: "Reading room", text: "The room is ready" } },
  ] };
  const on = await turn(m.id);
  script = () => ({ text: "ok" });
  ok(on.text.includes("Kept as") && on.text.includes("Posted as"), "the model writes a note and posts on the board through its own tools");
  ok(group.every((n) => on.names.includes(n)) && on.text.includes(note) && !["list_agents", "send_message", "notify_agent"].some((n) => on.names.includes(n)), "notes and board without GitHub or direct messaging", on.names);
  ok(/The person has agreed to your writing on the message board \(board_post\): that is what this tool is for/.test(on.text), "…and that it may post there without asking first: it says no more than that");
  ok(!on.sensors.includes("sensor_propose"), "empty sensors list names no unavailable tool", on.sensors);
  H.models.set(m.id, { useNotes: false, readChats: true, ghReads: true });
  const off = await turn(m.id);
  ok(!group.some((n) => off.names.includes(n)) && !off.text.includes(note) && !/memory_read|\bboard_read|has agreed to your writing/.test(off.text), "notes off excludes archival, automatic notes and tool instructions even with chat and GitHub reads", off.names);
  H.models.set(m.id, { useNotes: true, readChats: false, ghReads: false });
}
{
  // (what an open model reads goes to its provider: no private note, by itself or through the tools; and it's told only
  //  of the memory tools it has)
  const priv = H.memory.write({ kind: "decision", description: "The wombat gateway is internal", body: "w ".repeat(4500), private: true }, { by: "person" }).note.id;
  const free = H.memory.write({ kind: "fact", description: "The wombat gateway has a manual" }, { by: "person" }).note.id;
  const said = H.memory.write({ kind: "decision", description: "The wombat gateway stays closed on Sundays", checks: [{ kind: "file-exists", path: "/off-limits/rollout-plan.txt" }, { kind: "gh-pr", repo: "acme/quiet", number: 7 }] }, { by: "person" }).note.id;
  const brief = H.memory.write({ kind: "brief", name: "wombat", description: "wombat care", body: "secret-care", private: true }, { by: "person" }).note.id;
  H.memory.change(brief, { approve: true }, { by: "person" });
  script = () => ({ text: "ok" });
  const c = H.chats.create("claude", "was Claude's"), L = H.chats.get(c.id), use = async (n, a) => (await H.tools.call(c.id, n, a)).text;
  const all = async () => [await use("memory_search", { query: "wombat" }), await use("memory_index", {}), await use("memory_index", { kind: "decision" }), await use("memory_index", { kind: "brief" }), await use("memory_read", { id: priv }), await use("memory_brief", { name: "wombat" })];
  const asClaude = await all(), checked = await use("memory_read", { id: said });
  H.chats.send(c.id, { id: "w1", text: "where is the wombat gateway?" });
  ok(await until(() => finished(L).length === 1), "(a turn of Claude Code's)");
  H.chats.set(c.id, { agent: "open", model: m.id });
  H.chats.send(c.id, { id: "w2", text: "where is the wombat gateway?" });
  ok(await until(() => finished(L).length === 2), "(the conversation given to an open model)");
  const body = JSON.stringify(seen.at(-1).body), asOpen = await all();
  ok(asClaude.join().includes(priv) && asClaude[5].includes("secret-care") && events(L).some((e) => e.type === "text_delta" && e.text.includes(priv)), "(Claude Code has the private notes)", asClaude);
  ok([free, said].every((n) => lastUser(seen.at(-1).body).includes(n)) && !body.includes("gateway is internal"), "a conversation switched to an open model: the matching notes come again (the person's decisions too, which it has nowhere else), without the private ones", lastUser(seen.at(-1).body));
  ok(asOpen[1].includes(said) && !asOpen[1].includes(priv), "memory_index includes public decisions the open model never received as standing notes", asOpen[1]);
  ok(asOpen[0].includes(free) && !/gateway is internal|wombat care|secret-care/.test(asOpen.join()) && !asOpen[1].includes(priv), "…nor do its memory tools give them", asOpen);
  ok(/rollout-plan/.test(checked) && /acme\/quiet/.test(checked) && !/rollout-plan|acme\/quiet/.test(body + await use("memory_read", { id: said })), "…nor what a note's checks found, of a file or a PR it may not read", checked);
  const back = [await use("find_message", { words: "wombat", max: 20 }), await use("find_message", { max: 20 }), await use("find_message", { link: `message:${c.id}/w1` })];
  ok(back[0].includes(`message:${c.id}/w2`) && !back.join().includes(priv) && !back.join().includes(`${c.id}/w1,`) && !/where is/.test(back[2]), "…nor does it find what was said in the chat while it was Claude Code's", back);
  const wrote = [];
  for (const path of ["~/no-such.txt", "/etc/no-such"]) wrote.push(await use("memory_write", { kind: "fact", description: `a file ${path}`, checks: [{ kind: "file-exists", path }] }));
  ok(!/test-host:|There's no file now/.test(wrote.join()), "…nor of this computer's folders, when a note it writes has a file's check", wrote);
  const sys = textOf(seen.at(-1).body.messages[0].content);
  const has = seen.at(-1).body.tools.map((t) => t.function?.name), named = (sys + lastUser(seen.at(-1).body)).match(/\b(memory|ask|withdraw|chat|list|send|sensor)_[a-z]+/g) ?? [];
  ok(named.includes("ask_person") && named.every((n) => has.includes(n)), "…and it's told of no tool it isn't offered", [named, has]);
}
{
  // (gpt-oss: a tool call written as its whole reply)
  script = (b) => (b.messages.some((x) => x.role === "user" && textOf(x.content).startsWith(TEXT_CALL_NUDGE)) ? { text: "Done: made t.txt." } : { text: '{"name": "write", "arguments": {"path": "t.txt", "content": "from text"}}' });
  const { id, L } = newChat("textcall");
  H.chats.send(id, { id: "t1", text: "make t.txt" });
  ok(await until(() => finished(L).length === 1), "(a turn whose model writes its call as text)");
  ok(readFileSync(join(work, "t.txt"), "utf8") === "from text" && events(L).some((e) => e.type === "text_delta" && /Done: made/.test(e.text)) && events(L).some((e) => e.type === "message_revised" && e.revision === 2), "a tool call written as text is run for it, its text taken back, and the model asked to go on");
}
{
  // (web search: the searches and their pages shown as a step; turned off, not offered)
  script = () => ({ text: "Python 3.15.3 is the latest.", searches: 2, annotations: [{ type: "url_citation", url_citation: { url: "https://www.python.org/downloads/", title: "Python downloads" } }] });
  const { id, L } = newChat("web");
  H.chats.send(id, { id: "w1", text: "latest python?" });
  ok(await until(() => finished(L).length === 1), "(a turn with web search)");
  const st = events(L).find((e) => e.type === "tool_call_started" && e.tool === "web_search"), fin = events(L).find((e) => e.type === "tool_call_finished" && e.call === st?.call);
  ok(st?.name === "Searched the web" && /2 searches/.test(st.summary) && /python\.org/.test(fin?.body ?? "") && fin?.cost_usd === 0.001, "web search: a 'Searched the web' step with its pages and cost", { st, fin });
  const used = events(L).findLast((e) => e.type === "turn_usage");
  ok(used?.models?.[0]?.cost_usd === 0.001, "the turn's own cost: what OpenRouter says it charged, though it doesn't say whose key it was", used);
  H.models.set(m.id, { web: false });
  H.chats.send(id, { id: "w2", text: "again" });
  ok(await until(() => finished(L).length === 2), "(a turn with web search off)");
  ok(!seen.at(-1).body.tools.some((t) => t.type === "openrouter:web_search") && seen.at(-1).body.max_tool_calls === undefined, "web search off: not offered");
  H.models.set(m.id, { web: true });
}
{
  // (errors in the person's words)
  const free = H.models.add({ provider: "openrouter", model: "prime/intellect-4:free", name: "INTELLECT-4", key: KEY });
  let tries = 0;
  script = (b) => (b.model.endsWith(":free") && ++tries <= 2 ? { status: 429, error: { error: { message: "Rate limit exceeded: free-models-per-min" } } } : { text: "ok after waiting" });
  const a = newChat("free", free.id);
  H.chats.send(a.id, { id: "f1", text: "hi" });
  ok(await until(() => finished(a.L).length === 1), "(a free model, rate-limited twice)");
  ok(finished(a.L)[0].outcome === "completed" && tries === 3, "a free model's rate limit is waited out briefly, then the turn goes on", tries);
  script = (b) => (b.model.endsWith(":free") ? { status: 429, error: { error: { message: "Rate limit exceeded" } } } : { text: "x" });
  H.chats.send(a.id, { id: "f2", text: "hi again" });
  ok(await until(() => finished(a.L).length === 2, 30_000), "(a free model rate-limited for good)");
  const fe = events(a.L).filter((e) => e.type === "turn_error").at(-1);
  ok(fe?.code === "free_rate_limited" && /free version of INTELLECT-4 is rate-limited/.test(fe.message), "…past the short wait: said plainly, with its own code", fe);
  script = () => ({ status: 402, error: { error: { code: 402, message: "Key limit exceeded", metadata: { limit_source: "openrouter_key_limit" } } } });
  const b = newChat("credit");
  const n0 = seen.length;
  H.chats.send(b.id, { id: "k1", text: "hi" });
  ok(await until(() => finished(b.L).length === 1), "(a key at its limit)");
  const ce = events(b.L).find((e) => e.type === "turn_error");
  ok(ce?.code === "credit_limit" && /credit limit is used up/.test(ce.message) && seen.length - n0 === 1, "a key's credit limit: said in words, code credit_limit, never retried", ce);
  script = () => ({ status: 404, error: { error: { message: "No endpoints found matching your data policy (Paid model training)." } } });
  const c = newChat("policy");
  H.chats.send(c.id, { id: "p1", text: "hi" });
  ok(await until(() => finished(c.L).length === 1), "(no provider under the data policy)");
  ok(events(c.L).find((e) => e.type === "turn_error")?.code === "no_provider", "no provider under the data policy: said, code no_provider");
  script = () => ({ status: 500, error: { error: { message: `upstream echoed ${KEY}` } } });
  const d = newChat("echo");
  H.chats.send(d.id, { id: "e1", text: "hi" });
  ok(await until(() => finished(d.L).length === 1, 15_000), "(a provider failing, its error quoting the key)");
  const de = events(d.L).find((e) => e.type === "turn_error");
  ok(de && !de.message.includes(KEY) && /\[key\]/.test(de.message) && /Tried 5 times/.test(de.message), "a passing failure is tried again (4 more times), then said; a key in a provider's error is scrubbed", de);
}
{
  // (what comes during a turn's last step begins its next run: beside another agent's words, the person's say whose they are)
  const was = H.chats.openModels.o.maxSteps, { id, L } = newChat("after the last step"), n0 = seen.length, other = H.chats.create("claude", "other").id;
  let release; gate = new Promise((r) => (release = r)); H.chats.openModels.o.maxSteps = 1; script = () => ({ text: "done" });
  H.chats.send(id, { id: "w1", text: "begin" });
  await until(() => seen.length > n0);
  H.chats.send(id, { id: "w2", text: "news of the build", from: "docs", fromConversation: other }); H.chats.send(id, { id: "w3", text: "stop after this", steer: true });
  gate = null; release();
  await until(() => finished(L).length === 1); H.chats.openModels.o.maxSteps = was;
  const l = JSON.stringify(seen.at(-1)?.body?.messages ?? seen.at(-1)), at = l.indexOf("stop after this"), mark = JSON.stringify(STEER_PREFIX).slice(1, -1);
  ok(l.includes("news of the build") && at > 0 && l.slice(0, at).endsWith(mark), "the person's words after a turn's last step, beside another agent's: said to be the person's", l.slice(-900));
}
{
  // The previous turn has answered but its session is still closing. Hold that last step.
  let release, finish;
  gate = new Promise((r) => (release = r));
  script = () => ({ text: "done" });
  const { id, L } = newChat("queued handover");
  H.chats.send(id, { id: "before", text: "first" });
  H.chats.send(id, { id: "waiting", text: "second" });
  H.chats.openModels.last.set(id, new Promise((r) => (finish = r)));
  gate = null; release();
  await until(() => finished(L).length === 1 && H.chats.isRunning(id));
  const receipts = () => L.after(0, 1e9).filter((e) => e.method === "chat.receipt" && e.params.id === "waiting");
  const before = receipts().map((e) => e.params.state);
  finish();
  await until(() => finished(L).length === 2);
  const start = L.after(0, 1e9).find((e) => e.params.event?.type === "turn_started" && e.params.messages?.includes("waiting"));
  ok(before.join() === "queued" && receipts().at(-1)?.params.state === "started" && receipts().at(-1).seq > start?.seq,
    "until the open model begins its next turn a restart still sees the queued message", before);
}
{
  const { id, L } = newChat("stop during handover");
  let finish;
  H.chats.openModels.last.set(id, new Promise((r) => (finish = r)));
  H.chats.send(id, { id: "first", text: "first" });
  H.chats.send(id, { id: "next", text: "second" });
  let next;
  H.chats.openModels.last.set(id, new Promise((r) => (next = r)));
  finish();
  await until(() => finished(L).length === 1 && H.chats.isRunning(id));
  H.chats.interrupt(id);
  next();
  await until(() => !H.chats.isRunning(id));
  ok(L.after(0, 1e9).some((e) => e.method === "chat.receipt" && e.params.id === "next" && e.params.state === "dropped"),
    "Stop before the queued open-model turn begins says its message was dropped");
}
{
  // (interrupt, a turn waiting behind another, stopAll)
  let release; gate = new Promise((r) => (release = r));
  script = () => ({ text: "late" });
  const { id, L } = newChat("interrupt");
  H.chats.send(id, { id: "i1", text: "slow" });
  ok(await until(() => events(L).some((e) => e.type === "turn_started")), "(a slow turn)");
  H.chats.interrupt(id);
  ok(await until(() => finished(L).length === 1) && finished(L)[0].outcome === "interrupted", "an interrupt ends the turn at once, interrupted");
  gate = null; release();
  script = () => ({ text: "second answer" });
  H.chats.send(id, { id: "i2", text: "again" });
  ok(await until(() => finished(L).length === 2) && finished(L)[1].outcome === "completed" && events(L).some((e) => e.type === "text_delta" && e.text === "second answer") && !events(L).some((e) => e.type === "text_delta" && e.text === "late"), "the next turn runs, and the interrupted turn's late reply is never delivered");
  ok(finished(L)[0].ended?.by === "person" && /\[From this host, not the person's words: the person stopped your last turn\./.test(lastUser(seen.at(-1).body)), "…and is told, first, that the person stopped the one before", lastUser(seen.at(-1).body));
}
{
  // (the same call again and again: the run ends, saying why)
  script = (b) => ({ call: { name: "ls", args: { path: "." } } });
  const { id, L } = newChat("repeat");
  H.chats.send(id, { id: "r1", text: "loop" });
  ok(await until(() => finished(L).length === 1, 20_000), "(a model repeating one call)");
  ok(finished(L)[0].outcome === "completed" && events(L).some((e) => e.type === "text_delta" && /I stopped: the same ls call 5 times in a row/.test(e.text)) && events(L).filter((e) => e.type === "tool_call_finished" && e.status === "ok").length === REPEAT_STOP - 1, "the same call REPEAT_STOP times in a row ends the run, saying so (never a silent spin)", events(L).filter((e) => e.type === "text_delta").map((e) => e.text));
}
{
  // (a :batch model can't be a chat's, even one kept from before)
  const { id, L } = newChat("gone", "om00000000");
  H.chats.send(id, { id: "g1", text: "hi" });
  ok(await until(() => finished(L).length === 1) && /isn't on this host any more/.test(events(L).find((e) => e.type === "turn_error")?.message ?? ""), "a conversation whose open model was removed says so");
}

{
  // (a key split across two streamed pieces is still scrubbed)
  script = () => ({ pieces: [`here it is: ${KEY.slice(0, 30)}`, `${KEY.slice(30)} and done`] });
  const { id, L } = newChat("split");
  H.chats.send(id, { id: "s1", text: "say it" });
  ok(await until(() => finished(L).length === 1), "(a reply quoting the key in two pieces)");
  const said = events(L).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
  ok(!said.includes(KEY) && !said.includes(KEY.slice(30)) && /here it is: \[key\] and done/.test(said), "a key split across streamed pieces is scrubbed whole", said);
}
{
  // (removing a conversation while its turn runs: nothing of it comes back)
  let release; gate = new Promise((r) => (release = r));
  script = () => ({ text: "late" });
  const { id, L } = newChat("remove");
  H.chats.send(id, { id: "d1", text: "slow" });
  ok(await until(() => events(L).some((e) => e.type === "turn_started")), "(a slow turn)");
  H.chats.remove(id);
  gate = null; release();
  await new Promise((r) => setTimeout(r, 500));
  const leftover = existsSync(join(home, "state", "chats", id)) ? execSync(`find ${join(home, "state", "chats", id)}`).toString() : "";
  ok(!leftover, "a conversation removed while its turn runs: its folder isn't made again (its session not kept)", leftover);
}
{
  // (a free model's Retry-After of a millisecond: still at least a pause between tries, and only so many)
  const free2 = H.models.add({ provider: "openrouter", model: "x/flood:free", name: "Flood", key: KEY });
  const n0 = seen.length;
  script = (b) => (b.model === "x/flood:free" ? { status: 429, headers: { "retry-after": "0.001" }, error: { error: { message: "Rate limit exceeded" } } } : { text: "x" });
  const { id, L } = newChat("flood", free2.id);
  H.chats.send(id, { id: "fl1", text: "hi" });
  ok(await until(() => finished(L).length === 1, 30_000), "(a free model flooding Retry-After)");
  ok(seen.length - n0 <= 9, "a free model's rate limit: at most 8 waits, whatever Retry-After says", seen.length - n0);
  // (a 400 whose words merely contain "rate" isn't tried again)
  const n1 = seen.length;
  script = () => ({ status: 400, error: { error: { message: "Failed to generate a response" } } });
  const g = newChat("gen");
  H.chats.send(g.id, { id: "g1", text: "hi" });
  ok(await until(() => finished(g.L).length === 1) && seen.length - n1 === 1, "a 400 that only contains \"rate\" in a word isn't retried", seen.length - n1);
}
{
  // (a tool call written as text: run before the model goes on, its result told to it)
  script = (b) => (b.messages.some((x) => x.role === "user" && textOf(x.content).startsWith(TEXT_CALL_NUDGE)) ? { text: "ok" } : { text: '{"name": "read", "arguments": {"path": "hello.txt"}}' });
  const { id, L } = newChat("textread");
  H.chats.send(id, { id: "tr1", text: "read it" });
  ok(await until(() => finished(L).length === 1), "(a read written as text)");
  const nudge = seen.at(-1).body.messages.map((x) => textOf(x.content)).find((t) => t.startsWith(TEXT_CALL_NUDGE)) ?? "";
  ok(/Its result:[\s\S]*hi there/.test(nudge), "a tool call written as text is run before the model goes on, and its result is told to it", nudge.slice(0, 300));
}

{
  // ================= review round 1: a row for each item
  const allText = (L) => events(L).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
  // (1) a refused "reasoning" isn't retried by the prompt's words
  let n0 = seen.length;
  script = () => ({ status: 400, error: { error: { message: "Reasoning not supported" } } });
  let c = newChat("c1");
  H.chats.send(c.id, { id: "x1", text: "reasoning" });
  ok(await until(() => finished(c.L).length === 1) && seen.length - n0 === 1, "(1) a 400 about reasoning, with no reasoning setting in the request: one request, never retried by the prompt's words", seen.length - n0);
  // (2) a key in a reply: not in the kept session, not in a switch's handover
  script = () => ({ text: `here: ${KEY}` });
  c = newChat("c2");
  H.chats.send(c.id, { id: "x2", text: "say it" });
  ok(await until(() => finished(c.L).length === 1), "(2a)");
  const sessFile = join(home, "state", "chats", c.id, "agent", "openmodel-session.json");
  const mB = H.models.add({ provider: "openrouter", model: "other/model-b", name: "B", key: KEY });
  H.chats.set(c.id, { model: mB.id });
  script = () => ({ text: "ok" });
  H.chats.send(c.id, { id: "x2b", text: "next" });
  ok(await until(() => finished(c.L).length === 2), "(2b)");
  ok(!readFileSync(sessFile, "utf8").includes(KEY) && !JSON.stringify(seen.at(-1).body).includes(KEY), "(2) a key in a reply is scrubbed from the kept session too, so a switch's handover never carries it");
  // (2c) cleared: the model's next request has nothing of before
  await H.chats.clear(c.id);
  const gone = !existsSync(sessFile);
  H.chats.send(c.id, { id: "x2c", text: "who are you" });
  ok(await until(() => finished(c.L).length === 3), "(2c)");
  ok(gone && !/say it|next/.test(JSON.stringify(seen.at(-1).body.messages.filter((m) => m.role !== "system"))) && JSON.stringify(seen.at(-1).body.messages).includes("who are you"), "(2c) cleared: its kept session is gone, and the model gets the new message alone", seen.at(-1).body.messages.map((m) => m.role));
  // (3) a steer accepted near the step cap reaches the model
  // (4) a steer's continuation doesn't get a fresh web search allowance
  let release; gate = new Promise((r) => (release = r));
  script = (b) => ({ text: "first answer", searches: 5 });
  c = newChat("c4");
  H.chats.send(c.id, { id: "x4", text: "search a lot" });
  ok(await until(() => seen.length > 0 && events(c.L).some((e) => e.type === "turn_started")), "(4a)");
  await new Promise((r) => setTimeout(r, 100));
  const st4 = H.chats.send(c.id, { id: "x4s", text: "Use centimeters.", steer: true });
  gate = null; release();
  ok(await until(() => finished(c.L).length === 1), "(4b)");
  const after4 = seen.at(-1).body;
  ok(st4 === "delivered" && textOf(after4.messages.at(-1)?.content).includes("Use centimeters.") && !after4.tools.some((t) => t.type === "openrouter:web_search"), "(3)(4) a steer delivered as the turn ends reaches the model, and the turn's 5 searches aren't offered again", { st4, tools: after4.tools?.map((t) => t.type) });
  // (an answer sent while the model is mid-reply: the rest of that reply isn't the model reading it. Stopped then, the
  //  question is open again and the dismissal still to tell; left to go on, the model has both)
  for (const stop of [true, false]) {
    let more; const second = new Promise((r) => (more = r)), n1 = seen.length;
    script = () => (seen.length === n1 + 1 ? { pieces: ["a".repeat(400), "b".repeat(400)], holds: stop ? [null, second, new Promise(() => {})] : [null, second] } : { text: "thanks" });
    c = newChat(`mid${stop}`);
    H.chats.send(c.id, { id: "g1", text: "write a lot" });
    ok(await until(() => events(c.L).some((e) => e.type === "text_delta")), "the model is writing");
    H.chats.ask(c.id, [{ text: "One?" }, { text: "Two?" }]);
    H.chats.dismiss(c.id, "q2");
    const got = H.chats.answer(c.id, "q1", { id: "g2", text: "yes" }), n2 = events(c.L).filter((e) => e.type === "text_delta").length;
    more();
    ok(got === "delivered" && await until(() => events(c.L).filter((e) => e.type === "text_delta").length > n2), "an answer into that turn, and more of the same reply after it", got);
    if (stop) H.chats.interrupt(c.id);
    await until(() => finished(c.L).length === 1);
    const open = H.chats.openQuestions(c.id).map((q) => q.id).join(), tell = H.chats.questions.get(c.id).toTell([]).length;
    if (stop) ok(open === "q1" && tell === 1 && !seen.slice(n1).some((q) => JSON.stringify(q.body).includes("answer to your question")), "stopped before the model was sent it: the question is open again, the dismissal still to tell", [open, tell]);
    else ok(open === "" && tell === 0 && /answer to your question q1[^]*closed your question q2/.test(lastUser(seen.at(-1).body)) && c.L.after(0, 1e9).some((e) => e.method === "chat.receipt" && e.params.id === "g2" && e.params.state === "read"), "gone on: the model was sent both, and a receipt says it read them", [open, tell]);
  }
  // (…and a reply the guard stops, the same call failing three times: the turn goes on with the answer)
  {
    const n1 = seen.length; let more; const first = new Promise((r) => (more = r));
    const bad = { name: "read", args: { path: "no-such.txt" } };
    script = () => (seen.length === n1 + 1 ? { calls: [bad, bad, bad], holds: [first] } : { text: "thanks" });
    c = newChat("stuck");
    H.chats.send(c.id, { id: "g1", text: "read it" });
    await until(() => seen.length === n1 + 1);
    H.chats.ask(c.id, [{ text: "One?" }]);
    const got = H.chats.answer(c.id, "q1", { id: "g2", text: "yes" });
    more();
    ok(got === "delivered" && await until(() => finished(c.L).length === 1) && lastUser(seen.at(-1).body).includes("answer to your question q1") && H.chats.openQuestions(c.id).length === 0, "an answer into a turn the guard then stops: the model is sent it", { got, n: seen.length - n1 });
  }
  // (…and stopped after the model was sent it, before a word of its reply: it isn't known to have read it either)
  {
    const n1 = seen.length; let more; const second = new Promise((r) => (more = r));
    script = () => (seen.length === n1 + 1 ? { pieces: ["a".repeat(400), "b".repeat(400)], holds: [null, second] } : { text: "thanks", holds: [new Promise(() => {})] });
    c = newChat("sent");
    H.chats.send(c.id, { id: "g1", text: "write a lot" });
    await until(() => events(c.L).some((e) => e.type === "text_delta"));
    H.chats.ask(c.id, [{ text: "One?" }]);
    H.chats.answer(c.id, "q1", { id: "g2", text: "yes" });
    more();
    ok(await until(() => seen.length === n1 + 2) && H.chats.openQuestions(c.id).length === 0, "the model is sent the answer with its next request");
    await new Promise((r) => setTimeout(r, 50));
    H.chats.interrupt(c.id);
    await until(() => finished(c.L).length === 1);
    ok(H.chats.openQuestions(c.id).length === 1, "stopped before it replied: the question is open again");
  }
  // (…and another agent's message as the model gives an empty reply, one that's cut off at its length, or writes a tool call as text: with its next request)
  for (const [what, first, nudge] of [["an empty reply", { text: "" }, "Your last reply was empty"], ["a reply cut off at its length", { text: "The proof co", finish: "length" }, "Your last reply was cut off at its length limit"], ["a tool call written as text", { text: '{"name": "ls", "arguments": {"path": "."}}' }, TEXT_CALL_NUDGE]]) {
    const n1 = seen.length; let more; const holds = new Promise((r) => (more = r));
    script = () => (seen.length === n1 + 1 ? { ...first, holds: [holds] } : { text: "thanks" });
    c = newChat(`meanwhile ${what}`);
    H.chats.send(c.id, { id: "g1", text: "look around" }); await until(() => seen.length === n1 + 1);
    const got = H.chats.send(c.id, { id: "am-w1", text: "from another agent", from: "alpha" });
    more(); await until(() => finished(c.L).length === 1);
    const next = seen[n1 + 1]?.body.messages.filter((x) => x.role === "user").map((x) => textOf(x.content)) ?? [];
    ok(got === "delivered" && seen.length === n1 + 2 && next.at(-1).startsWith(TOLD_PREFIX) && next.at(-1).includes("from another agent") && next.at(-2).startsWith(nudge), `${what}: what came meanwhile is in the model's next request`, { got, n: seen.length - n1, next });
  }
  // (5) the failure guard stops the rest of the same reply's calls
  script = (b) => (b.messages.at(-1)?.role === "tool" ? { text: "done" } : { calls: [{ name: "read", args: { path: "nope.txt" } }, { name: "read", args: { path: "nope.txt" } }, { name: "read", args: { path: "nope.txt" } }, { name: "write", args: { path: "after-guard.txt", content: "x" } }] });
  c = newChat("c5");
  H.chats.send(c.id, { id: "x5", text: "go" });
  ok(await until(() => finished(c.L).length === 1), "(5a)");
  ok(!existsSync(join(work, "after-guard.txt")) && /failed the same way three times/.test(allText(c.L)), "(5) after the third identical failure, no later call of the same reply runs", allText(c.L));
  // (6)(7) a switch's handover: text-form calls aren't answers and their files count; the person's words are kept
  script = (b) => (b.messages.some((x) => x.role === "user" && textOf(x.content).startsWith(TEXT_CALL_NUDGE)) ? { text: "x".repeat(1900) } : { text: '{"name": "write", "arguments": {"path": "via-text.txt", "content": "t"}}' });
  c = newChat("c6");
  H.chats.send(c.id, { id: "x6", text: "Your last reply is wrong. Use centimeters." });
  ok(await until(() => finished(c.L).length === 1), "(6a)");
  const mC = H.models.add({ provider: "openrouter", model: "other/model-c", name: "C", key: KEY });
  H.chats.set(c.id, { model: mB.id });
  script = () => ({ text: "noted" });
  H.chats.send(c.id, { id: "x6b", text: "second message" });
  ok(await until(() => finished(c.L).length === 2), "(6b)");
  H.chats.set(c.id, { model: mC.id });
  H.chats.send(c.id, { id: "x6c", text: "third message" });
  ok(await until(() => finished(c.L).length === 3), "(6c)");
  const h6 = lastUser(seen.at(-1).body);
  ok(/Use centimeters/.test(h6) && /second message/.test(h6) && /third message/.test(h6) && /Files created or changed in this conversation: via-text\.txt/.test(h6) && !/"arguments"/.test(h6), "(6)(7) a handover: a tool call written as text is no answer, its file counts; the person's words are kept (even ones that start like a nudge), across two switches", h6.slice(0, 400));
  // (16) Retry-After far ahead, as a date: not waited; a 401 saying "rate limit": never retried
  n0 = seen.length;
  script = () => ({ status: 503, headers: { "retry-after": new Date(Date.now() + 90_000).toUTCString() }, error: { error: { message: "busy" } } });
  c = newChat("c16");
  H.chats.send(c.id, { id: "x16", text: "hi" });
  ok(await until(() => finished(c.L).length === 1) && seen.length - n0 === 1, "(16a) a Retry-After date beyond 30 s isn't waited: no retry", seen.length - n0);
  n0 = seen.length;
  script = () => ({ status: 401, error: { error: { message: "rate limit exceeded" } } });
  c = newChat("c16b");
  H.chats.send(c.id, { id: "x16b", text: "hi" });
  ok(await until(() => finished(c.L).length === 1) && seen.length - n0 === 1 && events(c.L).find((e) => e.type === "turn_error")?.code === "key_refused", "(16b) a 401 is never retried, whatever its words", seen.length - n0);
  // (18) two empty replies; a reply cut off by the output limit
  script = () => ({ text: "" });
  c = newChat("c18");
  H.chats.send(c.id, { id: "x18", text: "hi" });
  ok(await until(() => finished(c.L).length === 1) && /The model gave no answer/.test(allText(c.L)) && !/steps without an answer/.test(allText(c.L)), "(18a) two empty replies: \"no answer\", not a step cap", allText(c.L));
  script = () => ({ text: "2+2 = ", finish: "length" });
  c = newChat("c18b");
  H.chats.send(c.id, { id: "x18b", text: "hi" });
  ok(await until(() => finished(c.L).length === 1) && allText(c.L).startsWith("2+2 = 2+2 = 2+2 = 2+2 = \n") && /cut off/.test(allText(c.L)), "(18b) an answer cut off at its length each time: gone on with three times, then it says so", allText(c.L));
  // (cut off once, in the middle of a word: gone on with in the same message, as one text, and nothing says it was cut)
  n0 = seen.length;
  script = (b) => (b.messages.some((x) => /cut off at its length/.test(textOf(x.content))) ? { text: "ntinues here." } : { text: "The proof co", finish: "length" });
  c = newChat("c18c");
  H.chats.send(c.id, { id: "x18c", text: "prove it" });
  ok(await until(() => finished(c.L).length === 1) && allText(c.L) === "The proof continues here." && new Set(events(c.L).filter((e) => e.type === "text_delta").map((e) => e.message)).size === 1 && seen.length - n0 === 2, "(18c) an answer cut off once goes on in the same message, word and all", events(c.L).filter((e) => e.type === "text_delta"));
  ok(seen.at(-1).body.max_tokens === 32000, "(18d) a reply on OpenRouter has room for 32,000 tokens", seen.at(-1).body.max_tokens);
  // (what goes on is a tool call written as text: only that is taken back, the words before it stay)
  script = (b) => (b.messages.some((x) => /written as text/.test(textOf(x.content))) ? { text: "Done." } : b.messages.some((x) => /cut off at its length/.test(textOf(x.content))) ? { text: '{"name":"ls","arguments":{"path":"."}}' } : { text: "First I look. ", finish: "length" });
  c = newChat("c18e");
  H.chats.send(c.id, { id: "x18e", text: "look" });
  ok(await until(() => finished(c.L).length === 1), "(a turn)");
  { const by = new Map(); for (const e of events(c.L)) { if (e.type === "message_revised") { if ((by.get(e.message)?.r ?? 0) < e.revision) by.set(e.message, { r: e.revision, t: "" }); } else if (e.type === "text_delta" && by.get(e.message)?.r === e.revision) by.get(e.message).t += e.text; }
    const shown = [...by.values()].map((x) => x.t).filter(Boolean);
    ok(JSON.stringify(shown) === JSON.stringify(["First I look. ", "Done."]), "(18e) a call written as text after a cut is taken back alone", shown); }
  // (an endpoint that doesn't give that much room is asked for less, and the run's next request asks for what it took)
  n0 = seen.length;
  script = (b) => (b.max_tokens > 8192 ? { status: 400, error: { error: { message: "max_tokens is too large: this model supports at most 8192 completion tokens" } } } : b.messages.some((x) => x.role === "tool") ? { text: "ok" } : { call: { name: "ls", args: { path: "." } } });
  c = newChat("c18f");
  H.chats.send(c.id, { id: "x18f", text: "hi" });
  ok(await until(() => finished(c.L).length === 1) && allText(c.L).startsWith("ok") && JSON.stringify(seen.slice(n0).map((x) => x.body.max_tokens)) === "[32000,8192,8192]", "(18f) an endpoint with less room for a reply: asked for less, once", seen.slice(n0).map((x) => x.body.max_tokens));
  // (what's left of the key's limit pays for less)
  n0 = seen.length;
  script = (b) => (b.max_tokens > 900 ? { status: 402, error: { error: { message: "This request requires more credits, or fewer max_tokens. You requested up to 32000 tokens, but can only afford 900" } } } : { text: "short" });
  c = newChat("c18g");
  H.chats.send(c.id, { id: "x18g", text: "hi" });
  ok(await until(() => finished(c.L).length === 1) && allText(c.L).startsWith("short") && JSON.stringify(seen.slice(n0).map((x) => x.body.max_tokens)) === "[32000,900]", "(18g) the little credit that is left is used for a shorter reply", seen.slice(n0).map((x) => x.body.max_tokens));
}

{
  // (3)(4) near the step cap: a host whose cap is 2 steps, then 1
  for (const [cap, label] of [[2, "3"], [1, "4"]]) {
    const HC = startHost({ dir: join(home, `cap${cap}`), name: "cap", work, origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR, maxSteps: cap }, log: () => {} });
    const mm = HC.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
    const cc = HC.chats.create("open", "cap"); HC.chats.set(cc.id, { model: mm.id });
    const LL = HC.chats.get(cc.id);
    let rel; gate = new Promise((r) => (rel = r));
    const n0 = seen.length;
    script = (b) => (cap === 2 && !b.messages.some((x) => x.role === "tool") ? { call: { name: "ls", args: { path: "." } } } : { text: "an answer", searches: 5 });
    HC.chats.send(cc.id, { id: "k1", text: "go" });
    ok(await until(() => seen.length > n0), `(${label}a)`);
    const st = HC.chats.send(cc.id, { id: "k2", text: "Use centimeters.", steer: true });
    gate = null; rel();
    ok(await until(() => finished(LL).length === 1, 15_000), `(${label}b)`);
    const reqs = seen.slice(n0);
    const reached = reqs.some((q) => q.body.messages.some((x) => x.role === "user" && textOf(x.content).includes("Use centimeters.")));
    if (cap === 2) ok(st === "delivered" && reached, "(3) a steer delivered as the step cap nears reaches the model", { st, n: reqs.length });
    else ok(st === "delivered" && reached && !reqs.at(-1).body.tools.some((t) => t.type === "openrouter:web_search"), "(4) a steer answered past the step cap: it reaches the model, and the turn's 5 searches aren't offered again", { st, n: reqs.length, tools: reqs.at(-1).body.tools?.map((t) => t.type) });
    HC.stop();
  }
}

// ================= the models.* verbs over the real transport: a key never comes back
{
  const p = H.pairingLink();
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: p.code });
  const add = await client.call("models.add", { provider: "openrouter", model: "mistralai/mistral-5-flash", key: KEY });
  const list = await client.call("models.list", {});
  const bad = await client.call("models.add", { provider: "openrouter", model: "x/y:batch", key: KEY });
  ok(add.result?.model?.key === "…" + KEY.slice(-4) && !JSON.stringify(list).includes(KEY) && list.result.strict === false && /Batch API/.test(bad.error?.message ?? ""), "models.add and models.list: the key goes in once and never comes back; a :batch model refused", { add, bad });
  const setOn = await client.call("models.set", { id: add.result.model.id, run: true });
  const badRun = await client.call("models.set", { id: add.result.model.id, run: "yes" });
  ok(add.result.model.run === false && setOn.result?.model?.run === true && setOn.result.model.warnings[0] === RUN_WARNING && /run: true or false/.test(badRun.error?.message ?? ""), "models.set run: the person's per-model choice; turned on, its reply carries the plain warning", setOn);
  // (what's left on its key: as it was, and asked for now)
  const store = H.models, asks = store.refreshKey; let asked = [];
  store.refreshKey = async (id) => { asked.push(id); };
  await client.call("models.list", {}); const quiet = asked.length, fresh = await client.call("models.list", { fresh: add.result.model.id }), badId = await client.call("models.list", { fresh: "x" });
  store.refreshKey = asks;
  ok(quiet === 0 && asked.join() === add.result.model.id && fresh.result?.models.length === list.result.models.length && !!badId.error, "models.list fresh: that model's key asked about first; without it none is", [asked, badId]);
  const rm = await client.call("models.remove", { id: add.result.model.id });
  ok(rm.result?.removed === true && !H.models.get(add.result.model.id), "models.remove");
  client.close?.();
}
H.stop();
});

// ================= the host ends before the model said a word
await part("what a turn was asked, and the host ends", async () => {
  const opts = { name: "ends", work, origins: [], site: "https://sagebrush.space", port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: () => {} };
  // (before the model said a word: what it was asked is there, once, after as many turns as there were before; also where the
  //  host gives it again itself, after an update)
  for (const n of [1, 2]) for (const how of ["stopped", "killed", "an update now", "an update now, killed", "an update now, given up", "killed as it asks again", "an update now as it asks again, killed"]) {
    const dir = join(home, `asked-${n}-${how.replace(/\W+/g, "-")}`), S = startHost({ ...opts, dir }), m1 = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
    const { id } = S.chats.create("open", "a"), L = S.chats.get(id), before = ["June", "July"].slice(-n); S.chats.set(id, { model: m1.id });
    for (const [i, w] of before.entries()) { script = () => ({ text: `${w}: ${i + 7}` }); S.chats.send(id, { id: `b${i}`, text: `Count orders in ${w}.` }); await until(() => finished(L).length === i + 1 && !S.chats.busy()); }
    const empty = /asks again/.test(how), n1 = seen.length, at = n1 + (empty ? 2 : 1);
    script = () => (empty && seen.length === n1 + 1 ? { text: "" } : { text: "x", holds: [new Promise(() => {})] });
    S.chats.send(id, { id: "c", text: "Count orders in August." }); await until(() => seen.length === at);
    script = () => ({ text: "August: 9" });
    if (/killed/.test(how)) cpSync(dir, `${dir}-after`, { recursive: true });
    if (/update/.test(how)) { S.chats.paused = "restarting"; S.chats.interruptAll(); if (/killed/.test(how)) cpSync(dir, `${dir}-after`, { recursive: true, force: true }); }
    let T = S;
    if (/given up/.test(how)) { await until(() => !S.chats.busy()); S.chats.paused = null; } else { S.stop(); T = startHost({ ...opts, dir: /killed/.test(how) ? `${dir}-after` : dir }); }
    if (!/update/.test(how)) T.chats.send(id, { id: "d", text: "Continue." });
    await until(() => seen.length > at && !T.chats.busy(), 15_000);
    // (a host that was stopped or killed gives it again itself, and then what the person wrote after)
    const last = seen.at(-1), asked = ((/update/.test(how) ? seen[at] : last)?.body.messages ?? []).filter((x) => x.role === "user").map((x) => textOf(x.content)), all = asked.join("\n"), where = [...before, "August"].map((w) => all.indexOf(`Count orders in ${w}.`));
    ok(where.every((x, i) => x >= 0 && x > (where[i - 1] ?? -1)) && all.split("orders in August").length === 2 && (/update/.test(how) ? asked.at(-1).includes("[after the host's update] Go on") : asked.at(-1).includes("Continue.")) && seen.length <= at + (/update/.test(how) ? 1 : 2), `${how}, before the model said anything, ${n === 1 ? "a turn" : `${n} turns`} before it: the next request has what it was asked, once, in its place`, asked.map((x) => x.slice(-160)));
    T.stop();
  }
});

// ================= a conversation's own temperature and step limit (chat.set)
await part("temperature and steps", async () => {
  const opts = { name: "steps", work, origins: [], site: "https://sagebrush.space", port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
  let S = startHost({ ...opts, dir: join(home, "steps"), openModels: { openRouterBase: OR } });
  const sm = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
  const p = S.pairingLink(), { client } = await pairedClient({ url: `ws://127.0.0.1:${S.transport.loopbackPort}/sagebrush`, hostId: S.transport.keys.id, hostKey: S.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  const a = S.chats.create("open", "a"), b = S.chats.create("open", "b"); for (const c of [a, b]) S.chats.set(c.id, { model: sm.id });
  // (a model that lists a folder of its own each time, and answers only long after each limit here)
  let n = 0, from = 0; const more = () => (seen.length - from > 400 ? { text: "Never stopped." } : { call: { name: "ls", args: { path: "./".repeat(1 + (++n % 5)) } } });
  const turn = async (c, text) => { const L = S.chats.get(c.id), was = finished(L).length, n0 = from = seen.length; S.chats.send(c.id, { id: `s${++n}`, text }); await until(() => finished(L).length > was, 60_000); return seen.slice(n0); };
  const words = (c) => events(S.chats.get(c.id)).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
  script = more;
  const list = (await client.call("models.list", {})).result;
  S.chats.set(a.id, { maxSteps: 200 });
  const first = await turn(a, "count the primes");
  ok(first.length === 200 && list.maxSteps === 0 && first.every((r) => r.body.temperature === 0) && words(a).endsWith('_Stopped after 200 steps. Say "go on" to let it continue, or raise the limit in [Model settings](settings:model)._'), "a limit of 200 steps chosen (the host has none, which models.list says): at it, what to do is said", { n: first.length, list: list.maxSteps, words: words(a).slice(-200) });
  const set = await client.call("chat.set", { conversation: a.id, temperature: 0.7, maxSteps: 3 });
  const goOn = await turn(a, "go on"), had = goOn[0].body.messages;
  ok(set.result?.conversation?.maxSteps === 3 && set.result.conversation.temperature === 0.7 && goOn.length === 3 && goOn.every((r) => r.body.temperature === 0.7) && words(a).includes("_Stopped after 3 steps. Say"), "chosen for a conversation: from its next turn", { set, n: goOn.length });
  ok(had.some((x) => x.role === "user" && textOf(x.content).includes("count the primes")) && had.filter((x) => x.role === "tool").length > 40 && lastUser(goOn[0].body).endsWith("go on") && !JSON.stringify(had).includes("one reply left"), "told to go on, it has what it was asked and what it did, and not that one reply was left", { n: had.length });
  // (one that answers with its last step, as it's told to)
  script = (b) => (lastUser(b).includes("one reply left") ? { text: "Three so far." } : more());
  await turn(a, "go on");
  ok(/Three so far\._Stopped after 3 steps\. Say "go on"/.test(words(a)), "…so said also when it gave an answer with the last one", words(a).slice(-200));
  script = () => ({ text: "ok" });
  const other = await turn(b, "hi");
  ok(other[0].body.temperature === 0 && S.chats.get(b.id).meta.maxSteps === undefined, "another conversation has the host's own");
  for (const bad of [{ temperature: "1" }, { temperature: 3 }, { temperature: -1 }, { maxSteps: 1.5 }, { maxSteps: -1 }, { maxSteps: "50" }]) {
    const r = await client.call("chat.set", { conversation: b.id, title: "changed", ...bad });
    ok(/temperature: a number|maxSteps: a (whole )?number/.test(r.error?.message ?? "") && S.chats.get(b.id).meta.title === "b", `chat.set ${JSON.stringify(bad)}: refused, nothing changed`, r);
  }
  // (on another agent and back, and after a restart)
  S.chats.set(a.id, { agent: "claude" }); S.chats.set(a.id, { agent: "open" });
  S.stop(); S = startHost({ ...opts, dir: join(home, "steps"), openModels: { openRouterBase: OR } });
  script = more;
  const later = await turn(a, "go on");
  ok(later.length === 3 && later[0].body.temperature === 0.7, "kept with the conversation, whatever agent it was on between, and over a restart", later.length);
  // (no limit: more than the host's own, until it answers; what guards against going in circles stays)
  // (no limit unless one is chosen: 1,000 steps of long results, until it answers. What's sent and what's kept stay within
  //  bounds, what was asked first and what the person adds on the way are in every request, and so little of the start
  //  changes that a provider has most of it in its cache)
  S.chats.set(b.id, { maxSteps: 0 }); mkdirSync(work, { recursive: true });
  for (let i = 0; i < 7; i++) writeFileSync(join(work, `long${i}.txt`), `part ${i} ${"lorem ipsum ".repeat(700)}`);
  let left = 1000, said = 0; script = () => { if (left === 700 && !said++) S.chats.send(b.id, { id: "added1", text: "Use centimeters.", steer: true }); return left-- > 0 ? { call: { name: "read", args: { path: `long${left % 7}.txt` } } } : { text: "All read." }; };
  global.gc?.(); Bun.gc(true); const rss = process.memoryUsage().rss, began = Date.now(), n1 = seen.length;
  // (each request looked at as it comes, and let go of)
  const sizes = [], lacks = []; let same = 0, before = "";
  const watch = script; script = (b) => { const t = JSON.stringify(b.messages); sizes.push(t.length); if (!t.includes("read all of it") || (left < 690 && !t.includes("Use centimeters."))) lacks.push(sizes.length); if (t.startsWith(before.slice(0, 60_000)) && before.length > 60_000) same++; before = t; seen.at(-1).body = {}; return watch(b); };
  await turn(b, "read all of it"); seen.splice(n1);
  Bun.gc(true); const grown = (process.memoryUsage().rss - rss) / 1e6, file = statSync(join(home, "steps", "chats", b.id, "agent", "openmodel-session.json")).size;
  ok(sizes.length === 1001 && words(b).endsWith("All read.") && Math.max(...sizes) < 280_000, "no limit: 1,000 steps in one turn, each request within what's sent at most", { n: sizes.length, max: Math.max(...sizes), words: words(b).slice(-200) });
  ok(!lacks.length && same > 850, "…with what was asked and what the person added, and mostly the same start as the one before", { lacks: lacks.slice(0, 5), same });
  ok(file < 130_000 && grown < 400, "…its kept session small, and the host's memory", { file, grown, ms: Date.now() - began });
  // (what was read in a turn is known in the next one; where that's too much, the model is told)
  const c0 = S.chats.create("open", "c"); S.chats.set(c0.id, { model: sm.id, maxSteps: 12 }); writeFileSync(join(work, "RULES.md"), `# Rules\n\n${"Keep it short. ".repeat(500)}\nThe last rule: count from zero.\n`);
  let at = 0; script = () => ({ call: { name: "read", args: { path: at++ ? `long${at % 7}.txt` : "RULES.md" } } });
  await turn(c0, "follow RULES.md");
  script = () => ({ text: "Going on." });
  const next = (await turn(c0, "go on"))[0].body.messages, afterLong = JSON.stringify((await turn(b, "go on"))[0].body.messages);
  ok(next.some((x) => x.role === "tool" && textOf(x.content).includes("The last rule: count from zero.")) && next.filter((x) => x.role === "tool").length === 12 && !/to make room/.test(JSON.stringify(next)), "a file read in a turn that ended at its limit: \"go on\" has all of it, and every step since", next.length);
  ok(/\[Earlier steps of this work were left out here, to make room\./.test(afterLong) && afterLong.includes("read all of it") && /lorem ipsum/.test(afterLong) && afterLong.length < 150_000, "after a turn longer than that: its latest steps, and the model is told that earlier ones were left out", afterLong.length);
  // (a model with less room than that: it says so, and goes on with less)
  let refused = 0, asks = 0; left = 60; script = (b) => (JSON.stringify(b.messages).length > 90_000 ? (refused++, { status: 400, error: { error: { message: "This endpoint's maximum context length is 32768 tokens. However, you requested about 60000 tokens." } } }) : (asks++, left-- > 0 ? { call: { name: "read", args: { path: `long${left % 7}.txt` } } } : { text: "Read with less." }));
  await turn(b, "once more");
  ok(refused > 0 && refused < 6 && asks === 61 && words(b).endsWith("Read with less.") && !events(S.chats.get(b.id)).some((e) => e.type === "turn_error"), "a model with less room says so: it's sent less, and goes on", { refused, asks, words: words(b).slice(-200) });
  // (the other brake: the key's own limit, wherever it's reached)
  let paid = 40; script = () => (paid-- > 0 ? more() : { status: 402, error: { error: { message: "This key's credit limit was reached", metadata: { limit_source: "openrouter_key_limit" } } } });
  const over = await turn(b, "and again");
  ok(over.length === 41 && events(S.chats.get(b.id)).findLast((e) => e.type === "turn_error")?.code === "credit_limit", "the key's limit reached: it ends there, and says so", over.length);
  // (a line at each full dollar, as the turn goes on: none after its answer, none for the same dollar twice)
  let paying = 7; script = () => (paying-- > 0 ? { ...more(), cost: paying === 1 ? 2 : 0.3 } : { text: "Paid.", cost: 5 });
  const log0 = events(S.chats.get(b.id)).length; await turn(b, "what it costs");
  const lines = events(S.chats.get(b.id)).slice(log0), dollars = lines.filter((e) => e.type === "text_delta" && /^cost-/.test(e.message));
  ok(dollars.map((e) => e.text).join() === "_This turn has cost $1 so far._,_This turn has cost $3 so far._" && lines[lines.indexOf(dollars[1]) + 1].type === "tool_call_started" && lines.findLast((e) => e.type === "text_delta").text === "Paid.", "a line in the chat at each full dollar, never after its answer", dollars);
  // (two calls by turns, the same each time)
  let k = 0; script = () => ({ call: { name: "ls", args: { path: k++ % 2 ? "." : "./" } } });
  const two = await turn(b, "look around");
  ok(two.length === 20 && /_I stopped: the same 2 calls 10 times over, with the same results\._/.test(words(b)), "two calls by turns, the same results each time: stopped", { n: two.length, words: words(b).slice(-200) });
  let left2 = 60; script = () => (left2-- > 0 ? (writeFileSync(join(work, "count.txt"), String(left2)), { call: { name: "read", args: { path: left2 % 2 ? "count.txt" : "./count.txt" } } }) : { text: "It came to 0." });
  const waits = await turn(b, "watch it");
  ok(waits.length === 61 && words(b).endsWith("It came to 0."), "…but not two calls whose results change", waits.length);
  script = () => ({ call: { name: "ls", args: { path: "." } } });
  S.chats.set(a.id, { maxSteps: 0 });
  const round = await turn(a, "again");
  ok(round.length <= REPEAT_STOP && /_I stopped: the same ls call/.test(words(a)), "…but one going in circles is still stopped", round.length);
  S.stop();
  // (work on code: long results, more than is kept. What was asked and the latest steps are)
  const user = (t) => ({ role: "user", content: [{ type: "text", text: t }] }), step = (i, size) => [{ role: "assistant", content: [{ type: "toolCall", id: `c${i}`, name: "read", arguments: { path: `f${i}.py`, note: "n".repeat(400) } }] }, { role: "toolResult", toolCallId: `c${i}`, content: [{ type: "text", text: `file ${i} ${"z".repeat(size)}` }] }];
  const long = [user("fix the tests"), ...Array.from({ length: 200 }, (_, i) => step(i, 3000)).flat()], kept = trimSession(long), calls = kept.flatMap((x) => (x.role === "assistant" ? x.content.map((c) => c.id) : [])), results = kept.filter((x) => x.role === "toolResult").map((x) => x.toolCallId);
  ok(kept[0] === long[0] && JSON.stringify(kept).length <= 60_000 && calls.length > 50 && calls.at(-1) === "c199" && calls.join() === results.join(), "a turn of 200 steps with long results: what was asked and its latest steps are kept, each call with its result", { n: kept.length, size: JSON.stringify(kept).length });
  const mid = [user("fix it"), ...Array.from({ length: 30 }, (_, i) => step(i, 3000)).flat()], some = trimSession(mid);
  ok(some.length === mid.length && some.at(-1) === mid.at(-1) && /\[… cut here, to make room\]/.test(JSON.stringify(some[2])), "…a shorter one: every step, the oldest results cut short", some.length);
});

// ================= strict mode on a host
await part("strict mode", async () => {
  const S = startHost({ dir: join(home, "strict"), name: "strict", work: join(home, "strict-work"), origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { strict: true, openRouterBase: OR }, log: (s) => logs.push(s) });
  const sm = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
  script = (b) => (b.messages.some((x) => x.role === "tool") ? { text: "refused, as it should be" } : { call: { name: "write", args: { path: "../escape.txt", content: "x" } } });
  const c = S.chats.create("open", "s"); S.chats.set(c.id, { model: sm.id });
  const L = S.chats.get(c.id);
  S.chats.send(c.id, { id: "s1", text: "escape" });
  ok(await until(() => finished(L).length === 1), "(a strict-mode turn)");
  ok(!seen.at(-1).body.tools.some((t) => t.function?.name === "run") && !existsSync(join(home, "escape.txt")) && events(L).some((e) => e.type === "tool_call_finished" && e.status === "error" && /strict mode/.test(e.body)) && logs.some((l) => /\[open models\] strict on this host/.test(l)), "strict mode: no run offered, a write outside the working folder refused, and the start says so");
  S.stop();
});

// ================= a file watch follows the same reach as the model's own file reading
await part("a file watch's reach", async () => {
  // (a host working in the home folder, as it does by default: its strict models' folder is one of their own in it)
  const was = { HOME: process.env.HOME, PATH: process.env.PATH }, H2 = join(home, "person");
  mkdirSync(H2, { recursive: true });
  chmodSync(join(STUBS, "gh"), 0o755);
  Object.assign(process.env, { HOME: H2, PATH: `${STUBS}:${was.PATH}`, GH_STUB_STATE: join(home, "gh-state.json"), GH_STUB_LOG: join(home, "gh.log") });
  const prs = (head) => writeFileSync(process.env.GH_STUB_STATE, JSON.stringify({ prs: { 7: { state: "OPEN", headRefOid: head, statusCheckRollup: [], comments: [], labels: [], title: "A PR", url: "https://github.com/acme/app/pull/7" } } }));
  prs("aaaaaaa1111111");
  const opts = { dir: join(H2, ".state"), name: "watching", work: H2, home: H2, origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: () => {}, watches: { every: { tick: 1000, batch: 500 } } };
  let W = startHost(opts);
  const box = join(H2, "sagebrush-open-models"), rc = join(H2, ".profile"), top = join(H2, "notes.log");
  const wm = W.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY, ghReads: true });
  const chat = (agent = "open") => { const c = W.chats.create(agent, "w"); if (agent === "open") W.chats.set(c.id, { model: wm.id }); return c.id; };
  const hostSaid = (id) => W.chats.get(id).after(0, 1e9).filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params.text).join("\n");
  const idle = (id) => until(() => !W.chats.isRunning(id), 15_000);
  const step = async (id) => { await idle(id); W.watches.tick(); await new Promise((r) => setTimeout(r, 200)); };
  // (a wake goes a few seconds after it's held)
  const said = (id, re) => until(async () => { await step(id); return re.test(hostSaid(id)); }, 20_000);
  try {
    writeFileSync(rc, "a\n"); writeFileSync(top, "a\n"); writeFileSync(join(box, "log.txt"), "a\n"); symlinkSync(rc, join(box, "link.txt"));
    // (the model asks for each, through its own tool call)
    const asks = [{ path: "/.profile" }, { path: "~/.profile" }, { path: rc }, { path: "../.profile" }, { path: "/notes.log" }, { path: "link.txt" }, { path: "log.txt" }].map((a) => ({ name: "watch", args: { kind: "file", ...a } }));
    script = (b) => { const n = b.messages.filter((x) => x.role === "tool").length; return b.messages.some((x) => /^watch them/.test(textOf(x.content))) && n < asks.length ? { call: asks[n] } : { text: "ok" }; };
    const id = chat();
    W.chats.send(id, { id: "w1", text: "watch them" });
    ok(await until(() => finished(W.chats.get(id)).length === 1, 20_000), "(a strict model with GitHub reads on asks to watch files)");
    const got = seen.at(-1).body.messages.filter((x) => x.role === "tool").map((x) => textOf(x.content)), tool = seen.at(-1).body.tools.find((x) => x.function?.name === "watch").function;
    ok(got.length === 7 && got.slice(0, 6).every((x) => /Not watching: strict mode/.test(x)) && /^Watching: /.test(got[6]) && W.watches.list(id).length === 1, "a strict model with GitHub reads on: files its read tool can't read (a home dotfile, one beside its folder, a link out) aren't watched; one in its own folder is", got);
    ok(/in your working folder, its path as read takes it/.test(tool.description) && tool.parameters.properties.kind.enum.includes("file"), "…and it's told where its file watches work", tool.description);
    appendFileSync(join(box, "log.txt"), "line of its own\n"); W.watches.tick();
    ok(await said(id, /"line of its own"/), "…a new line in it: said");
    ok(/^Not watching: strict mode/.test((await W.tools.call(id, "watch", { kind: "file", path: "/.profile" })).text), "…the tool itself refuses the others, whatever the model was told");
    ok(/^Watching: /.test((await W.tools.call(id, "watch", { kind: "pr", repo: "acme/app", number: 7 })).text), "GitHub reads on: a PR watch armed");
    await until(() => W.watches.overview().every((x) => x.kind !== "pr" || x.checked), 10_000);
    // (a PR's read is kept until the next poll, minutes away: another chat's new watch on it has it read afresh, for both)
    prs("bbbbbbb2222222"); await W.tools.call(chat(), "watch", { kind: "pr", repo: "acme/app", number: 7 });
    ok(await said(id, /acme\/app#7 "A PR": its head moved/), "…and it says what happens", hostSaid(id));

    // (run on: as before; then off again)
    W.models.set(wm.id, { run: true });
    const id2 = chat();
    const on = [await W.tools.call(id2, "watch", { kind: "file", path: "/.profile" }), await W.tools.call(id2, "watch", { kind: "file", path: "/sagebrush-open-models/log.txt" }), await W.tools.call(id2, "watch", { kind: "file", path: "../gh-state.json" })].map((r) => r.text);
    ok(on.slice(0, 2).every((x) => /^Watching: /.test(x)) && /^Not watching/.test(on[2]), "run on: any file in the agents' folder is watched, as before; one outside it isn't", on);
    appendFileSync(rc, "with run on\n"); W.watches.tick();
    ok(await said(id2, /"with run on"/), "…its new lines said");
    W.models.set(wm.id, { run: false });
    appendFileSync(rc, "UNSAID after\n"); W.watches.tick();
    ok(await said(id2, /new lines in "\/\.profile": what it saw isn't sent: the model this conversation uses now can't read that file/) && !/UNSAID/.test(hostSaid(id2)), "run off again: the watch ends with a plain note, no line of the file", hostSaid(id2));

    // (Claude Code: as before; then the conversation goes to a strict model)
    const id3 = chat("claude");
    ok(/^Watching: /.test((await W.tools.call(id3, "watch", { kind: "file", path: "/.profile" })).text), "Claude Code: a file watch in the agents' folder, as before");
    appendFileSync(rc, "for claude\n"); W.watches.tick();
    ok(await said(id3, /"for claude"/), "…its new lines said");
    await idle(id3);
    appendFileSync(rc, "UNSAID held\n"); W.watches.tick(); // (held for a few seconds, before it goes)
    W.chats.set(id3, { agent: "open", model: wm.id });
    ok(await said(id3, /what it saw isn't sent/) && !/UNSAID/.test(hostSaid(id3)) && W.watches.list(id3).every((w) => w.state === "ended"), "…the conversation then on a strict model, a wake held: its text isn't sent, and the watch ends", hostSaid(id3));

    // (over a restart: a watch and a held wake from before it)
    W.models.set(wm.id, { run: true });
    const id4 = chat();
    await W.tools.call(id4, "watch", { kind: "file", path: "/.profile" });
    appendFileSync(rc, "UNSAID before\n"); W.watches.tick();
    ok(W.watches.held().some((h) => h.conversation === id4), "(a wake held as the host stops)");
    W.models.set(wm.id, { run: false }); W.stop();
    W = startHost(opts);
    appendFileSync(rc, "UNSAID since\n");
    ok(await said(id4, /what it saw isn't sent/) && !/UNSAID/.test(hostSaid(id4)) && !readFileSync(join(opts.dir, "watches", "watches.json"), "utf8").includes("UNSAID"), "a watch and a held wake, the model strict when the host starts again: no line of the file", hostSaid(id4));

    // ("Read GitHub" turned off: what's GitHub's ends, its file watches go on)
    W.models.set(wm.id, { ghReads: false });
    appendFileSync(join(box, "log.txt"), "its own still\n");
    ok(await said(id, /needs "Read GitHub", which is off for the model this conversation uses now/) && await said(id, /"its own still"/) && W.watches.list(id).every((w) => (w.state === "ended") === (w.kind === "pr")), "GitHub reads off: the pull request's watch ends, with a plain note, and its file's goes on", hostSaid(id));

    // (a model with no switch on: what it's told of the tool, and what it gets when it asks for more)
    {
      const more = [{ kind: "file", path: "log.txt" }, { kind: "file", path: "~/.profile" }, { kind: "file", path: "link.txt" }, { kind: "pr", repo: "acme/app", number: 7 }, { kind: "repo", repo: "acme/app", events: ["push"] }].map((args) => ({ name: "watch", args })), all = [...more, { name: "watches", args: {} }];
      script = (b) => { const n = b.messages.filter((x) => x.role === "tool").length; return b.messages.some((x) => /^watch more/.test(textOf(x.content))) && n < all.length ? { call: all[n] } : { text: "ok" }; };
      const id6 = chat();
      const none = await W.tools.call(id6, "watches", {});
      W.chats.send(id6, { id: "w6", text: "watch more" });
      ok(await until(() => finished(W.chats.get(id6)).length === 1, 20_000), "(a strict model with no switch on asks to watch)");
      const last = seen.at(-1).body, got = last.messages.filter((x) => x.role === "tool").map((x) => textOf(x.content)), told = last.tools.map((x) => x.function), w = told.find((x) => x.name === "watch");
      ok(w && w.parameters.properties.kind.description === "time or file" && !/\b(pr|repo|pull|GitHub)\b/i.test(JSON.stringify(w)), "no switch on: it's offered watch, for files and reminders, and told of no other kind", w);
      ok(/^Watching: /.test(got[0]) && W.watches.list(id6).length === 1, "…a file in its folder is watched", got);
      ok(got.slice(1, 3).every((x) => /Not watching: strict mode/.test(x)), "…one its read tool can't read isn't", got);
      ok(got.slice(3, 5).every((x) => /Not watching: .*"Read GitHub"/.test(x)), "…a pull request or a repository isn't, and the switch is named", got);
      ok(/watch sets one/.test(none.text) && told.some((x) => x.name === "watches") && /log\.txt/.test(got[5]), "…watches names only a tool that's there", [none.text, got[5]]);
      ok(toolSpecs({ cwd: box, strict: () => true, chat: id6, table: W.tools }).some((t) => t.name === "watch") && !toolSpecs({ cwd: box, strict: () => true, chat: id6, table: W.tools }).some((t) => ["memory_read", "chat_read", "sensor_propose"].includes(t.name)), "…and no other tool behind a switch came with it");
    }

    // (a wake, its host killed as the model's provider got its request, with nothing of an answer yet: its conversation hasn't
    //  got it, so it's asked now, once)
    const id5 = chat(), D5 = join(H2, ".state5"), asked = () => seen.filter((x) => /wake KILL/.test(textOf(lastUser(x.body)))).length;
    let copied = false;
    mkdirSync(join(opts.dir, "chats", id5, "agent"), { recursive: true }); writeFileSync(join(opts.dir, "chats", id5, "agent", "openmodel-session.json"), "not a session"); // (its turn says so before the request: that isn't its answer)
    script = (b) => { if (/wake KILL/.test(lastUser(b)) && !copied) { copied = true; cpSync(opts.dir, D5, { recursive: true }); } return { text: "ok" }; };
    W.watches.wake(id5, "wake KILL");
    await until(async () => { await step(id5); return asked() === 1; }, 20_000); await idle(id5); W.stop();
    W = startHost({ ...opts, dir: D5 });
    await new Promise((r) => setTimeout(r, 300)); await step(id5); await step(id5);
    const notes = W.chats.get(id5).after(0, 1e9).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
    ok(copied && asked() === 2 && !notes.length, "an open model: the host killed as the provider got a wake's request, no answer begun: the next start asks, once", { copied, asked: asked(), notes });
    // (its host killed in the middle of a turn: what the model did by then, and was given, is in its next request; a call that
    //  was running says so; and what it hadn't answered anything after isn't there, but given again)
    const id6b = chat(), D6 = join(H2, ".state6"), L = () => W.chats.get(id6b).after(0, 1e9), big = "earlier words ".repeat(20);
    script = () => ({ text: "I know" }); W.chats.send(id6b, { id: "s0", text: big }); await until(() => !W.chats.isRunning(id6b), 10_000);
    const agentDir = (d) => join(d, "chats", id6b, "agent"), steps0 = join(agentDir(D5), "openmodel-steps.jsonl"), whole = join(agentDir(D5), "openmodel-session.json"), before = readFileSync(whole, "utf8");
    let n6 = 0, cut6 = false, sizes = [];
    script = () => { n6++; sizes.push([statSync(steps0).size, readFileSync(whole, "utf8") === before]); if (n6 === 1) return { calls: [{ name: "ls", args: { path: "." } }] }; if (n6 === 2) return { calls: [{ name: "ls", args: { path: "." } }, { name: "ls", args: { path: "/nowhere" } }] }; return { text: "done" }; };
    const append6 = W.chats.get(id6b).append, l6 = W.chats.get(id6b); let starts = 0;
    l6.append = (m, p, ...r) => { const x = append6.call(l6, m, p, ...r); if (p.event?.type === "tool_call_started" && ++starts === 3 && !cut6) { cut6 = true; cpSync(D5, D6, { recursive: true }); } return x; };
    W.chats.send(id6b, { id: "s1", text: "count the quokkas" }); await until(() => !W.chats.isRunning(id6b), 10_000); W.stop();
    ok(cut6 && sizes.length === 3 && sizes.every((x) => x[1]) && sizes[0][0] < sizes[1][0] && sizes[2][0] < before.length * 20 && !readFileSync(steps0, "utf8").includes("earlier words"), "an open model's turn: each step is added to a file of its own, the session before it isn't written anew", sizes);
    W = startHost({ ...opts, dir: D6 }); await new Promise((r) => setTimeout(r, 300)); n6 = 10; let next6;
    script = (b) => { next6 = b; return { text: "on it" }; }; W.chats.send(id6b, { id: "s2", text: "where were you?" }); await until(() => next6 && !W.chats.isRunning(id6b), 10_000);
    const ms = (next6?.messages ?? []).filter((m) => m.role !== "system"), asked6 = ms.map((m) => textOf(m.content)), calls6 = ms.flatMap((m) => m.tool_calls ?? []), res6 = ms.filter((m) => m.role === "tool");
    ok(asked6.filter((x) => x.includes("count the quokkas")).length === 1 && asked6.some((x) => x.includes("earlier words")) && asked6.at(-1).includes("where were you?") && calls6.length === 3 && res6.length === 3 && calls6.every((c) => res6.some((r) => r.tool_call_id === c.id)) && /not known: the host stopped while this ran/.test(textOf(res6[2].content)) && !/not known/.test(textOf(res6[1].content)), "…its host killed in it: the next turn remembers what it was asked and did, once, and that it isn't known what became of the call that ran", ms.map((m) => [m.role, textOf(m.content).slice(0, 80)]));
    const kept6 = readFileSync(join(agentDir(D6), "openmodel-session.json"), "utf8"); W.stop(); W = startHost({ ...opts, dir: D6 });
    script = (b) => { next6 = b; return { text: "yes" }; }; next6 = null; W.chats.send(id6b, { id: "s3", text: "still there?" }); await until(() => next6 && !W.chats.isRunning(id6b), 10_000);
    ok(kept6.split("count the quokkas").length === 2 && JSON.stringify(next6.messages).split("count the quokkas").length === 2, "…and once only, also after another start");
    // (an update ends its turn once it has what two agents wrote and what a watch saw, before it answers: the turn goes on after,
    //  and that is there once)
    const id7 = chat(), from = chat(), words7 = () => JSON.stringify(seen.at(-1).body.messages).match(/look around|two pears|three beans|a watch saw it/g)?.join(); let hold7, held7 = new Promise((r) => (hold7 = r)), n7 = 0;
    script = () => (++n7 === 1 ? { call: { name: "ls", args: { path: "." } } } : { text: "ok", holds: { 0: held7 } });
    const gate7 = W.chats.get(id7).append, l7 = W.chats.get(id7); let into7 = false;
    l7.append = (m, p, ...r) => { const x = gate7.call(l7, m, p, ...r); if (p.event?.type === "tool_call_started" && !into7) { into7 = true; for (const [i, t] of ["two pears", "three beans"].entries()) W.chats.send(id7, { id: `u${i}`, text: t, from: "shed", fromConversation: from }); W.chats.wakeInto(id7, { id: "wake-u", text: "a watch saw it" }); } return x; };
    W.chats.send(id7, { id: "u", text: "look around" }); await until(() => n7 === 2, 10_000); const had7 = words7();
    W.chats.paused = "restarting"; W.chats.interruptAll(); await until(() => !W.chats.isRunning(id7), 10_000);
    const st7 = ["u0", "u1", "wake-u"].map((x) => W.chats.get(id7).after(0, 1e9).filter((e) => e.method === "chat.receipt" && (e.params.ids ?? [e.params.id]).includes(x)).at(-1)?.params.state); await new Promise((r) => setTimeout(r, 100)); W.stop(); hold7();
    script = () => ({ text: "went on" }); const k7 = seen.length; W = startHost({ ...opts, dir: D6 }); await until(() => seen.length > k7 && !W.chats.isRunning(id7), 10_000);
    ok(had7 === "look around,two pears,three beans,a watch saw it" && words7() === had7 && st7.every((x) => x === "read"), "an update ends its turn, with messages and a watch's news in its last request: they're read, and there once as it goes on", [had7, words7(), st7]);

    // (two of its watch's lines with the same words: it had the first and called a tool again, and the second waits for its next request)
    const id9 = chat(), l9 = W.chats.get(id9), app9 = l9.append, green = () => JSON.stringify(seen.at(-1).body.messages).split("the build is green").length - 1; let n9 = 0, open9; const wait9 = new Promise((r) => (open9 = r));
    script = () => (++n9 < 3 ? { call: { name: "ls", args: { path: "." } } } : { text: "ok", holds: { 0: wait9 } }); let starts9 = 0;
    l9.append = (m, p, ...r) => { const x = app9.call(l9, m, p, ...r); if (p.event?.type === "tool_call_started" && ++starts9 === 1) W.chats.wakeInto(id9, { id: "wake-g1", text: "the build is green" }); return x; };
    W.chats.send(id9, { id: "g", text: "look around" }); await until(() => n9 === 3, 10_000); W.chats.wakeInto(id9, { id: "wake-g2", text: "the build is green" }); const had9 = green();
    W.chats.paused = "restarting"; W.chats.interruptAll(); await until(() => !W.chats.isRunning(id9), 10_000); W.chats.paused = null;
    ok(had9 === 1 && W.chats.had(id9, "wake-g1") === true && W.chats.had(id9, "wake-g2") === "unread", "two of the same words, an update once it had the first: the second isn't taken for it, and is given again", [had9, W.chats.had(id9, "wake-g1"), W.chats.had(id9, "wake-g2")]);
    open9(); await until(() => !W.chats.isRunning(id9), 10_000);

    // (a call it wrote as text, its host killed: once its result was in a request; and while it ran)
    for (const when of ["had its result", "ran"]) {
      const id8 = chat(), D8 = join(H2, `.state8-${when.length}`), l8 = W.chats.get(id8), app8 = l8.append, dir8 = D6; let cut8 = false, n8 = 0;
      const copy8 = () => { if (!cut8) { cut8 = true; cpSync(dir8, D8, { recursive: true }); } };
      script = () => { if (++n8 === 1) return { text: '{"name": "write", "arguments": {"path": "t8.txt", "content": "from text"}}' }; if (when !== "ran") copy8(); return { text: "done" }; };
      l8.append = (m, p, ...r) => { const x = app8.call(l8, m, p, ...r); if (when === "ran" && p.event?.type === "tool_call_started") copy8(); return x; };
      W.chats.send(id8, { id: "t1", text: "make t8.txt" }); await until(() => !W.chats.isRunning(id8), 10_000);
      const other = startHost({ ...opts, dir: D8 }); await new Promise((r) => setTimeout(r, 300)); script = () => ({ text: "yes" });
      other.chats.send(id8, { id: "t2", text: "what now?" }); await until(() => /what now/.test(JSON.stringify(seen.at(-1).body.messages)) && !other.chats.isRunning(id8), 10_000); other.stop();
      const all8 = seen.at(-1).body.messages.map((m) => textOf(m.content)), its8 = all8.filter((x) => /Its result/.test(x));
      ok(cut8 && its8.length === 1 && (when === "ran" ? /Its result \(an error\):\nError: not known: the host stopped while this ran/ : /Its result:\nWrote /).test(its8[0]) && all8.filter((x) => x.includes("make t8.txt")).length === 1, `a call written as text, its host killed when it ${when}: ${when === "ran" ? "it's said that it isn't known what became of it" : "its result is there"}`, all8.slice(1).map((x) => x.slice(0, 260)));
    }
  } finally { W.stop(); for (const k of ["HOME", "PATH"]) process.env[k] = was[k]; }
});
server.stop(true);
await done();
