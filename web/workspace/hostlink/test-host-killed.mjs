// ci: web-runner order=614 runner=bun
// A host killed outright (SIGKILL) while its agents work, and started again: the page's own connection and its model of
// the chats (host-client.ts, host-chats.ts), against the real host (host/src/cli.ts) with the stand-in agents. After it:
//   - every message sent before, or while it was gone, is there, and ran once: what was queued, what a turn had only been
//     given, what never left the page;
//   - a turn that was cut off says so, also to a page opened later;
//   - the next start finds nothing more to say or run.
//   bun web/workspace/hostlink/test-host-killed.mjs
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { adminCall } from "../../../host/src/release/ask.ts";
import { check, freePort, spawnTracked, tempHome, until } from "../../../host/test/kit.mjs";
import { deviceKey } from "./device-key.ts";
import { connectHost, hello } from "./host-client.ts";
import { HostChats } from "./host-chats.ts";

const { ok, done } = check("host-killed");
const home = tempHome(), dir = join(home, "state"), work = join(home, "work"), port = await freePort();
const STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname, CLI = new URL("../../../host/src/cli.ts", import.meta.url).pathname;
const hold = join(home, "hold");

let H = null, out = "";
const env = { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: join(home, "claude"), SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), STUB_HOLD: hold, SB_HOST_SERVICE: "1" };
async function start() {
  H = spawnTracked(process.execPath, [CLI, "run", "--dir", dir, "--work", work, "--port", String(port), "--name", "killed"], { env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [H.stdout, H.stderr]) s.on("data", (d) => { out += d; });
  return until(() => adminCall(dir, "status").then((s) => s?.pid === H.pid && s, () => null), 30_000);
}
async function kill() { const p = H; p.kill("SIGKILL"); await until(() => p.signalCode === "SIGKILL"); }

const store = (() => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async () => { k = undefined; } }; })();
const device = await deviceKey(store);
let at = null;
/** a page, on its own connection */
async function page() {
  const P = { client: null, unsent: [] };
  P.chats = new HostChats({
    call: async (m, p, t) => (P.client ? P.client.call(m, p, t) : { closed: { code: 1006, reason: "not connected" }, unsent: true }),
    get dated() { return !!P.client?.dated; },
  }, { unsent: (_c, t) => P.unsent.push(t) });
  P.open = async (code) => {
    const up = await connectHost(at, { device, onNotify: (m, p) => P.chats.notify(m, p), onClose: () => { P.client = null; } });
    if (!up.client) return false;
    const h = await hello(up.client, { code });
    if (!h.result) throw new Error(`no hello: ${JSON.stringify(h)}`);
    P.client = up.client;
    await P.chats.resume();
    return true;
  };
  return P;
}

try {
  ok(!!(await start()), "the host starts", out.slice(-600));
  const link = await adminCall(dir, "pair"), q = new URLSearchParams(link.link.split("#")[1]);
  at = { host: q.get("host"), key: q.get("key"), way: { port } };
  const P = await page();
  await P.open(q.get("pair"));
  const chat = async (agent = "claude") => { const c = await P.chats.create(agent); return { id: c.id, t: await P.chats.open(c.id) }; };
  const turns = (t) => t.entries.filter((e) => e.kind === "turn"), users = (t, text) => t.entries.filter((e) => e.kind === "user" && e.text === text);
  const said = (t) => turns(t).map((x) => x.parts.filter((p) => p.kind === "message").map((p) => p.text).join("")).join("\n");
  const times = (t, text) => said(t).split(`stub reply to: ${text}`).length - 1;

  // ---- four chats: a turn in the middle of its reply and two messages behind it; one with a steer its agent hasn't had;
  //      one whose turn is over; one that's only now sent
  const [a, b, c, d] = [await chat(), await chat(), await chat(), await chat()];
  for (const x of [a, b]) await P.chats.send(x.id, "hello");
  await until(() => [a, b].every((x) => turns(x.t)[0]?.outcome));
  writeFileSync(hold, "long work");
  await P.chats.send(a.id, "long work");
  await P.chats.send(a.id, "first behind it"); await P.chats.send(a.id, "second behind it");
  await P.chats.send(b.id, "slow start");
  const steer = await P.chats.send(b.id, "one more thing", { steer: true });
  await P.chats.send(c.id, "all done");
  ok(await until(() => turns(a.t).length === 2 && /\nstub/.test(said(a.t)) && turns(c.t)[0]?.outcome === "completed") && steer.state === "delivered" && users(a.t, "second behind it")[0]?.mode === "queued", "before: a reply is half there, messages wait, a steer is on its way", steer);
  const going = P.chats.send(d.id, "just now");
  await kill();
  const now = await going;
  ok(!("failed" in now), "a message on its way as the host is killed isn't said to have failed", now);
  await until(() => !P.client);
  const meanwhile = await P.chats.send(c.id, "while it was away");
  ok("failed" in meanwhile, "one that can't leave the page is said not to be sent, at once", meanwhile);

  // ---- up again
  ok(!!(await start()), "the host starts again", out.slice(-600));
  await until(() => P.open().catch(() => false), 15_000, 200);
  const again = await P.chats.send(c.id, "while it was away", { id: meanwhile.id });
  ok(["started", "queued"].includes(again.state), "…and sent once it's back, it goes", again);
  ok(await until(() => [a, b, c, d].every((x) => turns(x.t).length > 0 && turns(x.t).every((y) => y.outcome)) && times(a.t, "first behind it") >= 1 && times(b.t, "one more thing") >= 1, 20_000), "every turn is over", [a, b, c, d].map((x) => [turns(x.t).map((y) => y.outcome), said(x.t)]));
  const [, cut] = turns(a.t);
  ok(cut.outcome === "error" && /Sagebrush stopped while this ran/.test(cut.error?.message ?? "") && times(a.t, "long work") === 0, "the turn that was cut off says so, and doesn't run again", cut.error);
  ok(times(a.t, "first behind it") === 1 && said(a.t).includes("first behind it\n\nsecond behind it") && users(a.t, "first behind it").length === 1 && users(a.t, "first behind it")[0].mode === "sent", "what waited behind it ran, once, in its order", said(a.t));
  ok(times(b.t, "one more thing") === 1, "the steer its agent never had ran, once", said(b.t));
  ok(times(d.t, "just now") <= 1 && users(d.t, "just now").length === 1 && (times(d.t, "just now") === 1 || turns(d.t)[0]?.error?.code === "host_stopped"), "the one just sent is there once: it ran, or is said to have been cut off", [said(d.t), turns(d.t).map((x) => x.error)]);
  ok(times(c.t, "while it was away") === 1 && !P.unsent.length, "the one sent meanwhile ran, once", said(c.t));

  // ---- and once more with nothing going on: nothing changes; a page opened now reads the same
  const last = () => Promise.all([a, b, c, d].map(async (x) => (await P.client.call("chat.events", { conversation: x.id, after: 0, max: 1 })).result.last));
  const was = JSON.stringify(await last());
  await kill(); await until(() => !P.client);
  await start(); await until(() => P.open().catch(() => false), 15_000, 200);
  await new Promise((r) => setTimeout(r, 500));
  ok(JSON.stringify(await last()) === was, "killed again with nothing going on: the next start says nothing more, and runs nothing", [was, await last()]);
  const N = await page(); await N.open(); const t = await N.chats.open(a.id);
  ok(JSON.stringify(turns(t).map((x) => x.outcome)) === JSON.stringify(turns(a.t).map((x) => x.outcome)), "a page opened now shows the same turns");
} catch (e) { ok(false, "the suite ran", String(e?.stack ?? e)); }
done();
