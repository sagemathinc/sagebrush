// The page of test-cloud-marks-page.mjs: marks-model.mjs's random runs on real workspaces of this browser, one for each of
// the two "browsers", and what contents.ts promises beyond what those need.
import * as M from "./ws.js";
import { round } from "./marks-model.mjs";

const enc = new TextEncoder(), dec = new TextDecoder(), VID = "a".repeat(26);
let opened = 0;

/** A real workspace, as marks-model.mjs uses one (memWorkspace); `max`: what a folder of it holds at most (0: as always);
 *  `less`: others of its limits. */
async function make(_name, max = 0, less) {
  const n = ++opened, ws = await M.Workspace.open({ name: "marks-" + n, mainName: "marks-main-" + n }), C = await ws.cloudFiles(), limits = ws.limits;
  if (less) ws.limits = { ...limits, ...less };
  // (…but Trash, which is there from the start: what a few entries at most would do to it no real limit does)
  if (max) {
    await ws.create("/x", { content: enc.encode("x") }), await ws.remove("/x"), await ws.emptyTrash(["/Trash/x"]);
    const { folderRoom } = ws;
    ws.folderRoom = function (st, folder, ...rest) { return folder === "/Trash" || folder.startsWith("/Trash/") ? undefined : folderRoom.call(this, st, folder, ...rest); };
    ws.limits = { ...limits, maxFolderEntries: max };
  }
  const list = () => ws.list("/", { recursive: true, trash: true });
  const raw = (f) => new Promise((ok, no) => { const tx = ws.ws.transaction("entries", "readwrite"); f(tx.objectStore("entries")); tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error); });
  const all = async () => Promise.all((await list()).map(async (e) => { const c = e.kind === "file" && !e.remote ? await ws.contents(e) : undefined; return c ? { ...e, bytes: c } : e; }));
  const own = "entryCount stat list contents mkdir write create read remove rename restore emptyTrash".split(" ");
  const verbs = Object.fromEntries(own.map((m) => [m, (...args) => ws[m](...args)]));
  return {
    real: ws, C, ...verbs, all, limits: ws.limits, room: () => { ws.limits = limits; },
    view: () => ({ ...verbs, limits: ws.limits, identity: ws.identity, watch: () => () => {}, cloudFiles: async () => ({ place: (_, ...args) => C.place(ws, ...args), mark: (_, ...args) => C.mark(ws, ...args), unlist: (_, ...args) => C.unlist(ws, ...args), isFull: (_, ...args) => C.isFull(ws, ...args) }) }),
    files: async () => (await all()).filter((e) => e.kind === "file" && !e.path.startsWith("/Trash/")),
    trash: async () => (await all()).filter((e) => e.trashed),
    cloudFiles: async () => ({ place: (_, ...args) => C.place(ws, ...args), mark: (_, ...args) => C.mark(ws, ...args), unlist: (_, ...args) => C.unlist(ws, ...args), isFull: (_, ...args) => C.isFull(ws, ...args) }),
    letGo: async (path, sha, { vid, at, v }) => (await C.letGo(ws, vid, [{ path, sha, mark: { at, v } }]))[0],
    install: (id, was, bytes) => C.install(ws, id, was, bytes),
    save: async () => new Map((await list()).map((e) => [e.path, e])),
    lose: (p) => raw((st) => st.delete(p)), older: (p, e) => raw((st) => st.put(e)),
  };
}

export async function runs(seed, rounds) {
  const count = {};
  for (let i = 0; i < rounds; i++) {
    const bad = await Promise.race([round(M, seed + i, count, make).catch((e) => ({ what: e.stack, log: [] })), new Promise((ok) => setTimeout(() => ok({ what: "it never ends", log: [] }), 60000))]);
    if (bad) return { count, bad: { ...bad, seed: seed + i } };
  }
  return { count };
}

/** What a file that isn't here refuses, and what stays with it. */
export async function rules() {
  const out = [], ok = (is, what) => out.push([!!is, what]), code = (f) => f.then(() => "done", (e) => e.code ?? String(e));
  const { real: ws, C } = await make(), sha = async (p) => (await ws.stat(p)).sha256, mark = (at) => ({ at, v: "1".repeat(64), size: 3 });
  const bytesOf = (fid) => new Promise((yes, no) => { const r = ws.ws.transaction("fileBytes").objectStore("fileBytes").get(fid); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });

  // listed anew
  ok(String(await C.place(ws, VID, [{ path: "/d/e/x.txt", mark: mark("d/e/x.txt"), now: null }, { path: "/n.ipynb", mark: mark("n.ipynb"), now: null }])) === "true,true", "two files are listed without their contents, one in folders made for it");
  const x = await ws.stat("/d/e/x.txt"), n = await ws.stat("/n.ipynb");
  ok(x?.remote && x.cloud.vid === VID && x.size === 3 && n?.kind === "notebook" && n.remote && n.ref, "each is an entry that says so, a notebook one of a notebook");
  ok((await ws.list("/d", { recursive: true })).length === 2 && !(await ws.list("/", { recursive: true })).some((e) => e.missing), "they are listed like any other, and nothing is said to be missing");
  for (const [what, f] of Object.entries({
    "read": () => ws.read("/d/e/x.txt"), "a read of its bytes": () => ws.readUpTo("/d/e/x.txt", 100), "a notebook's read": () => ws.read("/n.ipynb"),
    "written": () => ws.write("/d/e/x.txt", enc.encode("new")), "a notebook's write": () => ws.write("/n.ipynb", { cells: [] }), "duplicated": () => ws.duplicate("/d/e/x.txt"),
  })) { ok((await code(f())) === "missing", `${what}: refused, for it isn't on this device`); }
  ok((await ws.contents(await ws.stat("/d/e/x.txt"))) === undefined && (await ws.stat("/d/e/x.txt")).remote, "…and it is as it was");
  ok((await code(ws.create("/d/e/x.txt", { content: enc.encode("mine") }))) === "exists", "nothing is made over it");
  ok(String(await C.place(ws, VID, [{ path: "/d/e/x.txt", mark: { ...mark("d/e/x.txt"), v: "2".repeat(64) }, now: null }])) === "false", "listed where something is that the caller didn't see: no");
  await ws.create("/mine.txt", { content: enc.encode("mine") });
  ok(String(await C.place(ws, VID, [{ path: "/mine.txt", mark: mark("mine.txt"), now: null }, { path: "/mine.txt", mark: mark("mine.txt"), now: M.tokenOf(mark("mine.txt")) }, { path: "/ok.txt", mark: mark("ok.txt"), now: null }])) === "false,false,true", "never in the place of a file with contents; the others are");
  ok(String(await C.place(ws, VID, [{ path: "/mine.txt/y", mark: mark("mine.txt/y"), now: null }, { path: "/ok2.txt", mark: mark("ok2.txt"), now: null }])) === "false,true", "nor in a folder that is a file");

  // moved, deleted, put back
  await ws.rename("/d", "/f");
  ok((await ws.stat("/f/e/x.txt")).cloud.at === "d/e/x.txt", "a folder renamed takes its mark along, as it was");
  await ws.remove("/f");
  const t = (await ws.list("/", { recursive: true, trash: true })).find((e) => e.cloud?.at === "d/e/x.txt");
  ok(t.path.startsWith("/Trash/") && t.remote, "so does Trash");
  ok(!(await ws.list("/", { recursive: true })).some((e) => e.path.startsWith("/Trash")), "which only a list asked for it has");
  await ws.restore("/Trash/f");
  ok((await ws.stat("/f/e/x.txt")).cloud.at === "d/e/x.txt", "and what is put back has it still");

  // fetched
  const was = (await ws.stat("/f/e/x.txt")).cloud, id = (await ws.stat("/f/e/x.txt")).ident;
  ok(!(await C.install(ws, id, { ...was, v: "3".repeat(64) }, enc.encode("old"))), "contents of another version aren't put in");
  ok(await C.install(ws, id, was, enc.encode("one")), "those of its own are, wherever it is by now");
  const here = await ws.read("/f/e/x.txt");
  ok(dec.decode(here.content) === "one" && !here.entry.remote && here.entry.sha256 === here.entry.cloud.sha, "it is read as any other, and says what was fetched");
  ok(!(await C.install(ws, id, was, enc.encode("two"))) && dec.decode((await ws.read("/f/e/x.txt")).content) === "one", "a second answer changes nothing");
  await ws.write("/f/e/x.txt", enc.encode("edited"));
  ok((await ws.stat("/f/e/x.txt")).cloud?.sha === here.entry.sha256, "written, it still says what was fetched, until the sync has it in its record");
  await ws.duplicate("/f/e/x.txt");
  ok((await ws.list("/f/e")).filter((e) => e.cloud).length === 1, "a copy of it is a file of its own, without the mark");
  const [e1] = (await ws.list("/f/e")).filter((e) => e.cloud);
  ok(String(await C.mark(ws, [{ was: { id, path: "f/e/x.txt", trashed: false, mark: { ...e1.cloud, out: true } }, mark: null }])) === "false" && String(await C.mark(ws, [{ was: { id, path: "f/e/x.txt", trashed: false, mark: e1.cloud }, mark: null }])) === "true" && !(await ws.stat("/f/e/x.txt")).cloud, "its mark goes only if it is the one the caller saw");

  // let go of
  const s = await sha("/f/e/x.txt"), fid = (await ws.stat("/f/e/x.txt")).fid;
  ok(String(await C.letGo(ws, VID, [{ path: "/f/e/x.txt", sha: "0".repeat(64), mark: mark("f/e/x.txt") }])) === "false" && (await bytesOf(fid)), "contents changed since aren't let go of");
  ok(String(await C.letGo(ws, VID, [{ path: "/f/e/x.txt", sha: s, mark: mark("f/e/x.txt") }])) === "true" && !(await bytesOf(fid)), "those the volume has are, and the browser has room again");
  const g = await ws.stat("/f/e/x.txt");
  ok(g.remote && g.cloud.at === "f/e/x.txt" && g.size === 6 && g.sha256 === undefined, "the file stays listed, with its size");
  ok(String(await C.letGo(ws, VID, [{ path: "/f/e/x.txt", sha: s, mark: mark("f/e/x.txt") }, { path: "/n.ipynb", sha: s, mark: mark("n.ipynb") }])) === "false,false", "one that isn't here can't be");

  // the workspace's own limits, one place left to the person: the folders made on the way count, however deep, in one go as
  // one by one
  const all = async (w) => (await w.list("/", { recursive: true })).map((e) => e.path).sort().join();
  for (const [limits, paths, want, there] of [
    [{ maxEntries: 3 }, ["a", "d/b"], "true,all", "/a"], [{ maxEntries: 4 }, ["a", "d/b"], "true,true", "/a,/d,/d/b"],
    [{ maxEntries: 6 }, ["a/b/c/d", "e/f/g/h", "x"], "true,all,true", "/a,/a/b,/a/b/c,/a/b/c/d,/x"], [{ maxEntries: 6 }, ["a/b/c/d/e/f"], "all", ""],
    [{ maxFolderEntries: 3 }, ["a", "d/b", "c"], "true,true,full", "/a,/d,/d/b"], [{ maxFolderEntries: 4 }, ["a", "d/b", "c"], "true,true,true", "/a,/c,/d,/d/b"],
    [{ maxFolderEntries: 4 }, ["d/e/a", "d/e/b", "d/e/c", "d/x", "d/y", "d/z"], "true,true,true,true,true,full", "/d,/d/e,/d/e/a,/d/e/b,/d/e/c,/d/x,/d/y"],
  ]) {
    const w = await make("", 0, limits), did = String(await w.C.place(w.real, VID, paths.map((p) => ({ path: "/" + p, mark: mark(p), now: null })))), is = await all(w.real), mine = await code(w.real.create("/mine", { content: enc.encode("mine") }));
    ok(did === want && is === there && mine === "done", `${JSON.stringify(limits)}, ${paths} listed in one go: ${want}, and the person can still make one (${did}: ${is}; ${mine})`);
  }
  // …and that of a file's size; what the caller does with its buffer meanwhile isn't the file's
  {
    const w = await make("", 0, { maxFileBytes: 3 });
    await w.C.place(w.real, VID, ["big", "y"].map((p) => ({ path: "/" + p, mark: mark(p), now: null })));
    const put = async (p, b) => { const e = await w.real.stat("/" + p); return w.C.install(w.real, e.ident, e.cloud, b); };
    ok((await code(put("big", enc.encode("four")))) === "limit" && (await w.real.stat("/big")).remote, "contents larger than a file may be aren't put in");
    // (its entry known first: nothing is waited for between the call and the buffer's next use)
    const e = await w.real.stat("/y"), b = enc.encode("abc"), going = w.C.install(w.real, e.ident, e.cloud, b);
    b.set(enc.encode("def"));
    await going;
    const y = await w.real.read("/y"), hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(dec.decode(y.content))))].map((x) => x.toString(16).padStart(2, "0")).join("");
    ok(dec.decode(y.content) === "abc" && y.entry.sha256 === hash && y.entry.cloud.sha === hash, "a buffer used again as its contents are put in: what is there has the SHA-256 that is said of it");
  }

  // another account comes in just after the lock was had: nothing is written, the contents neither, and the same goes through
  // once these files are this page's again
  {
    const COUNT = "sagebrush-signed-in-count", was = localStorage.getItem(COUNT), { real: w, C } = await make("", 0), ME = "1".repeat(64), OTHER = "2".repeat(64);
    const mine = () => { localStorage.setItem(COUNT, `5 ${ME} 4`); w.filesOf = ME; w.seen = { n: 5, who: ME }; };
    const record = (id) => new Promise((yes, no) => { const r = w.main.transaction("notebooks").objectStore("notebooks").get(id); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
    const row = (id) => new Promise((yes, no) => { const r = w.ws.transaction("boards").objectStore("boards").get(id); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
    const at = (p) => ({ path: "/" + p, mark: mark(p), now: null }), is = (p) => w.stat("/" + p), gone = "9".repeat(64);
    mine();
    await C.place(w, VID, ["a.txt", "n.ipynb", "b.board.json", "u.txt"].map(at)), await w.create("/l.txt", { content: enc.encode("l") });
    const put = async (p, doc) => { const e = await is(p); return C.install(w, e.ident, e.cloud, enc.encode("new"), doc && { content: doc, text: () => enc.encode("new") }); };
    const refs = { n: (await is("n.ipynb")).ref, b: (await is("b.board.json")).ref }, all = async () => JSON.stringify([await w.list("/", { recursive: true }), !!(await record(refs.n)), !!(await row(refs.b))]);
    const { own, deleteNotebook } = w;
    let undone = 0;
    w.deleteNotebook = function (...a) { undone++; return deleteNotebook.apply(this, a); };
    for (const [what, f, done] of [
      ["listed", () => C.place(w, VID, [at("p.txt")]), async () => !!(await is("p.txt"))],
      ["a mark changed", async () => C.mark(w, [{ was: { id: (await is("a.txt")).ident, path: "a.txt", trashed: false, mark: (await is("a.txt")).cloud }, mark: { ...(await is("a.txt")).cloud, v: gone } }]), async () => (await is("a.txt")).cloud.v === gone],
      ["off the list", async () => C.unlist(w, VID, [{ path: "/u.txt", now: M.tokenOf((await is("u.txt")).cloud) }]), async () => !(await is("u.txt"))],
      ["let go of", async () => C.letGo(w, VID, [{ path: "/l.txt", sha: (await is("l.txt")).sha256, mark: mark("l.txt") }]), async () => !!(await is("l.txt")).remote],
      ["a file's contents put in", () => put("a.txt"), async () => !(await is("a.txt")).remote],
      ["a notebook's contents put in", () => put("n.ipynb", { mode: "python", cells: [] }), async () => !(await is("n.ipynb")).remote && !!(await record(refs.n))],
      ["a board's contents put in", () => put("b.board.json", { title: "b", nodes: [] }), async () => !(await is("b.board.json")).remote && !!(await row(refs.b))],
      ["a notebook made", () => w.create("/new.ipynb", { content: { cells: [] } }), async () => !!(await is("new.ipynb"))],
    ]) {
      const before = await all();
      let n = 0;
      undone = 0;
      w.own = function () { own.call(this); if (++n === 2) localStorage.setItem(COUNT, `6 ${OTHER} 5`); };
      const no = await code(f());
      delete w.own;
      // (its contents aren't written and taken back either)
      const as = (await all()) === before, back = undone;
      mine();
      const then = await code(f());
      ok(n >= 2 && no === "locked" && as && back === 0 && then === "done" && (await done()), `${what} as another account comes in: refused, nothing of it written (${no}, ${as}, ${back}); then ${then}`);
    }
    if (was === null) localStorage.removeItem(COUNT); else localStorage.setItem(COUNT, was);
  }

  // off the list
  ok(String(await C.unlist(ws, VID, [{ path: "/f/e/x.txt", now: "@no" }, { path: "/mine.txt", now: M.tokenOf(g.cloud) }])) === "false,false", "only one that isn't here goes off the list, with the mark the caller saw");
  ok(String(await C.unlist(ws, VID, [{ path: "/f/e/x.txt", now: M.tokenOf(g.cloud) }])) === "true" && !(await ws.stat("/f/e/x.txt")), "…and it does");
  return out;
}
