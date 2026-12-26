// The library files the CLI embeds lazily (P3a design note, accepted Nov 7): a second gzip blob in lib.gen.js, decoded
// the first time one of its files is read (an import), never at startup (src/lib-embed.ts). Only modules no mode's start
// imports belong here; test/lib-embed.test.ts holds the guards (a fresh start decodes it 0 times; importing one of
// its modules, once). The browser's worker needs no list: a file no start uses is a chunk group of its own
// (web/lib-chunks.mts), fetched on import already.
// (an entry ending in "/" is a package: every file under it)
export const LAZY_LIB = ["pathlib/", "glob.py", "fnmatch.py", "stat.py", "ntpath.py", "genericpath.py", "errno.py", "_os_lazy.py", "difflib.py", "shutil.py", "pyexpat.py", "xml/", "_io_text.py", "_codecs_stream.py", "_io.py", "plotly/", "logging/", "_atexit.py", "gzip.py", "compression/", "_zlib_stream.py", "ast.py", "_ast.py", "_ast_unparse.py", "queue.py", "_queue.py", "bz2.py", "_bz2.py", "_blake2.py", "importlib/util.py", "importlib/resources/", "string/templatelib.py"];

/** Is library path `p` (relative to lib/) in pathlib's lazy blob? */
export function isLazyLib(p) {
  return LAZY_LIB.some((e) => (e.endsWith("/") ? p.startsWith(e) : p === e));
}

// The keyed family blobs beyond pathlib's (design/rill.md §6.3, daybreak2's ruling for Rill A1.1): each family is a
// blob of its own, decoded only by the first read of one of its files, so a Python or Sage start decodes none and a
// Rill start only Rill's. A family is listed here only once it has files (rill-more, rill-ggplot2, rill-dplyr and
// rill-data join as their first files land); its files are exactly those its entries name (Rill's parts have no entry:
// familyOf's rule names theirs).  Sprig's (design/sprig-mvp.md
// §6.3) holds its start's files; sprig-more and sprig-plot join as their first files land.
export const LAZY_FAMILIES = {
  "magma-more": ["_magma_coeffpoly.py", "_magma_constructors.py", "_magma_ffmore.py", "_magma_matrix.py", "_magma_mpoly.py"],
  "magma-universe": ["_magma_universe.py"],
  "rill-more": ["_rill/datasets.py", "_rill/graphics.py", "_rill/kernels.py", "_rill/packed.py"],
  "rill-dplyr": ["_rill/dplyr/", "_rill/tibble.py"],
  "rill-data": ["_rill/data/"],
  "rill-adapt": ["_rill/adapt.py"],
  rill: ["_rill/"],
  sprig: ["_sprig/"],
};

/** The keyed family of library path `p`, or null (pathlib's blob, isLazyLib, is the unkeyed one). Each of Rill's parts,
 * _rill/parts/<part>/, is a family of its own, rill-<part> (web/lib-chunks.mts partGroup names its group the same);
 * their names, _rill/parts/names/, are Rill's start's. */
export function familyOf(p) {
  const part = /^_rill\/parts\/([^/]+)\//.exec(p)?.[1];
  if (part !== undefined && part !== "names") return "rill-" + part.replace(/_/g, "-");
  for (const [key, entries] of Object.entries(LAZY_FAMILIES)) if (entries.some((e) => (e.endsWith("/") ? p.startsWith(e) : p === e))) return key;
  return null;
}
