// A cell's analysis (src/dataflow.ts's CellAnalysis) as the analyzer worker
// (web/analyze-worker.ts) posts it and the page reads it: plain arrays, every
// field.  One pair, so that a field added to the analysis crosses with it: the
// page's copy once left out `unbinds`, and a removed `except E as x` cell's x
// stayed unbound (B1301 #6).  Small, with no imports: the page bundles it.
import type { CellAnalysis } from "./dataflow";

export interface AnalysisWire {
  defs: string[];
  refs: string[];
  deleted: string[];
  mutations?: string[];
  imports?: [string, string][];
  unbinds?: string[];
  outputs?: string[];
  mayShow?: boolean;
  injects?: string[];
  injectedBy?: [string, string][];
  lateReads?: string[];
  maybeReads?: string[];
  opaque?: boolean;
  ordered?: { defs: string[]; refs: string[]; deleted: string[]; fnRefs: string[]; mutates: string[] };
  opaqueKind?: "session" | "dispatch" | "unknown";
}

export function analysisToWire(a: CellAnalysis): AnalysisWire {
  return {
    defs: [...a.defs],
    refs: [...a.refs],
    deleted: [...a.deleted],
    ...(a.mutations ? { mutations: [...a.mutations] } : {}),
    ...(a.imports ? { imports: [...a.imports] } : {}),
    ...(a.unbinds ? { unbinds: [...a.unbinds] } : {}),
    ...(a.outputs ? { outputs: [...a.outputs] } : {}),
    ...(a.mayShow !== undefined ? { mayShow: a.mayShow } : {}),
    ...(a.injects ? { injects: [...a.injects] } : {}),
    ...(a.injectedBy ? { injectedBy: [...a.injectedBy] } : {}),
    ...(a.lateReads ? { lateReads: [...a.lateReads] } : {}),
    ...(a.maybeReads ? { maybeReads: [...a.maybeReads] } : {}),
    ...(a.opaque ? { opaque: true } : {}),
    ...(a.ordered ? { ordered: { defs: [...a.ordered.defs], refs: [...a.ordered.refs], deleted: [...a.ordered.deleted], fnRefs: [...a.ordered.fnRefs], mutates: [...a.ordered.mutates] } } : {}),
    ...(a.opaqueKind ? { opaqueKind: a.opaqueKind } : {}),
  };
}

export function analysisFromWire(w: AnalysisWire): CellAnalysis {
  return {
    defs: new Set(w.defs),
    refs: new Set(w.refs),
    deleted: new Set(w.deleted),
    ...(w.mutations ? { mutations: new Set(w.mutations) } : {}),
    ...(w.imports ? { imports: new Map(w.imports) } : {}),
    ...(w.unbinds ? { unbinds: new Set(w.unbinds) } : {}),
    ...(w.outputs ? { outputs: new Set(w.outputs) } : {}),
    ...(w.mayShow !== undefined ? { mayShow: w.mayShow } : {}),
    ...(w.injects ? { injects: new Set(w.injects) } : {}),
    ...(w.injectedBy ? { injectedBy: new Map(w.injectedBy) } : {}),
    ...(w.lateReads ? { lateReads: new Set(w.lateReads) } : {}),
    ...(w.maybeReads ? { maybeReads: new Set(w.maybeReads) } : {}),
    ...(w.opaque ? { opaque: true } : {}),
    ...(w.ordered ? { ordered: { defs: new Set(w.ordered.defs), refs: new Set(w.ordered.refs), deleted: new Set(w.ordered.deleted), fnRefs: new Set(w.ordered.fnRefs), mutates: new Set(w.ordered.mutates ?? []) } } : {}),
    ...(w.opaqueKind ? { opaqueKind: w.opaqueKind } : {}),
  };
}
