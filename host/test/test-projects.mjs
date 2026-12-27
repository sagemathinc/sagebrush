// The person's projects (docs/global.md): a tag with a permanent id, whose name is a record a browser of theirs signed;
// what the page makes of it; how its name is read and written for agents; and what they're told of its coordinator.
//   bun host/test/test-projects.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { browser } from "../../web/agents/test-global-kit.mjs";
import { openProjects } from "../../web/agents/global/projects.ts";
import { openCoordination } from "../src/global/coordinator.ts";
import { wordRoom } from "../src/global/hostword.ts";
import { homeOf, NAME_MAX, openNaming, projectId, projectName, projectsOf, sameName } from "../src/global/projects.ts";
import { afterOf, check as checked, Gone, goesNow, PROJECT_ID, wordsIn, WORDS_MAX } from "../src/global/records.ts";
import { TAG_RE } from "../src/messages/messages.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("projects");
const SB = "pj-" + "a".repeat(16), CC = "pj-" + "c".repeat(16), KEY = "B" + "A".repeat(86), SIG = "A".repeat(86);

// ================= the record
{
  const rec = (data, more = {}) => ({ v: 2, kind: "project", of: SB, after: [], n: 1, by: { key: KEY }, data, sig: SIG, ...more }), fits = (...a) => checked(rec(...a)).ok;
  ok(fits({ name: "Sagebrush" }) && fits({ name: "Числа 🧮 — 数论" }) && fits({ name: "a", gone: true }), "a project: its id and its name");
  ok(!checked({ ...rec({ name: "Sagebrush" }), by: { host: "abcdefghij", name: "lite", conversation: "x" }, sig: undefined }).ok && !checked({ ...rec({ name: "Sagebrush" }), by: { host: "abcdefghij", name: "lite", says: "person" }, sig: undefined }).ok, "only one a browser signed: a host, or an agent, names none");
  ok(!fits({}) && !fits({ name: "" }) && !fits({ name: 7 }) && !fits({ name: "a\nb" }) && !fits({ name: "x".repeat(61) }) && !fits({ name: "a", gone: 1 }) && !fits({ name: "Sage\u202Ehsurb" }) && !fits({ name: "Sage\u200Bbrush" }) && !fits({ name: "Sagebrush" }, { of: "sagebrush" }), "its name is one line of at most 60 characters, all to be seen; its id is one a page makes");
  ok(fits({ name: "Sagebrush", drive: { key: "abc" }, home: "~/sagebrush" }) && !fits({ name: "Sagebrush", drive: "x".repeat(4096) }), "a field from a later version: taken as it is, up to 4 KB in all");
  const some = Array.from({ length: 50 }, () => projectId(webcrypto.getRandomValues(new Uint8Array(10))));
  ok(new Set(some).size === 50 && [...some, projectId(new Uint8Array(10)), projectId(new Uint8Array(10).fill(255))].every((x) => PROJECT_ID.test(x) && TAG_RE.test(x)), "an id: 80 random bits, and a tag like any other");
  ok(projectName("  Sage\u200B \n brush ") === "Sage brush" && projectName("x".repeat(70)).length === NAME_MAX && projectName(`${"x".repeat(59)}🧮`).length === 59 && projectName("\u200B") === "" && sameName("Sagebrush", "sageBRUSH"), "a name as it's typed, made one that may be");
}
// ================= which version counts
{
  const kept = (id, name, after = [], more = {}) => ({ id, person: true, rec: { v: 2, kind: "project", of: SB, after, n: after.length + 1, by: { key: KEY }, data: { name }, sig: SIG }, ...more }), now = (l) => projectsOf(l).get(SB)?.name;
  const a = kept("a1", "Sage"), b = kept("b1", "Sagebrush", ["a1"]), c = kept("c1", "Brush", ["a1"]);
  ok(now([b, a]) === "Sagebrush", "renamed: the version after the other, whatever came first");
  ok(now([a, b, c]) === now([c, b, a]) && now([a, b, c]) !== "Sage", "renamed in two browsers at once: every copy takes the same one");
  ok(now([a, { ...b, person: false }]) === "Sage" && projectsOf([{ ...a, person: false }]).size === 0, "a version by a browser that isn't known for the person's changes nothing");
  const old = new Map([[SB, [a, b].map((k) => ({ ...k, since: 1 }))]]);
  ok(goesNow(old, new Gone(), () => 400 * 86_400_000, () => true).length === 0, "a name nobody has changed for a year is kept");
}
// ================= what agents read and write of it
{
  const names = new Map([[SB, { id: SB, name: "Sagebrush" }], [CC, { id: CC, name: 'Co "Calc"' }]]), N = openNaming({ names: () => names, tags: (c) => (c === "both" ? [CC, "old", SB] : c === "one" ? [SB] : ["old"]) }), sc = (chat, x) => { const r = N.scope(chat, x); return r.scope ?? r.why; };
  ok(N.told(`(group ${SB}, open) group:${CC} tags: ${SB}, old`) === '(project "Sagebrush", open) project "Co \\"Calc\\"" tags: project "Sagebrush", old', "ids are told as names, quoted", N.told(`(group ${SB}, open) group:${CC} tags: ${SB}, old`));
  ok(N.told(`pj-${"q".repeat(16)} x${SB} ${SB}2`) === `pj-${"q".repeat(16)} x${SB} ${SB}2`, "…an id that names none here stays as it is, and so does a word that only has one in it");
  ok(sc("one", "project") === `group:${SB}` && sc("both", "project") === `group:${CC}` && homeOf(["old", CC, SB]) === CC, "project: the one it's in is the first of its tags that's a project");
  ok(sc("both", "project:sagebrush") === `group:${SB}` && sc("both", 'project: "Co "Calc""') === `group:${CC}` && sc("both", `project:${SB}`) === `group:${SB}`, "project:<name>, of its own");
  ok(/in no project "Co/.test(sc("one", 'project:Co "Calc"')) && !sc("one", "project:CoCalc").includes(CC) && /in no project/.test(sc("none", "project")), "…never one it isn't in, and it's told only its own", sc("one", "project:CoCalc"));
  ok(sc("one", "host") === "host" && sc("one", "group:old") === "group:old", "the other scopes as before");
  names.set(CC, { id: CC, name: "Sagebrush" });
  ok(/two of your projects/.test(sc("both", "project:Sagebrush")), "two of one name: it says which ids they have");
}
// ================= in the page: made, renamed, removed
{
  const A = await browser(), B = await browser(), give = async (X, Y) => { const l = [...X.copy.all()]; await Y.copy.add(l.map((k) => k.rec), "hostA", l.map((k) => X.copy.age(k))); };
  await A.copy.vouch(B.key.key, true); await B.copy.vouch(A.key.key, true);
  const P = openProjects(A.copy), Q = openProjects(B.copy), { id } = await P.create("  Sage\u200B brush ");
  await give(A, B); await give(B, A);
  ok(PROJECT_ID.test(id) && P.all().get(id)?.name === "Sage brush" && Q.all().get(id)?.name === "Sage brush", "made in one browser, it's in the other", [...Q.all()]);
  ok(/already/.test((await Q.create("SAGE brush")).why) && /name/.test((await Q.create(" \u200B ")).why) && Q.all().size === 1, "a name that is there, or none: said, and nothing made");
  await A.copy.make("project", id, { name: "Sage brush", later: { x: 1 } }, "person"); await give(A, B);
  await Q.coordinate(id, { host: "a".repeat(26), chat: "b".repeat(16), name: "tests" }); await Q.rename(id, "Heron"); await give(B, A);
  const last = A.copy.of(id).at(-1).rec.data;
  ok(P.all().get(id).name === "Heron" && P.all().get(id).coordinator?.name === "tests" && last.later?.x === 1, "renamed in the other: its coordinator stays, and what a later version put there", last);
  await P.remove(id); await give(A, B);
  ok(Q.all().get(id).gone === true && PROJECT_ID.test((await Q.create("Heron")).id), "removed: its name may be used again");
  ok("why" in (await P.rename(CC, "Other")), "one that isn't in this browser: said");
  A.copy.stop(); B.copy.stop();
}
// ================= its coordinator, as its agents are told of it
{
  const ME = "h".repeat(26), FAR = "f".repeat(26); let coordinator, away;
  const names = { a: "tests", b: "docs", c: "relay" }, tags = { a: [SB], b: [SB], c: [CC] };
  const C = openCoordination({ host: ME, projects: () => new Map([[SB, { id: SB, name: "Heron", coordinator }], [CC, { id: CC, name: "Relay" }]]), called: () => '"Heron"', tagsOf: (c) => tags[c], handleOf: (c) => names[c], awayNamed: () => away, begun: () => false });
  const turn = (c) => { const s = C.note(c); C.started(c, true); return s; };
  ok(!turn("a") && !turn("b") && !C.lines("a").length, "a project that never had one: nothing is said");
  coordinator = { host: ME, chat: "a", name: "tests" };
  const you = turn("a"), them = turn("b");
  ok(/chose you as the coordinator of project "Heron"/.test(you) && /no right over the others/.test(you) && /is @tests: the person chose it/.test(them) && /can't approve or decide/.test(them), "chosen: it's told, and so are the others, and that it's no right", { you, them });
  ok(!turn("a") && !turn("b") && !turn("c") && /You are the coordinator/.test(C.lines("a")[0]) && /is @tests/.test(C.lines("b")[0]) && !C.lines("c").length, "\u2026once, and to no other project's agents");
  C.note("b"); C.started("b", false); C.compacted("b");
  ok(turn("b") === them, "\u2026again once its context is new");
  names.a = "checks";
  ok(/is @checks/.test(turn("b")) && !turn("a"), "renamed: the same one, under its new name");
  tags.a = [];
  ok(/no longer in project "Heron", nor its coordinator/.test(turn("a")) && /has no coordinator now/.test(turn("b")), "moved out of the project: it's the coordinator no more, and both are told");
  tags.a = [SB]; coordinator = { host: FAR, chat: "z", name: "far" };
  ok(!turn("b") && /doesn't hear from now/.test(C.lines("b")[0]), "one on a host that isn't heard from: nothing is told as new");
  away = "far@studio";
  ok(/is @far@studio/.test(turn("b")), "\u2026and once it is, who it is");
  coordinator = null;
  ok(/has no coordinator now/.test(turn("b")) && !turn("b"), "taken away by the person: said once");
}
// ================= an agent outside: the record alone
{
  const OUT = "k".repeat(43), data = { name: "relay-tests", computer: "studio", id: "a".repeat(26), on: true, projects: [SB] }, rec = (d = {}, more = {}) => ({ v: 2, kind: "outside", of: OUT, after: [], n: 1, by: { key: KEY }, data: { ...data, ...d }, sig: SIG, ...more }), fits = (...a) => checked(JSON.parse(JSON.stringify(rec(...a)))).ok;
  ok(fits() && fits({ on: false, until: 5, replaces: "m".repeat(43), later: 1 }), "an agent outside: its name, its computer and its projects");
  ok(![[{ name: "No" }], [{ computer: "" }], [{ id: "x" }], [{ on: 1 }], [{ projects: ["old"] }], [{ projects: [SB, SB] }], [{ replaces: OUT }], [{ later: "x".repeat(4096) }], [{}, { by: { host: "hostA", name: "lite", conversation: "x" }, sig: undefined }]].some((a) => fits(...a)), "\u2026and not: without them, in what is no project, in place of itself, too large, or by an agent");
  ok(!wordsIn(rec()).includes(OUT) && wordsIn(rec()).includes("relay-tests"), "its keys aren't looked through for a password; its name is");
  ok(wordRoom(rec(), true, new Set(), []) === WORDS_MAX && wordRoom(rec({ on: false }), false, new Set([KEY]), []) === WORDS_MAX / 2 && wordRoom(rec(), false, new Set([KEY]), []) === 0, "in a full copy there's room for the person's word on it, and for a no by a browser that was theirs");
  const id = (i) => i.toString(16).padStart(40, "0"), key = (i) => `B${String(i).padStart(86, "A")}`, l = Array.from({ length: 20 }, (_, i) => ({ id: id(i), person: true, since: 1, rec: rec({ on: i > 0 }, { n: i + 1, by: { key: key(i) } }) }));
  ok(afterOf("outside", { key: KEY }, l).after.includes(id(0)), "said of it in many browsers at once: the next word names the no among them, so a yes can count again");
  const hosts = l.map((k, i) => ({ ...k, rec: { ...k.rec, kind: "host", data: { id: "a".repeat(26), name: "lite", linked: i > 0 } } }));
  ok(afterOf("host", { key: KEY }, hosts).after.includes(id(0)), "\u2026and so of a host");
}
done();
