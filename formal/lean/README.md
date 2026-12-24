# Lean proofs for Rust engine helpers

## What is proved and why it matters

Small arithmetic and indexing helpers sit underneath polynomial multiplication and matrix solvers. A batch count that is too large can overflow an accumulator before modular reduction. An incorrect pivot index can exchange the wrong matrix entries. An understated workspace length can invalidate a later buffer partition.

These Lean proofs establish exact contracts for selected helpers from the shipped Rust engine: safe delayed-reduction counts, the precise permutations performed by LU row swaps, checked workspace-size formulas, byte-region acceptance, reciprocal modular reduction, dense multiply-add row updates, two-row matrix borrows, multiplication transform-table lengths and total word gcd. Each contract quantifies over all inputs in its stated domain. The proofs account for the code's evaluation order, bounds checks, overflow checks and edge cases; their precise conclusions and premises are in each packet's `STATEMENTS.md`.

The proof target is Lean generated from the unchanged Rust function by Charon and Aeneas. The generated definitions are included beside the mathematical proofs. Each packet passed independent extraction with tools rebuilt from pinned source, byte comparison of generated Lean and LLBC, ordinary `lake build`, and theorem-axiom inspection. A reviewer may reuse the same independently source-built tools across packets at identical pins; each packet records that provenance. The result is a machine-checked guarantee about that extracted program at its recorded source commit. The translation tools and their standard-library models remain trusted, as described below.

Coverage is deliberately specific. These packets establish helper contracts used by larger algorithms. Full polynomial multiplication and matrix-solver correctness, floating-point accuracy, caller invariants, allocator behavior and host memory provenance remain separate obligations. Checked/debug and release behavior are distinguished wherever plain machine arithmetic can overflow.

This directory contains proof sources and reproducible Lake dependencies. Building it is currently explicit; automated scheduled rebuilding and source-drift checking are follow-up work.

## Accepted packets

| Packet | What it proves | Rust functions covered | Source commit | Trust / theorem axioms | Independent rebuild |
|---|---|---|---|---|---|
| [L10](L10/STATEMENTS.md) | Delayed-reduction batch counts and safe u128 accumulation. | `nmod_poly::batch; nmod_mat::batch_len` | [1a5eeb97](https://github.com/sagemathinc/sagebrush/commit/1a5eeb979502b4cd70f93507da1ded97fbc36233) | Existing backend / standard axioms only | CLEAR |
| [L11](L11/STATEMENTS.md) | Exact ordered row swaps and pivot permutations, including zero and repeated-stride cases. | `nd::lu::{swap_rows,laswp}` | [9c7a1850](https://github.com/sagemathinc/sagebrush/commit/9c7a18506a5593d672532444863ac3247b49abe8) | Existing backend / standard axioms only | CLEAR |
| [L12](L12/STATEMENTS.md) | Exact matrix span and LU workspace lengths, with checked overflow refusal. | `nd::span; lu::{getrf_work_len,getrs_work_len}; gemm::scratch_len` | [934b9d34](https://github.com/sagemathinc/sagebrush/commit/934b9d342569cd32262033b7e8e4b035057e3896) | Existing backend + strict assume and logical Option discriminants / standard axioms only | CLEAR |
| [L13](L13/STATEMENTS.md) | Exact Cholesky, condition and LU solve workspace lengths; arithmetic capacity formulas. | `chol::{potrf_work_len,potrs_work_len}; cond::cond_work_len; lu::solve_work_len` | [7420362e](https://github.com/sagemathinc/sagebrush/commit/7420362ebbb8e02e71c9614cd5ecf559ea6cd885) | Existing backend + strict assume and logical Option discriminants / standard axioms only | CLEAR |
| [L14](L14/STATEMENTS.md) | Exact byte-region and descriptor acceptance, alignment and interval bounds. | `boundary::{span,region,desc_region_of,desc_region}` | [37e891a3](https://github.com/sagemathinc/sagebrush/commit/37e891a3caafa2b8b334976bacf8af862f9fd69e) | Existing backend + strict assume and logical Option discriminants / standard axioms only | CLEAR |
| [L15](L15/STATEMENTS.md) | Exact reciprocal reduction for every u64 input at modulus >= 2; constructor and modulus-one counterexample. | `arith::spelim::Red::{new,rem}` | [222664ab](https://github.com/sagemathinc/sagebrush/commit/222664ab16fef1c02f0ce307a22c0791cc6d99cf) | Existing backend / standard axioms only | CLEAR |
| [L16](L16/STATEMENTS.md) | Exact dense multiply-add with one conditional subtraction wherever no entry overflows, rest of the row unchanged; exact residues mod p² for reduced inputs with p < 2^31. | `arith::spelim::dense_axpy_u64` | [ffe01891](https://github.com/sagemathinc/sagebrush/commit/ffe01891e79eee8dfe18e3e0917e26381c43c8d6) | Existing backend / standard axioms only | CLEAR |
| [L17](L17/STATEMENTS.md) | Exact two-row views in argument order and same-length first-row writeback under explicit index and length bounds; disjoint rows in well-formed matrices. | `arith::nmod_mat::Mat::rows2` | [ffe01891](https://github.com/sagemathinc/sagebrush/commit/ffe01891e79eee8dfe18e3e0917e26381c43c8d6) | Existing backend / standard axioms only | CLEAR |
| [L22](L22/STATEMENTS.md) | Exact transform-table length (0 below the cutoff, otherwise la + lb - 1), exact checked success domain and symmetry; every pair of u64-slice lengths fits. | `arith::nmod_poly::mul_table_len` | [177d860e](https://github.com/sagemathinc/sagebrush/commit/177d860e9153b515379ae1d466eeb804f10254e6) | Existing backend / standard axioms only | CLEAR |
| [L86](L86/STATEMENTS.md) | Total u64 Euclidean gcd, including zero operands, divisor characterization and symmetry. | `arith::coprime::gcd_u64` | [8e1ef228](https://github.com/sagemathinc/sagebrush/commit/8e1ef22864c9a80256643ece8d41a3753d32910b) | Existing backend / standard axioms only | CLEAR |
| [L98](L98/STATEMENTS.md) | Exact polynomial-gcd frame-size formula, checked refusal and 32/64-bit boundary cases; no allocation-peak claim. | `arith::nmod_poly::gcd_frame_bytes` | [8e1ef228](https://github.com/sagemathinc/sagebrush/commit/8e1ef22864c9a80256643ece8d41a3753d32910b) | Existing backend / standard axioms only | CLEAR |
| [L99](L99/STATEMENTS.md) | Exact checked workspace-word formula and refusal domain for every u64 input. | `arith::coprime::workspace_words` | [8e1ef228](https://github.com/sagemathinc/sagebrush/commit/8e1ef22864c9a80256643ece8d41a3753d32910b) | Existing backend / standard axioms only | CLEAR |
| [L125](L125/STATEMENTS.md) | Exact gcd transform-table length with separate checked and wrapping profiles, agreement domain and 32/64-bit boundaries. | `arith::nmod_poly::gcd_table_len` | [8e1ef228](https://github.com/sagemathinc/sagebrush/commit/8e1ef22864c9a80256643ece8d41a3753d32910b) | Existing backend / standard axioms only | CLEAR |
| [L169](L169/STATEMENTS.md) | Exact ordered reduction-count arithmetic, checked failures and wrapping release behavior, including zero rows and exact multiples. | `arith::nmod_mat::reductions` | [8e1ef228](https://github.com/sagemathinc/sagebrush/commit/8e1ef22864c9a80256643ece8d41a3753d32910b) | Existing backend / standard axioms only | CLEAR |

“Standard axioms” means only subsets of `propext`, `Classical.choice`, and `Quot.sound`. No packet theorem uses `sorryAx` or a packet-specific correctness axiom. The compiler, Charon/Aeneas translation, pinned Aeneas standard-library models and Lean kernel remain the semantic trust boundary. L12–L14 additionally use the two explicitly inventoried primitive files: `Assume.lean` returns failure on false; `OptionDiscriminant.lean` gives the generator's logical enum discriminants and makes no layout claim. Their original SHA256 values are retained in each `SOURCE_CHECK.json`.

These are helper proofs. Full caller invariants, floating-point algorithms, allocator/OOM behavior, host pointer provenance, SIMD safety and whole-engine correctness are outside their claims. Consult each `STATEMENTS.md` for its precise domain. L13's general solve workspace dominance is an arithmetic formula theorem, not an implementation proof of `solve::solve_work_len`. L14's overflowing `words * 4` failure is checked/debug behavior; release wraps, and shipped descriptor callers use fixed safe word counts. L15 excludes modulus one from canonical reduction and records its counterexample. L16 and L17 claim results only where all selected arithmetic fits, so checked/debug and release agree there; outside that domain debug may panic and release may wrap. L16 also leaves caller slice reinterpretation, CPU dispatch and elimination correctness open. L22's overflowing `la + lb` failure is checked/debug behavior; release wraps, and every pair of existing u64-slice lengths lies inside the proved non-overflow domain.

## Build one packet

Install [elan](https://github.com/leanprover/elan) and the Lean version selected by the packet's `lean-toolchain` (Lean 4.36.0). From the repository root:

```sh
cd formal/lean/L10
lake exe cache get
lake build
lake env lean Proofs/Axioms.lean
```

Replace `L10` with another packet. The first command downloads the pinned Mathlib cache; without it, Lake can build dependencies from source. The manifest pins Mathlib `fc4f59e577feb1a4956671bc04ac18aaaf8cd842` and every transitive dependency. Backend sources are shared at `vendor/aeneas-lean`, with unchanged definitions from Aeneas `b434e6e83413c88a359dd15a2068885ccc4744c2`. Sharing source does not share packet namespaces: build each packet from its own directory. Build output stays in ignored `.lake` directories and is not committed.

`Proofs/Axioms.lean` prints the theorem dependencies. The independent rebuild verdict concerns the original frozen extraction/proof packet. For publication, proof terms and primitive files are unchanged; only generated Rust source comments (including two backend files) drop the toolchain's absolute prefix, and Lake's backend path becomes a relative shared dependency. Original and published source hashes are recorded in `SOURCE_CHECK.json`. Omitted `FunsExternal_Template.lean` stubs are generator templates, not compiled implementations; the reviewed implementations and generated import bridges are present.

## Source binding and drift

Each `SOURCE_CHECK.json` records the source commit, Rust module blob and SHA256 values, extraction-tool pins, original accepted archive digest, and every published Lean source digest. A proof at one commit does not establish the behavior of later changed Rust. Re-extraction and an automated source-drift check are follow-up work; no scheduled job is installed here. Native probes and rebuild logs from the original acceptance are not required to check the Lean proofs and are not shipped in this source-only directory.
