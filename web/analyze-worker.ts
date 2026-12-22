// The reactive notebook's analyzer (src/dataflow.ts) in a Web Worker of its
// own: the names each cell defines and references, for the dependency graph
// (src/notebook-graph.ts).  Not in the page, whose script stays small, and
// not in the interpreter's worker, which is busy while a cell runs.
//
// In:  {id, code, mode, rNames?}   mode: "python" | "sage" | "magma" | "matlab" | "r"; rNames: false turns R's names
//      analysis off (every R cell opaque, #12615's rule; on by default, src/dataflow.ts)
// Out: {id, ...analysis} (src/analysis-wire.ts: every field, as arrays), or {id, error: {kind, message}}
//      (kind "syntax" or "import-star")
//      {id, rename: {name, cells: [{id, code, defines, reads}], taken, mode, sep?}}
//        -> {id, sources: [[cell id, new code]] | null}: the fix of a name
//        defined by several cells (src/rename.ts)
import { analyzeCell, ImportStarError } from "../src/dataflow";
import { analysisToWire } from "../src/analysis-wire";
import { renameRedefinitions } from "../src/rename";

self.onmessage = (ev: MessageEvent) => {
  const { id, code, mode, rename, rNames } = ev.data;
  if (rename) {
    let sources: [string, string][] | null = null;
    try {
      const r = renameRedefinitions(rename.cells, rename.name, new Set(rename.taken), rename.mode, rename.sep ?? "_", rename.octave);
      sources = r ? [...r] : null;
    } catch {}
    postMessage({ id, sources });
    return;
  }
  try {
    const a = analyzeCell(code, "c", { mode, octave: ev.data.octave, ...(typeof rNames === "boolean" ? { rNames } : {}) });
    postMessage({ id, ...analysisToWire(a) });
  } catch (e: any) {
    postMessage({ id, error: { kind: e instanceof ImportStarError ? "import-star" : "syntax", message: String(e?.message ?? e) } });
  }
};
