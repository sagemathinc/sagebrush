# Grid and pgfmath sweeps against TeX Live

## In plain words

The LaTeX preview draws TikZ grids and evaluates pgfmath expressions itself, without running TeX. Small differences in
arithmetic show up there: a grid with one line too many or too few at a border, or a value off by a scaled point
($2^{-16}$ pt). These sweeps run several thousand recorded cases through the preview and compare each one with what
TeX Live 2023 (PGF 3.1.10) gives.

They are for a change to the preview's arithmetic. Such a change has to keep every case that master already gets
right, on top of fixing the ones it was made for. The gate compares a base (usually master) and a head, and lists
every case the base gets right and the head gets wrong.

## Running it

The engine is a folder holding the preview's `tikz.mjs`, such as `web/latex/engine`. To compare master with a head,
take master's engine out of git into a folder outside the repository, then run the gate from the head's checkout:

```sh
git archive origin/master web/latex/engine | tar -x -C ../base-engine --strip-components=3   # an empty folder
node bench/latex/sweeps/sweep.mjs --base ../base-engine --head web/latex/engine
```

It prints one line per set: how many cases each engine gets right (agrees with TeX Live), and how many the base gets
right and the head gets wrong, with up to five of them. It exits 1 if there are any. `--also ENGINE` (repeatable)
adds a column for another engine, such as the previous head of a pull request. `--sets a,b` runs only those sets.
`node bench/latex/sweeps/sweep.mjs ENGINE` prints an engine's own results as JSON.

No TeX is needed for this: TeX Live's results are recorded in the sets. It takes a second or two.

## The sets

Each file of `sets/` has the cases, TeX Live's result for each (`tex`), what kind of result it is, and how it is
compared:

- `kind: "grid"`: a picture with one grid; the result is its number of lines. TeX Live's count is the number of
  moves (`M`) in the paths of dvisvgm's SVG of the page, one per line, and the preview's is the number of lines (`L`)
  in its own SVG.
- `kind: "value"`: a pgfmath expression; the result is `\pgfmathresult`. Both are compared in whole scaled points
  (TeX's printed value reads back exactly to the dimension it printed). With `compare: "floor-ceil"`, only the
  floor and the ceiling of the value are compared. That set's quotients go through pgfmath's lossy division, whose
  last digit the preview doesn't follow.

| set | cases | what it covers |
|---|---|---|
| `grids-units` | 192 | corners and steps in cm, mm, in and plain numbers; the default step |
| `grids-steps` | 336 | plain and unit steps (0.25, 0.4, 0.7, 1in, 1.5cm) against offset and far corners |
| `grids-quotient-steps` | 120 | a step written as a length over a number (1cm/3, 1in/4, 1cm/2.5) |
| `grids-quotient-corners` | 168 | a step and corners written as a length over a number |
| `grids-mixed-quotients` | 90 | quotient steps against corners computed from quotients and products |
| `grids-products` | 849 | a step that is a product then a quotient (1cm*2/3, (a/c)*b, a*(b/c), 0pt+a*b/c, with signs) |
| `grids-computed-corners` | 536 | corners computed by pgfmath: products, sums, braced decimal factors, signs, offsets, a named coordinate and a `\foreach` value |
| `pgfmath-tiny` | 79 | tiny decimals, sums and products of them scaled by 10000; values in pt and cm |
| `pgfmath-length-ratios` | 230 | a length over a length, in every pair of units |
| `pgfmath-ratio-ceil-floor` | 150 | ceil and floor of a ratio of lengths |
| `pgfmath-ratio-ceil-floor-units` | 460 | the same, in every pair of units |
| `pgfmath-quotients` | 350 | a plain number over a plain number |
| `pgfmath-nested-quotients` | 1125 | x/y, (x/y)*y and z/(x/y) over 15 dividends and divisors (floor and ceil) |

## Measuring TeX Live again

`record.mjs` measures a set's cases with TeX Live again (`latex` with TikZ, and `dvisvgm`, on `PATH`) and says where
they differ from the recorded results. `--write` writes the new results into the set. To add cases, add them to a
set's `cases`, run `record.mjs SET --write`, and check that TeX reported no errors (it stops if it did):

```sh
node bench/latex/sweeps/record.mjs grids-units
node bench/latex/sweeps/record.mjs grids-units --write
```

It works in `work/` (not tracked): one document per set, one page per grid case, or one `\message` per value case.

The recorded results are measurements of TeX Live's output, made with our own scripts. No TeX or PGF source was read
to make them.
