// `sagebrush host` assembled (host/src/main.ts): the transport, the device and conversation verbs, the conversations
// on the drivers, and the agents' tool endpoint, in one process; the pairing link (its pairing in the fragment only);
// and the subscription each turn runs on (agents/accounts.ts: the pool, sticky, a limited one left for another).
//   bun host/test/test-host.mjs
// ci: checks.1 order=57 runner=bun
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNTS, accountChoice } from "../src/agents/accounts.ts";
import { startHost } from "../src/main.ts";
import { ERR } from "../src/protocol.ts";
import { RELEASE_PUBLIC_KEY } from "../src/release/key.ts";
import { writeState } from "../src/state-file.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("host");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");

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

// ================= the host, in this process
{
  const H = startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.1.0-dev", publicKey: RELEASE_PUBLIC_KEY, service: false }, log: () => {} });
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
  const list = await client.call("chat.list", {});
  ok(list.result?.chats?.[0]?.asking === "Shall I go on?", "…and chat.list shows the conversation waiting for the person");
  // (upgrades, from a paired device: the status, and an upgrade refused when the host isn't under a service)
  const hs = await client.call("host.status", {});
  ok(hs.result?.version === "0.1.0-dev" && hs.result?.service === false && hs.result?.installed === false, "host.status: the version, not under a service, not installed", hs);
  const hu = await client.call("host.upgrade", { when: "now" });
  ok(hu.result?.ok === false && /service/.test(hu.result?.error), "host.upgrade not under a service: refused, saying why", hu);
  ok((await client.call("host.upgrade", { when: "soon" })).error?.code === -32602, "host.upgrade: when is idle or now");
  H.chats.paused = "the host is restarting";
  const sp = await client.call("chat.send", { conversation: id, id: "m2", text: "during an upgrade" });
  ok(sp.error?.code === ERR.NOT_ALLOWED && /restarting/.test(sp.error.message), "while the host drains for an upgrade, chat.send is refused, saying why", sp);
  H.chats.paused = null;
  H.stop();
  ok(await until(async () => { try { await fetch(`${H.endpoint.url}/tools/list`, { method: "POST" }); return false; } catch { return true; } }, 5000), "stop(): the tool endpoint is closed");
}

// ================= the command line
{
  const p = spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", join(home, "cli"), "--work", join(home, "cliwork"), "--port", "0", "--origin", "http://localhost:9", "--name", "cli host"], { env: { ...process.env, SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), SB_RELAY_TOKEN: "never-on-argv" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  ok(await until(() => /#[^ \n]*pair=/.test(out), 15_000) && !/\?[^ \n]*pair=/.test(out), "`sagebrush host` prints the pairing link, its pairing in the fragment", out);
  ok(/loopback port \d+/.test(out), "…and the loopback port");
  p.kill("SIGTERM");
  ok(await until(() => p.exitCode !== null, 5000) && p.exitCode === 0, "SIGTERM: it stops cleanly", p.exitCode);
}
done();
