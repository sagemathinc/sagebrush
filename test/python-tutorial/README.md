# Python Tutorial corpus

These examples come from chapters 1–16 of the [Python 3.14.10 Tutorial](https://docs.python.org/3.14/tutorial/index.html).
The documentation uses the Python Software Foundation License Version 2. Its code examples are also available under the Zero-Clause BSD license. Copyright © 2001 Python Software Foundation. See the [license and copyright notices](https://docs.python.org/3.14/license.html).

The numbered JSON files follow the tutorial's displayed blocks in reading order. Each record has the source section URL, the input, and the result captured from CPython 3.14.10. Output-only blocks point to the example that produces them. Skipped blocks retain the input and a reason. Chapters without displayed blocks have empty case lists. The extractor drops output from the HTML, supplies explicit setup and fixtures for contextual examples, and adapts three illustrative absolute paths to relative names.

Run after building the CLI with `node scripts/build-cli.mjs`.

```sh
python3 test/python-tutorial/run.py --results tutorial-results.jsonl
```

The runner starts a fresh CLI process and temporary directory for each case. Prompted examples run in the quiet interactive CLI. The three prompted examples that read input run as scripts with fixture stdin so that both interpreters read the answer from the same stream. Script cases compare exit status, stdout, and stderr. Interactive cases compare stdout and stderr between completion markers. Traceback frames, default prompts, and temporary directory names are normalized. Only real frames are dropped: the frame lines under a `Traceback` header, and a syntax error's location block directly above its `SyntaxError` line. A note after the exception line is kept even when it looks like a frame. A prompt that a case sets (`sys.ps1 = 'C> '`) is counted rather than discarded. Files that a case creates or changes are compared too (text by content, binary files by presence, and a venv by its top-level directory). The per-case `compare` field identifies structural checks for unordered collections, addresses, timing, random samples, and thread scheduling. A set display is compared as a multiset of exact element reprs, and every other line is compared exactly. Exception types, messages, chaining, and notes remain observable.

`probes.py` checks the comparisons with mutants: each probe alters a case so its output is wrong in a way a looser comparison would accept, and the runner must reject it. Run it with `--cli build/cli/pyjs.cjs`, `--cpython python3.14`, or both.

CI runs the corpus in the long tier, through `scripts/test-python-tutorial.mjs` (its `// ci:` header puts it after the Numbl corpus in web-runner-sync's long-tier step). The checked-in `expected-pass.txt` pins the passing IDs. The runner fails on regressions and reports new passes. After reviewing new passes, use `--write-expected` to update the list. This option fails if any already pinned case regresses.

Regenerate the reference with `python3.14 test/python-tutorial/capture.py` using CPython 3.14.10. Use `--html-dir` to replay a saved copy of the HTML. Reference capture is an explicit maintenance step. CI needs neither the tutorial HTML nor access to external services.
