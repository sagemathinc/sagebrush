// ci: web-runner order=483 runner=bun
// The file browser's writes on a CoCalc project's files (web/workspace/project-files.ts, plan S7, milestone M2's first
// set): New folder, Rename and Move, and Move to Trash, over the S2 contract's fake (web/cocalc/fake-session.js), no
// browser. Offered only when the session can write and gives the verb; Rename and Trash carry the version the latest
// listing showed, so what changed elsewhere since is never moved; a name already taken is refused, never written over;
// every refusal of the project's file service is said in words; the writes not in this set stay refused.
//   bun web/workspace/test-project-files-writes.mjs
import { fakeSession, TRASH as PROJECT_TRASH_DIR } from "../cocalc/fake-session.js";
import { ProjectFiles, PROJECT_TRASH, said } from "./project-files.ts";
import { WorkspaceError } from "./api.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };
const refusal = async (p) => { try { await p; return { code: "none" }; } catch (e) { return { code: e?.code, message: String(e?.message ?? e), ws: e instanceof WorkspaceError }; } };
const POLL = { visible: 3600e3, hidden: 3600e3 };
const START = { "a.txt": "aaa", "b.txt": "bbb", "data/x.csv": "1,2\n", "deep/inner/z.txt": "z", "notes.ipynb": "{}" };
// (a project, and the browser's tree on it, its folders listed as the browser lists them, so their versions are recorded)
async function project(o = {}) {
  const fake = fakeSession({ files: START, ...o.session });
  const files = new ProjectFiles(o.fs ?? fake.files, { poll: POLL, write: o.write ?? true });
  await files.list("/", { recursive: true, open: new Set(["/data", "/deep", "/deep/inner"]) });
  return { fake, files };
}
const names = async (fake, dir = "") => (await fake.files.list(dir)).map((e) => e.name).filter((n) => !n.startsWith("."));

// ---- what's offered
{
  const { files } = await project({ write: false });
  ok(!files.writable && files.can.size === 0, "a session that can't write: no write offered");
  const { files: w } = await project();
  ok(w.writable && [...w.can].sort().join() === "mkdir,rename,trash", "a session that can write: New folder, Rename/Move and Trash offered", [...w.can]);
  const fake = fakeSession({ files: START });
  const partial = new ProjectFiles({ list: fake.files.list, read: fake.files.read, rename: fake.files.rename }, { poll: POLL, write: true });
  ok([...partial.can].join() === "rename", "only the verbs the session gives are offered", [...partial.can]);
  // (no write option at all, as M1's callers mount it: read-only)
  ok(new ProjectFiles(fake.files, { poll: POLL }).writable === false, "no write option: read-only, as before");
}

// ---- the writes not in this set, and every write when read-only: refused in words, the service never asked
{
  const { fake, files } = await project({ write: false });
  for (const v of ["mkdir", "rename", "remove", "createByPerson", "putFile", "duplicate", "restore", "discard", "emptyTrash"]) {
    const r = await refusal(files[v]("/a.txt", "/z.txt"));
    ok(r.code === "invalid" && /can't be changed here yet/.test(r.message), `read-only: ${v} refused, saying why`, r);
  }
  ok(!fake.calls.mkdir && !fake.calls.rename && !fake.calls.trash, "…and the project's service never asked to write", fake.calls);
  const { files: w } = await project();
  for (const v of ["createByPerson", "putFile", "duplicate", "restore", "discard", "emptyTrash"]) {
    const r = await refusal(w[v]("/a.txt", "/z.txt"));
    ok(r.code === "invalid", `writes on: ${v} (not in this set) still refused`, r);
  }
}

// ---- New folder
{
  const { fake, files } = await project();
  const e = await files.mkdir("/results");
  ok(e.path === "/results" && e.kind === "folder" && (await names(fake)).includes("results"), "New folder: made at the top", e);
  const sub = await files.mkdir("/data/runs");
  ok(sub.path === "/data/runs" && (await names(fake, "data")).includes("runs"), "New folder inside a folder", sub);
  const before = JSON.stringify(await names(fake));
  for (const taken of ["/results", "/a.txt"]) {
    const r = await refusal(files.mkdir(taken));
    ok(r.code === "exists" && /already taken/.test(r.message), `New folder on a taken name (${taken}) refused, never merged into or written over`, r);
  }
  ok(JSON.stringify(await names(fake)) === before, "…and nothing changed");
}

// ---- Rename and Move
{
  const { fake, files } = await project();
  const e = await files.rename("/a.txt", "/alpha.txt");
  ok(e.path === "/alpha.txt" && (await names(fake)).includes("alpha.txt") && !(await names(fake)).includes("a.txt"), "Rename a file", e);
  const m = await files.rename("/b.txt", "/data/b.txt");
  ok(m.path === "/data/b.txt" && (await names(fake, "data")).includes("b.txt") && !(await names(fake)).includes("b.txt"), "Move a file into a folder (Move to…, a drag)", m);
  const f = await files.rename("/deep", "/deeper");
  ok(f.path === "/deeper" && f.kind === "folder" && (await names(fake, "deeper/inner")).includes("z.txt"), "Rename a folder: what's inside moves with it", f);
}
{
  const { fake, files } = await project();
  const taken = await refusal(files.rename("/a.txt", "/b.txt"));
  ok(taken.code === "exists" && /“b\.txt” is already taken/.test(taken.message), "Rename onto a taken name refused, the other file never written over", taken);
  ok(new TextDecoder().decode((await fake.files.read("b.txt")).bytes) === "bbb" && (await names(fake)).includes("a.txt"), "…both files as they were");
  // (changed elsewhere since the browser's listing: the version it saw is stale)
  fake.touch("a.txt", "changed elsewhere");
  const stale = await refusal(files.rename("/a.txt", "/c.txt"));
  ok(stale.code === "conflict" && /changed elsewhere/.test(stale.message), "Rename of a file changed elsewhere since it was listed: refused (CONFLICT), saying so", stale);
  ok((await names(fake)).includes("a.txt") && !(await names(fake)).includes("c.txt"), "…and it wasn't moved");
  // (a listing again (the browser's refresh after the refusal) records the new version: then it renames)
  await files.list("/", { recursive: true, open: new Set() });
  ok((await files.rename("/a.txt", "/c.txt")).path === "/c.txt", "after the list is read again, the rename goes through");
  // (gone elsewhere)
  await fake.files.trash("b.txt");
  const gone = await refusal(files.rename("/b.txt", "/d.txt"));
  ok(gone.code === "missing" || gone.code === "conflict", "Rename of a file deleted elsewhere: refused, nothing made", gone);
  ok(!(await names(fake)).includes("d.txt"), "…no d.txt");
  // (a folder into itself)
  const into = await refusal(files.rename("/data", "/data/data2"));
  ok(into.code === "invalid" && /can't be used/.test(into.message), "a folder moved into itself: refused in words (BAD_PATH)", into);
}

// ---- Move to Trash
{
  const { fake, files } = await project();
  const t = await files.remove("/a.txt");
  ok(t.path === "/Trash/a.txt" && !(await names(fake)).includes("a.txt") && (await fake.files.list(PROJECT_TRASH)).some((e) => e.name === "a.txt"), "Move to Trash: into the project's .local/share/sagebrush/trash, shown as /Trash", t);
  ok(PROJECT_TRASH_DIR === PROJECT_TRASH + "/", "the browser's Trash is the contract's TRASH");
  // (a second item of the same name: the service names it apart; the browser shows where it went)
  fake.touch("a.txt", "again");
  await files.list("/", { recursive: true, open: new Set() });
  const t2 = await files.remove("/a.txt");
  ok(t2.path === "/Trash/a.txt (1)", "a second a.txt in Trash: kept apart, as the service named it", t2);
  const folder = await files.remove("/deep");
  ok(folder.path === "/Trash/deep" && folder.kind === "folder", "a folder to Trash", folder);
  // (changed elsewhere since listed: not trashed)
  fake.touch("b.txt", "edited in CoCalc");
  const stale = await refusal(files.remove("/b.txt"));
  ok(stale.code === "conflict", "Trash of a file changed elsewhere since it was listed: refused, saying so", stale);
  ok((await names(fake)).includes("b.txt"), "…and it's still there, with its new content");
}

// ---- every refusal of the service, in words (said), each through a real verb
{
  const cases = [
    ["OFFLINE", {}, /can't be reached \(offline\)/],
    ["AUTH_LAPSED", {}, /sign-in has lapsed; sign in again/],
    ["PROJECT_MOVING", { retryMs: 3000 }, /starting or moving; try again in 3 s/],
    ["PROJECT_NOT_RESIDENT", {}, /starting or moving; try again in a moment/],
    ["RATE_LIMITED", { retryMs: 1500 }, /too many changes at once; try again in 2 s/],
    ["ARCHIVED", {}, /archived; open it in CoCalc/],
    ["DISK_FULL", {}, /disk is full/],
    ["TOO_LARGE", {}, /too large/],
  ];
  for (const [code, extra, words] of cases) {
    const { fake, files } = await project();
    fake.fail(code, { times: 1, verbs: ["rename"], ...extra });
    const r = await refusal(files.rename("/a.txt", "/q.txt"));
    ok(r.ws && words.test(r.message) && r.message.startsWith("“a.txt”"), `${code}: said in words, naming the item`, r);
    ok((await names(fake)).includes("a.txt"), `${code}: nothing changed`);
  }
  {
    const { fake, files } = await project();
    fake.fail("DISK_FULL", { times: 1, verbs: ["mkdir"] });
    const r = await refusal(files.mkdir("/new"));
    ok(r.code === "storage" && /^Folder “new”: the project's disk is full/.test(r.message), "New folder on a full disk: said", r);
    fake.fail("OFFLINE", { times: 1, verbs: ["trash"] });
    const t = await refusal(files.remove("/a.txt"));
    ok(t.code === "busy" && /offline/.test(t.message) && (await names(fake)).includes("a.txt"), "Trash while offline: said, nothing moved", t);
  }
  {
    const { fake, files } = await project();
    fake.symlink("link.txt");
    await files.list("/", { recursive: true, open: new Set() });
    const r = await refusal(files.rename("/link.txt", "/l2.txt"));
    ok(r.code === "invalid" && /link \(symlink\)/.test(r.message), "a symlink: refused in words (SYMLINK)", r);
  }
  const passthrough = new WorkspaceError("exists", "kept as it is");
  ok(said(passthrough, "x") === passthrough, "said() passes a WorkspaceError through unchanged");
  ok(said({ code: "SOMETHING_NEW", message: "odd" }, "“a”").message === "“a”: odd", "an unknown code: its message, never silent");
}

// ---- Codex round 1 on #19484: what the person acted on, never what's at the path now
{
  // (#2, #3: a row's version is the one it was drawn with: a replacement listed since, or a list read that failed, never
  //  lets a rename or Trash act on the changed file)
  const { fake, files } = await project();
  const rowA = (await files.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/a.txt");
  fake.touch("a.txt", "replaced elsewhere");
  await files.list("/", { recursive: true, open: new Set() }); // (a refresh meanwhile: the new version recorded)
  const r = await refusal(files.rename("/a.txt", "/c.txt", { expect: { kind: rowA.kind, fid: rowA.fid } }));
  ok(r.code === "conflict" && (await names(fake)).includes("a.txt"), "#2: a rename begun on a row, the file replaced and listed since: refused, not moved", r);
  const rowB = (await files.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/b.txt");
  fake.touch("b.txt", "changed elsewhere");
  fake.fail("OFFLINE", { times: 1, verbs: ["list"] });
  await files.list("/", { recursive: true, open: new Set() }).catch(() => {});
  const t = await refusal(files.remove("/b.txt", rowB));
  ok(t.code === "conflict" && (await names(fake)).includes("b.txt"), "#3: Delete after a failed list read, the file changed: refused (the row's version), not trashed", t);
  // (no row, and the list's last read of that folder failed: refused, never a fresh read)
  fake.fail("OFFLINE", { times: 1, verbs: ["list"] });
  await files.list("/", { recursive: true, open: new Set() }).catch(() => {});
  const u = await refusal(files.rename("/b.txt", "/e.txt"));
  ok(u.code === "conflict" && (await names(fake)).includes("b.txt"), "#3: no row, the folder's last read failed: refused, not renamed", u);
  // (no row and no current record: refused, never a fresh read)
  const fresh = new ProjectFiles(fake.files, { poll: POLL, write: true });
  const n = await refusal(fresh.remove("/b.txt"));
  ok(n.code === "conflict" && /read the list again/.test(n.message), "a write with no row and no list read: refused, asking for the list to be read", n);
}
{
  // (#4: Undo moves back only the entry that moved, not a replacement made where it went)
  const { fake, files } = await project();
  const row = (await files.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/a.txt");
  const moved = await files.rename("/a.txt", "/data/a.txt", { expect: { kind: row.kind, fid: row.fid } });
  await fake.files.rename("data/a.txt", "elsewhere.txt");
  fake.touch("data/a.txt", "someone else's");
  const undo = await refusal(files.rename("/data/a.txt", "/a.txt", { expect: { kind: moved.kind, fid: moved.fid } }));
  ok(undo.code === "conflict" && (await names(fake, "data")).includes("a.txt") && !(await names(fake)).includes("a.txt"), "#4: Undo after the moved file was replaced: refused, the replacement left where it is", undo);
}
{
  // (#5: a folder made elsewhere between the check and mkdir is never taken over)
  const fake = fakeSession({ files: START });
  const racing = { ...fake.files, mkdir: async (path) => { fake.touch(path + "/their.txt", "theirs"); return fake.files.mkdir(path); } };
  const files = new ProjectFiles(racing, { poll: POLL, write: true });
  const r = await refusal(files.mkdir("/New folder"));
  ok(r.code === "exists" && /made elsewhere just now/.test(r.message), "#5: New folder racing another writer's folder of that name: refused, theirs left as it is", r);
  ok((await names(fake, "New folder")).includes("their.txt"), "…their file where they put it");
  // (#6: New folder here in a folder moved elsewhere since: refused, the old folder not made again)
  await fake.files.rename("data", "moved");
  const m = await refusal(files.mkdir("/data/New folder"));
  ok(m.code === "missing" && /the folder it was to go in is no longer there/.test(m.message) && !(await names(fake)).includes("data"), "#6: New folder in a folder gone since: refused, saying so, the folder not recreated", m);
}
{
  // (#7: the page's veto on Trash (an open document): asked, and a no refuses)
  const { fake, files } = await project();
  const row = (await files.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/notes.ipynb");
  for (const gate of [{ still: () => false }, { still: async () => false }, { recheck: () => false }]) {
    const r = await refusal(files.remove("/notes.ipynb", row, undefined, gate));
    ok(r.code === "conflict" && (await names(fake)).includes("notes.ipynb"), "#7: Trash with the page's veto " + Object.keys(gate)[0] + ": refused, not trashed", r);
  }
  let asked = 0;
  await files.remove("/notes.ipynb", row, undefined, { still: () => (asked++, true), recheck: () => (asked++, true) });
  ok(asked === 2 && !(await names(fake)).includes("notes.ipynb"), "…and with the page's yes, trashed", asked);
}
{
  // (#1: a project folder of its own named Trash is ordinary: its files read, never the project's Trash)
  const { fake, files } = await project({ session: { files: { ...START, "Trash/n.txt": "abc", ".local/share/sagebrush/trash/n.txt": "a" } } });
  const got = await files.readUpTo("/Trash/n.txt", 3).then((x) => new TextDecoder().decode(x.content), (e) => "error " + e?.code);
  ok(got === "abc", "#1: a file in the project's own Trash folder reads (not the project's Trash)", got);
  const readsBefore = fake.calls.read ?? 0, big = await refusal(files.readUpTo("/Trash/n.txt", 2));
  ok(big.code === "limit" && (fake.calls.read ?? 0) === readsBefore, "…and one over the bound is refused before it's read", { big, reads: fake.calls.read, readsBefore });
}
{
  // (#12: the refusals on the way to a move (the destination check, Move to's folders) said in words)
  const { fake, files } = await project();
  fake.fail("RATE_LIMITED", { times: 1, verbs: ["list"], retryMs: 3800 });
  const st = await refusal(files.stat("/data/b.txt"));
  ok(st.ws && /try again in 4 s/.test(st.message), "#12: the destination check rate-limited: said, with its retry", st);
  fake.fail("AUTH_LAPSED", { times: 1, verbs: ["list"] });
  const mv = await refusal(files.list("/", { recursive: true }));
  ok(mv.ws && /sign in again/.test(mv.message), "#12: Move to's folders with the sign-in lapsed: said, sign in again", mv);
}
{
  // (#13: a folder renamed whose read-back fails: returned as a folder, never guessed a file)
  const fake = fakeSession({ files: START });
  let after = false;
  const flaky = { ...fake.files, rename: async (...a) => { await fake.files.rename(...a); after = true; }, list: async (d) => { if (after) throw Object.assign(new Error("offline"), { code: "OFFLINE" }); return fake.files.list(d); } };
  const files = new ProjectFiles(flaky, { poll: POLL, write: true });
  const row = (await files.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/deep");
  const e = await files.rename("/deep", "/deeper", { expect: { kind: row.kind, fid: row.fid } });
  ok(e.kind === "folder" && e.path === "/deeper" && e.ref === null, "#13: a folder renamed, the read-back failing: still a folder", e);
}

// ---- Codex final round on #19484
{
  // (#2: the moved entry carries the version that moved, never the read-back's: a replacement there by the time it's
  //  read back (or with the read-back failing) is never what Undo moves)
  for (const how of ["replaced before the read-back", "read-back offline, then replaced"]) {
    const fake = fakeSession({ files: START });
    let afterRename = false;
    const fs = {
      ...fake.files,
      rename: async (...a) => {
        await fake.files.rename(...a);
        if (how === "replaced before the read-back") { await fake.files.rename("data/a.txt", "elsewhere.txt"); fake.touch("data/a.txt", "someone else's"); }
        afterRename = how !== "replaced before the read-back";
      },
      list: async (d) => { if (afterRename) { afterRename = false; throw Object.assign(new Error("offline"), { code: "OFFLINE" }); } return fake.files.list(d); },
    };
    const files = new ProjectFiles(fs, { poll: POLL, write: true });
    const row = (await files.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/a.txt");
    const moved = await files.rename("/a.txt", "/data/a.txt", { expect: { kind: row.kind, fid: row.fid } });
    if (how !== "replaced before the read-back") { await fake.files.rename("data/a.txt", "elsewhere.txt"); fake.touch("data/a.txt", "someone else's"); }
    await files.list("/", { recursive: true, open: new Set(["/data"]) });
    const undo = await refusal(files.rename("/data/a.txt", "/a.txt", { expect: { kind: moved.kind, fid: moved.fid } }));
    ok(undo.code === "conflict" && (await names(fake, "data")).includes("a.txt") && !(await names(fake)).includes("a.txt"), `#2 (final): Undo after the move, ${how}: refused, the replacement left`, undo);
  }
  {
    // (and with nothing replaced, Undo still goes through after a failed read-back: the version that moved is the file's)
    const fake = fakeSession({ files: START });
    let off = false;
    const fs = { ...fake.files, rename: async (...a) => { await fake.files.rename(...a); off = true; }, list: async (d) => { if (off) { off = false; throw Object.assign(new Error("offline"), { code: "OFFLINE" }); } return fake.files.list(d); } };
    const files = new ProjectFiles(fs, { poll: POLL, write: true });
    const row = (await files.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/a.txt");
    const moved = await files.rename("/a.txt", "/data/a.txt", { expect: { kind: row.kind, fid: row.fid } });
    const back = await files.rename("/data/a.txt", "/a.txt", { expect: { kind: moved.kind, fid: moved.fid } });
    ok(back.path === "/a.txt" && (await names(fake)).includes("a.txt"), "#2 (final): Undo of an unchanged move after a failed read-back: moved back", back);
  }
  {
    // (backlog: a folder made whose check afterwards fails (offline): made, not reported as not made)
    const fake = fakeSession({ files: START });
    let off = false;
    const fs = { ...fake.files, mkdir: async (p) => { await fake.files.mkdir(p); off = true; }, list: async (d) => { if (off) { off = false; throw Object.assign(new Error("offline"), { code: "OFFLINE" }); } return fake.files.list(d); } };
    const files = new ProjectFiles(fs, { poll: POLL, write: true });
    const e = await files.mkdir("/made");
    ok(e.path === "/made" && e.kind === "folder" && (await names(fake)).includes("made"), "a folder made, its check offline: reported made", e);
  }
}

console.log(failures ? `\n${failures} FAILED` : "\nall ok");
process.exit(failures ? 1 : 0);
