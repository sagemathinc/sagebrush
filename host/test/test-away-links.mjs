// Whether other folders need one that's to be put away (host/src/drive/away-links.ts), by the real walk (room-walk.ts) over folders made here: a link from a
// neighbour, from in it, by another link, from a folder that's closed with it; a walk that tells nothing; and the look at a borrower once more.
//   bun host/test/test-away-links.mjs
// ci: checks.1 order=65 runner=bun
import "../../web/own-home.mjs";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { roomWalk } from "../src/drive/room-walk.ts";
import { borrowersFirst, borrows, neededBy, walking, WALK_GOOD_MS } from "../src/drive/away-links.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("away-links");
const home = realpathSync(tempHome()), J = JSON.stringify, why2 = (x) => (x.known ? "known" : x.why), T = 1_000_000_000;
const put = (p) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, "x"); return p; };
const link = (to, p) => { mkdirSync(dirname(p), { recursive: true }); symlinkSync(to, p); return p; };
const walk = (root, o = {}, drop = () => false) => { const job = { roots: [root], skip: [], depth: 4, least: 0, again: ["node_modules"], ...o }, w = walking(job, T); roomWalk(job, (l) => { if (!drop(l)) w.line(l); }); return w; };
const near = (from, folder, signal) => borrows({ from }, folder, signal), by = (w, p, o = {}) => neededBy(w, p, { now: T + 1000, ...o });

{ const r = join(home, "a"), P = join(r, "P"), Q = join(r, "Q"), at = (...p) => join(r, ...p);
  put(at("P/lib/x")); put(at("P2/y")); put(at("Q/z"));
  link(at("P/lib"), at("P/own")); link("../P2/y", at("P/out"));
  let w = walk(r);
  ok(J(by(w, P)) === J({ known: true, needed: [], lent: [], other: 0, unread: [], unreadMore: 0, apart: 0, hidden: [], dark: [], skipped: 0 }), "its own links, and those that lead out of it, need nothing of it", by(w, P));
  ok(by(w, at("P2")).needed.length === 1, "the one that they lead into is needed", by(w, at("P2")));
  link("../../../P/lib/x", at("Q/deep/in/it")); link(at("P2"), at("Q/two"));
  w = walk(r);
  const p = by(w, P);
  ok(p.needed.length === 1 && p.needed[0].from.startsWith(Q) && p.needed[0].n === 1, "a neighbour's link into it", p);
  ok(by(w, at("P2")).needed.every((x) => !x.from.startsWith(at("P2"))) && by(w, Q).needed.length === 0, "a name that begins with its name is another folder", by(w, at("P2")));
  ok(J(by(w, P, { gone: [Q] }).needed) === "[]" && J(by(w, P, { gone: [Q] }).lent) === J([Q]), "a borrower that's away already needs nothing now, and is named: they're opened together", by(w, P, { gone: [Q] }));
  ok(J(borrowersFirst(w, [at("P2"), P, Q])) === J([Q, P, at("P2")]), "borrowers go first", borrowersFirst(w, [at("P2"), P, Q]));
  link("../Q", at("P/back"));
  ok(J(borrowersFirst(walk(r), [P, Q, at("P2")]).sort()) === J([P, at("P2"), Q].sort()), "two that need each other: none is lost, and it ends");
  symlinkSync(P, at("name")); w = walk(r);
  ok(by(w, at("name")).known && J(by(w, at("name"))) === J(by(w, P)), "asked for by another name: the same folder", by(w, at("name")));
  // ---- what tells nothing
  const why = (x) => (x.known ? "known" : x.why);
  ok(why(by(null, P)) === "none" && why(by(walk(r, {}, (l) => l.t === "end"), P)) === "broken", "no walk, or one without its end");
  const cut = walk(r, {}, (l) => l.t === "end"); cut.line({ t: "end", whole: false, why: "x" }); ok(why(by(cut, P)) === "broken", "one that says it isn't whole");
  cut.line({ t: "end", whole: true, intoCut: true }); ok(why(by(cut, P)) === "cut", "one with more links than it kept");
  ok(why(by(w, P, { now: T + WALK_GOOD_MS + 1 })) === "old" && why(by(w, P, { now: T + WALK_GOOD_MS })) === "known" && why(by(w, P, { now: T - 1 })) === "old", "good for an hour from its start; a clock that was put back tells nothing");
  put(at("n/node_modules/m/f")); put(at("1/2/3/4/5/f")); w = walk(r);
  ok(why(by(w, at("1/2/3/4/5"))) === "deep" && why(by(w, at("1/2/3/4"))) === "known", "deeper than its lines go");
  ok(why(by(w, at("n/node_modules/m"))) === "deep" && why(by(w, at("n/node_modules"))) === "deep" && why(by(w, at("n"))) === "known", "in one that can be made again, or that itself: it has no line, so not known");
  ok(why(by(walk(Q), P)) === "deep", "outside what was walked"); ok(why(by(w, at("nothing"))) === "none", "a folder that isn't there");
  ok(why(by(walk(r, { least: 1e12 }), P)) === "deep", "without a line of its own: not known");
  const o = walk(r); o.line({ t: "folder", path: P, files: 1, size: 1, frees: 1, changed: 1, again: [], other: 2, unread: 0 }); ok(by(o, P).other === 2, "another disk begins in it");
  o.line({ t: "folder", path: r, files: 1, size: 1, frees: 1, changed: 1, again: [], other: 2, unread: 0 }); ok(by(o, P).known && by(o, P).apart === 0, "…and none outside it: known", by(o, P));
  { const h = walk(r); for (const p of [at("disk"), join(P, "disk")]) h.line({ t: "hidden", path: p, disk: true }); ok(J(by(h, P).hidden) === J([{ path: at("disk"), disk: true }]), "other disks outside it are named, one in it isn't among them", by(h, P).hidden); }
  const f = walk(r); f.line({ t: "folder", path: r, files: 1, size: 1, frees: 1, changed: 1, again: [], other: 1, unread: 0 }); ok(why(by(f, P)) === "unseen" && by(f, P).apart === 1, "another disk begins outside it: what's there wasn't looked at, so it isn't known", by(f, P)); ok(by(f, P, { asked: true }).known && by(f, P, { asked: true }).apart === 1, "…a person who's asked is told so, and may say yes"); }

{ const r = join(home, "n"), at = (...p) => join(r, ...p), D = at("a/b/c/d"); put(at("a/b/c/d/x")); link(D, at("p/link"));
  ok([[at("a/b"), r], [r, at("a/b")], [r, at("a/b"), r]].every((roots) => { const x = by(walk(r, { roots, depth: 2 }), D); return !x.known && x.why === "deep"; }), "roots that lie in each other, in any order: depth counts from the outer one");
  ok([[at("a/b"), r], [r, at("a/b")]].every((roots) => by(walk(r, { roots }), D).needed.length === 1), "…and a link is seen"); }

{ const r = join(home, "up"), at = (...p) => join(r, ...p); put(at("data/set1/x")); put(at("data/set2/x")); put(at("proj/a")); put(at("proj2/a")); link("../data", at("proj/data")); link("../data/set2", at("proj2/set2"));
  const w = walk(r), one = by(w, at("data/set1")); ok(one.needed.length === 1 && one.needed[0].above && one.needed[0].from.startsWith(at("proj")), "a link to the folder that it's in: it may be needed by that", one);
  ok(by(w, at("data/set2")).needed.length === 2 && by(w, at("proj")).needed.length === 0 && J(borrowersFirst(w, [at("data/set1"), at("proj")])) === J([at("proj"), at("data/set1")]), "…beside one right into it; and that borrower goes first", by(w, at("data/set2")));
  ok(await near(at("proj"), at("data/set1")) && await near(at("proj2"), at("data/set2")) && !(await near(at("proj2"), at("data/set1"))), "…also when it's looked at once more");
  symlinkSync(r, join(home, "alias")); const by2 = (...p) => join(home, "alias", ...p); ok(await near(at("proj2"), by2("data/set2")) && await near(by2("proj2"), at("data/set2")) && !(await near(by2("proj2"), by2("data/set1"))), "…by a path that goes through a link");
  ok(await near(at("proj2"), at("data/none")), "a folder that isn't there: not a no"); }

{ const r = join(home, "u"), P = join(r, "P"), shut = join(r, "s/shut"); put(join(P, "f")); put(join(shut, "f")); put(join(P, "in/f"));
  chmodSync(shut, 0); chmodSync(join(P, "in"), 0);
  const u = walk(r), x = by(u, P), y = by(u, P, { asked: true }); chmodSync(shut, 0o700); chmodSync(join(P, "in"), 0o700);
  ok(process.getuid() === 0 || (!x.known && x.why === "unseen" && x.unread.length === 1 && x.unread[0].path === shut && x.unread[0].n === 1), "a place that can't be read is named once, by the lowest folder, one in it isn't among them, and whether it's needed isn't known", x); ok(process.getuid() === 0 || J(x.hidden) === J([{ path: shut }]), "…also among the names of what the walk couldn't see", x.hidden); ok(process.getuid() === 0 || (y.known && y.unread[0].path === shut), "…a person who's asked is told that place by name, and may say yes", y); }

{ const r = join(home, "b"), P = join(r, "P"), Q = join(r, "Q"); put(join(P, "x")); put(join(Q, "f")); link(join(P, "x"), join(P, "own"));
  ok(!(await near(Q, P)) && !(await near(join(r, "none"), P)) && !(await near(join(Q, "f"), P)), "looked at once more: no link, nothing there, a file");
  const l = link("../../P/x", join(Q, "a/l")); ok(await near(Q, P) && await near(l, P), "a link in it, or itself one");
  ok(await near(r, P), "a folder around it, by a link beside it"); rmSync(l); ok(!(await near(Q, P)) && !(await near(r, P)), "removed since: it needs nothing, and what's in the folder itself isn't asked");
  const way = link(P, join(r, "way")); link("../way/x", join(Q, "by")); ok(await near(Q, P), "by another link"); rmSync(join(Q, "by"));
  link("../P/lost", join(Q, "lost")); ok(await near(Q, P), "one to a name in it that isn't there: it stays"); rmSync(join(Q, "lost")); rmSync(way);
  link("loop", join(Q, "loop")); link("nowhere", join(Q, "dead")); ok(!(await near(Q, P)), "links that lead nowhere");
  mkdirSync(join(Q, "no")); chmodSync(join(Q, "no"), 0); ok(process.getuid() === 0 || await near(Q, P), "what can't be looked at: it may"); chmodSync(join(Q, "no"), 0o700);
  const c = new AbortController(); for (let i = 0; i < 250; i++) mkdirSync(join(Q, "many", String(i)), { recursive: true }); c.abort(); ok(await near(Q, P, c.signal).then(() => false, () => true), "stopped"); }
{ // ---- git: worktrees, a store kept apart, and one that lends its objects
  const r = join(home, "g"), at = (...p) => join(r, ...p), git = (d, ...a) => execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@example.com", ...a], { cwd: d, stdio: "pipe" }); mkdirSync(at("main"), { recursive: true });
  git(r, "init", "-q", "main"); put(at("main/a")); git(at("main"), "add", "a"); git(at("main"), "commit", "-qm", "a"); git(at("main"), "worktree", "add", "-q", at("tree")); git(at("main"), "worktree", "add", "-q", at("main/inner")); git(r, "clone", "-q", "--shared", "main", "lent"); git(r, "init", "-q", "--separate-git-dir", at("s.git"), "apart"); git(r, "clone", "-q", "main", "whole");
  const w = walk(r), who = (x) => x.needed.filter((n) => n.git).map((n) => n.from.slice(r.length + 1)).sort().join();
  ok(by(w, at("main")).known && who(by(w, at("main"))) === "lent,tree" && by(w, at("main")).needed.length === 2 && by(w, at("main")).needed.every((x) => x.n === 1), "a repository: its worktree elsewhere and a clone that borrows its objects need it, each once; its worktree in itself and a whole clone don't", by(w, at("main")));
  ok(who(by(w, at("s.git"))) === "apart" && ["tree", "lent", "apart", "whole"].every((n) => by(w, at(n)).needed.length === 0), "a store kept apart is needed by its folder; and those that need others are needed by nobody", by(w, at("s.git")));
  ok(J(borrowersFirst(w, [at("main"), at("tree"), at("lent")]).at(-1)) === J(at("main")) && J(by(w, at("main"), { gone: [at("tree"), at("lent")] }).lent) === J([at("lent"), at("tree")]), "they go first, and are opened with it");
  ok(await borrows(by(w, at("main")).needed[0], at("main")), "looked at once more, what git needs counts still");
  put(at("main/docs/x")); { const v = walk(r); ok(by(v, at("main/docs")).needed.length === 0 && J(borrowersFirst(v, [at("main/docs"), at("tree")])) === J([at("main/docs"), at("tree")]), "a folder in a repository isn't what its worktrees need", by(v, at("main/docs"))); }
  git(at("main"), "worktree", "add", "-q", at("far")); git(at("main"), "worktree", "lock", at("far")); rmSync(at("far"), { recursive: true }); ok(who(by(walk(r), at("main"))) === "far,lent,tree", "a locked worktree that isn't there (its disk may be away) needs it still", by(walk(r), at("main")));
  const d = walk(r); d.line({ t: "tree", repo: at("main") }); ok(why2(by(d, at("main"))) === "unseen" && why2(by(d, at("main"), { asked: true })) === "unseen" && by(d, at("main")).dark[0] === at("main") && by(d, at("whole")).known, "its list of worktrees can't be read: not known, for that one alone, also where a person is asked", by(d, at("main"))); }

{ const r = join(home, "k"), at = (...p) => join(r, ...p); put(at("P/x")); put(at("s/x")); put(at("P/in/x")); const w = walk(r, { skip: [at("s"), at("P/in")] }); ok(by(w, at("P")).known && by(w, at("P")).skipped === 1, "a place that the walk was told to skip is counted, to be said", by(w, at("P")));
  const o = walk(r); o.line({ t: "folder", path: at("P"), odd: true, files: 1, size: 1, frees: 1, changed: 1, touched: 1, again: [], other: 3, unread: 0 }); ok(by(o, at("P")).other === 0, "a folder whose name isn't text doesn't speak for another"); }
done();
