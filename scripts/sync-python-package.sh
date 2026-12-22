#!/bin/bash
# Copy the Python files shared by pyjs (lib/) and the CPython package
# (engine/py/python/sagebrush): the Sage-compatible layer and the engine
# wrappers.  lib/ (and packages/) is the source of truth.  With --check, only report copies
# that differ (CI); the documentation indexes, below, are written either way.
set -e
cd "$(dirname "$0")/.."
DEST=engine/py/python/sagebrush
SAGE="sage_all.py _sage_names.py _sage_table.py _sage_cached.py _limits.py _memguard.py _graph_spring.py sage_permgroup.py _sage_group_algebra.py sage_plot.py sage_plot3d.py sage_plot_fields.py _viewer3d.py _sage_expr.py _sage_quadrature.py _sage_expr_more.py _sage_logforms.py _sage_lang.py _sage_integer.py _sage_nt_more.py _sage_matrix.py _sage_matrix_more.py _sage_matrix_sr.py _sage_modular.py _sage_modsym.py _erh.py _sage_nf.py _sage_nf_relative.py _sage_ec.py _sage_ec_qq.py _sage_ec_local.py _sage_ec_cubic.py _sage_ec_ff.py _sage_ec_plot.py _sage_ec_rr.py _sage_ec_torsion.py _sage_ff.py _sage_ff_inexact.py _sage_ffsub.py _sage_ffmat.py _sage_ffmat_more.py _sage_ffmat_bin.py _sage_mpmat.py _sage_qqbar.py _sage_mpoly.py _sage_frac.py _sage_frac_more.py _sage_real.py _sage_rdf.py _sage_series.py _sage_nfpoly.py _padic.py _sage_padic.py _sage_padic_ext.py _sage_padic_lseries.py _sage_graph.py _sage_sandpile.py _sage_lie.py _sage_crystals.py _sage_lazy.py _sage_combinat.py _sage_polyhedra.py _sage_coding.py _sage_manifolds.py _sage_milp.py _sage_hmf.py _sage_shim.py _sage_poly.py _sage_rpoly.py _sage_numfun.py _graphics.py _png.py _pdf.py _interact.py _sage_interact.py _pyjs_help.py _pyjs_doctest.py _pyjs_docsearch.py _special.py _display_budget.py _capacity.py _parents.py"
pairs=""
for f in $SAGE; do pairs="$pairs lib/$f:$DEST/_sagelib/$f"; done
pairs="$pairs lib/_sage_module_paths.py:$DEST/_sagelib/_sage_module_paths.py"
for f in _farey.py nf.py poly.py linalg.py preparse.py records.py progress.py _estimates.py; do pairs="$pairs lib/sagebrush/$f:$DEST/$f"; done
# (and Sage mode's packages, packages/<name>/py/*.py, which lib/ no longer
# has: scripts/packages.mjs; the CPython package keeps them as before)
for f in packages/cremona-small/py/*.py; do pairs="$pairs $f:$DEST/_sagelib/${f##*/}"; done
# (and the workspace verbs' schema, for sagebrush-mcp's workspace tools:
# web/workspace/schema.json, written by web/workspace/verbs.ts)
[ -f web/workspace/schema.json ] && pairs="$pairs web/workspace/schema.json:$DEST/workspace_schema.json"
bad=0
# (every Sage-layer module of lib/ has its twin in the package: one missing
# from SAGE was neither copied nor checked, so its absence went unnoticed;
# the one exception, the lazy-import shim's test fixture, is pyjs's only)
NOT_PACKAGED="_sage_lazy_fixture.py"
for f in lib/_sage_*.py lib/sage_*.py; do
  b=${f#lib/}
  case " $SAGE $NOT_PACKAGED " in
    *" $b "*) ;;
    *) echo "not in the package: $f (add it to SAGE in scripts/sync-python-package.sh)"; bad=1 ;;
  esac
done
for pair in $pairs; do
  src=${pair%%:*}; dst=${pair#*:}
  if [ "$1" = "--check" ]; then
    cmp -s "$src" "$dst" || { echo "out of date: $dst (run scripts/sync-python-package.sh)"; bad=1; }
  else
    mkdir -p "$(dirname "$dst")"; cp "$src" "$dst"
  fi
done
# the documentation indexes (lib/_pyjs_docsearch.py, and Python mode's,
# lib/_python_docsearch.py), for search_doc and the MCP server's search_docs,
# made by the CLI bundle (node scripts/build-cli.mjs); the package cannot build
# Python mode's itself: under CPython, numpy is NumPy, not Sagebrush's.  They
# are build outputs, not in git (.gitignore): written in both modes, before
# maturin packages the directory (ci.yml's engine-cpython, pypi.yml), and never
# left stale: without the CLI this is an error, not a skip
# (private temporary files: several worktrees and agents run this at once)
if [ ! -f build/cli/pyjs.cjs ]; then
  echo "no CLI (build/cli/pyjs.cjs) to make $DEST/_sagelib/docs-index*.json: run node scripts/build-cli.mjs first" >&2
  exit 1
fi
index=$(mktemp)
trap 'rm -f "$index"' EXIT
for pair in _pyjs_docsearch:docs-index.json _python_docsearch:docs-index-python.json; do
  mod=${pair%%:*}; out=$DEST/_sagelib/${pair#*:}
  # (no links to the source, as before, so a wheel's index names no commit:
  # lib/_catalog.py source_ref; one entry per line: docs-index-lines.mjs)
  SAGEBRUSH_SOURCE_REF= node build/cli/pyjs.cjs -m $mod --index | node scripts/docs-index-lines.mjs > "$index"
  cp "$index" $out && chmod 644 $out
done
exit $bad
