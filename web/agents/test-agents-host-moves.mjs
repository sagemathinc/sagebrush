// ci: web-hosts.1 order=64 runner=bun
// A host's link as it moves from one connection to another (page/host-live.ts), with stand-ins for the connections: what
// each tells reaches the link's users once and only from the one in use, the one moved from stays until its calls are
// answered, and calls made as a better way breaks wait for the relay and come back unsent when there is none. A better way
// that only doesn't answer is given as long as the relay's, and closed after that.
//   bun web/agents/test-agents-host-moves.mjs
import { check } from "../../host/test/kit.mjs";

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k) };
globalThis.location = new URL("http://localhost/agents/");
globalThis.document = { visibilityState: "visible", addEventListener() {}, body: { classList: { toggle() {} } } };
// (no site and no relay answers)
globalThis.fetch = async () => { throw new Error("offline"); };
const { connection, dropLink, linkOf } = await import("./page/host-live.ts");

const { ok, done } = check("agents-host-moves"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const record = { id: "a".repeat(26), name: "lab box", key: "A".repeat(43), relay: "wss://relay.example", paired: 1 };
const stand = (name) => { let end; const c = { name, waiting: 0, ended: null, closed: new Promise((r) => { end = r; }), call: async (m) => ({ result: `${name} ${m}` }), alive: async () => true, silent: () => 0, dated: false, close(code, reason) { c.ended ??= [code, reason]; end({ code, reason }); } }; return c; };
const hello = { result: {} };

const L = linkOf(record), told = [], states = [];
L.notify.add((m) => told.push(m)); L.state.add(() => states.push(!!L.client));
const relay = connection(L), near = connection(L), one = stand("relay"), two = stand("near");
relay.onNotify("early"); relay.take(one, "relay", hello);
relay.onNotify("a"); near.onNotify("a");
one.waiting = 1;
near.take(two, "near", hello);
relay.onNotify("b"); near.onNotify("b");
ok(told.join() === "a,b" && L.gen === 2 && states.join() === "true,true", "each notification reaches the link's users once, from the connection in use, before a move and after; and a move is told as an opening, never as a close", [told, L.gen, states]);
await sleep(1300);
const stays = one.ended;
relay.onTimeout(); relay.onClose({ code: 1006, reason: "" });
one.waiting = 0;
await sleep(1200);
ok(stays === null && one.ended?.join() === "1000,moved" && L.client === two, "the one moved from stays while a call of its waits for an answer, and is closed after; nothing it says then touches the link", [stays, one.ended]);

// (…and one that breaks meanwhile, or is closed with a call waiting: users who had caught up already do so again)
{
  const a = stand("relay"), b = stand("near"), gen = L.gen, n = states.length;
  connection(L).take(a, "relay", hello); a.waiting = 1; near.take(b, "near", hello);
  const before = [L.gen, states.length];
  a.close(4408, "it stopped answering"); await sleep(50);
  ok(before.join() === [gen + 2, n + 2].join() && L.gen === gen + 3 && states.length === n + 3 && L.client === b, "one moved from that ends without an answer to its calls: told as an opening, so that what they were for is looked at again", [before, L.gen, states]);
  states.length = 2;
}
const t0 = performance.now();
near.onClose({ code: 1006, reason: "" });
const during = !!L.client && states.length === 2, call = L.client?.call("chat.list", {}), r = await call, ms = performance.now() - t0;
ok(during && r?.unsent === true && !!r.closed && L.client === null && states.join() === "true,true,false" && ms < 5000, "a better way breaks: nothing is told and calls wait while the relay is dialed; there's none: they come back unsent, and it's told once", { during, r, states, ms });

// (a host that stands still for a while: the page asks after a second and a half, and again beside the relay, not there here)
{
  const still = async (awake) => {
    const c = stand("direct"), t = performance.now(), way = connection(L), left = () => awake - (performance.now() - t);
    // (as host-client.ts: true once the host answers, false after `ms`)
    c.alive = async (ms, slow) => { const says = slow && setTimeout(slow, 3000); await sleep(Math.max(0, Math.min(ms, left()))); clearTimeout(says); return left() <= 0; };
    c.silent = () => performance.now() - t;
    way.take(c, "direct", hello); L.record = { ...record };
    const quiet = [], look = () => quiet.push(L.quiet); L.tried.add(look);
    way.onSilent();
    const over = await Promise.race([c.closed.then(() => Math.round(performance.now() - t)), sleep(awake + 500).then(() => 0)]);
    L.tried.delete(look);
    return { over, quiet: quiet.join(), kept: !c.ended, end: c.ended };
  };
  const three = await still(3000), six = await still(6000), ever = await still(30_000);
  ok(three.over === 0 && three.kept && three.quiet === "true,false" && six.over === 0 && six.kept && six.quiet === "true,false", "a better way whose host stands still for 3 seconds, or 6, is kept, and its calls with it; with no relay to be had it's shown as not answering, till it does", [three, six]);
  ok(ever.over > 9000 && ever.over < 11_500 && ever.end?.[0] === 4408, "…one that doesn't answer for 10 seconds is closed", ever);
}
const three = stand("relay"), four = stand("near");
three.waiting = 1;
connection(L).take(three, "relay", hello); connection(L).take(four, "near", hello);
dropLink(record.id);
ok(three.ended?.[1] === "forgotten" && four.ended?.[1] === "forgotten", "a host forgotten: its connection is closed, and one moved from that still waits", [three.ended, four.ended]);
done();
