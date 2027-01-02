// Which subscription a turn ran on (host/src/agents/paid-by.ts): a random number in the chat's log, what it stands for in
// the host's own file, and the two joined only for a paired client (usage.rows with `subs`). Not in an agent's tool, nor in
// a chat made into a file; a number from elsewhere stands for nothing here.
//   bun host/test/test-paid-by.mjs
// ci: checks.1 order=68 runner=bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eventOf } from "../src/agentfile/format.ts";
import { accountChoice, ACCOUNTS } from "../src/agents/accounts.ts";
import { PaidBy } from "../src/agents/paid-by.ts";
import { readStatus } from "../src/agents/programs.ts";
import { startHost } from "../src/main.ts";
import { writeState } from "../src/state-file.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("paid-by"), J = JSON.stringify, home = tempHome(), NUM = /^[0-9a-f]{8}$/;
process.env.CLAUDE_CONFIG_DIR = join(home, "claude-own"); process.env.CODEX_HOME = join(home, "codex-own");

// ================= the book
{
  const f = join(home, "paid-by.json"), open = () => new PaidBy(f); let B = open();
  const a = B.of("claude", "one"), c = B.of("codex", "one");
  ok(NUM.test(a) && NUM.test(c) && a !== c && B.of("claude", "one") === a && open().of("claude", "one") === a, "a number for each subscription, drawn once, the same after a restart", [a, c]);
  B.said("claude", "one", "X", true); ok(B.of("claude", "one") === a && J(B.says([a])) === J({ [a]: { agent: "claude", of: "X", ids: ["one"] } }), "its program says whose it is: the number stays, and the turns before are its too", B.says([a]));
  B.said("claude", "one", "Y", true); const b = B.of("claude", "one");
  ok(b !== a && B.says([a, b])[a].of === "X" && B.says([a])[a].ids.length === 0 && B.says([b])[b].of === "Y", "another account under the same name: another number, and the old one still says whose it was", B.says([a, b]));
  B.said("claude", "one", "X", true); ok(B.of("claude", "one") === a, "the first one back: the number it had");
  B.said("claude", "two", "X", true); ok(B.of("claude", "two") === a && J(B.says([a])[a].ids) === J(["one", "two"]), "one subscription signed in to twice: one number", B.says([a]));
  B.said("codex", "one", "X", true); ok(B.of("codex", "one") === c, "another program's is another subscription");
  B.left("codex", "one"); const c2 = B.of("codex", "one"); ok(c2 !== c && B.says([c])[c].of === "X", "signed out: who signs in there next has another number", [c, c2]);
  B.said("codex", "one", "X", true); ok(J(B.says([c2])[c2].of) === J("X") && B.of("codex", "one") === c, "…and if it's the same one again, both numbers say so, and the first is used", B.says([c, c2]));
  B.said("claude", "three", "Z", false); const z = B.of("claude", "three"); ok(B.says([z])[z].of === undefined && !J(B.says([z])).includes("Z"), "no organization named: nothing that would be the same elsewhere is given out", B.says([z]));
  B.said("claude", "three", "W", false); ok(B.of("claude", "three") !== z, "…but another account there is known all the same");
  ok(J(B.says(["deadbeef"])) === "{}", "a number that isn't this computer's stands for nothing");
  writeFileSync(f, '{"v":99,"data":{}}'); B = open(); ok(B.of("claude", "one") === undefined && readFileSync(f, "utf8") === '{"v":99,"data":{}}', "a newer host's file is left as it is, and nothing is noted");
  const st = (o) => readStatus("claude", J({ loggedIn: true, email: "a@example.com", ...o }), "");
  ok(st({ orgId: "o" }).whole === true && st({}).whole === undefined && st({}).mark, "Claude Code says an organization, or none");
}

// ================= the sign-ins
{
  const dir = join(home, "signins"); mkdirSync(dir); const places = ["a", "b"].map((n) => { const d = join(home, `in-${n}`); mkdirSync(d); return d; });
  writeState(join(dir, "accounts.json"), ACCOUNTS, { accounts: places.map((configDir, i) => ({ id: "ab"[i], agent: "claude", configDir })) });
  const who = { [places[0]]: { signedIn: true, who: "a", mark: "A", whole: true }, [places[1]]: { signedIn: true, who: "key", paid: true } };
  const programs = { findAsync: async () => ({ bin: "x", how: "host" }), find: () => ({ bin: "x", how: "host" }), statusAsync: async (_k, env) => who[env.CLAUDE_CONFIG_DIR] ?? { signedIn: false } };
  const A = accountChoice(dir, () => {}, { programs, limits: { firstMs: 1e9 } }), on = (chat, id) => { A.beginOn("claude", chat, id); return A.account({ id: chat, agent: "claude" }); };
  await A.list();
  const one = on("c1", "a"), key = on("c2", "b");
  ok(NUM.test(one.sub) && A.subs([one.sub])[one.sub].of === "A", "a turn's account says its subscription's number, and the host knows whose", [one, A.subs([one.sub])]);
  ok(key.id === "b" && key.sub === undefined, "an API key is no subscription: no number", key);
  who[places[0]] = { signedIn: true, who: "n", mark: "N", whole: true }; await A.list();
  const next = on("c1", "a"); ok(next.sub !== one.sub && A.subs([next.sub])[next.sub].of === "N" && A.subs([one.sub])[one.sub].of === "A", "another account signed in there: the next turn has another number", A.subs([one.sub, next.sub]));
  A.stop();
}

// ================= a host, its paired client, and everyone else
{
  const S = new URL("./stubs/", import.meta.url).pathname, dir = join(home, "state");
  const H = startHost({ dir, name: "lab box", home, work: join(home, "work"), site: "http://x", port: 0, given: { claude: join(S, "claude"), codex: join(S, "codex") }, log: () => {} });
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client: c } = await pairedClient({ ...at, device: newDevice() }, { code: H.transport.pairing().code }), rows = async (more) => (await c.call("usage.rows", { from: Date.now() - 86_400_000, to: Date.now() + 86_400_000, tz: "UTC", ...more }));
  const chat = (await c.call("chat.create", { agent: "claude" })).result.conversation.id; await c.call("chat.send", { conversation: chat, id: "m1", text: "hello" });
  await until(async () => (await rows({})).result?.rows.length, 20_000);
  const events = H.chats.get(chat).after(0, 1e9), sub = events.filter((e) => e.params.event?.type === "turn_usage").at(-1)?.params.event.sub;
  ok(NUM.test(sub), "a turn's record in the chat's log has the number", sub);
  const r = (await rows({ subs: true })).result;
  ok(r.rows[0].sub === sub && r.rows[0].output > 0 && r.subs[sub].agent === "claude", "a paired client that asks is told which it was", r);
  const old = (await rows({})).result; ok(!J(old).includes(sub) && old.subs === undefined, "one that doesn't ask (an older page) gets the rows as before", old);
  ok((await rows({ subs: "yes" })).error?.code === -32602, "subs: true or false");
  const file = events.map(eventOf).filter(Boolean); ok(file.length > 3 && !J(file).includes(sub), "a chat made into a file hasn't the number");
  ok(eventOf({ t: Date.now(), method: "turn.event", params: { turn_id: "t", agent: "claude", event: { type: "turn_usage", sub, usage: { input_tokens: 9, output_tokens: 9 } } } }) === null, "…and a file that brings one, also one that exists here, has it left out as it's taken in");
  H.chats.get(chat).append("turn.event", { turn_id: "else", agent: "claude", event: { type: "turn_usage", sub: "deadbeef", usage: { input_tokens: 0, output_tokens: 0 }, models: [{ model: "claude-opus-5-6", input_tokens: 5, output_tokens: 7 }] } });
  const two = (await rows({ subs: true })).result; ok(two.rows.length === 2 && two.rows.filter((x) => x.sub).length === 1 && !J(two).includes("deadbeef"), "a number from elsewhere in a log: that turn's subscription isn't known", two);
  const tool = J(await H.tools.call(chat, "usage_rate", {})); ok(!tool.includes(sub) && !/[0-9a-f]{32}/.test(tool), "an agent's tool has neither the number nor whose it is", tool);
  ok((await c.call("usage.weeks", { days: 28 })).result?.subs && (await c.call("usage.weeks", { days: 29 })).error?.code === -32602 && (await c.call("usage.weeks", {})).result?.subs, "the weeks' numbers of up to 28 days");
  const stranger = await pairedClient({ ...at, device: newDevice() }, {}); ok(!(await stranger.client?.call("usage.rows", { from: 0, to: Date.now(), tz: "UTC", subs: true }, 1500))?.result, "one that isn't paired gets nothing");
  ok(existsSync(join(dir, "paid-by.json")), "what it stands for is in the host's own file");
  c.close?.(); H.stop();
}
done();
