// The library files the CLI embeds lazily (P3a design note, accepted Nov 7): a second gzip blob in lib.gen.js, decoded
// the first time one of its files is read (an import), never at startup (src/lib-embed.ts). Only modules no mode's start
// imports belong here; test/lib-embed.test.ts holds the guards (a fresh start decodes it 0 times; importing one of
// its modules, once). The browser's worker needs no list: a file no start uses is a chunk group of its own
// (web/lib-chunks.mts), fetched on import already.
// (an entry ending in "/" is a package: every file under it; one ending in "*", every file whose path starts so)
export const LAZY_LIB = ["pathlib/", "glob.py", "fnmatch.py", "stat.py", "ntpath.py", "genericpath.py", "errno.py", "_os_lazy.py", "difflib.py", "shutil.py", "pyexpat.py", "xml/", "_io_text.py", "_codecs_stream.py", "_io.py", "plotly/", "logging/", "_atexit.py", "gzip.py", "compression/", "_zlib_stream.py", "ast.py", "_ast.py", "_ast_unparse.py", "queue.py", "_queue.py", "bz2.py", "_bz2.py", "_blake2.py", "importlib/util.py", "importlib/resources/", "string/templatelib.py"];

const has = (entries, p) => entries.some((e) => (e.endsWith("*") ? p.startsWith(e.slice(0, -1)) : e.endsWith("/") ? p.startsWith(e) : p === e));

/** Is library path `p` (relative to lib/) in pathlib's lazy blob? */
export function isLazyLib(p) {
  return has(LAZY_LIB, p);
}

// The keyed family blobs beyond pathlib's (design/rill.md §6.3, daybreak2's ruling for Rill A1.1): each family is a
// blob of its own, decoded only by the first read of one of its files, so a Python or Sage start decodes none and a
// Rill start only Rill's. A family is listed here only once it has files (rill-more, rill-ggplot2, rill-dplyr and
// rill-data join as their first files land); its files are exactly those its entries name (Rill's parts have no entry:
// familyOf's rule names theirs).  Sprig's (design/sprig-mvp.md
// §6.3) holds its start's files; sprig-more and sprig-plot join as their first files land.
export const LAZY_FAMILIES = {
  // (the packs' Python files, imported by the functions that use them)
  packs: ["_packs/"],
  "magma-more": ["_magma_codes.py", "_magma_modforms.py", "_magma_coeffpoly.py", "_magma_constructors.py", "_magma_ffmore.py", "_magma_inplace.py", "_magma_matrix.py", "_magma_mpoly.py", "_magma_polyfamilies.py", "_magma_polyparts.py",
    "_magma_ratfun.py", "_magma_series.py", "_magma_try.py", "_magma_verbose.py"],
  "magma-everyday": ["_magma_assoc.py"],
  "magma-groups": ["_magma_groups_more.py", "_magma_matgroups.py"],
  "magma-mat": ["_magma_mat_*"],
  "magma-num": ["_magma_num_*", "_magma_seq_*"],
  "magma-curves": ["_magma_curves.py"],
  "magma-universe": ["_magma_universe.py"],
  "rill-more": ["_rill/datasets.py", "_rill/graphics.py", "_rill/kernels.py", "_rill/packed.py"],
  "rill-dplyr": ["_rill/dplyr/", "_rill/tibble.py"],
  "rill-data": ["_rill/data/"],
  "rill-adapt": ["_rill/adapt.py"],
  rill: ["_rill/"],
  sprig: ["_sprig/"],
};

// The rest of the library, by mode and library, each a blob of its own as well: `sagebrush -c 1` reads no library
// file, so it decodes no blob, and the other starts only their own. "base" holds the standard library's modules that
// the starts share; another family's name without "-more" or "-rest", what the mode's start reads. A file that no
// entry names is in "rest" (REST below), which no mode's start decodes. A start that comes to import a file of
// another family pays for that whole blob: web/test-cli-lazy-lib.mjs fails then, and the import should go to where it
// is used, or the file to the start's family.
export const LIB_FAMILIES = {
  base: ["operator.py", "_operator.py", "fractions.py", "functools.py", "abc.py", "_py_abc.py", "_weakrefset.py", "_pytypes.py", "collections/", "_collections_abc.py", "itertools.py", "reprlib.py", "_thread.py", "numbers.py", "weakref.py", "copy.py", "copyreg.py", "json/", "codecs.py", "_codecs.py", "importlib/__init__.py", "warnings.py", "posixpath.py", "random.py", "_pytime.py", "_tzrules.py", "_limits.py", "_memguard.py", "_display_budget.py", "_capacity.py", "_figures.py", "_graphics.py", "_interact.py", "_pyjs_docsearch.py"],
  sage: ["sage_all.py", "_parents.py", "_sage_lazy.py", "_sage_expr.py", "_sage_poly.py", "_sage_frac.py", "_sage_real.py", "_sage_cc.py", "_sage_matrix.py", "_sage_shim.py", "_sage_lang.py", "_sage_integer.py", "_sage_names.py", "sagebrush/__init__.py", "sagebrush/modsym.py", "sagebrush/_farey.py", "sagebrush/_engine.py", "sagebrush/ap.py", "sagebrush/mf.py", "sagebrush/poly.py", "sagebrush/nf.py", "sagebrush/linalg.py"],
  // (what factoring a polynomial or a determinant loads first)
  "sage-fields": ["_sage_hyperelliptic.py", "_sage_qqbar.py", "_sage_ff.py", "_sage_ffmat.py", "_sage_padic.py", "_padic.py"],
  "sage-more": ["_sage_*", "sage_*", "sagebrush/"],
  magma: ["_magma.py"],
  "magma-rest": ["_magma*"],
  matlab: ["_matlab.py", "_matlab_files.py", "_matlab_numeric.py", "_matlab_special.py", "_matlab_fn/__init__.py", "_matlab_fn/_table.py"],
  "matlab-more": ["_matlab*"],
  special: ["_special.py", "_special_ibeta.py"],
  numpy: ["numpy/"],
  scipy: ["scipy/", "_scipy*"],
  sympy: ["sympy/"],
  matplotlib: ["matplotlib/", "mpl_toolkits/", "_cmap_data.py"],
};
/** The family of a file that no entry above names. */
export const REST = "rest";

/** The keyed family of library path `p` (the first whose entries name it, else REST), or null for a file of pathlib's
 * blob (isLazyLib), the unkeyed one. Each of Rill's parts, _rill/parts/<part>/, is a family of its own, rill-<part>
 * (web/lib-chunks.mts partGroup names its group the same); their names, _rill/parts/names/, are Rill's start's. */
export function familyOf(p) {
  const part = /^_rill\/parts\/([^/]+)\//.exec(p)?.[1];
  if (part !== undefined && part !== "names") return "rill-" + part.replace(/_/g, "-");
  for (const [key, entries] of [...Object.entries(LAZY_FAMILIES), ...Object.entries(LIB_FAMILIES)]) if (has(entries, p)) return key;
  return isLazyLib(p) ? null : REST;
}
