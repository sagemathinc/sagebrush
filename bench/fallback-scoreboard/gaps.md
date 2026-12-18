# CPython fallback gaps · 2026-12-17

Ranked by impact on a notebook user. [Table](results/2026-12-17/table.md) · [Inputs](rows/python/) · [Native outputs](rows/python/ORACLE.json) · [Browser outputs](results/2026-12-17/python.json)

Gaps to turning the fallback runtimes on by default (load failures, offline caching, size budget, classroom flows) are ranked separately in [gaps-default-on.md](gaps-default-on.md).

Sagebrush ships Pyodide unmodified. The repeat downloads and oversized allocation error below document limits of that fallback configuration.

## 1. Writes can appear successful and then disappear

Each row allows file changes, writes in one cell, reads in the next and checks the project separately. A successful read in the worker can hide a missing or unchanged project file.

| Row and input | Native CPython | Sagebrush CPython |
|---|---|---|
| write-csv · DataFrame `to_csv` | CSV with header and three rows | Same readback, project CSV missing |
| savefig · save and reopen PNG | 300 × 200 nonblank project image | Shape reads back correctly, project PNG missing. Two extra Matplotlib deprecation warnings about float coordinates also change the output count |
| write-text · write `42` | Project file contains `42` | Reads back `42`, project file missing |
| binary · write bytes 0 through 7 | Eight bytes in project | Same readback, project file missing |
| append · add `after` to `before ` | `before after` | Worker reads `after`, project retains the original |

## 2. Singular inversion silently returns invalid numbers

For **singular**, `np.linalg.inv(np.zeros((2, 2)))` raises `LinAlgError` natively. The notebook displays a 2 × 2 array of NaNs and finishes successfully. Code relying on the exception can continue with invalid data.

## 3. The runtime cannot see existing project inputs

| Row and input | Native CPython | Sagebrush CPython |
|---|---|---|
| read-csv · pandas reads data.csv | Cities A and B, counts 3 and 5 | `FileNotFoundError` |
| read-text · open note.txt | `π and λ` and a newline | `FileNotFoundError` |
| path-read · read input.txt with pathlib | `sample` | `FileNotFoundError` |
| listdir · select files ending in .dat | `['a.dat', 'b.dat']` | `[]` |

## 4. Repeat visits can download Pyodide again

**perf-cached** · A fresh notebook page in the same Chrome profile transferred 6,506,299 bytes after a 6,510,746-byte cold load. The target is zero repeat bytes. With the HTTP cache primed and the service worker bypassed, first output still took 2.30 seconds. Both fresh-profile runs missed this target. See the [performance rows](results/2026-12-17/perf/table.md).

A separate DevTools trace of the same pinned [Pyodide CDN directory](https://cdn.jsdelivr.net/pyodide/v314.0.8/full/) showed repeat transfers of `pyodide.asm.wasm` (3.44 MB), `python_stdlib.zip` (2.51 MB), `pyodide.asm.mjs` (twice), `pyodide.mjs` and `pyodide-lock.json`. The trace does not establish whether sandbox cache partitioning or response headers caused the misses.

## 5. Array width and allocation errors differ

- **int-width** · `np.asarray([1]).dtype.name` returns `int64` natively and `int32` in the notebook. The explicit 64-bit row passes.
- **huge-array** · `np.empty((2**25, 2**25), dtype=np.uint8)` raises `MemoryError` natively. The notebook raised `ValueError` in 8.5 ms in the [performance run](results/2026-12-17/perf/table.md). Code catching only `MemoryError` will miss it. This checks an impossible allocation, without filling memory or measuring how much RAM is available.

## 6. Rich display formats are missing

- **dict-frame** · Displaying the DataFrame built from a dictionary produces text and an HTML table in ipykernel. The notebook returns only the text.
- **integral**, **definite**, **factor**, **derivative**, **matrix**, **limit** · The native SymPy results include a LaTeX representation alongside plain text. The notebook returns plain text alone. Explicitly printing `sp.latex(...)` passes.
