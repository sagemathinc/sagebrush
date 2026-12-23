# W0 transport and routing proposal

The [paired measurements](../bench/w0-overhead/results/2026-12-23/table.md)
separate the public call c, engine entry a, and transport b. The audit
compared against external systems. Here the denominator is always the work
actually dispatched by the public operation on the same runtime. A missing
dispatch leaves that denominator undefined.

On pyjs, an n=64 binary inverse costs 35.98 ms. The engine takes 0.35 ms,
and the binding itself adds only 0.036 ms. Including the frame builders and
decoders brings transport to 32.87 ms. The [profiles](../bench/w0-overhead/README.md#profiles-outside-timing)
locate most of that work in _ech_pack. At n=160 an 89-bit product takes
28.21 **seconds** without a dispatch. It needs a new arithmetic route.
By contrast a 1024-square real GEMM spends about 93% of its time in nd.
These three cases require different changes.

## SBW2 typed frames

Keep SBW1 readable. A capability query advertises supported versions, op
IDs, dtypes and resident operations once per engine generation. Select a
route before packing. Keep the existing path for unsupported operations.
Never retry on a memory refusal, cancellation or malformed reply.

Use the same piece-list call_bin API on both bindings. Extend the engine
wire parser and dispatch by magic. The following layouts use little-endian
integers, no implicit padding, and checked byte offsets.

| Field | Encoding and invariant |
|---|---|
| Header | Four bytes SBW2, u16 flags, u16 argument count, u32 op ID, u64 total byte length including header. Reserve flags for reply and error. Require other bits zero. |
| Operation | A shared versioned table assigns stable IDs and prescribes arity, allowed layouts, domain constraints, output shapes and reservation functions. Never reuse IDs. |
| Argument | u16 dtype, u16 storage (inline or handle), u32 rank, u64 payload bytes, then rank u64 extents in row-major order and the payload. Scalars have rank zero. An empty dimension means zero elements. |
| Reply | Same op ID and descriptor sequence for results. Error frames carry the existing bounded code, offset and diagnostic instead. Validate every field, count and final byte before publishing values. |

* **nmod** carries a u64 modulus followed by one canonical u64 residue per
  entry. Validate modulus, residue bounds and agreement across operands.
  Preserve the kernel's actual modulus and primality restrictions. Wide
  primes use an explicit fmpz modulus argument and fmpz residue tensor.
* **GF(2)** uses bit j%64 of word floor(j/64) in each row, low bit first. Clear
  and verify all unused high bits. The storage product uses the rounded
  last extent, even for a one-row polynomial.
* **fmpz** reuses the SBW1 integer-vector limb convention, least significant
  limb first, unique zero, no leading zero limb or negative zero. The
  vector count must equal the shape product. **fmpq** pairs numerator and
  denominator vectors of that size. Require positive denominators, reduced
  pairs and 0/1 for zero. Check coprimality under the engine reservation.
* **f64** stores binary64 bits. **c128** interleaves real and imaginary f64
  words. Preserve signed zero and NaN payloads through transport. Apply
  finite-input rules at the operation boundary. Materialize strided inputs
  in bounded runs and charge the copy. No implicit real/complex conversion.

### Admission, interruption and failure

Follow `lib/_sage_ffmat_bin.py` and `engine/web/src/bin_ops.rs` on both
sides. Compute the counts with checked products and sums before converting
to host sizes. Reject unknown tags, invalid arity, short, trailing or
overlapping data and inconsistent handle metadata. Walk pieces with a cursor
and a partial-word scratch buffer. No concatenation in Python. Validate the
borrowed argument views without allocating shape-sized storage. Inherit
SBW1's protocol frame and piece-count limits, including its 2²⁸ byte limit
and the smaller op-specific bounds. These are wire constraints, independent
of the live memory allowance.

1. Preflight packing from shape and limb counts. Ask memguard for the
   existing operation share. Bound peak extra live bytes by the maximum of
   packing (pieces, current run, converted words), calling (pieces, binding
   copy, workspace and reply), returning (request, engine reply and returned
   pieces), and building (unread pieces, decoder scratch, result objects
   and constructor copies). Include object/list overhead, growth and slack.
2. Count owned native copies in process memory. Account for wasm copies,
   memory growth and scratch in the instance's ledger separately. Reserve
   decoded inputs, scratch, candidate resident results and worst-case reply
   before decoding. Variable output algorithms need incremental reservations
   before each growth. Fallible allocation failures release all reservations.
3. Pack immutable pieces ≤64 KiB, splitting large integers between limbs.
   Keep the existing ≤1 MiB binding copy and reply runs. Check interrupt
   between pieces, during long scans, on both sides of compute and before
   commit. Reacquire wasm views after growth. A mutable Python buffer may
   never be borrowed across a GIL release.
4. Propagate Cap as SagebrushMemoryError with need and allowance, Stop as
   KeyboardInterrupt, domain errors as ValueError and internal corruption
   as RuntimeError. Discard incomplete frames and provisional results.
   Test both byte orders, every split around headers and limbs, overflow,
   short replies, denied allocations and interrupts at each boundary.

## Resident objects

Use one registry per engine instance and interpreter session. A reference
contains session ID, restart epoch, slot and slot generation. Only the
owning session can resolve it. Check generation, expected operation,
dtype, domain and shape at every lookup. Recycle a slot only after bumping
its generation, retiring it on counter exhaustion. Never expose pointers.

Store immutable payloads with byte charge, strong-reference count and
in-flight pins. A successful create or retain transfers one owned reference.
Validate a whole request before acquiring its pins. Hold pins through reply
commit and release on every exit. For interruptible transfers, stage outputs
under a request ID, acknowledge once the wrappers own them, and abort the
stage on cancellation or lost reply. A stale or repeated release must not
decrement another owner's count. Give each transfer an idempotent lease ID.

A wrapper registers weakref.finalize with only the release queue, epoch and
lease. Finalization enqueues a release without calling the engine. Drain in
bounded batches at safe points, before new admission and on shutdown.
Aliases sharing one wrapper share one lease. An independent wrapper retains
its own. Use copy-on-write or invalidate the cached handle before mutation,
including through writable views. Share resident data only while mutation is
tracked. Export values for persistence, cross-session transfer and pickling.

Cap live bytes, including registry metadata and queued records, at the
smaller of the existing operation share and ledger allowance after other
reservations. Charge once on transfer from temporary to persistent storage.
Recheck the live budget at each admission. Drain releases and reclaim
unpinned caches first. Never evict the sole copy of a referenced value.
If no room remains, refuse the creation or use an admitted inline output
selected before execution. No new fixed object-count or matrix-size limit.

On soft interrupts preserve committed inputs, cancel provisional outputs
and release pins. A wasm trap, process restart or session close invalidates
the epoch and frees the entire registry. Drop old queued releases. Reimport
from a retained canonical snapshot where available. Otherwise raise a stale
handle error requiring recomputation. Test shared aliases, late releases,
restart with slot reuse, mutation, cancellation before and after reply,
refusal while pinned and eventual return of ledger bytes to baseline.

## Routing order

Order by projected milliseconds saved per representative pyjs call, without
assuming call frequencies. All ratios below are **after / before projections**.
The proposed kernels have yet to be measured. T removes 80% of measured b through
resident inputs and lazy outputs. F fuses repeated operations and retains
a plus 20% of c−a. H halves remaining host work, retaining a+b and half of
c−a−b. P targets a fourfold improvement for an entirely Python path. These
explicit engineering targets let a prototype falsify the estimates. A single
cold export or mandatory callback can erase the predicted gain.

| Priority | Route and affected rows | Expected ratio | Example saving |
|---:|---|---|---:|
| 1 | Wide-prime product, mul89 at 24/64/160. Budget ten times the measured same-size mul61 public time for multi-limb arithmetic. | .591 / .076 / .023 | 27.55 s at 160 |
| 2 | Fuse powers and dependence tests for minpoly(8). Avoid 18 binary calls. | F .205 | 53.3 ms |
| 3 | Resident reduced rational vectors for mulQ at 64/1024/4096. Avoid rebuilding Fraction objects until accessed. | T .62 / .52 / .63 | 40.6 ms |
| 4 | Quadratic-field coefficient pairs and matrix kernels, minK(4), charK(6), rankK(6). Extend the domain descriptor to other extensions only with their defining polynomial. | P .25 | 31.1 ms |
| 5 | Keep nmod matrices packed through mul61(160) and kernel(64). Build GF(2) augmentation inside the engine for inv2(64). | T .58 / .32 / .27 | 27.8 / 10.2 / 26.3 ms |
| 6 | Batched multi(64), single modular composition using Brent–Kung where applicable for compose(24), bit-packed mul2(1024) and quo(256) word buffers. | P .25 / F .22 / T .73 / T .65 | 18.2 ms |
| 7 | Produce triangular factors and permutations directly for lu(320). Share dense layout conversion for MATLAB A*B, chol and solve at 96. | H .55 / .63 / .65 / .63 | 13.8 ms |
| 8 | Native direct convolution for conv(256) and assignment for assign(32). Preserve summation and tie order. | P .25 | 12.8 ms |
| 9 | Move resultant(5) and ideal workflows into one transaction each. Keep intermediate bases resident for sat, quotient, elim and intersect. | F .25 / .40 / .32 / .41 / .29 | 12.5 ms |
| 10 | Reuse admitted numeric storage for gemm(1024). Skip extra GEMV copies only when layouts allow. | T .95 / 1.00 | 10.3 ms |
| 11 | Share solver primitives with MATLAB where stopping and callback rules agree. Batch BFGS bookkeeping for minimize(4), RK45 stages for ivp(4) and quadrature for quad(8). | H .50 | 7.2 ms |
| 12 | fmpz rows for LLL(72) and rankZZ(96). Keep proof work intact. | T .93 / .58 | 3.8 ms |
| 13 | Reduce series allocation for Delta(32) and E4(32), cache immutable dimension data, simplify group construction and local-data wrapping. | H .77 / .54, cusp(24) .63, galois(3) .67, Tate .50 | 2.1 ms |
| 14 | Batch axis dispatch for fft2(32) and reuse validated plans for fft(1024). Optimize multiDot(128) parenthesization separately. | H .54 / .55, multiDot .55 if both products cost one eighth as much and overhead stays fixed | 0.47 ms |

For multiDot the alternative association changes 2·128²·16 multiply-adds
to 2·128·16². Check floating-point compatibility before changing order.
For the native track re-evaluate the same models with its own rows. A
library-level callback port needs its own reference tests. No binary
transport change alone accelerates an absent dispatch.

## CI ratchet

Key the baseline by operation, size, runtime, backend, thread count and
build profile. Run the independent checks on warm-up and every measured
return. In one job and the same process collect five nested a, b and c
samples. Compare median(c)/median(a) to the stored per-row ceiling of
1.5 times that baseline ratio. Fail on a missing expected call, a failed
identity, or a ratio above the ceiling. Publish raw times, call counts,
CPU, OpenBLAS core, versions and pin. Also track absolute a and c to expose
a slower kernel artificially improving the ratio.

Require review for dispatch changes and baseline increases. For composites
keep the call inventory alongside the ratio. A faster inner GEMV alone
cannot certify a faster optimizer. For Python-only cases track public time
and route status until a matched kernel exists, then establish a paired
baseline. Exclude upstream-only comparison rows. Tighten ceilings after
stable improvements, aiming for ≤100 µs fixed overhead and ≤2× public
cost at n≥24 or degree≥64. Use the small-size proxy as a diagnostic and
confirm fixed costs with a trivial operation before enforcing that target.
Replay the existing area 3 and 4 oracle suites before enabling future routes.
