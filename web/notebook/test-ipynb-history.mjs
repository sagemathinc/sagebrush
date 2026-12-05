// ci: web-runner order=598 runner=bun
// TimeTravel history carried in an .ipynb's metadata (ipynb-history.js), its core without a page:
//   - a range: publishedHistory's `since` keeps only the versions from then on, the first recorded whole, and no
//     earlier text is anywhere in the result;
//   - written and read back: the same versions, each notebook exactly docAt's, with its times;
//   - the file's cells hashed: edited elsewhere (a source changed) reads as moved on; outputs changed alone do not;
//   - stripped: without the key, no history; withoutHistory leaves the rest of the metadata as it was;
//   - refused when it can't be used: an unknown version, not base64, a journal in it, too many changes, a gzip that
//     unpacks past the bound;
//   - the dialog's ranges: none by default, last hour, day, week, all.
//   bun web/notebook/test-ipynb-history.mjs
import { MemoryPatchStore } from "patchflow";
import { NO_VERSIONS, NotebookHistory, publishedHistory, replayHistory } from "./history.js";
import { BUNDLE } from "./bundle.js";
import { cellsHash, historyRecord, withHistory, withoutHistory, hasHistory, readHistory, rangeSince, RANGES, EMBEDDED_LIMITS } from "./ipynb-history.js";
import { ipynbObject } from "./ipynb.js";

let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) { fails.push(what); console.log("FAIL " + what); } };
const J = JSON.stringify;
const view = (d) => J({ cells: d.cells.map((c) => ({ id: c.id, type: c.type ?? "code", code: c.code })) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gzip = async (text) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
const b64 = (u) => btoa(String.fromCharCode(...u));
const throwsWith = async (f, re) => { try { await f(); return false; } catch (e) { return re.test(String(e?.message ?? e)); } };

// ---- an original history: five versions, the first two holding text that a range must leave out
const store = new MemoryPatchStore();
store.clear = async () => {};
const h = new NotebookHistory(store);
await h.init();
const docs = [];
const put = async (cells) => { const d = { mode: "python", cells }; h.record(d, docs.at(-1) ?? NO_VERSIONS); docs.push(d); await sleep(5); };
await put([{ id: "c1", code: "secret_draft = 'EARLY-TEXT-1'" }]);
await put([{ id: "c1", code: "secret_draft = 'EARLY-TEXT-2'" }]);
const cut = Date.now();
await sleep(5);
await put([{ id: "c1", code: "x = 1" }]);
await put([{ id: "c1", code: "x = 1" }, { id: "c2", code: "print(x)" }]);
await put([{ id: "c1", code: "x = 2" }, { id: "c2", code: "print(x)" }]);
const all = h.versions().filter((v) => v.time);
check(all.length === 5, "the original has five versions: " + all.length);

// ---- a range: only the versions since `cut`
const ranged = await publishedHistory(h, { since: cut });
check(ranged.versions === 3, "since the cut: its three versions: " + ranged.versions);
check(!J(ranged.envs).includes("EARLY-TEXT"), "no text of the versions before the range is anywhere in it");
const rh = replayHistory(ranged.envs);
await rh.init();
const rv = rh.versions().filter((v) => v.time);
check(rv.length === 3 && rv.every((v, i) => view(rh.docAt(v.time)) === view(docs[2 + i])), "each version in the range is exactly the original's (the first recorded whole)");
check(ranged.from === all[2].ms && ranged.to === all[4].ms, "its times: the first and last version in the range");
const everything = await publishedHistory(h);
check(everything.versions === 5 && everything.from === all[0].ms, "with no range: every version");
const none = await publishedHistory(h, { since: Date.now() + 60e3 });
check(none.versions === 0 && none.from === null && none.to === null, "a range with no versions in it: none, no times");

// ---- no outputs or plots, ever (William, Dec 5: "NO output or plots should ever be in the history"): a notebook whose
// cells carry large outputs and an image records, and embeds, exactly what the same notebook without them does
{
  const PNG = "iVBORw0KGgo" + "A".repeat(200_000); // (a 150 KB plot, base64)
  const TEXT = "OUTPUT-MARKER ".repeat(20_000);     // (a long printed output)
  const withOut = (cells) => cells.map((c) => ({ ...c, outputs: [{ output_type: "display_data", data: { "image/png": PNG, "text/plain": ["<Figure>"] } }, { output_type: "stream", name: "stdout", text: [TEXT] }], execution_count: 3, ms: 12 }));
  const twin = async (decorate) => {
    const st = new MemoryPatchStore();
    st.clear = async () => {};
    const hh = new NotebookHistory(st);
    await hh.init();
    let prev = NO_VERSIONS;
    for (const cells of [[{ id: "p1", code: "plot(x)" }], [{ id: "p1", code: "plot(x, y)" }, { id: "p2", code: "print(s)" }]]) {
      const d = { mode: "python", cells: decorate(cells) };
      hh.record(d, prev);
      prev = d;
      await sleep(5);
    }
    return { ...(await publishedHistory(hh)), raw: (await st.loadInitial()).patches };
  };
  const plain = await twin((cells) => cells), heavy = await twin(withOut);
  const rawText = J(heavy.raw);
  check(!rawText.includes("iVBORw0KGgo") && !rawText.includes("OUTPUT-MARKER") && !/"outputs"|image\/png|display_data/.test(rawText), "nor in the history as TimeTravel records it, before publishing (what a cell's record keeps: history.js cellRecord)");
  const heavyText = J(heavy.envs);
  check(!heavyText.includes("iVBORw0KGgo") && !heavyText.includes("OUTPUT-MARKER") && !/"outputs"|image\/png|display_data|execution_count/.test(heavyText), "a notebook's outputs and plots are nowhere in its history");
  const strip = (envs) => J(envs.map(({ time: _t, wall: _w, parents: _p, ...e }) => e));
  check(strip(heavy.envs) === strip(plain.envs), "its history is the same as the notebook's without outputs (only ids and times differ)");
  const nbOf = (h) => ipynbObject({ mode: "python", cells: [{ id: "p1", code: "plot(x, y)" }, { id: "p2", code: "print(s)" }] });
  const rHeavy = await historyRecord(nbOf(), { envs: heavy.envs, versions: heavy.versions, from: heavy.from, to: heavy.to });
  const rPlain = await historyRecord(nbOf(), { envs: plain.envs, versions: plain.versions, from: plain.from, to: plain.to });
  check(Math.abs(rHeavy.gz_b64.length - rPlain.gz_b64.length) < 64 && rHeavy.gz_b64.length < 2000, `so the embedded history's size doesn't depend on the outputs: ${rHeavy.gz_b64.length} vs ${rPlain.gz_b64.length} bytes`);
}

// ---- written into an .ipynb and read back
const nb = { mode: "python", cells: docs.at(-1).cells.map((c) => ({ ...c, outputs: [] })) };
const ipynb = ipynbObject(nb);
const rec = await historyRecord(ipynb, { envs: ranged.envs, versions: ranged.versions, from: ranged.from, to: ranged.to });
const file = JSON.parse(JSON.stringify(withHistory(ipynb, rec)));
check(hasHistory(file) && file.metadata.sagebrush.history.v === 1 && typeof file.metadata.sagebrush.history.gz_b64 === "string", "the .ipynb carries it under metadata.sagebrush.history, versioned");
check(file.metadata.kernelspec?.name === ipynb.metadata.kernelspec?.name, "the rest of the notebook's metadata is as it was");
const got = await readHistory(file);
check(got && got.versions === 3 && got.current === true && got.from === ranged.from && got.to === ranged.to, "read back: its versions and times, and the file's cells are its last version's: " + J({ v: got?.versions, current: got?.current }));
const gh = replayHistory(got.history);
await gh.init();
const gv = gh.versions().filter((v) => v.time);
check(gv.length === 3 && gv.every((v, i) => view(gh.docAt(v.time)) === view(docs[2 + i])), "and replayed, each version is exactly the original's");

// ---- the file's cells: edited elsewhere, or only run elsewhere
const edited = JSON.parse(J(file));
edited.cells[1].source = ["print(x * 100)"];
check((await readHistory(edited)).current === false, "a source changed after it was written (edited in Jupyter, say): moved on from its history");
const ran = JSON.parse(J(file));
ran.cells[1].outputs = [{ output_type: "stream", name: "stdout", text: ["2\n"] }];
ran.cells[1].execution_count = 7;
check((await readHistory(ran)).current === true, "outputs changed alone (run elsewhere): still its last version");
const moved = JSON.parse(J(file));
moved.cells.reverse();
check((await readHistory(moved)).current === false, "cells reordered: moved on");
check((await cellsHash(ipynb)) === file.metadata.sagebrush.history.cells_hash, "the hash is of the cells as written");

// ---- stripped, and withoutHistory
const stripped = JSON.parse(J(file));
delete stripped.metadata.sagebrush;
check((await readHistory(stripped)) === null && !hasHistory(stripped), "the key removed (by another tool): no history, nothing thrown");
const md = { ...file.metadata, sagebrush: { ...file.metadata.sagebrush, other: 1 } };
const kept = withoutHistory(md);
check(!("history" in kept.sagebrush) && kept.sagebrush.other === 1 && kept.kernelspec?.name === md.kernelspec?.name, "withoutHistory: the history gone, the rest of the metadata kept");
check(!("sagebrush" in withoutHistory(file.metadata)), "...and an empty sagebrush namespace dropped");
check(withoutHistory(ipynb.metadata) === ipynb.metadata, "...metadata without one is returned as it is");

// ---- refused when it can't be used
const bad = (patch) => { const f = JSON.parse(J(file)); Object.assign(f.metadata.sagebrush.history, patch); return f; };
check(await throwsWith(() => readHistory(bad({ v: 2 })), /form this version/), "an unknown version: refused, saying so");
check(await throwsWith(() => readHistory(bad({ gz_b64: "%%%not base64%%%" })), /not base64/), "not base64: refused");
const journal = await gzip(J({ format: BUNDLE, version: 1, notebook: { cells: [] }, history: [{ time: "000mwf7ifcx_S000000000000000", patch: "[]", meta: { journal: true } }], blobs: {} }));
check(await throwsWith(() => readHistory(bad({ gz_b64: b64(journal) })), /journal/), "a journal change in it (a published history has none): refused");
check(await throwsWith(() => readHistory(file, { ...EMBEDDED_LIMITS, history: 2 }), /at most 2 changes/), "more changes than the bound: refused before any is used");
const bomb = await gzip("x".repeat(3 * 2 ** 20));
check(await throwsWith(() => readHistory(bad({ gz_b64: b64(bomb) }), { ...EMBEDDED_LIMITS, unpacked: 2 ** 20 }), /at most 1 MiB unpacked/), "a gzip that unpacks past the bound: refused as it unpacks");
check(await throwsWith(() => readHistory(bad({ gz_b64: "A".repeat(2 ** 20 + 8) }), { ...EMBEDDED_LIMITS, unpacked: 2 ** 19 }), /over/), "base64 longer than the bound allows: refused before decoding");

// ---- the dialog's ranges
const now = 1_800_000_000_000;
check(J(RANGES.map((r) => r.key)) === J(["none", "hour", "day", "week", "all"]) && RANGES[0].key === "none", "the ranges: none (first, the default), last hour, day, week, all");
check(rangeSince("none", now) === null && rangeSince("all", now) === 0 && rangeSince("hour", now) === now - 3600e3 && rangeSince("week", now) === now - 7 * 86400e3, "each range's start");
check(rangeSince("bogus", now) === null, "an unknown range: none");

console.log(fails.length ? `${fails.length} of ${checks} failed` : `ok: ${checks} checks`);
if (fails.length) process.exit(1);
