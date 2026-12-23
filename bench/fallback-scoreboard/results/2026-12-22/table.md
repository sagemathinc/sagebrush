# CPython fallback · 2026-12-22

Sagebrush `10aee3cb97c7a4091b271641e740c0aef400c740` · Chrome/157.0.8103.78 · Pyodide v314.0.8 · native CPython 3.14.10

[Browser results](python.json) · [Native outputs](../../rows/python/ORACLE.json) · [Gaps](../../gaps.md)

| Category | Pass | Fail | Skip | Report only |
|---|---:|---:|---:|---:|
| imports | 5 | 0 | 0 | 0 |
| numpy | 12 | 2 | 0 | 0 |
| pandas | 8 | 1 | 0 | 0 |
| matplotlib | 3 | 1 | 0 | 0 |
| scipy | 8 | 0 | 0 | 0 |
| sympy | 2 | 6 | 0 | 0 |
| files | 7 | 0 | 0 | 0 |
| interrupt | 1 | 0 | 0 | 0 |
| memory | 0 | 1 | 0 | 0 |
| cold-start | 0 | 0 | 0 | 2 |
| perf | 2 | 2 | 0 | 0 |
| Total | 48 | 13 | 0 | 2 |

Stop measures click to interruption. Memory measures the final cell. Startup and restart measure first visible output. Refusal measures time to the handled error after warmup. Bytes count encoded Pyodide transfers.

| Category | Row | Result | ms | Ready ms | Bytes | Difference |
|---|---|---|---:|---:|---:|---|
| imports | import-numpy | pass | 9.6 | – | – |  |
| imports | import-pandas | pass | 16.4 | – | – |  |
| imports | import-matplotlib | pass | 10.8 | – | – |  |
| imports | import-scipy | pass | 883.8 | – | – |  |
| imports | import-sympy | pass | 10.5 | – | – |  |
| numpy | reshape | pass | 5140.1 | – | – |  |
| numpy | broadcast | pass | 5199.3 | – | – |  |
| numpy | strided-view | pass | 5231.0 | – | – |  |
| numpy | boolean-mask | pass | 5268.4 | – | – |  |
| numpy | matmul | pass | 5323.7 | – | – |  |
| numpy | linear-solve | pass | 5316.0 | – | – |  |
| numpy | singular | fail | 5303.5 | – | – | expected LinAlgError, got output |
| numpy | svd | pass | 5312.1 | – | – |  |
| numpy | seeded-random | pass | 5283.9 | – | – |  |
| numpy | seeded-normal | pass | 5242.8 | – | – |  |
| numpy | int-width | fail | 5207.9 | – | – | output differs |
| numpy | large-int | pass | 5164.7 | – | – |  |
| numpy | unsigned-wrap | pass | 5179.2 | – | – |  |
| numpy | nan-mean | pass | 5266.0 | – | – |  |
| pandas | dict-frame | fail | 7887.6 | – | – | missing text/html |
| pandas | read-csv | pass | 7859.5 | – | – |  |
| pandas | groupby | pass | 7870.6 | – | – |  |
| pandas | describe | pass | 7931.2 | – | – |  |
| pandas | filter | pass | 7815.5 | – | – |  |
| pandas | merge | pass | 8021.5 | – | – |  |
| pandas | nullable | pass | 8072.7 | – | – |  |
| pandas | dates | pass | 7877.5 | – | – |  |
| pandas | write-csv | pass | 22.6 | – | – |  |
| matplotlib | line | pass | 8021.3 | – | – |  |
| matplotlib | scatter | pass | 8182.6 | – | – |  |
| matplotlib | subplots | pass | 8111.1 | – | – |  |
| matplotlib | savefig | fail | 20.0 | – | – | output count differs |
| scipy | brentq | pass | 8565.2 | – | – |  |
| scipy | minimum | pass | 8597.9 | – | – |  |
| scipy | quadrature | pass | 8646.3 | – | – |  |
| scipy | ode | pass | 8693.2 | – | – |  |
| scipy | normal-cdf | pass | 9968.2 | – | – |  |
| scipy | ttest | pass | 10024.3 | – | – |  |
| scipy | gamma | pass | 7755.3 | – | – |  |
| scipy | fft | pass | 7876.1 | – | – |  |
| sympy | solve | pass | 8153.0 | – | – |  |
| sympy | integral | fail | 8398.5 | – | – | missing text/latex |
| sympy | definite | fail | 8374.2 | – | – | missing text/latex |
| sympy | latex | pass | 8174.4 | – | – |  |
| sympy | factor | fail | 8211.4 | – | – | missing text/latex |
| sympy | derivative | fail | 8263.3 | – | – | missing text/latex |
| sympy | matrix | fail | 8184.8 | – | – | missing text/latex |
| sympy | limit | fail | 8395.8 | – | – | missing text/latex |
| files | read-text | pass | 4612.1 | – | – |  |
| files | path-read | pass | 4663.7 | – | – |  |
| files | listdir | pass | 4592.9 | – | – |  |
| files | write-text | pass | 13.5 | – | – |  |
| files | append | pass | 14.4 | – | – |  |
| files | binary | pass | 10.3 | – | – |  |
| files | missing | pass | 4591.0 | – | – |  |
| interrupt | busy-stop | pass | 4.9 | – | – |  |
| memory | huge-array | fail | 10.1 | – | – | expected MemoryError, got ValueError |
| cold-start | uncached | report | 4637.4 | – | – |  |
| cold-start | cached | report | 4544.6 | – | – |  |
| perf | perf-cold | fail | 4705.3 | 4693.6 | 8992923 | download budget |
| perf | perf-cached | fail | 4641.9 | 4630.6 | 8993058 | download budget |
| perf | perf-restart | pass | 4605.6 | 4594.9 | – |  |
| perf | perf-refusal | pass | 7.8 | – | – |  |
