# Sage Tutorial ratchet

The 18 sections come from the published [Sage 10.10 Tutorial](https://doc.sagemath.org/html/en/tutorial/), by the Sage Development Team. Its examples and displayed output are adapted under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The HTML hashes identify the pages used to extract the examples.

After building the CLI, run `node scripts/test-sage-tutorial.mjs`. CI runs this in the long tier. The runner replays each section in a fresh Sage CLI session and restarts at the documented session boundaries. Each prompt has a stable section and ordinal ID. An expected pass that changes or disappears fails the test. New matches are printed as `NEW PASS`, and the runner leaves the expected-pass list untouched.

Outputs are compared after removing terminal escapes, traceback frames, path and address details, elapsed durations, figure transport messages, and line wraps within displayed sequences. The figure comparison checks the graphics representation. Source display and tab-completion transcripts are outside the batch replay. Optional and explicitly untested prompts are excluded, while nondeterministic displays can be recorded without ratcheting them.

To refresh the oracle, use the published HTML pages as input to `python3 test/sage-tutorial/extract.py HTML_DIRECTORY`, then run `python3 test/sage-tutorial/capture.py --sage SAGE_EXECUTABLE` with Sage 10.10. Only differences from the recorded tutorial text go into the overrides. To collect results from a CLI build, run `python3 test/sage-tutorial/run.py --measure --results RESULTS.json`. Review each changed value before updating the expected-pass list or public coverage summary.
