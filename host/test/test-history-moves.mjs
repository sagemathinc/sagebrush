// A file's versions that go along to another volume (web/workspace/tt-carry.ts, tt-again.ts), between two real hosts, each
// with its own histories (test-history.mjs): read back there or said not to be, and tried again later, once.
//   bun host/test/test-history-moves.mjs
// ci: checks.1 order=59 runner=bun
import "../../web/workspace/tt-on-suites.mjs";
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ERR } from "../src/protocol.ts";
import { newId } from "../../web/workspace/tt-logs.ts";
import { Again } from "../../web/workspace/tt-again.ts";
import { carry } from "../../web/workspace/tt-carry.ts";
import { browser, host, idsOf, line, md, same, start } from "./history-kit.mjs";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("history-moves");
const root = tempHome("sbhistm-"), home = join(root, "home"); mkdirSync(home);
const H = (host.now = start(home)), put = (p, text) => writeFileSync(join(home, p), text);
const A = await browser("Laptop"), both = [line("one"), line("two"), line("three")];
const fs = async (m, p) => { const r = await A.client.call(m, p, 20000); if (!r.result) throw new Error(JSON.stringify(r)); return r.result; };
put("moved.md", "moved\n"); put("x3.md", "x3\n");
await A.tt.add(md("/moved.md"), both); both.forEach((l, i) => (both[i] = l.id));

// ---- to another volume: a second host
{
  const home2 = join(root, "home2"); mkdirSync(home2);
  const H2 = start(home2, "Other Box");
  const D = await browser("Laptop", () => H2), files = [{ from: "/moved.md", to: "/m.md" }, { from: "/none.md", to: "/none.md" }];
  writeFileSync(join(home2, "m.md"), "m\n"); put("none.md", "none\n");
  const l0 = line("there"); await D.tt.add(md("/m.md"), [l0]);
  const left = await carry({ place: A.tt }, { place: D.tt }, files);
  ok(!left.length && same(await idsOf(await D.tt.read(md("/m.md"))), [...both, l0.id]), "a file that goes to another host: its versions are read back there", left);
  ok(same(await idsOf(await A.tt.read(md("/moved.md"))), both) && (await D.tt.read(md("/none.md"))) === null, "…the one it came from keeps its own; one without versions gets none");
  ok(!A.calls.slice(A.calls.lastIndexOf("history.which")).includes("history.add"), "…and nothing is written to it");
  D.change = (m) => (m.startsWith("history.") ? { error: { code: ERR.UNKNOWN_METHOD, message: "no method" } } : null);
  D.off(); await D.connect();
  ok(same(await carry({ place: A.tt }, { place: D.tt }, files), ["/moved.md"]) && same(await carry({ place: A.tt }, null, files), ["/moved.md"]), "to one that can't keep them (an older host): said which didn't go");
  ok(!(await carry({ place: D.tt }, { place: A.tt }, [{ from: "/m.md", to: "/x3.md" }])).length, "from one that has none: nothing to say");
  D.change = (m) => (m === "history.add" ? { result: { h: newId(), kept: [both[0]] } } : null);
  D.off(); await D.connect();
  ok(same(await carry({ place: A.tt }, { place: D.tt }, files), ["/moved.md"]), "not all read back there: said too");
  D.change = (m) => (m === "history.add" ? new Promise((r) => setTimeout(r, 800, {})) : null);
  D.off(); await D.connect();
  ok(same(await carry({ place: A.tt }, { place: D.tt }, files, 300), ["/moved.md"]), "no answer in time: the move goes on, and it's said");

  // ---- what was left behind follows later
  const side = (X) => ({ place: X.tt, mark: (p) => X.tt.idOf(p), marked: async (h) => ({ files: await X.tt.byId(h) }), there: (p) => X.tt.there(p) });
  const rows = new Map(), row = (w, p, n) => `${w}|${p}|${n}`, notes = {
    put: async (w, p, n, v) => void rows.set(row(w, p, n), structuredClone(v)), drop: async (w, p, n) => void rows.delete(row(w, p, n)),
    all: async (w, p) => new Map([...rows].filter(([k]) => k.startsWith(`${w}|${p}|`)).map(([k, v]) => [k.slice(`${w}|${p}|`.length), v])),
  };
  const here = { one: side(A), two: side(D) }, again = new Again({ notes, account: "acc", side: (p) => here[p] ?? null }), other = new Again({ notes, account: "someone", side: (p) => here[p] ?? null });
  const old = () => { D.change = (m) => (m.startsWith("history.") ? { error: { code: ERR.UNKNOWN_METHOD, message: "no method" } } : null); };
  const can = async () => { D.change = null; D.off(); await D.connect(); }, cannot = async () => { old(); D.off(); await D.connect(); };
  const go = async (names) => { const l = [], left = await carry(here.one, here.two, names, 5000, (x) => l.push(x)); return { left, noted: await again.keep("one", "two", l), l }; };
  await cannot();
  put("w1.md", "w1\n"); put("w2.md", "w2\n"); put("w3.md", "w3\n");
  const w = [line("w1 a"), line("w1 b")], w2 = line("w2"), w3 = line("w3");
  await A.tt.add(md("/w1.md"), w); await A.tt.add(md("/w2.md"), [w2]); await A.tt.add(md("/w3.md"), [w3]);
  const r = await go([{ from: "/w1.md", to: "/w1.md" }, { from: "/w2.md", to: "/w2.md" }, { from: "/w3.md", to: "/w3.md" }]);
  ok(r.left.length === 3 && r.noted === 3 && r.l.every((x) => /^[0-9a-f]{32}$/.test(x.mark)) && !/w1 a|w1 b/.test(JSON.stringify([...rows])), "moved to one that can't keep them yet: noted, by the history's id, and none of the text", r);
  for (const n of ["w1.md", "w2.md"]) { writeFileSync(join(home2, n), "w\n"); await fs("fs.trash", { path: join(home, n) }); }
  writeFileSync(join(home2, "w3.md"), "w\n");
  await again.go();
  ok(rows.size === 3, "still not: still noted");
  put("w1.md", "another file\n"); const later1 = line("another"); await A.tt.add(md("/w1.md"), [later1]);
  const other1 = line("w3, later"); await A.tt.add(md("/w3.md"), [other1]);
  renameSync(join(home2, "w1.md"), join(home2, "w9.md")); await again.moved({ place: "two", path: "/w1.md" }, { place: "two", path: "/w9.md" });
  unlinkSync(join(home2, "w2.md"));
  await can(); const n0 = D.calls.length; await other.go();
  ok(rows.size === 3 && D.calls.length === n0, "another account's are never touched");
  const away = here.one; here.one = null; await again.go(); here.one = away;
  ok(rows.size === 3 && D.calls.length === n0, "one of the two out of reach: they wait");
  await again.go();
  ok(same(await idsOf(await D.tt.read(md("/w9.md"))), w.map((x) => x.id)), "both there: they follow, to the name the file has by now, and not those of a new file under the old name", await idsOf(await D.tt.read(md("/w9.md"))));
  ok((await D.tt.read(md("/w2.md"))) === null && (await D.tt.read(md("/w1.md"))) === null, "a file gone from its new place: nothing is made for it, and it's no longer noted");
  ok(same(await idsOf(await D.tt.read(md("/w3.md"))), [w3.id]), "what a file that stayed was given since isn't the other's");
  ok(!rows.size, "…and it's done once", [...rows]);
  const n1 = A.calls.length + D.calls.length; await again.go(); ok(A.calls.length + D.calls.length === n1, "with nothing noted, nothing is asked");
  // (a folder of them, renamed meanwhile, and this page's timer)
  await cannot();
  mkdirSync(join(home, "dd")); put("dd/a.md", "a\n"); const da = line("dd a"); await A.tt.add(md("/dd/a.md"), [da]);
  await go([{ from: "/dd/a.md", to: "/dd/a.md" }]);
  mkdirSync(join(home2, "ee")); writeFileSync(join(home2, "ee/a.md"), "a\n"); await again.moved({ place: "two", path: "/dd" }, { place: "two", path: "/ee" });
  await can(); await again.go();
  ok(same(await idsOf(await D.tt.read(md("/ee/a.md"))), [da.id]) && !rows.size, "its folder renamed there meanwhile: found", [...rows]);
  again.stop(); other.stop();
  D.off(); H2.stop();
}
A.off(); H.stop();
done();
