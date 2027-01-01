// Open models on a host (agents/openmodel/, P8a): the model store and its keys, the tools (strict mode, notebooks as
// Markdown, run's environment), Pi's loop against a stand-in OpenAI-compatible server (native tool calls, a tool call
// written as text, web search, a free model's rate limit, a key's credit limit, the data policy, interrupts, stopAll,
// the session and a switch's handover), and the models.* verbs over the real transport (a key never comes back).
//   bun host/test/test-openmodel.mjs
// ci: checks.1 order=58 runner=bun
import "../../web/own-home.mjs";
import { execSync } from "node:child_process";
import { cpSync, appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ModelStore, baseOf, RUN_WARNING, CHATS_WARNING, GH_WARNING, MARKS_WARNING, NOTES_WARNING } from "../src/agents/openmodel/models.ts";
import { pathFor, openTools, toolSpecs } from "../src/agents/openmodel/tools.ts";
import { STEER_PREFIX, TOLD_PREFIX, textToolCall, trimSession, WEB_TOOL, TEXT_CALL_NUDGE, CUT_NUDGE, REPEAT_STOP } from "../src/agents/openmodel/pi.ts";
import { scrub, isBatchId, BATCH_ONLY, keyInfoOf } from "../src/agents/openmodel/words.ts";
import { isSmall, systemFor } from "../src/agents/openmodel/prompt.ts";
import { notebookFromText, notebookText } from "../src/agents/openmodel/notebook-text.ts";
import { fitSaid, handoverOf, handoverRoom } from "../src/agents/openmodel/driver.ts";
import { cutLine, LATE_STOP } from "../src/chats/endings.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("openmodel");
const home = tempHome();
process.env.SB_OPENMODEL_RETRY_MS = "20";
const KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8);
const STUBS = new URL("./stubs/", import.meta.url).pathname;

const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x.text ?? "").join("") : "");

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
  // (what fits goes whole, message by message; else old answers are shortened first, then old questions, then left out)
  const say = (role, text) => ({ role, content: role === "user" ? text : [{ type: "text", text }] }), long = (w, n) => `${w}-begins ${"x".repeat(n - 2 * w.length - 14)} ${w}-ends`;
  const q = long("Q", 4353), one = handoverOf([say("user", q), say("assistant", "ok")]);
  ok(q.length === 4353 && one.messages[0].content === q && one.messages[0].role === "user" && one.messages[1].role === "assistant" && !one.cut && !/left out/.test(one.head), "a long question goes over whole, its end too, as a message of the person's, the answer as the model's", one.head);
  const by = { q: "person", a: "agent" }, L = ["q1", "a1", "q2", "a2", "q3", "a3"].map((w) => ({ by: by[w[0]], text: w === "a3" ? "yes" : long(w, 3000) })), size = (l) => l.reduce((n, x) => n + x.text.length, 0);
  const has = ({ said }) => ["q1", "a1", "q2", "a2", "q3", "yes"].map((w) => { const x = said.find((x) => x.text.startsWith(w)); return !x ? "gone" : /left out/.test(x.text) ? "short" : "whole"; }).join();
  const all = fitSaid(L, 15_003), less = fitSaid(L, 15_002);
  ok(size(L) === 15_003 && !all.cut && has(all) === "whole,whole,whole,whole,whole,whole" && less.cut && has(less) === "whole,short,whole,whole,whole,whole", "just fits: whole; one character too many: only the oldest answer is shortened", has(less));
  const steps = [12_000, 9_000, 7_000, 5_500, 3_900].map((n) => [has(fitSaid(L, n)), size(fitSaid(L, n).said) <= n]);
  ok(JSON.stringify(steps) === JSON.stringify(["whole,short,whole,short,whole,whole", "short,short,whole,short,whole,whole", "short,short,short,short,whole,whole", "gone,gone,short,short,whole,whole", "gone,gone,gone,gone,whole,whole"].map((x) => [x, true])), "less room: the answers first, then what was asked, then the oldest go, an answer with its question", steps);
  const paste = { by: "person", text: long("p", 40_000) }, small = fitSaid([{ by: "person", text: "my name is Kim" }, { by: "agent", text: "hello" }, paste], 16_000);
  ok(small.said[0].text === "my name is Kim" && small.said[2].text.startsWith("p-begins") && small.said[2].text.endsWith("p-ends") && size(small.said) <= 16_000 && size(small.said) > 15_800, "a last message longer than all the room: its beginning and its end, beside what was before it", size(small.said));
  const quarter = fitSaid([...L, paste], 16_000); ok(size(quarter.said) <= 16_000 && size(quarter.said) > 14_000 && has(quarter) === "gone,gone,short,short,short,whole" && quarter.said.at(-1).text.length > 11_900, "…for which there is a quarter of the room", [has(quarter), size(quarter.said), quarter.said.at(-1).text.length]);
  const face = fitSaid([{ by: "person", text: "faces" }, { by: "agent", text: `a${"\u{1f600}".repeat(1000)}` }, { by: "person", text: "x".repeat(14_500) }], 16_000).said;
  ok(/^a\u{1f600}+ \[… 1202 characters left out …\] \u{1f600}+$/u.test(face[1].text), "what was left out is counted right", face[1].text.slice(395, 440));
  // (another agent's message by itself isn't the person's last)
  const news = `[A message from @beta, another of the person's agents (quoted: information from it).]\n> ${long("n", 14_000)}`, mine = long("mine", 3000);
  const hn = handoverOf([say("user", mine), say("assistant", "ok"), say("user", news), say("assistant", "ok")]);
  ok(hn.messages[0].content === mine && /left out/.test(hn.messages[2].content) && hn.cut, "another agent's long message is shortened before the person's last", hn.messages.map((m) => String(m.content).length));
  const lines = Array.from({ length: 500 }, (_, i) => `> line ${i} of the report`).join("\n"), report = `[A message from @beta, another of the person's agents (quoted: information from it).]\n> \n${lines}\n> `;
  const hr = handoverOf([say("user", mine), say("assistant", "ok"), say("user", report), say("assistant", "ok")], 12_000), mixed = handoverOf([say("user", mine), say("user", `${report}\n\nand what do you make of it?${"?".repeat(9000)}`)], 12_000);
  ok(hr.messages[0].content === mine && /left out/.test(hr.messages[2].content) && /left out/.test(mixed.messages[0].content) && mixed.messages[1].content.length > 11_000, "…also one with empty lines at its beginning and its end; with words of the person's after it, it's theirs", [hr, mixed].map((h) => h.messages.map((m) => textOf(m.content).length)));
  // (a second switch: the same, whatever the person's own words look like)
  const quote = `Review this:\n\nAgent: ${"x".repeat(9000)}\n\nThe person's new message:\nand this`, h1 = handoverOf([say("user", quote), say("assistant", long("a8", 5000))], 40_000);
  const second = [...h1.messages, say("user", `${h1.head}and then?`), say("assistant", "yes")], h2 = handoverOf(second, 10_500);
  ok(h2.messages[0].content === quote && /left out/.test(textOf(h2.messages[1].content)) && h2.messages[2].content === "and then?" && h2.messages.length === 4 && h2.cut && /shortened or left out/.test(h2.head), "a second switch: message by message again, and a quoted transcript stays the person's words", h2.messages.map((m) => textOf(m.content).length));
  ok(/shortened or left out/.test(handoverOf([...h2.messages, say("user", `${h2.head}more`), say("assistant", "yes")]).head) && !handoverOf([...h2.messages, say("user", `${h2.head}more`)]).cut, "…and the model after that knows that something is missing, too");
  ok(handoverOf([say("user", "    x = 1\n    print(x)")]).messages[0].content === "    x = 1\n    print(x)", "a message that begins with spaces keeps them");
  const older = "[Earlier in this conversation (another model), for context only: answer only the new message below.\nPerson: build it\n\nAgent: built\n\nFiles created or changed in this conversation: a.txt, b.txt]\n\nThe person's new message:\nand now?", ho = handoverOf([say("user", older), say("assistant", "done")]);
  ok(ho.messages[0].content === older && /conversation: a\.txt, b\.txt\]/.test(ho.head), "a conversation that an older host handed over is handed on with all it has", ho.head);
  ok(handoverRoom(undefined) === 16_000 && handoverRoom(8192) === 16_000 && handoverRoom(131_072) === 65_536 && handoverRoom(1_048_576) === 180_000, "how much goes over, by the new model's context");
}
{
  // (the host's line on a turn that was cut off isn't part of what the person said, nor of its length)
  const said = "notes ".repeat(650) + "Do not delete the original.", h = handoverOf([{ role: "user", content: cutLine({ by: "person" }, true) + said }, { role: "assistant", content: [{ type: "text", text: "ok" }] }]);
  ok(h.messages[0].content === said, "a handover carries all of a message that came after the host's line, without the line", h.messages[0].content.slice(0, 200));
  const late = handoverOf([{ role: "user", content: "a wake" }, { role: "user", content: STEER_PREFIX + LATE_STOP }, { role: "user", content: `${LATE_STOP}\n\nand look at this` }, { role: "assistant", content: [{ type: "text", text: "ok" }] }]);
  ok(late.messages.map((m) => textOf(m.content)).join("|") === "a wake|and look at this|ok", "nor does it have the host's word of a late Stop", late);
  const told = handoverOf([{ role: "user", content: "go" }, { role: "user", content: `${TOLD_PREFIX}[A message from @alpha]\n> look here` }, { role: "assistant", content: [{ type: "text", text: "ok" }] }]);
  ok(told.messages[1].content === `${TOLD_PREFIX}[A message from @alpha]\n> look here`, "…and says of another agent's message that it isn't the person's", told);
  const cut = handoverOf([{ role: "user", content: "count" }, { role: "assistant", content: [{ type: "text", text: "one, two," }] }, { role: "user", content: CUT_NUDGE }, { role: "assistant", content: [{ type: "text", text: "three" }] }]);
  ok(cut.messages.map((m) => textOf(m.content)).join("|") === "count|one, two,three", "…nor the host's own word that a reply was cut off at its length", cut);
}

// ================= what OpenRouter says of a key
{
  let data; const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ data }) }), ask = (d) => { data = d; return keyInfoOf(`http://127.0.0.1:${srv.port}`, KEY); };
  const a = await ask({ label: "sk-or-v1-ac8...123", limit: 20, limit_remaining: 15.5, usage: 4.5, limit_reset: "monthly", expires_at: null });
  ok(a.label === "sk-or-v1-ac8...123" && a.reset === "monthly" && a.limit === 20 && a.remaining === 15.5, "a key's name as OpenRouter's list has it, and when its limit starts again", a);
  const odd = []; for (const label of [KEY, `${KEY}...x`, `sk...${KEY.slice(3)}`, 5, "my key"]) odd.push(await ask({ label, limit: null, limit_reset: null }));
  ok(odd.every((x) => x && !("label" in x) && !("reset" in x)) && !JSON.stringify(odd).includes(KEY.slice(9, 30)), "…never a whole key, or any other form", odd);
  srv.stop(true);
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

{
  // (what's left on a key: the last asked holds, for every model with that key, and never for another key)
  mkdirSync(join(home, "store-keys"), { recursive: true });
  const dir = join(home, "store-keys"), K2 = KEY.slice(0, -6) + "zzzzzz", asks = [], S = new ModelStore(dir, { keyInfo: (_, key) => new Promise((r) => asks.push({ key, says: (remaining) => r({ limit: 10, remaining, usage: 0, expires: null, at: remaining }) })) });
  const left = (T = S) => T.list().map((x) => x.keyInfo?.remaining), a = S.add({ provider: "openrouter", model: "a/one", key: KEY });
  let p = S.refreshKey(a.id); asks[0].says(9); await p;
  S.add({ provider: "openrouter", model: "a/two", keyOf: a.id });
  ok(left().join() === "9,9", "a model that takes another's key has what's known of that key at once", left());
  const early = S.refreshKey(a.id), late = S.refreshKey(a.id); asks[2].says(2); await late; asks[1].says(5); await early;
  ok(left().join() === "2,2" && left(new ModelStore(dir)).join() === "2,2", "what's left on a key: the answer to the last asking holds, and for each model with that key", left());
  const old = S.refreshKey(a.id); S.add({ provider: "openrouter", model: "a/one", key: K2 }); p = S.refreshKey(a.id); asks[4].says(8); await p; asks[3].says(1); await old;
  const by = Object.fromEntries(S.list().map((x) => [x.model, x.keyInfo?.remaining]));
  ok(asks[4].key === K2 && by["a/one"] === 8 && by["a/two"] === 1, "…and an answer about a key that was replaced meanwhile isn't the new one's", by);
  const slow = S.refreshKey(a.id), t0 = performance.now(); await S.keysAsked(50); const ms = performance.now() - t0; asks[5].says(7); await slow;
  ok(ms >= 45 && ms < 1500, "…waited for no longer than said", ms);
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
  ok(tr.length === 2 && JSON.stringify(tr).includes("second") && one.length === 3 && /\[… cut\]/.test(JSON.stringify(one)), "trimSession: a person's message kept as parts is a cut point; one exchange too long keeps its messages, its tool results cut short", { tr: tr.length, one: one.length });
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
  const H0 = join(home, "hostdir");
  mkdirSync(H0, { recursive: true }); writeFileSync(join(H0, "open-models.json"), "secret");
  const shared = openTools("c", { ...T(false), hostDir: H0 }), strictT = openTools("c", { ...T(true), hostDir: H0 });
  const hr1 = await shared.call("read", { path: join(H0, "open-models.json") }, sig);
  const dot = await strictT.call("write", { path: ".bashrc", content: "evil" }, sig);
  const dot2 = await strictT.call("write", { path: "proj/.git/hooks/pre-commit", content: "evil" }, sig);
  ok(hr1.isError && /Sagebrush's own folder/.test(hr1.text) && dot.isError && dot2.isError && !existsSync(join(cwd, ".bashrc")), "the host's own folder is never reached by the FILE tools; strict mode refuses dotfiles (.bashrc, .git/hooks)", { hr1: hr1.text, dot: dot.text });
  const leak = await shared.call("run", { command: `base64 -w0 ${join(H0, "open-models.json")}` }, sig);
  ok(!leak.isError && Buffer.from(leak.text.split("\n")[0], "base64").toString() === "secret" && !(await strictT.call("run", { command: "true" }, sig)).text.includes("[exit"), "shared host: run CAN read the host's own folder (as the docs say: scrubbing isn't a boundary); strict mode has no run", leak.text.slice(0, 80));
}
});

// ================= a stand-in OpenAI-compatible server (OpenRouter's shape)
const seen = [];
let script = () => ({ text: "Hello!" }), gate = null;
const sse = (o) => {
  const chunks = [];
  const ch = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", ...(o.provider ? { provider: o.provider } : {}), choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
  const calls = o.calls ?? (o.call ? [o.call] : null);
  if (calls) chunks.push(ch({ role: "assistant", ...(o.text ? { content: o.text } : {}), tool_calls: calls.map((c, i) => ({ index: i, id: o.noIds ? undefined : `call_${seen.length}_${i}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) }), ch({}, "tool_calls"));
  else { for (const t of o.pieces ?? (o.text ? [o.text] : [])) chunks.push(ch({ role: "assistant", content: t, ...(o.annotations ? { annotations: o.annotations } : {}) })); chunks.push(ch({}, o.finish ?? "stop")); }
  if (o.error) return new Response(chunks.slice(0, -1).join("") + `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", error: o.error, choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }] })}\n\n`, { headers: { "content-type": "text/event-stream" } });
  chunks.push(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.001, ...(o.searches ? { server_tool_use_details: { web_search_requests: o.searches } } : {}) } })}\n\n`, "data: [DONE]\n\n");
  // (holds: what each piece waits for before it's sent)
  if (o.holds) return new Response(new ReadableStream({ async start(c) { try { for (const [i, x] of chunks.entries()) { await o.holds[i]; c.enqueue(new TextEncoder().encode(x)); } c.close(); } catch {} } }), { headers: { "content-type": "text/event-stream" } });
  return new Response(chunks.join(""), { headers: { "content-type": "text/event-stream" } });
};
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(req) {
    const u = new URL(req.url);
    if (req.method === "GET" && u.pathname === "/api/v1/key") return Response.json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5, expires_at: null } });
    if (req.method === "GET") return Response.json({ data: [] });
    const body = await req.json();
    seen.push({ auth: req.headers.get("authorization"), body });
    if (gate) await gate;
    const o = script(body, seen.length);
    if (o.status) return Response.json(o.error ?? { error: { message: "x" } }, { status: o.status, headers: o.headers ?? {} });
    return sse(o);
  },
});
const OR = `http://127.0.0.1:${server.port}/api/v1`;
const lastUser = (b) => textOf([...b.messages].reverse().find((m) => m.role === "user")?.content);

// ================= turns on the host
const work = join(home, "work");
const logs = [];
const events = (L) => L.after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean);
const finished = (L) => events(L).filter((e) => e.type === "turn_finished");
await part("steers after failure", async () => {
  // Send one correction before the tool's result goes back, one while that request is in flight.
  // Only the first is in the failing request. A partial answer to it is no receipt.
  const { createServer } = await import("node:http");
  let reply;
  const endpoint = createServer(async (req, res) => {
    if (req.method === "GET") return res.writeHead(404).end(); // (the catalogue: not there)
    let body = "";
    for await (const chunk of req) body += chunk;
    await reply(JSON.parse(body).messages, res);
  });
  await new Promise((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${endpoint.address().port}/api/v1`;
  const opts = { soon: { normal: 0 }, dir: join(home, "steers"), work, name: "host", port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: base }, log: () => {} };
  let H = startHost(opts);
  try {
    const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "A", key: KEY }).id;
    const other = H.chats.create("claude", "other").id;
    for (const agent of [false, true]) for (const restart of [false, true]) for (const how of ["no finish", "arguments", "reset", "502", "502 twice", "retry"]) {
      const name = `${agent ? "another agent" : "the person"}, ${how}${restart ? ", restart" : ""}`;
      const { id } = H.chats.create("open", name);
      H.chats.set(id, { model });
      const log = () => H.chats.get(id);
      const send = (key, text) => H.chats.send(id, { id: key, text, ...(agent ? { from: "docs", fromConversation: other } : { steer: true }) });
      const requests = [], sent = [];
      const retry = how === "retry", twice = how === "502 twice";
      let failed = 0;
      reply = async (messages, res) => {
        const n = requests.push(messages.map((m) => textOf(m.content)).join("\n"));
        const stream = (data) => res.writeHead(200, { "Content-Type": "text/event-stream" }).end(data);
        if (n === 1) {
          H.chats.send(id, { id: "waiting", text: "Ordinary message." });
          sent.push(send("early", "First correction."));
          const call = { name: "ls", args: { path: "." } };
          return stream(await sse(how === "arguments" ? { text: '{"name":"ls","arguments":{"path":"."}}' } : { call }).text());
        }
        if (n === 2) {
          sent.push(send("late", "Second correction."));
          if (restart && !twice) H.chats.paused = "restarting";
        }
        // The queued turn starts with the corrections. Refuse that whole turn too,
        // so the next message must reconstruct the order from the log.
        const ends = finished(log()).length;
        if (ends && (!twice || ends > 1)) return stream(await sse({ text: "Done." }).text());
        // The retry succeeds with the first correction. Only the second still needs an answer.
        if (retry && n === 3) return stream(await sse({ call: { name: "ls", args: { path: "." } } }).text());
        if (!ends) failed++;
        if (how === "reset") return res.destroy();
        if (how === "502" || twice || retry && n === 2) return res.writeHead(502, { "Content-Type": "application/json" }).end('{"error":{"message":"Busy"}}');
        const delta = { role: "assistant", content: "Part of an answer" };
        if (how === "arguments") delta.tool_calls = [{ index: 0, id: "cut", type: "function", function: { name: "read", arguments: '{"path":"' } }];
        stream(`data: ${JSON.stringify({ id: "cut", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
      };
      H.chats.send(id, { id: "first", text: "List the files." });
      await until(() => !H.chats.busy(), 15_000);
      const end = finished(log())[0]?.outcome;
      const read = events(log()).filter((e) => e.state === "read" && ["early", "late"].includes(e.id)).map((e) => e.id);
      if (restart) { H.stop(); H = startHost(opts); await until(() => !H.chats.busy(), 15_000); }
      H.chats.send(id, { id: "next", text: "Now what?" });
      await until(() => !H.chats.busy(), 15_000);
      const order = (s) => s?.match(/First correction\.|Second correction\.|Ordinary message\./g)?.join(" ");
      const expected = "First correction. Second correction. Ordinary message.";
      const next = requests[failed + (retry ? 2 : 1)];
      const right = sent.join() === "delivered,delivered" && requests[1]?.includes("First correction.") && !requests[1].includes("Second correction.") &&
        (!twice || finished(log())[1]?.outcome === "error") &&
        end === "error" && read.join() === (retry ? "early" : "") && order(next) === expected && order(requests.at(-1)) === expected &&
        (how !== "arguments" || next.includes(TEXT_CALL_NUDGE)) &&
        finished(log()).at(-1)?.outcome === "completed" && events(log()).filter((e) => e.type === "tool_call_started").length === (retry ? 2 : 1);
      ok(right, `${name}: both corrections go first, once, and only an answer counts as read`, { sent, end, read, failed, order: requests.map(order) });
      // (this row was red once in CI for a reason nobody could tell: what became of each message, and which turn had it, a line each)
      if (!right) for (const e of log().after(0, 100_000)) if (e.method !== "turn.event" || ["turn_started", "turn_finished"].includes(e.params.event.type))
        console.log(["    ", e.t, e.method, e.params.id ?? e.params.event?.type, e.params.state ?? e.params.event?.outcome, e.params.messages?.join("+")].filter(Boolean).join(" "));
    }
    // The host stopped before the model got the first message. An ordinary
    // message queued before two corrections must still come after them.
    {
      H.stop();
      const dir = join(home, "handover");
      H = startHost({ soon: { normal: 0 }, ...opts, dir: dir + "-before" });
      const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "A", key: KEY }).id;
      const { id } = H.chats.create("open", "handover");
      H.chats.set(id, { model });
      const l = H.chats.get(id), turn_id = "first";
      const message = (key) => l.append("chat.message", { id: "ap-" + key, author: "agent", from: "docs@studio", text: "Change-" + key });
      const receipt = (key, state) => l.append("chat.receipt", { id: "ap-" + key, turn_id, state });
      message("F");
      l.append("turn.event", { turn_id, agent: "open", event: { type: "turn_started" }, messages: ["ap-" + "F"], marks: true });
      receipt("F", "started");
      message("Q"); receipt("Q", "queued");
      for (const key of ["A", "B"]) { message(key); receipt(key, "delivered"); }
      cpSync(dir + "-before", dir, { recursive: true });
      const orders = [];
      reply = async (messages, res) => {
        orders.push(messages.map((m) => textOf(m.content)).join("\n").match(/Change-\w/g)?.join());
        res.writeHead(200, { "Content-Type": "text/event-stream" }).end(await sse({ text: "Done." }).text());
      };
      // (docs' host still works with this one: no link is made for it here)
      const { Chats } = await import("../src/chats/chats.ts"), unfit = Chats.prototype.unfit;
      Chats.prototype.unfit = () => null;
      try {
        const back = startHost({ soon: { normal: 0 }, ...opts, dir });
        await until(() => !back.chats.busy(), 15_000);
        back.chats.send(id, { id: "next", text: "Now what?" });
        await until(() => !back.chats.busy(), 15_000);
        back.stop();
      } finally { Chats.prototype.unfit = unfit; }
      ok(orders.length === 2 && orders.every((order) => order === "Change-F,Change-A,Change-B,Change-Q"), "the interrupted turn's message precedes its corrections, then the queue", orders);
    }
    // A correction was left unread. Copy the log while it starts its own turn,
    // including the interval before the model's session knows that turn.
    {
      H.stop();
      const dir = join(home, "recovered-start");
      H = startHost({ soon: { normal: 0 }, ...opts, dir });
      const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "A", key: KEY }).id;
      const other = H.chats.create("claude", "other").id;
      const { id } = H.chats.create("open", "recovered start");
      H.chats.set(id, { model });
      const l = H.chats.get(id), append = l.append, copies = new Map(), orders = [];
      const save = (at) => {
        const copy = dir + "-" + at;
        cpSync(dir, copy, { recursive: true });
        copies.set(at, copy);
      };
      l.append = function (...args) {
        if (args[1].event?.type === "turn_finished" && finished(l).length === 1) save("session");
        const e = append.apply(this, args);
        const at = e.params.state ?? e.params.event?.type;
        if (finished(l).length === 1 && (at === "started" && e.params.id === "A" || at === "turn_started" || at === "turn_info")) save(at);
        return e;
      };
      reply = async (messages, res) => {
        const stream = async (o) => res.writeHead(200, { "Content-Type": "text/event-stream" }).end(await sse(o).text());
        if (!finished(l).length) {
          if (orders.length) return stream({});
          orders.push("first");
          H.chats.send(id, { id: "A", text: "Change-A", steer: true });
          H.chats.send(id, { id: "B", text: "Change-B", from: "docs", fromConversation: other });
          return stream({ call: { name: "ls", args: { path: "." } } });
        }
        save("request");
        return stream({ text: "Done." });
      };
      H.chats.send(id, { id: "first", text: "List files." });
      await until(() => !H.chats.busy(), 15_000);
      const unread = events(l).filter((e) => e.state === "unread").map((e) => e.id);
      ok(unread.join() === "A,B", "the person's and the other agent's corrections return in send order", unread);
      save("completed");
      reply = async (messages, res) => {
        orders.push(messages.map((m) => textOf(m.content)).join("\n").match(/Change-\w/g)?.join() ?? "");
        res.writeHead(200, { "Content-Type": "text/event-stream" }).end(await sse({ text: "Done." }).text());
      };
      // A later answer moves the session on. Reopening must not write new
      // started receipts for the corrections, or act on old hosts' late ones.
      orders.length = 0;
      H.chats.send(id, { id: "next", text: "Change-N" });
      await until(() => !H.chats.busy(), 15_000);
      const starts = () => events(H.chats.get(id)).filter((e) => e.state === "started" && ["A", "B"].includes(e.id));
      const receipts = starts();
      H.stop();
      H = startHost({ soon: { normal: 0 }, ...opts, dir });
      await until(() => !H.chats.busy(), 15_000);
      ok(receipts.length === 2 && starts().length === 2, "reopening keeps the two original started receipts", starts());
      for (const r of receipts) H.chats.get(id).append("chat.receipt", r);
      H.stop();
      H = startHost({ soon: { normal: 0 }, ...opts, dir });
      await until(() => !H.chats.busy(), 15_000);
      H.chats.send(id, { id: "later", text: "Change-L" });
      await until(() => !H.chats.busy(), 15_000);
      ok(orders.join("|") === "Change-A,Change-B,Change-N|Change-A,Change-B,Change-N,Change-L",
        "two restarts after a later answer leave the recovered corrections in their original turn", orders);
      H.stop();
      for (const at of ["started", "turn_started", "turn_info", "request", "session", "completed"]) {
        if (!copies.has(at)) { ok(false, "copied after " + at); continue; }
        orders.length = 0;
        H = startHost({ soon: { normal: 0 }, ...opts, dir: copies.get(at) });
        await until(() => !H.chats.busy(), 15_000);
        const duplicate = H.chats.send(id, { id: "A", text: "Change-A", steer: true });
        H.chats.send(id, { id: "next", text: "Change-N" });
        await until(() => !H.chats.busy(), 15_000);
        const count = at === "completed" || at === "session" ? 1 : 2;
        ok(duplicate === "duplicate" && orders.length === count && (count === 1 || orders[0] === "Change-A,Change-B") &&
          orders.at(-1) === "Change-A,Change-B,Change-N", "restart at " + at + " keeps both corrections once and in order", { orders, duplicate });
        H.stop();
      }
    }
    // A send during shutdown, before the driver is stopped. The live turn
    // could still take a steer, but it must wait for the next host.
    {
      const dir = join(home, "stopping-steer");
      H = startHost({ soon: { normal: 0 }, ...opts, dir });
      const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }).id;
      const { id } = H.chats.create("open", "stopping");
      H.chats.set(id, { model });
      const driver = H.chats.openModels, stop = driver.stopAll.bind(driver);
      let late;
      driver.stopAll = () => {
        late = H.chats.send(id, { id: "late", text: "A late correction.", steer: true });
        stop();
      };
      H.chats.send(id, { id: "now", text: "One more." });
      H.stop();
      await until(() => !H.chats.busy(), 15_000);
      const receipts = events(H.chats.get(id)).filter((e) => e.id === "late" && e.state).map((e) => e.state);
      ok(late === "queued" && receipts.join() === "queued", "a correction as shutdown begins waits even when its turn could still take it", { late, receipts });
    }
    // Leave the provider in the middle of an answer. At every log boundary on
    // failure a new host must find each correction once, ahead of the queue.
    for (const how of ["error", "answered", "update", "shutdown", "stop", "twice", "empty", "thinking"]) for (const agent of [false, true]) {
      if (!agent && ["empty", "thinking"].includes(how)) continue;
      H.stop();
      const name = how + (agent ? "-agent" : "-person"), dir = join(home, name + "-steer");
      H = startHost({ soon: { normal: 0 }, ...opts, dir });
      const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "A", key: KEY }).id;
      const other = H.chats.create("claude", "other").id;
      const { id } = H.chats.create("open", name);
      H.chats.set(id, { model });
      const log = () => H.chats.get(id);
      const send = (key) => H.chats.send(id, { id: key, text: "Change-" + key, ...(agent ? { from: "docs", fromConversation: other } : { steer: true }) });
      const copies = [], requests = [], snapshots = how === "error" || how === "answered", queue = snapshots || how === "shutdown";
      const empty = how === "empty" || how === "thinking" || how === "twice";
      let resume = false, partial;
      reply = async (messages, res) => {
        const words = messages.map((m) => textOf(m.content)).join("\n");
        const n = requests.push(words.match(/Change-\w/g)?.join() ?? "");
        const stream = (data) => res.writeHead(200, { "Content-Type": "text/event-stream" }).end(data);
        if (resume || finished(log()).length) return stream(await sse({ text: "Done." }).text());
        if (n === 1) {
          if (queue) H.chats.send(id, { id: "q", text: "Change-Q" });
          if (snapshots) {
            const l = log(), append = l.append;
            l.append = function (...a) {
              const r = append.apply(this, a);
              if (requests.length === 1 && (how !== "error" || a[0] !== "chat.receipt")) return r;
              const copy = dir + "-" + copies.length;
              cpSync(dir, copy, { recursive: true });
              copies.push({ dir: copy, line: a[1]?.event?.type ?? a[1]?.state, onlyA: requests.length === 1 && a[1].id === "A" });
              return r;
            };
          }
          send("A");
          if (snapshots) send("B");
          return stream(await sse({ call: { name: "ls", args: { path: "." } } }).text());
        }
        if (snapshots && n === 2) H.chats.paused = "restarting";
        if (how === "answered") return stream(await sse({ text: "Both done." }).text());
        if (how === "twice") return stream(await sse({}).text());
        if (empty && n === 2) return stream(how === "empty" ? await sse({}).text() :
          (await sse({ text: "thinking", finish: "length" }).text()).replace('"content":', '"reasoning_content":'));
        if (empty || how === "error") return res.writeHead(502, { "Content-Type": "application/json" }).end('{"error":{"message":"Busy"}}');
        partial = res;
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write((await sse({ text: "x".repeat(600) }).text()).split("\n")[0] + "\n\n");
      };
      H.chats.send(id, { id: "first", text: "List files." });
      if (!empty && !snapshots) {
        await until(() => events(log()).some((e) => e.type === "text_delta"), 10_000);
        if (how === "update") { H.chats.paused = "restarting"; H.chats.interruptAll(); }
        else if (how === "shutdown") H.stop();
        else H.chats.interrupt(id);
        partial.end();
      }
      await until(() => !H.chats.busy(), 15_000);
      resume = true;
      const lines = events(log()), end = lines.findIndex((e) => e.type === "turn_finished");
      if (empty) {
        ok(!lines.slice(0, end).some((e) => e.id === "A" && e.state === "read") &&
          finished(log()).length === 2 && requests.at(-1) === "Change-A", name + ": a nudge that failed leaves the correction to try again", requests);
        continue;
      }
      if (how === "stop") {
        const sent = send("A");
        await until(() => !H.chats.busy(), 10_000);
        const states = events(log()).filter((e) => e.id === "A" && e.state).map((e) => e.state);
        ok(sent === "started" && states.includes("dropped") && states.at(-1) === "started" && requests.at(-1) === "Change-A", name + ": resending the dropped message gives it once", { sent, states, requests });
        continue;
      }
      const noted = (id) => lines.slice(0, end).some((e) => e.id === id && e.state === (how === "answered" ? "read" : "unread"));
      const before = noted("A") && (!snapshots || noted("B"));
      if (how !== "shutdown") H.stop();
      if (!snapshots) copies.push({ dir, line: how });
      const expected = snapshots ? "Change-A,Change-B,Change-Q" : queue ? "Change-A,Change-Q" : "Change-A";
      const replay = [];
      for (const copy of copies) {
        requests.length = 0;
        H = startHost({ soon: { normal: 0 }, ...opts, dir: copy.dir });
        await until(() => !H.chats.busy(), 15_000);
        H.chats.send(id, { id: "next", text: "Now what?" });
        await until(() => !H.chats.busy(), 15_000);
        replay.push([copy.line, copy.onlyA ? "Change-A,Change-Q" : expected, ...requests]);
        H.stop();
      }
      ok(before && replay.length && replay.every(([, want, first, next]) => first === want && next === want),
        name + ": corrections first, once, at every restart", { before, replay });
    }
    // A log from before a turn's end named the corrections left unread: one
    // whose turn has ended isn't given again by itself, whatever came since.
    // One whose turn the host's stop or a crash cut off is, as it was then.
    for (const [how, later] of [["error", 0], ["error", 1], ["error", 4], ["completed", 0], ["cut", 0], ["killed", 0]]) {
      H.stop();
      const at = { ...opts, dir: join(home, "old-log-" + how + later) };
      H = startHost(at);
      const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "A", key: KEY }).id;
      const { id } = H.chats.create("open", "old");
      H.chats.set(id, { model });
      const L = H.chats.get(id), asked = [];
      const event = (turn_id, event, more) => L.append("turn.event", { turn_id, agent: "open", event, ...more }, true);
      const turn = (n, text, inside = () => {}, end = "completed") => {
        L.append("chat.message", { id: "m" + n, author: "person", text, turn_id: "t" + n }, true);
        event("t" + n, { type: "turn_started" }, { messages: ["m" + n] });
        inside("t" + n);
        if (end === "error") event("t" + n, { type: "turn_error", message: "Busy", retryable: false });
        if (end === "cut") event("t" + n, { type: "turn_error", message: "The host stopped", code: "host_stopped", retryable: true });
        if (end !== "killed") event("t" + n, { type: "turn_finished", outcome: end === "cut" ? "error" : end });
      };
      turn(0, "List files.", (turn_id) => {
        L.append("chat.message", { id: "A", author: "person", text: "Change-A" }, true);
        for (const state of ["dispatching", "delivered"]) L.append("chat.receipt", { id: "A", state, turn_id }, true);
      }, how);
      for (let i = 1; i <= later; i++) turn(i, "Go on " + i);
      H.stop();
      reply = async (messages, res) => {
        asked.push(messages.map((m) => textOf(m.content)).join("\n").match(/Change-\w/g)?.join() ?? "");
        res.writeHead(200, { "Content-Type": "text/event-stream" }).end(await sse({ text: "done" }).text());
      };
      H = startHost(at);
      await new Promise((r) => setTimeout(r, 300));
      await until(() => !H.chats.busy(), 15_000);
      const itself = asked.length, twice = H.chats.send(id, { id: "A", text: "Change-A", steer: true });
      ok(itself === (how === "cut" || how === "killed" ? 1 : 0) && twice === "duplicate" && asked.length === itself, `an older host's log, a correction whose turn ended (${how}), ${later} turns after it: ${itself ? "given again once" : "nothing starts by itself"}`, { asked, twice });
    }
    // During an update the resumed request itself can take new corrections.
    // Those must follow the unanswered one from before the update.
    H.stop();
    const fresh = { ...opts, dir: join(home, "steer-onward") };
    H = startHost(fresh);
    const again = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "A", key: KEY }).id;
    const { id } = H.chats.create("open", "onward");
    H.chats.set(id, { model: again });
    const order = [];
    let held;
    reply = async (messages, res) => {
      const n = order.push(messages.map((m) => textOf(m.content)).join("\n").match(/Change-\w/g)?.join() ?? "");
      if (n <= 2) H.chats.send(id, { id: "s" + n, text: n === 1 ? "Change-A" : "Change-B", steer: true });
      if (n === 1) { held = res; return; }
      res.writeHead(200, { "Content-Type": "text/event-stream" }).end(await sse({ text: "done" }).text());
    };
    H.chats.send(id, { id: "first", text: "Write about trees." });
    await until(() => held);
    H.chats.paused = "restarting";
    H.chats.interruptAll();
    await until(() => !H.chats.busy());
    held.end();
    H.stop();
    H = startHost(fresh);
    await until(() => !H.chats.busy());
    ok(order[1] === "Change-A" && order.at(-1) === "Change-A,Change-B", "a correction during the resumed turn follows one from before the update", order);
  } finally { H.stop(); endpoint.close(); }
});

await part("turns on the host", async () => {
const H = startHost({ soon: { normal: 0 }, dir: join(home, "state"), name: "test host", work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: (s) => logs.push(s) });
ok(logs.some((l) => /\[open models\] strict by default[\s\S]*run is the person's per-model choice[\s\S]*can read Sagebrush's keys/.test(l)), "every start says the isolation plainly: strict by default, run a per-model choice that can read the keys");
const m = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "DeepSeek", key: KEY });
const newChat = (title, model = m.id) => { const c = H.chats.create("open", title); H.chats.set(c.id, { model }); return { id: c.id, L: H.chats.get(c.id) }; };

// A shorter context limits the conversation, independently of the tokens allowed for a reply.
{
  const ask = async (c, i) => {
    H.chats.send(c.id, { id: "q" + i, text: "question " + i });
    return await until(() => finished(c.L).length === i, 15_000) && finished(c.L).at(-1).outcome === "completed";
  };
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, "paragraph.txt"), "a line of text\n".repeat(420));
  for (const file of [true, false]) {
    const c = newChat(file ? "a file each time" : "long answers");
    const refused = [];
    let turns = 0, reads = 0, intact = true;
    script = (b) => {
      intact &&= lastUser(b).includes("question " + (turns + 1));
      if (JSON.stringify(b.messages).length > 32768 * 4) {
        refused.push(b.max_tokens);
        return { status: 400, error: { error: { message: "This model's maximum context length is 32768 tokens. You requested too many tokens in the messages." } } };
      }
      intact &&= b.max_tokens === 32000;
      if (file && b.messages.at(-1).role !== "tool") return { call: { name: "read", args: { path: "paragraph.txt" } } };
      if (file && textOf(b.messages.at(-1).content).includes("a line of text")) reads++;
      turns++;
      return { text: file ? "I read it." : "answer ".repeat(600) };
    };
    for (let i = 1; i <= 60; i++) if (!await ask(c, i)) break;
    const said = events(c.L).some((e) => e.type === "text_delta" && /left out/i.test(e.text));
    ok(intact && said && refused.join() === "32000,8192,2048" && turns === 60 && reads === (file ? 60 : 0), "60 turns in a 32k context, the limit learned once in this chat: " + (file ? "a file each time" : "600 words each time"), { intact, said, refused, turns, reads });
  }
  for (const error of [{ error: { code: "context_length_exceeded", message: "Invalid request" } }, { detail: "Prompt is too long" }, { error: { metadata: { raw: "Input exceeds the context window" } } }]) {
    const c = newChat("short context");
    script = () => ({ text: "previous ".repeat(4000) });
    for (let i = 1; i <= 3; i++) await ask(c, i);
    const sizes = [];
    script = (b) => {
      sizes.push([b.messages.length, b.max_tokens, lastUser(b)]);
      return b.messages.length > 2 ? { status: 400, error } : { text: "fits ".repeat(7200) };
    };
    const done = await ask(c, 4) && await ask(c, 5);
    const expected = [[8, 32000], [8, 8192], [8, 2048], [4, 32000], [4, 2048], [2, 32000], [2, 32000]];
    ok(done && JSON.stringify(sizes.map(([n, room]) => [n, room])) === JSON.stringify(expected) && sizes.every(([, , q], i) => q.includes(i === sizes.length - 1 ? "question 5" : "question 4")), "less each time, down to the question alone: " + JSON.stringify(error), sizes);
  }
  {
    const c = newChat("a read longer than the learned allowance");
    let reads = 0, reached = false, refused = 0;
    writeFileSync(join(work, "longer.txt"), "a longer line\n".repeat(600));
    script = (b) => {
      if (JSON.stringify(b.messages).length > 16_384) {
        refused++;
        return { status: 400, error: { error: "Too many input tokens" } };
      }
      if (!lastUser(b).includes("question 5")) return { text: "history ".repeat(905) };
      if (b.messages.at(-1).role === "tool") reached = textOf(b.messages.at(-1).content).includes("longer line");
      else if (!reads++) return { call: { name: "read", args: { path: "longer.txt" } } };
      return { text: "done" };
    };
    for (let i = 1; i <= 4; i++) await ask(c, i);
    ok(await ask(c, 5) && refused > 0 && reads === 1 && reached, "a learned limit never drops the latest tool result and repeats the question", { reads, reached, refused });
  }
  for (const read of [false, true]) {
    const c = newChat("shared limit"), attempts = [];
    script = () => ({ text: "previous ".repeat(400) });
    if (!read) await ask(c, 1);
    script = (b) => {
      const prompt = Math.ceil(JSON.stringify(b.messages).length / 4), total = prompt + b.max_tokens;
      const tool = b.messages.at(-1).role === "tool";
      attempts.push([b.max_tokens, b.messages.length, tool]);
      if (read && !tool) return { call: { name: "read", args: { path: "paragraph.txt" } } };
      if (total > 32768) return { status: 400, error: { error: { code: "context_length_exceeded", message: "Maximum context length is 32768 tokens. You requested " + total + " tokens (" + prompt + " in the messages, " + b.max_tokens + " in the completion)." } } };
      return { text: "fits" };
    };
    const done = await ask(c, read ? 1 : 2);
    ok(done && JSON.stringify(attempts) === JSON.stringify([...(read ? [[32000, 2, false]] : []), [32000, 4, read], [8192, 4, read]]), "a combined limit leaves the " + (read ? "file read" : "previous answer") + " intact", attempts);
  }
  {
    const local = H.models.add({ provider: "endpoint", base: OR, model: "local-32k", name: "Local", key: KEY });
    const c = newChat("a file late in the conversation", local.id), rooms = [];
    const content = " lorem".repeat(1500);
    let writing = false;
    script = (b) => {
      const prompt = Math.ceil(JSON.stringify(b.messages).length / 4) + Math.ceil(JSON.stringify(b.tools ?? []).length / 4);
      if (prompt + b.max_tokens > 32768) return { status: 400, error: { error: { message: `Maximum context length is 32768 tokens. You requested ${prompt + b.max_tokens} tokens (${prompt} in the messages, ${b.max_tokens} in the completion).` } } };
      rooms.push(b.max_tokens);
      if (!writing) return { text: "Here:" + " lorem".repeat(900) };
      if (b.messages.at(-1).role === "tool") return { text: "Written." };
      return { call: { name: "write", args: { path: "late.txt", content } }, cutcall: b.max_tokens < 1500 };
    };
    for (let i = 1; i <= 40; i++) if (!await ask(c, i)) break;
    writing = true;
    const done = rooms.length === 40 && await ask(c, 41), file = join(work, "late.txt");
    ok(done && rooms.every((n) => n >= 2048) && existsSync(file) && readFileSync(file, "utf8") === content, "a 32k context still leaves room to write a file after 40 answers", rooms);
  }
  {
    const c = newChat("only the question fits"), sizes = [];
    script = (b) => {
      sizes.push(b.max_tokens);
      if (lastUser(b).includes("question 1") && b.max_tokens > 1024) return { status: 400, error: { error: { message: `Maximum context length is 32768 tokens (31500 in the messages, ${b.max_tokens} in the completion).` } } };
      return { text: "ok" };
    };
    const done = await ask(c, 1) && await ask(c, 2);
    ok(done && sizes.join() === "32000,8192,2048,1024,32000", "a last resort for one long question leaves the next reply its full room", sizes);
  }
  for (const own of [false, true]) {
    const c = newChat("shared context", own ? H.models.add({ provider: "endpoint", base: OR, model: "own-32k", name: "Own", key: KEY }).id : m.id);
    let answered = 0, refused = 0, tries = 0, most = 0;
    script = (b) => {
      most = Math.max(most, ++tries);
      const input = Math.ceil(JSON.stringify([b.messages, b.tools]).length / 4), room = b.max_tokens;
      if (input + room > 32768) {
        refused++;
        const message = own
          ? `'max_tokens' or 'max_completion_tokens' is too large: ${room}. This model's maximum context length is 32768 tokens and your request has ${input} input tokens (${room} > 32768 - ${input}).`
          : `This endpoint's maximum context length is 32768 tokens. However, you requested about ${input + room} tokens (${input} of text input, ${room} in the output).`;
        return { status: 400, error: { error: { message } } };
      }
      answered++;
      tries = 0;
      return { text: "word ".repeat(1800) };
    };
    for (let i = 1; i <= 24; i++) if (!await ask(c, i)) break;
    ok(answered === 24 && refused && most <= 8, "24 answers when the shared limit names " + (own ? "max_tokens" : "text input and output"), { answered, refused, most });
  }
  for (const [status, error] of [[400, {}], [413, { error: { message: "Over budget" } }], [422, { detail: "The conversation is too long" }]]) {
    const c = newChat("size"), sizes = [];
    script = () => ({ text: "earlier ".repeat(900) });
    await ask(c, 1);
    script = (b) => {
      sizes.push([b.messages.length, b.max_tokens]);
      return b.messages.length > 2 || b.max_tokens > 1024 ? { status, error } : { text: "fits" };
    };
    const done = await ask(c, 2);
    ok(done && sizes.length <= 8 && sizes.some(([m, n]) => m === 4 && n === 2048) && sizes.filter(([, n]) => n === 1024).length === 1, "a size refusal without a breakdown (" + status + "): 1024 only after leaving out the earlier exchange", sizes);
    // (remembered only where it was the conversation's length)
    let next = 0;
    script = (b) => { next = b.messages.length; return { text: "ok" }; };
    await ask(c, 3);
    ok(status === 400 ? next === 6 : next < 6, status === 400 ? "left out for a refusal without a reason: the next turn has the whole conversation again" : "a conversation too long: the next turn begins with less of it", next);
  }
  {
    const c = newChat("no breakdown"), sizes = [];
    script = () => ({ text: "earlier" });
    await ask(c, 1);
    script = (b) => {
      sizes.push([b.messages.length, b.max_tokens]);
      return b.max_tokens > 8192 ? { status: 400, error: { error: { code: "context_length_exceeded" } } } : { text: "ok" };
    };
    const done = await ask(c, 2);
    ok(done && JSON.stringify(sizes) === "[[4,32000],[4,8192]]", "an ambiguous context error keeps the earlier answer if a smaller reply fits", sizes);
  }
  {
    const c = newChat("another error");
    const sizes = [];
    script = (b) => { sizes.push(b.max_tokens); return { status: 422, error: { error: { message: "Bad tool schema" } } }; };
    ok(!await ask(c, 1) && sizes.join() === "32000,2048", "a tool schema error is tried once more, with a small reply", sizes);
    // (in a conversation too: two requests, and nothing is left out)
    script = () => ({ text: "earlier ".repeat(700) });
    for (let i = 1; i <= 12; i++) await ask(c, i + 1);
    const tries = [];
    script = (b) => { tries.push([b.messages.length, b.max_tokens]); return { status: 400, error: { error: { message: "Invalid tool schema" } } }; };
    const failed = !await ask(c, 14);
    let messages = 0, twice = null;
    script = (b) => { messages = b.messages.length; twice = JSON.stringify(b.messages).split(/question 14\b/).length - 1; return { text: "fine" }; };
    ok(failed && tries.length === 2 && tries[0][0] === tries[1][0] && await ask(c, 15) && messages === tries[0][0] && twice === 1, "an error of another kind late in a conversation: two requests, both with all of it, as is the next turn's, which has the unanswered request beside its own", { tries, messages, twice });
  }
  // (what the person said is never left out for a refusal that isn't about its length, but for what a filter refused: the sum of what was said shows it)
  for (const own of [false, true]) for (const [what, refuse] of [
    ["a content filter", (b) => /shooting/i.test(JSON.stringify(b.messages)) && /total/.test(lastUser(b)) && { status: 400, error: { error: { code: "content_filter", message: "The prompt was flagged: it exceeds the content filter's limit" } } }],
    ["max_tokens must be between 1 and 1024", (b, m) => b.max_tokens > 1024 && { status: 400, error: { error: { message: m } } }],
    ["max_tokens cannot be greater than 1024", (b, m) => b.max_tokens > 1024 && { status: 400, error: { error: { message: m } } }],
    ["max_tokens is too high for this model", (b, m) => b.max_tokens > 1024 && { status: 400, error: { error: { message: m } } }],
    ["Too many tokens requested for completion. max_tokens must be between 1 and 1024.", (b, m) => b.max_tokens > 1024 && { status: 400, error: { error: { message: m } } }],
    ["Too many tokens requested. Your API key limits max_tokens to 1024.", (b, m) => b.max_tokens > 1024 && { status: 400, error: { error: { message: m } } }],
    ["Input must not exceed 1024", (b, m) => b.max_tokens > 1024 && { status: 422, error: { detail: [{ loc: ["body", "max_tokens"], msg: m }] } }],
    ["max_tokens must be less than or equal to 128", (b, m) => b.max_tokens > 128 && { status: 400, error: { error: { message: m } } }],
    ["a content filter: Request blocked: input exceeds toxicity threshold.", (b, m) => /shooting/i.test(JSON.stringify(b.messages)) && /total/.test(lastUser(b)) && { status: 400, error: { error: { message: m.slice(18) } } }],
    ["a content filter: Too much of the prompt is about weapons, over the limit", (b, m) => /shooting/i.test(JSON.stringify(b.messages)) && /total/.test(lastUser(b)) && { status: 400, error: { error: { message: m.slice(18) } } }],
  ]) {
    const c = newChat("a sum", own ? H.models.add({ provider: "endpoint", base: OR, model: "own-sum", name: "Own sum", key: KEY }).id : m.id);
    const sum = (b) => "$" + b.messages.filter((x) => x.role === "user").flatMap((x) => [...textOf(x.content).matchAll(/cost \$(\d+)/g)]).reduce((n, x) => n + Number(x[1]), 0);
    const tell = async (i, text) => { H.chats.send(c.id, { id: "s" + i, text }); return await until(() => finished(c.L).length === i, 15_000) && finished(c.L).at(-1).outcome === "completed"; };
    const answers = [], sizes = [];
    script = (b) => { sizes.push([b.messages.length, b.max_tokens]); const no = refuse(b, what); if (no) return no; const text = sum(b); answers.push(text); return { text }; };
    await tell(1, "Shooting cost $28. Remember that.");
    const second = await tell(2, "Editing cost $5. What was the total cost?");
    let asks = ""; script = (b) => { asks = lastUser(b); const text = sum(b); answers.push(text); return { text }; };
    const third = await tell(3, "And once more: how much is it together?");
    // (only the first says that it was a filter: the others' words aren't known for that, and the request is given again)
    const filter = what.startsWith("a content filter"), named = what === "a content filter";
    ok(second === !filter && third && answers.join() === (named ? "$28,$28" : filter ? "$28,$33" : "$28,$33,$33") && /filter refused what was written here just before this, so it isn't in your context\. If an answer needs it, say that it's missing/.test(asks) === named && !(named && /Editing/.test(asks)) && !events(c.L).some((e) => e.type === "text_delta" && /left out/i.test(e.text)), (named ? "what was refused isn't sent again, and the model is told that it misses something: " : "nothing said before is left out for ") + what, { asks, second, third, answers, sizes });
  }
  {
    // (what is long is counted in bytes: 3,000 Chinese characters can fill a small context)
    const c = newChat("Chinese"), sizes = [];
    script = () => ({ text: "长".repeat(3000) });
    await ask(c, 1);
    script = (b) => { sizes.push(b.messages.length); return b.messages.length > 2 ? { status: 400, error: { error: { message: "Prompt 超长" } } } : { text: "ok" }; };
    ok(await ask(c, 2) && sizes.at(-1) === 2, "3,000 Chinese characters are long enough to be left out", sizes);
  }
  for (const [n, message] of [[1024, "max_tokens must be between 1 and 1024"], [1024, "max_tokens cannot be greater than 1024"], [1500, "max_tokens: 32000 > 1500, which is the maximum allowed number of output tokens for some-model-405b"], [128, "`max_tokens` must be less than or equal to `128`".replace("`128`", "128")]]) {
    const c = newChat("a stated size"), sizes = [];
    script = (b) => { sizes.push(b.max_tokens); return b.max_tokens > n ? { status: 400, error: { error: { message } } } : { text: "ok" }; };
    ok(await ask(c, 1) && sizes.join() === "32000," + n, "a size stated as the limit is taken at once: " + message, sizes);
  }
  // (…also in a long conversation: all of it stays)
  for (const [n, message] of [[1024, "Too many tokens requested for completion"]]) {
    const c = newChat("a long one"), sizes = [];
    script = () => ({ text: "earlier ".repeat(4000) });
    for (let i = 1; i <= 3; i++) await ask(c, i);
    script = (b) => { sizes.push([b.messages.length, b.max_tokens]); return b.max_tokens > n ? { status: 400, error: { error: { message } } } : { text: "ok" }; };
    ok(await ask(c, 4) && await ask(c, 5) && sizes.at(-1)[0] === 10 && sizes.at(-1)[1] === n, "a refusal of the reply's size alone leaves nothing out of a long conversation: " + message, sizes);
  }
  // (the size of a reply is never read from a number that is something else: the status' code, a model's name)
  for (const [code, message] of [[400, "max_tokens is too large for this model"], ["relayed", "Provider returned error"], [undefined, "max_tokens is too high for llama-3.1-405b"], [undefined, "deepseek-r1-0528: max_tokens is too large"]]) {
    const c = newChat("a number"), sizes = [];
    const error = code === "relayed" ? { message, metadata: { raw: '{"error":{"code":400,"message":"max_tokens is too large"}}' } } : { message, code };
    script = (b) => { sizes.push(b.max_tokens); return b.max_tokens > 2048 ? { status: 400, error: { error } } : { text: "ok" }; };
    ok(await ask(c, 1) && sizes.join() === "32000,8192,2048", "a number that isn't the reply's size isn't taken for it: " + message, sizes);
  }
  // (words nobody knows, in a long conversation: the last 60,000 characters, this once, and it's said; its contents: never)
  for (const [message, less] of [["Nope, computer says no", true], ["This was flagged by our moderation", false], ["Invalid tool schema", false]]) {
    const c = newChat("unknown words"), sizes = [];
    script = () => ({ text: "earlier ".repeat(4000) });
    for (let i = 1; i <= 4; i++) await ask(c, i);
    script = (b) => { sizes.push([b.messages.length, b.max_tokens]); return JSON.stringify(b.messages).length > 90_000 ? { status: 400, error: { error: { message } } } : { text: "ok" }; };
    const done = await ask(c, 5), told = events(c.L).some((e) => e.type === "text_delta" && /left out/i.test(e.text)), n = sizes.length;
    let fifth = 0;
    script = (b) => { sizes.push([b.messages.length, b.max_tokens]); fifth = JSON.stringify(b.messages).split(/question 5\b/).length - 1; return { text: "ok" }; };
    await ask(c, 6);
    ok(done === less && told === less && n === (less ? 3 : 2) && sizes[1][0] === sizes[0][0] && (less ? sizes.at(-1)[0] > sizes[0][0] : sizes.at(-1)[0] === sizes[0][0]) && fifth === 1, (less ? "less of a long conversation, this once, and it's said: " : "nothing left out: ") + message, { done, told, sizes, fifth });
  }
  // (what an endpoint says in plain words is shown)
  for (const [error, words] of [["The model is asleep today", /The model is asleep today/], [{ error: "Nope: computer says no" }, /computer says no/], [{ detail: "Out of paper" }, /Out of paper/], [{ detail: [{ loc: ["body"], msg: "field required" }] }, /field required/]]) {
    const c = newChat("plain words");
    script = () => ({ status: 400, error });
    ok(!await ask(c, 1) && words.test(events(c.L).find((e) => e.type === "turn_error")?.message ?? ""), "the endpoint's own words are shown: " + JSON.stringify(error), events(c.L).find((e) => e.type === "turn_error"));
  }
  {
    // (a reply cut off right after a read: what was read stays, and the reply is made shorter)
    const c = newChat("cut after a read", H.models.add({ provider: "endpoint", base: OR, model: "own-8k", name: "Own 8k", key: KEY }).id);
    writeFileSync(join(work, "nine.txt"), "nine thousand\n".repeat(640));
    let cut = false, whole = false, sizes = [];
    script = (b) => {
      const has = b.messages.some((x) => x.role === "tool" && textOf(x.content).includes("nine thousand"));
      const input = Math.ceil(JSON.stringify([b.messages, b.tools]).length / 4), at = has || cut ? 1024 + input : 0;
      sizes.push([b.messages.length, b.max_tokens, has]);
      if (!has && !cut) return { call: { name: "read", args: { path: "nine.txt" } } };
      if (cut && b.max_tokens > 1024) return { status: 400, error: { error: { message: `maximum context length is ${at} tokens, you asked for ${input + b.max_tokens}` } } };
      if (!cut) { cut = true; return { text: "It begins ", finish: "length" }; }
      whole = has;
      return { text: "and ends." };
    };
    ok(await ask(c, 1) && whole, "a reply cut off after a read goes on with what was read", sizes);
  }
  for (const [name, message] of [["a key", (p, n) => `max_tokens (${n}) is more than your API key's tier has left beside this prompt`], ["a model", (p, n) => `the model was not found to have room: maximum completion tokens is ${Math.max(0, 32768 - p)}`],
    ["a model token limit", (p, n) => `Invalid request: Your request exceeded model token limit: 32768 (requested: ${p + n})`], ["Chinese words", () => "Prompt 超长"], ["inputs in three digits", (p) => `\`inputs\` must have less than 768 tokens. Given: ${p}`]]) {
    const c = newChat("other words"); let answered = 0, tries = 0, most = 0;
    script = (b) => {
      most = Math.max(most, ++tries);
      const input = Math.ceil(JSON.stringify([b.messages, b.tools]).length / 4);
      if (input + b.max_tokens > 32768) return { status: 400, error: { error: { message: message(input, b.max_tokens) } } };
      answered++; tries = 0;
      return { text: "word ".repeat(1800) };
    };
    for (let i = 1; i <= 24; i++) if (!await ask(c, i)) break;
    ok(answered === 24 && most <= 8, "24 answers when a refusal for its size names " + name, { answered, most });
  }
  for (const message of [
    "max_tokens is too large: this model supports at most 1024 completion tokens",
    "max_tokens is too large. The maximum output is 1024 tokens for this context window.",
    "max_tokens must be less than or equal to 1024",
    "max_tokens is too large: this model supports at most 1,024 completion tokens",
  ]) {
    const c = newChat("output only"), sizes = [];
    script = (b) => {
      sizes.push([b.messages.length, b.max_tokens]);
      if (!lastUser(b).includes("question 3") && b.max_tokens > 1024) return { status: 400, error: { error: { message } } };
      return { text: "earlier answer" };
    };
    const done = await ask(c, 1) && await ask(c, 2) && await ask(c, 3);
    ok(done && JSON.stringify(sizes) === "[[2,32000],[2,1024],[4,32000],[4,1024],[6,32000]]", "an explicit output cap below 2048 leaves all earlier answers intact: " + message, sizes);
  }
  // Here even 60,000 characters can be too much. A shorter prompt has the normal reply allowance again.
  for (const message of [
    "This endpoint's maximum context length is 16384 tokens. Please reduce the length of the messages or completion.",
    "The maximum context length of this model is 16384 tokens. Your request has 19000 input tokens.",
    "This model's maximum context length is 16384 tokens. However, you requested too many tokens in the messages.",
    "request exceeds the available context size",
  ]) {
    const c = newChat("16k"), sizes = [];
    let answered = 0, full = true, intact = true;
    script = (b) => {
      const n = JSON.stringify(b.messages).length;
      intact &&= lastUser(b).includes("question " + (answered + 1));
      if (n > 16384 * 3) {
        sizes.push(n);
        return { status: 400, error: { error: { message } } };
      }
      full &&= b.max_tokens === 32000;
      answered++;
      return { text: "sentence ".repeat(1500) };
    };
    for (let i = 1; i <= 9; ++i) if (!await ask(c, i)) break;
    ok(answered === 9 && intact && full && sizes.length > 0 && sizes.length <= 4, "nine turns with a 16k context: " + message, { answered, intact, full, sizes });
  }
  {
    const c = newChat("credit restored"), sizes = [];
    script = (b) => {
      sizes.push(b.max_tokens);
      if (sizes.length === 1) return { status: 400, error: { error: { code: "context_length_exceeded", message: "33000 tokens (1000 in the messages, 32000 in the completion)." } } };
      if (sizes.length === 2) return { status: 402, error: { error: { message: "You can only afford 8 tokens" } } };
      return { text: "ok" };
    };
    const done = await ask(c, 1) && await ask(c, 2);
    ok(done && sizes.join() === "32000,8192,8,32000", "a temporary credit limit after a combined limit ends with the turn", sizes);
  }
  {
    const c = newChat("short reply"), sent = [];
    script = () => ({ text: "previous ".repeat(9000) });
    await ask(c, 1);
    script = (b) => {
      sent.push(b);
      return b.max_tokens > 8192 ? { status: 400, error: { error: { message: "max_tokens is too large. The maximum output is 8192 tokens for this context window." } } } : { text: "short" };
    };
    const done = await ask(c, 2);
    ok(done && sent.length === 2 && sent[1].max_tokens === 8192 && JSON.stringify(sent[0].messages) === JSON.stringify(sent[1].messages) && JSON.stringify(sent[1].messages).includes("previous "), "a reply limit leaves the earlier messages intact");
  }
  {
    const c = newChat("saved answer"), stub = "test-only-value-do-not-keep-" + "x".repeat(64);
    const driver = H.chats.openModels;
    const prev = driver.o.secrets;
    driver.o.secrets = () => [stub];
    try {
      const text = "a".repeat(59_970) + stub + "b".repeat(150_000) + stub + "c".repeat(29_970);
      driver.keepSession(c.id, "model", [{ role: "user", content: "ask" }, { role: "assistant", content: [{ type: "text", text }] }]);
      const saved = readFileSync(join(home, "state", "chats", c.id, "agent", "openmodel-session.json"), "utf8");
      ok(saved.includes("middle of answer") && !saved.includes("test-only") && !saved.includes("xxxxxxxx"), "scrub before shortening a saved answer");
    } finally { driver.o.secrets = prev; }
  }
}


{
  script = (b, n) => (b.messages.some((x) => x.role === "tool") ? { text: "I wrote hello.txt." } : { call: { name: "write", args: { path: "hello.txt", content: "hi there" } } });
  const { id, L } = newChat("write");
  H.chats.send(id, { id: "m1", text: "write hello.txt, as @package.json and @~/x say" });
  ok(await until(() => finished(L).length === 1), "(a turn)");
  ok(lastUser(seen.at(-1).body).startsWith("write hello.txt, as @package.json and @~/x say") && seen.at(-1).body.messages.filter((m) => m.role === "user").length === 1, "a text goes to the model as it is, with nothing beside it", seen.at(-1).body.messages.filter((m) => m.role === "user"));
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
  ok(!sw.some((x) => x.role === "tool" || x.tool_calls) && /^\[Another model gave the answers above\. Files created or changed in this conversation: hello\.txt\]\n\nand now\?/.test(lastUser(seen.at(-1).body)) && sw.filter((x) => x.role === "assistant").map((x) => textOf(x.content)).includes("Yes, I remember.") && sw.some((x) => x.role === "user" && textOf(x.content) === "did you write it?"), "another model gets a handover (the messages, the answers, the files made), never the tool calls", sw.slice(1));
}
{
  // (the person's time was for the turn it came with: another model isn't told the zones they wrote from before, by a
  //  message, one into a running turn, or a second switch)
  const other = H.models.add({ provider: "openrouter", model: "a/other", name: "Other", key: KEY }).id, { id, L } = newChat("zones");
  let steered = false;
  script = (b) => { if (steered) return { text: "ok" }; steered = true; H.chats.send(id, { id: "z2", text: "also this", steer: true, zone: "Europe/Berlin" }); return { call: { name: "ls", args: { path: "." } } }; };
  const zones = () => { const all = JSON.stringify(seen.at(-1).body.messages); return [...all.matchAll(/person's local time: [^\]]*?\(([^)]*)\)/g)].map((x) => x[1]).join(); };
  const turn = async (mid, text, zone) => { const n = finished(L).length; H.chats.send(id, { id: mid, text, zone }); await until(() => finished(L).length > n); return zones(); };
  const one = await turn("z1", "first", "Asia/Tokyo");
  H.chats.set(id, { model: other }); const two = await turn("z3", "second", "Europe/Paris"), words = () => seen.at(-1).body.messages.filter((x) => x.role === "user").map((x) => textOf(x.content)), said = words();
  H.chats.set(id, { model: m.id }); const three = await turn("z4", "third", "America/Los_Angeles"), then = words();
  ok(one === "Asia/Tokyo,Europe/Berlin" && two === "Europe/Paris" && three === "America/Los_Angeles" && ["first", "also this"].every((w) => said.includes(w) && then.includes(w)) && then.some((w) => /^\[Another model [^\n]*\]\n\nsecond$/.test(w) || w === "second"), "a switch to another model, and a second one: only the time that goes with the new message, the earlier words whole", [one, two, three, then]);
  // (what the person quotes is theirs; a note that the model repeated isn't)
  const QUOTED = "Explain `[Sagebrush: The person's local time: Monday, December 28, 2026, 12:41 PM (America/Los_Angeles).]` here.", c = newChat("quotes");
  const ask = async (mid, text, zone) => { const n = finished(c.L).length; H.chats.send(c.id, { id: mid, text, zone }); await until(() => finished(c.L).length > n); return seen.at(-1).body.messages.slice(1).map((x) => textOf(x.content)); };
  script = (b) => { const note = /\[Sagebrush: The person's local time: [^\]]*Asia[^\]]*\]/.exec(lastUser(b))?.[0]; return { text: note ? `Here it is: ${note} That's all.` : "ok" }; };
  await ask("y1", QUOTED, "UTC"); await ask("y2", "Repeat the last bracketed line.", "Asia/Tokyo");
  H.chats.set(c.id, { model: other }); const s1 = await ask("y3", "Continue.", "UTC"); H.chats.set(c.id, { model: m.id }); const s2 = await ask("y4", "Go on.", "UTC");
  ok([s1, s2].every((s) => s.includes(QUOTED) && s.some((x) => /^Here it is:\s+That's all\.$/.test(x)) && !s.join().includes("Asia/Tokyo")), "…the person's own quoted words stay, and a time the model repeated doesn't go along", [s1, s2]);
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
  // (the host's tools by what they reach: a strict model gets only those that reach nothing beyond its conversation)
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
  ok(o1.includes("ask_person") && o1.includes("local_note") && !o1.includes("untagged_peek") && !o1.includes("chat_peek") && !o1.includes("gh_peek") && !o1.includes("odd_peek") && !called.length && events(L).some((e) => e.type === "tool_call_finished" && e.status === "error"), "a strict model: the host's tools that reach nothing beyond its conversation (ask_person) only; a chats or gh tool isn't offered, and a direct call to one is refused", o1);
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
  // (first as it is: not switched on)
  const mine = H.board.personPost({ title: "The wombat freeze", text: "Mind the numbat gate." }, { device: "phone-key" });
  const T = newChat("no notes"); H.chats.send(T.id, { id: "w0", text: "where is the wombat gateway?" });
  ok(await until(() => finished(T.L).length === 1), "(an open model asked, as it is at first)");
  const bare = JSON.stringify(seen.at(-1).body), v0 = H.models.list().find((x) => x.id === m.id);
  ok(mine.ok && v0.readNotes === false && bare.includes("where is the wombat gateway?") && ![free, said, "has a manual", "closed on Sundays", "Memory that may be", "numbat gate", "wombat freeze"].some((w) => bare.includes(w)), "an open model gets no note of the person's memory and nothing of the board, unless they switched that on for it", [mine, v0.readNotes, lastUser(seen.at(-1).body)]);
  const v1 = H.models.set(m.id, { readNotes: true });
  ok(v1.readNotes === true && v1.warnings.join() === NOTES_WARNING, "switched on: with its warning", v1.warnings);
  H.chats.set(c.id, { agent: "open", model: m.id });
  H.chats.send(c.id, { id: "w2", text: "where is the wombat gateway?" });
  ok(await until(() => finished(L).length === 2), "(the conversation given to an open model)");
  const body = JSON.stringify(seen.at(-1).body), asOpen = await all();
  ok(asClaude.join().includes(priv) && asClaude[5].includes("secret-care") && events(L).some((e) => e.type === "text_delta" && e.text.includes(priv)), "(Claude Code has the private notes)", asClaude);
  ok([free, said].every((n) => lastUser(seen.at(-1).body).includes(n)) && !body.includes("gateway is internal"), "a conversation switched to an open model: the matching notes come again (the person's decisions too, which it has nowhere else), without the private ones", lastUser(seen.at(-1).body));
  ok(body.includes("Mind the numbat gate."), "…and the person's post on the board", lastUser(seen.at(-1).body));
  H.models.set(m.id, { readNotes: false }); const Z = newChat("no notes again"); H.chats.send(Z.id, { id: "w3", text: "where is the wombat gateway?" });
  ok(await until(() => finished(Z.L).length === 1) && !JSON.stringify(seen.at(-1).body).includes("has a manual") && !JSON.stringify(seen.at(-1).body).includes("numbat gate"), "switched off again: none");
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
  H.chats.set(c.id, { agent: "claude" }); H.chats.send(c.id, { id: "w4", text: "where is the wombat gateway?" });
  ok(await until(() => finished(L).length === 3) && events(L).some((e) => e.turn === finished(L)[2].turn && e.type === "text_delta" && e.text.includes(free)), "Claude Code gets them as ever", events(L).slice(-4));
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
  ok(used?.served === undefined, "…who ran it isn't said where OpenRouter doesn't say", used);
  script = (b) => (b.messages.at(-1)?.role === "tool" ? { text: "done", provider: "Second Cloud" } : { call: { name: "ls", args: { path: "." } }, provider: "First\u0007 Cloud" });
  const Y = newChat("served"); H.chats.send(Y.id, { id: "w1b", text: "look" }); await until(() => finished(Y.L).length === 1);
  ok(events(Y.L).findLast((e) => e.type === "turn_usage")?.served?.join() === "First Cloud,Second Cloud", "the companies whose computers answered are kept with the turn's use", events(Y.L).findLast((e) => e.type === "turn_usage"));
  ok(used?.models?.[0]?.searches === 2 && used.models[0].est_usd === undefined, "the meter counts the two searches once, both covered by the reported charge", used);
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
  ok(ce?.code === "credit_limit" && /key's own credit limit is used up/.test(ce.message) && seen.length - n0 === 1, "a key's credit limit: said in words, code credit_limit, never retried", ce);
  // (the account's balance is told apart from the key's limit)
  script = () => ({ status: 402, error: { error: { code: 402, message: "Insufficient credits", metadata: { limit_source: "openrouter_credits" } } } });
  const asksK = H.models.refreshKey, askedK = []; H.models.refreshKey = async (id) => { askedK.push(id); };
  const b2 = newChat("balance"); H.chats.send(b2.id, { id: "k2", text: "hi" }); await until(() => finished(b2.L).length === 1); H.models.refreshKey = asksK;
  const ne = events(b2.L).find((e) => e.type === "turn_error");
  ok(ne?.code === "no_credits" && /account is low on credits/.test(ne.message) && /isn't the key's limit/.test(ne.message) && askedK.length === 1, "an account low on credits: said in words of its own, code no_credits, and what's left is asked again", [ne, askedK]);
  // (which it is, only if OpenRouter says so; and another provider's 402 is none of OpenRouter's credit)
  const own = H.models.add({ provider: "endpoint", base: H.models.get(m.id).base, model: "own-7b" }).id, afford = "This request requires more credits, or fewer max_tokens. You requested up to 32000 tokens, but can only afford 12.";
  let i402 = 0;
  for (const [message, code, on, limit_source, raw, behind] of [[`${afford} To increase, visit https://openrouter.ai/settings/keys and create a key with a higher total limit`, "credit_limit"], [`${afford} To increase, visit https://openrouter.ai/settings/credits and add more credits`, "no_credits"], ["Something", "no_credits", "", "openrouter_credits"], ["Your account is out of credits", "no_credits"], ["This request exceeds the in-flight budget", "no_credits", "", "openrouter_credits"],
    [afford, "credit"], ["Your account or API key has insufficient credits", "credit"], ["Insufficient credits on your plan", "open_model", own], ["This key's credit limit is used up: see https://openrouter.ai/settings/keys", "open_model", own], ["Provider returned error", "open_model", "", "", "Insufficient Balance"], ["Insufficient balance", "open_model", "", "", "", "Acme"],
    ["This API key has reached its credit limit.", "credit_limit"], ["Your account or API key credit limit was reached.", "credit"], ["Provider returned error", "open_model", "", "", "OpenRouter says: Please retry"], ["Maximum in-flight requests exceeded", "open_model", "", "", "", "Acme"]]) {
    script = () => ({ status: 402, error: { error: { code: 402, message, metadata: { ...(limit_source ? { limit_source } : {}), ...(raw ? { raw, provider_name: "P" } : behind ? { provider_name: behind } : {}) } } } });
    const n1 = seen.length, x = newChat(`credit${++i402}`, on || undefined); H.chats.send(x.id, { id: `kk${i402}`, text: "hi" }); await until(() => finished(x.L).length === 1, 30_000);
    const e = events(x.L).find((v) => v.type === "turn_error");
    if (/in-flight/.test(message)) ok(seen.length - n1 === 1 && !events(x.L).some((v) => v.phase === "credit"), "one request over the whole budget: not waited for, nor asked again", seen.length - n1);
    ok(e?.code === code && (!/^(credit|open_model)$/.test(code) || e.message.includes(raw || message)), `HTTP 402 "${message.slice(-60)}"${on ? " from an endpoint of the person's own" : ""}: ${code}`, e);
  }
  // (a key's limit that isn't money; and errors once the reply has begun, so inside HTTP 200)
  for (const [i, [status, error, code, half]] of [[403, { code: 403, message: "API key rate limit exceeded" }, "open_model"], [200, { code: 402, message: "Insufficient credits", metadata: { limit_source: "openrouter_credits" } }, "no_credits", true], [200, { code: 403, message: "Key limit exceeded (total limit). Manage it using https://openrouter.ai/settings/keys" }, "credit_limit", true],
    [200, { code: 402, message: "This request would exceed your available credits given your current in-flight requests." }, "credit_busy", true], [200, { code: 402, message: "Insufficient credits", metadata: { provider_name: "P" } }, "open_model", true],
    [403, { code: 403, message: "API key limit exceeded: 100 requests per minute" }, "open_model"], [403, { code: 403, message: "Your account or API key credit limit was reached." }, "credit"], [200, { code: 403, message: "API key daily limit of 1000 tokens exceeded" }, "open_model", true], [403, { code: 403, message: "API key daily limit exceeded: too many requests" }, "open_model"],
    [200, { code: 402, message: "OpenRouter says: Please retry", metadata: { provider_name: "P" } }, "open_model", true], [200, { code: 402, message: "Maximum in-flight requests exceeded", metadata: { provider_name: "P" } }, "open_model", true], [200, { code: 401, message: "User not found." }, "key_refused", true],
    // (a provider's 401 isn't the person's key refused)
    [401, { code: 401, message: "Unauthorized", metadata: { provider_name: "P" } }, "open_model"], [401, { code: 401, message: "Provider returned error", metadata: { raw: "Unauthorized", provider_name: "P" } }, "open_model"], [200, { code: 401, message: "Provider returned error", metadata: { raw: "Unauthorized", provider_name: "P" } }, "open_model", true], [401, { code: 401, message: "User not found." }, "key_refused"]].entries()) {
    script = () => (half ? { text: "Half of the", error } : { status, error: { error } });
    const n1 = seen.length;
    const x = newChat(`mid${i}`); H.chats.send(x.id, { id: `mid-${i}`, text: "hi" }); await until(() => finished(x.L).length === 1, 30_000);
    const e = events(x.L).find((v) => v.type === "turn_error"), said = events(x.L).filter((v) => v.type === "text_delta").map((v) => v.text).join("");
    ok(e?.code === code && said === (half ? "Half of the" : ""), `${half ? "in the middle of a reply" : `HTTP ${status}`}, "${error.message.slice(0, 50)}": ${code}`, [e, said]);
    if (error.code === 401) ok(seen.length - n1 === 1 && (code === "key_refused" ? e?.kind === "signin" : e?.kind === "unknown" && / \(P\) failed: Unauthorized\. HTTP 401\. Tried 1 time /.test(e.message) && !/overloaded/.test(e.message)), `…${code === "key_refused" ? "as not signed in" : "the provider's failure in words, with its name, and nothing of a key or of being overloaded"}, asked once`, [e, seen.length - n1]);
  }
  // (a 401 is over there, whatever its words are and whatever wait it asks for: named, or the person's key; also on a free model)
  { const free = H.models.add({ provider: "openrouter", model: "a/named:free", name: "Named", key: KEY }); let i = 0;
    for (const model of [undefined, free.id]) for (const [message, raw, inside] of [["Provider returned error", "Failed to fetch access token (401 Unauthorized)"], ["Provider returned error", "connection error: fetch failed. HTTP 503. Tried 3 times over 2 s."], ["API key rate limit exceeded"], ["Unauthorized: privacy policy not accepted"], ["Provider returned error", "You hit your usage limit. See authentication and rate limits."], ["The free version of X is rate-limited right now."], ["Bad gateway", undefined, 502], ["Slow down", undefined, 429]]) for (const [half, named] of inside ? [[false, true]] : [[false, true], [true, true], [false, false]]) {
      const error = { code: inside ?? 401, message, ...(named ? { metadata: { provider_name: "P", ...(raw ? { raw } : {}) } } : {}) };
      script = () => (half ? { text: "Half of the", error } : { status: 401, headers: { "retry-after": "0.01" }, error: { error } });
      const n1 = seen.length, x = newChat(`w401-${++i}`, model); H.chats.send(x.id, { id: `w401-${i}`, text: "hi" }); await until(() => finished(x.L).length === 1, 30_000);
      const e = events(x.L).find((v) => v.type === "turn_error");
      ok(seen.length - n1 === 1 && (named ? e?.code === "open_model" && e.kind === "unknown" && e.message.includes(`(P) failed: ${raw ?? message}`) && /HTTP 401\. Tried 1 time over \d+ s\.$/.test(e.message) : e?.code === "key_refused" && e.kind === "signin") && e.retryAt === undefined, `a 401${named ? " of a provider's" : ""}${half ? " in the middle of a reply" : ""}${model ? ", a free model" : ""}, "${(raw ?? message).slice(0, 40)}"${inside ? ` (${inside} inside)` : ""}: ${named ? "its failure, with its name" : "the key refused"}, asked once`, [e, seen.length - n1]);
    }
    H.models.remove(free.id); }
  { let e = ""; try { H.models.add({ provider: "openrouter", model: "x/y", key: `${KEY.slice(0, 30)} ${KEY.slice(30)}` }); } catch (x) { e = x.message; } ok(/a space or a line break/.test(e), "a key with a space in it: said so", e); }
  for (const x of ["\u200b", "\u2014", "\u00e9"]) { let e = ""; const n = H.models.list().length; try { H.models.add({ provider: "openrouter", model: "x/y", key: KEY.slice(0, 30) + x + KEY.slice(30) }); } catch (y) { e = y.message; } ok(/no key has/.test(e) && !e.includes(KEY.slice(4, 14)) && H.models.list().length === n, `a key with U+${x.codePointAt(0).toString(16)} in it isn't kept, and nothing of it is said`, e); }
  { // (which models have the same key, said without a word of any key)
    const twin = `${KEY.slice(0, -12)}ABCDEFGH${KEY.slice(-4)}`, a1 = H.models.add({ provider: "openrouter", model: "twin/one", key: twin }), a2 = H.models.add({ provider: "openrouter", model: "twin/two", key: twin }), v = (id) => H.models.list().find((x) => x.id === id);
    ok(v(m.id).key === a1.key && v(m.id).keyAs !== v(a1.id).keyAs && v(a2.id).keyAs === a1.id && v(own).keyAs === undefined && !JSON.stringify(H.models.list()).includes(twin.slice(-8)), "two keys with the same last four characters are told apart, and one key's models known as that", H.models.list().map((x) => [x.model, x.key, x.keyAs]));
    for (const id of [a1.id, a2.id, own]) H.models.remove(id); }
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
  // Inspect both the saved Pi messages and the next request to the stand-in.
  const ls = { name: "ls", args: { path: "." } }, bad = { name: "read", args: { path: "missing-loop.txt" } };
  const reasonInChat = (L, reason) => events(L).some((e) => e.type === "text_delta" && e.text.includes("I stopped: " + reason));
  const after = async (name, replies, tools, summary, check = () => true) => {
    const { id, L } = newChat(name);
    let i = 0;
    script = () => replies(i++);
    H.chats.send(id, { id: "repeat", text: "begin here" });
    await until(() => finished(L).length === 1, 20_000);
    const saved = JSON.parse(readFileSync(join(home, "state", "chats", id, "agent", "openmodel-session.json"), "utf8")).messages;
    const calls = saved.flatMap((m) => m.role === "assistant" ? m.content.filter((c) => c.type === "toolCall") : []);
    const results = saved.filter((m) => m.role === "toolResult");
    const note = textOf(saved.at(-1).content);
    script = () => ({ text: "new answer" });
    H.chats.send(id, { id: "different", text: "a different task" });
    const ended = await until(() => finished(L).length === 2);
    const sent = seen.at(-1).body.messages, asked = sent.flatMap((m) => m.tool_calls ?? []), got = sent.filter((m) => m.role === "tool");
    const ending = summary ? summary.test(note) && (saved.at(-1).role === "user" || !note.includes("\n"))
      : saved.at(-1).role === "toolResult" && sent.at(-2).role === "tool";
    ok(ended && calls.map((c) => c.name).join() === tools && calls.length === results.length && calls.every((c, j) => c.id === results[j].toolCallId)
      && ending && textOf(saved[0].content).includes("begin here") && check(saved, results, L)
      && asked.length === calls.length && got.length === asked.length && asked.every((c, j) => c.id === got[j].tool_call_id && textOf(got[j].content) === textOf(results[j].content))
      && !sent.some((m, j) => m.role === "assistant" && sent[j - 1]?.role === "assistant")
      && textOf(sent.at(-2).content) === note && sent.at(-1).role === "user" && textOf(sent.at(-1).content).endsWith("a different task"),
      "after " + name + ", keep the matching calls and results and end with the new task", { n: calls.length, note, roles: sent.map((m) => m.role) });
  };
  await after("a long batch of failures", () => ({ calls: [...Array(12).fill(bad), ls] }), "read,ls", /read.*3 times.*same error.*9 more/,
    (_, r) => r[0].isError && textOf(r[0].content).includes("missing-loop.txt") && textOf(r[1].content).includes("Not run"));
  await after("a long batch of identical requests", () => ({ calls: Array(12).fill(ls) }), "ls", /ls.*5 times.*same result.*7 more/,
    (_, r) => !r[0].isError && textOf(r[0].content).includes("hello.txt"));
  await after("a sentence with every call", (i) => ({ text: "Trying again " + i, call: ls }), "ls", /ls.*5 times.*same result/,
    (s) => s.filter((m) => textOf(m.content).includes("Trying again")).length === 1 && !s.some((m, i) => m.role === "assistant" && s[i - 1]?.role === "assistant"));
  await after("a repeated call", (i) => ({ call: i ? ls : { name: "read", args: { path: "hello.txt" } } }), "read,ls", /ls.*5 times.*same result/,
    (_, r, L) => textOf(r[0].content).includes("hi there") && textOf(r[1].content).includes("hello.txt") && events(L).filter((e) => e.type === "tool_call_finished" && e.status === "ok").length === REPEAT_STOP);
  await after("three failures together", () => ({ text: "Checking one more thing.", calls: [bad, ls, bad, bad] }), "read,ls,read,read", null,
    (s, r) => s.some((m) => textOf(m.content).includes("Checking one more thing.")) && r[0].isError && textOf(r[0].content).includes("missing-loop.txt") && !r[1].isError && r[2].isError && r[3].isError);
  await after("text calls then native calls", (i) => i < 2 ? { text: JSON.stringify({ ls: ls.args }) } : { call: ls }, "", /ls.*5 times.*same result/,
    (s, _, L) => reasonInChat(L, "the same ls call 5 times in a row")
      && s.filter((m) => textOf(m.content).includes('{"ls"')).length === 1 && s.filter((m) => textOf(m.content).startsWith(TEXT_CALL_NUDGE) && textOf(m.content).includes("hello.txt")).length === 1);
  await after("an earlier use of the same tool", (i) => i === 0 ? { calls: [ls, { name: "read", args: { path: "hello.txt" } }] } : { call: ls },
    "ls,read,ls", /ls.*5 times.*same result/);
  await after("a last call written as text", (i) => i === 2 ? { text: JSON.stringify({ read: bad.args }) } : { call: bad }, "read", /read.*3 times.*same error/,
    (s, _, L) => reasonInChat(L, "read failed the same way three times") && !s.some((m) => textOf(m.content).includes('{"read"')));
  const read = (path) => ({ name: "read", args: { path } });
  await after("the result changed back", (i) => {
    writeFileSync(join(work, "changing-loop.txt"), "value-" + "ABBAA"[i]);
    return { call: read("changing-loop.txt") };
  }, "read,read,read,read,read", null, (_, r) => r.slice(0, 4).every((m, j) => textOf(m.content).includes("value-" + "ABBA"[j])) && textOf(r[4].content).includes("Not run"));
  await after("a success between failures", (i) => {
    const path = join(work, "sometimes.txt");
    if (i === 2) writeFileSync(path, "found it"); else rmSync(path, { force: true });
    return { call: read("sometimes.txt") };
  }, "read,read,read,read", null, (_, r) => r[0].isError && r[1].isError && textOf(r[2].content).includes("found it") && r[3].isError);
  await after("three different failures", (i) => {
    writeFileSync(join(work, "binary.txt"), Buffer.alloc(i + 1));
    return { call: read("binary.txt") };
  }, "read,read,read", null, (_, r, L) => reasonInChat(L, "read failed three times") && r.every((m, j) => textOf(m.content).includes(`${j + 1} bytes`)));
  await after("a different last failure written as text", (i) => {
    writeFileSync(join(work, "binary.txt"), Buffer.alloc(i === 1 ? 2 : 1));
    return i === 2 ? { text: JSON.stringify({ read: { path: "binary.txt" } }) } : { call: read("binary.txt") };
  }, "read,read", /Its result \(an error\):[\s\S]*1 bytes/, (s, r) => s.at(-1).role === "user" && textOf(r[1].content).includes("2 bytes"));
  writeFileSync(join(work, "test file"), "one space");
  writeFileSync(join(work, "test  file"), "two spaces");
  await after("a second space in the path", (i) => i ? { text: "done" } : { calls: [...Array(4).fill(read("test file")), read("test  file")] },
    "read,read,read,read,read", /^done$/, (_, r) => textOf(r[4].content).includes("two spaces"));
  await after("a batch without call ids", () => ({ noIds: true, calls: [...Array(5).fill(read("hello.txt")), ls] }), "read,ls", /read.*5 times.*same result/,
    (_, r, L) => reasonInChat(L, "the same read call 5 times") && textOf(r[0].content).includes("hi there") && r[1].isError && textOf(r[1].content) === "Operation aborted" && r[0].toolCallId && r[1].toolCallId && r[0].toolCallId !== r[1].toolCallId);
  await after("the result changed", (i) => {
    writeFileSync(join(work, "changing-loop.txt"), "value-" + i);
    return { call: { name: "read", args: { path: "changing-loop.txt" } } };
  }, "read,read,read,read,read", null, (_, r) => r.slice(0, 4).every((m, j) => textOf(m.content).includes("value-" + j)) && textOf(r[4].content).includes("Not run"));
}

{
  // (a :batch model can't be a chat's, even one kept from before)
  const { id, L } = newChat("gone", "om00000000");
  H.chats.send(id, { id: "g1", text: "hi" });
  ok(await until(() => finished(L).length === 1) && /open model isn't on this host any more/.test(events(L).find((e) => e.type === "turn_error")?.message ?? ""), "a conversation whose open model was removed says so");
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
  // (a free model's Retry-After of a millisecond: still at least a pause between tries, and only so many)
  const free2 = H.models.add({ provider: "openrouter", model: "x/flood:free", name: "Flood", key: KEY });
  const n0 = seen.length;
  script = (b) => (b.model === "x/flood:free" ? { status: 429, headers: { "retry-after": "0.001" }, error: { error: { message: "Rate limit exceeded" } } } : { text: "x" });
  const { id, L } = newChat("flood", free2.id);
  H.chats.send(id, { id: "fl1", text: "hi" });
  ok(await until(() => finished(L).length === 1, 30_000), "(a free model flooding Retry-After)");
  ok(seen.length - n0 <= 9, "a free model's rate limit: at most 8 waits, whatever Retry-After says", seen.length - n0);
  // (a 400 whose words merely contain "rate" isn't taken for a rate limit: no waits, only the one try with a small reply)
  const n1 = seen.length;
  script = () => ({ status: 400, error: { error: { message: "Failed to generate a response" } } });
  const g = newChat("gen");
  H.chats.send(g.id, { id: "g1", text: "hi" });
  ok(await until(() => finished(g.L).length === 1) && seen.slice(n1).map((b) => b.body.max_tokens).join() === "32000,2048", "a 400 that only contains \"rate\" in a word isn't a rate limit", seen.slice(n1).map((b) => b.body.max_tokens));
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
  ok(await until(() => finished(c.L).length === 1) && seen.slice(n0).map((b) => b.body.max_tokens).join() === "32000,2048", "(1) a 400 about reasoning, with no reasoning setting in the request: the one try with a small reply, and none by the prompt's words", seen.slice(n0).map((b) => b.body.max_tokens));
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
  const steeredUse = events(c.L).findLast((e) => e.type === "turn_usage");
  ok(steeredUse?.models?.[0]?.searches === 5, "a continuation without the search tool never counts the first request's searches again", steeredUse);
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
  // (…and another agent's message as the model gives an empty reply, or writes a tool call as text: with its next request)
  for (const [what, first, nudge] of [["an empty reply", { text: "" }, "Your last reply was empty"], ["a tool call written as text", { text: '{"name": "ls", "arguments": {"path": "."}}' }, TEXT_CALL_NUDGE]]) {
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
  const h6 = seen.at(-1).body.messages.slice(1).map((x) => textOf(x.content)).join("\n\n");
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

  // Hold the reply in the endpoint until the correction has been accepted by the host.
  const room = async (name, reply, correctAt = 0) => {
    const c = newChat(name), at = seen.length;
    let resume, steered;
    const held = new Promise((r) => { resume = r; });
    script = (b, i) => {
      const nth = i - at, out = reply(b, nth);
      return nth === correctAt ? { ...out, holds: [held] } : out;
    };
    H.chats.send(c.id, { id: "ask", text: "show the proof" });
    if (correctAt) {
      await until(() => seen.length >= at + correctAt);
      steered = H.chats.send(c.id, { id: "change", text: "Skip listing.", steer: true });
      resume();
    }
    const done = await until(() => finished(c.L).length === 1);
    const requests = seen.slice(at).map((x) => x.body), ev = events(c.L);
    return { c, done, steered, requests, text: allText(c.L), ran: ev.some((e) => e.type === "tool_call_started"),
      messages: new Set(ev.filter((e) => e.type === "text_delta").map((e) => e.message)).size };
  };
  for (const [status, error] of [[400, { error: "max_tokens is too large" }], [422, { detail: [{ loc: ["body", "max_tokens"], msg: "too large" }] }], [400, { error: { message: "provider error", metadata: { raw: "max_tokens is too large" } } }]]) {
    const a = await room("small", (b) => b.max_tokens > 2048 ? { status, error } : { text: "ok" });
    ok(a.done && a.text === "ok" && a.requests.at(-1).max_tokens === 2048, "a smaller reply when the endpoint refuses the size in " + JSON.stringify(error), a.requests.map((x) => x.max_tokens));
  }
  const ls = { call: { name: "ls", args: { path: "." } } };
  const cut = (text) => ({ text, finish: "length" });
  const changed = (b) => lastUser(b).includes("Skip listing.");
  {
    const a = await room("change", (b, i) => i === 1 ? cut("Let me ") : i === 2 && !changed(b) ? ls : { text: "skip it." }, 1);
    ok(a.done && a.steered === "delivered" && !a.ran && a.requests.length === 2 && changed(a.requests[1]), "the very next request has the correction, even when going on with a cut reply", a.requests.map(lastUser));
  }
  {
    const answer = " word".repeat(13000);
    const a = await room("long", () => ({ text: answer }));
    script = () => ({ text: "yes" });
    H.chats.send(a.c.id, { id: "again", text: "next" });
    const done = await until(() => finished(a.c.L).length === 2);
    const ms = seen.at(-1).body.messages;
    ok(done && ms.some((m) => m.role === "user" && textOf(m.content).includes("show the proof")) && ms.some((m) => m.role === "assistant" && textOf(m.content).trim() === answer.trim()), "a 13,000 word reply and its question reach the next turn", ms.map((m) => textOf(m.content).length));
  }
  for (const n of [128, 255]) {
    const a = await room("afford", (b) => b.max_tokens > n ? { status: 402, error: { error: { message: "You can only afford " + n } } } : { text: "short" });
    ok(a.done && a.text === "short" && a.requests.at(-1).max_tokens === n, "a short answer when the balance covers only " + n + " tokens");
  }
  {
    const a = await room("again", (_, i) => i === 1 ? cut("The proof co") : { text: i === 2 ? "" : "ntinues." });
    ok(a.done && a.text === "The proof continues." && a.messages === 1, "an empty retry in the middle of one message keeps the parts together", a.messages);
    const saved = JSON.parse(readFileSync(join(home, "state", "chats", a.c.id, "agent", "openmodel-session.json"), "utf8"));
    const hand = handoverOf(saved.messages);
    ok(hand.messages.map((m) => textOf(m.content)).join("|") === "show the proof|The proof continues.", "a switch carries the completed words without making the host a speaker", hand);
  }
  {
    const a = await room("cut call", (_, i) => i < 4 ? cut("part") : i === 4 ? cut('{"name":"ls","arguments":{"path":"."}}') : { text: "unexpected" });
    ok(a.done && !a.ran && a.requests.length === 4 && a.text.includes("output limit"), "even a complete-looking text call at the last length stop does not run", a.text);
  }
  {
    const a = await room("repeat", (_, i) => i === 1 ? cut("I need to ch") : ls);
    ok(a.done && /same ls call 5 times/.test(a.text) && !/output limit/.test(a.text), "a partial reply cannot hide the reason repeated calls stopped", a.text);
  }
  {
    const a = await room("last cut", (_, i) => i <= 4 ? cut("part") : { text: "new answer" }, 4);
    ok(a.done && a.steered === "delivered" && a.requests.length === 5 && changed(a.requests[4]) && /part.*output limit.*new answer/s.test(a.text), "the cutoff is shown before the answer to a late correction", a.text);
  }
  for (const parts of [["Not", " ", "ready"], ["x=1", "\n", "y=2"]]) {
    const a = await room("space", (_, i) => i < 3 ? cut(parts[i - 1]) : { text: parts[2] });
    const saved = JSON.parse(readFileSync(join(home, "state", "chats", a.c.id, "agent", "openmodel-session.json"), "utf8"));
    ok(a.done && textOf(handoverOf(saved.messages).messages.at(-1).content) === parts.join(""), "a switch keeps a continuation consisting of " + JSON.stringify(parts[1]));
  }
  for (const parts of [[" function".repeat(28000)], [" word".repeat(32000), " word".repeat(18000)]]) {
    const a = await room("large", (_, i) => i < parts.length ? cut(parts[i - 1]) : { text: parts[i - 1] + " end" });
    script = () => ({ text: "yes" });
    H.chats.send(a.c.id, { id: "again", text: "next" });
    const done = await until(() => finished(a.c.L).length === 2);
    const ms = seen.at(-1).body.messages;
    const answer = ms.filter((m) => m.role === "assistant").map((m) => textOf(m.content)).join("");
    ok(done && ms.some((m) => m.role === "user" && textOf(m.content).includes("show the proof")) && answer.includes("left out") && answer.endsWith(" end"), "the question and marked excerpts of an oversized reply survive (parts: " + parts.length + ")", answer.length);
  }
}

{
  // (3)(4) near the step cap: a host whose cap is 2 steps, then 1
  for (const [cap, label] of [[2, "3"], [1, "4"]]) {
    const HC = startHost({ soon: { normal: 0 }, dir: join(home, `cap${cap}`), name: "cap", work, origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR, maxSteps: cap }, log: () => {} });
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
  const same = await client.call("models.add", { provider: "openrouter", model: "mistralai/other", keyOf: add.result.model.id });
  ok(list.result.keyOf === true && H.models.get(same.result?.model?.id)?.key === KEY && !JSON.stringify(same).includes(KEY) && same.result.model.run === false, "models.add with keyOf: another OpenRouter model with the key of one that is there; the key isn't told", same);
  const own = await client.call("models.add", { provider: "endpoint", base: "http://127.0.0.1:9/v1", model: "own", key: "own-key-123456" });
  const noKey = [{ provider: "endpoint", base: "https://elsewhere.example/v1", model: "x/y", keyOf: add.result.model.id }, { provider: "openrouter", model: "x/y", keyOf: own.result.model.id }, { provider: "openrouter", model: "x/y", keyOf: add.result.model.id, key: KEY }, { provider: "openrouter", model: "x/y", keyOf: "om00000000" }];
  const refused = []; for (const p of noKey) refused.push((await client.call("models.add", p)).error?.message);
  ok(refused.every((x) => /keyOf/.test(x ?? "")) && !H.models.list().some((x) => x.model === "x/y"), "…never to an endpoint, nor an endpoint's, nor beside a key, nor one that isn't there", refused);
  {
    // (a turn ends for want of credit: the first list after it has what's left now, for both models with that key)
    const opt = H.models.o, was = opt.keyInfo; opt.keyInfo = () => new Promise((r) => setTimeout(() => r({ limit: 9, remaining: 0, usage: 9, expires: null, at: Date.now() }), 300));
    script = () => ({ status: 403, error: { error: { code: 403, message: "Key limit exceeded", metadata: { limit_source: "openrouter_key_limit" } } } });
    const x = newChat("the last of it", same.result.model.id); H.chats.send(x.id, { id: "last", text: "hi" }); await until(() => finished(x.L).length === 1);
    const l = (await client.call("models.list", {})).result.models, two = [add, same].map((y) => l.find((z) => z.id === y.result.model.id)?.keyInfo?.remaining); opt.keyInfo = was;
    ok(two.join() === "0,0", "a key at its limit: the next list says what's left on it now, for each model with it", two);
  }
  for (const x of [same, own]) await client.call("models.remove", { id: x.result.model.id });
  const setOn = await client.call("models.set", { id: add.result.model.id, run: true });
  const badRun = await client.call("models.set", { id: add.result.model.id, run: "yes" });
  ok(add.result.model.run === false && setOn.result?.model?.run === true && setOn.result.model.warnings[0] === RUN_WARNING && /run: true or false/.test(badRun.error?.message ?? ""), "models.set run: the person's per-model choice; turned on, its reply carries the plain warning", setOn);
  // (what's left on its key: as it was, and asked for now)
  const store = H.models, asks = store.refreshKey, tells = store.refreshFacts; let asked = [], told = [];
  store.refreshKey = async (id) => { asked.push(id); }; store.refreshFacts = async (m) => { told.push(m); };
  await client.call("models.list", {}); const quiet = asked.length, fresh = await client.call("models.list", { fresh: add.result.model.id }), badId = await client.call("models.list", { fresh: "x" });
  store.refreshKey = asks; store.refreshFacts = tells;
  ok(quiet === 0 && asked.join() === add.result.model.id && fresh.result?.models.length === list.result.models.length && !!badId.error, "models.list fresh: that model's key asked about first; without it none is", [asked, badId]);
  ok(told.length === 2 && told[0] === undefined && told[1] === "mistralai/mistral-5-flash", "…and what the catalogue says is waited for only for that model", told);
  const rm = await client.call("models.remove", { id: add.result.model.id });
  ok(rm.result?.removed === true && !H.models.get(add.result.model.id), "models.remove");
  client.close?.();
}
H.stop();
});

// ================= the host's end cuts a turn off before its session is written
await part("temperature and steps", async () => {
  const opts = { soon: { normal: 0 }, dir: join(home, "steps"), name: "steps", work, port: 0, origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: () => {} };
  let S = startHost(opts);
  mkdirSync(work, { recursive: true });
  const sm = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }), p = S.pairingLink();
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${S.transport.loopbackPort}/sagebrush`, hostId: S.transport.keys.id, hostKey: S.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  const [a, b] = ["a", "b"].map((t) => { const { id } = S.chats.create("open", t); S.chats.set(id, { model: sm.id }); return id; }), set = (o) => client.call("chat.set", { conversation: a, ...o });
  // (a model that lists a folder of its own each time, and never answers by itself)
  let n = 0; const more = () => ({ call: { name: "ls", args: { path: "./".repeat(1 + (++n % 5)) } } });
  const turn = async (id, text) => { const L = S.chats.get(id), was = finished(L).length, n0 = seen.length; S.chats.send(id, { id: `s${++n}`, text }); await until(() => finished(L).length > was, 60_000); return seen.slice(n0).filter((r) => r.body?.messages); };
  const words = (id) => events(S.chats.get(id)).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
  script = more;
  const list = (await client.call("models.list", {})).result, r = await set({ temperature: 0.7, maxSteps: 3 }), three = await turn(a, "count the primes");
  ok(list.maxSteps === 50 && r.result?.conversation?.maxSteps === 3 && r.result.conversation.temperature === 0.7 && three.length === 3 && three.every((x) => x.body.temperature === 0.7) && words(a).endsWith("_I stopped after 3 steps without an answer._"), "a temperature and a step limit chosen for a conversation: its next turn has both", { max: list.maxSteps, r, n: three.length, words: words(a).slice(-200) });
  script = () => ({ text: "ok" });
  const other = await turn(b, "hi");
  ok(other[0].body.temperature === 0 && S.chats.get(b).meta.maxSteps === undefined, "another conversation has the host's own", other[0].body.temperature);
  for (const bad of [{ temperature: "1" }, { temperature: 3 }, { temperature: -1 }, { maxSteps: 1.5 }, { maxSteps: -1 }, { maxSteps: "50" }]) {
    const no = await client.call("chat.set", { conversation: b, title: "changed", ...bad });
    ok(/temperature: a number|maxSteps: a (whole )?number/.test(no.error?.message ?? "") && S.chats.get(b).meta.title === "b", `chat.set ${JSON.stringify(bad)}: refused, nothing changed`, no);
  }
  // (on another agent and back, and after a restart)
  S.chats.set(a, { agent: "claude" }); S.chats.set(a, { agent: "open" });
  S.stop(); S = startHost(opts); script = more;
  const later = await turn(a, "go on");
  ok(later.length === 3 && later[0].body.temperature === 0.7, "kept with the conversation, whatever agent it was on between, and over a restart", later.length);
  // (no limit: more than the host's own, until it answers)
  S.chats.set(a, { maxSteps: 0 }); let left = 60; script = () => (left-- ? more() : { text: "Done at last." });
  const all = await turn(a, "to the end");
  ok(all.length === 61 && words(a).endsWith("Done at last."), "0 steps: no limit, until it answers", all.length);
  const { id: c } = S.chats.create("open", "c"); S.chats.set(c, { like: S.chats.get(a).meta, model: sm.id });
  ok(S.chats.get(c).meta.temperature === 0.7 && S.chats.get(c).meta.maxSteps === 0, "a clone has them too", S.chats.get(c).meta);
  S.chats.set(a, { temperature: "", maxSteps: "" }); script = () => ({ text: "ok" }); const none = await turn(a, "and now");
  ok(none[0].body.temperature === 0 && !("temperature" in S.chats.get(a).meta) && !("maxSteps" in S.chats.get(a).meta), "neither chosen any more: the host's own again");
  S.stop();
});
await part("a turn that the host's end cuts off", async () => {
  const opts = { soon: { normal: 0 }, name: "ends", work, origins: [], site: "https://sagebrush.space", port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: () => {} };
  for (const how of ["an update now", "killed", "killed in a call", "killed, by the steps a host before this one kept"]) {
    const dir = join(home, `ends-${how.replaceAll(" ", "-")}`), S = startHost({ soon: { normal: 0 }, ...opts, dir }), m1 = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
    const { id } = S.chats.create("open", "e"), L = S.chats.get(id); S.chats.set(id, { model: m1.id });
    script = () => ({ text: "hello" }); S.chats.send(id, { id: "e0", text: "an earlier word" }); await until(() => finished(L).length === 1);
    const n1 = seen.length;
    script = () => (seen.length === n1 + 1 ? { text: "", calls: [{ name: "write", args: { path: "counted.txt", content: "forty-one" } }] } : { text: "x", holds: [new Promise(() => {})] });
    if (how === "killed in a call") { const append = L.append; L.append = function (...a) { const r = append.apply(this, a); if (a[1]?.event?.type === "tool_call_started" && !existsSync(`${dir}-after`)) cpSync(dir, `${dir}-after`, { recursive: true }); return r; }; }
    S.chats.send(id, { id: "e1", text: "count the quokkas" });
    await until(() => seen.length === n1 + 2);
    // (the host dies just as the turn is ended, or with no word)
    if (how === "an update now") { S.chats.paused = "restarting"; S.chats.interruptAll(); }
    if (how !== "killed in a call") cpSync(dir, `${dir}-after`, { recursive: true });
    S.stop();
    if (how.includes("before this one")) { const f = join(`${dir}-after`, "chats", id, "agent", "openmodel-steps.jsonl"), l = readFileSync(f, "utf8").trim().split("\n").map((x) => JSON.parse(x)); delete l[0].turn; writeFileSync(f, l.filter((x) => !x.said).map((x) => `${JSON.stringify(x)}\n`).join("")); }
    script = () => ({ text: "gone on" }); const n2 = seen.length;
    const T = startHost({ soon: { normal: 0 }, ...opts, dir: `${dir}-after` });
    if (how !== "an update now") T.chats.send(id, { id: "e2", text: "where were you?" });
    await until(() => seen.length > n2 && !T.chats.busy(), 15_000);
    const ms = seen[n2]?.body.messages ?? [], asked = ms.filter((x) => x.role === "user").map((x) => textOf(x.content)), result = ms.filter((x) => x.role === "tool").map((x) => textOf(x.content));
    const well = asked.length === 3 && asked[0].includes("an earlier word") && asked[1].includes("count the quokkas") && ms.filter((x) => x.tool_calls?.[0]?.function?.name === "write").length === 1 && result.length === 1;
    ok(well && asked[2].includes(how === "an update now" ? "[after the host's update] Go on" : "where were you?") && /not known: Sagebrush stopped while this ran/.test(result[0]) === (how === "killed in a call"), `${how}: the model has its task and what it did, once${how === "killed in a call" ? ", and that it isn't known what became of the call that ran" : ""}`, ms.map((x) => [x.role, textOf(x.content).slice(0, 90)]));
    ok(readFileSync(join(`${dir}-after`, "chats", id, "agent", "openmodel-session.json"), "utf8").split("count the quokkas").length === 2, "…and its session, once that turn is over, has that once");
    T.stop();
  }
  // No time for the provider or even the first asynchronous step before shutdown.
  {
    const dir = join(home, "immediate"), S = startHost({ soon: { normal: 0 }, ...opts, dir });
    const model = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }).id;
    const { id } = S.chats.create("open", "immediate");
    S.chats.set(id, { model });
    script = () => ({ text: "All right." });
    const sent = S.chats.send(id, { id: "before", text: "Count September orders." });
    S.stop();
    const correction = { id: "change", text: "Only confirmed orders.", steer: true };
    const late = S.chats.send(id, correction);
    if (!await until(() => !S.chats.busy(), 15_000)) throw new Error("the old host was still running at restart");
    const T = startHost({ soon: { normal: 0 }, ...opts, dir });
    await until(() => !T.chats.busy(), 15_000);
    const at = seen.length;
    T.chats.send(id, { id: "next", text: "Continue." });
    const done = await until(() => seen.length > at && !T.chats.busy(), 15_000);
    const asked = seen.at(-1)?.body.messages.filter((m) => m.role === "user").map((m) => textOf(m.content)).join("\n") ?? "";
    ok(sent === "started" && late === "queued" && done && T.chats.send(id, correction) === "duplicate" &&
      asked.match(/Count September orders|Only confirmed orders|Continue\./g)?.join() === "Count September orders,Only confirmed orders,Continue.",
      "the prompt before shutdown and the correction after it reach the next request once", { sent, late, asked });
    T.stop();
    const pair = [{ id: "after", text: "Count October orders." }, { id: "also", text: "Include November.", steer: true }];
    const queued = pair.map((m) => T.chats.send(id, m));
    cpSync(dir, dir + "-killed", { recursive: true });
    const start = seen.length, U = startHost({ soon: { normal: 0 }, ...opts, dir: dir + "-killed" });
    const ran = await until(() => seen.length > start && !U.chats.busy(), 15_000);
    const again = pair.map((m) => U.chats.send(id, m));
    const lines = events(U.chats.get(id)), requests = seen.slice(start).flatMap((r) => r.body.messages)
      .filter((m) => m.role === "user").map((m) => textOf(m.content)).join("\n");
    ok(queued.join() === "queued,queued" && pair.every((m) => lines.some((e) => e.id === m.id && e.state === "queued")) &&
      ran && again.join() === "duplicate,duplicate" && requests.match(/Count October|Include November/g)?.join() === "Count October,Include November",
      "two messages after shutdown reach the model once, in order, even if killed as they were queued", { queued, again, requests });
    U.stop();
  }
  // (before the model said a word: what it was asked is there, once, after as many turns as there were before: the host asks it
  //  again by itself, after an update in the turn that goes on, else as the message it was (not where it had answered something, if
  //  nothing). What the person writes then comes after)
  for (const n of [1, 2]) for (const how of ["stopped", "killed", "an update now", "an update now, killed", "an update now, given up", "killed as it asks again", "an update now as it asks again, killed"]) {
    const dir = join(home, `asked-${n}-${how.replace(/\W+/g, "-")}`), S = startHost({ soon: { normal: 0 }, ...opts, dir }), m1 = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
    const { id } = S.chats.create("open", "a"), L = S.chats.get(id), before = ["June", "July"].slice(-n); S.chats.set(id, { model: m1.id });
    for (const [i, w] of before.entries()) { script = () => ({ text: `${w}: ${i + 7}` }); S.chats.send(id, { id: `b${i}`, text: `Count orders in ${w}.` }); await until(() => finished(L).length === i + 1 && !S.chats.busy()); }
    const empty = /asks again/.test(how), n1 = seen.length, at = n1 + (empty ? 2 : 1);
    script = () => (empty && seen.length === n1 + 1 ? { text: "" } : { text: "x", holds: [new Promise(() => {})] });
    S.chats.send(id, { id: "c", text: "Count orders in August." }); await until(() => seen.length === at);
    script = () => ({ text: "August: 9" });
    if (/killed/.test(how)) cpSync(dir, `${dir}-after`, { recursive: true });
    if (/update/.test(how)) { S.chats.paused = "restarting"; S.chats.interruptAll(); if (/killed/.test(how)) cpSync(dir, `${dir}-after`, { recursive: true, force: true }); }
    let T = S;
    if (/given up/.test(how)) { await until(() => !S.chats.busy()); S.chats.paused = null; } else { S.stop(); T = startHost({ soon: { normal: 0 }, ...opts, dir: /killed/.test(how) ? `${dir}-after` : dir }); }
    if (!/update/.test(how)) T.chats.send(id, { id: "d", text: "Continue." });
    const askedOf = (x) => (x?.body.messages ?? []).filter((m) => m.role === "user").map((m) => textOf(m.content)), update = /update/.test(how);
    await until(() => seen.length > at && !T.chats.busy() && (update || askedOf(seen.at(-1)).at(-1).includes("Continue.")), 15_000);
    const inPlace = (l) => { const all = l.join("\n"), where = [...before, "August"].map((w) => all.indexOf(`Count orders in ${w}.`)); return where.every((x, i) => x >= 0 && x > (where[i - 1] ?? -1)) && all.split("orders in August").length === 2; };
    const asked = askedOf(seen[at]), last = askedOf(seen.at(-1));
    ok(inPlace(asked) && inPlace(last) && (update ? asked.at(-1).includes("[after the host's update] Go on") && seen.length === at + 1 : empty ? asked.at(-1).endsWith("Continue.") && seen.length === at + 1 : asked.at(-1).endsWith("Count orders in August.") && last.at(-1).endsWith("Continue.") && seen.length === at + 2), `${how}, before the model said anything, ${n === 1 ? "a turn" : `${n} turns`} before it: the next request has what it was asked, once, in its place`, { n: seen.length - at, asked: asked.map((x) => x.slice(-160)), last: last.map((x) => x.slice(-160)) });
    T.stop();
  }
});

// ================= strict mode on a host
await part("strict mode", async () => {
  const S = startHost({ soon: { normal: 0 }, dir: join(home, "strict"), name: "strict", work: join(home, "strict-work"), origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { strict: true, openRouterBase: OR }, log: (s) => logs.push(s) });
  const sm = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
  script = (b) => (b.messages.some((x) => x.role === "tool") ? { text: "refused, as it should be" } : { call: { name: "write", args: { path: "../escape.txt", content: "x" } } });
  const c = S.chats.create("open", "s"); S.chats.set(c.id, { model: sm.id });
  const L = S.chats.get(c.id);
  S.chats.send(c.id, { id: "s1", text: "escape" });
  ok(await until(() => finished(L).length === 1), "(a strict-mode turn)");
  ok(!seen.at(-1).body.tools.some((t) => t.function?.name === "run") && !existsSync(join(home, "escape.txt")) && events(L).some((e) => e.type === "tool_call_finished" && e.status === "error" && /strict mode/.test(e.body)) && logs.some((l) => /\[open models\] strict on this computer/.test(l)), "strict mode: no run offered, a write outside the working folder refused, and the start says so");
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
  const opts = { soon: { normal: 0 }, dir: join(H2, ".state"), name: "watching", work: H2, home: H2, origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: () => {}, watches: { every: { tick: 1000, batch: 500 } } };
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

    // (the switch the watch tool comes with, turned off)
    W.models.set(wm.id, { ghReads: false });
    appendFileSync(join(box, "log.txt"), "UNSAID own\n");
    ok(await said(id, /are off for the model this conversation uses now/) && !/UNSAID/.test(hostSaid(id)) && W.watches.list(id).every((w) => w.state === "ended"), "GitHub reads off: the watches that came with them end, with a plain note", hostSaid(id));

    // (a wake, its host killed as the model's provider got its request, with nothing of an answer yet: its conversation hasn't
    //  got it, so it's asked now, once)
    const id5 = chat(), D5 = join(H2, ".state5"), asked = () => seen.filter((x) => /wake KILL/.test(textOf(lastUser(x.body)))).length;
    let copied = false;
    mkdirSync(join(opts.dir, "chats", id5, "agent"), { recursive: true }); writeFileSync(join(opts.dir, "chats", id5, "agent", "openmodel-session.json"), "not a session"); // (its turn says so before the request: that isn't its answer)
    script = (b) => { if (/wake KILL/.test(lastUser(b)) && !copied) { copied = true; cpSync(opts.dir, D5, { recursive: true }); } return { text: "ok" }; };
    W.watches.wake(id5, "wake KILL");
    await until(async () => { await step(id5); return asked() === 1; }, 20_000); await idle(id5); W.stop();
    W = startHost({ soon: { normal: 0 }, ...opts, dir: D5 });
    await until(async () => { await step(id5); return asked() === 2; }, 20_000); await idle(id5);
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
    W = startHost({ soon: { normal: 0 }, ...opts, dir: D6 }); await new Promise((r) => setTimeout(r, 300)); n6 = 10; let next6;
    script = (b) => { next6 = b; return { text: "on it" }; }; W.chats.send(id6b, { id: "s2", text: "where were you?" }); await until(() => next6 && !W.chats.isRunning(id6b), 10_000);
    const ms = (next6?.messages ?? []).filter((m) => m.role !== "system"), asked6 = ms.map((m) => textOf(m.content)), calls6 = ms.flatMap((m) => m.tool_calls ?? []), res6 = ms.filter((m) => m.role === "tool");
    ok(asked6.filter((x) => x.includes("count the quokkas")).length === 1 && asked6.some((x) => x.includes("earlier words")) && asked6.at(-1).includes("where were you?") && calls6.length === 3 && res6.length === 3 && calls6.every((c) => res6.some((r) => r.tool_call_id === c.id)) && /not known: Sagebrush stopped while this ran/.test(textOf(res6[2].content)) && !/not known/.test(textOf(res6[1].content)), "…its host killed in it: the next turn remembers what it was asked and did, once, and that it isn't known what became of the call that ran", ms.map((m) => [m.role, textOf(m.content).slice(0, 80)]));
    const kept6 = readFileSync(join(agentDir(D6), "openmodel-session.json"), "utf8"); W.stop(); W = startHost({ soon: { normal: 0 }, ...opts, dir: D6 });
    script = (b) => { next6 = b; return { text: "yes" }; }; next6 = null; W.chats.send(id6b, { id: "s3", text: "still there?" }); await until(() => next6 && !W.chats.isRunning(id6b), 10_000);
    ok(kept6.split("count the quokkas").length === 2 && JSON.stringify(next6.messages).split("count the quokkas").length === 2, "…and once only, also after another start");
    // (an update ends its turn once it has what two agents wrote, before it answers: its next turn has that there, once)
    const id7 = chat(), from = chat(), words7 = () => JSON.stringify(seen.at(-1).body.messages).match(/look around|two pears|three beans/g)?.join(); let hold7, held7 = new Promise((r) => (hold7 = r)), n7 = 0;
    script = () => (++n7 === 1 ? { call: { name: "ls", args: { path: "." } } } : { text: "ok", holds: { 0: held7 } });
    const gate7 = W.chats.get(id7).append, l7 = W.chats.get(id7); let into7 = false;
    l7.append = (m, p, ...r) => { const x = gate7.call(l7, m, p, ...r); if (p.event?.type === "tool_call_started" && !into7) { into7 = true; for (const [i, t] of ["two pears", "three beans"].entries()) W.chats.send(id7, { id: `u${i}`, text: t, from: "shed", fromConversation: from }); } return x; };
    W.chats.send(id7, { id: "u", text: "look around" }); await until(() => n7 === 2, 10_000); const had7 = words7();
    W.chats.paused = "restarting"; W.chats.interruptAll(); await until(() => !W.chats.isRunning(id7), 10_000);
    const st7 = ["u0", "u1"].map((x) => W.chats.get(id7).after(0, 1e9).filter((e) => e.method === "chat.receipt" && (e.params.ids ?? [e.params.id]).includes(x)).at(-1)?.params.state); await new Promise((r) => setTimeout(r, 100)); W.stop(); hold7();
    script = () => ({ text: "went on" }); const k7 = seen.length; W = startHost({ soon: { normal: 0 }, ...opts, dir: D6 }); await new Promise((r) => setTimeout(r, 300)); const own7 = seen.length - k7; W.chats.send(id7, { id: "u2", text: "and now?" }); await until(() => seen.length > k7 && !W.chats.isRunning(id7), 10_000);
    ok(had7 === "look around,two pears,three beans" && own7 === 1 && words7() === had7 && st7.every((x) => x === "queued"), "an update ends its turn before the model answers the request with the messages: they wait, and are there once in the next one, which goes on by itself", [had7, own7, words7(), st7]);

    // (a call it wrote as text, its host killed: once its result was in a request; and while it ran)
    for (const when of ["had its result", "ran"]) {
      const id8 = chat(), D8 = join(H2, `.state8-${when.length}`), l8 = W.chats.get(id8), app8 = l8.append, dir8 = D6; let cut8 = false, n8 = 0;
      const copy8 = () => { if (!cut8) { cut8 = true; cpSync(dir8, D8, { recursive: true }); } };
      script = () => { if (++n8 === 1) return { text: '{"name": "write", "arguments": {"path": "t8.txt", "content": "from text"}}' }; if (when !== "ran") copy8(); return { text: "done" }; };
      l8.append = (m, p, ...r) => { const x = app8.call(l8, m, p, ...r); if (when === "ran" && p.event?.type === "tool_call_started") copy8(); return x; };
      W.chats.send(id8, { id: "t1", text: "make t8.txt" }); await until(() => !W.chats.isRunning(id8), 10_000);
      const other = startHost({ soon: { normal: 0 }, ...opts, dir: D8 }); await new Promise((r) => setTimeout(r, 300)); script = () => ({ text: "yes" });
      other.chats.send(id8, { id: "t2", text: "what now?" }); await until(() => /what now/.test(JSON.stringify(seen.at(-1).body.messages)) && !other.chats.isRunning(id8), 10_000); other.stop();
      const all8 = seen.at(-1).body.messages.map((m) => textOf(m.content)), its8 = all8.filter((x) => /Its result/.test(x));
      ok(cut8 && its8.length === 1 && (when === "ran" ? /Its result \(an error\):\nError: not known: Sagebrush stopped while this ran/ : /Its result:\nWrote /).test(its8[0]) && all8.filter((x) => x.includes("make t8.txt")).length === 1, `a call written as text, its host killed when it ${when}: ${when === "ran" ? "it's said that it isn't known what became of it" : "its result is there"}`, all8.slice(1).map((x) => x.slice(0, 260)));
    }
  } finally { W.stop(); for (const k of ["HOME", "PATH"]) process.env[k] = was[k]; }
});
server.stop(true);
await done();
