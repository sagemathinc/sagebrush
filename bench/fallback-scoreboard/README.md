# Notebook fallback scoreboard

[Latest run](results/2026-12-22/table.md) · [First run](results/2026-12-17/table.md) · [Gaps by impact](gaps.md)

Python compares a fresh native ipykernel with a fresh notebook page for each row. Both run the cells in order in one interpreter per row. The page uses the built site, the notebook's CPython mode and the shipped sandboxed runtime. Reactive reruns are off so a cell executes only when requested.

## Reproduce

From the repository root, use the web tests' Node, pnpm, Bun, Chrome and pinned Wasm prerequisites. Run installs and the full benchmark on a disposable machine. Both the oracle and the browser execute the checked-in cells.

```sh
pnpm install --frozen-lockfile
node scripts/wasm-fetch.mjs
python3.14 -m venv .venv
. .venv/bin/activate
node bench/fallback-scoreboard/oracle.mjs --runtime python --install
CHROME=google-chrome node bench/fallback-scoreboard/run.mjs --runtime python
```

The oracle verifies the fallback page's SHA-384 lock pin before resolving the five wheels. Omit `--install` to reuse a prepared venv. The driver checks the installed versions and the kernel executable. [ORACLE.json](rows/python/ORACLE.json) records both Python patch versions, library versions, kernel tooling, the pin, a digest of the row inputs and `expected` keyed by row ID.

The browser run can use the committed oracle without Python packages. It needs network access for Pyodide. Use `--built` after building the current site to skip compilation. The runner writes `python.json` and `table.md` in the UTC date directory. Review failures and skips for the ranked gap list. A completed run can contain failures.

```sh
node bench/fallback-scoreboard/test.mjs
node bench/fallback-scoreboard/test.mjs bench/fallback-scoreboard/results/2026-12-22/python.json
```

The offline test mutates recorded outputs. With a results file it also checks the selected rows against the oracle and prints the table. The first performance snapshot retained only aggregates. For that snapshot the test verifies the saved measurements against their budgets and checks Stop. It cannot replay cell contents or the reported NumPy exception class.

## Adding a row

Put a unique `id`, a nonempty `code` array and a `compare` string in the category's JSON array. Regenerate the oracle after changing rows or the runtime pin. Each entry in `files` maps a filename to UTF-8 text placed beside the notebook before opening it. List filenames in `writes` to check persistence through the workspace after granting file changes. Ordinary files compare by SHA-256 and PNGs by image properties.

| Comparison | What counts |
|---|---|
| `exact-text` | Same ordered streams and text MIME bundles per cell, including whitespace, HTML and LaTeX |
| `numeric(1e-9, 1e-12)` | Finite JSON numbers or nested arrays of the same shape, absolute difference at most atol + rtol × absolute native value |
| `image(width, height, nonblank)` | Same decoded PNG dimensions and more than one color on white. Undecodable PNGs fail comparison. The oracle mirrors Agg at 100 dpi with tight bounds for displayed figures |
| `error-class` | Same preceding outputs and final exception class. Messages are retained for diagnosis |
| `timing(budget_ms)` | First visible output after choosing CPython. A null budget reports time only |

For `scatter`, capture also checks for a solid red, green and blue marker pixel in the left, middle and right thirds respectively. The native Agg colors are RGB (255, 0, 0), (0, 128, 0) and (0, 0, 255). This catches axes alone without matching antialiased edges or exact positions. The first saved run retained dimensions and nonblank status only, so replay cannot check its marker pixels.

A numeric `budget_ms` also bounds the final cell of an error row. The allocation follows an untimed import. With `stop: true` the driver waits for the loop's running marker, waits 250 ms, clicks Stop and measures to the interrupted cell's completion. A restart cannot pass. The native kernel receives an interrupt after the same marker and delay.

The two startup rows run first. Chrome bypasses the service worker and clears the HTTP cache before the first page. The second page reuses the profile and allows cache hits. This measures a repeat visit, without assuming the sandbox can reuse every download. The remaining rows run in corpus order.

## CPython performance

Run `CHROME=google-chrome node bench/fallback-scoreboard/run.mjs --runtime python --built --perf` on a fresh web build. This selects [performance](rows/python/perf.json), [interrupt](rows/python/interrupt.json) and [memory](rows/python/memory.json). The command retains the synthetic cell outputs for offline scoring under `results/YYYY-MM-DD/perf/` and exits nonzero on any failure or skip.

The first two performance rows use fresh pages in one profile with service worker bypass. Chrome clears its HTTP cache immediately before the first row. Both start at language selection. Ready uses the Pyodide kernel event and first output uses a notebook DOM observer. The download budget counts DevTools encoded bytes from the pinned Pyodide base URL through the first cell, including the frame and workers. A missing Wasm response fails capture. The proposed 8 MB cold limit allows some growth over the initial 6.5 MB sample. Loading IPython at startup has since taken a cold load to 9.0 MB, over that limit (see [gaps](gaps.md)). The zero repeat-transfer target intentionally flags cache misses. These are single observations, sensitive to network conditions.

Restart measures kernel restart through the next correct output, requiring another ready event. The refusal row warms the interpreter, requests a byte array beyond the addressable range, handles an overflow or memory error and verifies another cell runs. This tests size refusal. Gradual heap exhaustion is outside its scope. The separate NumPy allocation row checks the native exception class even if the browser recovered.

[December 17 UTC aggregate results](results/2026-12-17/perf/table.md) show the second of two fresh-profile runs on the same spot machine. Both failed the repeat-transfer target and the NumPy error class check. Both passed the other four rows. The web build used the pinned Wasm artifacts with the unrelated 3D view and website generator disabled. The Wasm fetcher reported that the source pin update was pending. The browser loaded Pyodide directly from its pinned CDN.

[December 22 UTC results](results/2026-12-22/perf/table.md) come from a full web build at the commit named in the table, on a different spot machine from the first run. The build at `7e7364bb`, repeated on this machine, matched the first run (cold start 2.31 seconds, 6,505,647 bytes). The cold download limit, the repeat-transfer target and the NumPy error class check failed. The other three rows passed.
