// The history of what the person opened, in the page's copy (web/agents/global/history.ts), without a
// browser window: a line for what was opened, once a day; one record a week, a second when it's full; from all their
// browsers, each line with its device; one removed or all of it cleared is gone in every browser, also from one that was
// away; what is on its way isn't lost.
//   bun web/agents/test-history.mjs
// ci: checks.1 order=98 runner=bun
import { check, tempHome } from "../../host/test/kit.mjs";
import { openHistory, weekOf } from "./global/history.ts";
import { browser, clock, host, pair, settle } from "./test-global-kit.mjs";

const { ok, done } = check("history"), HOUR = 3_600_000, DAY = 24 * HOUR;
// (from noon: an hour or three on is the same day)
{ const d = new Date(); clock.ahead = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12).getTime() - Date.now(); }
const now = () => Date.now() + clock.ahead, thing = (n, o = {}) => ({ kind: "file", to: `lite:~/${n}`, title: n, where: "lite:~", ...o });
const A = await browser(), X = openHistory(A.copy, { name: "Laptop", now }), recs = (P) => [...P.copy.all()].filter((k) => k.rec.kind === "seen"), names = (H) => H.all().map((x) => x.title).join();

ok(weekOf(Date.UTC(2026, 11, 28)) === "2026w53" && weekOf(Date.UTC(2027, 0, 3)) === "2026w53" && weekOf(Date.UTC(2027, 0, 4)) === "2027w01" && weekOf(Date.UTC(2024, 11, 30)) === "2025w01", "the week of a day, over the new year");
{
  X.saw(thing("a.md")); clock.ahead += HOUR; X.saw(thing("b.md")); clock.ahead += HOUR; X.saw(thing("a.md"));
  ok(names(X) === "a.md,b.md" && recs(A).length === 0, "in the list at once, before it's written; opened again that day, it moves up", names(X));
  await X.flush();
  ok(names(X) === "a.md,b.md" && recs(A).length === 1 && recs(A)[0].rec.data.items.length === 2 && X.all().every((x) => x.device.name === "Laptop" && x.here), "written, it's one record", [names(X), recs(A).length]);
  await X.flush(); clock.ahead += DAY; X.saw(thing("a.md")); await X.flush();
  ok(names(X) === "a.md,a.md,b.md", "another day has a line of its own", names(X));
  clock.ahead += 1000; // (a moment later: the newest by its time)
  X.saw(thing("key.md", { title: `ghp_${"a1B2c3D4e5".repeat(4)}`, lines: "words of the file" })); await X.flush();
  ok(!JSON.stringify(recs(A).map((r) => r.rec.data)).match(/ghp_|words of the file/) && X.all()[0].title === "[key]", "no key, and none of its words", X.all()[0]);
}
{
  // (what is opened in the very millisecond of a clearing goes with it)
  await X.clear(); clock.ahead += 1000;
  for (let i = 0; i < 700; i++) X.saw(thing(`${"long".repeat(20)}-${i}.md`, { where: "big-server:~/a/folder/with/a/long/name" }));
  const r = await X.flush(), big = recs(A).map((k) => JSON.stringify(k.rec).length);
  ok(!r && X.all().length === 700 && recs(A).length >= 2 && big.every((n) => n < 48 * 1024), "more than a record holds goes in a second one", [r, X.all().length, big]);
  const again = recs(A).length; X.saw(thing("one more.md")); await X.flush();
  ok(X.all().length === 701 && recs(A).length <= again + 1, "…and what comes next after them");
  await X.clear();
  ok(X.all().length === 0 && !JSON.stringify(recs(A).map((k) => k.rec.data)).includes("long"), "cleared: none of it is left", recs(A).map((k) => k.rec.data.items.length));
}
{
  const H = host(tempHome(), "one"), L = await pair(H), B = await browser(), L2 = await pair(H), Y = openHistory(B.copy, { name: "Phone", now });
  A.carry.met(L); B.carry.met(L2); await settle(A, L); await settle(B, L2);
  await B.copy.vouch(A.copy.key, true); await A.copy.vouch(B.copy.key, true);
  clock.ahead += HOUR; X.saw(thing("laptop.md")); X.saw(thing("both.md")); await X.flush(); clock.ahead += HOUR; Y.saw(thing("phone.md")); Y.saw(thing("both.md")); await Y.flush();
  const both = async () => { for (let i = 0; i < 2; i++) { await settle(A, L); await settle(B, L2); } };
  await both();
  ok(X.all().length === 4 && X.all().filter((x) => !x.here).map((x) => `${x.title} ${x.device.name}`).sort().join() === "both.md Phone,phone.md Phone", "what was opened on another device is here, and says where", X.all().map((x) => [x.title, x.device.name]));
  await X.remove("lite:~/both.md"); await both();
  ok(!names(X).includes("both") && !names(Y).includes("both") && names(Y).includes("phone") && !JSON.stringify([...recs(A), ...recs(B)].map((k) => k.rec.data)).includes("both"), "one removed is gone on every device, its name too", [names(X), names(Y)]);
  // (B is away as A clears, and has written meanwhile)
  Y.saw(thing("away.md")); await Y.flush(); clock.ahead += HOUR; await X.clear(); clock.ahead += HOUR; Y.saw(thing("unheard.md")); await Y.flush(); await both(); Y.saw(thing("after.md")); await Y.flush(); await both();
  ok(names(X) === "after.md" && names(Y) === "after.md", "cleared while a browser was away: what it had opened till it heard of that is gone too, what came after stays", [names(X), names(Y)]);
  Y.saw(thing("both.md")); await Y.flush(); await both();
  ok(names(X) === "both.md,after.md", "what was removed and is opened again is there again", names(X));
  X.stop(); Y.stop(); A.copy.stop(); B.copy.stop(); await H.stop();
}

// ---- a browser that isn't the person's any more: a host may still have what it opened, till that's cleared
{
  const H = host(tempHome(), "one"), L = await pair(H), P = await browser(), Q = await browser(), Y = openHistory(Q.copy, { name: "Phone", now });
  P.carry.met(L); await settle(P, L);
  Y.saw(thing("first.md")); await Y.flush(); await Y.remove("lite:~/first.md"); Y.saw(thing("second.md")); await Y.flush();
  await P.copy.vouch(Q.copy.key, true); await P.copy.add([...Q.copy.all()].map((k) => k.rec), "copyB"); await settle(P, L);
  await P.copy.vouch(Q.copy.key, false); await settle(P, L);
  const P2 = await browser({ db: P.db, key: P.key }), X = openHistory(P2.copy, { name: "Laptop", now }), there = async () => (await H.tools.call("aaaaaaaaaaaaaaaa", "find_bookmark", { in: "history" })).text;
  const L2 = await pair(H); P2.carry.met(L2); X.saw(thing("third.md")); await X.flush(); await settle(P2, L2);
  const had = await there(), no = await X.clear(); await settle(P2, L2);
  ok(/third/.test(had) && no === null && !X.all().length && !/first|second|third/.test(await there()), "cleared after a browser was taken out: a host's agents find nothing of it either", [had, await there()]);
  // (a stranger's record with the highest number there is: a clear still has one above all that counts)
  const S = await browser(), sn = [...Q.copy.all()].find((k) => k.rec.kind === "seen").rec;
  await S.copy.make("seen", sn.of.replace(/^sn-[^-]+/, `sn-${"0".repeat(16)}`), { device: { id: "0".repeat(16), name: "Nobody" }, items: [{ kind: "file", to: "lite:~/x.md", at: 1, r: Number.MAX_SAFE_INTEGER }] }, "person");
  await P2.copy.add([...S.copy.all()].map((k) => k.rec), "copyB"); X.saw(thing("fourth.md")); await X.flush();
  const strange = [...P2.copy.all()].some((k) => k.rec.kind === "seen" && !k.person && k.rec.data.device.name === "Nobody");
  ok(strange && names(X) === "fourth.md" && (await X.clear()) === null && !X.all().length, "…and a stranger's record can't keep it from being cleared", [strange, names(X)]);
  X.stop(); Y.stop(); P.copy.stop(); P2.copy.stop(); Q.copy.stop(); S.copy.stop(); await H.stop();
}

// ---- what goes is never decided by a clock
const two = async (aheadB = 0) => {
  const H = host(tempHome(), "one"), L = await pair(H), P = await browser(), Q = await browser(), L2 = await pair(H);
  P.carry.met(L); Q.carry.met(L2); await settle(P, L); await settle(Q, L2); await P.copy.vouch(Q.copy.key, true); await Q.copy.vouch(P.copy.key, true);
  const X = openHistory(P.copy, { name: "Laptop", now }), Y = openHistory(Q.copy, { name: "Phone", now: () => now() + aheadB });
  return { X, Y, P, Q, both: async () => { for (let i = 0; i < 2; i++) { await settle(P, L); await settle(Q, L2); } }, stop: async () => { X.stop(); Y.stop(); P.copy.stop(); Q.copy.stop(); await H.stop(); } };
};
{
  const { X, Y, both, stop } = await two(HOUR);
  Y.saw(thing("ahead.md")); Y.saw(thing("stays.md")); await Y.flush(); await both();
  clock.ahead += 60_000; await X.remove("lite:~/ahead.md"); await both();
  ok(names(X) === "stays.md" && names(Y) === "stays.md", "opened in a browser whose clock is ahead, removed in another a minute later: gone in both", [names(X), names(Y)]);
  clock.ahead += 60_000; await X.clear(); await both();
  ok(!names(X) && !names(Y), "…and cleared, too", [names(X), names(Y)]);
  await Y.clear(); await both(); X.saw(thing("new.md")); const at1 = names(X); await X.flush(); await both();
  ok(at1 === "new.md" && names(X) === "new.md" && names(Y) === "new.md", "cleared by the clock that is ahead: what is opened after it, by a clock behind, is there", [at1, names(X), names(Y)]);
  X.saw(thing("same.md")); await X.flush(); const p = X.remove("lite:~/same.md"); X.saw(thing("same.md")); await p; await X.flush(); await both();
  ok(names(X).includes("same.md") && names(Y).includes("same.md"), "opened again while it's being removed: there", names(X));
  await stop();
}
// ---- one odd name never stops the rest
{
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now }), kept = () => [...P.copy.all()].flatMap((k) => (k.rec.kind === "seen" ? k.rec.data.items.map((i) => i.title) : []));
  const spaces = X.saw(thing("x", { to: "lite:/Annual  Report.txt", title: "Annual  Report.txt" })), r1 = await X.flush();
  ok(!spaces && !r1 && kept().length === 1, "a name with two spaces together is kept", [spaces, r1, kept()]);
  const long = X.saw(thing("long.md", { to: `lite:/${"d/".repeat(1500)}long.md` })), r2 = await X.flush();
  ok(!long && !r2 && kept().includes("long.md"), "an address of 3,000 characters too", [long, r2]);
  const no = [X.saw(thing("huge.md", { to: `lite:/${"d/".repeat(9000)}huge.md` })), X.saw(thing("key.md", { to: `lite:/ghp_${"a1B2c3D4e5".repeat(4)}.md` })), X.saw(thing("ctl.md", { to: "lite:/a\u0000b.md" }))];
  X.saw(thing("short.md")); const r3 = await X.flush();
  ok(no.every((w) => typeof w === "string" && w) && !r3 && kept().includes("short.md") && !kept().some((t) => /huge|key|ctl/.test(t)) && !X.all().some((t) => /huge|key|ctl/.test(t.title)), "what can't be kept says why, isn't shown as if it were, and the next is kept", [no, r3, kept()]);
  X.stop(); P.copy.stop();
}
{
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now }), pad = "p/".repeat(440);
  for (let i = 0; i < 5000; i++) X.saw(thing(`${i}.md`, { to: `lite:/${pad}${String(i).padStart(5, "0")}.md` }));
  const r = await X.flush(); X.saw(thing("last.md")); const r2 = await X.flush();
  ok(!r && !r2 && X.all()[0].title === "last.md" && X.all().length > 3000, "a week of 5,000 long addresses: kept, and the next one too", [r, r2, X.all().length]);
  X.stop(); P.copy.stop();
}
// ---- all of a writing is kept, or none of it
{
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now });
  for (let i = 0; i < 401; i++) { clock.ahead++; X.saw(thing(`${i}.md`)); }
  await X.flush(); clock.ahead += 60_000; X.saw(thing("0.md"));
  const put = P.db.put; let n = 0; P.db.put = async (...a) => { if (++n === 1) throw new Error("no room"); return put(...a); };
  const one = await X.flush(), held = X.waits() && X.all()[0].title === "0.md", again = openHistory((await browser({ db: P.db, key: P.key })).copy, { name: "Laptop", now }).all();
  ok(one && held && n === 1 && again.length === 401 && again.some((x) => x.title === "0.md"), "a writing fails: nothing that was kept is gone, and what's new waits", [one, n, again.length]);
  n = 0; X.saw(thing("7.md")); const why = await X.flush();
  ok(why && X.waits() && X.all().length === 401, "one that can't be written says why, and waits", [why, X.waits()]);
  X.stop(); P.copy.stop();
}
// ---- two tabs of a browser, each not hearing the other in time
{
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now });
  X.saw(thing("one.md")); await X.flush();
  const Q = await browser({ db: P.db, key: P.key }), Y = openHistory(Q.copy, { name: "Laptop", now });
  X.saw(thing("two.md")); await X.flush(); X.saw(thing("three.md")); await X.flush();
  await Y.remove("lite:~/one.md"); const there = names(Y);
  const R = await browser({ db: P.db, key: P.key }), Z = openHistory(R.copy, { name: "Laptop", now }); await R.copy.clear();
  ok(!there && names(Z).split(",").sort().join() === "three.md,two.md", "one opened two, the other removed one: both hold once the page is opened again", [there, names(Z)]);
  await Z.flush();
  ok(!JSON.stringify([...R.copy.all()].map((k) => k.rec.data)).includes("one.md") && recs(R).length === 1, "…and its name is in no record any more", recs(R).length);
  X.stop(); Y.stop(); Z.stop(); for (const b of [P, Q, R]) b.copy.stop();
}
// ---- removed twice over while a browser was away: its name leaves that one too
{
  const { X, Y, P, Q, both, stop } = await two();
  const many = Array.from({ length: 20 }, (_, i) => `private${i}`); for (const t of many) X.saw(thing(`${t}.md`)); await X.flush(); await both();
  const L = [...P.db.rows.values()].filter((r) => r.rec.kind === "seen").map((r) => structuredClone(r));
  for (const t of many) await Y.remove(`lite:~/${t}.md`);
  await both(); await P.copy.add(L.map((r) => r.rec), "elsewhere"); // (as it was before, again: what a browser that was away still has, more versions behind than one names)
  await P.copy.clear();
  await X.flush(); await both(); await Y.flush(); await both();
  ok(!names(X) && ![...P.copy.all(), ...Q.copy.all()].some((k) => JSON.stringify(k.rec.data).includes("private")), "a removal leaves none of its text on any device", names(X));
  const n = [...P.copy.all(), ...Q.copy.all()].map((k) => k.id).sort().join(); await X.flush(); await Y.flush(); await both();
  ok([...P.copy.all(), ...Q.copy.all()].map((k) => k.id).sort().join() === n, "…and with nothing left to take out, nothing is written");
  await stop();
}
// ---- two copies that exchange by hand, each away in between
const pairOf = async (n = 2) => {
  const l = await Promise.all(Array.from({ length: n }, () => browser())), h = l.map((P, i) => openHistory(P.copy, { name: `Device ${i}`, now }));
  for (const P of l) for (const Q of l) if (P !== Q) await P.copy.vouch(Q.copy.key, true);
  const give = async (a, b) => { await b.copy.add([...a.copy.all()].map((k) => k.rec), "elsewhere"); };
  // (each flushes only where something waits, as the page does; rounds: how many until nothing is written)
  const rest = async (most = 12) => { for (let i = 1; i <= most; i++) { const was = l.map((P) => P.copy.ids().join()).join(); for (const a of l) for (const b of l) if (a !== b) await give(a, b); for (const x of h) if (x.waits()) await x.flush(); if (l.map((P) => P.copy.ids().join()).join() === was) return i; } return 0; };
  return { l, h, give, rest, stop: () => { for (const x of h) x.stop(); for (const P of l) P.copy.stop(); } };
};
const words = (P) => JSON.stringify([...P.copy.all()].filter((k) => k.rec.kind === "seen").map((k) => k.rec.data));
for (const [how, clear] of [["all of it is cleared", (X) => X.clear()], ["that one is removed", (X) => X.remove("lite:~/x.md")]]) {
  const { l, h: [X, Y], rest, stop } = await pairOf();
  X.saw(thing("x.md")); X.saw(thing("y.md")); X.saw(thing("z.md")); await X.flush(); await rest();
  clock.ahead += 1000; await Y.remove("lite:~/y.md"); await Y.remove("lite:~/z.md"); clock.ahead += 1000; Y.saw(thing("x.md")); await Y.flush();
  await clear(X); const r = await rest();
  ok(r && !names(X).includes("x.md") && !names(Y).includes("x.md") && !l.some((P) => words(P).includes("x.md")), `one browser away removes others and opens one, and here ${how}: it's gone everywhere`, [r, names(X), names(Y)]);
  Y.saw(thing("x.md")); await Y.flush(); await rest();
  ok(names(X).includes("x.md"), "\u2026and opened after that, it's there");
  stop();
}
// ---- two tabs of one browser each remove something, not having heard of each other
for (const [how, take] of [["clears", (Y) => Y.clear()], ["removes that one", (Y) => Y.remove("lite:~/x.md")]]) for (const late of [false, true]) {
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now }); X.saw(thing("x.md")); X.saw(thing("y.md")); await X.flush(); clock.ahead += 1000;
  const Q = await browser({ db: P.db, key: P.key }), Y = openHistory(Q.copy, { name: "Laptop", now }), one = X.remove("lite:~/y.md");
  let no; if (late) { no = [await one, await take(Y)]; X.saw(thing("x.md")); } else { X.saw(thing("x.md")); no = [await one, await take(Y)]; }
  await X.flush(); await Y.flush();
  const R = await browser({ db: P.db, key: P.key }), Z = openHistory(R.copy, { name: "Laptop", now }); await Z.flush();
  ok(!no.some(Boolean) && !names(Z) && !words(R).includes("x.md"), `one tab removes something and opens x, ${late ? "after" : "before"} the other, which hasn't heard of it, ${how}: x is gone`, [no, names(Z)]);
  for (const h of [X, Y, Z]) h.stop(); for (const b of [P, Q, R]) b.copy.stop();
}
// ---- …and what one of them opens after its own removal stays, though the other opened the same later, unaware
for (const [how, take] of [["cleared", (X) => X.clear()], ["removed", (X) => X.remove("lite:~/x.md")]]) {
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now }); X.saw(thing("x.md")); X.saw(thing("y.md")); await X.flush();
  const Q = await browser({ db: P.db, key: P.key }), Y = openHistory(Q.copy, { name: "Laptop", now });
  clock.ahead += 1000; await take(X); X.saw(thing("x.md", { title: "wanted" })); await X.flush();
  await Y.remove("lite:~/y.md"); clock.ahead += 1000; Y.saw(thing("x.md", { title: "unaware" })); await Y.flush();
  const R = await browser({ db: P.db, key: P.key }), Z = openHistory(R.copy, { name: "Laptop", now }), at1 = names(Z); await Z.flush();
  ok(at1 === "wanted" && names(Z) === "wanted" && !words(R).includes("unaware"), `opened again after it was ${how}: there, whatever another tab opened that hadn't heard`, [at1, names(Z)]);
  for (const h of [X, Y, Z]) h.stop(); for (const b of [P, Q, R]) b.copy.stop();
}
// ---- another browser joins what two tabs wrote, more than a record holds
{
  const { l: [P, C], h: [X, Z], rest, stop } = await pairOf(), T2 = await browser({ db: P.db, key: P.key }), Y = openHistory(T2.copy, { name: "Device 0", now });
  for (let i = 0; i < 201; i++) { X.saw(thing(`one-${i}.md`)); Y.saw(thing(`two-${i}.md`)); }
  const r = [await X.flush(), await Y.flush()];
  await C.copy.add([...P.copy.all(), ...T2.copy.all()].map((k) => k.rec), "elsewhere"); Z.saw(thing("here.md")); const why = await Z.flush();
  ok(!r.some(Boolean) && !why && Z.all().length === 403 && !Z.waits() && recs(C).every((k) => k.rec.data.items.length <= 400), "two tabs wrote 201 each, and another browser joins them: in two records, and all 403 are there", [r, why, Z.all().length]);
  Y.stop(); T2.copy.stop(); ok(await rest() && X.all().length === 403 && !X.waits(), "\u2026and in the first one too", X.all().length);
  stop();
}
// ---- the first part of a week went with its year, and the second is cleared
{
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now }), DAYS = async (n) => { for (let i = 0; i < n; i++) { clock.ahead += DAY; await P.copy.clear(); } };
  while (new Date(now()).getUTCDay() !== 1) clock.ahead += DAY;
  for (let i = 0; i < 400; i++) X.saw(thing(`${i}.md`)); await X.flush(); await DAYS(1); X.saw(thing("tuesday.md")); await X.flush();
  await DAYS(363); for (let i = 0; i < 9 && recs(P).length > 1; i++) await DAYS(1); const parts = recs(P).map((k) => k.rec.of.slice(-1)).join();
  await X.clear(); await X.flush();
  ok(parts === "2" && !X.waits() && !words(P).includes("tuesday"), "only its second part is left: cleared, that is empty too, and nothing waits", [parts, X.waits(), X.all().length]);
  X.stop(); P.copy.stop();
}
// ---- the same list in every browser, also of one moment
{
  const { l: [P, Q], h: [X, Y], rest, stop } = await pairOf();
  await clock.stop(async () => { for (const n of ["b.md", "a.md"]) { X.saw(thing(n)); Y.saw(thing(n)); } }); await X.flush(); await Y.flush(); await rest();
  const lines = (H) => H.all().map((x) => `${x.title} ${x.device.name}`).join();
  ok(X.all().length === 4 && lines(X) === lines(Y), "opened in two browsers in one millisecond: one order in both", [lines(X), lines(Y)]);
  stop();
}
// ---- a browser that is known no more, or never was
{
  const { l: [P, Q], h: [X, Y], give, stop } = await pairOf();
  await Y.clear(); await Y.clear(); Y.saw(thing("theirs.md")); await Y.flush(); await give(Q, P); await P.copy.vouch(Q.copy.key, false); await X.clear();
  await P.copy.vouch(Q.copy.key, true);
  ok(!names(X).includes("theirs"), "cleared while a browser was taken out: what that one had is gone too, once it's let in again", names(X));
  const S = await browser(), item = { kind: "gone", to: "*", at: 1, n: Number.MAX_SAFE_INTEGER, by: "00000000" };
  await S.copy.make("seen", `sn-${"0".repeat(16)}-2026w01-1`, { device: { id: "0".repeat(16), name: "S" }, items: [item] }, "person");
  await P.copy.add([...S.copy.all()].map((k) => k.rec), "elsewhere"); X.saw(thing("next.md")); const r = await X.flush(), c = await X.clear();
  ok(!r && !c && !X.all().length, "a browser nobody knows wrote the highest number there is: things are kept and cleared as before", [r, c]);
  S.copy.stop(); stop();
}
{
  const P = await browser(), X = openHistory(P.copy, { name: "My  big \n laptop ", now }); X.saw(thing("a.md")); const r = await X.flush();
  ok(!r && X.all()[0].device.name === "My big laptop", "a device's name with spaces together is made one that may be", [r, X.all()[0].device.name]);
  X.stop(); P.copy.stop();
}
// ---- the page is opened very often, and each time something is removed
for (const [how, take] of [["all of it", (X) => X.clear()], ["one thing", (X) => X.remove("lite:~/x.md")]]) {
  const P = await browser(), tab = async () => { const T = await browser({ db: P.db, key: P.key }); return [T, openHistory(T.copy, { name: "Laptop", now })]; }, no = [];
  for (let i = 0; i < 205; i++) { const h = openHistory(P.copy, { name: "Laptop", now }); h.saw(thing("x.md")); no.push(await h.flush(), await take(h)); h.stop(); }
  const X = openHistory(P.copy, { name: "Laptop", now }); X.saw(thing("x.md")); X.saw(thing("y.md")); no.push(await X.flush());
  const big = recs(P).flatMap((k) => k.rec.data.items).filter((x) => x.title).map((x) => JSON.stringify(x).length), notes = recs(P).flatMap((k) => k.rec.data.items).filter((x) => x.kind === "gone").length;
  const [Q, Y] = await tab(), one = X.remove("lite:~/y.md"); X.saw(thing("x.md")); no.push(await one, await take(Y), await X.flush(), await Y.flush());
  const [R, Z] = await tab(); await Z.flush(); const left = names(Z); Z.saw(thing("x.md")); await Z.flush();
  ok(!no.some(Boolean) && big.every((n) => n < 1800) && notes === 1 && !left && names(Z) === "x.md", `${how} removed in 205 tabs one after another: one note is left of them, what's opened stays small, and what was opened unaware of the last goes`, [no.filter(Boolean), big, notes, left, names(Z)]);
  for (const h of [X, Y, Z]) h.stop(); for (const b of [P, Q, R]) b.copy.stop();
}
// ---- what a visit knew of isn't here any more, or not the person's: a removal it didn't know of takes it all the same
for (const why of ["went after its year", "was made in a browser that isn't theirs any more"]) for (const [how, take] of [["cleared", (Y) => Y.clear()], ["removed", (Y) => Y.remove("lite:~/x.md")]]) for (const often of [1, 5]) {
  const { l: [A, B, C], h: [X, Y, T], rest, stop } = await pairOf(3), last = why.startsWith("went"), days = async (n) => { for (let i = 0; i < n; i++) { clock.ahead += DAY; for (const P of [A, B, C]) await P.copy.clear(); } };
  for (let i = 0; i < often; i++) await T.clear(); await rest();
  if (last) await days(364);
  X.saw(thing("x.md")); await X.flush();
  if (last) await days(4); else for (const P of [A, B]) await P.copy.vouch(C.copy.key, false);
  Y.saw(thing("x.md")); await Y.flush(); await take(Y);
  for (let i = 0; i < 4; i++) { for (const [a, b] of [[A, B], [B, A]]) await b.copy.add([...a.copy.all()].map((k) => k.rec), "elsewhere"); await X.flush(); await Y.flush(); }
  ok(!names(X) && !names(Y) && !words(A).includes("x.md") && !words(B).includes("x.md"), `opened knowing of ${often} that ${why}, and ${how} elsewhere: gone in both`, [names(X), names(Y)]);
  stop();
}
// ---- opened again once a browser whose removal it knew of isn't the person's any more
for (const [how, take] of [["all", (Y) => Y.clear()], ["it", (Y) => Y.remove("lite:~/a.md")]]) {
  const { l: [A, B], h: [X, Y], rest, stop } = await pairOf(), list = (H) => H.all().map((x) => `${x.title} ${Math.round((x.at - t0) / 60_000)}`).join(), said = [];
  Y.saw(thing("a.md")); await Y.flush(); await take(Y); await rest(); const t0 = now(), open = async (n) => { clock.ahead += 60_000; X.saw(thing(n)); await X.flush(); };
  await open("a.md"); await open("b.md"); await A.copy.vouch(B.copy.key, false);
  await open("a.md"); said.push(list(X)); await open("a.md"); said.push(list(X));
  const R = await browser({ db: A.db, key: A.key }), Z = openHistory(R.copy, { name: "Device 0", now }); said.push(list(Z)); await Z.flush(); said.push(list(Z));
  await A.copy.vouch(B.copy.key, true); const back = names(X); await open("a.md"); said.push(list(X));
  ok(said.join(" | ") === "a.md 3,b.md 2 | a.md 4,b.md 2 | a.md 4,b.md 2 | a.md 4,b.md 2 | a.md 5,b.md 2" && back === "a.md,b.md", `a browser that removed ${how} is taken out, and a thing opened again: the last time counts, also after a reload, and once that browser is let in again`, [said, back]);
  Z.stop(); R.copy.stop(); stop();
}
// ---- a browser removes something, or all, and isn't the person's any more after that: all that was opened stays, and what
//      was removed stays removed
for (const how of ["one thing", "all"]) for (const again of [false, true]) {
  const l = [await browser(), await browser(), await browser()], [A, B, C] = l, open = (b, i) => openHistory(b.copy, { name: "ABC"[i], now }), h = l.map(open);
  for (const x of l) for (const y of l) if (x !== y) await x.copy.vouch(y.copy.key, true);
  const give = async (x, y) => void (await y.copy.add([...x.copy.all()].map((r) => r.rec), "elsewhere")), list = (i) => h[i].all().map((v) => v.title).join() || "-";
  const rest = async (who) => { for (let k = 0; k < 4; k++) { for (const i of who) for (const j of who) if (i !== j) await give(l[i], l[j]); for (const i of who) if (h[i].waits()) await h[i].flush(); clock.ahead += 1000; } };
  const saw = (i, n) => { h[i].saw(thing(n)); clock.ahead += 60_000; }, old = [];
  saw(2, "c1"); saw(2, "c2"); saw(1, "b1"); saw(0, "a1"); await rest([0, 1, 2]); old.push(...[...A.copy.all()].map((r) => r.rec));
  await (how === "all" ? h[1].clear() : h[1].remove("lite:~/c1")); await rest([0, 1, 2]);
  if (how === "all") { saw(2, "c3"); saw(0, "a3"); await rest([0, 1, 2]); }
  const want = how === "all" ? "a3,c3" : "a1,b1,c2"; await A.copy.vouch(B.copy.key, false);
  // (closed and opened again at once, before anything more is written)
  const anew = async (i) => { h[i].stop(); l[i].copy.stop(); l[i] = await browser({ db: l[i].db, key: l[i].key }); h[i] = open(l[i], i); };
  if (again) await anew(0);
  const now1 = list(0); await give(l[0], l[2]); if (again) await anew(2); const now2 = list(2); await rest([0, 2]);
  // (what B writes from here on is nobody's; a browser that comes later has all of it; and one that still had it brings nothing back)
  h[1].saw(thing("b9")); await h[1].flush(); await h[1].clear(); await give(B, l[0]); await give(B, l[2]); await rest([0, 2]);
  const D = await browser(), Z = openHistory(D.copy, { name: "D", now }); await D.copy.vouch(l[0].copy.key, true); await l[0].copy.add([...D.copy.all()].map((r) => r.rec), "elsewhere"); await D.copy.add([...l[2].copy.all()].map((r) => r.rec), "elsewhere"); await D.copy.add(old, "elsewhere"); if (Z.waits()) await Z.flush();
  const said = [now1, now2, list(0), list(2), Z.all().map((v) => v.title).join()], quiet = !h[0].waits() && !h[2].waits() && !Z.waits();
  ok(said.every((x) => x === want) && quiet, `a browser that removed ${how} is taken out${again ? ", and the others' pages are opened again" : ""}: all that was opened stays, and what was removed stays removed`, [want, said, quiet]);
  for (const x of [...h, Z]) x.stop(); for (const x of [...l, D]) x.copy.stop();
}
// ---- a browser that is taken out goes on removing things, and one of theirs that hasn't heard yet still takes its word: what
//      was opened since by who had heard of the removal stays
for (const what of ["all", "one thing"]) for (const before of [false, true]) for (const own of [false, true]) {
  const { l: [A, B, C], h: [X, Y, Z], rest, stop } = await pairOf(3), give = async (a, b) => void (await b.copy.add([...a.copy.all()].map((k) => k.rec), "elsewhere")), take = () => (what === "all" ? Z.clear() : Z.remove("lite:~/x.md"));
  if (before) { await take(); await rest(); }
  await A.copy.vouch(C.copy.key, false); await take(); await give(C, A); clock.ahead += 60_000;
  if (own) await X.remove("lite:~/y.md");
  X.saw(thing("x.md")); await X.flush(); await give(C, B); await give(A, B);
  for (let i = 0; i < 4; i++) { await X.flush(); await Y.flush(); await give(A, B); await give(B, A); }
  ok(names(X) === "x.md" && names(Y) === "x.md", `${what} removed by a browser that is out${before ? " and had removed it before" : ""}, which another takes for theirs a while: what was opened after it${own ? ", and after something else was removed here," : ""} stays`, [names(X), names(Y)]);
  stop();
}
// ---- …and it says a removal is one of another browser's of theirs, with a high number: what that one removes goes all the same
for (const how of ["known by its removals", "known by what was opened after them"]) {
  const { l: [A, B, C], h: [X, Y, Z], rest, stop } = await pairOf(3), give = async (a, b) => void (await b.copy.add([...a.copy.all()].map((k) => k.rec), "elsewhere"));
  await Y.clear(); await rest(); const by = recs(A).flatMap((k) => k.rec.data.items).find((x) => x.kind === "gone").by;
  if (how !== "known by its removals") { X.saw(thing("w.md")); await X.flush(); await X.clear(); await rest(); }
  await A.copy.vouch(C.copy.key, false);
  await C.copy.make("seen", `sn-${Z.me.id}-2026w01-1`, { device: Z.me, items: [{ kind: "gone", to: "*", at: now(), n: 100_000, by }] }, "person"); await give(C, A);
  X.saw(thing("x.md")); await X.flush(); const named = recs(A).flatMap((k) => k.rec.data.items).find((x) => x.title === "x.md")?.h?.[by] ?? 0; await Y.clear();
  for (let i = 0; i < 4; i++) { await give(A, B); await give(B, A); await X.flush(); await Y.flush(); }
  ok(named < 100_000 && !names(X) && !names(Y), `a removal made up under the name of a tab of theirs, ${how}: what that tab clears is gone`, [named, names(X), names(Y)]);
  stop();
}
// ---- …and one that stands for a removal of theirs that isn't known here isn't believed either: that one takes what's opened here
{
  const { l: [A, B, C], h: [X, Y, Z], stop } = await pairOf(3), give = async (a, b) => void (await b.copy.add([...a.copy.all()].map((k) => k.rec), "elsewhere"));
  await A.copy.vouch(C.copy.key, false); await Y.clear(); await give(B, C); await Z.clear(); await A.copy.add([...C.copy.all()].map((k) => k.rec).filter((r) => r.kind === "seen" && r.by.key === C.copy.key && r.data.device.id === Z.me.id), "elsewhere");
  X.saw(thing("x.md")); await X.flush(); await give(C, B);
  for (let i = 0; i < 4; i++) { await give(A, B); await give(B, A); await X.flush(); await Y.flush(); }
  ok(!names(X) && !names(Y), "a browser that is out cleared all after one of theirs had, which this page hasn't heard of: what was opened here goes with that one's", [names(X), names(Y)]);
  stop();
}
// ---- a removal that couldn't be written, in one of two tabs
{
  const P = await browser(), X = openHistory(P.copy, { name: "Laptop", now }); X.saw(thing("x.md")); await X.flush();
  const Q = await browser({ db: P.db, key: P.key }), Y = openHistory(Q.copy, { name: "Laptop", now }), put = P.db.put;
  P.db.put = async () => { throw new Error("no room"); }; const why = await X.clear(); P.db.put = put;
  X.saw(thing("x.md")); const r = [await X.flush(), await Y.clear()], Z = openHistory((await browser({ db: P.db, key: P.key })).copy, { name: "Laptop", now }); r.push(await Z.flush());
  ok(why && !r.some(Boolean) && !names(Z), "cleared in one tab, which failed, and then in another: gone", [why, r, names(Z)]);
  X.stop(); Y.stop(); Z.stop(); P.copy.stop(); Q.copy.stop();
}
// ---- so many at once that a visit can't name them: said, and nothing else is held up
{
  const P = await browser();
  for (let i = 0; i < 11; i++) await P.copy.make("seen", `sn-${"a".repeat(16)}-2026w${10 + i}-1`, { device: { id: "a".repeat(16), name: "Old" }, items: Array.from({ length: 300 }, (_, j) => ({ kind: "gone", to: "*", at: 1000 + j, n: i * 300 + j + 1, by: (i * 300 + j).toString(16).padStart(8, "0") })) }, "person");
  const X = openHistory(P.copy, { name: "Laptop", now }), no = X.saw(thing("x.md")), r = [await X.flush(), await X.clear()], yes = X.saw(thing("y.md")); r.push(await X.flush());
  const Z = openHistory((await browser({ db: P.db, key: P.key })).copy, { name: "Laptop", now });
  ok(no && !yes && !r.some(Boolean) && names(Z) === "y.md", "3,300 tabs cleared it, none having heard of another: a visit says why it isn't kept, and after one more clear they are again", [no, yes, r, names(Z)]);
  X.stop(); Z.stop(); P.copy.stop();
}
// ---- many tabs that never heard of each other
for (const many of [201, 1500]) {
  const P = await browser(), item = (j) => ({ kind: "gone", to: "*", at: now() - 1000 - j, n: j + 1, by: j.toString(16).padStart(8, "0") });
  for (let i = 0; i * 300 < many; i++) await P.copy.make("seen", `sn-${"a".repeat(16)}-2026w${10 + i}-1`, { device: { id: "a".repeat(16), name: "Old" }, items: Array.from({ length: Math.min(300, many - i * 300) }, (_, j) => item(i * 300 + j)) }, "person");
  const X = openHistory(P.copy, { name: "Laptop", now }); X.saw(thing("x.md")); const r1 = await X.flush(), at1 = names(X), Q = await browser({ db: P.db, key: P.key }), Y = openHistory(Q.copy, { name: "Laptop", now });
  const one = X.remove("lite:~/y.md"); X.saw(thing("x.md")); const no = [await one, await Y.clear(), await X.flush(), await Y.flush()];
  const R = await browser({ db: P.db, key: P.key }), Z = openHistory(R.copy, { name: "Laptop", now }); await Z.flush(); const left = names(Z), notes = recs(R).flatMap((k) => k.rec.data.items).length; Z.saw(thing("z.md")); await Z.flush();
  ok(!r1 && at1 === "x.md" && !no.some(Boolean) && !left && notes <= 2 && names(Z) === "z.md", `cleared in ${many} tabs that didn't know of each other: the same, and the next clear stands for all of them`, [r1, at1, no, left, notes, names(Z)]);
  for (const h of [X, Y, Z]) h.stop(); for (const b of [P, Q, R]) b.copy.stop();
}
done();
