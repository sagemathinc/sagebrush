# Notebook fallback scoreboard

[First run](results/2026-12-17/table.md) · [Gaps by impact](gaps.md)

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
node bench/fallback-scoreboard/test.mjs bench/fallback-scoreboard/results/2026-12-17/python.json
```

The offline test mutates recorded outputs. With a results file it also verifies every verdict against the same oracle and prints the table.

## Adding a row

Put a unique `id`, a nonempty `code` array and a `compare` string in the category's JSON array. Regenerate the oracle after changing rows or the runtime pin. Each entry in `files` maps a filename to UTF-8 text placed beside the notebook before opening it. List filenames in `writes` to check persistence through the workspace after granting file changes. Ordinary files compare by SHA-256 and PNGs by image properties.

| Comparison | What counts |
|---|---|
| `exact-text` | Same ordered streams and text MIME bundles per cell, including whitespace, HTML and LaTeX |
| `numeric(1e-9, 1e-12)` | Finite JSON numbers or nested arrays of the same shape, absolute difference at most atol + rtol × absolute native value |
| `image(width, height, nonblank)` | Same decoded PNG dimensions and more than one color on white. The oracle mirrors Agg at 100 dpi with tight bounds for displayed figures |
| `error-class` | Same preceding outputs and final exception class. Messages are retained for diagnosis |
| `timing(budget_ms)` | First visible output after choosing CPython. A null budget reports time only |

A numeric `budget_ms` also bounds the final cell of an error row. The allocation follows an untimed import. With `stop: true` the driver waits for the loop's running marker, waits 250 ms, clicks Stop and measures to the interrupted cell's completion. A restart cannot pass. The native kernel receives an interrupt after the same marker and delay.

The two startup rows run first. Chrome bypasses the service worker and clears the HTTP cache before the first page. The second page reuses the profile and allows cache hits. This measures a repeat visit, without assuming the sandbox can reuse every download. The remaining rows run in corpus order.
