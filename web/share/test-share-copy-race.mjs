// ci: web-runner order=185 runner=bun
// The reader's copy (web/share-client/view.ts), its makeCopy and CopyStore (their source, transpiled, with the page's
// own fetchChecked and folderOf), the real MemoryStore, a workspace with revision- and identity-checked writes that refuses a taken
// path, as the real one does.
//   - Another tab (the correctness review's B1-COPY-1): the revision a copy's later saves are based on is the one its creation wrote.
//     Another tab's write, made while the copy's data files are fetched or between the creation and its read, is never
//     written over: this tab's next save is a conflict, said, and the other tab's contents stay, whichever part of the
//     notebook it changed alone (its metadata, a cell's outputs, its language). With none (the control), or with only
//     the store's own envelope changed (a journal's mark, no new revision), every save is kept.
//   - What the copy writes (the test review's r3 pins): a data file whose bytes don't match the collection's SHA-256 isn't
//     written, and the reader is told (B3); a data file the reader already has there is kept (B4); a file already at
//     the copy's own path is kept, the copy going to "… (2).ipynb" (B9); the folder is one name made from the title,
//     never "." or ".." (B12); the copy holds none of the book's own id or revision (B10).
//   - Before the notebook makes way for another: what is typed as its last look saves is seen too, what was said yes to isn't
//     asked about twice, and text typed back to the book's own has nothing left to save.
//   bun web/share/test-share-copy-race.mjs
import { readFileSync } from "node:fs";
import * as tools from "../share-client/notebook-copy.ts";
import { MemoryStore } from "../notebook/stores.js";

let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };

const src = readFileSync(new URL("../share-client/view.ts", import.meta.url), "utf8");
const cut = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i); if (i < 0 || j < i) throw new Error(`view.ts: ${from} not found`); return src.slice(i, j); };
const T = new Bun.Transpiler({ loader: "ts" });
const code = T.transformSync(cut("  const fetchChecked = ", "  // (what a reader writes") + "\nreturn CopyStore;");
const folderOf = new Function(T.transformSync(cut("const folderOf = ", "\n\nasync function main()") + "\nreturn folderOf;"))();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

const doc = (text, title = "original") => ({ cells: [{ id: "c1", type: "code", code: text, outputs: [] }], mode: "python", metadata: { title } });
// (the stored record, as the workspace keeps one: the content and its envelope, which a write sets)
const entry = { kind: "notebook", ref: "ref1" };
const stored = (content, rev) => ({ entry, content: { ...structuredClone(content), id: "ref1", name: "ch", updated: Date.now(), rev }, rev });
const codeOf = (d) => d?.cells?.[0]?.code;
const DATA = "x,y\n1,2\n";

// competitor: "fetch" (while the data file is fetched) | "read" (between the creation and its read) | "meta", "outputs",
// "mode" (there, a change of the metadata, a cell's outputs or the language alone) | "mark" (there, the envelope alone:
// no new revision) | null.  o: { title, pre: {path: content}, served (the data file's bytes as served), first (the
// first edit's notebook), drops (the fields the store leaves out of a record) }
async function run(competitor, o = {}) {
  const files = new Map(), status = { textContent: "" }, created = [];
  const folder = folderOf(o.title ?? "Book"), path = `${folder}/ch.ipynb`;
  for (const [p, content] of Object.entries(o.pre ?? {})) files.set(p.replace("/Book", folder), p.endsWith(".ipynb") ? stored(content, 1) : { content, rev: 1 });
  let release, fetching;
  const held = new Promise((r) => (release = r)), asked = new Promise((r) => (fetching = r));
  let raced = false;
  const target = () => store.copy?.at ?? [...files.keys()].filter((k) => k.startsWith(folder + "/ch") && k.endsWith(".ipynb")).pop();
  const other = () => {
    const at = target(), row = files.get(at);
    if (competitor === "mark") files.set(at, { ...row, content: { ...row.content, unjournaled: true, j: 0, hash: "" }, rev: row.rev });
    else if (competitor === "meta") files.set(at, stored({ ...row.content, metadata: { title: "the other tab's" } }, row.rev + 1));
    else if (competitor === "outputs") files.set(at, stored({ ...row.content, cells: row.content.cells.map((c) => ({ ...c, outputs: [{ output_type: "stream", text: "the other tab's output" }] })) }, row.rev + 1));
    else if (competitor === "mode") files.set(at, stored({ ...row.content, mode: "sage" }, row.rev + 1));
    else files.set(at, stored(doc("the other tab's"), row.rev + 1));
    raced = true;
  };
  const ws = {
    async pathOf() { return competitor === "moved" ? folder + "/new.ipynb" : target(); },
    async stat(p) { return files.get(p); },
    async mkdir(p) { if (files.has(p)) throw new Error("exists"); files.set(p, { folder: true }); },
    async create(p, x) { if (files.has(p)) throw new Error(`${p} exists: a taken path is refused`); created.push([p, x.content]); files.set(p, p.endsWith(".ipynb") ? stored({ mode: "python", ...Object.fromEntries(Object.entries(x.content).filter(([k]) => !o.drops?.includes(k))) }, 1) : { content: x.content, rev: 1 }); return entry; },
    async read(p) {
      if (["read", "meta", "outputs", "mode", "mark"].includes(competitor) && !raced) other();
      const row = files.get(p);
      if (competitor === "replace") row.entry = { ...entry, ref: "other" };
      return { entry: row.entry, content: structuredClone(row.content), rev: row.rev };
    },
    async write(p, content, x) {
      const row = files.get(p);
      if (competitor === "swap") row.entry = { ...entry, ref: "other" };
      if (x.base !== row.rev || (x.expect && x.expect.ref !== row.entry.ref)) throw Object.assign(new Error("conflict"), { code: "conflict" });
      files.set(p, stored(content, row.rev + 1));
      return { rev: row.rev + 1 };
    },
  };
  const c = { manifest: { title: o.title ?? "Book", files: [{ path: "ch.ipynb" }, { path: "data.csv", sha256: await sha(DATA), size: new TextEncoder().encode(DATA).length }] } };
  const served = o.served ?? DATA;
  // (the collection's file server: the data file's bytes, held until the test lets them through)
  const fetchStub = async () => { fetching(); await held; return new Response(served); };
  const remembered = [];
  const CopyStore = new Function("tools", "MemoryStore", "workspace", "folderOf", "c", "NOTEBOOK", "fetch", "fileUrl", "hex", "remember", "yours", "textOf", "$", "keyOf", "gh", "copies", "store", code)(
    tools, MemoryStore, async () => ws, folderOf, c, /\.ipynb$/i, fetchStub, (f) => "https://files.example/" + f.sha256, hex,
    (k, at) => remembered.push([k, at]), () => {},
    (d) => JSON.stringify(d.cells.map((x) => x.code)), () => status, (f) => f.path,
    // (a shared collection's page: no GitHub repository; no copy from before; the store isn't the page's own)
    null, () => ({}), null,
  );
  const store = new CopyStore(doc("the book's"), { path: "ch.ipynb" }, null, true);
  const first = store.save(o.first ?? doc("first edit"));
  // (the data file's fetch, or the save's end where nothing is fetched: the reader already has the file, B4)
  await Promise.race([asked, first]);
  if (competitor === "fetch") other();
  release();
  await first;
  const afterFirst = status.textContent;
  status.textContent = "";
  if (competitor === "moved") {
    files.set(folder + "/new.ipynb", stored(doc("first edit", "changed elsewhere"), 2));
    files.set(path, { ...stored(doc("other file"), 1), entry: { ...entry, ref: "other" } });
  }
  await store.save(doc("next edit"));
  const at = store.copy?.at ?? path, row = files.get(at);
  return { files, created, path, at, row, final: codeOf(row?.content), title: row?.content.metadata?.title, rev: row?.rev, afterFirst, afterNext: status.textContent, copy: store.copy, remembered, data: files.get(`${folder}/data.csv`) };
}
const bytes = (d) => (d?.content instanceof Uint8Array ? new TextDecoder().decode(d.content) : typeof d?.content === "string" ? d.content : null);

// ---- another tab
{
  const r = await run(null);
  ok(r.final === "next edit" && r.rev === 2, `no other tab: both edits are kept in the copy (${r.final}, rev ${r.rev})`);
  ok(r.copy?.rev === 2 && r.copy?.at === "/Book/ch.ipynb" && !r.afterFirst && !r.afterNext, `and nothing is said (${JSON.stringify([r.afterFirst, r.afterNext])})`);
  ok(bytes(r.data) === DATA && r.remembered.length === 1, "the data file is copied beside it, its bytes checked, and the copy remembered");
}
for (const when of ["replace", "swap"]) {
  const r = await run(when);
  ok(r.final === "first edit" && /another tab/.test(r.afterNext), `a different notebook with the same text and revision before ${when === "replace" ? "the first read" : "the write lock"} is left alone`);
}
{
  const r = await run("moved");
  const there = r.files.get("/Book/new.ipynb").content;
  ok(r.final === "other file" && there.metadata.title === "changed elsewhere" && /another tab/.test(r.afterNext),
    "a move and an edit to metadata alone leave both notebooks intact and report a conflict");
}
for (const when of ["fetch", "read"]) {
  const what = when === "fetch" ? "while the data file is fetched" : "between the creation and its read";
  const r = await run(when);
  ok(r.final === "the other tab's", `another tab's write ${what} stays: the next edit doesn't write over it (${r.final})`);
  ok(/another tab/.test(r.afterNext), `the next edit is said not saved (${JSON.stringify(r.afterNext)})`);
  ok(when === "fetch" ? r.copy?.rev === 1 && r.afterFirst === "" : r.copy === null && /another tab/.test(r.afterFirst), `the base is the creation's revision, ${when === "fetch" ? "1, not the other tab's" : "not adopted: the first edit's save is said too"} (${JSON.stringify(r.copy && { rev: r.copy.rev })})`);
  ok(r.data && r.remembered.length === 1, "the data file is still copied and the copy remembered (a reload opens it)");
}
{
  const r = await run("meta");
  ok(r.final === "first edit" && r.title === "the other tab's", `another tab's change of the metadata alone, between the creation and its read, stays: the next edit doesn't write over it (${r.final}, ${r.title})`);
  ok(r.copy === null && /another tab/.test(r.afterFirst) && /another tab/.test(r.afterNext), `…not adopted, and said (${JSON.stringify([r.afterFirst, r.afterNext])})`);
}
{
  // (B19: the cells' outputs are the notebook's too)
  const r = await run("outputs");
  const outs = r.row?.content.cells?.[0]?.outputs ?? [];
  ok(r.final === "first edit" && outs.some((x) => /the other tab's output/.test(x.text)), `another tab's change of a cell's outputs alone stays: its outputs are there, the next edit doesn't write over them (${JSON.stringify(outs)})`);
  ok(r.copy === null && /another tab/.test(r.afterFirst) && /another tab/.test(r.afterNext), `…not adopted, and said (${JSON.stringify([r.afterFirst, r.afterNext])})`);
}
{
  // (B20: and its language)
  const r = await run("mode");
  ok(r.final === "first edit" && r.row?.content.mode === "sage", `another tab's change of the language alone stays: still Sage, the next edit doesn't write over it (${r.row?.content.mode})`);
  ok(r.copy === null && /another tab/.test(r.afterFirst) && /another tab/.test(r.afterNext), `…not adopted, and said (${JSON.stringify([r.afterFirst, r.afterNext])})`);
}
{
  const r = await run("mark");
  ok(r.final === "next edit" && r.title === "original" && r.copy?.rev === 2 && !r.afterFirst && !r.afterNext, `the store's own envelope changed alone (a journal's mark, no new revision): the copy is adopted, both edits kept (${r.final}, rev ${r.copy?.rev})`);
}

// ---- what the copy writes
{
  // (B3: the bytes are checked against the collection's SHA-256 before anything of them is written)
  const r = await run(null, { served: "x,y\n9,9\n" });
  ok(r.data === undefined, `a data file whose bytes don't match the collection's SHA-256 isn't written into the reader's files (${JSON.stringify(bytes(r.data))})`);
  ok(/couldn't be saved: data\.csv could not be loaded/.test(r.afterFirst), `…and the reader is told (${JSON.stringify(r.afterFirst)})`);
}
{
  // (B4: the reader's own file at a data file's path is theirs)
  const r = await run(null, { pre: { "/Book": null, "/Book/data.csv": "the reader's own data" } });
  ok(bytes(r.data) === "the reader's own data", `a data file the reader already has there is kept, never written over (${JSON.stringify(bytes(r.data))})`);
  ok(r.copy?.at === "/Book/ch.ipynb" && r.final === "next edit" && !r.afterFirst, `…and the copy is made beside it (${r.copy?.at}, ${JSON.stringify(r.afterFirst)})`);
}
{
  // (B9: a file already at the copy's own path is kept: the copy is "… (2).ipynb")
  const r = await run(null, { pre: { "/Book": null, "/Book/ch.ipynb": doc("the reader's own ch") } });
  ok(r.copy?.at === "/Book/ch (2).ipynb" && r.final === "next edit" && !r.afterFirst, `with a file already at /Book/ch.ipynb, the copy goes to "/Book/ch (2).ipynb" (${r.copy?.at}, ${JSON.stringify(r.afterFirst)})`);
  ok(codeOf(r.files.get("/Book/ch.ipynb")?.content) === "the reader's own ch" && r.files.get("/Book/ch.ipynb")?.rev === 1, `…and the file already there is unchanged (${codeOf(r.files.get("/Book/ch.ipynb")?.content)})`);
}
{
  // (B12: one folder made from the title: a name, never a path; "." and ".." aren't names)
  const cases = [["Book", "/Book"], ["a/b/../c", "/a b .. c"], ["../../etc", "/.. .. etc"], ["Hello, World! (2024)", "/Hello World 2024"], ["..", "/Shared"], [".", "/Shared"], ["", "/Shared"], ["!!!", "/Shared"], ["/", "/Shared"], ["Ünïcode Bücher", "/Ünïcode Bücher"]];
  const bad = cases.filter(([t, want]) => folderOf(t) !== want).map(([t, want]) => [t, folderOf(t), want]);
  ok(bad.length === 0, `the folder from a title with /, .., punctuation or nothing: one name (${bad.length ? JSON.stringify(bad) : cases.map(([t, w]) => `${JSON.stringify(t)} → ${w}`).join(", ")})`);
  const long = folderOf("x".repeat(59) + " " + "y".repeat(40));
  ok(long.length <= 61 && !long.endsWith(" ") && /^\/[^/]+$/.test(long), `at most 60 characters, no space left at its end (${JSON.stringify(long)})`);
  const r = await run(null, { title: ".." });
  ok(r.copy?.at === "/Shared/ch.ipynb" && !r.afterFirst, `a collection titled ".." is copied to /Shared, not to a path no workspace can hold (${r.copy?.at}, ${JSON.stringify(r.afterFirst)})`);
}
{
  // (B10: the copy is the reader's: none of the book's own id or revision in what is created)
  const r = await run(null, { first: { ...doc("first edit"), id: "the-book's-id", rev: 7 } });
  const nb = r.created.find(([p]) => p.endsWith(".ipynb"))?.[1];
  ok(nb && !("id" in nb) && !("rev" in nb) && codeOf(nb) === "first edit", `the copy is created without the book's id or revision (${JSON.stringify(nb && Object.keys(nb))})`);
}
{
  // (a copy made again from a copy the notebook page saved: the page's document still holds the store's own fields, the
  // autosave's id among them, and the store leaves them out of the new record. The fields as IdbStore.save lists them,
  // so one added there and not here fails)
  const save = /const \{ ([^}]*), \.\.\.plain \} = doc;/.exec(readFileSync(new URL("../notebook/stores.js", import.meta.url), "utf8"));
  const own = (save?.[1] ?? "").split(",").map((x) => x.split(":")[0].trim()).filter(Boolean);
  ok(own.includes("historyAutosaveId") && own.includes("j"), `(the store's own fields: ${own.join(", ")})`);
  const said = [];
  for (const k of own) {
    const r = await run(null, { first: { ...doc("first edit"), [k]: "kept by the page" }, drops: own });
    if (r.afterFirst || r.final !== "next edit") said.push([k, r.afterFirst, r.final]);
  }
  ok(said.length === 0, `a copy whose document holds one of them is made, and the next edit is saved (${JSON.stringify(said)})`);
}
// ---- before the notebook makes way for something else
{
  const page = T.transformSync(cut("  const fetchChecked = ", "  // (what a reader writes") + "\n  let copying;\n" + cut("  mineBtn.onclick = async () => {", "  // (a notebook published with") + "\nreturn { CopyStore, mayLeave, stayed, use: (s) => { store = s; } };");
  /** A page with one notebook open. `refused`: why its files don't open; `answers`: to each question, in order. */
  const opened = (o = {}) => {
    const p = { asked: [], went: [], text: "the book's", lastSaved: "the book's", refused: "signed out", status: { textContent: "" }, stat: async () => undefined, saves: null, copies: {}, ...o };
    const queue = []; // (what the notebook has sent to its store)
    const nb = {
      snapshot: () => doc(p.text),
      flush() { if (p.text !== p.lastSaved) { p.lastSaved = p.text; queue.push(p.store.save(doc(p.text))); } },
      async saved() { nb.flush(); await Promise.all(queue); },
    };
    const files = new Map();
    const ws = { pathOf: async (_, ref) => p.pathOf ? p.pathOf(ref) : [...files.keys()][0], stat: (q) => p.stat(q, files), mkdir: async () => {}, create: async (q, x) => { files.set(q, { ...stored(x.content, 1), ref: "ref1" }); return entry; }, read: async (q) => files.get(q),
      write: async (q, content) => { if (p.refused) throw new Error(p.refused); const rev = files.get(q).rev + 1; files.set(q, { ...stored(content, rev), ref: "ref1" }); return { rev }; } };
    const mineBtn = {}, f = { path: "ch.ipynb" };
    const workspace = async () => { await p.saves?.(); return p.refused ? null : ws; };
    const made = new Function("tools", "MemoryStore", "workspace", "folderOf", "c", "NOTEBOOK", "remember", "yours", "textOf", "$", "keyOf", "gh", "copies", "store", "nb", "current", "confirm", "mineBtn", "location", "shut", "gone", "locked", page)(
      { ...tools, openCopy: (ref) => p.went.push(ref) }, MemoryStore, workspace, folderOf, { manifest: { title: "Book", files: [f] } }, /\.ipynb$/i, (k, at, ref) => { p.copies[k] = at; p.copies["@" + k] = ref; }, () => {}, (d) => JSON.stringify(d.cells.map((x) => x.code)), () => p.status, (x) => x.path, null, () => p.copies, null, nb, f,
      (says) => { p.asked.push(says); return p.answers.shift() ?? false; }, mineBtn, { set href(x) { p.went.push(x); } }, "signed out", "", true);
    p.store = new made.CopyStore(doc(p.text), f, null, !p.missing);
    p.store.missing = p.missing;
    made.use(p.store);
    return Object.assign(p, { flush: nb.flush, mayLeave: made.mayLeave, stayed: made.stayed, mine: () => mineBtn.onclick(), files });
  };
  // The chapter opened while the reader's files were locked. Sign in before the save is retried.
  for (const state of ["there", "trashed", "gone"]) {
    const path = "/Book/ch.ipynb", old = state === "trashed" ? "/Trash/ch.ipynb" : path;
    const target = state === "there" ? "/Book/ch (2).ipynb" : path;
    let attempts = 0;
    const p = opened({ answers: [], copies: { "ch.ipynb": path, "@ch.ipynb": "old" },
      saves: async () => { if (++attempts === 2) p.refused = ""; },
      pathOf: ref => ref === "old" && state !== "gone" ? old : undefined,
      stat: async q => q === old && state !== "gone" ? { kind: "notebook", path: q, ref: "old", trashed: state === "trashed" } : undefined });
    p.store.hiddenCopy = "old";
    p.text = "typed while signed out";
    const may = await p.mayLeave();
    ok(may && !p.asked.length && !p.store.unsaved && p.files.size === 1 && codeOf(p.files.get(target)?.content) === p.text &&
      p.copies["ch.ipynb"] === target && p.copies["@ch.ipynb"] === "ref1",
      `after signing back in with the previous copy ${state}, the reader's edits are saved separately before leaving`);
  }
  {
    const p = opened({ refused: "", copies: { "ch.ipynb": "/Book/ch.ipynb", "@ch.ipynb": "newer" } });
    p.store.hiddenCopy = "old";
    await p.store.save(doc("typed while signed out"));
    ok(p.store.unsaved && !p.files.size && p.copies["@ch.ipynb"] === "newer", "a different missing copy remembered meanwhile is never replaced on sign-in");
  }
  {
    const path = "/Book/ch.ipynb";
    const p = opened({ refused: "", copies: { "ch.ipynb": path, "@ch.ipynb": "latest" },
      pathOf: ref => ref === "latest" ? path : undefined,
      stat: async q => q === path ? { kind: "notebook", path, ref: "latest" } : undefined });
    p.store.copy = { entry: { kind: "notebook", path, ref: "old" } };
    await p.mine();
    ok(p.went.join() === "latest" && !p.files.size && p.copies["@ch.ipynb"] === "latest", "an older tab follows the new reference without creating another file");
  }
  {
    const p = opened({ refused: "", copies: { "ch.ipynb": "/Book/ch.ipynb", "@ch.ipynb": "deleted" } });
    await p.mine();
    ok(!p.went.length && !p.files.size && p.copies["@ch.ipynb"] === "deleted" && /gone/.test(p.status.textContent), "Open my copy cannot silently recreate a deleted notebook");
  }
  {
    // The workspace is asked for again on creation, after the first lookup found nothing.
    let n = 0;
    const path = "/Book/new.ipynb";
    const p = opened({ refused: "", saves: async () => {
      if (++n === 2) p.copies = { "ch.ipynb": path, "@ch.ipynb": "winner" };
    }, pathOf: ref => ref === "winner" ? path : undefined,
      stat: async q => q === path ? { kind: "notebook", path, ref: "winner" } : undefined });
    await p.mine();
    ok(p.went.join() === "winner" && !p.files.size && p.copies["@ch.ipynb"] === "winner", "a copy made between lookup and creation wins too");
  }
  for (const later of ["typed while copying", "the book's"]) {
    let n = 0;
    const p = opened({ refused: "", missing: "old", copies: { "ch.ipynb": "/Book/ch.ipynb", "@ch.ipynb": "old" },
      saves: async () => {
        if (++n !== 2) return;
        p.text = later;
        p.flush();
        await Promise.resolve();
      } });
    p.text = "edited before pressing";
    await p.mine();
    ok(p.went.join() === "ref1" && !p.asked.length && codeOf(p.files.get("/Book/ch.ipynb")?.content) === later,
      `Make a new copy keeps the change made while waiting, even a revert: ${later}`);
  }
  for (const when of [1, 2]) {
    let n = 0;
    const path = "/Book/new.ipynb";
    const p = opened({ refused: "", missing: "old", answers: [false], copies: { "ch.ipynb": "/Book/ch.ipynb", "@ch.ipynb": "old" },
      saves: async () => { if (++n === when) p.copies = { "ch.ipynb": path, "@ch.ipynb": "winner" }; },
      pathOf: ref => ref === "winner" ? path : undefined,
      stat: async q => q === path ? { kind: "notebook", path, ref: "winner" } : undefined });
    p.text = "edited before pressing";
    await p.mine();
    ok(!p.went.length && !p.files.size && p.asked.length === 1 && p.store.unsaved && p.copies["@ch.ipynb"] === "winner",
      `another tab wins ${when === 1 ? "before lookup" : "during creation"}: ask before leaving the unsaved edits`);
  }
  {
    let n = 0;
    const p = opened({ answers: [], saves: async () => { if (++n === 2) { p.refused = ""; p.text += " and more"; } } });
    p.text = "typed";
    const may = await p.mayLeave();
    ok(may && !p.asked.length && codeOf(p.files.get("/Book/ch.ipynb")?.content) === "typed and more", `typed in as what was typed before is being saved: saved too before the notebook goes (${codeOf(p.files.get("/Book/ch.ipynb")?.content)})`);
  }
  {
    const p = opened({ answers: [true, false, false] });
    p.text = "typed";
    const first = await p.mayLeave(), again = await p.mayLeave();
    ok(first && again && p.asked.length === 1, `told that it may go: not asked again as it goes (${p.asked.length})`);
    p.text = "typed, and more";
    const more = await p.mayLeave();
    ok(!more && p.asked.length === 2, `…but asked about what is typed after that (${p.asked.length})`);
  }
  {
    const p = opened({ answers: [true, false] });
    p.text = "typed";
    await p.mayLeave();
    p.stayed();
    const again = await p.mayLeave();
    ok(!again && p.asked.length === 2, `…and it stayed after all, as what was to open couldn't be: asked the next time (${p.asked.length})`);
  }
  {
    const p = opened({ answers: [true] });
    p.text = "typed";
    const both = await Promise.all([p.mayLeave(), p.mayLeave()]);
    ok(both.every(Boolean) && p.asked.length === 1, `two things pressed one after the other: asked once (${p.asked.length})`);
  }
  {
    const p = opened({ answers: [] });
    p.text = "typed";
    await p.mayLeave();
    const was = p.store.unsaved, said = p.status.textContent, n = p.asked.length;
    p.text = "the book's";
    const may = await p.mayLeave();
    ok(was && /couldn't be saved/.test(said) && may && !p.store.unsaved && p.asked.length === n && p.status.textContent === "", `what couldn't be saved is taken back by hand: nothing is asked, and it isn't said any more (${JSON.stringify([p.asked.length - n, p.status.textContent])})`);
  }
  {
    // ("Open my copy", with something typed as the copy is looked for, which can't be saved)
    const p = opened({ answers: [], refused: "", copies: { "ch.ipynb": "/Book/mine.ipynb" }, stat: async (q, files) => { if (q !== "/Book/mine.ipynb") return files.get(q); p.refused = "signed out"; p.text = "typed"; return { kind: "notebook", path: q, ref: "ref9" }; } });
    await p.mine();
    ok(!p.went.length && p.asked.length === 1, `"Open my copy", typed in as the copy is looked for: asked before it opens (${JSON.stringify([p.went, p.asked.length])})`);
  }
  {
    let n = 0;
    const p = opened({ answers: [true], refused: "", copies: { "ch.ipynb": "/Book/mine.ipynb" }, saves: async () => { if (++n > 1) p.refused = "signed out"; }, stat: async (q, files) => (q === "/Book/mine.ipynb" ? {} : files.get(q)) });
    p.text = "typed";
    await p.mine();
    ok(!p.went.length && p.asked.length === 1 && p.store.unsaved, `…and where that copy can't be opened after all, what isn't saved is still asked about on leaving (${JSON.stringify([p.went, p.asked.length, p.store.unsaved])})`);
  }
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
