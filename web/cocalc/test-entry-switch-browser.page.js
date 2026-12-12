// The page for test-entry-switch-browser.mjs: the real notebook over the real CoCalc store on the fake project, wired
// as the CoCalc entry wires it, with real timers. Returns what the project's files and the editor hold.
import { createNotebook, WorkerKernel, CocalcProjectStore, fakeSession, wireEntryWrites } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PATH = "hw/lab1.ipynb";
const nbText = (src) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "c1", cell_type: "code", source: src, metadata: {}, outputs: [], execution_count: null }] });
const codeOf = (text) => { try { const c = JSON.parse(text).cells[0].source; return Array.isArray(c) ? c.join("") : c; } catch { return null; } };
const waitFor = async (f, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return true; await sleep(50); } return false; };

// (another notebook B: a minimal store the notebook can show, saving nowhere)
const otherStore = () => ({ load: async () => ({ name: "b", mode: "python", cells: [{ id: "b1", type: "code", code: "b = 1" }] }), save: async () => "saved", subscribe: () => () => {} });

async function setup() {
  const project = fakeSession({ projectId: "6a1d2c3b-0000-4000-8000-000000000001", files: { [PATH]: nbText("x = 1") } });
  const store = new CocalcProjectStore({ files: project.files, session: project.session, path: PATH });
  const root = document.body.appendChild(document.createElement("div"));
  const dialogRoot = document.body.appendChild(document.createElement("div"));
  const k = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  const nb = createNotebook(root, { kernel: k, reactive: false });
  const off = wireEntryWrites({ store, notebook: nb, root: dialogRoot, doc: document });
  await nb.attach(store);
  const type = (text) => { const c = nb.cells()[0]; c.ta.value = text; c.ta.dispatchEvent(new Event("input")); };
  const editor = () => nb.cells()[0]?.ta?.value;
  const file = async (p = PATH) => codeOf(new TextDecoder().decode((await project.files.read(p)).bytes));
  const button = (label) => [...dialogRoot.querySelectorAll(".sb-disk-changed button")].find((b) => b.textContent.startsWith(label));
  const done = () => { off(); store.close(); nb.destroy(); root.remove(); dialogRoot.remove(); };
  return { project, store, nb, type, editor, file, button, done };
}

window.run = async () => {
  const out = { queued: {} };
  // (queued edits: x = 2 written; x = 3 then x = 4 asked for within the 5 s spacing; A -> B; the file changed outside;
  //  back to A before the pending write is sent; then the question, and the choice)
  for (const choice of ["copy", "overwrite"]) {
    const t = await setup();
    t.type("x = 2");
    await waitFor(async () => (await t.file()) === "x = 2");
    t.type("x = 3"); await sleep(700);
    t.type("x = 4"); await sleep(700);
    await t.nb.attach(otherStore());
    t.project.touch(PATH, nbText("x = 333"));
    await t.nb.attach(t.store);
    const asked = await waitFor(() => !!t.button("Overwrite"), 12000);
    const res = { asked, editor: t.editor() };
    if (choice === "copy") {
      t.button("Save as copy").click();
      await waitFor(async () => (await t.project.files.list("hw")).some((x) => x.name.includes("my copy")));
      const name = (await t.project.files.list("hw")).find((x) => x.name.includes("my copy"))?.name;
      res.copy = name ? await t.file(`hw/${name}`) : null;
    } else {
      t.button("Overwrite").click();
      await waitFor(async () => (await t.file()) !== "x = 333", 8000);
    }
    res.file = await t.file();
    out.queued[choice] = res;
    t.done();
  }
  // (a Reload's discarded edits: a conflict resolved with Reload, then x = 3330 typed and undone to x = 333, A -> B -> A
  //  at once, then " + 1" appended: the file must become x = 333 + 1)
  {
    const t = await setup();
    t.type("x = 2");
    await waitFor(async () => (await t.file()) === "x = 2");
    t.project.touch(PATH, nbText("x = 333"));
    t.type("x = 5");
    await waitFor(() => !!t.button("Reload"), 12000);
    t.button("Reload").click();
    await waitFor(() => t.editor() === "x = 333");
    t.type("x = 3330"); await sleep(30); t.type("x = 333");
    await t.nb.attach(otherStore());
    await t.nb.attach(t.store);
    t.type(t.editor() + " + 1");
    await waitFor(async () => (await t.file()) === "x = 333 + 1" || (await t.file())?.includes("x = 2"), 15000);
    out.reload = { file: await t.file(), editor: t.editor() };
    t.done();
  }
  return out;
};
window.ready = true;
