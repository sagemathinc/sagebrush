// The page for test-attachment-save.mjs: a notebook saved through the real journal store (IndexedDB), each edit changing
// only a Markdown cell's attachments, then released and loaded again by a new store.
import { W, N, H, createNotebook, WorkerKernel, browserLocation, fileTools } from "./all.js";

const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const svg = (fill) => btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="${fill}"/></svg>`);
const md = (att) => ({ id: "c", type: "markdown", code: "![x](attachment:x.svg) ![y](attachment:y.svg)", attachments: att });

window.run = async () => {
  // (the journal turns on only with a writer for each kind it holds)
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "attachment-save", mainName: "attachment-save-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const red = { "x.svg": { "image/svg+xml": svg("red") } };
  // (each: the attachments before, and after an edit that changes only them)
  const cases = [
    ["the bytes replaced in place", red, { "x.svg": { "image/svg+xml": svg("blue") } }],
    ["the MIME type changed", red, { "x.svg": { "image/png": svg("red") } }],
    ["a second attachment added, the first kept", red, { ...red, "y.svg": { "image/svg+xml": svg("green") } }],
    ["one of two removed, the other kept", { ...red, "y.svg": { "image/svg+xml": svg("green") } }, red],
    ["one replaced while the other stays", { ...red, "y.svg": { "image/svg+xml": svg("green") } }, { ...red, "y.svg": { "image/svg+xml": svg("blue") } }],
  ];
  const out = [];
  for (const [what, from, to] of cases) {
    const id = crypto.randomUUID();
    let st = new Kit.JournalStore(w.main, hdb, id, { name: "attachments", mode: "python", cells: [md(from)] }, H);
    await st.load();
    const before = await get(w.main, "notebooks", id);
    const answer = await st.save({ ...before, cells: [md(to)], baseRev: before.rev });
    const saved = await get(w.main, "notebooks", id);
    await st.release();
    st = new Kit.JournalStore(w.main, hdb, id, null, H);
    const reloaded = await st.load();
    await st.release();
    out.push({ what, answer: answer?.saved ?? answer, want: to, saved: saved.cells[0].attachments, reloaded: reloaded.cells[0].attachments });
  }
  // Establish the journal first, then seed the raw PNG directly while the editor is closed.
  const path = "/raw.ipynb", address = "browser:" + path;
  const doc = { name: "raw", mode: "python", cells: [
    { id: "intro", type: "markdown", code: "Intro" },
    { id: "methods", type: "markdown", code: "Methods" },
    { id: "raw", type: "raw", code: "See image.png", metadata: { tags: ["keep"] } },
  ] };
  const id = (await w.create(path, { content: doc })).ref;
  const store = () => new Kit.JournalStore(w.main, hdb, id, null, H);
  const seed = store();
  await seed.load();
  await seed.release();
  const blue = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC";
  doc.cells[2].attachments = { "image.png": { "image/png": blue } };
  await w.write(path, doc, { base: (await w.read(path)).rev });
  const kernel = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  kernel.start();
  const st = store();
  const nb = createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
  await nb.attach(st);
  const stored = () => get(w.main, "notebooks", id);
  const before = await stored();
  const raw = { writer: st.writer, png: before.cells[2].attachments?.["image.png"]?.["image/png"] === blue, requests: 0 };
  const channel = new BroadcastChannel("sagebrush-nb-writer:" + id);
  channel.onmessage = ({ data }) => {
    if (data.t !== "write") return;
    raw.requests++;
    channel.postMessage({ t: "failed", req: data.req });
  };
  const location = browserLocation(w);
  const tools = fileTools({ locations: () => [location], author: () => ({ kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null }) });
  const read = await tools.call("read", { path: address });
  const view = read.text.split("\n").filter(l => /^\s+\d+\t/.test(l)).map(l => l.replace(/^\s+\d+\t/, "")).join("\n");
  const expected_revision = /\(revision (sha256:[0-9a-f]{16})\)/.exec(read.text)?.[1];
  const content = view.replace("Intro", "Heading").replace("Methods", "Analysis");
  for (const how of ["edit", "write"]) {
    const args = how === "edit" ? { old_string: view, new_string: content } : { content };
    const result = await tools.call(how, { path: address, expected_revision, ...args });
    raw[how] = { error: result.isError, text: result.text, unchanged: JSON.stringify(await stored()) === JSON.stringify(before) };
  }
  channel.close();
  nb.destroy();
  await st.release();
  // The same revision is still current. Without attributed history, closing
  // the editor makes the lossless direct store available again.
  if (!location.caps.history) {
    const retry = await tools.call("write", { path: address, expected_revision, content });
    const after = await stored();
    raw.retry = !retry.isError && after.cells[0].code === "Heading" && after.cells[1].code === "Analysis" &&
      after.cells[2].id === "raw" && after.cells[2].metadata?.tags?.[0] === "keep" && after.cells[2].attachments?.["image.png"]?.["image/png"] === blue;
    raw.reply = retry.text;
  }
  window.rawResults = raw;
  return out;
};
window.ready = true;
