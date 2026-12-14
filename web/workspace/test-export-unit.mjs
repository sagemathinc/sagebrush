// ci: web-runner order=607 runner=bun
// "Export all current files (.zip)" without a browser (web/workspace/export): the export's own code, run as the panel
// runs it (export/testing-export.mjs: preflight, write, the handoff), its worker (worker.ts) a real bun Worker over an
// OPFS stand-in that fails as Chromium's does (export/testing-opfs.mjs), on a workspace in memory made as the real one
// makes its entries (export/testing-workspace.mjs). The archive is checked outside, as the Chromium suite checks it
// (export/testing-zip.mjs: Python's zipfile and unzip -t). These rows were test-export.mjs's; what needs the page stays
// there: the panel, Download's bytes, the real OPFS handoff, the worker failing to load, Cancel's timing, two tabs, a
// board's picture from the browser's store, and what crosses the real Workspace (its readLocked's bytes and its
// normPath's names: the workspace here is in memory, so those rows are kept in Chromium as well).
//   bun web/workspace/test-export-unit.mjs
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { installOpfs } from "./export/testing-opfs.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanup, exportNow } from "./export/testing-export.mjs";
import { FakeWorkspace } from "./export/testing-workspace.mjs";
import { inspect, member } from "./export/testing-zip.mjs";

let failures = 0, checks = 0;
const check = (ok, what) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) failures++; };
const out = mkdtempSync(join(tmpdir(), "sb-export-unit-"));
const b64 = (b) => Buffer.from(b).toString("base64");

// (a notebook whose JSON has every kind of character and value a cut could break: surrogate pairs, lone surrogates,
// control characters, U+2028, long strings, empties, numbers; test-export.mjs's own)
const nasty = () => {
  const emo = "😀👩‍👩‍👧🇫🇷", lone = "\ud800x\udc00";
  return JSON.stringify({ mode: "python", cells: [
    { id: "n1", code: `s = ${JSON.stringify(emo.repeat(40))}\nprint(s)`, outputs: [{ output_type: "stream", name: "stdout", text: (emo + " \t\"\\\u0001" + lone + "\n").repeat(60) }], n: "1" },
    { id: "n2", code: "x", outputs: [{ output_type: "execute_result", execution_count: 2, metadata: {}, data: { "text/plain": ["a\n", emo.repeat(30), "b"], "application/json": { neg: -0, big: 1e21, small: 5e-7, empty: {}, arr: [], deep: [[[{}]]] } } }], n: 2 },
    { id: "n3", type: "markdown", code: ("# Ünïcode " + emo + "\n").repeat(50), attachments: { "a.png": { "image/png": "iVBORw0KGgo" + "A".repeat(3000) } } },
    { id: "n4", type: "raw", code: "" },
  ] });
};
const nb = (marker) => JSON.stringify({ cells: [{ id: "a1", code: `print(${JSON.stringify(marker)})`, outputs: [{ output_type: "stream", name: "stdout", text: marker + "\n" }], n: "1" }, { id: "a2", type: "markdown", code: "# Ünïcode **bold**" }], mode: "python" });

/** test-export.mjs's workspace, but its board's picture (that one lives in the browser's picture store). */
async function seeded() {
  const w = new FakeWorkspace();
  // (the notebook objects, as the Chromium suite's create gets them: its JSON is spliced into the page's code)
  await w.create("/Algebra.ipynb", { content: JSON.parse(nasty()) });
  await w.create("/Small.ipynb", { content: JSON.parse(nb("first")) });
  await w.create("/Plan.board.json");
  await w.create("/data/primes.csv", { content: "n,p\n1,2\n2,3\n3,5\n".repeat(200) });
  await w.create("/data/pic.png", { content: new Uint8Array(4096).map((_, i) => (i * 7919) & 255) });
  await w.create("/data/blob.xyz", { content: new Uint8Array(100000).fill(65) });
  await w.mkdir("/empty/inner");
  await w.create("/Ünïcode/naïve résumé.txt", { content: "accents" });
  await w.create("/names/caf\u00e9.txt", { content: "nfc" });
  await w.create("/names2/cafe\u0301.txt", { content: "nfd" });
  return w;
}

try {
  // ---- 1-3, 9: an export through OPFS; the archive outside the browser; data files equal to the workspace's bytes
  {
    const w = await seeded();
    const a = await exportNow(w);
    try {
      check(!a.stopped && a.bytes, "an export ends with an archive: " + (a.stopped ?? a.name));
      check(a.sink === "opfs", "…handed by the OPFS sink (the worker's scratch file), not the Blob fallback: " + a.sink);
      if (a.bytes) {
        const file = join(out, "a.zip");
        writeFileSync(file, a.bytes);
        const want = {};
        for (const p of ["/data/primes.csv", "/data/pic.png", "/data/blob.xyz", "/Ünïcode/naïve résumé.txt", "/names/caf\u00e9.txt", "/names2/cafe\u0301.txt"]) want[p] = b64(w.bytesOf(p));
        const z = inspect(file, want);
        check(!z.error && z.bad === null, "Python's zipfile reads every member, CRCs right: " + (z.error ?? z.bad));
        check(z.unzip === 0, "unzip -t accepts it: " + z.unzipOut);
        check(/^sagebrush-\d{4}-\d\d-\d\d\.zip$/.test(a.name), "named sagebrush-YYYY-MM-DD.zip: " + a.name);
        check(z.mismatch?.length === 0, "every manifest entry's member is there, with its size and SHA-256: " + JSON.stringify(z.mismatch));
        check(Object.keys(want).every((p) => z.workspace?.[p] === true), "every data file's member is byte for byte the workspace's bytes (not only the manifest's): " + JSON.stringify(z.workspace));
        check(z.last_local === "manifest.json" && z.last_central === "manifest.json", "manifest.json is the last local member and its central record the last one: " + z.last_local + " / " + z.last_central);
        check(z.names.includes("files/empty/inner/") && z.names.includes("files/empty/") && z.entries.some((e) => e.path === "/empty/inner" && e.kind === "folder"), "empty folders are directory members, and folder entries in the manifest");
        check(z.folders_hashless === true, "folder entries carry no hash and no size (T3)");
        check(z.names.includes("files/Ünïcode/naïve résumé.txt"), "a non-ASCII name keeps its exact characters");
        check(z.names.includes("files/names/caf\u00e9.txt") && z.names.includes("files/names2/cafe\u0301.txt") && z.entries.some((e) => e.path === "/names/caf\u00e9.txt") && z.entries.some((e) => e.path === "/names2/cafe\u0301.txt"), "NFC and NFD forms of one name keep their exact characters, in zip names and manifest (T9; in two folders: the workspace refuses lookalike siblings)");
        check(z.methods["files/data/pic.png"] === 0 && z.methods["files/data/primes.csv"] === 8 && z.methods["files/Algebra.ipynb"] === 8, "png STOREd, csv and ipynb DEFLATEd: " + JSON.stringify(z.methods));
        check(z.manifest.format === "sagebrush-workspace-bundle" && z.manifest.version === 1 && z.manifest.mode === "files" && z.manifest.omitted.length === 0, "the manifest's head: " + JSON.stringify(z.manifest).slice(0, 200));
        check(z.entries.every((e) => typeof e.captured === "number"), "every entry records when it was captured");
        const cells = (n) => z.entries.some((e) => e.path === n) && JSON.parse(member(file, "files" + n).toString("utf8")).cells.length;
        check(cells("/Algebra.ipynb") === 4 && cells("/Small.ipynb") === 2, "the notebooks' members hold their cells (4 and 2, as Chromium's): " + cells("/Algebra.ipynb") + ", " + cells("/Small.ipynb"));
        check(a.scratchLeft?.length === 0, "…and no scratch file left in OPFS after the handoff: " + JSON.stringify(a.scratchLeft));
      }
    } finally { cleanup(a); }
  }

  // ---- the OPFS stand-in fails as Chromium's does (tests6's probes against a Chromium worker, Dec 14): what the rows
  // above and the caps and abort rows rely on
  {
    const root = mkdtempSync(join(tmpdir(), "sb-export-opfs-"));
    try {
      const fs = installOpfs(root, { quota: 2 ** 40 });
      const d = await navigator.storage.getDirectory();
      const f = await d.getFileHandle("a", { create: true }), h = await f.createSyncAccessHandle();
      h.write(new Uint8Array(2), { at: 0 }); h.write(new Uint8Array(2));
      check(h.getSize() === 4, "a write without `at` goes on from the handle's cursor: size " + h.getSize());
      fs.setQuota(fs.usage() + 64 * 1024);
      const g = await (await d.getFileHandle("b", { create: true })).createSyncAccessHandle();
      let err = null; try { g.write(new Uint8Array(60), { at: 0 }); } catch (e) { err = e; }
      check(err instanceof DOMException && err.name === "QuotaExceededError" && g.getSize() === 0, "quota is reserved in 1 MiB chunks: 60 bytes into an empty file with 64 KiB free is refused, nothing written: " + err?.name);
      g.close(); h.close();
      err = null; try { h.getSize(); } catch (e) { err = e; } check(err?.name === "InvalidStateError", "a closed handle refuses: " + err?.name);
      fs.setQuota(2 ** 40);
      const file = await f.getFile();
      await d.removeEntry("a");
      err = null; try { await file.arrayBuffer(); } catch (e) { err = e; } check(err?.name === "NotFoundError", "getFile()'s File, read after its entry is removed, throws NotFoundError: " + err?.name);
      const sub = await d.getDirectoryHandle("s", { create: true }); await sub.getFileHandle("x", { create: true });
      err = null; try { await d.removeEntry("s"); } catch (e) { err = e; } check(err?.name === "InvalidModificationError", "removeEntry of a directory that isn't empty, not recursive, throws InvalidModificationError: " + err?.name);
      await d.removeEntry("s", { recursive: true });
      err = null; try { await d.getDirectoryHandle("s"); } catch (e) { err = e; } check(err?.name === "NotFoundError", "…and with { recursive: true } it is removed");
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
} catch (e) {
  check(false, "threw: " + (e?.stack ?? e));
} finally {
  rmSync(out, { recursive: true, force: true });
}
console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: ${checks} checks`);
process.exit(failures ? 1 : 0);
