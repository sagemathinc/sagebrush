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
const here = new URL(".", import.meta.url).pathname;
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
  await w.create("/data/blob.xyz", { content: (() => { let x = 1; return new Uint8Array(100000).map(() => (x = (Math.imul(x, 1103515245) + 12345) >>> 0) >>> 24); })() });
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

  // ---- 10, 11: the caps. In preflight: refused before anything is written. On the actual output, after preflight (a
  // document or the total grown, a cap lowered): stopped, nothing handed over, no scratch file left, and no "last
  // export" recorded (the status line unchanged). A board over its cap only with its pictures inlined stays in Chromium
  // (its pictures are the browser's store's), as do one refusal and one growth row through the panel.
  {
    const sizes = {};
    {
      const w = await seeded(), a = await exportNow(w);
      try {
        if (a.bytes) { const file = join(out, "sizes.zip"); writeFileSync(file, a.bytes); for (const e of inspect(file).entries ?? []) if (e.kind === "notebook" || e.kind === "board") sizes[e.path] = e.size; }
      } finally { cleanup(a); }
    }
    check(sizes["/Algebra.ipynb"] > 0 && sizes["/Small.ipynb"] > 0, "(the documents' member sizes in a plain export: " + JSON.stringify(sizes) + ")");
    // (`inPreflight`: refused by preflight itself, so no plan came back; otherwise stopped while writing, after a plan)
    const stops = async (label, hooks, re, inPreflight) => {
      const w = await seeded();
      const r = await exportNow(w, { hooks: typeof hooks === "function" ? hooks(w) : hooks });
      try {
        const when = inPreflight ? r.plan === null : r.plan !== null;
        check(!!r.stopped && re.test(r.stopped) && when && !r.handed && r.scratchLeft?.length === 0 && w.lastExport === null, label + ", nothing handed over, no scratch left, no last export recorded: " + (r.stopped ?? "not stopped").slice(-160) + (when ? "" : inPreflight ? " (stopped after a plan, not in preflight)" : " (no plan)") + (r.handed ? " (handed)" : "") + " " + JSON.stringify(r.scratchLeft) + (w.lastExport ? " (stamped)" : ""));
      } finally { cleanup(r); }
    };
    await stops("a notebook over the document cap is refused in preflight", { caps: { doc: sizes["/Algebra.ipynb"] - 1 } }, /Algebra\.ipynb is larger than/, true);
    await stops("a total over the cap is refused in preflight", { caps: { total: 50000 } }, /more than/, true);
    await stops("a manifest over its cap is refused in preflight (no growth hook)", { caps: { manifest: 1200 } }, /manifest/, true);
    const docCap = Math.max(...Object.values(sizes)) + 1000;
    await stops("a document grown past its cap after preflight stops the export", (w) => ({ caps: { doc: docCap }, beforeCapture: async (p) => { if (p === "/Small.ipynb") { const r = await w.read(p); await w.write(p, { ...r.content, cells: [...r.content.cells, { id: "big", code: "x".repeat(docCap) }] }, { base: r.rev }); } } }), /larger than/);
    await stops("the total grown past its cap after preflight stops the export", (w) => ({ onPlan: (plan) => { globalThis.__SB_EXPORT_TEST__.caps = { total: plan.bytes + 100 }; }, beforeCapture: async (p) => { if (p === "/data/primes.csv") await w.write(p, "y".repeat(50000)); } }), /passed .* GiB while it was written/);
    await stops("a manifest past a cap lowered after preflight (test-only) stops at its actual size", { onPlan: () => { globalThis.__SB_EXPORT_TEST__.caps = { manifest: 600 }; } }, /manifest/);

    // (the total with the manifest counted: files that fit, one by one and together, but not with the manifest. In
    // preflight, refused before a plan; while writing, a file grown to just under the total, so its own member fits and
    // the manifest is what no longer does: stopped at the manifest, nothing handed over)
    const one = async (content) => { const w = new FakeWorkspace(); await w.create("/t.txt", { content }); return w; };
    {
      const w = await one("x".repeat(1999));
      const r = await exportNow(w, { hooks: { caps: { total: 2000 } } });
      try {
        check(!!r.stopped && /more than/.test(r.stopped) && r.plan === null && !r.handed && w.lastExport === null, "files under the total that only the manifest takes over it: refused in preflight, no plan, nothing handed over: " + (r.stopped ?? "not stopped").slice(-120) + (r.plan ? " (a plan was reached)" : ""));
      } finally { cleanup(r); }
    }
    {
      const w = await one("x");
      const r = await exportNow(w, { hooks: { caps: { total: 2000 }, beforeCapture: async (p) => { if (p === "/t.txt") await w.write(p, "x".repeat(1999)); } } });
      try {
        check(!!r.stopped && /manifest/.test(r.stopped) && r.plan !== null && !r.handed && r.scratchLeft?.length === 0 && w.lastExport === null, "a file grown to just under the total, after preflight: the manifest no longer fits, stopped there, nothing handed over, no last export: " + (r.stopped ?? "not stopped (handed " + r.handed + ")").slice(-140));
      } finally { cleanup(r); }
    }
    {
      // (a document exactly at the cap is taken: the cap is "over", not "at")
      const w = await seeded(), cap = Math.max(...Object.values(sizes));
      const r = await exportNow(w, { hooks: { caps: { doc: cap } } });
      try { check(!r.stopped && r.handed === true && r.sink === "opfs", "documents exactly at the document cap (" + cap + " bytes) are exported, and handed over: " + (r.stopped ?? "handed " + r.handed)); } finally { cleanup(r); }
    }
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
    dir = null; threw = null;
    await exportNow(broken, { onRoot: (r) => { dir = r; throw new Error("the observer failed (a test)"); } }).catch((e) => { threw = e; });
    check(threw?.message?.includes("observer failed") && dir && !existsSync(dir), "…nor does one whose onRoot observer throws: " + (threw?.message ?? "no throw") + ", " + (dir && existsSync(dir)));
  }

  // ---- the OPFS stand-in behaves as Chromium's does (as measured in a Chromium 149 and 157 dedicated worker, Dec 14-15
  // 2026, with CDP quota overrides): what the rows above and the caps and abort rows rely on
  {
    const root = mkdtempSync(join(tmpdir(), "sb-export-opfs-"));
    const workers = [];
    try {
      const MiB = 2 ** 20;
      const fs = installOpfs(root, { quota: 2 ** 40 });
      const d = await navigator.storage.getDirectory();
      let err = null;
      const fails = async (f) => { try { await f(); return null; } catch (e) { return e; } };

      // (the cursor: writes and reads without `at` go on from it)
      const f = await d.getFileHandle("a", { create: true }), h = await f.createSyncAccessHandle();
      h.write(new Uint8Array([1, 2, 3, 4]), { at: 0 });
      check(h.getSize() === 4, "writes: `at` 0, then the cursor: size " + h.getSize());
      const one = new Uint8Array(1), reads = [];
      h.read(one, { at: 1 }); reads.push(one[0]); h.read(one); reads.push(one[0]); h.read(one); reads.push(one[0]);
      check(JSON.stringify(reads) === "[2,3,4]", "reads: `at` 1, then the cursor goes on: " + JSON.stringify(reads));

      // (an open file's reservation: 1 MiB, doubling to 128 MiB, then 128 MiB steps; it only grows while open)
      const steps = [];
      for (const n of [MiB, MiB + 1, 2 * MiB, 2 * MiB + 1, 4 * MiB + 1]) { h.truncate(n); steps.push(fs.usage() / MiB); }
      check(JSON.stringify(steps) === "[1,2,2,4,8]", "an open file reserves 1 MiB, 2 MiB, then doubling (at 1 MiB, +1 B, 2 MiB, +1 B, 4 MiB + 1 B): " + JSON.stringify(steps) + " MiB");
      h.truncate(1);
      check(fs.usage() === 8 * MiB, "…and truncating releases nothing while the handle is open: " + fs.usage() / MiB + " MiB");
      h.close();
      check(fs.usage() === 1, "a closed file counts its size: " + fs.usage());
      err = await fails(() => h.getSize()); check(err?.name === "InvalidStateError", "a closed handle refuses: " + err?.name);
      err = await fails(() => h.close()); check(err === null, "…and a second close() does nothing");
      {
        const big = await (await d.getFileHandle("big", { create: true })).createSyncAccessHandle();
        fs.setQuota(420 * MiB);
        big.truncate(256 * MiB);
        err = await fails(() => big.write(new Uint8Array(256 * 1024), { at: 256 * MiB }));
        check(err === null && fs.usage() - 1 === 384 * MiB, "past 128 MiB in 128 MiB steps: 256 MiB + 256 KiB holds 384 MiB, so a 420 MiB quota takes the write: " + (err?.name ?? "written") + ", " + (fs.usage() - 1) / MiB + " MiB");
        big.close();
        await d.removeEntry("big");
      }
      {
        // (the reservation isn't recomputed from the current size: 1 B written at 2 MiB, truncated to 1 B, still holds 4 MiB)
        fs.setQuota(4.5 * MiB);
        const x = await (await d.getFileHandle("x", { create: true })).createSyncAccessHandle();
        x.write(new Uint8Array(1), { at: 2 * MiB });
        x.truncate(1);
        const y = await (await d.getFileHandle("y", { create: true })).createSyncAccessHandle();
        err = await fails(() => y.write(new Uint8Array(1), { at: 0 }));
        check(err instanceof QuotaExceededError && err instanceof DOMException && err.name === "QuotaExceededError" && err.quota === null && err.requested === null && y.getSize() === 0, "a truncated open file keeps its 4 MiB: another file's first byte, under a 4.5 MiB quota, is refused with the global QuotaExceededError (quota and requested null), nothing written: " + err?.name);
        x.close(); y.close();
        // (opening reserves nothing beyond the file's size: a reopened 1-byte file leaves room for another file's first write)
        fs.setQuota(1.5 * MiB);
        const x2 = await (await d.getFileHandle("x")).createSyncAccessHandle();
        const yy = await (await d.getFileHandle("y")).createSyncAccessHandle();
        err = await fails(() => yy.write(new Uint8Array(1), { at: 0 }));
        check(err === null, "a reopened 1-byte file reserves nothing yet: under a 1.5 MiB quota another file's first write fits: " + (err?.name ?? "written"));
        err = await fails(() => yy.truncate(MiB + 1));
        check(err?.name === "QuotaExceededError" && yy.getSize() === 1, "…and a truncate past the quota is refused, nothing changed: " + err?.name);
        x2.close(); yy.close();
        await d.removeEntry("x"); await d.removeEntry("y");
        fs.setQuota(2 ** 40);
      }

      // (getFile(): read when it is read; NotFoundError once removed, NotReadableError once changed, its size kept)
      const g = await d.getFileHandle("g", { create: true });
      { const w = await g.createSyncAccessHandle(); w.write(new Uint8Array([1, 2, 3, 4, 5]), { at: 0 }); w.close(); }
      const file = await g.getFile();
      check((await file.arrayBuffer()).byteLength === 5, "getFile()'s File reads its 5 bytes");
      { const w = await g.createSyncAccessHandle(); w.write(new Uint8Array([9]), { at: 0 }); w.truncate(4); w.close(); }
      err = await fails(() => file.arrayBuffer());
      check(err?.name === "NotReadableError" && file.size === 5, "…read after its file changed: NotReadableError, its size as it was: " + err?.name + ", " + file.size);
      const later = await g.getFile(), laterPart = later.slice(0, 3);
      await d.removeEntry("g");
      err = await fails(() => later.arrayBuffer());
      check(err?.name === "NotFoundError" && later.size === 4, "…read after its entry is removed: NotFoundError, its size kept: " + err?.name + ", " + later.size);
      {
        // (a slice put into a new Blob gives its bytes and keeps its content type)
        const p = await d.getFileHandle("p", { create: true });
        { const w = await p.createSyncAccessHandle(); w.write(new Uint8Array([1, 2, 3, 4, 5]), { at: 0 }); w.close(); }
        const sl = (await p.getFile()).slice(1, 4, "text/plain"), got = [...new Uint8Array(await new Blob([sl]).arrayBuffer())];
        check(JSON.stringify(got) === "[2,3,4]" && sl.type === "text/plain", "a slice put into a new Blob: its bytes, and the slice keeps its content type: " + JSON.stringify(got) + " " + JSON.stringify(sl.type));
        const whole = await p.getFile(), zipSlice = whole.slice(0, 5, "application/zip");
        check(new Blob([zipSlice]).type === "" && new Blob([sl]).type === "", "…but a Blob made of a slice has no type of its own (\"\", as Chromium's): " + JSON.stringify(new Blob([zipSlice]).type));
        check(whole.slice(0, 2, "text/\u00e9").type === "" && whole.slice(0, 2, "text/plain\n").type === "" && whole.slice(0, 2, "TEXT/Plain").type === "text/plain", "a slice's type: one with characters outside printable ASCII is \"\", the rest lowercased");
        const frac = whole.slice(1.5, 3.8);
        check(frac.size === 2 && JSON.stringify([...new Uint8Array(await frac.arrayBuffer())]) === "[3,4]", "slice offsets as Web IDL converts them (rounded half to even): slice(1.5, 3.8) is [3,4], size 2: " + frac.size + " " + JSON.stringify([...new Uint8Array(await frac.arrayBuffer())]));
        await d.removeEntry("p");
      }
      err = await fails(() => laterPart.arrayBuffer());
      check(err?.name === "NotFoundError" && laterPart.size === 3, "…and a slice taken before the removal, read after it: NotFoundError: " + err?.name);
      err = await fails(() => laterPart.slice(1, 2).arrayBuffer());
      check(err?.name === "NotFoundError" && laterPart.slice(1, 2).size === 1, "…as is a slice of that slice: NotFoundError: " + err?.name);

      // (one handle per file across threads: two workers asking at once, exactly one gets it, every time)
      // (a worker that fails to load, or doesn't answer in 10 s, fails the row rather than hanging the run)
      const ask = (w, msg) => new Promise((ok) => {
        const t = setTimeout(() => ok({ ok: false, name: "no answer in 10 s" }), 10_000);
        w.onmessage = (ev) => { clearTimeout(t); ok(ev.data); };
        w.onerror = (ev) => { clearTimeout(t); ok({ ok: false, name: "worker error: " + (ev.message ?? ev) }); };
        w.postMessage(msg);
      });
      const spawn = async () => { const w = new Worker(join(here, "export/testing-opfs-worker.mjs"), { type: "module" }); workers.push(w); await ask(w, { op: "init", root }); return w; };
      { const w = await (await d.getFileHandle("race", { create: true })).createSyncAccessHandle(); w.close(); }
      let exactlyOne = 0;
      const TRIALS = 20;
      for (let t = 0; t < TRIALS; t++) {
        const [w1, w2] = [await spawn(), await spawn()];
        const got = await Promise.all([ask(w1, { op: "open", name: "race" }), ask(w2, { op: "open", name: "race" })]);
        if (got.filter((r) => r.ok).length === 1 && got.some((r) => r.name === "NoModificationAllowedError")) exactlyOne++;
        await Promise.all([ask(w1, { op: "close" }), ask(w2, { op: "close" })]);
        w1.terminate(); w2.terminate();
      }
      check(exactlyOne === TRIALS, "two workers asking for one file's handle at once: exactly one gets it, the other NoModificationAllowedError, " + exactlyOne + " of " + TRIALS);
      // (a worker busy with its own handle keeps it: 650 ms of synchronous writes, another handle asked for at 310 ms)
      {
        const busy = await spawn();
        const opened = await ask(busy, { op: "open", name: "race" });
        const done = ask(busy, { op: "busy", ms: 650 });
        await new Promise((r) => setTimeout(r, 310));
        err = await fails(async () => (await (await d.getFileHandle("race")).createSyncAccessHandle()).close());
        const r = await done;
        check(opened.ok && r.ok && r.writes > 0 && err?.name === "NoModificationAllowedError", "a worker writing synchronously on its handle for 650 ms keeps it: another asked at 310 ms gets NoModificationAllowedError: " + (err?.name ?? "granted") + " (" + r.writes + " writes)");
        await ask(busy, { op: "close" });
        busy.terminate();
      }
      // (a worker terminated while holding a handle: released, so the file can be opened and removed again)
      const holder = await spawn();
      const held = await ask(holder, { op: "open", name: "race" });
      err = await fails(async () => (await (await d.getFileHandle("race")).createSyncAccessHandle()).close());
      check(held.ok && err?.name === "NoModificationAllowedError", "while a worker holds the handle, another can't have it: " + err?.name);
      holder.terminate();
      await new Promise((r) => setTimeout(r, 300));
      err = await fails(async () => { (await (await d.getFileHandle("race")).createSyncAccessHandle()).close(); await d.removeEntry("race"); });
      check(err === null, "a worker terminated without closing its handle releases it: 300 ms later the file opens and is removed: " + (err?.name ?? "ok"));

      err = await fails(() => d.getFileHandle("gone")); check(err?.name === "NotFoundError", "a missing name: NotFoundError: " + err?.name);
      const sub = await d.getDirectoryHandle("s", { create: true }); await sub.getFileHandle("x", { create: true });
      err = await fails(() => d.getFileHandle("s")); check(err?.name === "TypeMismatchError", "the wrong kind: TypeMismatchError: " + err?.name);
      {
        // (a recursive remove refused while a file inside it is open, as Chromium refuses it; allowed once it is closed)
        const inner = await (await sub.getFileHandle("x")).createSyncAccessHandle();
        err = await fails(() => d.removeEntry("s", { recursive: true }));
        check(err?.name === "NoModificationAllowedError", "removeEntry of a directory, recursive, while a file inside is open: NoModificationAllowedError: " + err?.name);
        inner.close();
      }
      err = await fails(() => d.removeEntry("s")); check(err?.name === "InvalidModificationError", "removeEntry of a directory that isn't empty, not recursive: InvalidModificationError: " + err?.name);
      await d.removeEntry("s", { recursive: true });
      err = await fails(() => d.getDirectoryHandle("s")); check(err?.name === "NotFoundError", "…and with { recursive: true } it is removed");
      const names = []; for await (const k of d.keys()) names.push(k);
      check(JSON.stringify(names) === '["a"]', "the stand-in's own bookkeeping is never listed: " + JSON.stringify(names));
    } finally { for (const w of workers) w.terminate(); rmSync(root, { recursive: true, force: true }); }
  }
} catch (e) {
  check(false, "threw: " + (e?.stack ?? e));
} finally {
  rmSync(out, { recursive: true, force: true });
}
console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: ${checks} checks`);
process.exit(failures ? 1 : 0);
