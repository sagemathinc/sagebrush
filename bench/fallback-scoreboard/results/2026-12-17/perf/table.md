# CPython fallback · 2026-12-17

Sagebrush `973a41d1266f3b1e2494007c5620e160198970e4` · Chrome/157.0.8103.78 · Pyodide v314.0.8 · native CPython 3.14.10

[Browser results](python.json) · [Native outputs](../../../rows/python/ORACLE.json) · [Gaps](../../../gaps.md)

| Category | Pass | Fail | Skip | Report only |
|---|---:|---:|---:|---:|
| interrupt | 1 | 0 | 0 | 0 |
| memory | 0 | 1 | 0 | 0 |
| perf | 3 | 1 | 0 | 0 |
| Total | 4 | 2 | 0 | 0 |

Stop measures click to interruption. Memory measures the final cell. Startup and restart measure first visible output. Refusal measures time to the handled error after warmup. Bytes count encoded Pyodide transfers.

| Category | Row | Result | ms | Ready ms | Bytes | Difference |
|---|---|---|---:|---:|---:|---|
| interrupt | busy-stop | pass | 5.7 | – | – |  |
| memory | huge-array | fail | 8.5 | – | – | expected MemoryError, got ValueError |
| perf | perf-cold | pass | 2290.8 | 2277.7 | 6510746 |  |
| perf | perf-cached | fail | 2302.2 | 2290.3 | 6506299 | download budget |
| perf | perf-restart | pass | 2227.7 | 2217.2 | – |  |
| perf | perf-refusal | pass | 4.6 | – | – |  |
