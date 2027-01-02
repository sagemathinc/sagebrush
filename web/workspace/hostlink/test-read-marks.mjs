// ci: web-hosts.1 order=71 runner=bun
// What is read, starred, pinned and archived in a chat, from several browsers at once (read-marks.ts): joined in any order it
// comes to the same, nothing marked is lost to another browser's writing, and it stays within a record's room.
//   bun web/workspace/hostlink/test-read-marks.mjs
import { artKey, BYTES, join, LISTS, mark, marksOk, none, ROOM, top } from "./read-marks.ts";

let fails = 0, n = 0;
const ok = (c, what, seen) => { n++; if (!c) { fails++; console.log(`FAIL ${what}`, seen === undefined ? "" : JSON.stringify(seen).slice(0, 600)); } };
const J = JSON.stringify, same = (a, b) => J(a) === J(b), of = (m, k, id) => m[k].find((x) => x[0] === id)?.[2];

// ---- two browsers at once
{
  const start = mark({ ...none(), w: 10 }, "stars", "t:a", 1);
  const A = mark(start, "stars", "t:b", 1), B = mark(start, "read", "t:a", -1), both = join(A, B);
  ok(of(both, "stars", "t:a") === 1 && of(both, "stars", "t:b") === 1 && of(both, "read", "t:a") === -1 && both.w === 10, "a star set here and an entry marked unread there: both stay", both);
  ok(of(join(mark(start, "read", "t:z", 30), mark(start, "read", "t:z", -1)), "read", "t:z") === -1, "read here and marked unread there at once: unread");
  ok(of(join(mark(B, "read", "t:a", 12), B), "read", "t:a") === 12, "…and read by one that knew it was marked: read");
  const f = artKey("report.pdf"), put = mark(start, "put", f, 12);
  ok(of(join(mark(put, "put", f, -1), put), "put", f) === -1 && of(join(mark(start, "put", f, 12), mark(start, "put", f, -1)), "put", f) === -1, "a file brought back stays; archived and brought back at once: it's there");
  ok(of(join(mark(start, "pins", f, 1), put), "pins", f) === 1, "pinned here, archived there: both are known");
}
// ---- its form
{
  const m = mark(mark(none(), "stars", "u:m-1", 1), "pins", artKey("a"), 1);
  ok(marksOk(none()) && marksOk(m) && marksOk(JSON.parse(J(m))), "what it makes has its form", m);
  const bad = { "a field more": { ...m, x: 1 }, "none": null, "a list": [], "w below 0": { ...m, w: -1 }, "a title for an id": { ...m, stars: [["my secret plan", 1, 1]] }, "a file's name": { ...m, pins: [["report.pdf", 1, 1]] },
    "a star of 2": { ...m, stars: [["t:a", 1, 2]] }, "a number of 0": { ...m, stars: [["t:a", 0, 1]] }, "twice": { ...m, stars: [["t:a", 1, 1], ["t:a", 2, 1]] }, "not in order": { ...m, stars: [["t:b", 1, 1], ["t:a", 2, 1]] }, "too many": { ...m, pins: Array.from({ length: 1 + ROOM.pins / 53 }, (_, i) => [`f${String(i).padStart(24, "0")}`, 1, 1]) }, "a fraction": { ...m, w: 1.5 } };
  for (const [what, x] of Object.entries(bad)) ok(!marksOk(x), `refused: ${what}`);
  ok(/^f[0-9a-f]{24}$/.test(artKey("a")) && artKey("a") !== artKey("b"), "a file goes by a hash");
}
// ---- at random: any order, any number of times; within its room
{
  let seed = 20261230; const rnd = (k) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) % k;
  const some = (k, ids) => { let m = { ...none(), w: rnd(40) }; for (let i = 0; i < k; i++) { const l = LISTS[rnd(4)], id = l === "read" || l === "stars" ? `t:${rnd(ids)}` : artKey(String(rnd(ids))); m = rnd(12) ? mark(m, l, id, l === "read" || l === "put" ? rnd(50) - 1 : rnd(2)) : join(m, { ...none(), w: rnd(60) }); } return m; };
  let bad = null;
  for (let i = 0; i < 3000 && !bad; i++) {
    const a = some(rnd(8), 5), b = some(rnd(8), 5), c = some(rnd(8), 5), abc = join(join(a, b), c);
    if (!same(join(a, b), join(b, a)) || !same(abc, join(a, join(b, c))) || !same(abc, join(join(c, a), b)) || !same(join(a, a), a) || !same(join(abc, b), abc) || !marksOk(abc)) bad = { a, b, c };
  }
  ok(!bad, "joined in any order, again and again: the same", bad);
  // (at the limits: big ones, made apart, with the same entries and files in several, joined in every order)
  let over = null; const large = (salt) => { const m = none(); for (const l of LISTS) { const by = new Map(), e = l === "read" || l === "stars"; for (let i = 0, most = 60 + rnd(900); i < most; i++) { const id = e ? `t:${"y".repeat(rnd(3) * 25)}${rnd(400)}` : artKey(String(rnd(500))); by.set(id, [id, 1 + rnd(salt), l === "read" || l === "put" ? (rnd(4) ? rnd(2) ? 99_999_999_999 : rnd(9) : -1) : rnd(2)]); } m[l] = [...by.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)); } return join(m, m); };
  let cut = 0;
  for (let i = 0; i < 400 && !over; i++) {
    const [a, b, c, d] = [2, 3, 9, 1 + rnd(500)].map(large), all = [join(join(join(a, b), c), d), join(a, join(b, join(c, d))), join(join(a, c), join(b, d)), join(join(join(d, c), b), a), join(join(d, a), join(c, b))];
    if (new Set([a, b, c, d].flatMap((m) => m.put.map((x) => x[0]))).size > all[0].put.length) cut++;
    if (all.some((x) => !same(x, all[0]) || !marksOk(x)) || [a, b, c, d].some((x) => !same(join(all[0], x), all[0]))) over = { a, b, c, d };
  }
  ok(!over && cut > 300, "…also where there's too much for the lists: the same are left out, in any order", [cut, over]);
  // (300 stars and 275 archived; the same entries read, by one up to a late event, by another at once marked unread, later)
  { const ids = Array.from({ length: 300 }, (_, i) => `t:${String(i).padStart(24, "0")}`), of1 = (k, l) => join({ ...none(), [k]: l }, none());
    const A = join(of1("stars", ids.map((x) => [x, 1, 1])), of1("put", ids.slice(0, 275).map((x) => [artKey(x), 1, 5]).sort((a, b) => (a[0] < b[0] ? -1 : 1)))), B = of1("read", ids.map((x) => [x, 2, 100_000])), C = of1("read", ids.map((x) => [x, 3, -1]));
    ok(same(join(join(A, B), C), join(A, join(B, C))) && join(join(A, B), C).put.length === 275, "…what is read takes no room from what is archived"); }
  let big = none(); const long = "x".repeat(70);
  for (let i = 0; i < 700; i++) { big = mark(big, "read", `t:${long}${i}`, i); if (i % 2) big = mark(big, "stars", `t:${long}${i}`, 1); }
  ok(marksOk(big) && J(big).length <= BYTES && of(big, "read", `t:${long}699`) === 699 && of(big, "stars", `t:${long}699`) === 1 && of(big, "read", `t:${long}0`) === undefined, "too much: the oldest go, the newest stay", [J(big).length, LISTS.map((k) => big[k].length)]);
  ok(same(join(big, big), big) && top(big) === 1050, "…and joined with itself nothing more goes", top(big));
}
// ---- a chat's marks in the browser go with its host, and all at a sign-out
{
  const store = () => Object.defineProperties({}, { getItem: { value(k) { return Object.hasOwn(this, k) ? this[k] : null; } }, setItem: { value(k, v) { this[k] = String(v); } }, removeItem: { value(k) { delete this[k]; } } });
  globalThis.localStorage = store(); globalThis.sessionStorage = store();
  const { ART_MARKS, forgetKept, HOST_CHAT_LISTS } = await import("./sign-out.ts"), its = () => Object.keys(localStorage).filter((k) => k.startsWith(ART_MARKS)).map((k) => k.slice(ART_MARKS.length)).join();
  localStorage.setItem(HOST_CHAT_LISTS, J({ h1: [{ id: "chat1" }], h2: [{ id: "chat2" }] }));
  for (const c of ["chat1", "chat2", "own"]) localStorage.setItem(ART_MARKS + c, J(none()));
  const { moveOpened } = await import("../../agents/page/art-times.ts");
  localStorage.setItem(ART_MARKS + "new1", J(mark(none(), "pins", artKey("a"), 1))); moveOpened("new1", "named"); const moved = localStorage.getItem(ART_MARKS + "named"); moveOpened("named");
  ok(moved?.includes(artKey("a")) && its() === "chat1,chat2,own", "a chat that gets another id keeps them; one that's deleted doesn't", [moved, its()]);
  forgetKept("h1"); const one = its(); forgetKept();
  ok(one === "chat2,own" && its() === "", "a host forgotten: its chats' marks go, no other's; a sign-out: all", [one, its()]);
}
console.log(fails ? `read-marks: ${fails} of ${n} FAILED` : `read-marks: all ${n} passed`);
process.exit(fails ? 1 : 0);
