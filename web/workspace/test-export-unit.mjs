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
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  await w.create("/data/blob.xyz", { content: new Uint8Array(100000).map((_, i) => (i + (i >> 8) * 37) & 255) });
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

  // ---- the workspace in memory made as the real one, where the export reads it (the review backlog of Dec 14 2026)
  {
    // (a data file never written is at rev 0, as the real one's, and its manifest entry says so; a save while the
    // export runs, before that file's capture, is a write the tree check accepts (its op carries `after`, as the real
    // log's): the export completes with the newer bytes and rev 1)
    const w = new FakeWorkspace();
    await w.create("/a.png", { content: new Uint8Array([1, 2, 3]) });
    await w.create("/b.png", { content: new Uint8Array([4, 5, 6]) });
    const before = await exportNow(w, { hooks: { beforeCapture: async (p) => { if (p === "/b.png") await w.write(p, new Uint8Array([7, 8, 9, 10])); } } });
    try {
      check(!before.stopped && before.bytes, "a save during the export, before that file's capture, doesn't stop it: " + (before.stopped ?? "ok"));
      if (before.bytes) {
        const file = join(out, "rev.zip");
        writeFileSync(file, before.bytes);
        const z = inspect(file), rev = (p) => z.entries?.find((e) => e.path === p)?.rev;
        check(rev("/a.png") === 0, "a data file never written: rev 0 in the manifest, as the real workspace's: " + rev("/a.png"));
        check(rev("/b.png") === 1 && member(file, "files/b.png").equals(Buffer.from([7, 8, 9, 10])), "the file saved during the export: its newer bytes and rev 1: " + rev("/b.png"));
      }
    } finally { cleanup(before); }

    // (Trash is the Storage panel's "/Trash" (paths.ts TRASH): left out; a folder named ".trash" is the person's own)
    const t = new FakeWorkspace();
    await t.create("/.trash/keep.txt", { content: "mine" });
    await t.create("/Trash/old.txt", { content: "deleted" });
    await t.create("/top.txt", { content: "top" });
    const tr = await exportNow(t);
    try {
      if (tr.bytes) {
        const file = join(out, "trash.zip");
        writeFileSync(file, tr.bytes);
        const z = inspect(file);
        check(z.names?.includes("files/.trash/keep.txt") && !z.names.some((n) => n.startsWith("files/Trash")) && !z.entries.some((e) => e.path.startsWith("/Trash")), "\"/Trash\" is left out and a folder named \".trash\" kept: " + JSON.stringify(z.names));
      } else check(false, "the Trash export stopped: " + tr.stopped);
    } finally { cleanup(tr); }

    // (an export that throws, not an ExportStopped: the harness removes the stand-in's directory itself)
    const broken = new FakeWorkspace();
    await broken.create("/x.txt", { content: "x" });
    broken.entriesPage = async () => { throw new Error("the workspace's store failed (a test)"); };
    let dir = null, threw = null;
    await exportNow(broken, { onRoot: (r) => { dir = r; } }).catch((e) => { threw = e; });
    check(threw?.message?.includes("a test") && dir && !existsSync(dir), "an export that throws leaves no stand-in directory behind: " + (threw?.message ?? "no throw") + ", " + (dir && existsSync(dir)));
  }

  // ---- the OPFS stand-in behaves as Chromium's does (as measured in a Chromium 149 and 157 worker, Dec 14
  // 2026): what the rows above and the caps and abort rows rely on
  {
    const root = mkdtempSync(join(tmpdir(), "sb-export-opfs-"));
    try {
      const MiB = 2 ** 20;
      const fs = installOpfs(root, { quota: 2 ** 40 });
      const d = await navigator.storage.getDirectory();
      const f = await d.getFileHandle("a", { create: true }), h = await f.createSyncAccessHandle();
      h.write(new Uint8Array(2), { at: 0 }); h.write(new Uint8Array(2));
      check(h.getSize() === 4, "a write without `at` goes on from the handle's cursor: size " + h.getSize());
      // (an open file's reservation: 1 MiB, 2 MiB, then doubling)
      const steps = [];
      for (const n of [1, MiB, MiB + 1, 2 * MiB, 2 * MiB + 1, 4 * MiB + 1]) { h.truncate(n); steps.push(fs.usage() / MiB); }
      check(JSON.stringify(steps) === "[1,1,2,2,4,8]", "an open file reserves 1 MiB, then 2 MiB, then doubling (at 1 B, 1 MiB, 1 MiB+1, 2 MiB, 2 MiB+1, 4 MiB+1): " + JSON.stringify(steps) + " MiB");
      h.truncate(3000); h.close();
      check(fs.usage() === 3000, "a closed file counts its size, not a reservation: " + fs.usage());
      let err = null; try { h.getSize(); } catch (e) { err = e; } check(err?.name === "InvalidStateError", "a closed handle refuses: " + err?.name);
      err = null; try { h.close(); } catch (e) { err = e; } check(err === null, "…and a second close() does nothing");
      fs.setQuota(fs.usage() + 64 * 1024);
      const g = await (await d.getFileHandle("b", { create: true })).createSyncAccessHandle();
      err = null; try { g.write(new Uint8Array(60), { at: 0 }); } catch (e) { err = e; }
      check(err instanceof QuotaExceededError && err instanceof DOMException && err.name === "QuotaExceededError" && g.getSize() === 0, "60 bytes into an empty open file with 64 KiB free: QuotaExceededError (the global class, a DOMException), nothing written: " + err?.name);
      err = null; try { await (await d.getFileHandle("b")).createSyncAccessHandle(); } catch (e) { err = e; } check(err?.name === "NoModificationAllowedError", "a second sync handle on an open file: NoModificationAllowedError: " + err?.name);
      err = null; try { await d.removeEntry("b"); } catch (e) { err = e; } check(err?.name === "NoModificationAllowedError", "removeEntry of an open file: NoModificationAllowedError: " + err?.name);
      g.close();
      fs.setQuota(2 ** 40);
      const file = await f.getFile(), size = file.size;
      const w = await f.createSyncAccessHandle(); w.write(new Uint8Array([1, 2, 3]), { at: 0 }); w.truncate(5); w.close();
      err = null; try { await file.arrayBuffer(); } catch (e) { err = e; }
      check(err?.name === "NotReadableError" && file.size === size, "getFile()'s File, read after its file changed: NotReadableError, its size as it was: " + err?.name + ", " + file.size);
      const later = await f.getFile();
      check((await later.arrayBuffer()).byteLength === 5, "…a File taken after the change reads the new bytes");
      await d.removeEntry("a");
      err = null; try { await later.arrayBuffer(); } catch (e) { err = e; } check(err?.name === "NotReadableError" && later.size === 5, "…and read after its entry is removed: NotReadableError, its size kept: " + err?.name);
      err = null; try { await d.getFileHandle("a"); } catch (e) { err = e; } check(err?.name === "NotFoundError", "a missing name: NotFoundError: " + err?.name);
      const sub = await d.getDirectoryHandle("s", { create: true }); await sub.getFileHandle("x", { create: true });
      err = null; try { await d.getFileHandle("s"); } catch (e) { err = e; } check(err?.name === "TypeMismatchError", "the wrong kind: TypeMismatchError: " + err?.name);
      err = null; try { await d.removeEntry("s"); } catch (e) { err = e; } check(err?.name === "InvalidModificationError", "removeEntry of a directory that isn't empty, not recursive, throws InvalidModificationError: " + err?.name);
      await d.removeEntry("s", { recursive: true });
      err = null; try { await d.getDirectoryHandle("s"); } catch (e) { err = e; } check(err?.name === "NotFoundError", "…and with { recursive: true } it is removed");
      const names = []; for await (const k of d.keys()) names.push(k);
      check(JSON.stringify(names) === '["b"]', "the stand-in's own bookkeeping is never listed: " + JSON.stringify(names));
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
} catch (e) {
  check(false, "threw: " + (e?.stack ?? e));
} finally {
  rmSync(out, { recursive: true, force: true });
}
console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: ${checks} checks`);
process.exit(failures ? 1 : 0);
