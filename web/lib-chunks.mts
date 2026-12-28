// The Python library for the browser in chunks (web/build.ts): the worker
// carries only a manifest, and fetches a chunk the first time a module of it
// is imported (web/lib-lazy.ts), or when a mode that needs it starts.  A blank
// Python notebook then loads none of it; Sage mode fetches Sage's.
//
// A group is a set of library files, and has two chunks: its sources ("src",
// needed to import any of them) and their code compiled when the site was
// built ("pre", src/compile.ts's precompiled entries; used only if it is
// there).  The groups come from what each mode's start compiled (the
// recordings, SAGEBRUSH_PRECOMPILE_OUT): a file goes to the first of
//   core    what plain Python imports first, and what Sage and the
//           scientific modules share
//   sci     numpy, matplotlib, k3d (MATLAB's start too; scipy.io
//           is a package's, @sagebrush/scipy-io)
//   sage    Sage mode's start (Magma's too)
//   matlab  MATLAB mode's start
//   magma   Magma mode's start
//   rill    Rill's (R's) start, checked after the others, so a file another start
//           uses stays in theirs (design/rill.md §6.1)
//   sprig   Sprig's start, checked last (design/sprig-mvp.md §6.1)
// that it is in; files no start uses are grouped by family (sage-more,
// matlab-more, or the area of MATLAB_AREAS it is in, magma-more; MATLAB's sparse LU, _matlab_lu and _matlab_colamd,
// is matlab-lu, and its matrix functions, _matlab_matfun, matlab-matfun) or are a group of their own (mod-<name>: a
// top-level module or package, its name in lowercase letters, digits and
// "-"; scipy.special, scipy.stats, scipy.optimize, scipy.linalg, scipy.ndimage, scipy.spatial, scipy.signal and scipy.sparse are mod-scipy-special,
// mod-scipy-stats, mod-scipy-optimize, mod-scipy-linalg, mod-scipy-ndimage, mod-scipy-spatial, mod-scipy-signal and mod-scipy-sparse, apart from scipy's other submodules (scipy.interpolate with
// _bsplines and _fitpack is mod-scipy-interpolate, scipy._minpack and _lsq mod-scipy-minpack, scipy.cluster mod-scipy-cluster, and scipy.sparse.csgraph is mod-scipy-csgraph); numpy._ufunc_loops is mod-numpy-ufunc-loops; numpy._object_loops is mod-numpy-object-loops; numpy._random_more is mod-numpy-random-more; numpy._geev_wasm is mod-numpy-geev-wasm;
// matplotlib._colorbar is mod-matplotlib-colorbar;
// fredapi, yfinance and _sbdata_live together are mod-live-data; each of Rill's parts, _rill/parts/<part>/, is
// rill-<part>, and what they share, _rill/adapt.py, rill-adapt).  Each package (packages/<name>/, scripts/packages.mjs) is a group too,
// pkg-<name>, its files by "<name>/<path>", with its compiled code too if a
// mode's start imports it (recorded as "pkg:<name>/<path>"), and in that
// mode's start then; the manifest carries the packages' registry
// (src/compile.ts checks each file against it).  A chunk's file name has its content's
// SHA-256, and the manifest the whole hash, which the worker checks before it
// uses one (design/security.md, SEC-8D6-1: a cached copy is origin storage).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export type Recording = { build: string; modules: Record<string, { code: string; lineMap: unknown; path: string }> };
export type ChunkRef = { file: string; sha256: string; size: number };
export type LibManifest = {
  build: string;
  /** library path -> its group */
  files: Record<string, string>;
  /** group -> its chunks */
  chunks: Record<string, { src: ChunkRef; pre?: ChunkRef }>;
  /** mode -> the groups its start needs, fetched when the mode starts */
  modes: Record<string, string[]>;
  /** the packages' registry without each package's per-file pins (`files`), and each package's directory -> its
   * group: a package file "<dir>/<path>" is in its directory's group. The pins are in the package's own src chunk
   * (`pins`), which the manifest pins by its SHA-256, so they are checked when the package is first used; the
   * startup worker carries neither (#6906's size ruling) */
  packages: { registry: unknown; dirs: Record<string, string> };
  /** group -> its offline item (web/offline-inventory.mts), set by web/build.ts */
  items?: Record<string, string>;
  /** the groups that are online only (web/build.ts, ONLINE_ONLY): never kept for offline use */
  onlineOnly?: string[];
  /** the groups the browser keeps once used, outside the offline download (web/build.ts, KEPT_ONCE) */
  keptOnce?: string[];
  /** compiler code, only on a decorated call */
  jit?: ChunkRef;
  /** the pinned zone data's index (web/tzdata-chunks.mts), for a browser's time */
  tzdata?: ChunkRef & { version: string };
  /** the packs' index (web/algos-chunk.mts) */
  algos?: ChunkRef;
};
export type Packages = { registry: { packages: Record<string, { dir: string; files?: Record<string, string> }> }; files: Record<string, string> };

export const START_ORDER = ["core", "sci", "sage", "matlab", "magma", "rill", "sprig"] as const;

// (the mod- groups groupOf gives several top-level names on purpose, which the clash check below lets through)
const SHARED_MOD_GROUPS = new Set(["mod-live-data", "mod-pathlib", "mod-xml", "mod-time"]);
// (each mode's own families: a mode's group holds only these.  Any other file its start imports gets a group of its
// own (or its family's: the time module's _pytime and _tzrules, mod-time), so importing it never fetches a mode's
// start: `import time` fetched MATLAB's, weakref Magma's and os.path the scientific group (and Rill's
// `import operator` before them).  libChunks refuses a build where a mode's group holds anything else.)
export const MODE_FAMILIES: Record<string, (top: string) => boolean> = {
  sci: (t) => ["numpy", "matplotlib", "k3d", "scipy", "IPython", "mpl_toolkits", "pylab"].includes(t),
  sage: (t) => /^_?sage/.test(t),
  matlab: (t) => /^_matlab/.test(t),
  magma: (t) => /^_magma/.test(t),
  rill: (t) => t === "_rill",
  sprig: (t) => t === "_sprig",
};
const SHARED_FAMILY: Record<string, string> = { _pytime: "mod-time", _tzrules: "mod-time" };

/** why `path` may not be in `group` (a mode's group holds only that mode's own families), or null */
export function familyViolation(path: string, group: string): string | null {
  if (!Object.hasOwn(MODE_FAMILIES, group) || MODE_FAMILIES[group](path.split("/")[0].replace(/\.py$/, ""))) return null;
  return `library chunks: ${path} is in the ${group} group, but isn't one of ${group}'s own files (MODE_FAMILIES): a mode's start would fetch the whole ${group} group for it`;
}
// (pathlib and what it imports, CPython 3.14's Lib modules (P3a), imported together: one group, fetched on import, so
// the service worker and the manifest name one group, not eight; the CLI embeds the same files lazily,
// scripts/lazy-lib.mjs. None may be in a mode's start: libChunks refuses the build if one is.)
const PATHLIB_FAMILY = new Set(["pathlib", "glob", "fnmatch", "stat", "ntpath", "genericpath", "errno", "_os_lazy"]);
// (the xml package and the parser under it, pyexpat (P3c): one group, mod-xml, as the hardening review's SIZE design clear has
// it; xml.etree needs the parser always, so two groups would only add a fetch. Lazily embedded in the CLI too)
const XML_FAMILY = new Set(["xml", "pyexpat"]);

// (Rill's groups that aren't a part's: a part of one of these names would be merged into it)
const RILL_GROUPS = new Set(["more", "dplyr", "data", "stats", "ggplot2", "adapt"]);

/** the group of Rill's part in the folder `folder` (lib/_rill/parts/<folder>/) */
export function partGroup(folder: string): string {
  if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(folder) || RILL_GROUPS.has(folder)) throw new Error(`library chunks: lib/_rill/parts/${folder}/ can't be a part's folder: its group's name, rill-${folder}, is taken or has other characters than a-z, 0-9 and "_"`);
  return "rill-" + folder.replace(/_/g, "-");
}

/** the group of a file of lib/_matlab_fn/, matlab-fn-<subject>, by the first word of its name.  The subjects are these
 * few, so that a new small file adds nothing to the manifest every page loads but its own name.  The files of an area in
 * MATLAB_AREAS are apart from their subject. */
const MATLAB_SUBJECTS = ["arrays", "data", "files", "geometry", "graphics", "graphs", "interp", "language", "linalg", "numeric", "sparse", "system", "tables", "text", "time"];
function matlabFnGroup(path: string): string {
  const file = path.slice("_matlab_fn/".length);
  if (file.startsWith("_")) return "matlab-more";
  const subject = /^([a-z]+)_[a-z0-9_]+\.py$/.exec(file)?.[1];
  if (subject === undefined || !MATLAB_SUBJECTS.includes(subject)) throw new Error(`library chunks: lib/_matlab_fn/${file}: the name must be <subject>_<area>.py, the subject one of ${MATLAB_SUBJECTS.join(", ")}`);
  return "matlab-fn-" + subject;
}

/** the areas of MATLAB whose files are a group of their own, matlab-<area>, in place of matlab-more or their subject's:
 * files used together, so that the first call of a function fetches its area and not a megabyte of others.  A pattern is
 * for the whole path without "_matlab_" and ".py", and a file is in the first area that has it; an area may name files
 * that are not there yet.  Few areas rather than one group for each file: every group has an entry in the manifest each
 * page loads and in the offline inventory (web/offline-inventory.mts, inventoryRaw). */
const MATLAB_AREAS: [area: string, files: RegExp][] = [
  ["hdf5", /^((fn\/)?_?hdf5|fn\/files_(hdf5|netcdf)\w*)$/],
  ["fits", /^fn\/files_fits$/],
  ["datastore", /^fn\/files_(datastore|dsfileset|archives)$/],
  ["images", /^fn\/(_image_files|_tiff_files|files_(images|tiff))$/],
  ["xml", /^fn\/(_xml_\w+|files_xml)$/],
  ["sheets", /^fn\/(_|files_)spreadsheet$/],
  ["textfiles", /^fn\/files_(readtable|writetable|lines)$/],
  ["delimited", /^fn\/files_(delimited|savescript)$/],
  ["dates", /^(datetime|dates_num|fn\/_zones|fn\/time_\w+)$/],
  ["tables", /^fn\/(_table\w*|_timetable\w*|tables_\w+|data_group)$/],
  ["classdef", /^classdef$/],
  ["classes", /^fn\/language_(classes|abstract|names)$/],
  ["unittest", /^fn\/language_unittest$/],
  ["eval", /^fn\/language_eval$/],
  ["publish", /^fn\/language_(publish|python|checkcode|memoize|inputparser)$/],
  ["background", /^fn\/system_(background|session)$/],
  ["odeobj", /^fn\/numeric_odeobj$/],
  ["gallery", /^fn\/arrays_gallery$/],
  ["graphs", /^fn\/_?graphs_\w+$/],
  ["polyshape", /^fn\/(geometry_polyshape|_polyclip|_polyplot)$/],
  ["tex", /^(tex|latexrun|textopts)$/],
  ["polar", /^fn\/graphics_polar$/],
  ["charts3d", /^fn\/graphics_(charts3d|surfaces|funplots|annotation)$/],
  ["objects", /^fn\/graphics_(objects|interactions|regions|colors|animation)$/],
  ["charts", /^fn\/graphics_(piechart|heatmap|bubble\w*|geo|binscatter|yyaxis|optimplot|histogram2|savefig)$/],
  ["fields", /^fn\/graphics_(vector_fields|camera|contour3|fill3|alpha|fonts|tiles)$/],
  ["print", /^fn\/_(print|paper|graphics_props)$/],
];
export function matlabAreaGroup(path: string): string | null {
  const name = path.slice("_matlab_".length, -".py".length);
  const area = MATLAB_AREAS.find(([, files]) => files.test(name))?.[0];
  return area === undefined ? null : "matlab-" + area;
}

export function groupOf(path: string, sets: Record<string, Set<string>>): string {
  if (sets.py?.has(path) || (sets.sci?.has(path) && sets.sage?.has(path))) return "core";
  const top = path.split("/")[0].replace(/\.py$/, "");
  for (const g of ["sci", "sage", "matlab", "magma", "rill", "sprig"]) if (sets[g]?.has(path) && MODE_FAMILIES[g](top)) return g;
  // (a start's file that isn't that mode's own: a group of its own, never the mode's, nor another family's extras)
  if (["sci", "sage", "matlab", "magma", "rill", "sprig"].some((g) => sets[g]?.has(path))) return SHARED_FAMILY[top] ?? modGroup(top);
  // (Rill's files no start uses, by family, before the generic mod- fallback so none is ever mod-rill: the final
  // routing from A1's first file, so no later phase renames or removes a group, design/rill.md §6.1)
  if (top === "_rill") {
    if (/^_rill\/ggplot2\//.test(path)) return "rill-ggplot2";
    if (/^_rill\/(dplyr\/|tibble\.py$)/.test(path)) return "rill-dplyr";
    if (/^_rill\/data\//.test(path)) return "rill-data";
    // (a part of Rill's, _rill/parts/<part>/: a group of its own, rill-<part> with "-" for "_", fetched when one of its
    // functions is first used.  The names every part gives R's start, parts/names/, are the start's own)
    const part = /^_rill\/parts\/([^/]+)\//.exec(path)?.[1];
    if (part !== undefined && part !== "names") return partGroup(part);
    // (var, sd, cov, cor and median, each imported at its first call: a group of their own, so rill-more's other users
    // don't fetch them)
    if (/^_rill\/(spread|median)\.py$/.test(path)) return "rill-stats";
    // (what the parts share, imported at the first use of any part's name: a group of its own, for the same reason)
    if (path === "_rill/adapt.py") return "rill-adapt";
    return "rill-more";
  }
  // (Sprig's files no start uses, the same way: plotting is its own group, anything else sprig-more, never mod-sprig;
  // final from S1's first file, design/sprig-mvp.md §6.1)
  if (top === "_sprig") return path === "_sprig/plot.py" ? "sprig-plot" : "sprig-more";
  if (PATHLIB_FAMILY.has(top)) return "mod-pathlib";
  if (XML_FAMILY.has(top)) return "mod-xml";
  // The shim's module path data shares the lazy Sage extras chunk.
  if (top === "_sage_module_paths") return "sage-more";
  // (a Sage-layer module no start uses, a domain's: a group of its own, mod-sage-<domain>, fetched the first time one
  // of its names is used (Sage mode's session loads a domain then: lib/_sage_lazy.py, lib/_sage_names.py); a module
  // another imports at module level (the index's DEPS) is in that one's group, so the two come in one fetch)
  if (/^_?sage_[a-z0-9_]+$/.test(top)) return sageDomainGroup(top, sets);
  if (/^_?sage/.test(top)) return "sage-more";
  // (live data's small modules, imported together: fredapi and its bridge, and yfinance's refusal; one group,
  // design-data-access r3.1)
  if (top === "fredapi" || top === "yfinance" || top === "_sbdata_live") return "mod-live-data";
  // (MATLAB mode's sparse LU, imported only by a measured sparse solve: its
  // own group, so the other MATLAB extras' users don't fetch it)
  if (/^_matlab_(lu|colamd)$/.test(top)) return "matlab-lu";
  // (MATLAB's data analysis and signal functions, imported only by those built-ins' first call: their own group;
  // one lazy group per MATLAB family, design/matlab.md)
  if (/^_matlab_(data|rescale)$/.test(top)) return "matlab-data";
  // (MATLAB's function functions, the same way: matlab-funfun; the methods some of them import have their own)
  if (top === "_matlab_funfun") return "matlab-funfun";
  if (top === "_matlab_quadrature") return "matlab-quadrature"; // (integral, quadgk, quad, integral2 and integral3 only)
  if (top === "_matlab_nnls") return "matlab-nnls"; // (lsqnonneg only)
  // (and the figures and plots, the same way: matlab-plot)
  if (/^_matlab_(plot|spy|subplot)$/.test(top)) return "matlab-plot";
  // (and the text functions with the number and index conversions, the same way, and _matlab_text, which imports them)
  if (/^_matlab_(more|text|str2num|mat2str)$/.test(top)) return "matlab-text";
  // (and the sparse matrices, the same way: matlab-sparse)
  if (/^_matlab_sparse(_large)?$/.test(top)) return "matlab-sparse";
  // (and the matrix factorizations with the polynomial, interpolation and counting functions: matlab-numeric)
  if (/^_matlab_(linalg|poly|interp|null_rational|rank)$/.test(top)) return "matlab-numeric";
  // (and eigs, the same way: matlab-eigs)
  if (top === "_matlab_eigs") return "matlab-eigs";
  // (and the nonstiff ODE solvers, the same way: matlab-ode)
  if (/^_matlab_(ode|rk)$/.test(top)) return "matlab-ode";
  // (MATLAB's matrix functions, sqrtm, logm, funm and expm's triangular case, imported only by those built-ins:
  // their own group, so that matlab-more's other users don't fetch them; one lazy group per MATLAB family,
  // design/matlab.md)
  if (top === "_matlab_matfun") return "matlab-matfun";
  // (the set functions, with the array functions: setxor is one of these; and the random numbers; and the colon's
  // elements and the scaling by powers of two, which rank, null and rescale import)
  if (/^_matlab_(sets|random|linspace|colon|pow2)$/.test(top)) return "matlab-arrays";
  // (magic, invhilb, del2, corrcoef, sprand, normest and the few-point spline, used by several families: their own group)
  if (top === "_matlab_matrices") return "matlab-matrices";
  if (/^_matlab_(arguments|arrays|text|fileio)$/.test(top)) return "matlab-" + top.slice("_matlab_".length);
  // (the files of one area, used together: matlab-<area>, MATLAB_AREAS; the name of a file of _matlab_fn is checked first)
  if (top === "_matlab_fn") {
    const subject = matlabFnGroup(path);
    return matlabAreaGroup(path) ?? subject;
  }
  if (/^_matlab/.test(top)) return matlabAreaGroup(path) ?? "matlab-more";
  if (top === "_magma_curves") return "magma-curves";
  // (rational functions with the parts and families of polynomials; and Sort with the row and column operations: a
  // group each, so that magma-more's other users don't fetch them)
  if (/^_magma_(ratfun|polyparts|polyfamilies)$/.test(top)) return "magma-polys";
  if (top === "_magma_inplace") return "magma-inplace";
  if (/^_magma/.test(top)) return "magma-more";
  // (scipy.special, scipy.stats, scipy.optimize, scipy.linalg, scipy.ndimage, scipy.spatial, scipy.signal and scipy.sparse (with sparse.linalg): each a group of its own,
  // mod-scipy-special, mod-scipy-stats, mod-scipy-optimize, mod-scipy-linalg, mod-scipy-ndimage, mod-scipy-spatial, mod-scipy-signal and mod-scipy-sparse, so that
  // importing scipy's other submodules (mod-scipy) doesn't fetch them, nor they
  // those)
  // (scipy.sparse.csgraph, the graph algorithms, imported at their first use: a group of its own, mod-scipy-csgraph)
  if (path === "scipy/sparse/csgraph.py") return "mod-scipy-csgraph";
  const sub = /^scipy\/(special|stats|optimize|linalg|ndimage|spatial|signal|sparse)(?:\.py$|\/)/.exec(path);
  if (sub) return "mod-scipy-" + sub[1];
  // (scipy.interpolate with its splines, and the solvers behind scipy.optimize's root and least_squares, imported by
  // those calls only: a group each, so that neither mod-scipy's nor mod-scipy-optimize's other users fetch them)
  if (/^scipy\/(interpolate|_bsplines|_fitpack)\.py$/.test(path)) return "mod-scipy-interpolate";
  if (/^scipy\/(_minpack|_lsq)\.py$/.test(path)) return "mod-scipy-minpack";
  // (scipy.cluster: likewise)
  if (path.startsWith("scipy/cluster/")) return "mod-scipy-cluster";
  // (numpy._ufunc_loops, the ufunc loop selection, imported by a ufunc call's first dtype=, signature= or casting='no'
  // or 'equiv': a group of its own, mod-numpy-ufunc-loops, apart from numpy's other lazy files (mod-numpy), so that
  // neither's users fetch the other)
  if (path === "numpy/_ufunc_loops.py") return "mod-numpy-ufunc-loops";
  // (numpy._object_loops, the ufuncs' loops of Python objects, imported by the first call that needs one: likewise)
  if (path === "numpy/_object_loops.py") return "mod-numpy-object-loops";
  // (numpy._random_more, numpy.random's seldom-used parts, imported by their first use: a group of its own too)
  if (path === "numpy/_random_more.py") return "mod-numpy-random-more";
  // (numpy's seldom-used functions of arrays: those that skip NaNs, the partitions and splits)
  if (/^numpy\/_(nanfunctions|manip)\.py$/.test(path)) return "mod-numpy-arrays";
  // (loadtxt, savetxt, fromfile and tofile: a group of its own)
  if (path === "numpy/_npyio.py") return "mod-numpy-io";
  // (matplotlib._colorbar, imported by a figure's first colorbar: a group of its own, mod-matplotlib-colorbar, so that a
  // plot without one doesn't fetch it with matplotlib's other lazy files (mod-matplotlib))
  if (path === "matplotlib/_colorbar.py") return "mod-matplotlib-colorbar";
  // (numpy._geev_wasm, the compiled kernel of eig and eigvals, imported by their first call for 4 rows or more: its own)
  if (path === "numpy/_geev_wasm.py") return "mod-numpy-geev-wasm";
  return modGroup(top);
}
// Sage-layer modules whose group is their own though they import another at module level: Graph imports sage_plot,
// and in its group plot()'s users, more than Graph's, would fetch Graph's 66 kB too (16 kB compressed), to save
// Graph's users one fetch; _sage_nf imports its ideals inside functions, so a number field alone doesn't fetch them;
// _sage_additive_groups takes helpers from _sage_groups, whose users (GL, AbelianGroup) seldom need it; sage_plot takes
// the matrix and field pictures' helpers inside functions, so a plain plot() doesn't fetch them
const SAGE_OWN_GROUP = new Set(["_sage_additive_groups", "_sage_graph", "_sage_graph_more", "_sage_graph_plot", "_sage_nf_ideal", "sage_plot_fields"]);
// The group of Sage-layer module `top` no start uses: its DEPS parent's, while that isn't a start's, else its own
function sageDomainGroup(top: string, sets: Record<string, Set<string>>): string {
  return "mod-sage-" + sageDomainRoot(top, sets).replace(/^_?sage_/, "").replace(/_/g, "-");
}
// (the module whose group it is: following DEPS while there's exactly one parent no start uses, except from a
// module in SAGE_OWN_GROUP)
export function sageDomainRoot(top: string, sets: Record<string, Set<string>>, deps: Record<string, string[]> = sageDeps()): string {
  for (let seen = new Set<string>(); !seen.has(top) && !SAGE_OWN_GROUP.has(top); ) {
    seen.add(top);
    const parents = (deps[top] ?? []).filter((p) => !Object.values(sets).some((s) => s?.has(p + ".py")));
    if (parents.length !== 1) break;
    top = parents[0];
  }
  return top;
}
let sageDepsCache: Record<string, string[]> | null = null;
/** The name index's DEPS (lib/_sage_names.py): module -> the Sage-layer modules it imports at module level */
export function sageDeps(): Record<string, string[]> {
  if (sageDepsCache !== null) return sageDepsCache;
  const text = readFileSync(new URL("../lib/_sage_names.py", import.meta.url), "utf8");
  const block = /^DEPS = \{\n([\s\S]*?)^\}/m.exec(text);
  if (!block) throw new Error("library chunks: lib/_sage_names.py has no DEPS block");
  const deps: Record<string, string[]> = {};
  for (const m of block[1].matchAll(/^\s*'([\w]+)': \(([^)]*)\),?$/gm)) deps[m[1]] = [...m[2].matchAll(/'([\w]+)'/g)].map((x) => x[1]);
  return (sageDepsCache = deps);
}
// (lowercase letters, digits and "-": an engine file's name has nothing
// else, web/engines.ts; mod-future for __future__, mod-ipython for IPython)
const modGroup = (top: string) => "mod-" + top.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** The chunks (name -> bytes) and the manifest, for `lib` (path -> source)
 * and each recording: the modes' starts, and modules kept compiled ahead though no mode's start imports them
 * (web/build.ts STARTS). */
export function libChunks(lib: Record<string, string>, recordings: Record<string, Recording>, build: string, packages: Packages = { registry: { packages: {} }, files: {} }): { manifest: LibManifest; chunks: Map<string, Buffer> } {
  for (const [m, r] of Object.entries(recordings)) if (r.build !== build) throw new Error(`the ${m} recording is not this build's`);
  const sets = Object.fromEntries(Object.entries(recordings).map(([m, r]) => [m, new Set(Object.values(r.modules).map((x) => x.path))]));
  const files: Record<string, string> = {};
  const src = new Map<string, Record<string, string>>();
  const pre = new Map<string, Recording["modules"]>();
  const tops = new Map<string, string>();
  for (const path of Object.keys(lib).sort()) {
    const g = groupOf(path, sets);
    // (a lazily embedded module is in no start: P3a's guard, the browser's half; web/test-cli-lazy-lib.mjs the CLI's)
    if ((PATHLIB_FAMILY.has(path.split("/")[0].replace(/\.py$/, "")) && g !== "mod-pathlib") || (XML_FAMILY.has(path.split("/")[0].replace(/\.py$/, "")) && g !== "mod-xml")) throw new Error(`library chunks: ${path} is lazily embedded but a mode's start imports it (${g})`);
    // (two top-level names that would share a group's name: never silently
    // merged, but for a private module and its public twin, _string and
    // string, which are imported together)
    // (a Sage domain's group holds the modules DEPS joins to it: their root module is the group's one name)
    const raw = path.split("/")[0].replace(/\.py$/, "");
    const top = g.startsWith("mod-sage-") && /^_?sage_[a-z0-9_]+$/.test(raw) ? sageDomainRoot(raw, sets) : raw.replace(/^_(?!_)/, "");
    if (g.startsWith("mod-") && !SHARED_MOD_GROUPS.has(g) && (tops.get(g) ?? top) !== top) throw new Error(`library chunks: ${tops.get(g)} and ${top} would both be ${g}`);
    tops.set(g, top);
    const bad = familyViolation(path, g);
    if (bad) throw new Error(bad);
    // (a part of Rill's that R's start imports: every R session would fetch it, and its functions' group wouldn't have it)
    const part = /^_rill\/parts\/([^/]+)\//.exec(path)?.[1];
    if (part !== undefined && part !== "names" && g !== partGroup(part)) throw new Error(`library chunks: a mode's start imports ${path} (${g}): a part's modules are imported when one of its functions is first used, lib/_rill/parts/__init__.py`);
    files[path] = g;
    (src.get(g) ?? src.set(g, {}).get(g)!)[path] = lib[path];
  }
  // (a package's files: one group, its file by "<dir>/<path>"; its registry entry's pins go into that group's chunk)
  const pkgFiles: Record<string, string> = {};
  const pkgGroups = new Map<string, Record<string, string>>();
  const dirs: Record<string, string> = {};
  for (const key of Object.keys(packages.files).sort()) {
    const dir = key.split("/")[0], g = "pkg-" + dir;
    if (src.has(g)) throw new Error(`library chunks: ${g} is a library group's name too`);
    pkgFiles[key] = g;
    dirs[dir] = g;
    (pkgGroups.get(g) ?? pkgGroups.set(g, {}).get(g)!)[key] = packages.files[key];
  }
  const entries = packages.registry.packages;
  const pinsOf = new Map<string, { id: string; files: Record<string, string> }>();
  const slim: Record<string, unknown> = {};
  for (const id of Object.keys(entries).sort()) {
    const { files: pins, ...rest } = entries[id];
    slim[id] = rest;
    if (Object.hasOwn(dirs, rest.dir)) pinsOf.set(dirs[rest.dir], { id, files: pins ?? {} });
  }
  for (const g of pkgGroups.keys()) if (!pinsOf.has(g)) throw new Error(`library chunks: ${g} has files but no registry entry`);
  // (a recorded module's group: a library file's, or a package file's,
  // "pkg:<dir>/<path>" in the recording, src/compile.ts precompiledPath)
  const groupOfPath = (p: string): string | undefined => (p.startsWith("pkg:") ? (Object.hasOwn(pkgFiles, p.slice(4)) ? pkgFiles[p.slice(4)] : undefined) : Object.hasOwn(files, p) ? files[p] : undefined);
  for (const r of Object.values(recordings))
    for (const [key, m] of Object.entries(r.modules)) {
      // (compiled from the library's or a package's own file: anything else is not used)
      const g = groupOfPath(m.path);
      if (g === undefined) continue;
      (pre.get(g) ?? pre.set(g, {}).get(g)!)[key] = m;
    }
  const chunks = new Map<string, Buffer>();
  const put = (g: string, kind: string, value: unknown): ChunkRef => {
    const bytes = Buffer.from(JSON.stringify({ build, group: g, kind, ...(value as object) }));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const file = `lib/${g}.${kind}.${sha256.slice(0, 16)}.json`;
    chunks.set(file, bytes);
    return { file, sha256, size: bytes.length };
  };
  const refs: LibManifest["chunks"] = {};
  for (const [g, f] of [...src].sort((a, b) => a[0].localeCompare(b[0]))) {
    const modules = pre.get(g);
    refs[g] = { src: put(g, "src", { files: f }), ...(modules ? { pre: put(g, "pre", { modules: Object.fromEntries(Object.entries(modules).sort((a, b) => a[0].localeCompare(b[0]))) }) } : {}) };
  }
  for (const [g, f] of [...pkgGroups].sort((a, b) => a[0].localeCompare(b[0]))) {
    const modules = pre.get(g);
    refs[g] = { src: put(g, "src", { files: f, pins: pinsOf.get(g) }), ...(modules ? { pre: put(g, "pre", { modules: Object.fromEntries(Object.entries(modules).sort((a, b) => a[0].localeCompare(b[0]))) }) } : {}) };
  }
  // (a mode's start: the library's groups in START_ORDER, then its files' own groups, then the packages' it imported)
  const rank = (g: string) => {
    const i = START_ORDER.indexOf(g as any);
    return g.startsWith("pkg-") ? START_ORDER.length + 1 : i >= 0 ? i : START_ORDER.length;
  };
  const modes: Record<string, string[]> = {};
  for (const m of ["sage", "matlab", "magma", "rill", "sprig"]) {
    if (!sets[m]) continue;
    const gs = new Set([...sets[m]].map(groupOfPath).filter((g): g is string => g !== undefined));
    modes[m] = [...gs].sort((a, b) => rank(a) - rank(b));
  }
  return { manifest: { build, files, chunks: refs, modes, packages: { registry: { ...packages.registry, packages: slim }, dirs } }, chunks };
}
