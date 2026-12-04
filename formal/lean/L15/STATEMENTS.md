# L15 proposed statements: reciprocal u64 reduction in sparse elimination

Start-of-job master 222664ab16fef1c02f0ce307a22c0791cc6d99cf (GitHub commits/master API JSON retained). Selected from the new clean-extraction survey, not the blocked prior list. Original engine/arith/src/spelim.rs::{Red::new,Red::rem} unmodified. No new primitive model; these roots have no External templates at all.

Let B=2^64, and interpret machine words by their natural-number values.

1. **Constructor, exact full nonzero u32 domain.** For p: u32 with p>0, Red::new(p) succeeds and returns red.p=p and red.r=floor(B/p) mod B. In particular p=1 returns (1,0), an explicit cast boundary. For p>=2 the quotient is <B and the unwrapped exact equality red.r=floor(B/p) holds. p=0 division is not claimed to succeed.
2. **Reciprocal arithmetic.** For every natural 0<=x<B and p>=2, r=floor(B/p) gives q=floor(xr/B), qp<=x and t=x-qp<2p. The intermediate product xr<B^2. The correction t>=p ? t-p : t is exactly x mod p and is <p. These are pure integer facts; no primality or x<2^62 premise.
3. **Actual rem, exact representative and full u64 input.** For an extracted Red with p>=2 and r=floor(B/p), for EVERY u64 x, Red::rem(red,x) succeeds, its debug assertion holds and output equals x mod p and is <p. The q*p and both ordinary subtractions do not overflow/underflow: qp<=x<=B-1, t<=x, and the second subtraction runs only under t>=p. Therefore the same word operations agree with shipped release. This theorem permits arbitrary u64 p>=2, not just the constructor's u32 range, subject to the exact reciprocal premise.
4. **Real constructor/rem composition.** For every u32 p>=2 and every u64 x, composing the two actual extracted functions returns exactly x mod p, with range <p. It has NO reciprocal premise: the real constructor discharges it. Source comments only require x<2^62; the theorem deliberately covers the larger full u64 domain.
5. **Boundary corollaries.** x=0, x<p, x=p, x=B-1, powers of two and p=2 are included. p=1 is excluded from the reduction theorem on purpose: the actual constructor truncates B to 0, and the actual rem has only one subtraction. Record a concrete checked assertion failure and release noncanonical result for x=2,p=1 as a domain counterexample, not a bug claim for prime-modulus callers. No false 'all p>0' reduction contract.

## Audit and limits

List every Red::new and red.rem call in spelim.rs, with how the documented prime p<2^31 and accumulator range [0,p^2) meet the theorem domain. The callers' primality, signed accumulator invariants, row operations, sparse/FL/elimination loops, SIMD, parallelism and complete Gröbner/linear-algebra correctness remain open. The proof concerns the actual reciprocal reduction arithmetic. A Lean do-block composing actual extracted roots is labelled as composition; no replacement Rust body or hand-written modular reducer is substituted.

Aeneas extracts debug_assert as an actual massert; it must be discharged, not erased. Native probes will use the original module via a separate unchanged-prefix copy plus thin private-access forwarders, including both debug and release edge behavior; the proof roots select shipped private methods directly. No product edit is proposed in this packet.
