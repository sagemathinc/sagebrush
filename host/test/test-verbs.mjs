// The verb table (host/src/verbs.ts): registration only in protocol.ts's families, once each; calls answer
// UNKNOWN_METHOD, NOT_ALLOWED, BAD_PARAMS or INTERNAL plainly, and never throw.
//   bun host/test/test-verbs.mjs
// ci: checks.1 order=53 runner=bun
import { ERR } from "../src/protocol.ts";
import { CLIENT_KINDS, int, obj, str, VerbError, VerbTable } from "../src/verbs.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("verbs");
const logged = [];
const t = new VerbTable((l) => logged.push(l));
const ctx = (kind = "browser") => ({ peer: { kind, id: "p1" }, protocol: 1, signal: new AbortController().signal });

t.register({ name: "chat.echo", params: (r) => { const o = obj(r); return { text: str(o, "text", { max: 10 }), n: int(o, "n", { max: 5, def: 1 }) }; }, handler: (p) => p.text.repeat(p.n) });
t.register({ name: "fs.boom", params: () => ({}), handler: () => { throw new Error("disk on fire\nat line 2"); }, peers: ["browser", "host"] });
t.register({ name: "fs.denied", params: () => ({}), handler: () => { throw new VerbError(ERR.NOT_ALLOWED, "not in your folders"); } });

const throws = (fn, re, what) => { let e = null; try { fn(); } catch (x) { e = x; } ok(e && re.test(e.message), what, e?.message); };
throws(() => t.register({ name: "chat.echo", params: () => ({}), handler: () => 0 }), /twice/, "a name registered twice is refused");
throws(() => t.register({ name: "nofamily.x", params: () => ({}), handler: () => 0 }), /no family/, "a name in no family is refused");
ok(JSON.stringify(t.names()) === '["chat.echo","fs.boom","fs.denied"]', "the table lists what's registered");

const r = async (name, params, c = ctx()) => t.call(name, params, c);
ok((await r("chat.echo", { text: "ab", n: 2 })).result === "abab", "a call runs its handler with checked params");
ok((await r("chat.echo", { text: "ab" })).result === "ab", "a default for a missing optional param");
ok((await r("chat.nope", {})).error?.code === ERR.UNKNOWN_METHOD, "an unregistered method: UNKNOWN_METHOD");
ok((await r(42, {})).error?.code === ERR.UNKNOWN_METHOD, "a method name that isn't a string: UNKNOWN_METHOD, no throw");
const bp = await r("chat.echo", { text: "x".repeat(11) });
ok(bp.error?.code === ERR.BAD_PARAMS && /text must be a string of at most 10/.test(bp.error.message), "params that fail the check: BAD_PARAMS with the reason", bp);
ok((await r("chat.echo", [])).error?.code === ERR.BAD_PARAMS, "params that aren't an object: BAD_PARAMS");
ok((await r("chat.echo", { text: "a", n: 6 })).error?.code === ERR.BAD_PARAMS, "an integer out of range: BAD_PARAMS");
ok((await r("chat.echo", { text: "a" }, ctx("host"))).error?.code === ERR.NOT_ALLOWED, "a verb for the person's clients (the default), called by a peer host: NOT_ALLOWED");
ok((await r("chat.echo", { text: "a" }, ctx("cli"))).result === "a" && (await r("chat.echo", { text: "a" }, ctx("app"))).result === "a", "the default admits every client kind (browser, cli, app), never only a browser");
ok(JSON.stringify(CLIENT_KINDS) === '["browser","cli","app"]', "the client kinds");
const boom = await r("fs.boom", {}, ctx("host"));
ok(boom.error?.code === ERR.INTERNAL && boom.error.message === "fs.boom failed: disk on fire" && logged.some((l) => /disk on fire/.test(l)), "a handler's own error: INTERNAL, one line to the caller, the whole of it in the log", boom);
const den = await r("fs.denied", {});
ok(den.error?.code === ERR.NOT_ALLOWED && den.error.message === "not in your folders", "a VerbError keeps its code and message", den);
// boundaries and defaults (a mutation sweep, Dec 20)
ok((await r("chat.echo", { text: "a", n: 5 })).result === "aaaaa", "an integer exactly at its max is accepted");
ok((await r("chat.echo", { text: "a", n: 0 })).result === "", "an integer exactly at its min is accepted");
const t2 = new VerbTable();
t2.register({ name: "chat.greet", params: (r) => { const o = obj(r); return { who: str(o, "who", { def: "you" }) }; }, handler: (p) => `hi ${p.who}` });
ok((await t2.call("chat.greet", {}, ctx())).result === "hi you" && (await t2.call("chat.greet", { who: "me" }, ctx())).result === "hi me", "a string param's default is used only when it's missing; a given value wins");
ok((await t2.call("chat.greet", { who: 5 }, ctx())).error?.code === ERR.BAD_PARAMS, "a given value of the wrong type is refused, not replaced by the default");
// (review #6, #7: a call always answers, whatever is thrown or passed; one line only)
ok((await t.call({ toString: 0 }, {}, ctx())).error?.code === ERR.UNKNOWN_METHOD, "a method name that's an object with a bad toString: UNKNOWN_METHOD, no throw");
const t3 = new VerbTable(() => { throw new Error("log full"); });
t3.register({ name: "chat.a", params: () => ({}), handler: () => { throw { toString: 0 }; } });
t3.register({ name: "chat.b", params: () => ({}), handler: () => { throw new Error("one\rtwo"); } });
t3.register({ name: "chat.c", params: () => ({}), handler: () => { throw new Error("one\u2028two"); } });
t3.register({ name: "chat.d", params: () => { throw { message: { toString: 0 } }; }, handler: () => 0 });
const ra = await t3.call("chat.a", {}, ctx());
ok(ra.error?.code === ERR.INTERNAL, "a thrown object with a bad toString, and a logger that throws: still INTERNAL", ra);
for (const n of ["chat.b", "chat.c"]) { const rb = await t3.call(n, {}, ctx()); ok(rb.error?.message === `${n} failed: one`, `${n}: only the first line, whatever the line break`, rb); }
ok((await t3.call("chat.d", {}, ctx())).error?.code === ERR.BAD_PARAMS, "a params check throwing an unprintable value: BAD_PARAMS");
done();
