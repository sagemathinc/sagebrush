// An agent outside is let in (outside/link.ts, join.ts, the relay's admission by key): the link it prints, what its person's
// page does with it, and the way in it has from then on, with no token. The page and the site's own answer (web/cloud/
// hostrelay/server.ts, its own suites) are stand-ins here; the relay, a host and the commands are the real ones.
//   bun host/test/test-outside-connect.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dialHost } from "../src/link/dialhost.ts";
import { loadKeys } from "../src/link/keys.ts";
import { readAsking, wordOf } from "../src/outside/link.ts";
import { b64u, signer, unb64u } from "../src/relay/wire.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";
import { agentOn, came, give, hostAt, P1, person, relayAt } from "./outside-kit.mjs";

const { ok, done } = check("outside-connect");
const home = tempHome(), CLI = new URL("../src/cli.ts", import.meta.url).pathname, AGENTS = join(home, "agents"), dir = join(AGENTS, "sagebrush");
process.env.SAGEBRUSH_OUTSIDE_HOME = AGENTS;
const relay = await relayAt(home), SITE = relay.url.replace("ws:", "http:"), me = await person(relay), A = hostAt(home, relay, "a", "Studio");
await until(() => A.transport.link.up, 15_000);
const pa = await me.pair(A), words = [await me.host(A), await me.project(P1, "Landing page")];
await give(pa, ...words);
const docs = await agentOn(A, pa, "docs");
const run = (...args) => { const p = spawnTracked(process.execPath, [CLI, "outside", ...args], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SAGEBRUSH_SITE: SITE } }), r = { out: "", err: "", p }; p.stdout.on("data", (d) => { r.out += d; }); p.stderr.on("data", (d) => { r.err += d; }); r.over = new Promise((f) => p.on("close", (code) => f(Object.assign(r, { code })))); return r; };
const go = (...args) => run(...args).over, linkIn = (t) => /^http:\S+$/m.exec(t)?.[0];
/** The page: it dials who asks, with the link's code. */
const meet = async (a, code = a.code) => { const r = await pairedClient({ url: `${relay.url}/relay/v1/connect?host=${a.id}`, hostId: a.id, hostKey: unb64u(a.key, 32), token: relay.token, device: me.device }, { kind: "browser", ...(code ? { code } : {}) }); return r; };

let a;
{ // ---- what it prints
  ok((await go("connect", "No Good")).code === 2 && (await go("send", "docs", "x")).code === 1, "a name it can't have; and nothing is sent before it's connected");
  const c = await go("connect", "sagebrush", "--computer", "work laptop", "--no-wait"), link = linkIn(c.out), hash = new URL(link).hash, r = readAsking(hash, SITE, Date.now()); a = r.asks;
  ok(c.code === 0 && link.startsWith(`${SITE}/agents/#`) && a?.name === "sagebrush" && a.computer === "work laptop" && c.out.includes(wordOf(a)) && a.id === loadKeys(dir).id, "a link with who asks after its #, and letters to compare", [c, r]);
  const swap = (k, v) => { const q = new URLSearchParams(hash.slice(1)); q.set(k, v); return readAsking(`#${q}`, SITE, Date.now()); }, other = signer(new Uint8Array(32).fill(7));
  ok(swap("sign", b64u(other.pub)).why && swap("until", String(a.until + 1)).why && readAsking(hash, "https://other.example", Date.now()).why && /too old/.test(readAsking(hash, SITE, a.until).why) && readAsking("#pair=x", SITE, 0) === null, "a link with another's key, another day, for another site, or too old: not used");
  ok(wordOf({ ...a, key: "B".repeat(43) }) !== wordOf(a), "…and with another channel key it shows other letters");
  const s = await go("status"), d = await go("doctor");
  ok(s.code === 1 && s.out.includes(link) && d.code === 1 && /NOT {2}not let in yet/.test(d.out) && (await go("inbox")).code === 1, "till it's let in: status and doctor say so, with the link", [s, d]);
  ok(linkIn((await go("connect", "sagebrush", "--no-wait")).out) === link, "asked again: the same link");
  ok((await meet(a)).failed?.code === 4404, "nobody reaches it before its person pressed Allow");
  // killed meanwhile
  const lock = spawnTracked("fuser", [join(dir, "lock.db")], { stdio: ["ignore", "pipe", "ignore"] }); let pids = ""; lock.stdout.on("data", (x) => { pids += x; }); await new Promise((f) => lock.on("close", f));
  for (const p of pids.trim().split(/\s+/).filter(Boolean)) process.kill(Number(p), "SIGKILL");
  ok(!!pids.trim() && linkIn((await go("status")).out) === link, "its program was killed: the next one goes on with the same link", pids);
}
const K = loadKeys(dir), to = { id: A.idOf, key: A.keyOf }, dial = (keys, more = {}) => dialHost({ relay: { url: relay.url }, keys, to, kind: "outside", onNote() {}, ...more });
{ // ---- the relay, by key
  ok((await dial(K)).failed?.code === 4403, "the relay lets no key in that no person let in");
  relay.letKey(K.id);
  const r = await dial(K);
  ok(r.failed?.code === 4401 && r.why === "unknown", "let in at the relay, and no host takes it before the person's word is there", r);
  const other = signer(new Uint8Array(32).fill(9)), as = (sign) => ({ ...K, signPub: K.signPub, sign });
  const no = []; for (const sign of [other.sign, (t) => K.sign(t.replace(A.idOf, "b".repeat(26))), (t) => K.sign(t.replace(/\S+$/, "x"))]) no.push(await dial(as(sign)));
  // (refused: a host answered, so the relay had let it through)
  ok(no.every((x) => x.failed?.code === 4401 && !x.refused), "a key somebody only knows of, a signature for another host, or one for another time: the relay itself refuses", no);
}
{ // ---- Allow
  const w = run("connect", "sagebrush", "--wait");
  const bad = await until(async () => { const r = await meet(a, "A".repeat(26)); return r.reply?.error ? r : null; }, 15_000);
  ok(bad?.reply.error.data.reason === "bad-code" && !existsSync(join(dir, "agent.json")), "who doesn't have the link's code (the relay itself, say) can't say who its person is", bad);
  let c = null; await until(async () => { const r = await meet(a); c = r.client ?? null; return !!c; }, 15_000);
  const no = await c.call("outside.meet", { root: me.key, records: words }), yes = await me.lets({ key: b64u(K.noise.raw), id: K.id }), forged = structuredClone(yes); forged.data.projects = ["pj-" + "c".repeat(16)];
  const no2 = await c.call("outside.meet", { root: me.key, records: [...words, forged] }), stranger = await person(relay), no3 = await c.call("outside.meet", { root: stranger.key, records: [...words, yes] });
  ok([no, no2, no3].every((x) => /none of these records/.test(x.error?.message)) && !existsSync(join(dir, "agent.json")), "records that don't let it in, a changed one, or ones another browser signed: it doesn't go by them", [no, no2, no3]);
  ok((await c.call("hello", {})).error && /no method|unknown|not/i.test(JSON.stringify((await c.call("chat.list", {})).error ?? {})), "it answers nothing else");
  await give(pa, yes);
  const r = await c.call("outside.meet", { root: me.key, records: [...words, yes] }), over = await w.over;
  ok(r.result?.name === "sagebrush" && over.code === 0 && /Connected: you are sagebrush@outside, in Landing page\./.test(over.out) && new RegExp(`^The computers whose agents you write with: studio\\. If your person doesn't know one`, "m").test(over.out), "the page says who the person is: the command that waited says it's connected, and with whose computers", [r, over]);
  const s = await go("send", "docs", "Here I am.");
  ok(s.code === 0 && came(A, docs)[0]?.text === "Here I am." && !JSON.parse(readFileSync(join(dir, "agent.json"), "utf8")).data?.relay?.token, "…and at once it writes to an agent there, with no token anywhere", [s, came(A, docs)]);
  ok(!existsSync(join(dir, "asking.json")) && !existsSync(join(dir, "sessions.json")) && (await until(async () => (await meet(a)).failed?.code === 4404, 5000)), "from then on nobody can reach it: it only dials");
  ok((await go("connect", "sagebrush")).out.startsWith("Connected: you are sagebrush@outside"), "connect again: it is already");
}
{ // ---- the person ends it: the relay doesn't take its key
  relay.noKey(K.id); await go("stop");
  const w = await go("inbox", "--wait", "--for", "20s");
  ok(w.code === 4 && /disconnected in Sagebrush, or the person's account there was closed/.test(w.out), "its key taken away at the relay, and no host was reached: it knows that it's ended", w);
  const d = await go("disconnect"), c = await go("connect", "sagebrush", "--no-wait"), b = readAsking(new URL(linkIn(c.out)).hash, SITE, Date.now()).asks;
  ok(d.code === 0 && b.name === "sagebrush" && b.id !== a.id && b.key !== a.key, "it disconnected itself, and asks anew: with other keys", [d, c]);
  // too late
  await go("stop"); const f = join(dir, "asking.json"), x = JSON.parse(readFileSync(f, "utf8")), at = JSON.stringify(x).includes('"data"') ? x.data : x; at.until = Date.now() + 2500; writeFileSync(f, JSON.stringify(x));
  const late = await go("connect", "sagebrush", "--wait");
  ok(late.code === 3 && /Nobody pressed Allow in time/.test(late.out) && !existsSync(f), "nobody pressed Allow in time: said, with a code of its own", late);
}
await go("stop"); A.stop(); await relay.stop();
done();
