// The person's projects (docs/global.md): a tag with a permanent id, whose name is a record a browser of theirs signed;
// what the page makes of it; how its name is read and written for agents; and what they're told of its coordinator.
//   bun host/test/test-projects.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { browser, signer } from "../../web/agents/test-global-kit.mjs";
import { openProjects } from "../../web/agents/global/projects.ts";
import { openCoordination } from "../src/global/coordinator.ts";
import { openCarry } from "../src/global/carry.ts";
import { everTheirs, linkedHosts, wordRoom } from "../src/global/hostword.ts";
import { homeOf, NAME_MAX, openNaming, projectId, projectName, projectsOf, sameName } from "../src/global/projects.ts";
import { afterOf, check as checked, Gone, goesNow, PROJECT_ID, textOf, trustedKeys, wordsIn, WORDS_MAX } from "../src/global/records.ts";
import { idOf } from "../src/global/store.ts";
import { startHost } from "../src/main.ts";
import { TAG_RE } from "../src/messages/messages.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("projects");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "claude"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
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
  ok(N.told(`group:${SB}`) === 'project "Sagebrush"' && N.told(CC) === 'project "Co \\"Calc\\""' && ["old", "group:old", "host", "global"].every((x) => N.told(x) === x), "a scope or a tag is told as its project's name, quoted; any other as it is", [N.told(`group:${SB}`), N.told(CC)]);
  ok([`pj-${"q".repeat(16)}`, `x${SB}`, `${SB}2`, `check --id ${SB}`].every((x) => N.told(x) === x), "…an id that names none here stays as it is, and so does a text that has one in it");
  ok(sc("one", "project") === `group:${SB}` && sc("both", "project") === `group:${CC}` && homeOf(["old", CC, SB]) === CC, "project: the one it's in is the first of its tags that's a project");
  ok(sc("both", "project:sagebrush") === `group:${SB}` && sc("both", 'project: "Co "Calc""') === `group:${CC}` && sc("both", `project:${SB}`) === `group:${SB}`, "project:<name>, of its own");
  ok(/in no project "Co/.test(sc("one", 'project:Co "Calc"')) && !sc("one", "project:CoCalc").includes(CC) && /in no project/.test(sc("none", "project")), "…never one it isn't in, and it's told only its own", sc("one", "project:CoCalc"));
  { const was = names.get(SB); names.set(SB, { id: SB, name: 'My "File" \\ 2' }); ok(sc("one", `project:${N.called(SB)}`) === `group:${SB}` && sc("one", 'project:My "File" \\ 2') === `group:${SB}`, "a name with quotes in it, as the agent was told it", N.called(SB)); names.set(SB, was); }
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
  // (two browsers at once, neither having heard of the other)
  const p3 = (await P.create("Relay")).id, C1 = { host: "a".repeat(26), chat: "b".repeat(16), name: "tests" }, C2 = { ...C1, name: "docs" }, both2 = async () => { await give(A, B); await give(B, A); }, is = () => [P, Q].map((x) => { const p = x.all().get(p3); return `${p.name} ${p.coordinator?.name ?? "-"}${p.gone ? " gone" : ""}`; }).join();
  await both2(); await P.rename(p3, "Relay 2"); await Q.coordinate(p3, C1); await both2(); const at1 = is();
  await Q.rename(p3, "Relay"); await P.coordinate(p3, C2); await both2(); const at2 = is();
  await P.coordinate(p3, null); await Q.rename(p3, "Relay 3"); await both2(); const at3 = is(); await P.rename(p3, "Relay 4"); await both2(); const at4 = is();
  await P.rename(p3, "Relay 5"); await Q.remove(p3); await both2();
  ok(at1 === "Relay 2 tests,Relay 2 tests" && at2 === "Relay docs,Relay docs" && at3 === "Relay 3 -,Relay 3 -" && at4 === "Relay 4 -,Relay 4 -" && is() === "Relay 5 - gone,Relay 5 - gone", "renamed in one browser while its coordinator is chosen in another: both count, in both; so with the old name again, none any more, and removed", [at1, at2, at3, at4, is()]);
  await Promise.all([Q.coordinate(p3, C1), P.coordinate(p3, C2)]); await both2(); ok(P.all().get(p3).coordinator.name === Q.all().get(p3).coordinator.name, "\u2026and of two coordinators at once the same one in both", is());
  const [one, two] = [await P.create("One"), await P.create("Two")], both = await Promise.all([P.rename(one.id, "New"), P.rename(two.id, "New")]);
  ok(both.filter((r) => "why" in r).length === 1 && [...P.all().values()].filter((p) => p.name === "New").length === 1, "two renamed to one name at the same moment: one of them has it, and the other is told", both);
  A.copy.stop(); B.copy.stop();
}
// ================= its coordinator, as its agents are told of it
{
  const ME = "h".repeat(26), FAR = "f".repeat(26); let coordinator, away, gone, twice = false, again = false;
  const names = { a: "tests", b: "docs", c: "relay" }, tags = { a: [SB], b: [SB], c: [CC] };
  const C = openCoordination({ host: ME, projects: () => new Map([[SB, { id: SB, name: "Heron", coordinator, ...(gone ? { gone } : {}) }], [CC, { id: CC, name: "Relay" }]]), called: () => '"Heron"', tagsOf: (c) => tags[c], handleOf: (c) => names[c], awayNamed: () => away, twoNamed: () => twice, begun: () => again });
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
  away = { two: "far@studio" };
  { const s = turn("b"); ok(/is called @far@studio, but so is another agent/.test(s) && !/Write to it/.test(s) && /can write to neither/.test(C.lines("b").join()) && !turn("b"), "two agents there with its name: it's said that neither can be written to, and not to report to it", s); }
  coordinator = { host: ME, chat: "a", name: "tests" }; twice = true;
  ok(/is called @checks, but so is another agent/.test(turn("b")) && /chose you/.test(turn("a")), "\u2026and so here"); twice = false;
  // (replaced by one on a host that isn't heard from)
  turn("b"); away = undefined; coordinator = { host: FAR, chat: "z", name: "far" };
  { const s = turn("a"); ok(/no longer the coordinator of project "Heron"/.test(s) && /chose @far as the coordinator .* doesn't hear from now/.test(s) && !turn("a") && !turn("b"), "replaced by one on a host that isn't heard from: the one before is told that it's the coordinator no more, once", s); }
  away = "far@studio"; ok(/is @far@studio/.test(turn("a")), "\u2026and who it reports to, once that host is heard from"); away = undefined;
  C.forget("a"); again = true;
  { const s = turn("a"); ok(/chose @far as the coordinator/.test(s) && !turn("a"), "\u2026also where this host started again between the two", s); } again = false;
  tags.a = [CC, SB]; coordinator = { host: ME, chat: "a", name: "tests" };
  ok(C.leads("a").join() === SB && !C.leads("b").length && /with scope project:"Heron" are read/.test(turn("a")), "in two projects: it's told which one's notes and threads", C.lines("a"));
  tags.a = [SB];
  coordinator = null;
  ok(/has no coordinator now/.test(turn("b")) && !turn("b"), "taken away by the person: said once");
  coordinator = { host: ME, chat: "a", name: "tests" }; turn("a"); turn("b"); gone = true;
  ok(C.seen("b", SB)?.is === "none" && !/is @/.test(C.lines("b").join()) && !/You are/.test(C.lines("a").join()) && /has no coordinator now/.test(turn("b")) && /no longer the coordinator/.test(turn("a")), "the project was removed: nobody coordinates it any more, and both are told", [C.lines("a"), C.lines("b")]);
}
// ================= a host refused in one of many browsers, and that browser removed: one yes is enough
{
  const l = await Promise.all(Array.from({ length: 17 }, () => browser())), of = "a".repeat(43), P = await browser(), data = (linked) => ({ id: "a".repeat(26), name: "lite", linked });
  const said = await Promise.all(l.map((b, i) => b.copy.make("host", of, data(i > 0), "person")));
  for (const b of l) await P.copy.vouch(b.copy.key, true);
  await P.copy.add(said.map((k) => k.rec), "hostA");
  await P.copy.vouch(l[0].copy.key, false);
  const has = () => { const all = [...P.copy.all()], keys = trustedKeys([P.copy.key], all); return linkedHosts(all, { keys, left: keys, ever: everTheirs([P.copy.key], all) }).has(of); }, before = has();
  await P.copy.make("host", of, data(true), "person");
  ok(!before && has(), "a host refused in one of 17 browsers, which was removed since: the person's next yes counts", [before, has()]);
  for (const b of [P, ...l]) b.copy.stop();
}
// ================= a host refused in one of many browsers, and that browser removed: one yes is enough
{
  const l = await Promise.all(Array.from({ length: 17 }, () => browser())), of = "a".repeat(43), P = await browser(), data = (linked) => ({ id: "a".repeat(26), name: "lite", linked });
  const said = await Promise.all(l.map((b, i) => b.copy.make("host", of, data(i > 0), "person")));
  for (const b of l) await P.copy.vouch(b.copy.key, true);
  await P.copy.add(said.map((k) => k.rec), "hostA");
  await P.copy.vouch(l[0].copy.key, false);
  const has = () => { const all = [...P.copy.all()], keys = trustedKeys([P.copy.key], all); return linkedHosts(all, { keys, left: keys, ever: everTheirs([P.copy.key], all) }).has(of); }, before = has();
  await P.copy.make("host", of, data(true), "person");
  ok(!before && has(), "a host refused in one of 17 browsers, which was removed since: the person's next yes counts", [before, has()]);
  for (const b of [P, ...l]) b.copy.stop();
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
  const gone = l.map((k, i) => ({ ...k, person: i > 0 }));
  ok(afterOf("outside", { key: KEY }, gone, 20, new Set([key(0)])).after.includes(id(0)) && !afterOf("outside", { key: KEY }, gone, 20, new Set()).after.includes(id(0)), "…also where the browser that said no was removed since, but not a stranger's");
}
// ================= many browsers said no to a host at once: one yes that saw them all is enough
{
  const HK = "h".repeat(43), P = await browser(), data = (linked) => ({ id: "a".repeat(26), name: "lite", linked }), S = await Promise.all(Array.from({ length: 40 }, signer));
  for (const s of S) await P.copy.vouch(s.key, true);
  const no = async (s, more = {}) => { const r = { v: 2, kind: "host", of: HK, after: [], n: 1, by: { key: s.key }, data: data(false), ...more }; r.sig = await s.sign(textOf(r)); return r; };
  const keys = new Set([P.key.key, ...S.map((s) => s.key)]), is = () => linkedHosts(P.copy.all(), { keys, left: new Set(), ever: keys }).has(HK), say = (linked) => P.copy.turn(() => P.copy.make("host", HK, data(linked), "person"));
  await P.copy.add(await Promise.all(S.slice(0, 17).map((s) => no(s))), "hostA"); const before = is(); await say(true); const one = is();
  await P.copy.add([await no(S[17])], "hostA"); const again = is(); await say(true); const two = is(); await say(false); const off = is(); await say(true);
  ok(!before && one && !again && two && !off && is(), "17 said no at once: a yes that saw them links it, one more no parts it, and so on", { before, one, again, two, off, now: is() });
  await P.copy.add(await Promise.all(S.slice(18, 40).map((s) => no(s, { n: 5 }))), "hostA"); const many = is(); await say(true);
  ok(!many && is(), "\u2026and 22 more");
  // (all of them removed since: what they said no to still counts)
  const Q = await browser(), rev = async (mine) => { for (const s of S.slice(0, 30)) await Q.copy.vouch(s.key, mine); }, is2 = () => { const all = [...Q.copy.all()], keys = trustedKeys([Q.copy.key], all); return linkedHosts(all, { keys, left: keys, ever: everTheirs([Q.copy.key], all) }).has(HK); };
  await rev(true); await Q.copy.add(await Promise.all(S.slice(0, 30).map((s) => no(s))), "hostA"); await rev(false); const off2 = is2(); await Q.copy.make("host", HK, data(true), "person");
  ok(!off2 && is2(), "30 browsers said no, and were removed since: one yes is enough too", [off2, is2()]);
  Q.copy.stop();
  P.copy.stop();
}
// ================= what is given first, and what is looked through for a key
{
  const r = (id, kind, n, by = { key: KEY }) => ({ id, rec: { v: 2, kind, of: id, after: [], n, by, data: {} } }), given = [];
  const rows = [r("p", "project", 9), r("o", "outside", 1), r("a", "note", 99, { host: "hostA", name: "x" }), r("h", "host", 2)], copy = { digest: () => "x", get: () => undefined, add: () => ({ took: [], refused: [] }), rows: () => rows, mark: async () => {}, onChange: () => () => {} };
  const C = openCarry(copy), call = async (m, p) => { if (m === "global.give") given.push(...p.records.map((x) => x.of)); return { result: m === "global.have" ? { ids: [] } : m === "global.give" ? { took: [], refused: [] } : { digest: "y", words: [] } }; };
  await C.met({ id: "hostA", call }); C.stop();
  ok(given.join() === "h,o,p,a", "a host is given the person's words on hosts and on agents outside first", given);
  const order = { v: 2, kind: "order", of: `or-${SB}`, after: [], n: 1, by: { key: KEY }, data: { ids: ["an-agent"], was: ["one-more"], later: `ghp_${"a1B2c3D4e5".repeat(4)}` } }, w = wordsIn(order);
  ok(w.includes("ghp_") && !w.includes("an-agent") && !w.includes("one-more"), "an order's ids aren't looked through for a password; what a later version put beside them is", w);
}
// ================= the whole host
const H = startHost({ dir: join(home, "state"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
try {
  const p = H.pairingLink(), { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
  const signed = async (of, data, after = []) => { const r = { v: 2, kind: "project", of, after: after.map(idOf), n: 1 + after.length, by: { key }, data }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; };
  const give = async (...records) => (await client.call("global.give", { records })).result;
  const tool = async (chat, name, args = {}) => { const r = await H.tools.call(chat, name, args); return (r.isError ? "NO " : "") + r.text; };
  await client.call("global.hello", { key });
  const sb = await signed(SB, { name: "Sagebrush", later: { x: 1 } }), cc = await signed(CC, { name: "CoCalc" });
  await give(sb, cc);
  ok(H.global.of(SB)[0]?.rec.data.later?.x === 1 && H.global.of(SB)[0].person, "a host keeps a project's record whole, what it doesn't know included");
  const mk = async (title) => (await client.call("chat.create", { agent: "claude", title })).result.conversation.id, [a, b, c, d] = [await mk("one"), await mk("two"), await mk("three"), await mk("four")];
  const set = async (conversation, x) => (await client.call("messages.set", { conversation, ...x })), lists = () => client.notes.filter((n) => n.method === "chat.list").at(-1)?.params.chats;
  await set(a, { handle: "tests", tags: [SB] }); await set(b, { handle: "docs", tags: [SB] }); await set(c, { handle: "tests", tags: [CC] });
  ok(await until(() => lists()?.find((x) => x.id === c)?.handle === "tests", 5000) && lists().find((x) => x.id === a).tags.join() === SB && !("tags" in lists().find((x) => x.id === d)), "the list of chats says each one's name and what it's in, as soon as it changes");
  ok(/@docs \(tags: project "Sagebrush"\)/.test(await tool(a, "list_agents")), "list_agents says the project by its name", await tool(a, "list_agents"));
  const post = await tool(a, "board_post", { title: "The heron suite is red", text: "Since noon.", scope: "project" }), t = /t[0-9a-f]{10}/.exec(post)?.[0];
  ok(H.board.get(t)?.scope === `group:${SB}` && /\(project "Sagebrush", open/.test(await tool(b, "board_read")) && !(await tool(c, "board_read", { thread: t })).includes("noon"), "a thread in the project: its agents read it under the project's name, another project's don't", [post, await tool(b, "board_read")]);
  ok(/^NO .*no project "CoCalc"/.test(await tool(a, "board_post", { title: "x", text: "y", scope: "project:CoCalc" })) && (await tool(a, "board_post", { title: "x", text: "y", scope: `group:${CC}` })).startsWith("NO"), "never one it isn't in, by its name or its id");
  // (a project's name is only in what this host says itself: what somebody wrote is as they wrote it)
  { const cmd = `check --id ${SB} group:${SB}`, th = /t[0-9a-f]{10}/.exec(await tool(a, "board_post", { title: `Run ${cmd}`, text: `First: ${cmd}`, scope: "project" }))?.[0], n = /\bm[a-z0-9]+-[0-9a-f]{8}\b/.exec(await tool(a, "memory_write", { kind: "fact", description: `Walnut: ${cmd}`, body: `Then: ${cmd}`, scope: "project" }))?.[0];
    const read = await tool(b, "board_read", { thread: th }), list = await tool(b, "board_read"), one = await tool(b, "memory_read", { id: n }), found = await tool(b, "memory_search", { query: "walnut" }), given = H.chats.o.augment({ id: b, agent: "claude" }, "walnut check, please", "x");
    ok(read.includes(`Run ${cmd}`) && read.includes(`First: ${cmd}`) && /\(project "Sagebrush", open/.test(read) && list.includes(`Run ${cmd}`) && one.includes(`Walnut: ${cmd}`) && one.includes(`Then: ${cmd}`) && /\nscope: project "Sagebrush"/.test(one) && found.includes(cmd) && given.includes(cmd) && /\(project "Sagebrush", open/.test(given), "a post's and a note's own words are told as written, an id in them too; their project by its name", { read, one, found, given: given.slice(-900) }); }
  const note = await tool(a, "memory_write", { kind: "lesson", description: "Heron needs the relay", scope: "project:Sagebrush" });
  ok(/project "Sagebrush"/.test(note) && /heron/i.test(await tool(b, "memory_search", { query: "heron" })) && !/Heron/.test(await tool(c, "memory_search", { query: "heron" })), "a note in the project: found by its agents only", note);
  await give(await signed(SB, { name: "Sagebrush 2" }, [sb]));
  ok(/project "Sagebrush 2"/.test(await tool(a, "list_agents")) && /project "Sagebrush 2", open/.test(await tool(b, "board_read")) && H.board.get(t).scope === `group:${SB}`, "renamed by one record: the same threads and notes, under its new name");
  const turn = H.chats.o.augment({ id: b, agent: "claude" }, "the heron suite", "x");
  ok(turn.includes('project "Sagebrush 2"') && !turn.replace(/check --id \S+ [^"]*/g, "").includes(SB), "what a turn is given says it too, and no id", turn.slice(-600));
  ok(H.tools.names().every((n) => !/project|handle|rename|tag/.test(n)) && (await tool(a, "messages.set", { conversation: a, handle: "x" })).startsWith("NO"), "no tool puts an agent in a project, or names it");

  // ---- a handoff, and an instruction of the person's, are kept for the agent they were for
  const hand = /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(await tool(b, "memory_write", { kind: "handoff", to: "tests", description: "Rerun heron" }))[0];
  ok(H.memory.get(hand).for === a && (await tool(a, "memory_read", { id: hand })).includes("Rerun heron") && (await tool(c, "memory_read", { id: hand })).startsWith("NO"), "a handoff to @tests: the one of its writer's project, never the other of that name");
  await set(a, { handle: "checks" });
  ok((await tool(a, "memory_read", { id: hand })).includes("Rerun heron") && H.memory.forTurn(a, "x", H.memory.scopesFor([SB]), { handle: "checks" }).includes("Rerun heron"), "…its own under a new name too");
  await set(a, { handle: "tests" });
  const P = { device: "d" }, two = H.board.personPost({ title: "T", text: "Stop the heron.", to: ["tests"] }, P), one = H.board.personPost({ title: "T", text: "Stop the heron.", to: ["tests"], scope: `group:${SB}` }, P);
  ok(!two.ok && /2 agents called @tests/.test(two.why) && one.ok && one.post.for.join() === a, "the person's post to a name two agents have: in a project, never for the whole host", two);
  await set(a, { handle: "checks" });
  const its = (chat, handle, tags) => H.board.isFor(one.post, { scopes: H.board.scopesFor(tags), handle, conversation: chat });
  ok(its(a, "checks", [SB]) && !its(d, "tests", [SB]), "…it's that agent's instruction under any name, and nobody else's");
  const both = await tool(c, "memory_write", { kind: "handoff", to: "docs", description: "Not yours" });
  ok(/^NO .*share no project or tag/.test(both), "no handoff into another project", both);

  // ---- its coordinator: chosen by the person's record alone, told to its agents, and no right
  const me = H.transport.keys.id, turnOf = (chat, more = {}) => { const s = H.chats.o.augment({ id: chat, agent: "claude", ...more }, "go on", "x"); H.chats.o.onStarted({ id: chat }, true); return s; }, about = (s) => s.split("\n\n---\n").filter((x) => /coordinator/.test(x)).join("|");
  await set(a, { handle: "tests" }); turnOf(a); turnOf(b);
  let last = (await signed(SB, { name: "Sagebrush 2" }, [sb]));
  const reach = JSON.stringify([H.messages.reachable(a), H.messages.reachable(b)]), tools = JSON.stringify(H.tools.withUses());
  const choose = async (coordinator, data = {}) => { last = await signed(SB, { name: "Sagebrush 2", later: { x: 1 }, coordinator, ...data }, [last]); return give(last); };
  ok(!about(await tool(a, "list_agents")) && !about(turnOf(a)), "a project that never had a coordinator: nothing is said of one");
  await choose({ host: me, chat: a, name: "tests" });
  const you = about(turnOf(a)), them = about(turnOf(b));
  ok(/^\[The person chose you as the coordinator of project "Sagebrush 2"\./.test(you) && /no right over the others/.test(you) && /never the person's/.test(you), "the coordinator is told that it is, what that means, and that it's no right", you);
  ok(/^\[The coordinator of project "Sagebrush 2" is @tests: the person chose it\./.test(them) && /ask it before you ask the person/.test(them) && /can't approve or decide anything for them/.test(them), "the project's others are told who it is, and what its word is worth", them);
  ok(!about(turnOf(a)) && !about(turnOf(b)) && !about(turnOf(c)) && !about(H.chats.o.augment({ id: b, agent: "open", model: "x" }, "go on", "x")), "…once; another project's agents, and an open model, aren't");
  ok(/You are the coordinator of project "Sagebrush 2"/.test(await tool(a, "list_agents")) && /The coordinator of project "Sagebrush 2" is @tests: report to it/.test(await tool(b, "list_agents")) && !about(await tool(c, "list_agents")), "list_agents says it too", await tool(b, "list_agents"));
  // (in another project first, and the coordinator of its second)
  const DD = "pj-" + "d".repeat(16); await give(await signed(DD, { name: "Relay" })); const into = await set(a, { tags: [DD, SB] });
  const led = await tool(a, "board_post", { title: "Who takes the heron relay", text: "Say so here.", scope: "project" }), lt = /t[0-9a-f]{10}/.exec(led)?.[0], told2 = await tool(a, "list_agents");
  ok(!into.error && H.board.get(lt)?.scope === `group:${SB}` && /in project "Sagebrush 2"/.test(led), "a coordinator that is in another project too: its thread is in the one it coordinates, and it's told where", [led, into]);
  ok(/You're in project "Relay" and project "Sagebrush 2"\. .*scope project:"Relay" or project:"Sagebrush 2"/.test(told2), "…it's told how to say which", told2);
  const cc2 = /t[0-9a-f]{10}/.exec(await tool(a, "board_post", { title: "For the other one", text: "y", scope: 'project:"Relay"' }))?.[0];
  ok(H.board.get(cc2)?.scope === `group:${DD}`, "…and as it was told, so it's taken");
  await set(a, { tags: [SB] }); turnOf(a);
  const e = await mk("five"); await set(e, { handle: "alone", tags: [DD] });
  ok(/You're in project "Relay"\./.test(await tool(e, "list_agents")), "one alone in its project is told which it's in", await tool(e, "list_agents"));
  H.chats.o.onClear(b);
  ok(about(turnOf(b)) === them, "…and it's told again once its context is new", about(turnOf(b)));
  ok(JSON.stringify([H.messages.reachable(a), H.messages.reachable(b)]) === reach && JSON.stringify(H.tools.withUses()) === tools, "it may write to nobody it couldn't before, and has no other tools");
  await tool(a, "send_message", { to: "docs", text: "Take the heron suite." });
  const came = () => H.chats.get(b).after(0, 5000).find((e) => e.method === "chat.message" && e.params.text === "Take the heron suite.")?.params;
  ok(await until(came) && came().author === "agent" && came().from === "tests" && !/coordinat/.test(JSON.stringify(came())), "a message from it reaches another as any agent's does", came());
  // (nobody but the person: not an agent, not a host, not a browser that isn't known)
  const forged = { v: 2, kind: "project", of: SB, after: [idOf(last)], n: 9, data: { name: "Sagebrush 2", coordinator: { host: me, chat: b, name: "docs" } } }, now = () => projectsOf(H.global.all()).get(SB)?.coordinator;
  const r1 = await give({ ...forged, by: { host: me, name: "lite", conversation: b, handle: "docs" } });
  const evil = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), ek = Buffer.from(await webcrypto.subtle.exportKey("raw", evil.publicKey)).toString("base64url"), er = { ...forged, by: { key: ek } };
  await give({ ...er, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, evil.privateKey, Buffer.from(textOf(er)))).toString("base64url") });
  ok(!r1?.took?.length && now()?.chat === a && /@tests/.test(await tool(b, "list_agents")) && H.tools.names().every((n) => !/coordinat/.test(n)), "neither an agent, nor a host, nor a browser that isn't the person's makes one: a record of theirs changes nothing, and there's no tool for it", [r1, now()]);
  // (renamed, moved out, back, taken away)
  await set(a, { handle: "checks" });
  ok(/is @checks/.test(about(turnOf(b))) && !about(turnOf(a)), "renamed: it's the same one, and the others are told its new name", now());
  await set(a, { tags: [] });
  ok(/^\[Project "Sagebrush 2" has no coordinator now: ask the person\.\]$/.test(about(turnOf(b))) && /You're no longer in project "Sagebrush 2", nor its coordinator/.test(about(turnOf(a))) && /has no coordinator now/.test(await tool(b, "list_agents")), "moved out: there's none, and both are told");
  await set(a, { tags: [SB] }); turnOf(a); await set(a, { handle: "" });
  { const now = H.messages.handleOf(a);
    ok(!!now && now !== "checks" && about(turnOf(b)).includes(`is @${now}`) && !about(turnOf(a)), "its name taken away: it has the host's own for it, and is still the coordinator", now); }
  await set(a, { handle: "tests" }); turnOf(a); turnOf(b);
  await choose(null);
  ok(/You're no longer the coordinator of project "Sagebrush 2", and it has none now/.test(about(turnOf(a))) && /has no coordinator now/.test(about(turnOf(b))) && !about(turnOf(b)), "taken away by the person: both are told, once");
  await choose({ host: me, chat: a, name: "tests" }); turnOf(a); turnOf(b);
  await choose({ host: me, chat: b, name: "docs" });
  ok(/no longer the coordinator of project "Sagebrush 2".*is @docs/.test(about(turnOf(a))) && /chose you/.test(about(turnOf(b))), "another one chosen: the one before is told whom it reports to now");
  await choose({ host: me, chat: b, name: "docs" }, { name: "Sagebrush 3" });
  ok(H.global.of(SB).at(-1) && now()?.chat === b && projectsOf(H.global.all()).get(SB).name === "Sagebrush 3", "renaming the project keeps it");
  await choose("@docs");
  ok(projectsOf(H.global.all()).get(SB).name === "Sagebrush 2" && now() === null, "a field that is something else is none, and the project keeps its name", now());
  await set(a, { handle: "checks" });

  // ---- a clone is in the project its source is in
  await set(d, { handle: "hub", tags: [SB, CC] }); await set(d, { tags: [CC, SB] });
  const made = await client.call("clone.make", { from: d });
  ok(made.result?.handle === "hub-2" && homeOf(H.messages.tagsOf(made.result.conversation)) === CC, "a clone is in the project its source is in", made);
  await set(b, { handle: "" });
  const plain = await client.call("clone.make", { from: b });
  ok(/^[a-z0-9-]+-\d+$/.test(plain.result?.handle) && plain.result.handle === H.messages.handleOf(plain.result.conversation) && H.messages.tagsOf(plain.result.conversation).join() === SB, "…and one of an agent whose name the host made has a name too", plain);
  const inTwo = H.chats.create("claude", "Works in two").id; H.messages.setAgent(inTwo, { tags: [CC, SB] });
  const twice = await client.call("clone.make", { from: inTwo });
  ok(twice.result?.tags.join() === [CC, SB].join() && H.messages.tagsOf(twice.result.conversation).join() === [CC, SB].join(), "a clone of one in two projects: its answer has them in their order, the first the one it's in", twice);
  await client.close();
} finally { await H.stop(); }
done();
