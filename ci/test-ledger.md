# Tests deleted or moved out of `make test`

William, Dec 3 2026: "deleting tests is allowed." A test that is flaky, bound to one environment, or redundant may be
deleted, or moved to the full tier (`ci/test-tiers.json`'s `full_only`), rather than chased. Each one gets a line here,
in the same pull request, and one light TESTS review reads this file.

| date | test or job | deleted or moved | reason | what still covers it | PR |
|---|---|---|---|---|---|
| 2026-12-04 | job `web-browser` | moved to the full tier | 44 min on one lane: alone longer than the fast tier's whole target (~15 min) | `make test-full`, and the merge-train candidate's full run | (this PR) |
| 2026-12-04 | job `language-node` | moved to the full tier | 31 min on one lane, until it's sharded to fit | `make test-full`, and the merge-train candidate's full run | (this PR) |
