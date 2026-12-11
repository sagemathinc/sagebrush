<!-- description: What Sagebrush's Lean proofs prove about its shipped Rust engine: exact, all-input contracts for overflow-sensitive helpers, proved on Lean that Charon and Aeneas extract from the unchanged Rust, independently rebuilt and axiom-audited; and what they do not prove. -->
<!-- disclosure: Written by Claude Opus 5.5, an AI model made by Anthropic, from the proof packets, their statements and source records, and the commit history of the Sagebrush project, led by William Stein (SageMath, Inc.). -->
# What the Lean proofs prove

*Proofs: [`formal/lean/`](https://github.com/sagemathinc/sagebrush/tree/master/formal/lean),
one directory per packet (L10–L17 and L22 so far), each with its `STATEMENTS.md`,
the generated Lean, the proofs and a `SOURCE_CHECK.json`. Rust:
`engine/arith/src/` (`nmod_poly.rs`, `nmod_mat.rs`, `spelim.rs`) and
`engine/nd/src/` (`lu.rs`, `gemm.rs`, `chol.rs`, `cond.rs`, `boundary.rs`).
Tools: Charon and Aeneas (Rust to Lean), Lean 4.36.0 with Mathlib.*

If you are deciding whether to trust a computer algebra system, the
usual evidence is testing: agreement with other systems on many inputs.
Sagebrush has a lot of that. A proof is a different kind of evidence. It
says something about *every* input, including the ones no test thought
of, and a machine checks it.

Sagebrush now has machine-checked proofs, in Lean, about functions in
its shipped Rust engine. They are deliberately narrow. Each proves the
exact behaviour of a small helper that a larger algorithm depends on, at
the places where getting an integer wrong is easy and costly: an
accumulator that can overflow, a row index, a workspace length, a byte
range, a remainder. This article says what is proved, how, and, as
plainly, what is not.

## Why helpers

Large algorithms rest on small arithmetic facts that are easy to get
slightly wrong. Three examples from the engine.

**Delayed reduction.** Multiplying polynomials modulo a word-sized $n$,
the engine adds many products $x y$ of residues $0 \le x, y < n$ into a
128-bit accumulator and reduces modulo $n$ only once in a while, which
is much faster than reducing after every product. It is correct only if
the accumulator never overflows, so the number of products allowed
between reductions has to be right. With $U = 2^{128}-1$ and
$S = (n-1)^2$, the largest product, the safe count is
$k = \lfloor U/S \rfloor$, capped at a limit $C$: `usize::MAX`, the
largest machine-word value, for polynomials, and $2^{30}$ for matrices.
Off by one, and a sum silently wraps around and
the answer is wrong, rarely, for large moduli only.

**Row swaps.** An LU factorization records its pivots as row indices and
applies them later, in order, to the right-hand side. Swapping the wrong
pair, or applying them in reverse order, gives a wrong solution that may
still look plausible.

**Workspace and byte ranges.** The linear-algebra kernels take one
buffer of scratch space and partition it. The WebAssembly boundary
accepts a byte range from its host and must refuse a range that runs
past memory. Both are integer formulas that can overflow, and an
overflowed length is a much smaller number than the true one.

These are exactly the places where a test suite can pass for years: the
failure needs an extreme input. A proof covers the extremes too.

## What a contract looks like

Take the smallest packet, L15. The sparse elimination used by the
Gröbner basis engine reduces 64-bit integers modulo a prime $p$ with a
precomputed reciprocal instead of a division:

```rust
impl Red {
    fn new(p: u32) -> Red {
        Red { p: p as u64, r: ((1u128 << 64) / p as u128) as u64 }
    }

    #[inline(always)]
    fn rem(&self, x: u64) -> u64 {
        let q = ((x as u128 * self.r as u128) >> 64) as u64;
        // q is floor(x / p) or one less (x < 2^62)
        let mut t = x - q * self.p;
        if t >= self.p {
            t -= self.p;
        }
        debug_assert!(t < self.p);
        t
    }
}
```

The theorem about this code, as it appears in the packet:

```lean
/-- Composition of the two actual extracted roots, not a replacement reducer. -/
def construct_and_reduce (p : U32) (x : U64) : Result U64 := do
  let red ← Engine.spelim.Red.new p
  Engine.spelim.Red.rem red x

theorem composition_exact (p : U32) (x : U64) (hp : 2≤p.val) :
  construct_and_reduce p x ⦃ y => y.val=x.val%p.val ∧ y.val<p.val ⦄
```

Read it as: for every 32-bit $p \ge 2$ and every 64-bit $x$, building
the reducer and calling `rem` *succeeds*, with no overflow, no underflow
and no failed assertion, and returns exactly $x \bmod p$. The functions
`Red.new` and `Red.rem` here are not a rewritten model: they are the
Lean that the tools generate from the Rust above.

A few things about this statement are worth noticing, because they are
typical:

- **It is stronger than the code's own comment.** The comment assumes
  $x < 2^{62}$. The theorem covers every 64-bit $x$. Along the way it
  proves that $x r < 2^{128}$, that $q p \le x$, so the first
  subtraction cannot underflow, and that one correction suffices.
- **It is exact, not a bound.** The result *is* $x \bmod p$, the
  canonical representative, not something congruent to it.
- **The edge of the domain is recorded, not hidden.** At $p = 1$ the
  constructor's reciprocal $2^{64}$ is truncated to $0$ (a Lean theorem),
  so `rem` computes $q = 0$ and makes its one correction: it returns
  $0$ for $x = 0$ and $x - 1$ for $x \ge 1$, which is not reduced from
  $x = 2$ on. The packet records
  $x = 2$, $p = 1$ as a witness outside the contract: a debug build
  fails the final assertion, and a release build returns $1$. So nobody
  mistakes the theorem for "all $p > 0$". The engine's callers document
  that $p$ is a prime below $2^{31}$; that is a caller invariant, read
  from the code, not proved.
- **The assertion is discharged.** `debug_assert!(t < p)` is extracted
  as a real check, and the proof shows it always holds.

## The packets

Each packet proves one group of helpers. Their exact statements, with
every premise, are in each packet's `STATEMENTS.md`.

| Packet | Rust | What is proved |
|---|---|---|
| [L10](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L10/STATEMENTS.md) | `nmod_poly::batch`, `nmod_mat::batch_len` | For every modulus $2 \le n < 2^{64}$, the returned count is exactly $k = \min(\lfloor U/S \rfloor, C)$, with $C$ = `usize::MAX` for `batch` and $2^{30}$ for `batch_len`. So $kS \le U$, and when $k < C$ it is maximal: $(k+1)S > U$, so one more product could overflow. At the cap no such claim is made. At $n = 1$ both return `usize::MAX`. A corollary: any sum of at most $k$ products of reduced residues fits in 128 bits. |
| [L11](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L11/STATEMENTS.md) | `nd::lu::{swap_rows, laswp}` | The exact data movement: an ordered composition of transpositions, in the code's column-major order, with pivot order not reversed. Every index is in range under stated conditions, including the degenerate ones: zero columns, a zero stride, repeated pivots and self-swaps. Values are moved as opaque data, never computed with, so NaNs and signed zeros are permuted like any other value; the native bit-pattern checks of the Rust are separate evidence. |
| [L12](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L12/STATEMENTS.md) | `gemm::span`, `lu::{getrf_work_len, getrs_work_len}`, `gemm::scratch_len` | `span` first refuses a leading dimension smaller than $\max(\text{rows}, 1)$, even for an empty matrix; otherwise it returns $0$ for an empty matrix and the exact number of elements a column-major matrix spans, or `None` when that exceeds `usize::MAX`. The LU workspace lengths are exact and return `None` exactly when the formula exceeds `usize::MAX`. `scratch_len` is the constant $155648$. |
| [L13](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L13/STATEMENTS.md) | `chol::{potrf_work_len, potrs_work_len}`, `cond::cond_work_len`, `lu::solve_work_len` | The same for Cholesky, condition-number and LU-solve workspaces, with every intermediate overflow covered, and the arithmetic of how each workspace splits into blocks. |
| [L14](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L14/STATEMENTS.md) | `boundary::{span, region, desc_region_of, desc_region}` | Exactly which byte ranges the WebAssembly boundary accepts: a nonempty range is accepted exactly when it starts at a nonzero address at or above the floor, ends at or below the end of memory, fits the length cap and does not overflow. `desc_region_of` checks an aligned region of 4 bytes per word for a given word count; the fixed 11-word wrapper `desc_region` accepts exactly the aligned 44-byte descriptors whose bytes all lie in the permitted region. |
| [L15](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L15/STATEMENTS.md) | `spelim::Red::{new, rem}` | The reciprocal reduction above: exactly $x \bmod p$ for every 64-bit $x$ and $p \ge 2$, with the $p = 1$ witness recorded. |
| [L16](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L16/STATEMENTS.md) | `spelim::dense_axpy_u64` | The row update of sparse elimination, $a_i \leftarrow a_i + c\,b_i$ followed by one conditional subtraction of $p^2$: wherever no entry overflows, each updated entry is exact and the rest of the row is unchanged, for any lengths. For reduced inputs (entries of the row below $p^2$, entries of $b$ below $p$, $c$ at most $p$) with $p < 2^{31}$, every updated entry is exactly $(a_i + c\,b_i) \bmod p^2$. One subtraction only: larger values are not claimed reduced. |
| [L17](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L17/STATEMENTS.md) | `nmod_mat::Mat::rows2` | Borrowing two rows of a matrix at once, one to change and one to read: the views are exactly rows $i$ and $j$, in argument order, and writing back changes row $i$ and nothing else. In a well-formed matrix two different rows never overlap. Asking for the same nonempty row twice is outside the theorem. In the source it panics on a slice bounds check that stays on in release, and the native debug and release probes confirm that; it is not proved. |
| [L22](https://github.com/sagemathinc/sagebrush/blob/master/formal/lean/L22/STATEMENTS.md) | `nmod_poly::mul_table_len` | The length requested for the transform table when multiplying polynomials of lengths $a$ and $b$: $0$ when either is below the cutoff of $40$; otherwise, whenever $a + b$ fits in a word, exactly $a + b - 1$, the coefficient count of the untrimmed product. When the request is positive, the table builder rounds it up to a power of two ($a = b = 40$ requests $79$ and gets a transform of length $128$); that rounding isn't part of L22. A request of $0$ ($a = 39$, $b = 40$, say) builds no table: the product is schoolbook. The checked computation succeeds exactly when a length is below the cutoff or $a + b$ fits in a word, and the result is symmetric in $a$ and $b$. Every pair of lengths of real `u64` slices is inside the proved domain. |

Each packet is bound to the source commit it was proved at, linked from
[the table in formal/lean](https://github.com/sagemathinc/sagebrush/tree/master/formal/lean#accepted-packets).
More packets are being rebuilt and published there, and this article
will add them as they land.

## How a proof about Rust is made

Nobody rewrote these functions in Lean. The proofs are about Lean that
is generated mechanically from the unchanged Rust.

1. **Pin the source.** Each packet starts from a recorded commit of the
   repository, with the hash of each Rust file it uses.
2. **Write the statement first.** The exact contract, premises and edge
   cases are written in plain mathematics in `STATEMENTS.md`, and
   reviewed before any proof is attempted. That review is where "for
   all $p > 0$" turns into "for all $p \ge 2$, and here is what $p = 1$
   does".
3. **Extract.** [Charon](https://github.com/AeneasVerif/charon) reads
   the Rust through the Rust compiler and writes it out in an
   intermediate form (LLBC). [Aeneas](https://github.com/AeneasVerif/aeneas)
   turns that into a pure functional program in Lean. Every operation
   that can panic in Rust, an overflowing `+` or `*` (as in a debug
   build), an out-of-range index, a failed assertion, becomes an
   explicit failure in Lean. So a theorem that a function *succeeds* is
   a theorem that none of those happens. Rust's `checked_add` and
   `checked_mul` are different: they never panic, they return `None`,
   and the theorems say exactly when.
4. **Prove.** The proofs are ordinary Lean with Mathlib. The Lean
   kernel checks every step.
5. **Rebuild independently.** Before a packet is accepted, a separate
   rebuild compiles Charon and Aeneas from their pinned source,
   regenerates the Lean and the intermediate form, and compares them
   byte for byte with the packet's; then it builds the packet with a
   plain `lake build`.
6. **Audit the axioms.** Lean can print every axiom a theorem depends
   on. For every theorem in every packet the answer is a subset of
   Lean's three standard axioms (`propext`, `Classical.choice`,
   `Quot.sound`). No `sorry`, the placeholder for a missing proof, and no
   axiom invented for the packet.

Each packet's `SOURCE_CHECK.json` records the source commit, the hashes
of the Rust files, the tool versions, the rebuild verdict, and the hash
of every published Lean file.

## What is not proved

A proof is only as good as its statement and its assumptions. Here are
ours.

**The trust boundary.** The theorems are about the Lean that Charon and
Aeneas generate. That this Lean means what the compiled Rust does rests
on the Rust compiler, on Charon and Aeneas translating correctly, on
Aeneas's Lean models of Rust's primitive operations, and on the Lean
kernel. Those are trusted, not proved. Three packets, L12–L14, also use
two small definitions that the pinned tools did not provide, each
listed with its hash: a compiler hint, `assume`, that fails when its
condition is false, with a proof that every use passes true; and the
logical numbering of Rust's `Option` cases. Neither is an axiom.

**Helpers, not whole algorithms.** These are the exact contracts of
helpers. That polynomial multiplication or an LU solve is correct as a
whole is not proved. For example, L10 proves the safe count; that each
caller resets its accumulator after that many products, and only adds
reduced residues, is checked by reading the callers, which is recorded,
but not proved. Each packet lists its callers this way, as audited
links, separate from its theorems.

**Debug and release arithmetic.** In Rust, an ordinary `+` or `*`
that overflows panics in a debug build but silently wraps in a release
build, which is what Sagebrush ships. Assertions written with
`debug_assert!` are checked only in debug. The extracted Lean follows
the debug rules. When a theorem proves that a function succeeds, none
of its ordinary operations overflowed and its assertions held, so the
release build computes the same thing. The checked operations are
different again: `checked_mul` returns `None` on overflow in both
builds, so the workspace helpers in L12 and L13 refuse an overflowing
size in release too. For example, `getrs_work_len(usize::MAX, 1)`
returns `None` in both.

What a debug failure does *not* tell you is what release does. The
packets record such places explicitly. In L14, an overflowing `words * 4`
fails in debug but would wrap in release. Every shipped caller passes a
fixed small count (11, 13 or 8), for which the success theorem applies.
In L15, outside the contract at $p = 1$, debug fails an assertion where
release returns an unreduced value, as above. L22 has the subtlest one:
at $a = W - 39$, $b = 40$, with $W$ the largest machine word, the answer
$a + b - 1 = W$ fits, but the intermediate $a + b$ does not. Debug
fails there; release wraps twice and returns the right length. The
checked computation therefore succeeds exactly when a length is below the
cutoff, where it returns $0$ without adding, even for $a = W$, $b = 1$,
whose sum overflows, or when $a + b$ fits; not whenever the answer fits.
Every pair of lengths of real `u64` slices satisfies it. L16 and L17 claim results
only where all their arithmetic fits, so debug and release agree there.

**Floating point.** No packet proves anything about floating-point
accuracy. L11 moves floating-point values but never computes with them,
and treats them as opaque data; it proves nothing about their bit
layout.

**Arithmetic capacities.** L13's block partitions are facts about the
formulas: each block fits below the returned length. That the callers
then carve their buffers at those offsets is read from the code, not
proved. The separate `solve::solve_work_len` is not proved at all: its
iterator code does not yet extract, and only the arithmetic of its
formula is.

**Later code.** A proof is about the code at its recorded commit. If
that Rust changes, the proof says nothing about the new version until
it is re-extracted and re-proved. That check is not yet automated, nor
is a scheduled rebuild of the proofs. Both are planned.

**Outside the claims.** Memory allocation, running out of memory,
pointer provenance on the host side, SIMD code and concurrency are not
covered.

## Check them yourself

Install [elan](https://github.com/leanprover/elan), then, from a clone
of the repository:

```sh
cd formal/lean/L15
lake exe cache get
lake build
lake env lean Proofs/Axioms.lean
```

The last line prints the axioms each theorem depends on. Any other
packet works the same way. Lean and Mathlib are pinned by each packet,
so the build you run is the one that was checked.

## Why this is worth doing

Most of Sagebrush's evidence of correctness is comparison: with Magma,
PARI, Sage, FLINT and NumPy, on many inputs. That is how most of the
engine is checked. But some bugs only show on an extreme input, a
modulus near $2^{64}$, a length near the word size, a pivot equal to
its own row, and a test has to think of it. A proof covers those inputs
along with all the others.

The proofs are also checkable by anyone. They need no access to
Sagebrush's tools, only Lean, and their assumptions are written down.
They don't make the engine correct. They make a few of its foundations
proved, and say precisely which.
