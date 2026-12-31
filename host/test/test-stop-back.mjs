// ci: checks.1 order=61 runner=bun
// "Stop everything", the host's part (host/src/link/stop.ts), beside test-stop.mjs: what stays shut over restarts, removals,
// a second stop and a disk that can't be written.
//   bun host/test/test-stop-back.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Sessions } from "../src/sessions.ts";
import { Stops } from "../src/link/stop.ts";
import { devicesFor } from "../src/verbs/device.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("stop-back"), home = tempHome(), M = 60_000;
let t = 1_800_000_000_000, c = 0;
const make = (l, more = {}) => { const o = { path: join(home, `${++c}.json`), host: "H", account: () => "a", now: () => t, browsers: () => l, ask: async (q) => ({ once: q.once, id: `s${++c}`, account: "a", host: "H", n: q.n, identity: q.identity, after: M, left: M }), ...more }; return { o, s: new Stops(o) }; };
const B = (k, answered = t - 1e9) => ({ key: k, identity: `i${k}`, answered }), stop = (s, n, ago = 0) => s.heard({ n, state: "stopped", ago }), comes = async (s, k, n) => (await s.resume({ key: k, identity: `i${k}` }, n)).in === true;

{ const h = make([B("A"), B("B"), B("X", t - M)]); stop(h.s, 1);
  ok(await comes(h.s, "A", 1) && h.s.startAgain("A") && h.s.mayCall("A", "x") && !h.s.mayCall("B", "x") && !h.s.mayCall("X", "x"), "started again: the others still owe");
  const s = new Stops(h.o);
  ok(!s.mayCall("B", "x") && s.mayCall("A", "x"), "…after a restart too");
  ok(await comes(s, "B", 1) && !await comes(s, "X", 1) && s.mayCall("B", "x"), "one comes in by its own sign-in, the one from a minute before the stop doesn't");
  t += 1e8; stop(s, 2);
  ok(!await comes(s, "X", 2) && await comes(s, "B", 2), "…nor at the next stop, a day later");
  s.command();
  ok(!s.mayCall("X", "x"), "the computer's command lets no browser in"); s.answered("X"); ok(s.mayCall("X", "x"), "…a new answer of the person's does");
  ok(s.heard({ n: 2, state: "stopped" }).went === true, "the site still says stopped: it's told again that this host went on"); }
{ const h = make([B("A")]); h.s.heard({ n: 1, state: "stopped" });
  ok(!await comes(h.s, "A", 1) && !await comes(new Stops(h.o), "A", 1), "a stop that doesn't say when it was: nobody by a sign-in"); }
{ const h = make([B("A")], { path: "/nonexistent/x.json" }); stop(h.s, 1); ok(h.s.paused, "it can't be written down: paused all the same");
  let no = false; try { h.s.command(); } catch { no = true; } ok(no && h.s.paused, "…and it doesn't go on, for that can't be written down either"); }
{ // (removed, or never answered for: that's no way to become one that was never here)
  const l = [B("A"), B("X", t - M)], waits = [{ key: "W", identity: "iW" }], h = make(l, { waiting: () => waits }); stop(h.s, 1); await comes(h.s, "A", 1); h.s.startAgain("A"); t += M;
  l.pop(); h.s.removed("X");
  const v = (s, k, identity = `i${k}`) => s.vouched(k, { by: "A", at: t, identity }).ok === true;
  ok(!v(h.s, "X") && !v(new Stops(h.o), "X"), "one from before the stop that was removed: no voucher brings it back, after a restart neither");
  ok(!v(h.s, "X2", "iX"), "…nor with another key"); ok(!v(h.s, "W"), "one that still waited for an answer at the stop: neither");
  ok(v(h.s, "Y") && !h.s.mayCall("Y", "x"), "one that was never here: let in, and owes its own sign-in");
  h.s.answered("X"); ok(v(h.s, "X"), "answered for anew by the person: as any other");
  t += M; stop(h.s, 2); ok(!v(h.s, "Y") && !v(h.s, "Z"), "stopped again: nobody that owes vouches, and a voucher doesn't bring back the one that had just come"); }
{ // (the note of who was known at the stop: whole, or no voucher counts)
  const say = (o) => { const h = make([B("A")], o); stop(h.s, 1); h.s.command(); h.s.answered("A"); return h; }, v = (s, k, identity = `i${k}`) => s.vouched(k, { by: "A", at: t, identity }).ok === true;
  t += M; const all = { names: ["X", "iX2", ...Array.from({ length: 12_000 }, (_, i) => `n${i}`)], whole: true }, h = say({ everybody: () => all }); t += M;
  all.names = [];
  ok(!v(h.s, "X") && !v(h.s, "X2") && !v(new Stops(h.o), "X") && v(h.s, "Y"), "everybody known at the stop is noted then, by key or identity, whatever is forgotten later");
  ok(!v(say({ everybody: () => ({ names: [], whole: false }) }).s, "Y"), "one was forgotten before the stop: no voucher counts after it");
  ok(!v(say({ everybody: () => { throw new Error("x"); } }).s, "Y") && !v(say({ everybody: () => ({ names: Array.from({ length: 30_000 }, (_, i) => `n${i}`), whole: true }) }).s, "Y"), "…nor when it can't be told, or they are too many");
  const g = say({}); writeFileSync(g.o.path, "{"); const s = new Stops({ ...g.o, once: { get: () => true, set() {} } }); s.command(); s.answered("A");
  ok(!v(s, "Y"), "…nor when the note can't be read"); s.answered("Y"); ok(s.mayCall("Y", "x"), "an answer of the person's counts"); }
{ // ---- whose terminals go on: settled at the stop
  const l = [B("A"), B("O"), B("X", t - 3 * M), { ...B("C"), line: true }, { ...B("D", t - 3 * M), line: true }, { ...B("N", t - 3 * M), unanswered: true }], h = make(l), who = (s = h.s) => ["A", "O", "X", "C", "Z"].filter((k) => s.spares(k)).join("");
  ok(who() === "", "nothing is paused: nobody's"); stop(h.s, 1);
  ok(who() === "AO" && who(new Stops(h.o)) === "AO", "those of browsers from well before the stop; not of one that came three minutes before it, nor of a command-line device; after a restart the same", who());
  const listed = () => devicesFor({ list: () => ({ devices: l, left: [] }), letIn: () => [], mayAnswer: () => false, asking: () => ({}) }, { conn: { key: "A", paired: true } }, (k) => ({ before: h.s.spares(k), never: h.s.me(k) === "never" })).devices.map((d) => d.key + (d.wellBefore === true ? "+" : "") + (d.needsCode === true ? "!" : "")).join();
  ok(listed() === "A+,O+,X!,C,D!,N", "…and the list of devices says so of these; and which need a new code: the one from three minutes before, and a command-line device answered for as late; not the one that goes on, nor one nobody answered for yet", listed());
  h.s.answered("X"); l.splice(1, 1); h.s.removed("O");
  ok(who() === "AO", "the person's yes to one, or a removal, while it's paused, changes nothing of it", who());
  l[0].answered = t; t += M; stop(h.s, 2, 30 * M);
  ok(who() === "O" && !h.s.spares("X"), "another stop meanwhile, of longer ago, only shortens it", who());
  h.s.command(); ok(who() === "" && listed() === "A!,X!,C,D!,N", "gone on: over; those who need a new code are still named: one said yes to in the first pause owes at the longer stop as well", listed()); }
{ // ---- the record was lost: at the next stop, those on no list came too late
  const l = [B("A"), B("X", t - 3 * M)], h = make(l), again = () => new Stops({ ...h.o, once: { get: () => true, set() {} } }); stop(h.s, 1);
  writeFileSync(h.o.path, "{"); const s = again(); s.command(); s.answered("A");
  t += 60 * M; stop(s, 2);
  ok(!await comes(s, "X", 2) && await comes(s, "A", 2), "X came three minutes before the first stop, and the record was lost: an hour later, at the next one, no sign-in lets it in; one the person said yes to does come in"); }
{ // ---- a yes while it's paused
  const l = [B("A"), B("X", t - 3 * M)], h = make(l); stop(h.s, 1); h.s.answered("X");
  const s = new Stops(h.o);
  ok(s.me("X") === "in" && s.mayCall("X", "x") && s.me("A") === "owes" && s.others === 1, "a yes while it's paused holds over a restart", [s.me("X"), s.me("A")]);
  ok(s.startAgain("X") && s.mayCall("X", "x") && !s.mayCall("A", "x") && new Stops(h.o).mayCall("X", "x"), "…it may press Start again, and is free after");
  stop(s, 2); s.removed("X"); ok(!s.mayCall("X", "x") && !new Stops(h.o).mayCall("X", "x"), "…and removed: no more"); }
{ // ---- a voucher from just after the stop, by a clock that's ahead
  const h = make([B("A")]); stop(h.s, 1); await comes(h.s, "A", 1); h.s.startAgain("A"); const at = t; t += 5 * M;
  const v = (k, x) => h.s.vouched(k, { by: "A", at: x, identity: `i${k}` }).ok === true;
  ok(!v("Y", at + 10_000) && !v("Y", at + M - 1) && v("Y", at + M), "a voucher dated less than a minute after the stop may be from before it: refused"); }
{ // (X fills the list of removed ones before the stop, and removes itself)
  const key = (i) => Buffer.from(String(i).padStart(32, "k")).toString("base64url"), dev = (i) => ({ key: key(i), identity: key(`id${i}`), kind: "browser", name: "", via: "pair", added: 1, lastUsed: Date.now() });
  const open = (path, n) => { writeFileSync(path, JSON.stringify({ v: 1, data: { devices: [dev("A"), dev("X")], removed: Array.from({ length: n }, (_, i) => key(`r${i}`)), refused: [] } })); return new Sessions({ path, host: { id: "h", key: key("h") } }); };
  const few = open(join(home, "few.json"), 3), path = join(home, "full.json"), full = open(path, 999);
  few.removeHere(key("X"));
  ok(few.everybody().whole && [key("A"), key("idA"), key("X"), key("idX"), key("r0")].every((k) => few.everybody().names.includes(k)), "a host knows everybody it ever had: those here, removed and refused");
  full.removeHere(key("X"));
  const again = new Sessions({ path, host: { id: "h", key: key("h") } });
  ok(!full.everybody().whole && !again.everybody().whole, "the list of removed ones is full: it says that somebody may be missing, after a restart too");
  t += M; const h = make([{ key: key("A"), identity: key("idA"), answered: t - 1e9 }], { everybody: () => full.everybody() }); stop(h.s, 1); h.s.command(); h.s.answered(key("A"));
  ok(!h.s.vouched(key("X"), { by: key("A"), at: t + 1, identity: key("idX") }).ok, "X fills the list before the stop, removes itself, and comes back by a voucher: refused"); }
{ // (whether a browser ever ran a program here: known, or not said)
  const path = join(home, "ran.json"), S = () => new Sessions({ path, host: { id: "h", key: Buffer.alloc(32, 9).toString("base64url") } }), k = (i) => Buffer.alloc(32, i).toString("base64url"), of = (s, key) => s.list().devices.find((d) => d.key === key)?.ran;
  const old = { key: k(1), kind: "browser", name: "", via: "pair", added: 1, lastUsed: Date.now() }; writeFileSync(path, JSON.stringify({ v: 1, data: { devices: [old], removed: [] } }));
  const s = S(); s.hello?.(k(2), { kind: "browser", code: s.newCode().code }) ?? s.pair?.(k(2), { kind: "browser", code: s.newCode().code });
  ok(of(s, k(1)) === undefined && of(s, k(2)) === false && of(S(), k(2)) === false, "one from before isn't known; a new one never did", s.list());
  const f = JSON.parse(readFileSync(path, "utf8")); for (const d of [...f.data.devices, ...(f.data.unanswered ?? [])]) if (d.key === k(2)) d.lastUsed++; const other = join(home, "ran2.json"); writeFileSync(other, JSON.stringify(f));
  ok(of(new Sessions({ path: other }), k(2)) === undefined, "used at a version that doesn't note it: not known any more");
  s.ranHere(k(1)); s.ranHere(k(2)); ok(of(S(), k(1)) === true && of(S(), k(2)) === true, "noted, and after a restart"); }
done();
