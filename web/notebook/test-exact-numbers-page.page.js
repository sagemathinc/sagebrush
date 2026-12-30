// The page for test-exact-numbers-page.mjs: one notebook file with NaN, through what a notebook goes through.
import { W, N, H, IP, ON, OH, createNotebook, olderNotebook, WorkerKernel, fakeSession, CocalcProjectStore, MemoryPatchStore } from "./all.js";

const J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAN = { v: [9007199254740992, null, null], s: "NaN" };
const FILE = `{"cells": [
 {"cell_type": "code", "id": "a", "metadata": {"k": -Infinity}, "source": ["run"], "execution_count": 1, "outputs": [
  {"output_type": "display_data", "metadata": {"m": 1e400}, "data": {"application/json": {"v": [9007199254740993, NaN, Infinity], "s": "NaN"}}}]},
 {"cell_type": "code", "id": "b", "metadata": {}, "source": ["x = 1"], "execution_count": null, "outputs": []}],
"metadata": {"w": NaN, "kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}, "language_info": {"name": "python"}},
"nbformat": 4, "nbformat_minor": 5}`;
// (what a file has of the numbers: its cell's, its output's metadata's, its output's value's and the notebook's)
const ALL = { k: "-Infinity", m: "1e400", v: "9007199254740993,NaN,Infinity", w: "NaN" };
const seen = (text) => {
  const t = text.replace(/\s+/g, " "), one = (re) => re.exec(t)?.[1].replaceAll(" ", "") ?? null;
  return { k: one(/"k": ([^,} ]+)/), m: one(/"m": ([^,} ]+)/), v: one(/"v": \[ ?([^\]]*?) ?\]/), w: one(/"w": ([^,} ]+)/) };
};
const clean = (text) => !text.includes('"numbers"') && !text.includes("sagebrush-number-");

window.run = async () => {
  const k = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  k.execute = (code, opts, sink) => { sink.start(); sink.display({ "application/json": NAN }, {}); sink.done(1, {}); };
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "exact", mainName: "exact-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const idb = { IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore };
  const Kit = N.journalClasses(idb), OldKit = ON.journalClasses(idb);
  const id = crypto.randomUUID(), out = {};
  const client = async (initial, old = false) => {
    const st = new (old ? OldKit : Kit).JournalStore(w.main, hdb, id, initial, old ? OH : H);
    const root = document.body.appendChild(document.createElement("div"));
    const nb = (old ? olderNotebook : createNotebook)(root, { kernel: k, reactive: false });
    await nb.attach(st);
    const type = async (i, text) => { const c = nb.cells()[i]; c.ta.value = text; c.ta.dispatchEvent(new Event("input")); await sleep(20); await nb.saved(); };
    return { nb, st, root, type, text: () => IP.toIpynb(nb.snapshot()), done: async () => { await nb.saved(); nb.destroy(); await st.release(); root.remove(); } };
  };
  const row = (what, text, want, more = true) => { const got = seen(text); out[what] = { ok: J(got) === J(want) && clean(text) && more, got: { got, more, text: clean(text) ? undefined : text } }; };

  let t = await client(IP.fromFile("nan.ipynb", FILE));
  row("opened: every number in the file", t.text(), ALL);
  await t.type(1, "x = 2");
  row("another cell edited and saved", t.text(), ALL, t.text().includes("x = 2"));
  await t.done();

  t = await client(null);
  row("reopened from its record", t.text(), ALL, t.text().includes("x = 2"));
  const synced = t.nb.snapshot(), rev = 1000, changed = structuredClone(synced);
  changed.cells[1].code = "x = 3";
  t.nb.applyRemote({ ...structuredClone(synced), rev }, true);
  t.nb.applyRemote({ ...changed, rev: rev + 2 }, true); await sleep(50);
  row("another device's edit of another cell, merged", t.text(), ALL, t.text().includes("x = 3"));
  // (that device changed the value itself, its note left beside it, as a client that doesn't know the notes would)
  const other = structuredClone(changed);
  other.cells[0].outputs[0].data["application/json"].v = [9007199254740992, 5, null];
  t.nb.applyRemote({ ...other, rev: rev + 3 }, true); await sleep(50);
  row("another device's change of the output: its value, the note for it dropped", t.text(), { ...ALL, v: "9007199254740993,5,Infinity" });
  t.nb.applyRemote({ ...changed, rev: rev + 4 }, true); await sleep(50);
  row("...and changed back", t.text(), ALL);
  // (as index.html's Revert does: the version's sources, and the outputs here of each cell whose code is the same)
  const now = new Map(t.nb.snapshot().cells.map((c) => [c.id, c])), version = H.fromRecords(H.toRecords(synced));
  t.nb.replace({ mode: version.mode, cells: version.cells.map((c) => (now.get(c.id)?.code === c.code ? { ...c, outputs: now.get(c.id).outputs, n: now.get(c.id).n } : c)) });
  await sleep(50); await t.nb.saved();
  const reverted = t.text();
  row("an earlier version restored from the history", reverted, ALL, reverted.includes("x = 2"));
  await t.done();

  // an older client opens the record, edits it and saves it
  t = await client(null, true);
  await t.type(1, "x = 4");
  await t.done();
  t = await client(null);
  row("an older client's edit between", t.text(), ALL, t.text().includes("x = 4"));

  // the cell run again: the values the page has, now the program's own
  await t.nb.run(t.nb.cells()[0]); await sleep(50); await t.nb.saved();
  row("the cell run again, null in the same places: null", t.text(), { ...ALL, m: null, v: "9007199254740992,null,null" });
  await t.done();
  t = await client(null);
  row("...also reopened", t.text(), { ...ALL, m: null, v: "9007199254740992,null,null" });
  await t.done();

  // a cell's attachments on the clipboard and merged: their numbers with them, also saved and opened again
  {
    const BIG = "9007199254740993", cell = (cid, type, name, n, md = "{}") => `{"cell_type": "${type}", "id": "${cid}", "metadata": ${md}, "source": ["${cid}"], "attachments": {"${name}": {"application/json": {"id": ${n}}}}}`;
    const file = (...cs) => `{"cells": [${cs.join()}], "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}, "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}`;
    // (what each cell of the file has: its text and its attachments' numbers, by name)
    const has = (text) => text.split('"cell_type"').slice(1).map((c) => [...c.matchAll(/"([^"]+)": \{\s*"application\/json": \{\s*"id": ([^\s}]+)/g)].map((m) => `${m[1]}=${m[2]}`).join());
    const go = async (what, src, keys, want) => {
      const nid = crypto.randomUUID(), got = [];
      for (const doc of [IP.fromFile("att.ipynb", src), null]) {
        const st = new Kit.JournalStore(w.main, hdb, nid, doc, H), root = document.body.appendChild(document.createElement("div")), nb = createNotebook(root, { kernel: k, reactive: false });
        await nb.attach(st);
        const key = (i, name, shiftKey = false) => { const el = root.querySelectorAll(".cell")[i]; el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true })); };
        if (doc) for (const [i, name, shift] of keys) key(i, name, shift);
        await sleep(700); await nb.saved();
        const text = IP.toIpynb(nb.snapshot());
        got.push([has(text), clean(text)]);
        nb.destroy(); await st.release(); root.remove();
      }
      out[what] = { ok: J(got) === J([[want, true], [want, true]]), got };
    };
    const kept = `{"k": ${BIG}, "tags": ["t"]}`;
    for (const type of ["raw", "markdown"]) {
      const two = file(cell("u", type, "a.json", BIG, kept), cell("l", type, "b.json", BIG));
      await go(`${type}: copied and pasted`, two, [[0, "c"], [1, "v"]], [`a.json=${BIG}`, `b.json=${BIG}`, `a.json=${BIG}`]);
      await go(`${type}: cut and pasted`, two, [[0, "x"], [0, "v"]], [`b.json=${BIG}`, `a.json=${BIG}`]);
      await go(`${type}: merged`, two, [[0, "m", true]], [`a.json=${BIG},b.json=${BIG}`]);
      await go(`${type}: merged, one name with two numbers of the same double`, file(cell("u", type, "a.json", BIG), cell("l", type, "a.json", "9007199254740992")), [[0, "m", true]], [`a.json=${BIG},a-2.json=9007199254740992`]);
      await go(`${type}: merged, one name with the same number`, file(cell("u", type, "a.json", BIG), cell("l", type, "a.json", BIG)), [[0, "m", true]], [`a.json=${BIG}`]);
    }
  }

  // a CoCalc project's file: opened, edited and saved to disk, then opened again
  {
    const path = "nan.ipynb", s = fakeSession({ files: { [path]: FILE } });
    const open = async () => {
      const st = new CocalcProjectStore({ ...s, path, writes: true }), root = document.body.appendChild(document.createElement("div"));
      const nb = createNotebook(root, { kernel: k, reactive: false });
      await nb.attach(st);
      return { st, nb, root, close: () => { st.close(); nb.destroy(); root.remove(); } };
    };
    const disk = async () => { const r = await s.files.read(path); return typeof r === "string" ? r : new TextDecoder().decode(r.bytes ?? r.data ?? r); };
    let p = await open();
    row("CoCalc: opened", IP.toIpynb(p.nb.snapshot()), ALL);
    p.st.attachHistory?.(new H.NotebookHistory(new MemoryPatchStore()).init(), p.root);
    const c = p.nb.cells()[1];
    c.ta.value = "x = 9"; c.ta.dispatchEvent(new Event("input"));
    p.st.markEdited(); await sleep(20); await p.nb.saved(); await sleep(1500);
    p.close();
    const text = await disk();
    row("CoCalc: the file saved", text, ALL, text.includes("x = 9"));
    p = await open();
    row("CoCalc: opened again", IP.toIpynb(p.nb.snapshot()), ALL, p.nb.cells()[1].ta.value === "x = 9");
    p.close();
  }
  // (a notebook whose own `sagebrush` isn't an object: kept through an edit; a Figures choice is put beside it,
  // and the file's own is there again without one)
  for (const [sb, n] of [["9007199254740993", 1], ['"x"', "NaN"], ["{}", "NaN"], ['"x"', 1], ["{}", 1]]) {
    const m = IP.fromFile("own.ipynb", FILE.replace('"w": NaN', `"w": ${n}, "sagebrush": ${sb}`)), root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { kernel: k, reactive: false });
    const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), m, H);
    await nb.attach(st);
    const its = () => { const t = IP.toIpynb(nb.snapshot()), i = t.indexOf('"metadata"', t.lastIndexOf('"outputs"')); return /"sagebrush": (\{(?:"(?:[^"\\]|\\.)*"|[^"}])*\}|[^,\n]*)/.exec(t.slice(i))?.[1].replace(/\s+/g, "") ?? null; };
    const got = [its()], c = nb.cells()[1];
    c.ta.value = "x = 5"; c.ta.dispatchEvent(new Event("input")); await sleep(20); await nb.saved();
    got.push(its());
    nb.setFigures("svg"); got.push(its());
    nb.setFigures("auto"); got.push(its());
    out[`its own sagebrush ${sb}, beside ${n}`] = { ok: J(got) === J([sb, sb, `{"replaced":${J(sb)},"figures":"svg"}`, sb]), got };
    await nb.saved(); nb.destroy(); await st.release(); root.remove();
  }
  // (a cell's own `sagebrush` that isn't an object (#23333): kept through each mark the notebook puts in the cell (made
  // manual, an R run that ends in an error, a remote kernel's run), also saved and opened again with the mark, and as it was
  // once the mark goes)
  for (const sb of ['"x"', "3", "null", "{}", "[1, NaN]", '{"replaced": "3"}']) for (const [mark, mode] of [["manual", "python"], ["failed", "r"], ["hostOutputs", "python"]]) {
    const src = `{"cells": [{"cell_type": "code", "id": "a", "metadata": {"sagebrush": ${sb}, "tags": ["t"]}, "source": ["run"], "execution_count": null, "outputs": []}], "metadata": ${mode === "r" ? '{"kernelspec": {"name": "ir", "display_name": "R", "language": "R"}, "language_info": {"name": "R"}}' : '{"language_info": {"name": "python"}}'}, "nbformat": 4, "nbformat_minor": 5}`;
    const own = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
    // (outside the reactive notebook nothing runs on a remote kernel: remote for the run itself only, after run's two reads)
    let error = false, reads = 0, remote = false;
    Object.defineProperty(own, "remote", { get: () => remote && reads-- <= 0 });
    own.execute = (code, opts, sink) => { sink.start(); sink.stdout?.("out\n"); sink.done(1, error ? { error: true } : {}); };
    const root = document.body.appendChild(document.createElement("div")), nb = createNotebook(root, { kernel: own, reactive: false });
    const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), IP.fromFile("cell.ipynb", src), H);
    await nb.attach(st);
    const md = () => { const t = IP.toIpynb(nb.snapshot()).replace(/\n\s*/g, ""), i = t.indexOf('"metadata": '); return t.slice(i + 12, t.indexOf(',"source"')); };
    const set = async (on) => {
      if (mark === "manual") nb.setManual(nb.cells()[0], on);
      else { if (mark === "failed") error = on; else [remote, reads] = [on, 2]; await nb.run(nb.cells()[0]); }
      await sleep(20); await nb.saved();
    };
    const plain = `{"sagebrush": ${sb.replace(", ", ",")},"tags": ["t"]}`, got = [md()];
    await set(true); got.push(nb.snapshot().cells[0].metadata?.sagebrush?.[mark], IP.toIpynb(nb.snapshot()).includes(`"replaced": ${J(sb.replace(/([,:]) /, "$1"))}`));
    nb.load(IP.fromFile("cell.ipynb", IP.toIpynb(nb.snapshot()))); await sleep(20);
    got.push(nb.snapshot().cells[0].metadata?.sagebrush?.[mark]);
    await set(false); got.push(md());
    // (an object with keys has the run's time as well)
    const ran = mark !== "manual" && /^\{"/.test(sb) ? plain.replace("},", ",\"ms\": 1},") : plain;
    out[`a cell's own sagebrush ${sb}, ${mark}`] = { ok: J(got) === J([plain, true, true, true, ran]), got };
    await nb.saved(); nb.destroy(); await st.release(); root.remove();
  }
  // (a document's own copy through the workspace's record, exported there)
  {
    const f = await w.create("/copy.ipynb", { content: IP.fromFile("nan.ipynb", FILE) });
    const r = await w.read(f?.path ?? "/copy.ipynb");
    row("the workspace's file", IP.toIpynb(r.content), ALL);
  }
  return out;
};
window.ready = true;
