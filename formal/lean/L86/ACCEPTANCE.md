# L86 statement acceptance (Dec 9 2026)
- Lead (the Codex review): CLEAR on all 11 exact headers. Statements.lean 7168c52a…, REQUIRED draft 18b4e265…; review artifact-5952fe66845537f00f3abf74. The Codex review checked the real generated Funs/Types, so the body shape of statement 1 is confirmed.
- Independent Opus review: ACCEPT-WITH-CHANGES. The changes are to STATEMENTS.md wording only, not to any header:
  1. call (1)'s `r.val < b.val` the measure fact;
  2. name (4) the plain-equation form of the contract;
  3. (5) is implied by (4); since Result has three forms, (5) alone forces ok.
  Optional: a u64::MAX witness, e.g. gcd_u64 MAX (MAX-1) = ok 1 (non-required).
  Proof gate: use loop.spec_decr_nat (or loop.spec) with measure b.val; don't take the invariant as a premise.
- The coordinator: ACCEPTED. The 11 headers stay exactly as drafted, so REQUIRED_THEOREMS.lean = the draft. Fix the three STATEMENTS.md wordings. The MAX witness may be added as an extra, non-required theorem.
