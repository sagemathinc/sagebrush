#!/bin/bash
# Copy the Python files shared by pyjs (lib/) and the CPython package
# (engine/py/python/sagebrush): the Sage-compatible layer and the engine
# wrappers.  lib/ (and packages/) is the source of truth.  With --check, only report copies
# that differ (CI); the documentation indexes, below, are written either way.
set -e
cd "$(dirname "$0")/.."
DEST=engine/py/python/sagebrush
[ -f lib/sage_all.py ] || { echo "no lib/sage_all.py: the sources are missing, so nothing is synced" >&2; exit 1; }
# Sage mode's files: every lib/sage*.py and lib/_sage*.py (a new one needs no line here), and the shared
# files named below, one per line and sorted, so two branches that each add one rarely conflict
SHARED="
_capacity.py
_cmap_data.py
_display_budget.py
_erh.py
_figures.py
_graph_spring.py
_graphics.py
_interact.py
_limits.py
_memguard.py
_padic.py
_parents.py
_pdf.py
_png.py
_pyjs_docsearch.py
_pyjs_doctest.py
_pyjs_help.py
_special.py
_units/__init__.py
_units/table.py
_viewer3d.py
"
pairs=()
for src in lib/sage*.py lib/_sage*.py; do
  case $src in lib/_sage_integers.py) pairs+=("$src:$DEST/_integers.py"); continue ;; esac  # (sagebrush.sage's own, under its old name)
  case $src in lib/_sage_python.py) continue ;; esac  # (the runtime's `import sage`: under CPython a real Sage may be installed)
  case $src in lib/_sage_lazy_fixture.py) continue ;; esac  # (a test's module: not in the package)
  pairs+=("$src:$DEST/_sagelib/${src#lib/}")
done
for f in $SHARED; do pairs+=("lib/$f:$DEST/_sagelib/$f"); done
for f in _farey.py nf.py poly.py linalg.py preparse.py records.py progress.py world.py hands.py _estimates.py things.py textures.py tree.py bodies.py; do pairs+=("lib/sagebrush/$f:$DEST/$f"); done
# (and Sage mode's packages, packages/<name>/py/*.py, which lib/ no longer
# has: scripts/packages.mjs; the CPython package keeps them as before)
for f in packages/cremona-small/py/*.py; do pairs+=("$f:$DEST/_sagelib/${f##*/}"); done
# (and the workspace verbs' schema, for sagebrush-mcp's workspace tools:
# web/workspace/schema.json, written by web/workspace/verbs.ts)
[ -f web/workspace/schema.json ] && pairs+=("web/workspace/schema.json:$DEST/workspace_schema.json")
for pair in "${pairs[@]}"; do
  case $pair in *:*:*) echo "a file name with a colon can't be synced: $pair" >&2; exit 1 ;; esac
done
bad=0
# (a copy whose source is gone, deleted or renamed: reported by --check, else removed, but only when it is exactly the
# file git has at HEAD, so nothing is lost.  _sbraster.py is the package's own file, not a copy)
for dst in "$DEST"/_sagelib/*.py "$DEST"/_sagelib/_units/*.py; do
  [ -e "$dst" ] || [ -L "$dst" ] || continue
  [ "${dst##*/}" = _sbraster.py ] && continue
  for pair in "${pairs[@]}"; do [ "${pair#*:}" = "$dst" ] && continue 2; done
  if [ "$1" = "--check" ]; then
    echo "no source: $dst (run scripts/sync-python-package.sh)"; bad=1
  elif git cat-file -e "HEAD:./$dst" 2>/dev/null && git show "HEAD:./$dst" | cmp -s - "$dst"; then
    echo "removed, its source is gone: $dst"; rm "$dst"
  else
    echo "left alone, no source and not as committed: $dst"
  fi
done
for pair in "${pairs[@]}"; do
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
