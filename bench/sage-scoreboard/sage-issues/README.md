# Sage's own bug tracker, mined for scoreboard rows

sagemath/sage has about 2,000 open issues labelled `t: bug`. Many show a short `sage:` session and the output the
reporter calls wrong. This folder turns those into checks of Sagebrush.

## Pipeline

1. **`fetch.py`** pulls the open `t: bug` issues (number, title, labels, body, updated time) into a local cache
   (`SAGE_ISSUES_CACHE`, default `~/.cache/sagebrush-sage-issues`), never into this repository.
   - It uses GraphQL through `gh`: 100 issues a call, at most 40 calls a run. A full pull is about 21 calls; daily
     pulls are incremental (`since=` the last pull). `--full` re-syncs and drops issues closed since.
   - **Every body is sanitized before it is stored**: a traceback (frames, quoted source lines, markers) is reduced to
     its exception type's name. `--resanitize` rewrites an existing cache in place.
2. **`extract.py`** classifies every issue by area (its `c:` component label, else keywords in its title) and extracts
   **cases**: one `sage:` session ending in a one-line expression whose output the issue shows.
   - A case is kept only if it's self-contained and deterministic: no files, network, timing, randomness (any
     `random`-family call), magics, display, private (`._`) methods, dynamic code (`eval`, `exec`, `compile`,
     `__import__`, `getattr`, `sage_eval`, `preparse`, `libgap.eval`, `pari` on anything but one number) or external
     programs, and a reported output that is a value or an exception.
   - A setup prompt the issue shows raising is dropped: in the REPL the session went on after it.
   - An issue usually goes on from one code block to the next. A case that uses a name only an earlier block defines
     starts with the earlier prompts that define it, what those need in turn, and the changes made to it in place.
   - Setups are canonical (no blank or comment-only lines, as the scoreboard's parser drops them); backslash
     continuations and triple-quoted strings can't round-trip, so they're refused.
   - It writes `index.json` here: per issue, its number, area and case count, or why it was skipped.
3. **Run cases only on an isolated machine with no credentials** (a throwaway VM, deleted after the run). Cases are
   code taken from public issue text. `run_issues.py sage` and `sagebrush` refuse to start when they find credentials:
   a variable named like a token, key or password, a private key in `~/.ssh`, a CLI credential store, or a cloud
   metadata service account.

   **`run_issues.py sage`** runs each case through Sage 10.10 (`SAGE_ORACLE`), twice; **`run_issues.py sagebrush`**
   through `sagebrush --sage`. Both use the scoreboard's runner (`../run.py`), in chunks, with this folder's program:
   - **Isolation**: after each case, the globals it created or changed (`var()`, ...) are restored and assumptions
     are forgotten, so no case sees another's state, and chunk composition can't change a result.
   - **Setup errors** give the sentinel `?setup:<Type>`, never an `!<Type>` that would look like the tested line's
     result. Runner sentinels all start with `?`; everything else is a real result (`<class 'list'>` included).
   - **Runtime-stamped cache**: results are cached by case content and stamped with the runtime that produced them:
     a content hash of Sagebrush's build (`dist/`, `lib/`), or Sage's version and path, plus the harness version.
     A different runtime discards the cache, so a regression can't hide behind a cached pass. `--fresh` forces it.
   - **Two Sage passes**, the second in reverse order with different chunks: a case whose results differ is
     **nondeterministic** and is excluded from the lists and rows.
4. **`run_issues.py lists`** writes `lists.md` and `lists.json` (counts after the owners' triage):
   - **still wrong in Sage 10.10**: Sage still prints the reported output. Sagebrush must NOT copy these; each is a
     candidate documented divergence for the area owner.
   - **fixed in Sage 10.10**: Sage now prints something else. NOT necessarily right: Sage's new output can be another
     bug.
   - **Sagebrush also wrong**: Sagebrush prints the reported output, split into the same wrong value (a copied bug),
     the same error (often a missing feature), and a bug Sage 10.10 has fixed.
   - **Sage can't run it**, **nondeterministic**, and **not yet run** (extracted since the last Sage pass): listed
     apart.
5. **`run_issues.py rows`** writes two files, both re-parsed with the scoreboard's own parser (every row must
   round-trip exactly):
   - **`rows.sage`/`rows.out`**: REVIEWED rows only. An area owner checked the case and its Sage 10.10 output
     (`triage.json` verdict `row_ok`).
   - **`candidates.sage`/`candidates.out`**: UNREVIEWED fixed-in-10.10 cases with a plain value. These are NOT rows:
     their expected output is Sage's, which may be wrong (`row_reject` drops such a case).
   **`run_issues.py score`** writes `scores.md`: agreement on both, labelled apart.

## Triage

Every list is a list of candidates: an issue sometimes shows a correct output beside the wrong one, and a case ends at
the last prompt that shows output, which is often not the line the issue is about (owners' first triage found about
20 of 27 candidates were like that). Read each candidate against the issue's own claim.

Owners' verdicts go in **`triage.json`**, keyed by **case content** (a hash of the canonical setup and final line),
so a renumbered or edited case never inherits another case's verdict. Verdicts: `real`, `backlog`, `ruling`,
`not_wrong` (dropped from the copied-bug list), `row_ok` (becomes a row), `row_reject` (Sage's output is wrong: never a
row).

Rows are a separate source. Area owners promote the reviewed rows into `../rows/<area>.sage`, keeping the
`i<issue>_<n>` ids. A promoted row must stand alone and be deterministic. **A case still wrong in Sage 10.10 never
becomes a row recording Sage's output.**

## Clean room

Only the user-visible input (the `sage:` lines) and the reported behaviour are used and stored. Traceback text quotes
Sage's source, so `fetch.py` reduces every traceback to its exception type before anything is written. Linked PRs,
diffs, comments and source excerpts are never fetched. Issues whose body is mostly source code are skipped. Nothing is
ever posted to sagemath/sage.

## Running

```sh
export SAGE_ISSUES_CACHE=/path/to/cache SAGE_ORACLE=/path/to/sage-10.10/sage
python3 fetch.py && python3 extract.py
python3 run_issues.py sage          # two passes over about 1,150 cases (isolated machine only)
python3 run_issues.py sagebrush     # needs a built CLI (dist/src/cli.js); run it on a spot VM
python3 run_issues.py lists && python3 run_issues.py rows && python3 run_issues.py score
python3 test_sage_issues.py         # the pipeline's own tests (no Sage or Sagebrush needed)
```
