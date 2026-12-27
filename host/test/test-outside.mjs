// Agents outside (global/outside.ts, docs/outside.md): the record that lets one in, and whose word that is.
//   bun host/test/test-outside.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { everTheirs } from "../src/global/hostword.ts";
import { called, endsIn, hangOn, outsideAgents, whyNot } from "../src/global/outside.ts";
import { check as checked, overOf, textOf, trustedKeys, wordsIn } from "../src/global/records.ts";
import { idOf, openGlobal } from "../src/global/store.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("outside");
const home = tempHome(), DAY = 86_400_000, P1 = `pj-${"a".repeat(16)}`, P2 = `pj-${"b".repeat(16)}`;
const browser = async () => {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  return { key, sign: async (kind, of, data, after = []) => { const r = { v: 2, kind, of, after: after.map(idOf), n: 1 + Math.max(0, ...after.map((x) => x.n)), by: { key }, data }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; } };
};
let n = 0;
const A = await browser(), B = await browser(), X = await browser(), K = "k".repeat(43), K2 = "m".repeat(43);
const data = (more = {}) => ({ name: "sagebrush", computer: "work laptop", id: "a".repeat(26), on: true, projects: [P1], ...more });
const open = (signers, more = {}) => openGlobal({ dir: join(home, `g${++n}`), macKey: new Uint8Array(32).fill(7), signers: () => signers, ever: () => [A.key, B.key], ...more });
const whose = (g, signers, left = [], ever = [A.key, B.key]) => ({ keys: trustedKeys(signers, g.all()), left: trustedKeys([...signers, ...left], g.all()), ever: everTheirs(ever, g.all()) });
const is = (g, signers, left, at = Date.now()) => outsideAgents(g.all(), whose(g, signers, left), at).get(K);
const yes = await A.sign("outside", K, data());

// ================= what one may say
{
  const bad = { "no name": { name: "" }, "a long name": { name: "a".repeat(35) }, "capitals": { name: "Sagebrush" }, "two lines": { computer: "a\nb" }, "an unseen letter": { computer: "a\u202eb" }, "no computer": { computer: "" }, "no id": { id: "x" }, "projects that aren't": { projects: ["landing"] }, "one twice": { projects: [P1, P1] }, "too many": { projects: Array.from({ length: 11 }, (_, i) => `pj-${"abcdefghijk"[i].repeat(16)}`) }, "a day that's none": { until: "tomorrow" }, "itself": { replaces: K }, "too much": { note: "x".repeat(4096) }, "on": { on: "yes" } };
  const took = []; for (const [what, more] of Object.entries(bad)) if (checked(await A.sign("outside", K, data(more))).ok) took.push(what);
  const { by: _b, sig: _s, ...rest } = yes;
  ok(!took.length && checked(yes).ok && checked(await A.sign("outside", K, data({ until: 5, replaces: K2, later: "kept" }))).ok, "a record as it must be, also with a field of a later version", took);
  ok(!checked({ ...rest, by: { host: "hostA", name: "a", conversation: "x" } }).ok, "no agent or host can say one");
  ok(!wordsIn(yes).includes(K) && !wordsIn(yes).includes("a".repeat(26)) && wordsIn(yes).includes("work laptop"), "its keys aren't looked through for a credential, what it says is");
  const g = open([A.key]), r = g.add([await A.sign("outside", K, data({ computer: `sbr_${"x".repeat(24)}` }))]);
  ok(/credential/.test(r.refused[0]?.why), "…and refused with one", r);
}
// ================= whose word it is
{
  const g = open([A.key, B.key]), S = [A.key, B.key];
  g.add([await X.sign("outside", K, data())]); const unknown = is(g, S);
  g.add([yes]);
  ok(!unknown && is(g, S)?.name === "sagebrush" && is(g, S).key === K, "let in by a browser of the person's, not by one nobody here knows");
  ok(is(g, [B.key], [A.key]) && is(g, [], [A.key]) && !is(g, [B.key]), "its browser signed out: it stays. Removed: it doesn't");
  ok(whyNot(g.all(), whose(g, [B.key]), K) === "browser" && whyNot(g.all(), whose(g, S), K2) === "unknown", "…and why is known: that browser, or nobody ever let it in");
  ok(hangOn(g.all(), whose(g, S), A.key, 1).map((x) => x.name).join() === "sagebrush" && !hangOn(g.all(), whose(g, S), B.key, 1).length, "which ones hang on a browser is known before it's removed");
  const again = await B.sign("outside", K, data(), [yes]); g.add([again]);
  ok(!hangOn(g.all(), whose(g, S), A.key, 1).length && is(g, [B.key]), "let in again by another one: it hangs on the first no more");
  const no = await A.sign("outside", K, data({ on: false }), [again]); g.add([no]);
  ok(!is(g, S) && !is(g, [B.key]) && whyNot(g.all(), whose(g, S), K) === "off", "ended: also where the browser that says it was removed since");
  const y1 = await B.sign("outside", K, data({ projects: [P2] }), [again]); g.add([y1]); g.add([await B.sign("outside", K, data({ projects: [P2] }), [y1])]);
  ok(!is(g, S), "yeses that hadn't heard of the end don't undo it, however many");
  g.add([await B.sign("outside", K, data({ projects: [P2] }), [no])]);
  ok(is(g, S)?.projects.join() === P2, "one that comes after it does");
}
// ================= its last day, names, and a host started again
{
  const t = 1_900_000_000_000, g = open([A.key]); g.add([await A.sign("outside", K, data({ until: t }))]);
  ok(is(g, [A.key], [], t - 1) && !is(g, [A.key], [], t - 1).ended && is(g, [A.key], [], t).ended === true, "its day has passed: ended, and still known");
  const at = [8, 7, 6.5, 3.2, 3, 2.5, 1, 0.2, 0].map((d) => { const e = endsIn({ until: t }, t - d * DAY); return e ? `${e.days}:${e.say}` : "-"; });
  ok(at.join() === "-,7:7,7:7,4:7,3:3,3:3,1:1,1:1,-" && endsIn({}, t) === null, "it's said in its last week: at 7 days, at 3 and at 1", at);
  const names = called([{ key: K, name: "tests", id: "abcd".repeat(6) }, { key: K2, name: "tests", id: "efgh".repeat(6) }, { key: "z", name: "docs", id: "x" }]);
  ok([...names.values()].join() === "tests-abcd,tests-efgh,docs", "two allowed at once under one name are told apart", [...names]);
  const dir = join(home, "again"), G = () => openGlobal({ dir, macKey: new Uint8Array(32).fill(7), signers: () => [A.key] }), one = G(); one.add([yes]); one.stop();
  ok(is(G(), [A.key]) && G().words().includes(idOf(yes)) && !overOf([{ id: idOf(yes), rec: yes, person: true, since: 0 }], () => 1e15).length, "kept over a restart, asked for first with what's said of browsers and hosts, and never cleared out");
}
// ================= a full copy still hears that one is ended
{
  const S = [A.key], g = open(S, { most: 3 }), fill = [1, 2, 3].map((i) => ({ v: 2, kind: "note", of: `fillnote-0000000${i}`, after: [], n: 1, by: { host: "hostA", name: "a" }, data: { kind: "fact", description: `f${i}`, body: "" } }));
  g.add([yes, ...fill]);
  const no = await A.sign("outside", K, data({ on: false }), [yes]), r = g.add([no]);
  const old = await B.sign("outside", K2, data({ on: false })), r2 = g.add([old]), r3 = g.add([await X.sign("outside", K2, data({ on: false }))]);
  ok(r.took.length === 1 && !is(g, S) && r2.took.length === 1 && !r3.took.length, "an end is taken by a full copy, also from a browser that was theirs; nobody else's is", [r, r2, r3]);
}
done();
