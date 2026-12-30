// What a chat runs on when nothing is chosen (host/src/agents/models.ts): asked of the programs themselves, kept over a
// restart and given at once, told to the page when it changes; and what an agent is told it runs as. Against the
// stand-in programs.
//   bun host/test/test-models.mjs
// ci: checks.1 order=66 runner=bun
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { askClaudeLevels, askCodexDefaults, modelChoices } from "../src/agents/models.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("models");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, LOG = join(home, "stub.log");
// (the stand-in's transcripts: with no folder for them each session would be gone at once)
Object.assign(process.env, { STUB_LOG: LOG, CLAUDE_CONFIG_DIR: join(home, "claude") });
const codex = join(STUBS, "codex"), claude = join(STUBS, "claude"), log = () => {};
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []), logged = () => [...lines(LOG), ...lines(`${LOG}.runs`)];

// ================= asked of the programs
{
  const d = await askCodexDefaults({ bin: codex, env: { ...process.env } });
  ok(d.model === "gpt-stub" && d.name === "Stub" && d.effort === "medium" && d.levels["gpt-stub-mini"] === "low", "Codex: the model it runs by default, its name and level, and each model's own level", d);
  const c = await askCodexDefaults({ bin: codex, env: { ...process.env, STUB_CONFIG: JSON.stringify({ model: "my-model", model_reasoning_effort: "high" }) } });
  ok(c.model === "my-model" && c.effort === "high" && c.levels["gpt-stub-mini"] === "high", "…the person's own configuration goes before its list, its level for every model", c);
  const l = await askClaudeLevels({ bin: claude, env: { ...process.env } });
  ok(l["claude-opus-5-6"] === "medium" && l["claude-haiku-5-5"] === "low" && Object.keys(l).length === 4, "Claude Code: the thinking level of each model offered", l);
  ok(!logged().some((x) => x.turnStart || x.text), "…and no model is asked anything");
  const by = logged().filter((x) => x.argv?.includes("-p")).map((x) => x.argv);
  ok(by.length === 1 && by.every((a) => a[a.indexOf("--setting-sources") + 1] === "user" && a.includes("--strict-mcp-config") && JSON.parse(a[a.indexOf("--settings") + 1]).disableAllHooks === true), "…with none of a folder's settings, no hook and no MCP server", by);
  const none = await askCodexDefaults({ bin: "/bin/false" }).catch(() => ({ levels: {} }));
  ok(!none.model && !Object.keys(none.levels).length && Object.keys(await askClaudeLevels({ bin: "/bin/cat" })).length === 0, "a program that doesn't say: not known, never a guess", none);
}

// ================= kept, given at once, and asked again behind it
{
  const file = join(home, "models.json"), told = [];
  const a = modelChoices({ codexBin: () => codex, claudeBin: () => claude, file, log, changed: (m) => told.push(m) });
  ok(a.runs("codex").model === undefined && a.runs("claude").model === "claude-opus-5-6" && a.runs("claude").effort === undefined, "before anything is known: Claude's model (the host names it), and nothing guessed");
  const m = await a.get();
  ok(m.codex.default?.model === "gpt-stub" && m.codex.default.effort === "medium" && m.codex.models.find((x) => x.slug === "gpt-stub-mini")?.defaultEffort === "low", "chat.models: Codex's default, and each model's level", m.codex);
  ok(await until(() => told.at(-1)?.claude.models[0].defaultEffort === "medium", 15_000), "Claude's levels are told as they come, with nothing waiting for them", told.at(-1)?.claude);
  ok(a.runs("codex").name === "Stub" && a.runs("codex", "gpt-stub-mini").effort === "low" && a.runs("codex", "gpt-stub-mini", "high").effort === "high" && a.runs("claude", "claude-haiku-5-5").effort === "low", "what a chat runs on, by its choices");
  // (the next start: no program answers for a while)
  let free; const slow = new Promise((r) => (free = r)), again = [];
  const b = modelChoices({ codexBin: async () => { await slow; return codex; }, claudeBin: async () => { await slow; return claude; }, file, log, changed: (x) => again.push(x), env: () => ({ ...process.env, STUB_CONFIG: JSON.stringify({ model: "gpt-stub-mini" }) }) });
  const first = await Promise.race([b.get(), new Promise((r) => setTimeout(() => r(null), 1000))]);
  ok(first?.codex.default?.name === "Stub" && first.claude.models[0].defaultEffort === "medium", "after a restart what was known is given at once, though no program has answered yet", first);
  free();
  ok(await until(() => again.at(-1)?.codex.default?.model === "gpt-stub-mini", 15_000) && again.at(-1).codex.models.find((x) => x.isDefault)?.slug === "gpt-stub-mini", "…and what they say now is told when it's something else", again.at(-1)?.codex);
  writeFileSync(file, JSON.stringify({ codex: [{ slug: "--bad" }, { slug: "ok", defaultEffort: "<b>" }], claude: { x: 7 }, codexDefault: { model: "-m" } }));
  const c = modelChoices({ codexBin: () => { throw new Error("none"); }, file, log });
  ok(JSON.stringify((await c.get()).codex) === JSON.stringify({ models: [{ slug: "ok", name: "ok", efforts: [] }] }), "what's kept is checked as it's read", (await c.get()).codex);
}

// ================= the host: told to a page, and to the agents
{
  const H = startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude, codex }, release: { version: "0.1.0-dev", keys: { active: "", recovery: "" }, channel: "dev", service: false }, log });
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  const m = (await client.call("chat.models", {})).result;
  ok(m?.codex?.default?.name === "Stub" && await until(() => client.notes.some((n) => n.method === "chat.models" && n.params.claude.models[0].defaultEffort === "medium"), 15_000), "the page asks once, and hears the rest as it's known", m?.codex);
  const chat = async (agent) => (await client.call("chat.create", { agent, title: agent })).result.conversation.id;
  let n = 0;
  const say = async (c, text) => {
    const id = `m${++n}`, turns = () => client.notes.filter((x) => x.method === "chat.event" && x.params.event.params.event?.type === "turn_finished").length, was = turns();
    await client.call("chat.send", { conversation: c, id, text });
    await until(() => turns() > was, 15_000);
  };
  const told = () => logged().map((x) => x.turnStart ?? x).filter((x) => x.runs);
  for (const [agent, first, change, second] of [
    ["codex", "[You run as Stub (gpt-stub), thinking level medium.]", { model: "gpt-stub-mini", effort: "high" }, "[You now run as Stub Mini (gpt-stub-mini), thinking level high.]"],
    ["claude", "[You run as Opus 5.6 (claude-opus-5-6), thinking level medium.]", { model: "claude-sonnet-5-6", effort: "high" }, "[You now run as Sonnet 5.6 (claude-sonnet-5-6), thinking level high.]"],
  ]) {
    const c = await chat(agent), from = told().length;
    await say(c, `one ${agent}`); await say(c, `two ${agent}`);
    ok(told().length === from + 1 && told().at(-1).text === `one ${agent}` && told().at(-1).runs === `---\n${first}`, `${agent}: its first message says what it runs as, the next doesn't again`, told().slice(from));
    await client.call("chat.set", { conversation: c, ...change });
    await say(c, `three ${agent}`);
    ok(told().length === from + 2 && told().at(-1).runs === `---\n${second}`, "…and one after a change says the new one", told().slice(from));
    const events = (await client.call("chat.events", { conversation: c, after: 0 })).result.events;
    ok(!JSON.stringify(events).includes("ou run as"), "…told to the agent, not shown in the chat");
    const info = events.map((e) => e.params.event).filter((e) => e?.type === "turn_info").at(-1);
    ok(info?.model === change.model && info.effort === "high", "…and the turn ran on it", info);
  }
  await H.stop?.();
}
done();
process.exit(0);
