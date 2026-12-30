// ci: web-sync.11 order=81
// The off switch for relays in containers (switch.mjs): the list and its number, the keeper beside a real relay (server.mjs),
// and all of it in the real Workers runtime (Miniflare) with a person's command (shut.mjs).  No container is started: a process with
// a folder of its own stands for one.
//   node web/cloud/wisp/test-switch.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fileOf, keeper, listOf, markOf, theSwitch } from "./switch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// (this folder's own, else the site's, which CI installs, else core's for its Worker tests)
const from = (name) => {
  for (const at of ["package.json", "../site/package.json", "../../test-workers/package.json"])
    try { return createRequire(join(here, at)).resolve(name); } catch {}
  throw new Error(`${name} isn't installed: npm ci --ignore-scripts in web/cloud/site`);
};
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = require(from("miniflare"));
const wsDir = dirname(from("ws/package.json")), WS = require(wsDir);

let failures = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 500)); } };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, { got, want });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20_000) => { const t = Date.now(); while (!(await f()) && Date.now() - t < ms) await sleep(20); return !!(await f()); };
const never = () => new Promise(() => {});

const dir = mkdtempSync(join(tmpdir(), "relay-switch-")), children = [];
process.on("exit", () => { for (const c of children) c.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) copyFileSync(join(here, f), join(dir, f));
mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));

/** the switch over SQL in memory; tell(name).  Without one, a container that takes whatever it gets */
const switchOver = (tell = null, tellMs = 2000) => {
  const db = new DatabaseSync(":memory:"), has = {};
  const s = theSwitch({ sql: (q, ...v) => db.prepare(q).all(...v).map((r) => ({ ...r })), tell: tell ?? (async (name) => ({ says: "has it", its: (has[name] = s.ask(name, has[name] ?? null)) })), tellMs,
    atomic: (f) => { db.exec("BEGIN"); try { const r = f(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } } });
  return Object.assign(s, { db });
};
const L = (n, off = [], all = false) => ({ n, all, off });
/** a keeper whose container is only written down here: what it was sent, whether the relay takes it, whether it was stopped */
const fake = (start = {}) => {
  const f = { kept: null, wrote: [], takes: true, n: null, stops: 0, stopFails: false, heard: [], list: null, answers: true, ...start };
  // (what the relay would really have in force: the last file it took)
  f.its = () => { const [first, ...rest] = f.took.trim().split("\n"); return L(Number(first.slice(7)), rest.filter((x) => x !== "everybody"), rest.includes("everybody")); };
  f.open = () => keeper({ store: { get: async () => structuredClone(f.kept), put: async (s) => { f.kept = structuredClone(s); } },
    ask: async (its) => { f.asked = its; if (f.asks) return f.asks(its); if (!f.answers) throw new Error("away"); return f.list; },
    write: async (t) => { f.wrote.push(t); if (f.takes === "hangs") await never(); if (f.takes) f.took = t; if (f.takes) f.n = Number(/# list (\d+)/.exec(t)[1]); },
    seen: async () => (f.n ? markOf(f.its()) : null), stop: async () => { if (f.stopFails) throw new Error("no"); f.stops++; f.n = null; },
    person: async (t) => { if (f.deaf) throw new Error("no"); f.heard.push(t); }, confirmMs: 300, askMs: 300, againMs: 20 });
  f.k = f.open();
  // (the switch has this list, and tells the container that there is something new)
  f.told = (l) => { f.list = l; return f.k.hear(); };
  return f;
};

const site = createServer((q, a) => { q.resume(); q.on("end", () => a.end('{"may":true}')); });
await new Promise((r) => site.listen(0, "127.0.0.1", r));
let boxes = 0;
/** a relay with a folder of its own: what stands for a container.  Its image's file says everybody */
async function box() {
  const at = join(dir, "box" + boxes++), KEY = randomBytes(32), b = { file: join(at, "blocked"), logs: "", down: false };
  mkdirSync(at); writeFileSync(b.file, "everybody\n"); writeFileSync(join(at, "ask"), randomBytes(32).toString("base64"));
  b.write = (t) => { writeFileSync(b.file + ".new", t); renameSync(b.file + ".new", b.file); };
  b.start = async () => {
    writeFileSync(b.file, "everybody\n"); b.logs = "";
    const c = (b.child = spawn(process.execPath, [join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: "0", ACCOUNTS: "site", RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: "https://test.page",
      ASK_URL: `http://127.0.0.1:${site.address().port}`, ASK_KEY_FILE: join(at, "ask"), BLOCKED_FILE: b.file, MIB_PER_DAY: "10", USAGE_FILE: join(at, "usage") } }));
    children.push(c);
    for (const o of [c.stdout, c.stderr]) o.on("data", (x) => (b.logs += x));
    await until(() => b.logs.includes('"listening"') || c.exitCode !== null);
    b.port = /"listening":(\d+)/.exec(b.logs)?.[1];
  };
  b.get = (p) => fetch(`http://127.0.0.1:${b.port}${p}`).then(async (r) => [r.status, (await r.text()).trim()]);
  b.seen = async () => { const [s, t] = await b.get("/list"); return s === 200 ? Number(t.split(" ")[0]) : null; };
  b.stop = async () => { b.child.kill("SIGKILL"); await until(() => b.child.signalCode); };
  /** an open connection: closed is its code, once it has one */
  b.dial = (account) => new Promise((done) => {
    const m = `${account}.${Math.floor(Date.now() / 1000) + 600}`, c = { closed: null };
    c.ws = new WS(`ws://127.0.0.1:${b.port}/`, ["sagebrush-wisp.v1", `t.${m}.` + createHmac("sha256", KEY).update(m).digest("base64url")], { origin: "https://test.page" });
    c.ws.on("close", (code) => (c.closed = code)); c.ws.on("error", () => {});
    c.ws.on("message", () => done(c)); c.ws.on("close", () => done(c));
  });
  await b.start();
  return b;
}

const parts = {
  async theList() {
    const told = [], s = switchOver(async (name) => { if (name === "two") return never(); const l = s.ask(name, null); told.push([name, l.n]); return { says: "has it", its: l }; }, 100);
    same(s.ask("one", null), null, "1a before a person has said anything there is no list");
    same((await s.say({ do: "look" })), { list: null, containers: [{ name: "one", says: "no list yet" }], doubt: [] }, "1a ...and look says so");
    same((await s.say({ do: "off", who: "ann" })).list, L(1, ["ann"], true), "1b the first word shuts one out: everybody else is off still");
    same((await s.say({ do: "on", who: "everybody" })).list, L(2, ["ann"]), "1b everybody on: but not who is off by itself");
    same((await s.say({ do: "on", who: "bob" })).list, L(2, ["ann"]), "1c what changes nothing takes no number");
    same(told, [["one", 1], ["one", 2], ["one", 2]], "1c ...and is told all the same");
    s.ask("two", null);
    same((await s.say({ do: "off", who: "bob" })), { list: L(3, ["ann", "bob"]), containers: [{ name: "one", says: "has it" }, { name: "two", says: "no answer" }], doubt: [] }, "1d one that doesn't answer is named, after a while");
    same((await s.say({ do: "forget", who: "two" })).containers.map((c) => c.name), ["one"], "1d a container that is no more: forgotten");
    for (const m of [null, {}, { do: "off" }, { do: "off", who: "a b" }, { do: "off", who: "" }, { do: "off", who: ["ann"] }, { do: "forget", who: "nobody" }, { do: "clear", who: "ann" }])
      ok((await s.say(m)).error, "1e no word it knows: an error", m);
    same(s.ask("one", null), L(3, ["ann", "bob"]), "1e ...and nothing has changed");
    same([s.ask("a b", null), s.ask(7, null)], [null, null], "1e no container's name: no list");
    // a switch that was set back
    same(s.ask("one", L(2, ["ann"])), L(3, ["ann", "bob"]), "1f a container with an older list gets the newer");
    same(s.ask("one", L(9, ["eve"])), L(10, ["ann", "bob", "eve"]), "1f one with a list that the switch doesn't know: who is off in either stays off, under a higher number");
    same(s.ask("one", L(10, [], true)), L(11, ["ann", "bob", "eve"], true), "1f ...also with the same number and other words");
    same(switchOver().ask("one", L(9, ["eve"])), L(10, ["eve"]), "1f a switch that has lost everything takes a container's");
    same(s.ask("one", { n: 99, all: false, off: "eve" }), L(11, ["ann", "bob", "eve"], true), "1f what is no list isn't taken");
    const full = switchOver();
    full.ask("one", L(1, Array.from({ length: 1000 }, (_, i) => "x" + i)));
    same([!!(await full.say({ do: "off", who: "y" })).error, (await full.say({ do: "on", who: "x1" })).list.off.length, (await full.say({ do: "off", who: "everybody" })).list.all], [true, 999, true], "1g a list has a most; on, and off for everybody, work even then");
  },
  async setBack() {
    // (real keepers, and a switch that was set back to an older list than theirs)
    for (const [what, theirs, mine, m, want] of [
      ["the same number, other accounts", L(2, ["x1"]), L(1), { do: "off", who: "y" }, ["x1", "y"]],
      ["a higher number", L(3, ["x1", "x2"]), L(1), { do: "off", who: "y" }, ["x1", "x2", "y"]],
      ["and the word lets somebody in", L(5, ["x1"]), L(1, ["y"]), { do: "on", who: "y" }, ["x1"]]]) {
      const f = fake({ list: theirs }), g = fake({ list: theirs });
      await f.k.started(); await g.k.started();
      let hear = false;
      const s = switchOver(async (name) => (hear ? (name === "north" ? f : g).k.hear() : "no answer"));
      f.asks = (its) => s.ask("north", its); g.asks = (its) => s.ask("south", its);
      s.ask("north", null); s.ask("south", null);
      // (the switch as it was before: its first list comes from a container that knows no more than that)
      s.ask("old", mine); await s.say({ do: "forget", who: "old" }); hear = true;
      f.wrote = []; g.wrote = [];
      const r = await s.say(m);
      same([r.list.off, r.containers.map((c) => c.says)], [want, ["has it", "has it"]], `1h set back, ${what}: the person sees both lists together, once every relay has them`);
      same([f.its(), g.its(), r.list.n > theirs.n], [r.list, r.list, true], `1h ...${what}: and each relay really has it`);
    }
    // (two containers with different lists, which the switch, set back, knows neither of: whoever is named first)
    for (const names of [["north", "south"], ["south", "north"]]) for (const [what, one, two, want, doubt] of [
      ["2 [x] and 3 []", L(2, ["x"]), L(3), L(4, ["x", "y"]), ["x"]], ["2 [x] and 2 [z]", L(2, ["x"]), L(2, ["z"]), L(3, ["x", "y", "z"]), ["x", "z"]], ["3 with everybody off, and 2 [x]", L(3, [], true), L(2, ["x"]), L(4, ["x", "y"], true), ["everybody", "x"]]]) {
      const ks = [fake({ list: one }), fake({ list: two })]; for (const f of ks) await f.k.started();
      let hear = false;
      const s = switchOver(async (name) => (hear ? ks[names.indexOf(name)].k.hear() : "no answer"));
      ks.forEach((f, i) => { f.asks = (its) => s.ask(names[i], its); });
      s.ask("old", L(1)); await s.say({ do: "on", who: "everybody" });
      const start = s.ask("old", null).n; same(start, 2, "1i (the switch takes a list that it doesn't know under a number of its own)");
      for (const name of names) s.ask(name, null);
      await s.say({ do: "forget", who: "old" }); hear = true;
      const r = await s.say({ do: "off", who: "y" }), n = r.list.n;
      same([r.list.all, r.list.off, r.containers.map((c) => c.says), r.doubt], [want.all, want.off, ["has it", "has it"], doubt], `1i ${what}, asked in the order ${names}: who is off in any of them stays off, and the person hears who that is`);
      same(ks.map((f) => f.its()), [r.list, r.list], "1i ...in both relays");
      if (want.off.includes("x")) same([(await s.say({ do: "on", who: "x" })).doubt.includes("x"), s.ask(names[0], one).off.includes("x")], [false, false], "1i ...until the person says it: then a container that comes back with that list changes nothing");
      ok(n > 3, "1i ...under a number above all", n);
      // (the same when they ask by themselves, one after the other)
      const t = switchOver(); t.ask("old", L(1));
      for (const name of names) t.ask(name, [one, two][names.indexOf(name)]);
      const u = t.ask("old", null);
      same([u.all, u.off], [want.all, want.off.filter((id) => id !== "y")], `1j ${what}: the same when each asks by itself, in the order ${names}`);
    }
    for (const [what, others] of [["a lower number", L(2, ["x"])], ["a higher one", L(7, ["x"])]]) {
      // (a container that wasn't reached until the switch had gone on to 3)
      const f = fake({ list: others }); await f.k.started(); let hear = false;
      const s = switchOver(async () => (hear ? f.k.hear() : "no answer")); f.asks = (its) => s.ask("one", its);
      s.ask("one", null); for (const who of ["a", "b", "c", "d"]) await s.say({ do: "off", who });
      await s.say({ do: "on", who: "everybody" }); hear = true;
      const r = await s.say({ do: "look" });
      same([r.list.off, r.doubt, r.containers[0].says, f.its().off], [["a", "b", "c", "d", "x"], ["a", "b", "c", "d", "x"], "has it", ["a", "b", "c", "d", "x"]], `1k a container reached late, with a list of its own under ${what}: that one is joined too`);
    }
    // (the switch's word reaches the container, which acts on it; but its own answer is lost, or late; and then its object begins anew)
    for (const lost of ["", "fails", "late", "never reached"]) {
      const f = fake({ list: L(2, ["x"]) }); await f.k.started(); let how = "never reached";
      const s = switchOver(async () => { if (how === "never reached") throw new Error("away"); const a = await f.k.hear(); if (how === "fails") throw new Error("lost"); if (how === "late") await sleep(250); return a; }, 200);
      f.asks = (its) => s.ask("one", its);
      s.ask("one", null); await s.say({ do: "off", who: "y" }); await s.say({ do: "on", who: "everybody" });
      how = lost; await s.say({ do: "off", who: "z" });
      f.k = f.open(); how = ""; await f.k.look(); await f.k.look();
      const r = await s.say({ do: "look" });
      same([r.list.off, f.its().off, r.containers[0].says, r.doubt.includes("x")], [["x", "y", "z"], ["x", "y", "z"], "has it", true], `1l a container with a list of its own, its answer ${lost || "arrives"}, its object anew: nothing is lost, and the person hears of it`);
      if (lost) ok(!f.wrote.some((t) => !t.includes("everybody") && !/^x$/m.test(t)), "1l ...and at no moment was x let in", f.wrote);
    }
    let n = 9;
    const s = switchOver(async (name) => { s.ask(name, L(n, ["z" + n++])); return { says: "has it", its: L(1, ["old"]) }; });
    s.ask("odd", L(1));
    same((await s.say({ do: "off", who: "y" })).containers, [{ name: "odd", says: "has another list" }], "1h one that always has another list: said, and no success");
  },
  async atRandom() {
    // (one switch, which is set back now and then, and three containers; questions, words and answers are lost, and objects begin anew.
    //  Whoever was last said to be off, and stands in a list made since then that anybody still has, must never be let in; and whoever was
    //  last said to be on and is off after all must be named)
    let seed = 11; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const TABLES = ["list", "known", "doubt", "containers"], did = { back: 0, lost: 0, doubt: 0 };
    let bad = null;
    for (let run = 0; run < 150 && !bad; run++) {
      const ks = Object.fromEntries(["a", "b", "c"].map((k) => [k, fake()])), last = {}, at = {}, born = new Map(), log = []; let moment = 0;
      let rough = true;
      const lose = () => rough && rnd(4) === 0 && !!++did.lost;
      const s = switchOver(async (name) => { if (lose()) throw new Error("the word"); const r = await ks[name].k.hear(); if (lose()) throw new Error("its answer"); return r; });
      for (const [name, f] of Object.entries(ks)) { f.asks = async (its) => { if (lose()) throw new Error("the question"); const l = s.ask(name, its); if (lose()) throw new Error("the answer"); return structuredClone(l); }; f.person = () => {}; await f.k.started(); }
      const save = () => TABLES.map((t) => s.db.prepare(`SELECT * FROM ${t}`).all()), setBack = (was) => TABLES.forEach((t, i) => { s.db.exec(`DELETE FROM ${t}`); for (const row of was[i]) s.db.prepare(`INSERT INTO ${t} VALUES (${Object.keys(row).map(() => "?").join(", ")})`).run(...Object.values(row)); });
      const its = (l) => (l ? l.off : []), now = async () => { const r = s.db.prepare("SELECT body FROM list").get(); return r ? JSON.parse(r.body) : null; };
      const note = async () => { const l = await now(); if (l && !born.has(JSON.stringify(l))) born.set(JSON.stringify(l), moment); };
      const stand = async () => { await note(); return new Set([await now(), ...Object.values(ks).map((f) => f.kept.its)].flatMap((l) => its(l).filter((id) => last[id] === "off" && born.get(JSON.stringify(l)) >= at[id]))); };
      const saved = [];
      for (let step = 0; step < 25 && !bad; step++) {
        const before = await stand(), what = rnd(10), f = Object.values(ks)[rnd(3)]; let mayLose = [];
        if (what < 4) { const id = "xyz"[rnd(3)], word = rnd(3) ? "off" : "on"; last[id] = word; at[id] = ++moment; log.push(word + " " + id); before.delete(id); await s.say({ do: word, who: id }); }
        else if (what < 7) { log.push("look"); await f.k.look(); }
        else if (what === 7) { log.push("anew"); f.k = f.open(); }
        else if (what === 8) { log.push("saved"); saved.push(save()); }
        else if (saved.length) { log.push("set back"); did.back++; setBack(saved[rnd(saved.length)]); const left = await stand(); mayLose = [...before].filter((id) => !left.has(id));
          // (an "on" that no list says any more was forgotten with the switch: nobody can name it)
          const lists = [await now(), ...Object.values(ks).map((k) => k.kept.its)].filter(Boolean);
          for (const id of Object.keys(last)) if (last[id] === "on" && !lists.some((l) => born.get(JSON.stringify(l)) >= at[id] && !l.off.includes(id))) delete last[id]; }
        await note(); const after = new Set([await now(), ...Object.values(ks).map((f) => f.kept.its)].flatMap(its));
        for (const id of before) if (!after.has(id) && !mayLose.includes(id)) bad = { run, id, log };
      }
      rough = false;
      const must = await stand();
      for (const f of Object.values(ks)) await f.k.look();
      const r = await s.say({ do: "look" }), off = its(r.list);
      if ([...must].some((id) => !off.includes(id)) || !r.containers.every((c) => c.says === "has it") || !Object.values(ks).every((f) => JSON.stringify(f.its()) === JSON.stringify(r.list))) bad ??= { run, must: [...must], r, log };
      if (off.some((id) => last[id] === "on" && !r.doubt.includes(id))) bad ??= { run, unsaid: off, doubt: r.doubt, last, log };
      did.doubt += r.doubt.length;
    }
    same(bad, null, "1m at random: nobody who is off is let in, all relays have the same list in the end, and who is off against the last word is named");
    ok(did.back > 100 && did.lost > 1000 && did.doubt > 50, "1m ...with many set-backs, losses and doubts", did);
  },
  async whatIsAList() {
    for (const x of [null, undefined, "", {}, [], L(0), L(1.5), L("1"), L(-1), { n: 1, off: [] }, { n: 1, all: 0, off: [] }, { n: 1, all: false }, L(1, "ann"), L(1, ["a b"]), L(1, ["ann\nbob"]), L(1, ["everybody"]), L(1, [null]), L(2 ** 60)])
      same(listOf(x), null, "2a no list: " + JSON.stringify(x));
    same(fileOf(L(7, ["ann", "bob"], true)), "# list 7\neverybody\nann\nbob\n", "2b the relay's file");
  },
  async aKeeper() {
    const f = fake({ list: L(5, ["ann"]) });
    same([(await f.told(L(4))).says, f.wrote], ["not running", []], "3a a list for a container that isn't running is kept");
    f.list = L(5, ["ann"]);
    same([await f.k.started(), f.n, f.asked.n], ["has it", 5, 4], "3a at a start it asks the switch, and gets the newer list there");
    f.wrote = [];
    same([await f.k.look(), f.wrote], ["has it", []], "3b nothing new: nothing is written");
    same([(await f.told(L(3, []))).says, f.n, f.kept.its], ["has it", 5, L(5, ["ann"])], "3c a lower number: the higher stays");
    same([(await f.told(L(5, []))).says, f.kept.its], ["has it", L(5, ["ann"])], "3c ...also the same number with other words");
    same(await f.told(L(3)), { says: "has it", its: L(5, ["ann"]) }, "3c ...and it says which one it has");
    f.list = null; await f.k.look();
    for (const x of [{}, "", { n: 9 }, L(9, ["a b"])]) { f.list = x; await f.k.look(); await f.told(x); }
    same([f.n, f.kept.its, f.wrote], [5, L(5, ["ann"]), []], "3d malformed and empty answers change nothing");
    // the relay forgets (its process began again inside the container)
    f.n = null; f.list = L(5, ["ann"]);
    same([await f.k.look(), f.wrote.length, f.stops], ["has it", 1, 0], "3e a relay that no longer has it gets it again");
    // several at once
    const come = [L(6, ["ann"]), L(8, ["ann", "bob"]), L(7, [])]; f.asks = async () => come.shift();
    same((await Promise.all([f.k.hear(), f.k.look(), f.k.hear()])).map((x) => x.its?.n ?? x), [6, "has it", 8], "3f three at once, one after the other");
    same([f.n, f.kept.its.n], [8, 8], "3f ...the highest stays");
  },
  async notConfirmed() {
    let f = fake({ list: L(1, ["ann"]) });
    await f.k.started(); f.takes = false;
    same([(await f.told(L(2, []))).says, f.stops], ["not yet", 0], "4a a change that lets somebody in and isn't confirmed: the container goes on");
    f.list = L(2, []); f.takes = true;
    same([await f.k.look(), f.n], ["has it", 2], "4a ...and it is tried again");
    f.takes = false;
    f.took = fileOf(L(3, ["eve"])); f.n = 3;
    f.k = f.open();
    same([(await f.told(L(3, ["bob"]))).says, f.stops, f.kept.runs], ["stopped", 1, false], "4b one that shuts somebody out: it is stopped");
    same([await f.k.look(), f.stops], ["not running", 1], "4b ...once");
    f.takes = true; f.list = L(3, ["bob"]);
    same([await f.k.started(), f.n], ["has it", 3], "4b ...and started again it has the list");
    f = fake({ list: L(1) }); await f.k.started(); f.takes = "hangs";
    same([(await f.told(L(2, [], true))).says, f.stops], ["stopped", 1], "4c everybody off, and writing hangs: stopped");
    f = fake({ list: L(1) }); await f.k.started(); f.takes = false; f.stopFails = true;
    same([(await f.told(L(2, ["ann"]))).says, f.stops], ["could not be stopped", 0], "4d one that can't be stopped is said to be so");
    f.stopFails = false; f.list = L(2, ["ann"]);
    same([await f.k.look(), f.stops], ["stopped", 1], "4d ...and is stopped at the next look");
    // ann is off, then on (not confirmed, though the relay may have read it), then off again
    f = fake({ list: L(1, ["ann"]) }); await f.k.started(); f.takes = false;
    await f.told(L(2, []));
    f.k = f.open();
    same([(await f.told(L(3, ["ann"]))).says, f.stops], ["stopped", 1], "4e off, on without a word from the relay, off again: stopped, since it may have read the one between; also by an object that began anew");
    f = fake({ list: L(1), takes: false });
    same([await f.k.started(), f.stops], ["not yet", 0], "4f a new container that hasn't read its first list lets nobody in: it isn't stopped");
    const g = fake({ list: L(1) }); await g.k.started(); await g.k.ended(); g.n = null; g.takes = false; g.list = L(2, ["ann"]);
    same([await g.k.started(), g.stops], ["not yet", 0], "4f ...nor one that was started again, whatever the one before it had read");
    same([(await f.told(L(2, ["ann"]))).says, f.stops], ["stopped", 1], "4f ...but at a change it is: it may have read the first");
  },
  async switchAway() {
    const f = fake({ answers: false });
    same([await f.k.started(), f.n], ["no list yet", null], "5a a new container, no copy, the switch away: its file stays as it is, nobody gets in");
    same(f.heard.length, 0, "5b one answer that is missing: nobody is told yet");
    f.deaf = true; await f.k.look(); f.deaf = false; await f.k.look();
    same(f.heard, ["the relay's off switch doesn't answer: nobody can be shut out there now"], "5b the second: a person is told, again if it didn't get through");
    for (let i = 0; i < 5; i++) await f.k.look();
    same(f.heard.length, 1, "5b ...once");
    // (the object may end between two looks, with all it had only in memory)
    const g = fake({ answers: false }); await g.k.started(); g.k = g.open(); await g.k.look(); g.k = g.open(); await g.k.look();
    same(g.heard.length, 1, "5b ...also when the object began anew after each look");
    g.k = g.open(); g.answers = true; g.list = L(1); await g.k.look();
    same(g.heard.length, 2, "5b ...and of its being back as well");
    f.answers = true; f.list = L(4, ["ann"]);
    same([await f.k.look(), f.heard.at(-1), f.heard.length], ["has it", "the relay's off switch answers again", 2], "5c it answers: the list is there, and the person hears of it");
    f.answers = false; f.wrote = [];
    same(await f.k.hear(), { says: "couldn't ask the switch", its: L(4, ["ann"]) }, "5d told of something new, but the switch doesn't answer it: said so");
    for (let i = 0; i < 30; i++) await f.k.look();
    same([f.n, f.stops, f.wrote.length], [4, 0, 0], "5d away for long: the container goes on by its copy");
    f.n = null;
    same([await f.k.started(), f.n], ["has it", 4], "5d ...also one that starts meanwhile");
  },
  async theRelay() {
    const b = await box();
    same([await b.get("/list"), await b.get("/ready"), (await b.dial("ann")).closed], [[503, "no list with a number"], [503, "not ready"], 4403], "6a the image's file: no number, and nobody gets in");
    b.write(fileOf(L(3, ["eve"])));
    same([await b.get("/list"), (await b.dial("eve")).closed], [[200, await markOf(L(3, ["eve"]))], 4403], "6b a list with a number: the relay says that it has read it");
    const ann = await b.dial("ann"), bob = await b.dial("bob");
    same([ann.closed, bob.closed], [null, null], "6b ...and the others get in");
    b.write(fileOf(L(4, ["ann", "eve"])));
    same(await b.seen(), 4, "6c the next one is in force as soon as it is asked for");
    ok(await until(() => ann.closed === 4403, 1000), "6c ...and the open connection it shuts out ends", ann.closed);
    b.write(fileOf(L(2, [])));
    same([await b.seen(), (await b.dial("ann")).closed, bob.closed], [4, 4403, null], "6d a file with a lower number isn't taken: the higher list stays in force");
    b.write("ann\n");
    same([await b.seen(), (await b.dial("bob")).closed], [null, 4403], "6e one without a number, after one with: nobody, and it isn't confirmed");
    b.write(fileOf(L(5)) + "a b\n");
    same([await b.seen(), (await b.dial("bob")).closed], [null, 4403], "6e ...the same for a bad line");
    b.write(fileOf(L(5)));
    same([await b.seen(), (await b.dial("ann")).closed], [5, null], "6f a higher one: all is well again");
    b.write(fileOf(L(5, ["bob"])));
    same([(await b.get("/list"))[1], (await b.dial("bob")).closed], [await markOf(L(5)), null], "6f the same number with other words: not taken either, and the relay's answer says which one it has");
    ok(b.logs.includes('"list":"an older one, not taken"'), "6f the log says what wasn't taken", b.logs.slice(-500));
    await b.stop();
  },
  async allTogether() {
    const key = randomBytes(32).toString("base64"), next = randomBytes(48).toString("base64"), bs = { one: await box(), two: await box() };
    let deaf = null; const heard = [];
    // (what a container's object does in its container)
    const hands = createServer(async (q, a) => {
      const [, name, what] = q.url.split("/"), b = bs[name]; let t = ""; for await (const c of q) t += c;
      if (what === "person") heard.push(t);
      if (what === "write" && deaf !== name) b.write(t);
      if (what === "stop") await b.stop();
      a.end(what === "seen" ? JSON.stringify(deaf === name ? null : await b.get("/list").then(([s, t]) => (s === 200 ? t : null)).catch(() => null)) : "");
    });
    await new Promise((r) => hands.listen(0, "127.0.0.1", r));
    const main = `
      import { DurableObject } from "cloudflare:workers"; import { keeper } from "./switch.mjs"; import { person, switchOf } from "./switch-worker.mjs"; export { RelaySwitch } from "./switch-worker.mjs";
      export class Box extends DurableObject {
        constructor(ctx, env) { super(ctx, env); }
        k(name) { const at = (what, body) => fetch("http://127.0.0.1:${hands.address().port}/" + name + "/" + what, { method: "POST", body }).then((r) => r.text());
          return (this.it ??= (this.ctx.storage.kv.put("name", name), keeper({ store: { get: () => this.ctx.storage.get("state"), put: (s) => this.ctx.storage.put("state", s) }, ask: (its) => switchOf(this.env).ask(name, its),
            write: (t) => at("write", t), seen: async () => JSON.parse(await at("seen")), stop: () => at("stop"), person: (t) => at("person", t), confirmMs: 1500, askMs: 3000, againMs: 50 }))); }
        started(name) { return this.k(name).started(); }
        look(name) { return this.k(name).look(); }
        hear() { return this.k(this.ctx.storage.kv.get("name")).hear(); }
      }
      export default { async fetch(req, env) {
        const u = new URL(req.url); if (u.pathname === "/switch") return person(req, env, "/switch");
        const [, what, name] = u.pathname.split("/"); return new Response(await env.RELAYS.get(env.RELAYS.idFromName(name))[what](name)); } };`;
    const start = (bindings) => new Miniflare(convertV4MiniflareOptions({ host: "127.0.0.1", port: 0, workers: [{ name: "relays", compatibilityDate: "2026-10-01", bindings: { SWITCH_TELL_MS: "10000", ...bindings },
      modules: [{ type: "ESModule", path: "main.mjs", contents: main }, ...["switch-worker.mjs", "door.mjs", "switch.mjs"].map((path) => ({ type: "ESModule", path, contents: readFileSync(join(here, path), "utf8") }))],
      durableObjects: { SWITCH: { className: "RelaySwitch", useSQLite: true }, RELAYS: { className: "Box", useSQLite: true } } }] }));
    const mf = start({ SWITCH_KEY: key, SWITCH_KEY_NEXT: next }), url = (await mf.ready).origin, get = (p) => fetch(url + p).then((r) => r.text());
    writeFileSync(join(dir, "switchkey"), key + "\n"); writeFileSync(join(dir, "otherkey"), randomBytes(32).toString("base64"));
    const shut = (words, more = {}) => new Promise((done) => {
      const c = spawn(process.execPath, [join(here, "shut.mjs"), ...words.split(" ")], { env: { PATH: process.env.PATH, SWITCH_URL: url + "/switch", SWITCH_KEY_FILE: join(dir, "switchkey"), ...more } }); let t = "";
      for (const o of [c.stdout, c.stderr]) o.on("data", (x) => (t += x)); c.on("close", (code) => done([code, t]));
    });
    same([await get("/started/one"), await get("/started/two")], ["no list yet", "no list yet"], "7a two containers start before a person has said anything");
    same((await bs.one.dial("ann")).closed, 4403, "7a ...nobody gets in");
    same(await shut("on everybody"), [0, "list 1: the relay is on; no account is off by itself\n  one: has it\n  two: has it\n"], "7b a person turns the relay on: both have it");
    const ann = [await bs.one.dial("ann"), await bs.two.dial("ann")], bob = await bs.two.dial("bob");
    same([...ann, bob].map((c) => c.closed), [null, null, null], "7b ...and people get in");
    same(await shut("off ann"), [0, "list 2: the relay is on; off by themselves: ann\n  one: has it\n  two: has it\n"], "7c one account off");
    ok(await until(() => ann.every((c) => c.closed === 4403), 1000), "7c ...its connections to both have ended, the other's goes on", ann.map((c) => c.closed));
    same([bob.closed, (await bs.one.dial("ann")).closed], [null, 4403], "7c ...and it doesn't get in again");
    deaf = "two";
    const [code, text] = await shut("on ann");
    same([code, text.includes("one: has it"), text.includes("two: not yet"), text.includes("Not every relay"), bob.closed], [1, true, true, true, null], "7d one relay doesn't confirm that an account is back: the person sees it, nobody's connection ends");
    same(await shut("off everybody"), [0, "list 4: EVERYBODY is off; no account is off by itself\n  one: has it\n  two: stopped\n"], "7e everybody off: the one that doesn't confirm is stopped");
    ok(bs.two.child.signalCode === "SIGKILL" && (await until(() => bob.closed, 2000)), "7e ...really");
    deaf = null; await shut("on everybody"); await bs.two.start();
    same([await get("/started/two"), await bs.two.seen()], ["has it", 5], "7f it starts again, and has the newest list");
    same([(await shut("look", { SWITCH_KEY_FILE: join(dir, "otherkey") })), (await shut("off a.b"))[0], (await shut("forget nobody"))], [[1, "the switch answered 401: nothing is known to have changed\n"], 1, [1, "no such container\n"]], "7g another key, no account, no container: said, and nothing changes");
    same([(await fetch(url + "/switch")).status, (await fetch(url + "/switch", { method: "POST", body: '{"do":"look"}' })).status, (await fetch(url + "/switch", { method: "POST", headers: { authorization: "Bearer " + next }, body: '{"do":"look"}' })).status, (await fetch(url + "/switch", { method: "POST", headers: { authorization: "Bearer " + next }, body: " ".repeat(1025) })).status], [405, 401, 200, 413], "7g ...and the door is the ledger's");
    const odd = createServer((q, a) => { q.resume(); a.end(JSON.stringify({ list: L(4, ["x", "y"]), containers: [{ name: "one", says: "has it" }], doubt: ["x"] })); }); await new Promise((r) => odd.listen(0, "127.0.0.1", r));
    const [, words] = await shut("look", { SWITCH_URL: `http://127.0.0.1:${odd.address().port}/switch` });
    ok(words.includes("Their lists differ in: x\n") && words.includes("Say off or on for each."), "7h lists that differed: the person reads whom to decide on", words); odd.close();
    await mf.dispose();
    const none = start({}), at = (await none.ready).origin;
    same((await fetch(at + "/switch", { method: "POST", headers: { authorization: "Bearer " + key }, body: '{"do":"look"}' })).status, 404, "7i without a key there is no way in");
    await none.dispose(); hands.close(); hands.closeAllConnections();
  },
};
const only = process.argv[2];
await Promise.all(Object.entries(parts).filter(([k]) => !only || k === only).map(async ([k, f]) => { try { await f(); } catch (e) { ok(false, k + " threw", e.stack); } }));
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of the off switch passed`);
process.exit(failures ? 1 : 0);
