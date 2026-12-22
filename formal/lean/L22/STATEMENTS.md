# L22 statements — actual multiplication transform-table request

Master177d860e9153b515379ae1d466eeb804f10254e6 pinned through retained commits/master API and own fetch ref. Actual unchanged engine/arith/src/nmod_poly.rs::mul_table_len, rank8 frozen survey. MUL_CUTOFF=40. No new trust.

Nat A=la,B=lb,W=usize::MAX. Z := A=0 OR B=0 OR min(A,B)<40 (equivalently A<40 OR B<40). Positive branch requires A,B>=40.

1. For EVERY input in Z, actual checked extraction succeeds and returns0, following the original short-circuit chain. No addition/subtraction is evaluated in that branch. Small-factor inputs, including a zero factor and an arbitrary maximum-sized other length, are included.
2. In not-Z and A+B<=W, the actual function succeeds with exactly A+B-1, a positive usize at least79. It is the exact coefficient count of the untrimmed convolution of nonempty factors of lengths A,B. Input support indices i<A,j<B have i+j<A+B-1. These are Nat length/index statements; no polynomial multiplication/NTT correctness, coefficient normalization or trimming claim.
3. Exact checked success iff Z OR A+B<=W. In not-Z and A+B>W it fails with integer-overflow error at ADDITION; the later minus1 cannot underflow on the checked success path. Do NOT replace fit by A+B-1<=W: at A=W-39,B=40, the mathematical output length W fits but the evaluated intermediate sum W+1 does not. Debug panics there;64-bit release wraps sum to0 and subtraction toW, returning the mathematically correct output length by two wraps. Release generally returns (A+B-1) modulo2^64 outside fit; checked failure is not shipped release refusal. Include explicit witness/control in native grid.
4. Existing u64-slice lengths satisfy A*8<=isize::MAX and B*8<=isize::MAX (formally W/2, symbolic word size), so A+B<=W follows. All actual slice-derived caller inputs therefore satisfy checked=release arithmetic, regardless of coefficient values/modulus. The helper performs no allocation itself.
5. Symmetry: the actual result is invariant under exchanging A,B, including short-circuit zeros and checked-overflow failure. Full-domain exact equation may be used to state it. Inventory every shipped caller and audited connection to cutoff/local tables; shared tables, NTT power-of-two rounding, supported transform size, allocator errors and actual multiplication algebra remain open.

Original modules imported by path; no rewriting body or template filled. Proofs before freeze require exact fresh extraction, plain/frozen-layout builds, no holes, standard axioms, native debug/release comparisons on own spot VM, deleted at end.
