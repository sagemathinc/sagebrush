# An Introduction to R coverage

One case per published example block, in chapter order. The manual is version
4.6.2 (2026-10-29). The chapter files are adaptations distributed under the
manual's [copyright and permission notice](MANUAL-LICENSE).
[An Introduction to R](https://cran.r-project.org/doc/manuals/r-release/R-intro.html)

The cases remove console prompts and displayed output, supply the objects
described in the prose when a block depends on them, and read back otherwise
invisible results where relevant. Chapter 4's output-only block evaluates
`incmeans`. Chapter 1 retains the three shell blocks and the continuation
prompt as literal inputs. The two schematic calls retain their ellipses.
Help uses a text pager, the browser launcher is disabled, and graphics demos
run without echoing their code or asking for input.

Six cases show whole help pages: `intro-1-05`, `06`, `07` and `11`, and
`intro-12-06` and `07`. The pages' text is not kept. In its place the
recording has one line of our own per page, `[help page: <topic>, package
<package>]`, which is not R's output; the exit status and stderr are R's.
These lines were put in by hand, so recording the files again must keep them.
Rill has no help pages: it answers these cases with a note on stderr, so none
of them is exact. Output that equals such a line would not count as exact.

The same holds for `intro-1-09`, a search of the help pages: in place of the
list of pages it has the line `[help search: solve]`.

Measured at Rill's `track/r` revision
`3288f2d6d9c64f74f37fa0cf944a5c1ff3ea0095`. The oracle was R 4.5.3 with
glibc 2.43, C.UTF-8, UTC and ICU 78.3. See the [oracle record](../PROVENANCE.json).

| Chapter | Blocks | Parses | Runs | Exact |
| --- | ---: | ---: | ---: | ---: |
| 1. Introduction and preliminaries | 17 | 13 | 0 | 0 |
| 2. Simple manipulations | 28 | 28 | 26 | 26 |
| 3. Objects, modes and attributes | 10 | 10 | 7 | 7 |
| 4. Ordered and unordered factors | 10 | 10 | 6 | 6 |
| 5. Arrays and matrices | 38 | 38 | 14 | 14 |
| 6. Lists and data frames | 15 | 15 | 5 | 4 |
| 12. Graphical procedures | 17 | 17 | 0 | 0 |
| **Total** | **135** | **131** | **58** | **57** |

The tiers are cumulative. **Parses** means Rill's parser accepts the entire
case. **Runs** means a fresh Rill session produces an outcome without a host
error, an explicit unsupported diagnostic, or an unimplemented R name
diagnostic. Ordinary R-level errors count as outcomes. **Exact** compares
stdout, stderr and exit status with the recording after dropping Rscript's
final `Execution halted` line, as in the scoped corpus. Graphics coverage
measures console output and status in a headless session.

The suffixes below are the final numbers in `intro-<chapter>-<block>`.
Every parsed case outside the exact and run-only columns refused. There
were zero host errors.

| Chapter | Exact | Runs with a difference | Fails to parse |
| --- | --- | --- | --- |
| 1 | — | — | 01, 02, 04, 12 |
| 2 | 01, 03–08, 10–28 | — | — |
| 3 | 01–06, 09 | — | — |
| 4 | 01–05, 08 | — | — |
| 5 | 05–06, 11, 17–22, 31–32, 35, 37–38 | — | — |
| 6 | 01–03, 07 | 04 | — |
| 12 | — | — | — |

For `intro-6-04`, R 4.5.3 reports `Error: object 'object_1' not found`,
while Rill reports `Error: '...' used in an incorrect context`. Both exit
with status 1. The prior `intro-5-31` difference is now exact.

These chapter files are tracked by the provenance check and scored separately
from the files in [SCOPE.json](../SCOPE.json).
