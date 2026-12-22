// One export as the panel runs it (entry.ts openExport, its flow without its page), for the export's unit rows
// (test-export-unit.mjs; not shipped): the Kit set, the export's real worker (worker.ts) started as a bun Worker over
// the OPFS stand-in, the rows and meta spools, preflight, write with no picker, and the archive taken at the handoff
// (the sink's onHand). What the panel itself does (its button, its lines, Save…) is the Chromium suite's.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TRASH } from "../paths.ts";
import { installOpfs } from "./testing-opfs.mjs";
import { isMissing } from "./testing-workspace.mjs";

const here = new URL(".", import.meta.url).pathname;
const run = await import("./run.ts");
const zip = await import("./zip.ts");

/**
 * Exports `ws`. Options: `quota` (the OPFS stand-in's), `noOpfs` (the Blob path), `hooks` (more __SB_EXPORT_TEST__
 * hooks: caps and the rest), `onRoot` (told the stand-in's directory: a row can see it removed). Resolves to { stopped, plan, result, name, sink, bytes, handed, scratchLeft, root } with `stopped`
 * the ExportStopped's words when the export stopped, else null, and `sink` "opfs" or "blob" (the sink that handed it).
 */
export async function exportNow(ws, { quota = 2 ** 34, noOpfs = false, hooks = {}, maxFileBytes = 200 * 2 ** 20, onRoot } = {}) {
  const root = mkdtempSync(join(tmpdir(), "sb-export-opfs-"));
  // (an observer that throws still leaves no directory behind)
  try { onRoot?.(root); } catch (e) { rmSync(root, { recursive: true, force: true }); throw e; }
  installOpfs(root, { quota });
  process.env.SB_TEST_OPFS_ROOT = root;
  process.env.SB_TEST_OPFS_QUOTA = String(quota);
  // (the handoff as the Chromium suite's onHand takes it: the archive kept and read, and only then `then`, which removes
  // the OPFS scratch file; a File read after that throws NotFoundError, in Chromium and in the stand-in alike. `then`
  // is OpfsSink's alone: a BlobSink hands no scratch file)
  let handed = null;
  globalThis.__SB_EXPORT_TEST__ = {
    workerUrl: join(here, "testing-export-worker.mjs"),
    noPicker: true,
    noOpfs,
    onHand: (blob, name, then) => { handed = { name, sink: then ? "opfs" : "blob", bytes: blob.arrayBuffer().finally(() => then?.()) }; },
    ...hooks,
  };
  run.setKit({ isMissing, maxFileBytes, trash: TRASH });
  const id = crypto.randomUUID();
  const ac = new AbortController();
  let worker = null, plan = null, result = null, after = Promise.resolve();
  try {
    const started = await run.startWorker("unused", id);
    worker = started.worker;
    worker.cancelOn(ac.signal);
    const rows = new zip.Spool(`${id}-rows`, started.opfs ? worker : null, Number.MAX_SAFE_INTEGER, true, ac.signal);
    const meta = new zip.Spool(`${id}-meta`, started.opfs ? worker : null, Number.MAX_SAFE_INTEGER, false, ac.signal);
    try {
      // (the test hooks entry.ts's openExport calls around preflight: beforePreflight, then onPlan with the plan)
      await globalThis.__SB_EXPORT_TEST__?.beforePreflight?.();
      plan = await run.preflight(ws, ac.signal, () => {}, rows, started.opfs, meta);
      await globalThis.__SB_EXPORT_TEST__?.onPlan?.(plan);
      result = await run.write(ws, plan, { worker, opfs: started.opfs, id, picked: null, signal: ac.signal, progress: () => {}, site: "https://sagebrush.test", app: "unit", after: (p) => { after = p; }, rows });
    } catch (e) {
      await meta.remove().catch(() => {});
      await rows.remove().catch(() => {});
      throw e;
    }
    const bytes = handed ? new Uint8Array(await handed.bytes) : null;
    await after;
    return { stopped: null, plan, result, name: handed?.name ?? null, sink: handed?.sink ?? null, bytes, handed: !!handed, scratchLeft: scratchOf(root), root };
  } catch (e) {
    // (a stopped export: what is left in the scratch folder once its own cleanup has run, and whether anything was handed)
    if (e instanceof zip.ExportStopped) { await after.catch(() => {}); return { stopped: e.why, plan, result, name: null, sink: null, bytes: null, handed: !!handed, scratchLeft: scratchOf(root), root }; }
    // (anything else is thrown, its stand-in directory removed first: no handle comes back to clean it)
    rmSync(root, { recursive: true, force: true });
    throw e;
  } finally {
    await after.catch(() => {});
    worker?.terminate();
    globalThis.__SB_EXPORT_TEST__ = undefined;
  }
}

/** The export's scratch files left in the stand-in (its "sagebrush-export" folder; none when the folder isn't there). */
const scratchOf = (root) => { try { return readdirSync(join(root, "sagebrush-export")); } catch { return []; } };

/** Removes an export's OPFS stand-in directory. */
export const cleanup = (r) => { if (r?.root) rmSync(r.root, { recursive: true, force: true }); };
