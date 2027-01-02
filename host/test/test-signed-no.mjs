// The person's signed no for a computer (host/src/peers/, docs/global.md), with whole hosts over the real relay on this
// machine: from then on no agent there reaches one on the others, no note and no post goes either way, and each side refuses by itself, also where the
// other hasn't heard of it, or doesn't keep to it.
//   bun host/test/test-signed-no.mjs
// ci: checks.1 order=63 runner=bun
import { chmodSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { textOf } from "../src/global/records.ts";
import { idOf } from "../src/global/store.ts";
import { dialHost } from "../src/link/dialhost.ts";
import { startHost } from "../src/main.ts";
import { startRelay } from "../src/relay/relay.ts";
import { b64u } from "../src/relay/wire.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";

const { ok, done } = check("signed-no"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, TOKEN = "t".repeat(32), port = await freePort(), url = `ws://127.0.0.1:${port}`;
chmodSync(join(STUBS, "claude"), 0o755); process.env.STUB_LOG = join(home, "stub.log");
const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), dev = newDevice(), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
const relay = startRelay({ origin: url, port, admit: ({ token }) => (token === TOKEN ? { account: "me" } : null) });
const logs = [], start = (name) => startHost({ dir: join(home, name), name, work: join(home, `${name}-w`), port: 0, origins: [], relay: { url, token: TOKEN }, site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: (l) => logs.push(`${name}: ${l}`), peers: { awayMs: 4000, retryMs: 300 } });
const keyOf = (H) => b64u(H.transport.keys.noise.raw), id = (H) => H.transport.keys.id, on = (H) => H.peers.list().hosts.filter((x) => x.connected).map((x) => x.name).sort().join();
/** What the page signs for the person on a computer, after the last such word on it. */
const last = new Map(), says = async (H, name, linked) => {
  const was = last.get(name), r = { v: 2, kind: "host", of: keyOf(H), after: was ? [idOf(was)] : [], n: (was?.n ?? 0) + 1, by: { key }, data: { id: id(H), name, linked } };
  const signed = { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") };
  last.set(name, signed); return signed;
};
/** The person's page for a moment: paired with a computer, it gives it these, and is gone. */
async function page(H, records) {
  const first = !H.transport.sessions.list().devices.length, { client, reply } = await pairedClient({ url: `${url}/v1/connect?host=${id(H)}`, hostId: id(H), hostKey: H.transport.keys.noise.raw, token: TOKEN, device: dev }, { kind: "browser", ...(first ? { code: H.pairingLink().code } : {}) });
  if (!reply?.result) throw new Error(JSON.stringify(reply));
  await client.call("global.hello", { key }); const r = (await client.call("global.give", { records })).result;
  client.close(); await client.closed; return r;
}
const has = (H, x) => [...H.global.all()].some((r) => JSON.stringify(r.rec.data).includes(x));
const note = (H, description) => H.memory.write({ kind: "fact", description, body: "", scope: "global" }, { by: "agent", conversation: "a".repeat(16) });
const tool = async (H, chat, name, args = {}) => (await H.tools.call(chat, name, args)).text;
const agent = (H, handle) => { const c = H.chats.create("claude", handle).id, r = H.messages.setAgent(c, { handle, tags: ["paper"] }); if (!r.ok) throw new Error(r.why); return c; };
const came = (H, chat) => H.chats.get(chat).after(0, 5000).filter((e) => e.method === "chat.message" && e.params.author === "agent").map((e) => e.params.text).join("\n");
/** As a program there that keeps to nothing: it dials with its computer's own key and asks. */
const dial = (from, to) => dialHost({ relay: { url, token: TOKEN }, keys: from.transport.keys, to: { id: id(to), key: keyOf(to) }, onNote: () => {} });

const box = start("box"), big = start("big");
try {
  ok(await until(() => [box, big].every((H) => H.transport.link.up), 15_000), "two computers at the relay");
  const yes = [await says(box, "box", true), await says(big, "big", true)];
  for (const H of [box, big]) await page(H, yes);
  const a = agent(box, "inside"), b = agent(big, "outside");
  // ---- with a yes: what the no has to end
  ok(await until(() => on(box) === "big" && on(big) === "box", 15_000) && await until(async () => /@outside@big/.test(await tool(box, a, "list_agents")) && /@inside@box/.test(await tool(big, b, "list_agents")), 15_000), "with the person's yes they work together, and each one's agent sees the other's");
  await tool(box, a, "send_message", { to: "outside@big", text: "before, from inside" }); await tool(big, b, "send_message", { to: "inside@box", text: "before, from outside" }); note(big, "big's first note");
  ok(await until(() => came(big, b).includes("before, from inside") && came(box, a).includes("before, from outside") && has(box, "big's first note"), 20_000), "…messages go both ways, and a note");
  const open = await dial(box, big), sees = await open.call?.("global.have", {}), secret = box.peers.secret(id(big), "tags"); open.close?.();
  ok(sees?.result?.ids.length > 0 && !!secret, "…and its key opens the door", sees);

  // ---- the no, told to the other computer alone: this one hasn't heard of it
  const no = await says(box, "box", false);
  ok((await page(big, [no])).took?.length === 1 && await until(() => on(big) === "" && on(box) === "", 15_000), "the person's no, told to the other one alone: not connected any more", [big.peers.list(), box.peers.list()]);
  const s1 = await tool(box, a, "send_message", { to: "outside@big", text: "after, from inside" }), s2 = await tool(big, b, "send_message", { to: "inside@box", text: "after, from outside" });
  note(box, "box's later note"); note(big, "big's later note");
  const post = (H, text) => H.board.post({ title: text, text, scope: "global" }, { conversation: "a".repeat(16) }, H.board.scopesFor([])); post(box, "box's later post"); post(big, "big's later post");
  const forced = await dial(box, big); forced.close?.();
  ok("failed" in forced && forced.refused === true && forced.failed.code === 4401, "asked with its own key, as a program would that keeps to nothing: refused at the door", forced);
  await sleep(3000);
  ok(!came(big, b).includes("after") && !came(box, a).includes("after"), "no message of an agent goes either way", [s1, s2]);
  ok(!/Delivered/.test(s1) && !/Delivered/.test(s2) && !/@inside@box/.test(await tool(big, b, "list_agents")), "…and neither is told that it did; the agents there aren't listed any more", [s1, s2]);
  ok(!has(big, "box's later") && !has(box, "big's later"), "no note and no post either way");

  // ---- told to this one too
  await page(box, [no]);
  ok(!box.peers.list().hosts.length && !big.peers.list().hosts.length && !/@outside@big/.test(await tool(box, a, "list_agents")) && !/Delivered/.test(await tool(box, a, "send_message", { to: "outside@big", text: "after, again" })), "told to this one too: it works with none, and its agents see none");
  const back = await dial(big, box); back.close?.();
  ok("failed" in back && back.refused === true, "…and it lets the other in no more, by its own key", back);
  await sleep(1500); ok(!came(big, b).includes("after") && !has(big, "box's later") && !has(box, "big's later"), "still nothing either way");

  // ---- the person's yes again
  const again = await says(box, "box", true); for (const H of [box, big]) await page(H, [again]);
  ok(await until(() => on(box) === "big" && on(big) === "box", 20_000) && await until(() => has(box, "big's later note") && has(big, "box's later note"), 20_000), "a yes after it: they work together again", [box.peers.list(), big.peers.list()]);
} finally { box.stop(); big.stop(); relay.stop(); }
done();
