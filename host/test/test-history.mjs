// TimeTravel's versions of a host's files, kept by the host for every browser paired with it (host/src/history/history.ts,
// verbs/history.ts), over the real transport and the page's own side (web/workspace/tt-host.ts): what one browser makes the
// other reads; only what the host read back is answered; renames, the Trash, copies and moves by programs; a restart; and what
// a program put or changed in the folder is never followed, shown as whole, or taken for "no history".
//   bun host/test/test-history.mjs
// ci: checks.1 order=59 runner=bun
import "../../web/workspace/tt-on-suites.mjs";
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { ERR } from "../src/protocol.ts";
import { startHost } from "../src/main.ts";
import { Histories, HistoryError } from "../src/history/history.ts";
import { addTo, bigName, docFolder, newId, pack, readLogs, sha256 } from "../../web/workspace/tt-logs.ts";
import { parted } from "../../web/workspace/tt-store.ts";
import { hostTimeTravel } from "../../web/workspace/tt-host.ts";
import { Again } from "../../web/workspace/tt-again.ts";
import { carry } from "../../web/workspace/tt-carry.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("history");
const root = tempHome("sbhist-"), home = join(root, "home"), dir = join(home, ".sagebrush-host"), store = join(dir, "history");
mkdirSync(join(home, "notes"), { recursive: true });
const STUBS = new URL("./stubs/", import.meta.url).pathname, said = [];
const start = () => startHost({ dir, name: "Test Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => said.push(l) });
let H = start();
const at = (H1 = H) => ({ url: `ws://127.0.0.1:${H1.transport.loopbackPort}/sagebrush`, hostId: H1.transport.keys.id, hostKey: H1.transport.keys.noise.raw });

/** A browser: its connection as the page has it, and its place for this host's histories. */
async function browser(name, on = () => H) {
  const device = newDevice(), notify = new Set(), state = new Set(), calls = [];
  let client = null, n = 0, timer = null, code = on().pairingLink().code;
  const B = {
    calls, change: null, get client() { return client; },
    async connect() {
      const r = await pairedClient({ ...at(on()), device }, { kind: "browser", name, ...(code ? { code } : {}) });
      if (!r.reply?.result) throw new Error(JSON.stringify(r));
      code = undefined; client = r.client; n++;
      let fed = 0;
      clearInterval(timer);
      timer = setInterval(() => { for (; fed < client.notes.length; fed++) for (const f of notify) f(client.notes[fed].method, client.notes[fed].params); }, 10);
      for (const f of state) f();
    },
    off() { clearInterval(timer); client?.close(); client = null; for (const f of state) f(); },
    conn: {
      call: async (m, p, ms) => { calls.push(m); return B.change?.(m, p) ?? client.call(m, p, ms); },
      online: () => !!client, ensure: async () => !!client, gen: () => n,
      onNotify: (f) => (notify.add(f), () => notify.delete(f)), onState: (f) => (state.add(f), () => state.delete(f)),
    },
  };
  await B.connect();
  B.tt = hostTimeTravel(B.conn, { host: "h1", account: "acc" });
  return B;
}
const md = (path) => ({ path, kind: "text" });
let clock = Date.now();
const line = (text = "x", extra = {}) => { const time = `${(clock++).toString(36).padStart(11, "0")}_${newId().slice(0, 8)}`; return { id: `e ${time}`, at: { time, parents: [], patch: [text], ...extra } }; };
const linesOf = async (files) => (files ? await readLogs(files) : null);
const idsOf = async (files) => [...((await linesOf(files))?.lines.keys() ?? [])].filter((id) => id.startsWith("e ")).sort();
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const all = (d) => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)) : []);
const put = (p, text) => writeFileSync(join(home, p), text);
const why = (p) => p.then((v) => ({ got: v }), (e) => e);

const A = await browser("Laptop"), B = await browser("Tablet");

// ---- two browsers
put("notes/a.md", "one\n");
ok((await A.tt.read(md("/notes/a.md"))) === null, "a file without versions: none, said as null");
const a1 = [line("one"), line("two")], b1 = [line("three")];
ok(same(await A.tt.add(md("/notes/a.md"), a1), a1.map((l) => l.id)), "versions sent: the host answers the ids it read back");
ok(same(await B.tt.add(md("/notes/a.md"), b1), b1.map((l) => l.id)), "another browser's, of the same file");
const both = [...a1, ...b1].map((l) => l.id);
ok(same(await idsOf(await A.tt.read(md("/notes/a.md"))), both) && same(await idsOf(await B.tt.read(md("/notes/a.md"))), both), "each browser reads both browsers' versions");
{
  const p = parted(await linesOf(await A.tt.read(md("/notes/a.md"))));
  ok(same(p.who.values(), ["Laptop", "Tablet"]) && same(p.kinds, ["text"]) && same(p.versions.lines.keys(), both), "each log says whose it is, and the history what it is of", [[...p.who], p.kinds]);
}
const C = await browser("New one");
ok(same(await idsOf(await C.tt.read(md("/notes/a.md"))), both), "a browser paired later reads them all");
{
  const before = all(store).map((f) => f + readFileSync(f).length).join();
  ok(same(await A.tt.add(md("/notes/a.md"), a1), a1.map((l) => l.id)) && all(store).map((f) => f + readFileSync(f).length).join() === before, "sent again: answered as there, and nothing is written");
}
ok(all(home).filter((f) => !f.startsWith(dir + "/")).map((f) => f.slice(home.length)).join() === "/notes/a.md", "nothing is written among the person's files", all(home).filter((f) => !f.startsWith(dir + "/")));
ok(all(store).every((f) => (statSync(f).mode & 0o077) === 0) && (statSync(store).mode & 0o077) === 0, "the folder and its files are for this user alone");
{
  const told = [], off = B.tt.watch((p) => told.push(p));
  await until(() => B.calls.includes("history.watch"), 3000); await B.tt.read(md("/notes/a.md"));
  const l = line("live"); await A.tt.add(md("/notes/a.md"), [l]); both.push(l.id);
  ok(await until(() => told.includes("/notes/a.md"), 3000), "a browser that watches is told when another one's versions come", told);
  const n = told.length, own = line("own"); await B.tt.add(md("/notes/a.md"), [own]); both.push(own.id);
  await A.tt.read(md("/notes/a.md")); await new Promise((r) => setTimeout(r, 60));
  ok(told.length === n, "but not of its own", told);
  off();
}

// ---- long ones
{
  const pic = Array.from({ length: 40 }, () => newId()).join("").repeat(8), rnd = Buffer.from(crypto.getRandomValues(new Uint8Array(65536))).toString("base64");
  let huge = ""; while (huge.length < 13e6) huge += Buffer.from(crypto.getRandomValues(new Uint8Array(65536))).toString("base64");
  const l = [line(pic), line(rnd), line(huge)];
  put("notes/big.md", "big\n");
  ok(same(await A.tt.add(md("/notes/big.md"), l), l.map((x) => x.id)) && A.calls.includes("history.put"), "a version longer than one call carries goes over in parts");
  const got = await linesOf(await B.tt.read(md("/notes/big.md")));
  ok(got.lines.get(l[2].id)?.at.patch[0] === huge && got.lines.get(l[0].id)?.at.patch[0] === pic && !got.damaged.length, "…and comes back as it was");
  const n = all(store).length;
  ok(same(await B.tt.add(md("/notes/big.md"), l), l.map((x) => x.id)) && all(store).length === n, "sent again by another browser: there already, its long text too");
}
{
  const l = Array.from({ length: 5000 }, (_, i) => line("v" + i));
  put("notes/many.md", "many\n");
  ok((await A.tt.add(md("/notes/many.md"), l)).size === 5000 && (await idsOf(await B.tt.read(md("/notes/many.md")))).length === 5000, "5,000 versions at once: all there");
  const h = (await B.client.call("history.read", { path: join(home, "notes/many.md") })).result;
  const n = B.calls.length; await B.tt.read(md("/notes/many.md"));
  ok(B.calls.slice(n).join() === "history.read" && h.files.length < 40, "read again: only what changed is fetched, and there are few files", [B.calls.slice(n), h.files.length]);
}

// ---- what becomes of the file
const fs = async (m, p) => { const r = await A.client.call(m, p, 20000); if (!r.result) throw new Error(JSON.stringify(r)); return r.result; };
await fs("fs.rename", { from: join(home, "notes/a.md"), to: join(home, "notes/b.md") });
ok(same(await idsOf(await B.tt.read(md("/notes/b.md"))), both), "renamed: its history goes along");
{
  const l = line("late"); both.push(l.id);
  ok((await B.tt.add(md("/notes/a.md"), [l])).has(l.id) && same(await idsOf(await A.tt.read(md("/notes/b.md"))), both), "versions of a browser that doesn't know of it yet, sent under the old name, are in the same history");
}
// (changed by a program, so that no history is found by contents)
put("notes/b.md", "one, changed\n"); put("notes/many.md", "many, changed\n");
await fs("fs.rename", { from: join(home, "notes"), to: join(home, "papers") });
ok(same(await idsOf(await B.tt.read(md("/papers/b.md"))), both) && (await idsOf(await B.tt.read(md("/papers/many.md")))).length === 5000, "its folder renamed: all that is in it goes along");
{
  await fs("fs.copy", { from: join(home, "papers/b.md"), to: join(home, "papers/copy.md") });
  ok((await B.tt.read(md("/papers/copy.md"))) === null, "a copy has no history");
  const l = line("copy"); await B.tt.add(md("/papers/copy.md"), [l]);
  ok(same(await idsOf(await A.tt.read(md("/papers/copy.md"))), [l.id]), "…until its own first version");
}
const t = await fs("fs.trash", { path: join(home, "papers/b.md") });
put("papers/b.md", "another file\n");
ok((await B.tt.read(md("/papers/b.md"))) === null, "to the Trash, and a new file under its name: that one has no history");
{ const l = line("new"); await B.tt.add(md("/papers/b.md"), [l]); ok(same(await idsOf(await A.tt.read(md("/papers/b.md"))), [l.id]), "…and then its own"); }
{
  writeFileSync(join(dir, "trash", t.id), "changed there\n");
  const r = await fs("fs.restore", { id: t.id }), p = r.path.slice(home.length);
  ok(p !== "/papers/b.md" && same(await idsOf(await B.tt.read(md(p))), both), "back from the Trash, under another name: with its history", p);
  await A.tt.read(md(p));
  renameSync(join(home, p), join(home, "moved.md"));
  ok(same(await idsOf(await B.tt.read(md("/moved.md"))), both), "moved by a program: found by its contents");
  put("moved.md", "changed\n"); renameSync(join(home, "moved.md"), join(home, "unknown.md"));
  ok((await B.tt.read(md("/unknown.md"))) === null, "moved and changed at once: not guessed");
  ok(same(await idsOf(await B.tt.read(md("/moved.md"))), both), "…and still there under the name it had");
}
{
  put("x1.md", "the same\n"); put("x2.md", "the same\n");
  const l1 = line("x1"), l2 = line("x2"); await A.tt.add(md("/x1.md"), [l1]); await A.tt.add(md("/x2.md"), [l2]);
  unlinkSync(join(home, "x1.md")); renameSync(join(home, "x2.md"), join(home, "x3.md"));
  ok((await B.tt.read(md("/x3.md"))) === null, "two histories it could be: not guessed");
}
{
  mkdirSync(join(home, "real")); put("real/f.md", "f\n"); symlinkSync(join(home, "real"), join(home, "link"));
  const l = line("f"); await A.tt.add(md("/link/f.md"), [l]);
  ok(same(await idsOf(await B.tt.read(md("/real/f.md"))), [l.id]), "a file reached through a link has one history");
}

// ---- who may, and what is taken
{
  const r = await A.client.call("history.read", { path: join(dir, "host-keys.json") }), s = await A.client.call("history.add", { path: join(dir, "x.md"), kind: "text", files: [] });
  ok(r.error?.data?.reason === "denied" && s.error?.data?.reason === "denied", "the host's own folder has no histories to give", [r, s]);
  const g = await A.client.call("history.get", { h: "../".repeat(10), want: [] }), n = await A.client.call("history.get", { h: newId(), want: [{ name: "../../state.json" }] });
  ok(g.error?.code === ERR.BAD_PARAMS && n.error?.code === ERR.BAD_PARAMS, "only a history and its files can be asked for, by the layout's names", [g, n]);
  const { write } = await addTo(new Map(), newId(), [line("t")]), [name, bytes] = [...write][0], cut = Buffer.from(bytes.subarray(0, bytes.length - 9)).toString("base64");
  const c = await A.client.call("history.add", { path: join(home, "x3.md"), kind: "text", files: [{ name, data: cut }] });
  ok(c.error?.data?.reason === "refused" && (await A.tt.read(md("/x3.md"))) === null, "what comes cut short is refused, and nothing is begun", c);
  const forged = { id: `w ${"ab".repeat(16)}`, at: { log: "ab".repeat(16), name: "The owner" } }, got = await A.tt.add(md("/x3.md"), [forged, line("y")]);
  const p = parted(await linesOf(await B.tt.read(md("/x3.md"))));
  ok(!got.has(forged.id) && same(p.who.values(), ["Laptop"]), "a browser can't say that a log is somebody else's", [...p.who]);
  const bomb = await A.client.call("history.add", { path: join(home, "x3.md"), kind: "text", files: Array.from({ length: 5 }, (_, i) => ({ name: `${newId()}.${i}.jsonl.gz`, data: gzipSync(Buffer.alloc(60 << 20, 10)).toString("base64") })) }, 60000);
  ok(bomb.error?.data?.reason === "too_large" || bomb.error?.data?.reason === "refused", "a sending that unpacks to far more than it is: refused", bomb);
  const to = newId(), part = (o) => A.client.call("history.put", { to, name, offset: 0, size: 100, data: "", ...o });
  ok((await part({ offset: 50, data: "aaaa" })).error?.data?.reason === "refused" && (await part({ size: 97 << 20 })).error?.code === ERR.BAD_PARAMS, "parts only in their order, and up to a size");
  await part({ data: "aaaa" });
  ok((await A.client.call("history.add", { path: join(home, "x3.md"), kind: "text", files: [], put: to })).error?.data?.reason === "refused", "one that isn't whole isn't added");
}

// ---- a page's own side: what isn't certain isn't said to be there
{
  const l = line("z");
  B.change = (m) => (m === "history.add" ? { timeout: true } : null);
  ok((await why(B.tt.add(md("/x3.md"), [l]))).why === "later", "no answer: not now, and nothing is said to be there");
  B.change = (m) => (m === "history.add" ? { result: { h: newId(), kept: ["e other"] } } : null);
  ok((await B.tt.add(md("/x3.md"), [l])).size === 0, "ids that weren't sent don't count");
  B.change = (m) => (m.startsWith("history.") ? { error: { code: ERR.UNKNOWN_METHOD, message: "no method" } } : null);
  const n = B.calls.length, e1 = await why(B.tt.read(md("/x3.md"))), e2 = await why(B.tt.add(md("/x3.md"), [l]));
  ok(e1.why === "old" && e2.why === "old" && B.calls.slice(n).filter((m) => m.startsWith("history.")).length === 1, "an older host: said so, asked once on a connection", B.calls.slice(n));
  B.change = null;
  B.off();
  ok((await why(B.tt.read(md("/x3.md")))).why === "later", "out of reach: not now");
  await B.connect();
  ok((await B.tt.add(md("/x3.md"), [l])).has(l.id), "…and once the host is new enough and there, they go up");
  C.tt.close();
  const m = C.calls.length;
  ok((await why(C.tt.read(md("/x3.md")))).why === "gone" && C.calls.length === m, "a place that was closed asks nothing and gives nothing");
}

// ---- to another volume: a second host
{
  const home2 = join(root, "home2"); mkdirSync(home2);
  const H2 = startHost({ dir: join(home2, ".sagebrush-host"), name: "Other Box", work: join(home2, "work"), home: home2, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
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
  ok((await A.tt.byId(newId())) === null, "a history that isn't there: none");
  {
    const bad = await A.client.call("history.read", { h: "../../state.json" }), un = await A.client.call("history.read", { h: "ab".repeat(16) }), two = await A.client.call("history.read", {});
    ok(bad.error?.code === ERR.BAD_PARAMS && two.error?.code === ERR.BAD_PARAMS && !un.error && !(un.result?.files?.length), "by id, over the wire: only an id is taken", [bad, un, two]);
  }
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

// ---- the host's folder lost, or another file under the name
{
  put("z.md", "z\n");
  const l = [line("1"), line("2")], e = await why(A.tt.add(md("/z.md"), [l[1]], { all: false }));
  ok(e.name === "Anew" && (await A.tt.read(md("/z.md"))) === null, "some of its versions, where none of the others is: all are asked for, and nothing is begun", String(e));
  ok((await A.tt.add(md("/z.md"), l, { all: true })).size === 2 && (await A.tt.add(md("/z.md"), [line("3")], { all: false })).size === 1, "…and then only the new ones");
}

// ---- a restart
{
  const n = all(store).length;
  for (const x of [A, B, C]) x.off();
  H.stop(); H = start();
  await A.connect(); await B.connect();
  ok(same(await idsOf(await A.tt.read(md("/moved.md"))), both) && all(store).length === n, "the host started again: all there");
  const l = line("after"); both.push(l.id); await A.tt.add(md("/moved.md"), [l]);
  ok(same(await idsOf(await B.tt.read(md("/moved.md"))), both) && parted(await linesOf(await B.tt.read(md("/moved.md")))).who.size === 2, "…and each browser goes on with its own log");
}

// ---- the folder changed by a program on this host
const secret = readFileSync(join(dir, "host-keys.json"));
const plant = async (path) => { const { h } = (await A.client.call("history.read", { path: join(home, path) })).result; return { h, folder: join(store, docFolder(h).split("/").slice(2).join("/")) }; };
{
  put("p.md", "p\n"); const l = line("p"); await A.tt.add(md("/p.md"), [l]);
  const { h, folder } = await plant("p.md"), name = bigName("0".repeat(64));
  symlinkSync(join(dir, "host-keys.json"), join(folder, name));
  const g = await A.client.call("history.get", { h, want: [{ name }] }), r = await A.client.call("history.read", { path: join(home, "p.md") });
  ok(!g.result?.files?.some((f) => Buffer.from(f.data, "base64").equals(secret)) && !!g.error && r.result.unknown === 1, "a link put among a history's files is never followed", g);
  const got = await linesOf(await B.tt.read(md("/p.md")));
  ok(got.unread.length === 1 && got.lines.has(l.id), "…and the reader is told that something there isn't known");
  unlinkSync(join(folder, name));
  const f = readdirSync(folder).find((n) => n.endsWith(".jsonl.gz")), was = readFileSync(join(folder, f));
  writeFileSync(join(folder, f), was.subarray(0, was.length - 10));
  const l2 = line("p2");
  ok((await A.tt.add(md("/p.md"), [l, l2])).size === 2 && same(await idsOf(await B.tt.read(md("/p.md"))), [l.id, l2.id]), "a part cut short: a browser that has its lines puts them back");
  ok((await linesOf(await B.tt.read(md("/p.md")))).damaged.length <= 1, "…and nothing of what is there was thrown away");
}
{
  put("q.md", "q\n"); await A.tt.add(md("/q.md"), [line("q")]);
  const { h } = await plant("q.md"), d = join(store, "doc", h.slice(0, 2), h.slice(2, 4)), away = join(root, "away");
  renameSync(d, away); symlinkSync(away, d);
  const g = await A.client.call("history.read", { path: join(home, "q.md") }), w = await A.client.call("history.add", { path: join(home, "q.md"), kind: "text", files: [...(await addTo(new Map(), newId(), [line("q2")])).write].map(([name, b]) => ({ name, data: Buffer.from(b).toString("base64") })) });
  ok(g.error?.data?.reason === "damaged" && w.error?.data?.reason === "damaged", "a folder that is a link now: an error, and nothing is written through it", [g, w]);
  unlinkSync(d); renameSync(away, d);
}
{
  const n = all(join(store, "names")).filter((f) => f.endsWith(".gz")), was = n.map((f) => [f, readFileSync(f)]);
  for (const [f, b] of was) writeFileSync(f, b.subarray(0, b.length - 6));
  const e = await why(A.tt.read(md("/moved.md"))), a = await why(A.tt.add(md("/moved.md"), [line("no")]));
  ok(e.reason === "damaged" && a.reason === "damaged", "an index that can't be read is an error, never \"no history\"", [String(e), String(a)]);
  for (const [f, b] of was) writeFileSync(f, b);
  ok(same(await idsOf(await A.tt.read(md("/moved.md"))), both), "…and it's all there once it can be");
}
{
  A.off(); B.off(); H.stop();
  const s = join(store, "state.json"), was = JSON.parse(readFileSync(s, "utf8")).data;
  rmSync(s); appendFileSync(join(store, "last.jsonl"), '{"h":"x"}\nnot json\n');
  const X = new Histories({ dir });
  put("r.md", "r\n");
  const sent = async (l) => (await addTo(new Map(), newId(), l)).write;
  await X.append(join(home, "r.md").slice(1), "text", await sent([line("r")]), { key: "k", name: "K" });
  const now = JSON.parse(readFileSync(s, "utf8")).data;
  ok(now.log !== was.log && now.head > was.head && (await X.read(join(home, "moved.md").slice(1)))?.parts.length > 0, "its state file lost: a new log, numbered after all that was said, and nothing else is lost", [was, now]);
  writeFileSync(s, JSON.stringify({ v: 2, data: now }));
  const Y = new Histories({ dir }), e = await why(Y.read(join(home, "r.md").slice(1)));
  ok(e instanceof HistoryError && e.reason === "newer" && JSON.parse(readFileSync(s, "utf8")).v === 2, "written by a newer host: refused, and left as it is", String(e));
}
// ---- a disk that doesn't keep what it was given
{
  const d3 = join(root, "h3"), X = new Histories({ dir: d3 }), l = line("lost"), sent = (await addTo(new Map(), newId(), [l])).write, write = X.write;
  mkdirSync(d3); put("s.md", "s\n");
  X.write = async function (folder, files, remove) { if (!folder.includes("/doc/")) return write.call(this, folder, files, remove); };
  const name = join(home, "s.md").slice(1), r = await X.append(name, "text", sent, { key: "k", name: "K" });
  ok(!r.kept.length, "only what was read again from the disk is answered as there", r);
  X.write = write;
  ok((await X.append(name, "text", sent, { key: "k", name: "K" })).kept.join() === l.id, "…and it is taken the next time");
  const away = join(root, "away2"); renameSync(join(d3, "history", "doc"), away); mkdirSync(join(root, "empty")); symlinkSync(join(root, "empty"), join(d3, "history", "doc"));
  put("s2.md", "s2\n");
  const e = await why(X.append(join(home, "s2.md").slice(1), "text", sent, { key: "k", name: "K" }));
  ok(e.reason === "damaged" && !readdirSync(join(root, "empty")).length, "a link put higher up: nothing is made through it either", String(e));
}
// ---- nothing is made where nothing is kept
{
  const d2 = join(root, "h2"); mkdirSync(d2);
  const X = new Histories({ dir: d2 }); X.moved(join(home, "r.md"), join(home, "r.md")); X.wrote(join(home, "r.md")); await X.idle();
  ok(!existsSync(join(d2, "history")), "a host without histories makes no folder for them");
}
done();
