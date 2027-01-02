// ci: checks.1 order=70 runner=bun
// The disk fills up: who is told, when, and that nobody is told again and again (host/src/drive/room-tell.ts).
//   bun host/test/test-room-tell.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { handText, againText, fullText, inTurn, little, openRoomTell, othersText, tellText } from "../src/drive/room-tell.ts";
import { lineOf } from "../src/drive/short-room.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("room-tell"), home = tempHome(), MIN = 60_000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 11, 31), total = 500e9;
/** a sample each hour, `hours` long, that ends with `free` and lost `per` each hour (or as f says) */
const fall = (hours, free, per, end = T0) => Array.from({ length: hours + 1 }, (_, i) => ({ at: end - (hours - i) * HOUR, free: free + (typeof per === "function" ? per(hours - i) : (hours - i) * per), total }));
/** …and one each minute, `per` an hour */
const fine = (mins, free, per, end = T0) => Array.from({ length: mins + 1 }, (_, i) => ({ at: end - (mins - i) * MIN, free: free + (mins - i) * per / 60, total }));
const at = (l, o) => little(l, T0, lineOf, o);
{
  ok(at(fall(24, 100e9, 2.4e9))?.left < 48 && Math.round(at(fall(24, 100e9, 2.4e9)).perHour / 1e8) === 24, "full within two days: told");
  ok(at(fall(24, 100e9, 2.4e9), { first: 24 }) === null && at(fall(24, 50e9, 2.4e9), { first: 24 })?.left < 24, "…within one, where nobody's yes is waited for");
  ok(at(fall(24, 100e9, 1e9)) === null && at(fall(24, 100e9, 0)) === null && at(fall(24, 10e9, -1e9)) === null, "slower, not at all, or it gets emptier: nobody is");
  ok(at(fall(24, 15e9, 0.1e9))?.left > 48 && at(fall(24, 15e9, 0)) === null, "little room, and it still fills: told; it doesn't: not");
  ok(at(fall(20, 100e9, 2.4e9)) === null, "less than a day known: it waits, if there's time");
  ok(at(fall(4, 60e9, 10e9))?.left === 6 && at(fall(2, 60e9, 10e9)) === null, "twelve hours or less at the speed of the last hours: told on the first day too");
  ok(little(fall(24, 10e9, 5e9, T0 - 3 * HOUR), T0, lineOf) === null && little([], T0, lineOf) === null && little(fall(24, 10e9, 5e9, T0 + HOUR), T0, lineOf)?.free !== 10e9, "nobody looked lately, or never: nothing is said; nor by a sample that's still to come");
  // 35 GB in 14 minutes, as one build here does
  const quick = at(fall(24, 100e9, 0), { fine: fine(10, 60e9, 150e9) }); ok(Math.round(quick?.perHour / 1e9) === 150 && Math.round(quick.left * 60) === 24, "a build that fills it within the hour is seen by the minutes", quick);
  const flat = (free) => fall(24, free, 0, T0 - HOUR);
  ok(at(flat(100e9), { fine: fine(9, 85e9, 100e9) }) === null && at(flat(100e9), { fine: fine(10, 85e9, 90e9) })?.left < 1 && at(flat(400e9), { fine: fine(12, 388e9, 60e9) }) === null, "less than ten minutes of it, or room for more than two hours: not yet");
  // …and is over: what the last minutes took isn't what they take
  ok(at(flat(85e9), { fine: fine(10, 60e9, 150e9) })?.left < 1 && at(flat(85e9), { fine: [...fine(10, 60e9, 150e9, T0 - 30 * MIN), ...fine(25, 60e9, 0)] }) === null, "it has ended: nobody is told of it");
}
{
  const w = (n, free, per, o = {}) => fall(n, 200e9, 0).map((s, i) => ({ ...s, files: 1e6, filesFree: free + (n - i) * per, ...o }));
  const x = at(w(24, 50e3, 2e3)); ok(x?.of === "files" && x.left === 25 && x.bytes === 200e9, "no more files can be made soon: told, though there's room", x);
  ok(at(w(24, 500e3, 2e3)) === null && at(w(24, 50e3, 0)) === null && at(w(24, 0, 0, { files: 0 })) === null && at(w(24, 15e3, 10))?.of === "files", "enough of them, none taken, a disk that doesn't count them: not; few left and still fewer: told");
  ok(at(w(24, 50e3, 2e3).map((s, i) => ({ ...s, free: 10e9 + (24 - i) * 2e9 })))?.of === "bytes", "what runs out first is told");
  const t = tellText(x, { closing: false }); ok(/can take no more files in about 25 hours at this rate: room for 50,000 more, 2,000 less each hour, though 200 GB are free/.test(t) && /node_modules/.test(t), "…in words", t);
}
ok(inTurn([{ chat: "a", last: 9 }, { chat: "b", last: 1, bytes: 5 }, { chat: "c", last: 2, leads: 2 }, { chat: "d", last: 3, leads: 7 }, { chat: "e", last: 4, bytes: 50 }]).join("") === "dceba", "the coordinator with the most agents here, then the largest folder, then who worked last");

/** a disk that ends with x.free and loses x.per an hour; step: time goes by and the disk goes on */
const place = (o = {}) => {
  const x = { t: T0, free: 30e9, per: 3e9, who: ["a", "b", "c", "d"].map((chat, i) => ({ chat, last: 9 - i })), out: [], off: false, no: false, closing: null, full: null, working: [], dir: join(home, `d${Math.random()}`), logs: [], ...o };
  mkdirSync(x.dir, { recursive: true });
  x.open = () => (x.r = openRoomTell({ dir: x.dir, samples: () => fall(24, x.free, x.per, x.t), line: lineOf, who: () => x.who, tell: (c, line, key) => { x.out.push([c, line, key]); return !x.no; }, off: () => x.off, closing: () => x.closing, full: () => x.full, working: () => x.working, log: (s) => x.logs.push(s), now: () => x.t }));
  x.names = () => x.out.map((o) => o[0]).join("");
  x.step = (ms, free = x.free) => { x.t += ms; x.free = free; x.r.look(); return x.names(); };
  x.open(); return x;
};
{
  const x = place({ off: true }); x.r.look(); ok(!x.out.length, "all is stopped, or a question waits: nobody is told"); x.off = false;
  x.r.look(); x.r.look(); ok(x.names() === "a" && /full in about 10 hours at this rate: 30 GB free, 3\.0 GB less each hour\. Only you are told, so please see to it/.test(x.out[0][1]), "one agent, once", x.out);
  ok(x.step(20 * MIN) === "a" && x.step(11 * MIN) === "ab", "no more room after half an hour: the next");
  x.open(); ok(x.step(MIN) === "ab", "a restart: nobody is told twice"); ok(x.step(HOUR) === "abc" && x.step(HOUR) === "abc" && x.step(30 * HOUR) === "abc", "three in all, and then no more", x.out.map((o) => o[2]));
  ok(new Set(x.out.map((o) => o[2])).size === 3, "each word has a key of its own");
  ok(x.step(MIN, 17e9) === "abcc" && /in about 6 hours/.test(x.out[3][1]) && /You were told of this already, and it still fills up/.test(x.out[3][1]), "six hours are left: the last one hears it again, though three were told", x.out[3]);
  ok(x.step(HOUR, 16e9) === "abcc" && x.step(HOUR, 2.9e9) === "abccc" && /in about an hour|58 minutes/.test(x.out[4][1]) && x.step(HOUR, 1e9) === "abccc", "…and once when it's one", x.out[4]);
  x.per = 0; ok(x.step(MIN, 200e9) === "abccc" && x.r.told() !== null && x.step(2 * HOUR) && x.r.told() !== null && x.step(HOUR) && x.r.told() === null, "there's room again, and it was calm for three hours: it's over");
  x.per = 3e9; ok(x.step(HOUR, 30e9) === "abccca", "…and the next time it begins anew");
}
{
  const x = place(); x.r.look(); x.t += 20 * MIN; x.r.begun("a", "looked");
  ok(x.step(20 * MIN) === "a" && x.step(11 * MIN) === "ab", "to have looked isn't to have made room: that time once more, and then the next");
  x.r.begun("b", "looked"); ok(x.step(20 * MIN) === "ab", "who looked next has that time too"); x.r.begun("b", "looked"); ok(x.step(11 * MIN) === "abc", "…but not again and again");
  const y = place(); y.r.look(); y.r.begun("a", "acts"); ok(y.step(110 * MIN) === "a" && y.step(11 * MIN) === "ab", "who asked for folders to be closed: four times as long");
  const z = place(); z.r.look(); ok(z.step(29 * MIN, 31e9) === "a" && z.step(29 * MIN) === "a" && z.step(2 * MIN) === "ab", "more room than there was: it works, and that one is left alone; then the time begins anew");
  const h = place(); h.r.look(); h.r.begun("d", "looked"); ok(h.step(MIN, 17e9) === "ad" && /Only you are told/.test(h.out[1][1]), "another took it in hand by itself: that one hears the next step", h.out);
  const g = place(); g.r.look(); g.who = g.who.slice(1); ok(g.step(MIN, 17e9) === "a" && g.step(31 * MIN) === "ab", "the one that was told is gone: the next, in its turn");
  const f = place({ free: 3e9 / 2 }); f.r.look(); ok(f.step(4 * MIN) === "a" && f.step(2 * MIN) === "ab", "half an hour is left: the next after five minutes, not thirty");
}
{
  const x = place(); x.r.look(); x.per = 0; x.step(HOUR, 200e9); x.per = 3e9; x.step(HOUR, 29e9); ok(x.names() === "ab", "room for an hour only: it isn't over, and nothing begins anew"); x.per = 0; x.step(HOUR, 200e9); x.step(2 * HOUR + 59 * MIN); ok(x.r.told() !== null, "…the calm is counted from its start"); x.step(2 * MIN); ok(x.r.told() === null, "…and then it's over");
  const y = place(); y.r.look(); y.per = 0; y.step(30 * HOUR, 15e9); y.step(4 * HOUR); ok(y.r.told() !== null, "it no longer fills, but there's still little: not over");
  const z = place({ who: [] }); z.r.look(); ok(!z.out.length && z.r.told() === null, "nobody here who may ask: nobody is told, and nothing is noted");
}
// ---- really full
{
  const x = place({ working: ["a", "b", "z"], free: 60e9, per: 0 }); x.r.look(); ok(!x.out.length, "all is well");
  x.full = { free: 2.1e9, gave: 2e9 }; x.r.full(x.full);
  ok(x.names() === "cabz" && /FULL: 2\.1 GB free\. 2\.0 GB came free just now from a reserve/.test(x.out[0][1]) && x.out[1][1] === othersText(x.full) && x.out[2][1] === x.out[1][1], "full: one that isn't in a turn is asked at once, the others at work hear to start nothing that writes", x.out);
  ok(x.step(MIN) === "cabz" && x.step(5 * MIN) === "cabzd" && /You're the one asked/.test(x.out[4][1]), "no more room after five minutes: the next is asked too"); x.r.full(x.full); ok(x.names() === "cabzd", "the reserve says it twice: told once");
  x.full = { free: 4e9, gave: 2e9 }; ok(x.step(5 * MIN) === "cabzd" && x.step(4 * MIN) === "cabzd" && x.step(2 * MIN) === "cabzda" && x.step(9 * HOUR) === "cabzda", "more room: that one is left alone; three in all, and the last is at work, as nobody else is left");
  x.full = null; x.per = 0; ok(x.step(MIN, 5.9e9) === "cabzda", "not full, but no more than the reserve could be made of: nobody hears to go on"); x.per = 3e9; ok(x.step(MIN, 30e9) === "cabzdaabz" && x.out[6][1] === againText({ free: 30e9 }) && x.step(MIN, 30e9) === "cabzdaabz", "not full any more: who was told to wait hears it, once; three were asked, that's enough", x.out.slice(6)); x.per = 0; x.step(MIN, 200e9); x.step(3 * HOUR); ok(x.r.told() === null, "room again: it's over");
  const y = place(); y.r.look(); y.r.begun("c", "looked"); y.full = { free: 1e8, gave: 0 }; y.r.full(y.full); ok(y.names() === "ac" && !/reserve/.test(y.out[1][1]), "one had it in hand: that one hears it, and no reserve is spoken of where there was none", y.out);
  // (an agent in a long command reads nothing until that ends: who isn't in a turn goes first)
  const hit = (o, before) => { const g = place({ per: 0, free: 60e9, ...o }); before?.(g); const n = g.out.length; g.full = { free: 1e8, gave: 0 }; g.r.full(g.full); g.step(6 * MIN, 1e8); return g.out.slice(n).map(([c, l]) => c + (/You're the one asked/.test(l) ? "!" : "")).join(" "); }, falls = (who) => (g) => { g.free = 30e9; g.per = 3e9; g.r.look(); if (who) g.r.begun(who, "looked"); };
  ok(hit({ working: ["a", "b", "c", "d"] }) === "a! b c d b!", "all of them in a turn: the first is asked all the same, then the second", hit({ working: ["a", "b", "c", "d"] }));
  ok(hit({ working: ["a", "c"] }) === "b! a c d!", "the first is in a turn: one that isn't; after five minutes the next that isn't", hit({ working: ["a", "c"] }));
  ok(hit({ working: ["d"] }, falls("d")) === "a! d b!" && hit({ working: ["a"] }, falls("d")) === "d! a b!", "who has it in hand is asked first, but not while it's in a turn: then it hears that another sees to it", [hit({ working: ["d"] }, falls("d")), hit({ working: ["a"] }, falls("d"))]);
  { // (one that can't begin a turn now looks free: it isn't the one to ask)
    const can = (late, o) => ({ who: ["a", "b", "c", "d"].map((chat, i) => ({ chat, last: 9 - i, leads: 9 - i, ...(late.includes(chat) ? { late: true } : {}) })), ...o });
    ok(hit(can("a")) === "b! c!" && hit(can("ab", { working: ["c"] })) === "d! c c!" && hit(can("bcd", { working: ["a"] })) === "a! b!", "one that can't begin now comes last: after one that can, and after one in a turn", [hit(can("a")), hit(can("ab", { working: ["c"] })), hit(can("bcd", { working: ["a"] }))]);
    const was = (g) => { falls("a")(g); g.who[0].late = true; }; ok(hit({ working: ["b", "c", "d"] }, was) === "b! c d c!", "who had it in hand can't begin now, and all others are in a turn: one of those", hit({ working: ["b", "c", "d"] }, was));
    ok(hit(can("abcd")) === "a! b!", "nobody can: the first is asked all the same", hit(can("abcd")));
    const e = place(can("ab")); e.r.look(); ok(e.names() === "c" && e.step(31 * MIN) === "cd" && e.step(31 * MIN) === "cda", "while it fills up: the same", e.names());
    const l = place(); l.r.look(); l.who[0].late = true; ok(l.step(MIN, 17e9) === "ab" && /Only you are told/.test(l.out[1][1]) && l.step(HOUR, 2.9e9) === "abb" && /You were told of this already/.test(l.out[2][1]), "the one that was told can't begin any more, and six hours are left: another hears it at once, and the next step too", l.out);
    const p = place(); p.r.look(); p.r.begun("a", "acts"); p.who[0].late = true; p.step(MIN, 17e9); ok(p.names() === "ab" && p.r.told().hand === undefined && p.step(29 * MIN) === "ab" && p.step(2 * MIN) === "abc", "…and the one before had asked for folders to be closed: the time it got for that isn't the other's", [p.names(), p.r.told()]);
    const k = place(); k.r.look(); k.r.begun("a", "acts"); k.who[0].late = true; k.step(MIN, 17e9); k.r.begun("b", "acts"); ok(k.r.told().hand === "b" && k.step(110 * MIN) === "ab" && k.step(11 * MIN) === "abc", "…which gets its own once it asks too", [k.names(), k.r.told()]); }
  { const g = place({ working: ["a", "z"] }); g.r.look(); g.full = { free: 1e8, gave: 1e9 }; g.r.full(g.full); const [, own, z] = [g.out[1], g.out.find(([c], i) => i && c === "a"), g.out.find(([c]) => c === "z")];
    ok(g.names() === "abaz" && own[1] === handText(g.full, { closing: false }) && /another agent was asked now too/.test(own[1]) && /go on with it/.test(own[1]) && /Remove nothing for this that isn't yours/.test(own[1]) && !/Another agent sees to it/.test(own[1]) && z[1] === othersText(g.full), "the one that had it in hand is in a turn: it hears that another was asked too, and goes on making room; any other waits", [g.names(), own, z]); }
  const q = place({ per: 0, working: ["a", "z"] }), fill = () => { q.full = { free: 1e8, gave: 0 }; q.r.full(q.full); q.step(6 * MIN, 1e8); q.step(6 * MIN); }; fill(); const q1 = q.names(); q.full = null; q.step(MIN, 200e9); const q2 = q.names(); q.step(HOUR); q.step(MIN); const k = q.out.length;
  fill(); ok(q1 === "bazcd" && q2 === "bazcdaz" && q.out[k]?.[0] === "d" && /FULL/.test(q.out[k][1]) && q.out.slice(k).some((o) => o[0] === "z" && o[1] === othersText(q.full)), "three were asked, then there was room for an hour, then it's full once more: said again, to the one asked and to who works", q.out.map((o) => o[0]));
  const again = (free, mins, gap) => { const g = place({ per: 0, free: 1e8, working: ["a", "z"] }), full = () => { g.full = { free: 1e8, gave: 0 }; g.r.full(g.full); g.step(3 * MIN, 1e8); }; full(); g.full = null; for (let i = 0; i < mins; i++) g.step(MIN, i === gap ? 3e9 : free); const n = g.out.length; full(); return g.out.slice(n).map((o) => o[0]).join(""); };
  ok(again(8e9, 12) === "baz" && again(60e9, 12) === "baz" && again(60e9, 120) === "baz", "room for no more than twelve minutes, and little of it: the next time it's full is a first time too", [again(8e9, 12), again(60e9, 12), again(60e9, 120)]);
  ok(again(8e9, 5) === "c" && again(8e9, 14, 7) === "c", "room for five minutes, or twice for seven with a break: still the same time", [again(8e9, 5), again(8e9, 14, 7)]);
  const s = place({ off: true, working: ["a"] }); s.full = { free: 1, gave: 0 }; s.r.full(s.full); s.r.look(); ok(!s.out.length, "all is stopped: nobody is told");
  const u = place({ per: 0, free: 90e9 }); u.full = { free: 90e9, gave: 0, limit: true }; u.r.full(u.full); u.full = { free: 95e9, gave: 0, limit: true }; ok(u.step(6 * MIN) === "ab" && /can't write on this computer's disk any more, though 90 GB are free: there may be a limit for this user/.test(u.out[0][1]) && !/FULL/.test(u.out[0][1]), "a limit for this user: said so, and more room on the disk isn't room for it", u.out);
  const v = fullText({ free: 1e8, gave: 0, held: true }, {}), w = fullText({ free: 1e8, gave: null }, {}); ok(/its room is still held, most likely by a snapshot/.test(v) && !/came free/.test(v) && !/reserve/.test(w), "a snapshot holds the reserve's room, or nobody knows what came free: no number is claimed", [v, w]);
  const n = place({ who: [], working: ["z"] }); n.full = { free: 1e8, gave: 0 }; n.r.full(n.full); ok(n.names() === "z" && n.r.told().full !== undefined, "nobody who may ask: those at work hear it all the same"); n.who = [{ chat: "k", last: 1 }]; ok(n.step(6 * MIN) === "zk", "…and who comes then is asked");
}
// ---- its own minutes, and what can't be written or read
{
  const x = place(); let t = T0; const r = openRoomTell({ dir: x.dir, samples: () => [], line: lineOf, who: () => x.who, tell: (c) => { x.out.push([c]); return true; }, now: () => t });
  for (const s of fine(9, 60e9, 150e9)) { t = s.at; r.look(s); } ok(!x.out.length, "nine minutes: not known yet"); t += MIN; r.look({ at: t, free: 57.5e9, total }); ok(x.names() === "a", "ten: told, by what it was handed each minute");
  const bad = place(); writeFileSync(join(bad.dir, "room-told.json"), "{ not json"); bad.open(); bad.r.look(); ok(bad.names() === "a" && bad.logs.length > 0, "a note that can't be read: said in the log, and told all the same", bad.logs);
  const full = place({ dir: join(home, "gone") }); mkdirSync(join(full.dir, "room-told.json")); full.open(); full.r.look(); full.r.look(); ok(full.names() === "a" && full.logs.length > 0, "nothing can be written any more: told all the same, and once", [full.out, full.logs]);
}
// ---- the words
{
  const x = { of: "bytes", free: 7e9, perHour: 1.5e8, left: 47 }, no = tellText(x, { closing: false }), yes = tellText(x, { closing: true });
  ok(/about 2 days at/.test(no) && /7\.0 GB free, 0\.1 GB less|0\.2 GB less/.test(no) && /about 30 minutes at/.test(tellText({ ...x, left: 0.5 }, {})) && /about an hour at/.test(tellText({ ...x, left: 0.9 }, {})) && /about 1 hour at/.test(tellText({ ...x, left: 1.2 }, {})) && /about 1 minute at/.test(tellText({ ...x, left: 0.001 }, {})), "the time in words", no);
  ok(!/folder_close|folder_open/.test(no + fullText({ free: 1e9, gave: 0 }, { closing: false }) + othersText({ free: 1e9 })) && /still wanted, in use, or can be made again, leave it, and tell the person its path and size/.test(no) && /may still be wanted, or that perhaps can't be made again just as it is, and that nobody needs now: don't remove it, folder_close/.test(yes) && /still uses it, leave it/.test(yes) && /folder_close/.test(yes) && /can be opened again/.test(yes), "no tool is named that isn't there", [no, yes]);
  ok([no, yes, tellText(x, { closing: true, again: true }), fullText({ free: 1e9, gave: 0 }, { closing: false }), fullText({ free: 1e9, gave: 0 }, { closing: true })].every((s) => s.includes("only what can be made again: environments, clones and build output. Never the person's files, and never results. Look first")), "only what can be made again is to be removed, in each that says to remove something", [no, yes]);
  ok([no, yes].every((s) => /writes? more than a few GB with the job tool, if you have it: then you hear a word like this while it runs/.test(s)) && !/job tool/.test(fullText({ free: 1, gave: 1 }, {}) + othersText({ free: 1 })), "filling: a long writer is to be a job, so that its agent can hear; full: nobody is told to start one", [no, yes]);
  // (where nothing can be closed, as on a Mac and on Windows: main.ts gives null there, test-close-asks.mjs has both over the real host)
  const m = place({ closing: null, working: ["a", "z"] }); m.r.look(); m.step(HOUR); m.full = { free: 1e8, gave: 1e9 }; m.r.full(m.full); ok(m.out.length > 2 && m.out.every(([, l]) => !/folder_(close|open)|their storage/.test(l)), "no closing on this system (a Mac, Windows): nothing that is said names it", m.out);
  ok([no, yes, fullText({ free: 1, gave: 1 }, {}), othersText({ free: 1 })].every((s) => /for this that isn't yours/.test(s) && !s.includes("undefined") && s.startsWith("[disk_room] ") && !s.includes("\n")), "nobody's folders but one's own, in each");
}
done();
