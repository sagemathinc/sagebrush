# Tests deleted or moved out of `make test`

William, Dec 3 2026: "deleting tests is allowed." A test that is flaky, bound to one environment, or redundant may be
deleted, or moved to the full tier (`ci/test-tiers.json`'s `full_only`), rather than chased. Each one gets a line here,
in the same pull request, and one light TESTS review reads this file.

| date | test or job | deleted or moved | reason | what still covers it | PR |
|---|---|---|---|---|---|
| 2026-12-04 | job `web-browser` | moved to the full tier | 44 min on one lane: alone longer than the fast tier's whole target (~15 min) | `make test-full`, and the merge-train candidate's full run | (this PR) |
| 2026-12-04 | job `language-node` | moved to the full tier | 31 min on one lane, until it's sharded to fit | `make test-full`, and the merge-train candidate's full run | (this PR) |
| 2026-12-04 | the NumPy ratchet's parts 1-2 (the pinned oracle's bits) | skipped off x86-64 | the pinned NumPy oracle's recorded bits are x86-64's; aarch64's libm differs by an ulp | x86-64, where every CI job runs, unchanged; elsewhere the float rows compare within 1 ulp (test/x86-golden.ts) | #3741 (db7e2f0d) |
| 2026-12-04 | test `print, sum, round and math.gamma as CPython` (test/python-runtime.test.ts) | skipped off x86-64 | lgamma near its zeros (1, 2) amplifies aarch64 glibc's last bit ~1e8 times (c4a: 4.227843697357514e-08 vs 4.227843690323499e-08), so no ulp bound is both honest and passing (the numeric review, Dec 4) | x86-64, exact, where every CI job runs | #3741 |
| 2026-12-04 | the lines of `numeric_protocol_cases.out` for a complex `**` a non-integer real exponent (test/numeric-protocol.test.ts, "numeric_protocol_cases.out is what CPython 3.14.10 prints") | left out off x86-64 | complex pow goes through log, atan2 and exp, which amplify aarch64 glibc's last bit (c4a: `-0x1.93d8c59ee6c0ap-7` vs the recording's `-0x1.93d8c59ee6c10p-7`, 6 ulps), so no honest ulp bound fits (the numeric review, Dec 4); the same count must be left out of each side | x86-64, the whole file exact; off x86-64 every other line within 1 ulp | #3741 |
| 2026-12-04 | job `interrupt-matrix` | not run on macOS (`ci/test-tiers.json`'s `linux_only`) | it reads Linux's /proc for the interrupt cells (web/interrupt-procs.mjs); macOS has no /proc | CI and `make test` on Linux, where it runs whole | #3741 |
| 2026-12-05 | job `interrupt-matrix` | run alone (`ci/test-tiers.json`'s `alone`): on 4 cores of its own, beside the lanes (under 8 cores, after them) | it calibrates its cells against the machine's own timing; beside 8 busy lanes its E6a band came out uncalibrated (s=7 took 591 ms against CI's 291 ms), a failure no code made | the same job, whole, on a quiet machine; CI as before | (this PR) |
