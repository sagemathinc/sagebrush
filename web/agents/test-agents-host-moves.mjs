// ci: web-hosts.1 order=64 runner=bun
// A host's link as it moves from one connection to another (page/host-live.ts), with stand-ins for the connections: what
// each tells reaches the link's users once and only from the one in use, the one moved from stays until its calls are
// answered, and calls made as a better way breaks wait for the relay and come back unsent when there is none.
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

const t0 = performance.now();
near.onClose({ code: 1006, reason: "" });
const during = !!L.client && states.length === 2, call = L.client?.call("chat.list", {}), r = await call, ms = performance.now() - t0;
ok(during && r?.unsent === true && !!r.closed && L.client === null && states.join() === "true,true,false" && ms < 5000, "a better way breaks: nothing is told and calls wait while the relay is dialed; there's none: they come back unsent, and it's told once", { during, r, states, ms });

const three = stand("relay"), four = stand("near");
three.waiting = 1;
connection(L).take(three, "relay", hello); connection(L).take(four, "near", hello);
dropLink(record.id);
ok(three.ended?.[1] === "forgotten" && four.ended?.[1] === "forgotten", "a host forgotten: its connection is closed, and one moved from that still waits", [three.ended, four.ended]);
done();
