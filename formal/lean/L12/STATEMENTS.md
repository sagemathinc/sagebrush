# L12 proposed statements: exact span and LU workspace gates

Source: master 934b9d342569cd32262033b7e8e4b035057e3896, from commits/master API frozen in github-master-check.json before extraction. Shipped Rust is unchanged. Rank 6 is the next viable item after the already covered batch/swap helpers: the preceding CRT/NTT candidates still fail on the recorded generator bugs, including the additional extraction configurations in attempts/attempts2/attempts3.

Let W = usize::MAX, S = 96*256 + 256*512 = 155648. All arithmetic in these formulas is mathematical natural arithmetic. No no-overflow precondition is imposed: returning None is part of the contracts.

1. For all rows r, columns c and leading dimension d, extracted gemm::span terminates successfully with exactly:
   - None when d < max(r,1), even if r = 0 or c = 0;
   - Some(0) when d >= max(r,1) and (r = 0 or c = 0);
   - otherwise Some((c-1)*d+r) exactly when that expression <= W, and None otherwise.
   Rust multiplication overflow is included in the last None case, not excluded. This order of the invalid-leading-dimension and empty branches is intentional.
2. For a nonempty matrix with a successful span L, every cell i+j*d, 0<=i<r and 0<=j<c, is < L. The last cell is L-1, so this is the exact minimal number of elements covering all cells. d>=r prevents column overlap; no claim about addresses, allocation, provenance or aliasing.
3. Extracted lu::getrf_work_len(m,n) terminates successfully and returns Some(min(m,n)*n+S) exactly when the mathematical expression <= W; otherwise None. The intermediate checked multiplication failure is covered.
4. Extracted lu::getrs_work_len(n,rhs) terminates successfully and returns Some(n*rhs+S) exactly when the mathematical expression <= W; otherwise None.
5. A successful getrf result L partitions as min(m,n)*n elements followed by S scratch elements; a successful getrs result analogously partitions n*rhs then S. Both capacities and all bounded matrix-cell offsets are <= L. Empty products still require S and return it.
6. The original Option::Try::branch and FromResidual<Option<Never>>::from_residual are extracted from Rust std, not replaced. Prove branch's full case behavior, and prove from_residual(o)=ok None for EVERY o:Option Never. Its discriminant/assume argument is true in every inhabited case (Some cannot be constructed because Never is empty).

## Explicit semantic boundary needing review

The pinned backend does not provide the Rust intrinsic core::intrinsics::assume. Its one generated External template is filled by the transparent primitive model:

  assume b := if b then Result.ok () else Result.fail Error.undef

This is a new, explicitly listed trusted intrinsic definition, analogous to the existing backend primitive models. It is NOT an axiom, an unconstrained operation, a no-op on false, a replacement for Option's body, or a modification of shipped Rust/generated functions. Every use in the target's extracted std code is proved to pass true; no theorem exploits the false branch. All generated Types/Funs remain unmodified. Fresh re-extraction must reproduce them. The requested review includes whether this explicit primitive boundary and its true-at-every-use proof are acceptable for the packet; if not, L12 must remain blocked rather than silently dropping overflow cases.

## Audited caller links, not proved whole-callers

The packet will enumerate every span/getrf_work_len/getrs_work_len use at this source pin, especially wasm validation and public LU entry points. The links establish where these arithmetic premises enter raw-slice validation and workspace refusal. Those callers' complete control flow, byte conversions, slicing, partitioning, pivot numerical behavior, GEMM/solve, SIMD and floating arithmetic remain unproved. No claim that these three helpers establish all memory safety by themselves.

### Elaboration detail (subsequently found)

The pinned backend also lacks a Discriminant instance for the builtin Option type. Primitives/OptionDiscriminant.lean invokes its existing attribute generator with `attribute [discriminant isize [0, 1]] Option`. This generates ordinary constructor matching: None -> 0 and Some _ -> 1; it does not add an axiom or inspect physical layouts. The generated Rust std body itself still reads the discriminant and calls assume. This mapping is included as a second named semantic-model extension in the trust inventory, with its own hash. The source Rust Option's logical discriminants in the LLBC are 0/1. Never is confirmed in the unchanged backend as `inductive Never where` with no constructors (Std/Primitives.lean:466).
