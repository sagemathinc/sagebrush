// May a web page on this computer run as it's opened (host/src/files/page-runs.ts, fs.runs)? Not where an agent that's held
// back may have written it, nor where that isn't known.
//   bun host/test/test-page-runs.mjs
// ci: checks.1 order=59 runner=bun
import { chmodSync, existsSync, linkSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { openPageRuns, WRITES } from "../src/files/page-runs.ts";
import { revisionOf } from "../src/files/edit.ts";
import { Place } from "../src/files/place.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("page-runs");
const page = (...p) => { const f = join(...p); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, "<p>hello</p>"); return f; };
let n = 0;
/** Until a file written now bears a time that isn't before the list's: many systems stamp files by a clock that goes in steps of
 *  some milliseconds, and a page written just after the list began would look older than it. (Not for a list begun far ahead.) */
const stamped = (file, probe) => {
  let since; try { since = JSON.parse(readFileSync(file, "utf8")).data.since; } catch { return; }
  if (!(since < Date.now() + 1000)) return;
  for (const end = Date.now() + 5000; ;) { writeFileSync(probe, "x"); if (statSync(probe).ctimeMs >= since) return; if (Date.now() > end) throw new Error("the files' clock stays behind the list's"); }
};
/** A home of its own; `all`: what conversations there are. */
const made = (all = [], more = {}) => {
  const home = join(realpathSync(tempHome("sbruns-")), `h${++n}`), dir = join(home, ".host"), work = join(home, "work"), temp = join(home, "temp"), logs = [];
  for (const d of [join(dir, "state"), work, temp, join(home, "p")]) mkdirSync(d, { recursive: true });
  const place = new Place({ home, dir }), chats = [...all];
  const open = () => { const r = openPageRuns({ dir, place, work, attachments: join(home, "Attachments"), folder: (f) => realpathSync(f ?? work), all: () => chats, temps: () => [temp], log: (s) => logs.push(s), ...more }); stamped(join(dir, "state", "page-writers.json"), join(home, "..", "stamp")); return r; };
  return { home, dir, work, temp, chats, logs, open, file: join(dir, "state", "page-writers.json"), held: (folder, mode = "workspace-write/never", agent = "codex") => ({ agent, mode, folder: join(home, folder) }) };
};
const is = (r, run, why = /^/) => r.run === run && /^[0-9a-f]{64}$/.test(r.etag) && (run === "at once" ? r.why === undefined : why.test(r.why));
const HELD = /^An agent that may not do everything can write in this folder, or could before\.$/, OLD = /^This page is older than/, UNKNOWN = /^Sagebrush can't tell now/;

{ // ================= nobody is held back
  const h = made([{ agent: "claude" }, { agent: "codex", folder: "/x" }]), R = h.open(), a = page(h.home, "p/a.html");
  ok(is(R.of(a), "at once"), "no agent is held back: at once", R.of(a));
  const sum = (b) => createHash("sha256").update(b).digest("hex"), all = R.of(a, true);
  ok(all.etag === sum("<p>hello</p>") && Buffer.from(all.data, "base64").toString() === "<p>hello</p>" && all.size === 12 && !("data" in R.of(a)), "its etag is the sum of its bytes, which come with it where they're asked for", all);
  const big = page(h.home, "p/big.html"); writeFileSync(big, Buffer.alloc((8 << 20) + 1, 32)); ok(!("data" in R.of(big, true)) && is(R.of(big), "at once") && R.of(big).etag === sum(Buffer.alloc((8 << 20) + 1, 32)), "a page past what an answer holds: its sum, without the bytes"); rmSync(big);
  const was = R.of(a).etag; writeFileSync(a, "<p>another</p>"); ok(R.of(a).etag !== was, "another content has another etag: what was said of the first isn't said of it");
  let e; try { R.of(join(h.home, "p")); } catch (x) { e = x; } ok(e?.reason === "is_a_folder", "a folder is no page", e);
  try { e = null; R.of(join(h.dir, "state/page-writers.json")); } catch (x) { e = x; } ok(e?.reason === "denied", "Sagebrush's own files: refused as ever", e);
}
{ // ================= where one that's held back can write
  const h = made(); let R = h.open(); const inIt = page(h.home, "q/deep/a.html"), beside = page(h.home, "q2/a.html"), t = page(h.temp, "a.html"), w = page(h.work, "a.html");
  ok([inIt, beside, t, w].every((f) => is(R.of(f), "at once")), "before one is: all at once");
  R.begins(h.held("q"));
  ok(is(R.of(inIt), "press", HELD) && is(R.of(t), "press", HELD) && is(R.of(beside), "at once") && is(R.of(w), "at once"), "as its turn begins: its folder, what lies in it, and the temporary folders wait; a folder whose name begins the same doesn't", [inIt, t, beside, w].map(R.of));
  ok(JSON.parse(readFileSync(h.file, "utf8")).data.folders.map((f) => f.path).join() === [join(h.home, "q"), h.temp].join(), "…and that's on disk before the turn goes on");
  R.begins({ agent: "codex", folder: join(h.home, "q") }); R = h.open();
  ok(is(R.of(inIt), "press", HELD) && is(R.of(page(h.home, "q/new.html")), "press", HELD), "it may do everything now, or its conversation was deleted, and Sagebrush started again: its folder still waits");
  ok(!R.of(inIt).why.includes(h.home), "the reason names no folder and no conversation");
  R.begins({ agent: "open" }); ok(is(R.of(w), "press", HELD), "an open model: the work folder");
}
for (const [what, m, where] of [
  ["Claude Code on a mode", (h) => h.held("q", "plan", "claude"), "q"], ["Codex that asks", (h) => h.held("q", "workspace-write/on-request"), "q"], ["Codex that only reads", (h) => h.held("q", "read-only/never"), "q"],
  ["held back on an agent without modes", () => ({ agent: "claude", held: true }), "work"], ["on a mode with the agent it had before", (h) => ({ agent: "claude", folder: join(h.home, "q"), others: { codex: { mode: "workspace-write/never" } } }), "q"],
  ["with no folder chosen", () => ({ agent: "codex", mode: "workspace-write/never" }), "work"],
]) {
  const h = made(); h.chats.push(m(h)); mkdirSync(join(h.home, "q")); const R = h.open();
  ok(is(R.of(page(h.home, where, "a.html")), "press", HELD) && is(R.of(page(h.home, "p/a.html")), "at once"), `there as Sagebrush starts: ${what}`);
}
{ // (its folder is gone as Sagebrush starts, and is there again later)
  const h = made(); h.chats.push(h.held("gone")); const R = h.open(); ok(is(R.of(page(h.home, "gone/a.html")), "press", HELD), "its folder wasn't there as Sagebrush started: it still waits");
  const k = made(), S = k.open(); mkdirSync(join(k.home, "real")); symlinkSync(join(k.home, "real"), join(k.home, "way")); S.begins(k.held("way")); ok(is(S.of(page(k.home, "real/a.html")), "press", HELD), "its folder was chosen by a link: where that leads waits");
}
for (const kind of Object.keys(WRITES)) {
  const was = WRITES[kind]; WRITES[kind] = "anywhere";
  const h = made(), R = h.open(), a = page(h.home, "p/a.html"); R.begins({ codex: h.held("q"), "codex that asks": h.held("q", "workspace-write/untrusted"), claude: h.held("q", "auto", "claude"), open: { agent: "open" } }[kind]);
  ok(is(R.of(a), "press", HELD), `were ${kind} said to write anywhere, every page would wait`); WRITES[kind] = was;
}
{ // ================= what isn't known
  const h = made([], { now: () => Date.now() + 60_000 }), R = h.open(), a = page(h.home, "p/a.html"); ok(is(R.of(a), "press", OLD), "a page from before the list began: it waits", R.of(a));
  const k = made(), old = page(k.home, "p/old.html"); await Bun.sleep(20); let S = k.open(); const first = S.of(old), fresh = page(k.home, "p/new.html"); S = k.open();
  ok(is(first, "press", OLD) && is(S.of(old), "press", OLD) && is(S.of(fresh), "at once"), "…also after the next start, and a newer one goes at once"); renameSync(old, join(k.home, "p/moved.html"));
  const link = join(k.home, "p/link.html"); symlinkSync(fresh, link); ok(is(S.of(link), "press", /through a link/), "a page that is a link");
  symlinkSync(join(k.home, "p"), join(k.home, "way")); ok(is(S.of(join(k.home, "way/new.html")), "press", /through a link/), "a folder on the way is a link");
  linkSync(fresh, join(k.home, "p/twin.html")); ok(is(S.of(fresh), "press", /another name/), "a page with two names"); unlinkSync(join(k.home, "p/twin.html")); ok(is(S.of(fresh), "at once"), "…and with one again");
}
{ // (a home folder that is itself a link is no link of anybody's)
  const h = made(), way = join(h.home, "..", "way"); symlinkSync(h.home, way); const place = new Place({ home: way, dir: join(way, ".host") });
  const R = h.open(), S = openPageRuns({ dir: h.dir, place, work: h.work, attachments: join(h.home, "Attachments"), folder: () => h.work, all: () => [], temps: () => [] }); page(h.home, "p/a.html"); ok(R && is(S.of(join(way, "p/a.html")), "at once"), "the home folder is a link: its pages go at once all the same", S.of(join(way, "p/a.html")));
}
{ // (swapped while it's looked at: another file by the same name)
  const h = made(), a = page(h.home, "p/a.html"), b = page(h.home, "p/b.html"), P = new Place({ home: h.home, dir: h.dir });
  const R = h.open(); writeFileSync(a, "<p>1</p>"); writeFileSync(b, "<p>2</p>"); const one = R.of(a); ok(is(one, "at once"), "(at once)");
  // (before its bytes are read: no answer at all; after: it waits)
  const at = (stat, id) => openPageRuns({ dir: h.dir, place: { home: h.home, stat }, work: h.work, attachments: join(h.home, "Attachments"), folder: () => h.work, all: () => [], temps: () => [], ...(id ? { id } : {}) });
  let e; try { at((p) => { const s = P.stat(p); renameSync(b, a); return s; }).of(a); } catch (x) { e = x; } ok(e?.reason === "conflict", "another file is put in its place before it's read: no answer", e);
  writeFileSync(b, "<p>3</p>"); let swapped = 0; const S = at((p) => P.stat(p), () => { if (!swapped++) renameSync(b, a); return "1:1"; });
  const r = S.of(a, true); ok(is(r, "press", /being changed/) && Buffer.from(r.data, "base64").toString() === "<p>2</p>", "…and after: it waits", r);
  ok(one.etag !== R.of(a).etag, "exchanged between the answer and the run: what lies there now has another sum than what was said to go at once");
}
{ // ================= a folder known by its number
  const h = made(), R = h.open(); mkdirSync(join(h.home, "q")); const a = page(h.home, "q/deep/a.html"); R.begins(h.held("q"));
  renameSync(join(h.home, "q"), join(h.home, "elsewhere")); const moved = join(h.home, "elsewhere/deep/a.html");
  ok(is(R.of(moved), "press", HELD) && is(h.open().of(moved), "press", HELD), "its folder has another name now: what's in it still waits, after a start too");
  ok(is(R.of(page(h.home, "q/b.html")), "press", HELD), "…and so does what comes to lie where it was"); ok(is(R.of(page(h.home, "p/a.html")), "at once"), "the same page outside of both: at once");
  { const k = made(), S = k.open(), f = page(k.home, "up/mid/q/a.html"); S.begins(k.held("up/mid/q")); const was = statSync(f).ctimeMs; renameSync(join(k.home, "up"), join(k.home, "down")); const now = join(k.home, "down/mid/q/a.html"); ok(statSync(now).ctimeMs === was && is(S.of(now), "press", HELD) && is(k.open().of(now), "press", HELD) && is(S.of(page(k.home, "down/mid/b.html")), "at once"), "a folder two above it has another name now, which its page's own time doesn't show: it still waits, and the page beside it doesn't"); }
  // (two ways to one folder that no link shows, as a second mount has them: the system's numbers say so)
  const k = made([], { id: (p) => (/\/(q|way)$/.test(p) ? "7:7" : `1:${p.length}`) }), S = k.open(); mkdirSync(join(k.home, "q")); S.begins(k.held("q")); ok(is(S.of(page(k.home, "way/deep/a.html")), "press", HELD) && is(S.of(page(k.home, "p/a.html")), "at once"), "a second path to the same folder: it waits there too");
  const u = made([], { id: (p) => { if (/\/q$/.test(p)) throw Object.assign(new Error("EIO: no answer"), { code: "EIO" }); return "1:1" + p.length; } }), T = u.open(), c = page(u.home, "p/a.html"); mkdirSync(join(u.home, "q")); ok(is(T.of(c), "at once"), "(at once)"); T.begins(u.held("q")); ok(is(T.of(c), "press", UNKNOWN) && u.logs.some((l) => /couldn't be noted \(EIO/.test(l)), "its folder's numbers can't be read: every page waits, and the log says why");
}
{ // ================= what the host writes itself for one
  const h = made(), R = h.open(), a = page(h.home, "p/a.html"), b = page(h.home, "p/b.html"), held = h.held("q");
  R.wrote({ agent: "claude", folder: undefined }, a); ok(is(R.of(a), "at once"), "written for an agent that may do everything: at once");
  R.wrote(held, b); R.wrote({ agent: "open" }, join(h.home, "p/new.html")); ok(is(R.of(b), "press", HELD) && is(R.of(page(h.home, "p/new.html")), "press", HELD) && is(R.of(a), "at once"), "written for one that's held back, or an open model: that file waits, and the one beside it doesn't");
  R.wrote(undefined, a); ok(is(R.of(a), "press", HELD), "…and for one that isn't known: that file waits");
  // (by a path through a linked folder, before it's there: it's the real place that counts)
  mkdirSync(join(h.home, "far")); symlinkSync(join(h.home, "far"), join(h.home, "near")); symlinkSync(join(h.home, "later"), join(h.home, "soon"));
  for (const [to, at, what] of [["near/w.html", "far/w.html", "a new page through a linked folder"], ["near/new/deep/w.html", "far/new/deep/w.html", "…in a new folder below it"], ["soon/w.html", "later/w.html", "…through a link that leads to nothing yet"]]) { R.wrote(held, join(h.home, to)); ok(is(R.of(page(h.home, at)), "press", HELD) && is(R.of(page(h.home, `${at}x.html`)), "at once"), `${what}: it waits by its real path`, [R.of(join(h.home, at)), JSON.parse(readFileSync(h.file, "utf8")).data.folders]); }
  { const k = made(), T = k.open(), c = page(k.home, "p/a.html"); symlinkSync(join(k.home, "l2"), join(k.home, "l1")); symlinkSync(join(k.home, "l1"), join(k.home, "l2")); T.wrote(held, join(k.home, "l1/w.html")); ok(is(T.of(c), "press", UNKNOWN) && k.logs.some((l) => /couldn't be noted/.test(l)), "where a path leads can't be told (links in a circle): every page waits"); }
  // (links that lie in the folder it may write in anyway, and lead out of it: to a folder, to a page that's there, and to one that isn't yet)
  { const k = made(), T = k.open(), own = k.held("q"); mkdirSync(join(k.home, "q")); T.begins(own); const there = page(k.home, "out/there.html"), beside = page(k.home, "out/beside.html");
    symlinkSync(join(k.home, "out"), join(k.home, "q/folder")); symlinkSync(there, join(k.home, "q/file.html")); symlinkSync(join(k.home, "out/later.html"), join(k.home, "q/later.html"));
    T.wrote(own, join(k.home, "q/plain.html")); ok(JSON.parse(readFileSync(k.file, "utf8")).data.folders.length === 2, "what it writes in its own folder needs no note of its own");
    for (const [by, at, what] of [["q/folder/new.html", "out/new.html", "through a linked folder"], ["q/file.html", "out/there.html", "through a linked file"], ["q/later.html", "out/later.html", "through a link to a file that isn't there yet"]]) { T.wrote(own, join(k.home, by)); ok(is(T.of(page(k.home, at)), "press", HELD), `written by a path in its own folder, ${what}: the page there waits`, [T.of(join(k.home, at)), JSON.parse(readFileSync(k.file, "utf8")).data.folders]); }
    ok(is(T.of(beside), "at once"), "…and the page beside them doesn't"); }
  ok(is(R.of(page(h.home, "Attachments/a.html")), "press", /attachment/), "what came into a chat as an attachment waits, whoever sent it");
}
{ // ================= the list can't be written, or read
  const h = made(), R = h.open(), a = page(h.home, "p/a.html"); ok(is(R.of(a), "at once"), "(at once)");
  rmSync(join(h.dir, "state"), { recursive: true }); writeFileSync(join(h.dir, "state"), "no folder"); let threw = null; try { R.begins(h.held("q")); } catch (e) { threw = e; }
  ok(!threw && is(R.of(a), "press", UNKNOWN) && h.logs.some((l) => /couldn't be noted/.test(l) && /every page waits/.test(l)), "it can't be noted where one may write: its turn begins, the log says it, and every page waits", [threw, h.logs]);
  rmSync(join(h.dir, "state")); mkdirSync(join(h.dir, "state")); R.begins(h.held("q")); ok(is(R.of(a), "press", UNKNOWN), "…also once there's room again");
  await Bun.sleep(20); const S = h.open(); ok(is(S.of(a), "press", OLD) && is(S.of(page(h.home, "p/b.html")), "at once"), "…till Sagebrush has started again: a new list, and what's older waits");
  if (process.getuid?.() !== 0) { const k = made(), T = k.open(), c = page(k.home, "p/a.html"); chmodSync(join(k.dir, "state"), 0o500); T.begins(k.held("q")); ok(is(T.of(c), "press", UNKNOWN) && k.logs.some((l) => /couldn't be taken away either/.test(l)), "a list that can be neither written nor taken away: it waits, and the log says both"); chmodSync(join(k.dir, "state"), 0o700); }
  for (const bad of ["{", '{"v":1,"data":{"since":0,"folders":[]}}', '{"v":1,"data":{"since":5,"folders":[{"path":"rel"}]}}', '{"v":9,"data":{}}']) { const k = made(); writeFileSync(k.file, bad); const c = page(k.home, "p/a.html"), T = k.open(); const gone = !existsSync(k.file), unknown = T.of(c); await Bun.sleep(20); const N = k.open(); ok(is(unknown, "press", UNKNOWN) && gone && is(T.of(c), "press", UNKNOWN) && is(N.of(c), "press", OLD) && is(N.of(page(k.home, "p/b.html")), "at once"), `a list that isn't one (${bad.slice(0, 40)}): every page waits, and the next start begins a new one, for which what was there before is too old`); }
  const u = made([], { all: () => null }), U = u.open(); ok(is(U.of(page(u.home, "p/a.html")), "press", UNKNOWN) && !existsSync(u.file), "some conversations can't be read, and there's no list yet: every page waits, and none is begun");
}
{ // ================= the whole host
  const root = realpathSync(tempHome("sbrunsh-")), home = join(root, "home"), STUBS = new URL("./stubs/", import.meta.url).pathname, dir = join(home, ".sagebrush-host"); mkdirSync(join(home, "proj"), { recursive: true });
  Object.assign(process.env, { STUB_LOG: join(root, "stub.log"), CLAUDE_CONFIG_DIR: join(root, "cc"), CODEX_HOME: join(root, "cx"), TMPDIR: join(root, "none") });
  const H = startHost({ dir, name: "Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  try {
    const { client: A } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
    const folders = () => JSON.parse(readFileSync(join(dir, "state/page-writers.json"), "utf8")).data.folders.map((f) => f.path), proj = join(home, "proj");
    const free = await A.call("fs.runs", { path: page(proj, "0.html") }); ok(free.result?.run === "at once", "the host, with nobody held back: at once", free);
    const c = H.chats.create("codex", "held").id; H.chats.set(c, { mode: "workspace-write/never", folder: proj });
    // (the host's own tools, called by that agent: before a turn of its has its temporary folders noted, as this test lies in one)
    const out = join(home, "out"); mkdirSync(out); const tool = (name, a) => H.tools.call(c, name, a);
    const text = "<p>x</p>", at = (f) => `box:${join(out, f)}`; writeFileSync(join(out, "e.html"), text); writeFileSync(join(out, "s.html"), text);
    for (const [name, a, to] of [["write", { path: at("w.html"), content: text }, "w.html"], ["edit", { path: at("e.html"), old_string: "x", new_string: "y", expected_revision: revisionOf(Buffer.from(text)) }, "e.html"], ["copy", { from: at("s.html"), to: at("c.html") }, "c.html"], ["move", { from: at("c.html"), to: at("m.html") }, "m.html"]]) {
      const t = await tool(name, a); ok(!t.isError && folders().includes(join(out, to)), `the host's ${name} for it, outside its folder: that file counts as its own`, [t, folders()]);
    }
    const way = join(home, "way"), by = (f) => `box:${join(way, f)}`; symlinkSync(out, way);
    for (const [name, a, to] of [["write", { path: by("sub/w2.html"), content: text }, "sub/w2.html"], ["copy", { from: at("s.html"), to: by("c2.html") }, "c2.html"], ["move", { from: at("m.html"), to: by("m2.html") }, "m2.html"]]) {
      const t = await tool(name, a); ok(!t.isError && existsSync(join(out, to)) && folders().includes(join(out, to)) && (await A.call("fs.runs", { path: join(out, to) })).result?.run === "press", `…and its ${name} through a linked folder: the real file counts`, [t, folders()]);
    }
    const two = H.chats.create("claude", "free").id, t = await H.tools.call(two, "write", { path: at("free.html"), content: text }); ok(!t.isError && !folders().some((f) => f.endsWith("free.html")), "…and for an agent that may do everything it doesn't", t);
    const before = folders().includes(proj); H.chats.send(c, { id: "m1", text: "hello" });
    ok(!before && folders().includes(proj), "the host: noted as its turn begins, before its agent has anything", folders());
    const r = await A.call("fs.runs", { path: page(proj, "a.html") }), s = await A.call("fs.stat", { path: join(proj, "a.html") });
    ok(r.result?.run === "press" && HELD.test(r.result.why) && r.result.size === s.result.size, "fs.runs for a paired browser", r);
    await until(() => !H.chats.isRunning(c), 20_000); await H.chats.remove(c);
    ok((await A.call("fs.runs", { path: page(proj, "b.html") })).result?.run === "press", "…and its conversation deleted: still");
    ok(!!(await A.call("fs.runs", { path: join(proj, "none.html") })).error && !!(await A.call("fs.runs", {})).error, "no such page, or none named: an error");
  } finally { await H.stop(); }
}
done();
