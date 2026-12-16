# Sage scoreboard

How much of what a new Sage user types first does Sagebrush's Sage mode get
right? Each row is a small Sage program; its output under `sagebrush --sage`
is compared with its output under SageMath 10.10. The pass rate per area is
the measure of progress for the Sage push. `results.md` has the latest table
and the failures grouped into clusters, largest first.

## Areas and owners

| area | file | owner |
|---|---|---|
| rings and fields | `rows/rings.sage` | coercion/structure lead |
| coercion and parents | `rows/coercion.sage` | coercion/structure lead |
| polynomials | `rows/polynomials.sage` | polynomials/linear algebra owner |
| linear algebra | `rows/linalg.sage` | polynomials/linear algebra owner |
| number theory | `rows/numtheory.sage` | number theory/elliptic curves owner |
| elliptic curves | `rows/ellcurves.sage` | number theory/elliptic curves owner |
| symbolics | `rows/symbolic.sage` | symbolics/calculus/plotting owner |
| calculus | `rows/calculus.sage` | symbolics/calculus/plotting owner |
| plotting | `rows/plotting.sage` | symbolics/calculus/plotting owner |

One owner per area: rows and fixes in an area go through its owner. Modular
forms (`_sage_modsym.py`, `_sage_hmf.py`) belong to the number theory owner;
number fields stay with the coercion/structure lead.

## Rows

A row is a block in `rows/<area>.sage`:

```
#@ <topic> <row-id>
<setup statements, any number of lines>
<one final expression, on one unindented line>
```

- The output is the final expression's `repr()`, which is what the notebook
  and the REPL show. An exception gives
  `!<exception type name>`; messages aren't compared.
- Each row runs in its own function, so rows don't share names.
- `<topic>` groups rows into failure clusters. Row ids are unique within the
  area.
- Rows must be deterministic: no random values, addresses or timings. Each
  should take well under 2 s in Sage.
- Clean room: the rows are our own inputs. Sage is a black box: we run it and
  record what it prints. Never copy Sage's source or doctests.
- Prefer what users see: printed values and parents. Avoid implementation
  details such as class names.

## Running

```sh
python3 bench/sage-scoreboard/run.py --list            # areas, row counts, recorded or not
python3 bench/sage-scoreboard/run.py --record AREA     # Sage's outputs -> expected/AREA.out
python3 bench/sage-scoreboard/run.py AREA ...          # score some areas (prints pass rates)
python3 bench/sage-scoreboard/run.py --jobs 8          # score all, write results.md/.json
```

- `--record` runs Sage 10.10: set `SAGE_ORACLE` to its `sage` script (by
  default `sage` on the PATH). It must be 10.10, with Maxima. The recorded `expected/*.out` files are
  committed, so scoring needs no Sage.
- Scoring needs a built CLI (`dist/src/cli.js`). Each area runs as one
  program. If that program crashes or times out, every row it didn't reach is
  rerun on its own (60 s each), so one bad row costs only itself.
- A full scoring run takes about 1 CPU-minute (6 s with `--jobs 9` on 16
  cores). Run it on a spot VM rather than in a busy shared project.

## Failure kinds

| kind | meaning |
|---|---|
| wrong | both printed a value, and the values differ |
| error X | Sagebrush raised X where Sage printed a value |
| error X for Y | both raised, but Sagebrush raised X where Sage raised Y |
| no error | Sage raised, Sagebrush printed a value |
| timeout, crash | no output for the row, even when run alone |
