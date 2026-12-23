# CPython fallback gaps · 2026-12-22

Ranked by impact on a notebook user. [Table](results/2026-12-22/table.md) · [Inputs](rows/python/) · [Native outputs](rows/python/ORACLE.json) · [Browser outputs](results/2026-12-22/python.json) · [First run](results/2026-12-17/table.md)

Gaps to turning the fallback runtimes on by default (load failures, offline caching, size budget, classroom flows) are ranked separately in [gaps-default-on.md](gaps-default-on.md).

Sagebrush ships Pyodide unmodified. The repeat downloads and oversized allocation error below document limits of that fallback configuration.

Since the first run, the notebook's project files became visible and writable in CPython (#17485). The file rows **read-text**, **path-read**, **listdir**, **write-text**, **append** and **binary** and the pandas rows **read-csv** and **write-csv** now pass. **savefig** now saves its project file and fails only on the warnings below. **perf-cold** passed in the first run and now fails, see section 2.

## 1. Singular inversion silently returns invalid numbers

For **singular**, `np.linalg.inv(np.zeros((2, 2)))` raises `LinAlgError` natively. The notebook displays a 2 × 2 array of NaNs and finishes successfully. Code relying on the exception can continue with invalid data.

## 2. The first cell downloads more than its budget

**perf-cold** · A cold load transferred 8,995,854 bytes against a limit of 8,000,000. The first run measured 6,510,746. The runtime now loads IPython before the first cell, for magics, `?` and `get_ipython` (#17484). A per-file count of a separate cold load attributes 2,489,983 of its 8,995,693 bytes to the IPython wheel and its 11 dependencies, led by Pygments (1.21 MB), IPython (0.61 MB) and prompt_toolkit (0.38 MB). The other 6,505,710 bytes are Pyodide itself, as before. On the same machine, the build from before that change took 2.31 seconds to first output and 6,505,647 bytes, against 4.63 seconds now. The limit is unchanged, so this row fails until the download shrinks or the limit is reconsidered.

## 3. Repeat visits can download Pyodide again

**perf-cached** · A fresh notebook page in the same Chrome profile transferred 8,993,042 bytes after an 8,995,854-byte cold load. The target is zero repeat bytes. With the HTTP cache primed and the service worker bypassed, first output still took 4.56 seconds. Every run so far missed this target. See the [performance rows](results/2026-12-22/perf/table.md).

A separate DevTools trace from the first run of the same pinned [Pyodide CDN directory](https://cdn.jsdelivr.net/pyodide/v314.0.8/full/) showed repeat transfers of `pyodide.asm.wasm` (3.44 MB), `python_stdlib.zip` (2.51 MB), `pyodide.asm.mjs` (twice), `pyodide.mjs` and `pyodide-lock.json`. The trace does not establish whether sandbox cache partitioning or response headers caused the misses.

## 4. Array width and allocation errors differ

- **int-width** · `np.asarray([1]).dtype.name` returns `int64` natively and `int32` in the notebook. The explicit 64-bit row passes.
- **huge-array** · `np.empty((2**25, 2**25), dtype=np.uint8)` raises `MemoryError` natively. The notebook raised `ValueError` in 10.7 ms in the [performance run](results/2026-12-22/perf/table.md). Code catching only `MemoryError` will miss it. This checks an impossible allocation, without filling memory or measuring how much RAM is available.

## 5. Rich display formats are missing

- **dict-frame** · Displaying the DataFrame built from a dictionary produces text and an HTML table in ipykernel. The notebook returns only the text.
- **integral**, **definite**, **factor**, **derivative**, **matrix**, **limit** · The native SymPy results include a LaTeX representation alongside plain text. The notebook returns plain text alone. Explicitly printing `sp.latex(...)` passes.

## 6. Saving a figure shows warnings native Python doesn't

**savefig** · Saving a 300 × 200 figure and reading it back gives the right shape and project file. The first cell also shows two Matplotlib deprecation warnings about float coordinates, which ipykernel doesn't show, so the output count differs.
