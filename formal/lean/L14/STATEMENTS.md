# L14 proposed statements: boundary byte-address gates

Start-of-job master: 37e891a3caafa2b8b334976bacf8af862f9fd69e, pinned with the GitHub commits/master API (retained JSON). Shipped Rust unchanged.

## Selection and scope

Requested first target solve::solve_work_len remains blocked: the ordinary extraction retains an opaque array IntoIter type plus into_iter, next and max; including the actual standard array iterator bodies makes Aeneas fail (retained logs). No iterator/max model is supplied. The untouched ranks 3–5 and 7–10 of the frozen survey also remain blocked. This packet therefore continues rank 6's memory gate work with boundary::{span,region,desc_region_of,desc_region}. These directly guard descriptor reads and byte slices and are a newly checked fallback, not a claim that an old blocked rank became ready. Only the two unchanged L12 reviewed primitive files are reused (strict assume and the backend-generated Option discriminant); no new trusted model.

Write all word values as natural numbers. U = 2^64-1; W = usize::MAX. Facts has arbitrary u64 fields mem, floor, max_len, frame; none is silently assumed consistent. Let

G(s,l,F,c) := (l = 0) or (s > 0 and F.floor <= s and l <= c and s+l <= U and s+l <= F.mem).

V(s,l,F,c) = Some((s,s+l)) when G holds, and None otherwise. This explicitly permits arbitrary starts for an empty region, including zero, below floor or above mem.

1. **Actual span, full domain.** Always succeeds as an Option-returning program, with exact value V(s,l,F,c). Both checked-add overflow and end-past-memory return None. On success the exact endpoint is s+l, not an unspecified containing interval.
2. **Actual region, full domain.** The same exact theorem with c = F.max_len.
3. **Consequences for a nonempty successful region.** The interval is ordered, its length is l, every byte s+i for 0 <= i < l is nonzero, >= floor and < mem, and l <= max_len. Conversely these gates are sufficient. No alignment property is claimed for region itself.
4. **Actual desc_region_of, including evaluation order.** If d mod 4 != 0, returns None for EVERY words value, even if words*4 would overflow. If aligned and 4*words <= W, returns exactly V(d,4*words,F,F.max_len). The checked multiply of usize words*4 is outside the Option checked-add: when aligned and 4*words > W the extracted checked-arithmetic execution fails. This is the debug/checked model only: shipped release overflow-checks are OFF, so release wraps words*4 before passing the length to region. The failure theorem is NOT a release-refusal claim. Every shipped caller passes a fixed safe count (11, 13 or 8), so the exact nonoverflow contract applies to release callers. The successful cast is exact on Rust's 32/64-bit usize targets (W <= U).
5. **Actual desc_region.** Calls the preceding function with words=11: returns Some((d,d+44)) exactly when d mod 4=0, d>0, floor<=d, 44<=max_len and d+44<=mem; otherwise None. Since mem<=U this also excludes addition overflow. An accepted descriptor is 4-aligned and all 44 bytes are in the permitted region.
6. **Interval/descriptor corollaries.** Every accepted nonempty region has the ordered-endpoint premise used by L07's within/overlap set meanings. For accepted aligned descriptors, every u32 slot offset d+4j, j<11, is aligned, and its full four bytes fit in [d,d+44). These are natural-number address facts, not a proof of pointer provenance or concurrent access discipline.

## Audited links, not implementation proofs

Inventory direct uses of span/region/desc_region_of/desc_region in boundary.rs and the three descriptor reads in wasm.rs; record fixed word counts at each read and that their words*4 fits. The GEMM/solve/potrf gate compositions, their loops, workspace caller partitions, alignment of non-descriptor data, provenance, byte-to-usize conversions, host frame/stack contracts, SIMD and concurrency are not proved by this packet. The private helpers are selected directly by Charon through desc_region; any native diagnostic forwarder is append-only to a separate unchanged-prefix copy and is not the proof target.
