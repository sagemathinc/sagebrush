# CPython fallback · 2026-12-17

Sagebrush `777b100d5945ae8ef5b6d98dbe1a03c9aa546c60` · Chrome/157.0.8103.78 · Pyodide v314.0.8 · native CPython 3.14.10

[Browser results](python.json) · [Native outputs](../../rows/python/ORACLE.json) · [Gaps](../../gaps.md)

| Category | Pass | Fail | Skip | Report only |
|---|---:|---:|---:|---:|
| imports | 5 | 0 | 0 | 0 |
| numpy | 12 | 2 | 0 | 0 |
| pandas | 6 | 3 | 0 | 0 |
| matplotlib | 3 | 1 | 0 | 0 |
| scipy | 8 | 0 | 0 | 0 |
| sympy | 2 | 6 | 0 | 0 |
| files | 1 | 6 | 0 | 0 |
| interrupt | 1 | 0 | 0 | 0 |
| memory | 0 | 1 | 0 | 0 |
| cold-start | 0 | 0 | 0 | 2 |
| Total | 38 | 19 | 0 | 2 |

Times measure the final cell through completion. Stop starts at the click. Cold starts measure language selection to first output on fresh pages with an empty and then a primed HTTP cache.

| Category | Row | Result | ms | Difference |
|---|---|---|---:|---|
| imports | import-numpy | pass | 5.2 |  |
| imports | import-pandas | pass | 11.7 |  |
| imports | import-matplotlib | pass | 10.5 |  |
| imports | import-scipy | pass | 1150.0 |  |
| imports | import-sympy | pass | 4.6 |  |
| numpy | reshape | pass | 2879.9 |  |
| numpy | broadcast | pass | 2865.7 |  |
| numpy | strided-view | pass | 2925.1 |  |
| numpy | boolean-mask | pass | 2846.6 |  |
| numpy | matmul | pass | 2883.6 |  |
| numpy | linear-solve | pass | 2888.2 |  |
| numpy | singular | fail | 2911.8 | expected LinAlgError, got output |
| numpy | svd | pass | 2898.3 |  |
| numpy | seeded-random | pass | 2908.7 |  |
| numpy | seeded-normal | pass | 2929.5 |  |
| numpy | int-width | fail | 2909.9 | output differs |
| numpy | large-int | pass | 3084.5 |  |
| numpy | unsigned-wrap | pass | 2999.7 |  |
| numpy | nan-mean | pass | 2992.5 |  |
| pandas | dict-frame | fail | 6048.6 | missing text/html |
| pandas | read-csv | fail | 6003.0 | expected output, got FileNotFoundError |
| pandas | groupby | pass | 5969.2 |  |
| pandas | describe | pass | 5926.3 |  |
| pandas | filter | pass | 5790.7 |  |
| pandas | merge | pass | 5889.8 |  |
| pandas | nullable | pass | 5866.3 |  |
| pandas | dates | pass | 5851.7 |  |
| pandas | write-csv | fail | 6.7 | missing project file |
| matplotlib | line | pass | 6229.0 |  |
| matplotlib | scatter | pass | 6307.7 |  |
| matplotlib | subplots | pass | 6312.8 |  |
| matplotlib | savefig | fail | 16.9 | output count differs |
| scipy | brentq | pass | 6795.4 |  |
| scipy | minimum | pass | 6981.2 |  |
| scipy | quadrature | pass | 6997.4 |  |
| scipy | ode | pass | 6924.7 |  |
| scipy | normal-cdf | pass | 8319.8 |  |
| scipy | ttest | pass | 8167.5 |  |
| scipy | gamma | pass | 5817.0 |  |
| scipy | fft | pass | 6084.9 |  |
| sympy | solve | pass | 6015.2 |  |
| sympy | integral | fail | 6108.0 | missing text/latex |
| sympy | definite | fail | 6152.8 | missing text/latex |
| sympy | latex | pass | 5845.6 |  |
| sympy | factor | fail | 5964.2 | missing text/latex |
| sympy | derivative | fail | 6027.2 | missing text/latex |
| sympy | matrix | fail | 5790.5 | missing text/latex |
| sympy | limit | fail | 6066.4 | missing text/latex |
| files | read-text | fail | 2039.5 | expected output, got FileNotFoundError |
| files | path-read | fail | 2017.4 | expected output, got FileNotFoundError |
| files | listdir | fail | 2045.8 | output differs |
| files | write-text | fail | 7.4 | missing project file |
| files | append | fail | 8.0 | output differs |
| files | binary | fail | 6.2 | missing project file |
| files | missing | pass | 2074.4 |  |
| interrupt | busy-stop | pass | 5.1 |  |
| memory | huge-array | fail | 6.3 | expected MemoryError, got ValueError |
| cold-start | uncached | report | 2034.8 |  |
| cold-start | cached | report | 1963.0 |  |
