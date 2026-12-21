// `sagebrush host` assembled (host/src/main.ts): the transport, the device and conversation verbs, the conversations
// on the drivers, and the agents' tool endpoint, in one process; the pairing link (its pairing in the fragment only);
// and the subscription each turn runs on (agents/accounts.ts: the pool, sticky, a limited one left for another).
//   bun host/test/test-host.mjs
// ci: checks.1 order=57 runner=bun
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNTS, accountChoice } from "../src/agents/accounts.ts";
import { CLAUDE_MODELS, codexCatalog, modelChoices } from "../src/agents/models.ts";
import { startHost } from "../src/main.ts";
import { writeState } from "../src/state-file.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("host");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");

// ================= the model choices: an empty Codex catalog isn't kept (Codex installed after the first ask)
{
  let bin = join(home, "no-codex-here");
  const choices = modelChoices({ codexBin: () => bin });
  ok((await choices.get()).codex.models.length === 0, "no Codex yet: no Codex models");
  bin = join(STUBS, "codex");
  ok((await choices.get()).codex.models.map((m) => m.slug).join() === "gpt-stub,gpt-stub-mini", "Codex installed later: its catalog is read on the next ask, without a restart");
}

// ================= the subscriptions
{
  const dir = join(home, "acct");
  const none = accountChoice(join(home, "acct-none"));
  const meta = (id, agent = "claude") => ({ id, agent, title: "", created: 0, updated: 0, log: 1, session: "", started: false });
  ok(none.account(meta("aaaaaaaaaaaaaaaa")).id === "default", "no subscriptions listed: the program's own default sign-in");
  mkdirSync(dir, { recursive: true });
  writeState(join(dir, "accounts.json"), ACCOUNTS, { accounts: [{ id: "work", agent: "claude", configDir: "/tmp/cw" }, { id: "home", agent: "claude", configDir: "/tmp/ch" }, { id: "gpt", agent: "codex" }] });
  const A = accountChoice(dir);
  const first = A.account(meta("aaaaaaaaaaaaaaaa"));
  ok(["work", "home"].includes(first.id) && first.configDir?.startsWith("/tmp/c"), "a Claude conversation: one of the Claude subscriptions, with its config folder", first);
  ok(A.account(meta("aaaaaaaaaaaaaaaa")).id === first.id, "the next turn: the same one (sticky)");
  ok(A.account(meta("bbbbbbbbbbbbbbbb", "codex")).id === "gpt", "a Codex conversation: a Codex subscription");
  A.limited(meta("aaaaaaaaaaaaaaaa"));
  const moved = A.account(meta("aaaaaaaaaaaaaaaa"));
  ok(moved.id !== first.id && ["work", "home"].includes(moved.id), "its turn ended limited: the next turn moves to the other", moved);
  A.limited(meta("aaaaaaaaaaaaaaaa"));
  ok(["work", "home"].includes(A.account(meta("aaaaaaaaaaaaaaaa")).id), "both limited: it keeps one (the turn says why), never none");
  const refused = (accounts) => { const d = join(home, `bad-${Math.random().toString(36).slice(2)}`); mkdirSync(d); writeFileSync(join(d, "accounts.json"), JSON.stringify({ v: 1, data: { accounts } })); try { accountChoice(d); return null; } catch (x) { return x; } };
  ok(/twice/.test(refused([{ id: "x", agent: "claude" }, { id: "x", agent: "claude" }])?.message ?? ""), "an id listed twice for one program: the file is refused");
  ok(refused([{ id: "../x", agent: "claude" }]) && refused([{ id: "x", agent: "gemini" }]) && refused([{ id: "x", agent: "claude", configDir: "" }]), "an id with odd characters, an unknown program, an empty config folder: refused");
}

// ================= the models a client may choose
{
  ok(codexCatalog("not json").length === 0 && codexCatalog("{}").length === 0 && codexCatalog(JSON.stringify({ models: "x" })).length === 0, "Codex's catalog: output that isn't a catalog gives no models (its default only)");
  const many = codexCatalog(JSON.stringify({ models: Array.from({ length: 60 }, (_, i) => ({ slug: `m${i}`, visibility: "list", priority: i })) }));
  ok(many.length === 40 && many[0].slug === "m0", "…at most 40 models, by priority");
  ok(codexCatalog(JSON.stringify({ models: [{ slug: "-m", visibility: "list" }, { slug: "ok", visibility: "list", display_name: "x".repeat(200) }] })).map((m) => `${m.slug}:${m.name.length}`).join() === "ok:60", "…a slug that could be read as a flag left out; names cut to 60 characters");
}

// ================= the host, in this process
{
  const H = startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  const p = H.pairingLink();
  const u = new URL(p.link);
  ok(u.origin === "https://sagebrush.space" && u.pathname === "/agents/" && u.search === "" && new URLSearchParams(u.hash.slice(1)).get("pair") === p.code && new URLSearchParams(u.hash.slice(1)).get("host") === H.transport.keys.id, "the pairing link: the page, with the pairing in the fragment only (never the query)", p.link);
  ok(H.tools.names().includes("ask_person") && H.endpoint.url.startsWith("http://127.0.0.1:"), "the agents' tools: ask_person, on a loopback endpoint");
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client, reply } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: p.code });
  ok(reply?.result?.paired === "new", "a browser pairs with the link's code", reply);
  const cr = await client.call("chat.create", { agent: "claude", title: "first" });
  const id = cr.result?.conversation?.id;
  ok(/^[a-z2-7]{16}$/.test(id ?? ""), "chat.create works on the assembled host", cr);
  await client.call("chat.send", { conversation: id, id: "m1", text: "hello host" });
  ok(await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.event?.type === "turn_finished"), 15_000), "a turn runs on the stub agent, its events notified to the client");
  ok(client.notes.some((n) => n.method === "chat.event" && n.params.event.params.event?.text === "stub reply to: hello host"), "…with the reply");
  // (the agent's own tool, through the host's endpoint, for its conversation)
  const r = await H.tools.call(id, "ask_person", { question: "Shall I go on?" });
  ok(/finish your turn/.test(r.text) && await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.method === "chat.ask")), "ask_person: the question reaches the client as a chat.event");
  // (what a client may choose per conversation: Claude's aliases and levels, Codex's catalog from the program itself)
  const models = (await client.call("chat.models", {})).result;
  ok(models?.claude?.models?.map((m) => m.slug).join() === CLAUDE_MODELS.map((m) => m.slug).join() && models.claude.efforts.includes("high"), "chat.models: Claude Code's model aliases and thinking levels", models);
  ok(models?.codex?.models?.map((m) => m.slug).join() === "gpt-stub,gpt-stub-mini" && models.codex.models[0].isDefault === true, "…and Codex's own catalog (its listed models, by priority; a hidden one and one that isn't a plain option left out)", models?.codex);
  ok(models?.codex?.models?.[0]?.efforts?.join() === "medium", "…each Codex model with its levels, a level that isn't a plain option left out");
  const list = await client.call("chat.list", {});
  ok(list.result?.chats?.[0]?.asking === "Shall I go on?", "…and chat.list shows the conversation waiting for the person");
  H.stop();
  ok(await until(async () => { try { await fetch(`${H.endpoint.url}/tools/list`, { method: "POST" }); return false; } catch { return true; } }, 5000), "stop(): the tool endpoint is closed");
}

// ================= the command line
{
  const p = spawnTracked(process.execPath, [new URL("../src/main.ts", import.meta.url).pathname, "--dir", join(home, "cli"), "--work", join(home, "cliwork"), "--port", "0", "--origin", "http://localhost:9", "--name", "cli host"], { env: { ...process.env, SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), SB_RELAY_TOKEN: "never-on-argv" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  ok(await until(() => /#[^ \n]*pair=/.test(out), 15_000) && !/\?[^ \n]*pair=/.test(out), "`sagebrush host` prints the pairing link, its pairing in the fragment", out);
  ok(/loopback port \d+/.test(out), "…and the loopback port");
  p.kill("SIGTERM");
  ok(await until(() => p.exitCode !== null, 5000) && p.exitCode === 0, "SIGTERM: it stops cleanly", p.exitCode);
}
done();
