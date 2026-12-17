# Sage's own bug tracker, mined for scoreboard rows

sagemath/sage has about 2,000 open issues labelled `t: bug`. Many show a short `sage:` session and the output the
reporter calls wrong. This folder turns those into checks of Sagebrush:

1. **`fetch.py`** pulls the open `t: bug` issues (number, title, labels, body, updated time) into a local cache
   (`SAGE_ISSUES_CACHE`, default `~/.cache/sagebrush-sage-issues`), never into this repository. It uses GraphQL
   through `gh`, 100 issues a call and at most 40 calls a run. The first pull is full (21 calls for 2,067 issues); later
   pulls are incremental (`since=` the last pull). `--full` re-syncs and drops issues closed since.
2. **`extract.py`** classifies every issue by area (its `c:` component label, else keywords in its title) and extracts
   **cases**: one `sage:` session ending in a one-line expression whose output the issue shows. A case is kept only
   if it's self-contained and deterministic: no files, network, timing, randomness, magics, display or private
   (`._`) methods, and a reported output that is a value or an exception (not a crash dump or a path). It writes
   `index.json` here: per issue, its number, area and case count, or why it was skipped.
3. **`run_issues.py sage`** runs each case through Sage 10.10 (`SAGE_ORACLE`), and **`run_issues.py sagebrush`**
   through `sagebrush --sage`. Both use the scoreboard's own row runner (`../run.py`), in chunks, so a hang costs only
   its case.
4. **`run_issues.py lists`** writes `lists.md` and `lists.json`:
   - **still wrong in Sage 10.10**: Sage still prints the reported output. Sagebrush must NOT copy these. Each is a
     candidate documented divergence where we're right, decided by the area's owner.
   - **fixed in Sage 10.10**: Sage now prints something else. Usually the fix; reviewed before becoming a row.
   - **Sagebrush also wrong**: Sagebrush prints the reported output. Split three ways:
     - it prints the same **wrong value** Sage 10.10 still prints (a copied bug: fix it in Sagebrush and document the
       divergence);
     - it raises the same error Sage still raises (often a missing feature, not a copy);
     - it still has a bug Sage 10.10 has fixed.
   - **Sage can't run it**: the input errors or times out in Sage 10.10 (it may need an older Sage).

   Every list is a list of candidates: an issue sometimes shows a correct output beside the wrong one, so the area
   owner confirms each case before acting on it.
   Owners' verdicts go in **`triage.json`** (real, backlog, ruling, not_wrong; keyed by issue number, or by case id i<issue>_<n> when one issue has cases with different verdicts). The lists annotate
   each issue with its verdict and drop not_wrong cases from the copied-bug list, so a daily pull never resurfaces
   them.

   **Known limitation of the extraction**: a case ends at the last prompt that shows output, which is often not the
   line the issue is about (an issue may show a correct last line, with its bug in an earlier line or in a different
   input). Owners' first triage found about 20 of 27 candidates were like that. Read each candidate against the issue's
   own claim, never just its last line.

5. **`run_issues.py rows`** writes `rows.sage` and `expected.out`: the fixed-in-10.10 cases where Sage now prints a
   plain value, in the scoreboard's row format. Each row cites its issue (`#@ <area> i<issue>_<n>`), and its expected
   output is Sage 10.10's. **`run_issues.py score`** writes `scores.md`: Sagebrush against those rows, with the
   scoreboard's failure kinds, clustered by area.

These rows are a separate source. Area owners promote the rows they've checked into `../rows/<area>.sage`, keeping
the `i<issue>_<n>` ids. A promoted row must stand alone (no `var()` leakage, no rebinding `n`, `e` or `i`) and be
deterministic. **A case still wrong in Sage 10.10 never becomes a row recording Sage's output**: it goes on the
area owner's documented-divergence list instead.

## Clean room

Only the user-visible input (the `sage:` lines) and the reported behaviour are used. A reported traceback is reduced
to its exception type: traceback lines quote Sage's source, which is never read or stored. Linked PRs, diffs,
comments and source excerpts are never fetched. Issues whose body is mostly source code (diffs, several `def`/`class`
lines) are skipped. Nothing is ever posted to sagemath/sage.

## Running

```sh
export SAGE_ISSUES_CACHE=/path/to/cache SAGE_ORACLE=/path/to/sage-10.10/sage
python3 fetch.py && python3 extract.py
python3 run_issues.py sage          # about 1,250 cases; run it on a spot VM, not in a busy shared project
python3 run_issues.py sagebrush     # needs a built CLI (dist/src/cli.js); on a spot VM
python3 run_issues.py lists && python3 run_issues.py rows && python3 run_issues.py score
```
