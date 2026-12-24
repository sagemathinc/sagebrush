// ci: web-browser/board-unit.2 order=130 runner=bun
// The library's chunks with packages (web/lib-chunks.mts): a package's
// module that a mode's start imported (recorded at its package path,
// "pkg:<dir>/<path>", src/compile.ts) gets its compiled code in the
// package's group, which is then in that mode's start; nothing recorded
// for a file no package or library has is used.
//   bun web/test-lib-chunks.mjs
import { libChunks, groupOf, familyViolation, MODE_FAMILIES, sageDomainRoot } from "./lib-chunks.mts";

let fails = 0, checks = 0;
const ok = (c, what) => { checks++; if (!c) { fails++; console.log("FAIL " + what); } else console.log("ok   " + what); };
const mod = (path) => ({ path, code: "(function ($g, R) {})", lineMap: [] });
const lib = { "core.py": "C = 1\n", "_matlab.py": "M = 1\n", "scipy/__init__.py": "\n", "other.py": "O = 1\n" };
const packages = {
  registry: { format: 1, modules: { "scipy.io": "@sagebrush/scipy-io@0.1.0", spare: "@sagebrush/spare@0.1.0" }, packages: {
    "@sagebrush/scipy-io@0.1.0": { dir: "scipy-io", root: "py", manifest_sha256: "0".repeat(64), files: { "py/scipy/io/__init__.py": "a".repeat(64), "py/scipy/io/matlab.py": "b".repeat(64) } },
    "@sagebrush/spare@0.1.0": { dir: "spare", root: "py", manifest_sha256: "1".repeat(64), files: { "py/spare.py": "c".repeat(64) } },
  } },
  files: { "scipy-io/py/scipy/io/__init__.py": "from .matlab import loadmat\n", "scipy-io/py/scipy/io/matlab.py": "def loadmat(): pass\n", "spare/py/spare.py": "S = 1\n" },
};
const rec = (modules) => ({ build: "b", modules });
const recordings = {
  py: rec({ "py|core": mod("core.py") }),
  matlab: rec({
    "py|core": mod("core.py"),
    "py|_matlab": mod("_matlab.py"),
    "py|scipy": mod("scipy/__init__.py"),
    "py|scipy.io": mod("pkg:scipy-io/py/scipy/io/__init__.py"),
    "py|scipy.io.matlab": mod("pkg:scipy-io/py/scipy/io/matlab.py"),
    // (a path no package has, and a package path given as a library one)
    "py|ghost": mod("pkg:ghost/py/ghost.py"),
    "py|io2": mod("scipy-io/py/scipy/io/__init__.py"),
  }),
};
const { manifest, chunks } = libChunks(lib, recordings, "b", packages);
const body = (ref) => JSON.parse(chunks.get(ref.file).toString());

const g = manifest.chunks["pkg-scipy-io"];
ok(g?.src && g?.pre, "a package a mode's start imported has a src and a pre chunk: " + JSON.stringify(Object.keys(g ?? {})));
ok(JSON.stringify(Object.keys(body(g.pre).modules)) === JSON.stringify(["py|scipy.io", "py|scipy.io.matlab"]), "its pre chunk holds exactly its modules' code: " + JSON.stringify(Object.keys(body(g.pre).modules)));
ok(body(g.pre).group === "pkg-scipy-io" && body(g.pre).kind === "pre" && body(g.pre).build === "b", "...labelled with its group, kind and build");
ok(manifest.chunks["pkg-spare"]?.src && !manifest.chunks["pkg-spare"].pre, "a package no start imported: sources only");
ok(manifest.modes.matlab.at(-1) === "pkg-scipy-io" && manifest.modes.matlab.includes("core"), "MATLAB's start fetches the package's group, after the library's: " + JSON.stringify(manifest.modes.matlab));
ok(!manifest.modes.matlab.includes("pkg-spare") && !manifest.modes.matlab.some((x) => /ghost/.test(x)), "...and no package it didn't import, nor one that doesn't exist");
const allPre = Object.values(manifest.chunks).filter((c) => c.pre).flatMap((c) => Object.keys(body(c.pre).modules));
ok(!allPre.includes("py|ghost") && !allPre.includes("py|io2"), "recorded code for a file no package or library has is in no chunk: " + JSON.stringify(allPre));
ok(manifest.packages.dirs["scipy-io"] === "pkg-scipy-io" && !("files" in manifest.packages), "the manifest maps each package's directory to its group, not each file");
ok(Object.values(manifest.packages.registry.packages).every((e) => !("files" in e)) && manifest.packages.registry.packages["@sagebrush/scipy-io@0.1.0"].manifest_sha256 === "0".repeat(64), "the manifest's registry has no per-file pins, its other members kept");
ok(JSON.stringify(body(g.src).pins) === JSON.stringify({ id: "@sagebrush/scipy-io@0.1.0", files: packages.registry.packages["@sagebrush/scipy-io@0.1.0"].files }), "the package's src chunk carries its id and pins: " + JSON.stringify(body(g.src).pins));
ok(JSON.stringify(packages.registry.packages["@sagebrush/scipy-io@0.1.0"].files) === JSON.stringify({ "py/scipy/io/__init__.py": "a".repeat(64), "py/scipy/io/matlab.py": "b".repeat(64) }), "the registry passed in (the CLI's) is unchanged");
let noEntry = "";
try { libChunks(lib, recordings, "b", { registry: { packages: {} }, files: packages.files }); } catch (e) { noEntry = String(e.message); }
ok(/has files but no registry entry/.test(noEntry), "a package's files without its registry entry are refused: " + noEntry);
// (without packages: the library's chunks and modes as before)
const plain = libChunks(lib, { py: recordings.py, matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(JSON.stringify(plain.manifest.modes.matlab) === JSON.stringify(["core", "matlab"]) && JSON.stringify(manifest.modes.matlab) === JSON.stringify(["core", "matlab", "mod-scipy", "pkg-scipy-io"]), "without packages, the library's start as before; with them, the same plus scipy's own group (not MATLAB's) and the package's: " + JSON.stringify([plain.manifest.modes.matlab, manifest.modes.matlab]));
// (the order is by kind, never the recording's: a start that imported the package before the mode's own other file
// still lists that file's group first, then the package's)
const pkgFirst = libChunks(lib, { py: recordings.py, matlab: rec({
  "py|core": mod("core.py"),
  "py|scipy.io": mod("pkg:scipy-io/py/scipy/io/__init__.py"),
  "py|scipy.io.matlab": mod("pkg:scipy-io/py/scipy/io/matlab.py"),
  "py|_matlab": mod("_matlab.py"),
  "py|scipy": mod("scipy/__init__.py"),
}) }, "b", packages);
ok(JSON.stringify(pkgFirst.manifest.modes.matlab) === JSON.stringify(["core", "matlab", "mod-scipy", "pkg-scipy-io"]), "a start recorded package-first: its files' own groups still before the package's: " + JSON.stringify(pkgFirst.manifest.modes.matlab));
// (a private module and its public twin share a group; other names that
// would share one are an error)
const twins = libChunks({ "string/__init__.py": "import _string\n", "_string.py": "X = 1\n", "core.py": "" }, { py: rec({}) }, "b");
ok(twins.manifest.files["_string.py"] === "mod-string" && twins.manifest.files["string/__init__.py"] === "mod-string", "_string and string: one group, mod-string");
let clash = "";
try { libChunks({ "a_b.py": "", "a-b.py": "" }, { py: rec({}) }, "b"); } catch (e) { clash = String(e.message); }
ok(/would both be mod-a-b/.test(clash), "two other names that would share a group are refused: " + clash);
// (MATLAB's sparse LU, _matlab_lu and _matlab_colamd, is its own group,
// matlab-lu; the other MATLAB extras, and names that only start alike, stay
// in matlab-more; a file a mode's start compiled stays in that mode's group)
const lu = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_lu.py": "L = 1\n", "_matlab_colamd.py": "C = 1\n", "_matlab_plot.py": "", "_matlab_lu_extra.py": "", "_matlab_colamd_extra.py": "", "_matlab_tex.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
const fl = lu.manifest.files;
ok(fl["_matlab_lu.py"] === "matlab-lu" && fl["_matlab_colamd.py"] === "matlab-lu", "_matlab_lu and _matlab_colamd: matlab-lu");
ok(["_matlab_plot.py", "_matlab_lu_extra.py", "_matlab_colamd_extra.py", "_matlab_tex.py"].every((f) => fl[f] === "matlab-more") && fl["_matlab.py"] === "matlab", "the other MATLAB extras stay in matlab-more, _matlab in matlab: " + JSON.stringify(fl));
ok(lu.manifest.chunks["matlab-lu"]?.src && !lu.manifest.chunks["matlab-lu"].pre && !lu.manifest.modes.matlab.includes("matlab-lu"), "matlab-lu: sources only, and no mode's start fetches it");
ok(JSON.stringify(Object.keys(JSON.parse(lu.chunks.get(lu.manifest.chunks["matlab-lu"].src.file).toString()).files).sort()) === JSON.stringify(["_matlab_colamd.py", "_matlab_lu.py"]), "its chunk holds exactly those two files");
// (MATLAB's data analysis and signal functions, _matlab_data, are their own group, matlab-data: sources only,
// fetched by no start; a name that only starts alike stays in matlab-more)
const md = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_data.py": "D = 1\n", "_matlab_data_extra.py": "", "_matlab_plot.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(md.manifest.files["_matlab_data.py"] === "matlab-data" && md.manifest.files["_matlab_data_extra.py"] === "matlab-more" && md.manifest.files["_matlab_plot.py"] === "matlab-more", "_matlab_data: matlab-data; the others stay in matlab-more: " + JSON.stringify(md.manifest.files));
ok(md.manifest.chunks["matlab-data"]?.src && !md.manifest.chunks["matlab-data"].pre && !md.manifest.modes.matlab.includes("matlab-data"), "matlab-data: sources only, and no mode's start fetches it");
ok(JSON.stringify(Object.keys(JSON.parse(md.chunks.get(md.manifest.chunks["matlab-data"].src.file).toString()).files)) === JSON.stringify(["_matlab_data.py"]), "its chunk holds exactly _matlab_data.py");
// (and MATLAB's function functions, _matlab_funfun, matlab-funfun, the same way)
const mff = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_funfun.py": "F = 1\n", "_matlab_funfun_extra.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(mff.manifest.files["_matlab_funfun.py"] === "matlab-funfun" && mff.manifest.files["_matlab_funfun_extra.py"] === "matlab-more", "_matlab_funfun: matlab-funfun; a name that only starts alike stays in matlab-more");
ok(mff.manifest.chunks["matlab-funfun"]?.src && !mff.manifest.chunks["matlab-funfun"].pre && !mff.manifest.modes.matlab.includes("matlab-funfun"), "matlab-funfun: sources only, and no mode's start fetches it");
// (and eigs, _matlab_eigs, matlab-eigs, the same way)
const meg = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_eigs.py": "E = 1\n", "_matlab_eigs_extra.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(meg.manifest.files["_matlab_eigs.py"] === "matlab-eigs" && meg.manifest.files["_matlab_eigs_extra.py"] === "matlab-more", "_matlab_eigs: matlab-eigs; a name that only starts alike stays in matlab-more");
ok(meg.manifest.chunks["matlab-eigs"]?.src && !meg.manifest.chunks["matlab-eigs"].pre && !meg.manifest.modes.matlab.includes("matlab-eigs"), "matlab-eigs: sources only, and no mode's start fetches it");
// (and the text functions, _matlab_more and _matlab_text, matlab-text, the same way)
const mtx = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_more.py": "M = 1\n", "_matlab_text.py": "", "_matlab_str2num.py": "", "_matlab_arrays.py": "", "_matlab_sets.py": "", "_matlab_files.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(mtx.manifest.files["_matlab_more.py"] === "matlab-text" && mtx.manifest.files["_matlab_text.py"] === "matlab-text" && mtx.manifest.files["_matlab_files.py"] === "matlab-more", "_matlab_more and _matlab_text: matlab-text; _matlab_files stays in matlab-more");
ok(mtx.manifest.files["_matlab_str2num.py"] === "matlab-text" && mtx.manifest.files["_matlab_sets.py"] === "matlab-arrays" && mtx.manifest.files["_matlab_arrays.py"] === "matlab-arrays", "_matlab_str2num: matlab-text; _matlab_sets: matlab-arrays, with setxor");
ok(mtx.manifest.chunks["matlab-text"]?.src && !mtx.manifest.chunks["matlab-text"].pre && !mtx.manifest.modes.matlab.includes("matlab-text"), "matlab-text: sources only, and no mode's start fetches it");
// (and the sparse matrices, _matlab_sparse, matlab-sparse, the same way)
const msp = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_sparse.py": "S = 1\n", "_matlab_sparse_extra.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(msp.manifest.files["_matlab_sparse.py"] === "matlab-sparse" && msp.manifest.files["_matlab_sparse_extra.py"] === "matlab-more", "_matlab_sparse: matlab-sparse; a name that only starts alike stays in matlab-more");
ok(msp.manifest.chunks["matlab-sparse"]?.src && !msp.manifest.chunks["matlab-sparse"].pre && !msp.manifest.modes.matlab.includes("matlab-sparse"), "matlab-sparse: sources only, and no mode's start fetches it");
// (and the factorizations and polynomials, _matlab_linalg and _matlab_poly, matlab-numeric, the same way)
const mnu = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_linalg.py": "L = 1\n", "_matlab_poly.py": "", "_matlab_numeric_more.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(mnu.manifest.files["_matlab_linalg.py"] === "matlab-numeric" && mnu.manifest.files["_matlab_poly.py"] === "matlab-numeric" && mnu.manifest.files["_matlab_numeric_more.py"] === "matlab-more", "_matlab_linalg and _matlab_poly: matlab-numeric; _matlab_numeric_more stays in matlab-more");
ok(mnu.manifest.chunks["matlab-numeric"]?.src && !mnu.manifest.chunks["matlab-numeric"].pre && !mnu.manifest.modes.matlab.includes("matlab-numeric"), "matlab-numeric: sources only, and no mode's start fetches it");
// (and the ODE solvers, _matlab_ode, matlab-ode, the same way; _matlab_ode_stiff stays in matlab-more)
const mod_ = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_ode.py": "O = 1\n", "_matlab_ode_stiff.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(mod_.manifest.files["_matlab_ode.py"] === "matlab-ode" && mod_.manifest.files["_matlab_ode_stiff.py"] === "matlab-more", "_matlab_ode: matlab-ode; _matlab_ode_stiff stays in matlab-more");
ok(mod_.manifest.chunks["matlab-ode"]?.src && !mod_.manifest.chunks["matlab-ode"].pre && !mod_.manifest.modes.matlab.includes("matlab-ode"), "matlab-ode: sources only, and no mode's start fetches it");
// (MATLAB's matrix functions, _matlab_matfun, are their own group too, matlab-matfun: sources only, fetched by no
// start; a name that only starts alike stays in matlab-more)
const mf = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_matfun.py": "M = 1\n", "_matlab_matfun_extra.py": "", "_matlab_plot.py": "" },
  { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
ok(mf.manifest.files["_matlab_matfun.py"] === "matlab-matfun" && mf.manifest.files["_matlab_matfun_extra.py"] === "matlab-more" && mf.manifest.files["_matlab_plot.py"] === "matlab-more", "_matlab_matfun: matlab-matfun; the others stay in matlab-more: " + JSON.stringify(mf.manifest.files));
ok(mf.manifest.chunks["matlab-matfun"]?.src && !mf.manifest.chunks["matlab-matfun"].pre && !mf.manifest.modes.matlab.includes("matlab-matfun"), "matlab-matfun: sources only, and no mode's start fetches it");
ok(JSON.stringify(Object.keys(JSON.parse(mf.chunks.get(mf.manifest.chunks["matlab-matfun"].src.file).toString()).files)) === JSON.stringify(["_matlab_matfun.py"]), "its chunk holds exactly _matlab_matfun.py");
for (const family of ["arguments", "arrays", "text", "fileio"]) {
  const file = `_matlab_${family}.py`, group = `matlab-${family}`;
  const { manifest, chunks } = libChunks({ "core.py": "", "_matlab.py": "", [file]: "M = 1\n", "_matlab_extra.py": "" },
    { py: rec({ "py|core": mod("core.py") }), matlab: rec({ "py|core": mod("core.py"), "py|_matlab": mod("_matlab.py") }) }, "b");
  const chunk = manifest.chunks[group];
  ok(chunk?.src && !chunk.pre && Object.values(manifest.modes).every((start) => !start.includes(group)), group + " is source only and lazy");
  ok(manifest.files[file] === group && Object.keys(JSON.parse(chunks.get(chunk.src.file).toString()).files).join() === file, group + " holds only " + file);
}
const luRec = libChunks({ "core.py": "", "_matlab.py": "", "_matlab_lu.py": "" }, { py: rec({}), matlab: rec({ "py|_matlab": mod("_matlab.py"), "py|_matlab_lu": mod("_matlab_lu.py") }) }, "b");
ok(luRec.manifest.files["_matlab_lu.py"] === "matlab", "a start that compiled _matlab_lu keeps it in its own group (the recordings first)");
// (scipy.interpolate with _bsplines and _fitpack: mod-scipy-interpolate; root's and least_squares' solvers, _minpack
// and _lsq: mod-scipy-minpack; sources only, fetched by no start; scipy's other files stay in mod-scipy)
const spi = libChunks({ "core.py": "", "scipy/__init__.py": "", "scipy/interpolate.py": "I = 1\n", "scipy/_bsplines.py": "B = 1\n", "scipy/_fitpack.py": "F = 1\n", "scipy/_minpack.py": "M = 1\n", "scipy/_lsq.py": "L = 1\n", "scipy/_lsq_extra.py": "", "scipy/optimize.py": "" },
  { py: rec({ "py|core": mod("core.py") }) }, "b");
for (const [group, files] of [["mod-scipy-interpolate", ["scipy/_bsplines.py", "scipy/_fitpack.py", "scipy/interpolate.py"]], ["mod-scipy-minpack", ["scipy/_lsq.py", "scipy/_minpack.py"]]]) {
  const c = spi.manifest.chunks[group];
  ok(c?.src && !c.pre && Object.values(spi.manifest.modes).every((g) => !g.includes(group)), group + ": sources only, and no mode's start fetches it");
  ok(JSON.stringify(Object.keys(JSON.parse(spi.chunks.get(c.src.file).toString()).files).sort()) === JSON.stringify(files), "its chunk holds exactly " + files.join(", "));
}
ok(spi.manifest.files["scipy/_lsq_extra.py"] === "mod-scipy" && spi.manifest.files["scipy/__init__.py"] === "mod-scipy" && spi.manifest.files["scipy/optimize.py"] === "mod-scipy-optimize", "a name that only starts alike stays in mod-scipy: " + JSON.stringify(spi.manifest.files));
// (live data, fredapi, yfinance and their bridge _sbdata_live, is one group, mod-live-data: three top-level
// names, let through the clash check on purpose; a name that only starts alike stays in its own mod- group)
const ld = libChunks({ "core.py": "", "fredapi.py": "F = 1\n", "yfinance.py": "Y = 1\n", "_sbdata_live.py": "S = 1\n", "fredapi_extra.py": "" }, { py: rec({ "py|core": mod("core.py") }) }, "b");
const fd = ld.manifest.files;
ok(["fredapi.py", "yfinance.py", "_sbdata_live.py"].every((f) => fd[f] === "mod-live-data") && fd["fredapi_extra.py"] === "mod-fredapi-extra", "fredapi, yfinance and _sbdata_live: mod-live-data; fredapi_extra its own: " + JSON.stringify(fd));
ok(ld.manifest.chunks["mod-live-data"]?.src && !ld.manifest.chunks["mod-live-data"].pre && Object.values(ld.manifest.modes).every((g) => !g.includes("mod-live-data")), "mod-live-data: sources only, and no mode's start fetches it");
ok(JSON.stringify(Object.keys(JSON.parse(ld.chunks.get(ld.manifest.chunks["mod-live-data"].src.file).toString()).files).sort()) === JSON.stringify(["_sbdata_live.py", "fredapi.py", "yfinance.py"]), "its chunk holds exactly those three files");
// (a Sage domain no start uses is a group of its own, mod-sage-<domain>, fetched the first time one of its names is
// used: _sage_ec_ff is mod-sage-ec-ff, _sage_ec mod-sage-ec; a module the name index's DEPS says another imports at
// module level is in that one's group (_sage_crystals in _sage_lie's), unless that one is a start's; what isn't a
// _sage_<x> or sage_<x> module, the sagebrush package say, stays in sage-more)
const ec = libChunks({ "core.py": "", "sage_all.py": "", "_sage_ec_ff.py": "E = 1\n", "_sage_ec.py": "", "_sage_ec_cubic.py": "", "_sage_lazy.py": "",
  "_sage_lie.py": "", "_sage_crystals.py": "", "_sage_ff.py": "", "_sage_frac.py": "", "sagebrush/__init__.py": "" },
  { py: rec({ "py|core": mod("core.py") }), sage: rec({ "py|core": mod("core.py"), "py|sage_all": mod("sage_all.py"), "py|_sage_frac": mod("_sage_frac.py") }) }, "b");
const fe = ec.manifest.files;
ok(fe["_sage_ec_ff.py"] === "mod-sage-ec-ff", "_sage_ec_ff: mod-sage-ec-ff");
ok(fe["_sage_ec.py"] === "mod-sage-ec" && fe["_sage_ec_cubic.py"] === "mod-sage-ec-cubic" && fe["_sage_lazy.py"] === "mod-sage-lazy" && fe["sage_all.py"] === "sage" && fe["_sage_frac.py"] === "sage",
  "each Sage domain no start uses a group of its own, sage_all and the start's in sage: " + JSON.stringify(fe));
ok(fe["_sage_crystals.py"] === "mod-sage-lie" && fe["_sage_lie.py"] === "mod-sage-lie", "_sage_crystals (DEPS: _sage_lie) in _sage_lie's group: " + JSON.stringify(fe));
ok(fe["_sage_ff.py"] === "mod-sage-ff", "_sage_ff (DEPS: _sage_frac, a start's) a group of its own: " + JSON.stringify(fe));
// (Graph imports sage_plot at module level, but keeps its own group: plot()'s users don't fetch it)
const noStart = { sage: new Set(["_sage_frac.py"]) };
ok(sageDomainRoot("_sage_graph", noStart, { _sage_graph: ["sage_plot"] }) === "_sage_graph" && sageDomainRoot("_sage_crystals", noStart, { _sage_crystals: ["_sage_lie"] }) === "_sage_lie",
  "_sage_graph (DEPS: sage_plot) keeps its own group; _sage_crystals (DEPS: _sage_lie) still follows");
ok(fe["sagebrush/__init__.py"] === "sage-more", "the sagebrush package stays in sage-more: " + JSON.stringify(fe));
ok(ec.manifest.chunks["mod-sage-ec-ff"]?.src && !ec.manifest.chunks["mod-sage-ec-ff"].pre && !ec.manifest.modes.sage.includes("mod-sage-ec-ff"), "mod-sage-ec-ff: sources only, and Sage mode's start doesn't fetch it");
// (GF(p) echelon's binary route, _sage_ffmat_bin, is its own group, mod-sage-ffmat-bin, apart from the
// _sage_ffmat a start loads (mod-sage-ffmat): that start fetches none of it)
const fb = libChunks({ "core.py": "", "_magma.py": "", "_sage_ffmat.py": "M = 1\n", "_sage_ffmat_bin.py": "B = 1\n" },
  { py: rec({ "py|core": mod("core.py") }), magma: rec({ "py|core": mod("core.py"), "py|_magma": mod("_magma.py"), "py|_sage_ffmat": mod("_sage_ffmat.py") }) }, "b");
ok(fb.manifest.files["_sage_ffmat.py"] === "mod-sage-ffmat" && fb.manifest.files["_sage_ffmat_bin.py"] === "mod-sage-ffmat-bin", "_sage_ffmat: mod-sage-ffmat, _sage_ffmat_bin: mod-sage-ffmat-bin: " + JSON.stringify(fb.manifest.files));
ok(fb.manifest.chunks["mod-sage-ffmat-bin"]?.src && !fb.manifest.chunks["mod-sage-ffmat-bin"].pre && Object.values(fb.manifest.modes).every((g) => !g.includes("mod-sage-ffmat-bin")), "mod-sage-ffmat-bin: sources only, and no mode's start fetches it");
// (web/build.ts's ff recording, no mode's start: _sage_ff has its compiled code though no mode fetches it at its start,
// and _sage_ffmat (DEPS: _sage_ff, and _sage_matrix, which the starts of Sage and Magma load) and _sage_ffsub (DEPS:
// _sage_ff) keep groups of their own, sources only)
const lz = libChunks({ "core.py": "", "_magma.py": "", "_sage_frac.py": "", "_sage_matrix.py": "", "_sage_ff.py": "F = 1\n", "_sage_ffmat.py": "", "_sage_ffsub.py": "" },
  { py: rec({ "py|core": mod("core.py") }), magma: rec({ "py|core": mod("core.py"), "py|_magma": mod("_magma.py"), "py|_sage_frac": mod("_sage_frac.py"), "py|_sage_matrix": mod("_sage_matrix.py") }), ff: rec({ "py|core": mod("core.py"), "py|_sage_ff": mod("_sage_ff.py") }) }, "b");
ok(lz.manifest.files["_sage_ff.py"] === "mod-sage-ff" && lz.manifest.chunks["mod-sage-ff"].pre && !Object.values(lz.manifest.modes).flat().includes("mod-sage-ff"), "a module recorded apart from the modes' starts has its compiled code, and no mode's start fetches it: " + JSON.stringify(lz.manifest.modes));
ok(["ffmat", "ffsub"].every((x) => lz.manifest.files[`_sage_${x}.py`] === `mod-sage-${x}` && !lz.manifest.chunks[`mod-sage-${x}`].pre), "_sage_ffmat and _sage_ffsub: groups of their own, sources only: " + JSON.stringify(lz.manifest.files));
// (Rill's routing, design/rill.md §6.1 and §6.5: Rill's start is checked last, so a file another start uses stays in
// core, sci or sage; the start's own files are rill; Rill's other files go by family, never mod-rill; no other mode's
// start fetches a Rill group; and the offline inventory's Rill item owns every rill-* group)
const rl = libChunks({ "core.py": "", "shared.py": "", "sage_all.py": "", "_sage_shared.py": "", "_rill/__init__.py": "", "_rill/eval.py": "",
  "_rill/stats/lm.py": "", "_rill/base/strings.py": "", "_rill/ggplot2/geom.py": "", "_rill/dplyr/groups.py": "", "_rill/dplyr/across.py": "", "_rill/dplyr/cases.py": "", "_rill/dplyr/verbs.py": "", "_rill/dplyr/joins.py": "", "_rill/tibble.py": "",
  "_rill/data/mtcars.py": "", "_rill/graphics.py": "", "_rill/plots.py": "", "_rill/gl.py": "", "_rill/vecops.py": "",
  "_rill/rare.py": "", "_rill/listops.py": "", "_rill/framecol.py": "", "_rill/listassign.py": "", "_rill/callfns.py": "", "_rill/sysframes.py": "", "_rill/language.py": "", "_rill/evalenv.py": "", "_rill/conditions.py": "", "_rill/deparse.py": "", "_rill/errors.py": "", "_rill/jumps.py": "", "_rill/messages.py": "", "_rill/tries.py": "", "_rill/warnings.py": "", "_rill/seqs.py": "", "_rill/group.py": "",
  "_rill/arrayfns.py": "", "_rill/timing.py": "", "_rill/combn.py": "", "_rill/everyday.py": "", "_rill/moretext.py": "", "_rill/noquote.py": "", "_rill/onneed.py": "", "_rill/runs.py": "", "_rill/setops.py": "", "_rill/tri.py": "", "_rill/writetab.py": "",
  "_rill/_distmath.py": "", "_rill/dist.py": "", "_rill/rng.py": "",
  "_rill/alleq.py": "", "_rill/dfassign.py": "", "_rill/dfbind.py": "", "_rill/dfops.py": "", "_rill/merge.py": "",
  "_rill/ftables.py": "", "_rill/margins.py": "", "_rill/tablefns.py": "",
  "_rill/attrs.py": "", "_rill/marks.py": "", "_rill/methcall.py": "", "_rill/printing.py": "", "_rill/replace.py": "", "_rill/s3.py": "",
  "_rill/textfns.py": "", "_rill/regex.py": "", "_rill/rxfollow.py": "", "_rill/rxread.py": "", "_rill/rxsame.py": "" }, {
  py: rec({ "py|core": mod("core.py"), "py|shared": mod("shared.py") }),
  sage: rec({ "py|core": mod("core.py"), "py|sage_all": mod("sage_all.py"), "py|_sage_shared": mod("_sage_shared.py") }),
  rill: rec({ "py|core": mod("core.py"), "py|shared": mod("shared.py"), "py|_sage_shared": mod("_sage_shared.py"), "py|_rill": mod("_rill/__init__.py"), "py|_rill.eval": mod("_rill/eval.py") }),
}, "b");
const fr = rl.manifest.files;
ok(fr["_rill/__init__.py"] === "rill" && fr["_rill/eval.py"] === "rill", "Rill's start's own files: rill");
ok(fr["shared.py"] === "core" && fr["_sage_shared.py"] === "sage", "a file another start uses stays in core or sage, never rill: " + JSON.stringify([fr["shared.py"], fr["_sage_shared.py"]]));
ok(fr["_rill/ggplot2/geom.py"] === "rill-ggplot2", "_rill/ggplot2/**: rill-ggplot2");
ok(fr["_rill/dplyr/groups.py"] === "rill-dplyr" && fr["_rill/tibble.py"] === "rill-dplyr", "_rill/dplyr/** and _rill/tibble.py: rill-dplyr");
ok(fr["_rill/dplyr/across.py"] === "rill-dplyr-more" && fr["_rill/dplyr/cases.py"] === "rill-dplyr-more" && fr["_rill/dplyr/verbs.py"] === "rill-dplyr-verbs" && fr["_rill/dplyr/joins.py"] === "rill-dplyr-verbs", "_rill/dplyr/across.py and cases.py: rill-dplyr-more; verbs.py and joins.py: rill-dplyr-verbs");
ok(fr["_rill/data/mtcars.py"] === "rill-data", "_rill/data/**: rill-data");
ok(fr["_rill/graphics.py"] === "rill-graphics", "_rill/graphics.py: rill-graphics");
ok(fr["_rill/plots.py"] === "rill-plots", "_rill/plots.py: rill-plots");
ok(fr["_rill/vecops.py"] === "rill-vectors" && fr["_rill/gl.py"] === "rill-vectors", "_rill/vecops.py and _rill/gl.py: rill-vectors");
ok(["textfns", "regex", "rxfollow", "rxread", "rxsame"].every((f) => fr[`_rill/${f}.py`] === "rill-text"), "_rill/textfns.py, regex.py, rxfollow.py, rxread.py and rxsame.py: rill-text");
ok(fr["_rill/seqs.py"] === "rill-seqs" && fr["_rill/rare.py"] === "rill-seqs", "_rill/seqs.py and _rill/rare.py: rill-seqs");
ok(["_distmath", "dist", "rng"].every((m) => fr[`_rill/${m}.py`] === "rill-dist"), "distributions and random numbers: rill-dist");
ok(fr["_rill/group.py"] === "rill-group", "_rill/group.py: rill-group");
ok(["alleq", "dfassign", "dfbind", "dfops", "merge"].every((m) => fr[`_rill/${m}.py`] === "rill-df"), "what works on data frames: rill-df");
ok(["ftables", "margins", "tablefns"].every((m) => fr[`_rill/${m}.py`] === "rill-tables"), "tables and margins: rill-tables");
ok(["attrs", "marks", "methcall", "printing", "replace", "s3"].every((m) => fr[`_rill/${m}.py`] === "rill-s3"), "attributes and S3 classes: rill-s3");
ok(["listops", "framecol", "listassign"].every((f) => fr[`_rill/${f}.py`] === "rill-lists"), "_rill/listops.py, _rill/framecol.py and _rill/listassign.py: rill-lists");
ok(["arrayfns", "combn", "everyday", "moretext", "noquote", "onneed", "runs", "setops", "tri", "writetab"].every((f) => fr[`_rill/${f}.py`] === "rill-everyday"), "union, noquote and the other everyday functions: rill-everyday");
ok(fr["_rill/timing.py"] === "rill-timing", "_rill/timing.py: rill-timing");
ok(fr["_rill/callfns.py"] === "rill-calls" && fr["_rill/sysframes.py"] === "rill-calls", "_rill/callfns.py and _rill/sysframes.py: rill-calls");
ok(["conditions", "deparse", "errors", "evalenv", "jumps", "language", "messages", "tries", "warnings"].every((m) => fr[`_rill/${m}.py`] === "rill-language"), "_rill's code as values, its errors, warnings and their handlers: rill-language");
ok(["_rill/stats/lm.py", "_rill/base/strings.py"].every((f) => fr[f] === "rill-more"), "any other _rill/** file: rill-more");
ok(!Object.values(fr).includes("mod-rill"), "no file is mod-rill");
ok(JSON.stringify(rl.manifest.modes.rill) === JSON.stringify(["core", "sage", "rill"]), "Rill's start fetches its start group and the groups it shares, in START_ORDER: " + JSON.stringify(rl.manifest.modes.rill));
ok(Object.entries(rl.manifest.modes).every(([m, gs]) => m === "rill" || !gs.some((g) => g.startsWith("rill"))), "no other mode's start includes a Rill group: " + JSON.stringify(rl.manifest.modes));
ok(rl.manifest.chunks.rill?.pre && ["rill-more", "rill-ggplot2", "rill-dplyr", "rill-dplyr-more", "rill-dplyr-verbs", "rill-data", "rill-graphics", "rill-plots", "rill-vectors", "rill-seqs", "rill-dist", "rill-group", "rill-df", "rill-tables", "rill-s3", "rill-calls", "rill-lists", "rill-language", "rill-everyday", "rill-timing", "rill-text"].every((g) => rl.manifest.chunks[g]?.src && !rl.manifest.chunks[g].pre), "rill has its compiled code; the families no start uses, sources only");
// (a group no start fetches, compiled ahead from a recording of its first use: only its own modules, in no mode's start)
const lib2 = { "core.py": "", "_rill/__init__.py": "", "_rill/vecops.py": "V = 1\n", "_rill/lm.py": "L = 1\n" };
const starts2 = { py: rec({ "py|core": mod("core.py") }), rill: rec({ "py|core": mod("core.py"), "py|_rill": mod("_rill/__init__.py") }) };
const vec = rec({ "py|core": mod("core.py"), "py|_rill": mod("_rill/__init__.py"), "py|_rill.vecops": mod("_rill/vecops.py"), "py|_rill.lm": mod("_rill/lm.py") });
const lt = libChunks(lib2, starts2, "b", undefined, { "rill-vectors": vec });
ok(JSON.stringify(Object.keys(JSON.parse(lt.chunks.get(lt.manifest.chunks["rill-vectors"].pre.file).toString()).modules)) === JSON.stringify(["py|_rill.vecops"]) && !lt.manifest.chunks["rill-more"].pre,
  "a later recording: its own group's modules compiled ahead, another group's dropped");
ok(!Object.values(lt.manifest.modes).some((g) => g.includes("rill-vectors")) && lt.manifest.chunks.rill.pre.sha256 === libChunks(lib2, starts2, "b").manifest.chunks.rill.pre.sha256, "…no mode's start fetches it, and the start's compiled code is unchanged");
const refused = (later) => { try { libChunks(lib2, starts2, "b", undefined, later); return ""; } catch (e) { return e.message; } };
ok(/has no module/.test(refused({ "rill-vectors": rec({}) })) && /in a mode's start/.test(refused({ rill: vec })) && /not this build's/.test(refused({ "rill-vectors": { ...vec, build: "c" } })), "…and one of another build, of no module or of a start's group is refused");
const { itemOfGroup } = await import("./offline-inventory.mts");
ok(["rill", "rill-more", "rill-ggplot2", "rill-dplyr", "rill-dplyr-more", "rill-dplyr-verbs", "rill-data", "rill-graphics", "rill-plots", "rill-vectors", "rill-seqs", "rill-dist", "rill-group", "rill-df", "rill-tables", "rill-s3", "rill-calls", "rill-lists", "rill-language", "rill-everyday", "rill-timing", "rill-text"].every((g) => itemOfGroup(g) === "rill"), "the offline inventory's Rill item owns every Rill group");
// (Sprig's routing, design/sprig-mvp.md §6.1 and §6.4: Sprig's start is checked last, so a file another start uses
// (Rill's included) stays in theirs; the start's own files are sprig; _sprig/plot.py is sprig-plot and any other
// _sprig/** file sprig-more, never mod-sprig; no other mode's start fetches a Sprig group; and the offline inventory's
// Sprig item owns every sprig-* group)
const sp = libChunks({ "core.py": "", "shared.py": "", "sage_all.py": "", "_sage_shared.py": "", "_rill/__init__.py": "", "_rill/both.py": "",
  "_sprig/__init__.py": "", "_sprig/eval.py": "", "_sprig/plot.py": "", "_sprig/math.py": "", "_sprig/sub/lists.py": "" }, {
  py: rec({ "py|core": mod("core.py"), "py|shared": mod("shared.py") }),
  sage: rec({ "py|core": mod("core.py"), "py|sage_all": mod("sage_all.py"), "py|_sage_shared": mod("_sage_shared.py") }),
  rill: rec({ "py|core": mod("core.py"), "py|_rill": mod("_rill/__init__.py"), "py|_rill.both": mod("_rill/both.py") }),
  sprig: rec({ "py|core": mod("core.py"), "py|shared": mod("shared.py"), "py|_sage_shared": mod("_sage_shared.py"), "py|_rill.both": mod("_rill/both.py"),
    "py|_sprig": mod("_sprig/__init__.py"), "py|_sprig.eval": mod("_sprig/eval.py") }),
}, "b");
const fs2 = sp.manifest.files;
ok(fs2["_sprig/__init__.py"] === "sprig" && fs2["_sprig/eval.py"] === "sprig", "Sprig's start's own files: sprig");
ok(fs2["shared.py"] === "core" && fs2["_sage_shared.py"] === "sage" && fs2["_rill/both.py"] === "rill", "a file another start uses stays in core, sage or rill, never sprig: " + JSON.stringify([fs2["shared.py"], fs2["_sage_shared.py"], fs2["_rill/both.py"]]));
ok(fs2["_sprig/plot.py"] === "sprig-plot", "_sprig/plot.py: sprig-plot");
ok(fs2["_sprig/math.py"] === "sprig-more" && fs2["_sprig/sub/lists.py"] === "sprig-more", "any other _sprig/** file: sprig-more");
ok(!Object.values(fs2).includes("mod-sprig"), "no file is mod-sprig");
ok(JSON.stringify(sp.manifest.modes.sprig) === JSON.stringify(["core", "sage", "rill", "sprig"]), "Sprig's start fetches its start group and the groups it shares, in START_ORDER: " + JSON.stringify(sp.manifest.modes.sprig));
ok(Object.entries(sp.manifest.modes).every(([m, gs]) => m === "sprig" || !gs.some((g) => g.startsWith("sprig"))), "no other mode's start includes a Sprig group: " + JSON.stringify(sp.manifest.modes));
ok(!sp.manifest.modes.sprig.includes("sprig-plot") && !sp.manifest.modes.sprig.includes("sprig-more"), "Sprig's start fetches neither sprig-plot nor sprig-more");
ok(sp.manifest.chunks.sprig?.pre && ["sprig-more", "sprig-plot"].every((g) => sp.manifest.chunks[g]?.src && !sp.manifest.chunks[g].pre), "sprig has its compiled code; the groups no start uses, sources only");
ok(["sprig", "sprig-more", "sprig-plot"].every((g) => itemOfGroup(g) === "sprig"), "the offline inventory's Sprig item owns every Sprig group");
// (a mode's group holds only that mode's own families, MODE_FAMILIES: any other file a start imports gets a group of its
// own, so importing it never fetches a mode's start (import time fetched MATLAB's, weakref Magma's, os.path sci's).
// _pytime and _tzrules, the time module's, are one shared family group, mod-time)
{
  const own = { sci: "numpy/__init__.py", sage: "_sage_ff.py", matlab: "_matlab.py", magma: "_magma.py", rill: "_rill/__init__.py", sprig: "_sprig/__init__.py" };
  const other = ["weakref.py", "posixpath.py", "_pytime.py", "_tzrules.py", "_special.py", "_memguard.py", "importlib/__init__.py", "_padic.py", "_sage_ffsub.py", "_matlab_x.py"];
  for (const m of Object.keys(MODE_FAMILIES)) {
    // (each mode's start imports its own file and every other one; Sage's family file _sage_ffsub and MATLAB's
    // _matlab_x, in other modes' starts, are other files there)
    const lib = Object.fromEntries([...Object.values(own), ...other, "core.py"].map((p) => [p, ""]));
    const sets = { py: new Set(["core.py"]), [m]: new Set([own[m], ...other]) };
    const got = Object.fromEntries(other.map((p) => [p, groupOf(p, sets)]));
    ok(groupOf(own[m], sets) === m, `${m}'s own file stays in ${m}: ${own[m]}`);
    ok(other.every((p) => (MODE_FAMILIES[m](p.split("/")[0].replace(/\.py$/, "")) ? got[p] === m : got[p] !== m && !Object.hasOwn(MODE_FAMILIES, got[p]))), `${m}'s start: every other file a group of its own, never ${m}'s nor another mode's: ` + JSON.stringify(got));
    const r = libChunks(lib, { py: { build: "b", modules: { "py|core": mod("core.py") } }, [m]: { build: "b", modules: Object.fromEntries(["core.py", own[m], ...other].map((p) => ["py|" + p, mod(p)])) } }, "b");
    ok(r.manifest.files["_pytime.py"] === "mod-time" && r.manifest.files["_tzrules.py"] === "mod-time" && JSON.stringify(Object.keys(JSON.parse(r.chunks.get(r.manifest.chunks["mod-time"].src.file).toString()).files).sort()) === JSON.stringify(["_pytime.py", "_tzrules.py"]), `${m}: _pytime and _tzrules, one shared group mod-time, its chunk exactly those two`);
    // (sci is no mode's start of its own: numpy's import)
    if (m === "sci") continue;
    const gs = r.manifest.modes[m];
    ok(gs[0] === "core" && gs.includes(m) && gs.indexOf(m) < gs.indexOf("mod-time") && gs.includes("mod-weakref"), `${m}'s start fetches core, then ${m}, then its files' own groups: ` + JSON.stringify(gs));
  }
  ok(familyViolation("weakref.py", "magma") !== null && familyViolation("_magma.py", "magma") === null && familyViolation("weakref.py", "mod-weakref") === null && familyViolation("os.py", "core") === null,
    "the build's check: a file outside a mode's families in that mode's group is refused; its own family, a mod- group or core is not");
  let refused = "";
  try { familyViolation("posixpath.py", "sci") && (() => { throw new Error(familyViolation("posixpath.py", "sci")); })(); } catch (e) { refused = String(e.message); }
  ok(/posixpath\.py is in the sci group, but isn't one of sci's own files/.test(refused), "...and says which file and group: " + refused);
}
// (numpy._ufunc_loops, which numpy imports on a ufunc call's first dtype=, signature= or casting='no' or 'equiv': its
// own group, neither numpy's other lazy files' (mod-numpy) nor, while sci's start doesn't import it, sci's)
ok(groupOf("numpy/_ufunc_loops.py", { py: new Set(["core.py"]), sci: new Set(["numpy/__init__.py"]) }) === "mod-numpy-ufunc-loops" && groupOf("numpy/_linalg_complex.py", { py: new Set(["core.py"]), sci: new Set(["numpy/__init__.py"]) }) === "mod-numpy",
  "numpy._ufunc_loops is mod-numpy-ufunc-loops, numpy's other lazy files mod-numpy");
console.log(`${checks - fails}/${checks} checks passed`);
process.exit(fails ? 1 : 0);
