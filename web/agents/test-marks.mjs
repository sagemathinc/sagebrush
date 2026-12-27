// The person's bookmarks in the page's copy (web/agents/global/marks.ts), without a browser: one set
// and taken off, its words short and with no key in them, the newest first, the same thing from two of their browsers one
// bookmark, one put back where it was, and none that a host or a browser they don't know says is theirs.
//   bun web/agents/test-marks.mjs
// ci: checks.1 order=97 runner=bun
import { check, tempHome } from "../../host/test/kit.mjs";
import { openMarks } from "./global/marks.ts";
import { browser, clock, host, pair, settle, signer, tabsOf } from "./test-global-kit.mjs";

const { ok, done } = check("marks");
const TO = "message:aaaaaaaaaaaaaaaa/m1", thing = (o = {}) => ({ kind: "message", to: TO, title: "Partial sums", lines: "It only gets narrower.", where: "Claude · lite", ...o });
const A = await browser(), M = openMarks(A.copy, () => Date.now() + clock.ahead);

{
  ok(!M.has(TO) && M.all().length === 0, "none at first");
  const r = await M.set(thing());
  const [m] = M.all();
  ok("id" in r && M.has(TO) && m.to === TO && m.lines === "It only gets narrower." && Math.abs(m.at - Date.now()) < 5000, "one set is there, with its words and when", [r, m]);
  clock.ahead += 60_000;
  await M.set({ kind: "chat", to: "bbbbbbbbbbbbbbbb", title: "Relay tests" });
  ok(M.all().map((x) => x.kind).join() === "chat,message", "the newest first", M.all());
  await M.set(thing());
  ok(M.all().map((x) => x.kind).join() === "chat,message" && A.copy.of(M.idOf(TO)).length === 1, "set twice is set once, where it was", M.all());
}
{
  const was = M.all().find((x) => x.to === TO);
  await M.remove(TO);
  const rec = A.copy.of(M.idOf(TO))[0].rec.data;
  ok(!M.has(TO) && M.all().length === 1 && rec.gone === true && !JSON.stringify(rec).includes("narrower"), "taken off, its words go too", rec);
  clock.ahead += 60_000;
  await M.set(was);
  ok(M.all().map((x) => x.kind).join() === "chat,message" && M.has(TO), "put back, it's where it was", M.all());
  ok("id" in (await M.remove("message:never/there")) && A.copy.of(M.idOf("message:never/there")).length === 0, "taking off what isn't one writes nothing");
}
{
  const was = M.all().find((x) => x.to === TO), to = "lite:~/new.md";
  await M.set({ kind: "file", to: "lite:~/old.md", title: "old.md", lines: "one" }); const old = M.all()[0];
  clock.ahead += 60_000;
  await M.move("lite:~/old.md", { ...old, to, title: "new.md" });
  const n = M.all().find((x) => x.to === to);
  ok(!M.has("lite:~/old.md") && n.title === "new.md" && n.lines === "one" && n.at === old.at && !!was, "a file renamed: its bookmark is the new name's, as old as it was", n);
  await M.remove(to); await M.move("lite:~/old.md", { ...old, to });
  ok(!M.has(to), "one that isn't bookmarked any more is moved nowhere");
}
{
  const key = "ghp_" + "a1B2c3D4e5".repeat(4), long = `the token is ${key}\u0000 and\r\n\r\n\r\n\r\nmore ${"word ".repeat(500)}`;
  const r = await M.set(thing({ to: "message:aaaaaaaaaaaaaaaa/m2", title: `A ${key}\nB ${"t".repeat(300)}`, lines: long, where: "w".repeat(400) })), m = M.all()[0];
  ok("id" in r && !JSON.stringify(m).includes("ghp_") && m.lines.includes("[key]") && m.lines.length <= 600 && m.title.length <= 200 && !m.title.includes("\n") && m.where.length <= 300, "a key in its words is masked, and they're cut", [r, m]);
  ok(m.lines.includes("\n\nmore") && !m.lines.includes("\n\n\n"), "its lines stay lines, without the empty ones", m.lines.slice(0, 80));
  const e = await M.set(thing({ to: "message:aaaaaaaaaaaaaaaa/m3", lines: `${"x ".repeat(295)}😀😀😀😀😀😀😀😀😀😀😀` })), w = M.all()[0].lines;
  ok("id" in e && w.isWellFormed(), "cut between two characters, never in one", w.slice(-8));
  ok("why" in (await M.set(thing({ to: "x".repeat(9001) }))), "what can't be kept says why");
}
{
  const H = host(tempHome(), "one"), L = await pair(H), B = await browser(), N = openMarks(B.copy), L2 = await pair(H);
  A.carry.met(L); await settle(A, L); B.carry.met(L2); await settle(B, L2);
  ok(N.all().length === 0, "a browser that isn't known to be theirs: its bookmarks aren't shown as theirs", N.all());
  await B.copy.vouch(A.copy.key, true); await A.copy.vouch(B.copy.key, true);
  ok(N.has(TO) && N.all().length === M.all().length, "known to be: they're here", N.all().length);
  await N.remove(TO); await settle(B, L2); await settle(A, L);
  ok(!M.has(TO), "taken off in one browser, it's off in the other");
  ok(![...A.copy.all(), ...B.copy.all(), ...H.global.all()].some((k) => k.rec.of === M.idOf(TO) && JSON.stringify(k.rec.data).includes("narrower")), "…and its words are in neither, nor on the host");
  await Promise.all([M.set(thing()), N.set(thing())]);
  await settle(B, L2); await settle(A, L);
  ok(M.all().filter((x) => x.to === TO).length === 1 && N.all().filter((x) => x.to === TO).length === 1, "set in both at once, it's one");
  await M.remove(TO); await settle(A, L); await settle(B, L2);
  ok(!M.has(TO) && !N.has(TO), "…and taken off once, it's off in both");
  A.copy.stop(); B.copy.stop(); await H.stop();
}

// ---- a file renamed to where another's bookmark still is
{
  const P = await browser(), M = openMarks(P.copy);
  await M.set({ kind: "file", to: "lite:~/backups.md", title: "backups.md", lines: "the old text", where: "lite:~" });
  await M.set({ kind: "file", to: "lite:~/current.md", title: "current.md", lines: "the current text", where: "lite:~" });
  const cur = M.all().find((x) => x.title === "current.md"); await M.move(cur.to, { ...cur, to: "lite:~/backups.md", title: "backups.md" });
  const at = M.all().find((x) => x.to === "lite:~/backups.md"), old = M.all().find((x) => x.lines === "the old text");
  ok(at?.lines === "the current text" && old && old.to !== at.to && old.to.endsWith("lite:~/backups.md") && M.all().length === 2, "renamed to where a deleted file's bookmark is: each keeps its own words, and the address is the renamed one's", M.all());
  P.copy.stop();
}
// ---- taken off, put back and taken off while another browser was away: none of its words are left there
{
  const S = await signer(), db1 = (await browser()).db, P = await browser({ db: db1, key: S }), M = openMarks(P.copy), Q = await browser(), N = openMarks(Q.copy);
  await P.copy.vouch(Q.copy.key, true); await Q.copy.vouch(P.copy.key, true);
  await M.set(thing()); const give = (a, b) => b.copy.add([...a.copy.all()].map((k) => k.rec), "elsewhere");
  await give(P, Q); const m = N.all()[0]; await N.remove(TO); await N.set(m); await N.remove(TO);
  await give(Q, P); await P.copy.clear(); await give(P, Q);
  const left = [P, Q].map((b) => [...b.copy.all()].filter((k) => JSON.stringify(k.rec.data).includes("narrower")).length);
  ok(!M.has(TO) && !N.has(TO) && left.join() === "0,0" && P.copy.of(M.idOf(TO)).length === 1, "removed, undone and removed while it was away: its words are on neither", left);
  P.copy.stop(); Q.copy.stop();
}
{
  const P = await browser(), M = openMarks(P.copy), r = await M.set({ kind: "file", to: "lite:/Annual  Report.txt", title: "Annual  Report.txt" }), k = await M.set({ kind: "file", to: `lite:/ghp_${"a1B2c3D4e5".repeat(4)}.md`, title: "k" });
  ok("id" in r && M.has("lite:/Annual  Report.txt") && "why" in k, "a name with two spaces is kept; an address with a key in it isn't, and says why", [r, k]);
  P.copy.stop();
}
// ---- taken off: its address goes too
{
  const P = await browser(), M = openMarks(P.copy), to = "lite:~/a private name.md";
  await M.set({ kind: "file", to, title: "x" }); await M.remove(to);
  await M.set({ kind: "file", to, title: "x" }); await M.move(to, { ...M.all()[0], to: "lite:~/new.md" });
  ok(!M.has(to) && !JSON.stringify([...P.copy.all()]).includes("private") && P.copy.of(M.idOf(to)).length === 1, "taken off, or moved: where it was is in no record", [...P.copy.all()].map((k) => k.rec.data));
  P.copy.stop();
}
// ---- renamed to a very long address that is bookmarked
{
  const P = await browser(), M = openMarks(P.copy);
  for (const [i, end] of ["a.md", "\u{1F600}.md"].entries()) {
    const to = `lite:/${"\u{1F600}/d".repeat(1100)}`.slice(0, 4194 - end.length) + end, from = `lite:~/now${i}.md`;
    await M.set({ kind: "file", to, title: "there", lines: `the old text ${i}` }); await M.set({ kind: "file", to: from, title: "now", lines: `the new text ${i}` });
    const r = await M.move(from, { ...M.all().find((x) => x.to === from), to }), l = M.all();
    ok("id" in r && l.find((x) => x.to === to)?.lines === `the new text ${i}` && l.find((x) => x.lines === `the old text ${i}`)?.to.isWellFormed(), "renamed to an address of 4,194 characters that has a bookmark: both keep their words", [r, l.map((x) => [x.to.length, x.lines])]);
  }
  P.copy.stop();
}
// ---- one that says nothing any more is kept nowhere
{
  const T = tabsOf(), A = await T.open(), B = await T.open(), X = openMarks(A.copy), Y = openMarks(B.copy), stored = () => [...A.db.rows.values()].filter((r) => r.rec.kind === "mark").length;
  await Promise.all([X.set(thing({ lines: "words one" })), Y.set(thing({ lines: "words two" }))]); await T.heard();
  ok(A.copy.of(X.idOf(TO)).length === 1 && B.copy.of(X.idOf(TO)).length === 1 && stored() === 1 && X.all()[0].lines === Y.all()[0].lines, "bookmarked in two tabs at once: one is kept, in both and in what is stored", [A.copy.of(X.idOf(TO)).length, B.copy.of(X.idOf(TO)).length, stored()]);
  T.shut(B); T.shut(A);
  const P = await browser(), M = openMarks(P.copy), Q = await browser(), N = openMarks(Q.copy);
  await M.set(thing()); await Q.copy.vouch(P.copy.key, true); const give = (a, b) => b.copy.add([...a.copy.all()].filter((k) => k.rec.kind === "mark").map((k) => k.rec), "elsewhere");
  await give(P, Q); await N.remove(TO); await give(Q, P); const before = M.has(TO);
  await P.copy.vouch(Q.copy.key, true); const words = JSON.stringify([...P.copy.all(), ...P.db.rows.values()]).includes("narrower"), after = M.has(TO); await P.copy.vouch(Q.copy.key, false);
  ok(before && !after && !words && !M.has(TO), "taken off in a browser that is known to be theirs only later: its words go then, and don't come back", { before, after, words, back: M.has(TO) });
  P.copy.stop(); Q.copy.stop();
}
done();
