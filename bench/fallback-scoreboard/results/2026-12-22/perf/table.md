# CPython fallback · 2026-12-22

Sagebrush `10aee3cb97c7a4091b271641e740c0aef400c740` · Chrome/157.0.8103.78 · Pyodide v314.0.8 · native CPython 3.14.10

[Browser results](python.json) · [Native outputs](../../../rows/python/ORACLE.json) · [Gaps](../../../gaps.md)

| Category | Pass | Fail | Skip | Report only |
|---|---:|---:|---:|---:|
| interrupt | 1 | 0 | 0 | 0 |
| memory | 0 | 1 | 0 | 0 |
| perf | 2 | 2 | 0 | 0 |
| Total | 3 | 3 | 0 | 0 |

Stop measures click to interruption. Memory measures the final cell. Startup and restart measure first visible output. Refusal measures time to the handled error after warmup. Bytes count encoded Pyodide transfers.

| Category | Row | Result | ms | Ready ms | Bytes | Difference |
|---|---|---|---:|---:|---:|---|
| interrupt | busy-stop | pass | 5.0 | – | – |  |
| memory | huge-array | fail | 10.7 | – | – | expected MemoryError, got ValueError |
| perf | perf-cold | fail | 4632.3 | 4621.1 | 8995854 | download budget |
| perf | perf-cached | fail | 4559.9 | 4549.3 | 8993042 | download budget |
| perf | perf-restart | pass | 4630.2 | 4620.1 | – |  |
| perf | perf-refusal | pass | 8.1 | – | – |  |
