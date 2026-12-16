-- L98 REQUIRED_THEOREMS (DRAFT, generated from Statements.lean; becomes binding only after statement review).
-- check.sh elaborates each header and requires a Proofs.* theorem of that name with an alpha-equal type.
open Aeneas Aeneas.Std Result
namespace L98

required gcd_frame_bytes_ok (la lb : Std.Usize) :
    ∃ o : Option Std.U64, nmod_poly.gcd_frame_bytes la lb = ok o

required gcd_frame_bytes_zero (la lb : Std.Usize) (hz : min la.val lb.val = 0) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o =>
      (8 * max la.val lb.val ≤ U64.max → ∃ w : Std.U64, o = some w ∧ w.val = 8 * max la.val lb.val) ∧
      (U64.max < 8 * max la.val lb.val → o = none) ⦄

required gcd_frame_bytes_small (la lb : Std.Usize) (hpos : 0 < min la.val lb.val)
    (hle : min la.val lb.val ≤ 1000) :
    ∃ w : Std.U64, nmod_poly.gcd_frame_bytes la lb = ok (some w) ∧ w.val = 8 * min la.val lb.val

required gcd_frame_bytes_large (la lb : Std.Usize) (hgt : 1000 < min la.val lb.val) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o =>
      (320 * max la.val lb.val ≤ U64.max → ∃ w : Std.U64, o = some w ∧ w.val = 320 * max la.val lb.val) ∧
      (U64.max < 320 * max la.val lb.val → o = none) ⦄

required gcd_frame_bytes_none_iff (la lb : Std.Usize) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o =>
      (o = none ↔ (min la.val lb.val = 0 ∧ U64.max < 8 * max la.val lb.val) ∨
                  (1000 < min la.val lb.val ∧ U64.max < 320 * max la.val lb.val)) ⦄

required gcd_frame_bytes_comm (la lb : Std.Usize) :
    nmod_poly.gcd_frame_bytes la lb = nmod_poly.gcd_frame_bytes lb la

required gcd_frame_bytes_some_of_lt (la lb : Std.Usize) (ha : la.val < 2^32) (hb : lb.val < 2^32) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o => o.isSome ⦄

required gcd_frame_bytes_zero_zero :
    nmod_poly.gcd_frame_bytes 0#usize 0#usize = ok (some 0#u64)

required gcd_frame_bytes_at_cutoff :
    nmod_poly.gcd_frame_bytes 2000#usize 1000#usize = ok (some 8000#u64)

required gcd_frame_bytes_past_cutoff :
    nmod_poly.gcd_frame_bytes 1001#usize 2000#usize = ok (some 640000#u64)

required gcd_frame_bytes_zero_witness :
    nmod_poly.gcd_frame_bytes 0#usize 2000#usize = ok (some 16000#u64)

required gcd_frame_bytes_some_of_32 (h : System.Platform.numBits = 32) (la lb : Std.Usize) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o => o.isSome ⦄

required gcd_frame_bytes_zero_last_fit (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 2^61 - 1) ∧
    ∀ la lb : Std.Usize, la.val = 2^61 - 1 → lb.val = 0 →
      nmod_poly.gcd_frame_bytes la lb = ok (some 18446744073709551608#u64)

required gcd_frame_bytes_zero_first_overflow (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 2^61) ∧
    ∀ la lb : Std.Usize, la.val = 2^61 → lb.val = 0 →
      nmod_poly.gcd_frame_bytes la lb = ok none

required gcd_frame_bytes_large_last_fit (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 57646075230342348) ∧
    ∀ la lb : Std.Usize, la.val = 57646075230342348 → lb.val = 57646075230342348 →
      nmod_poly.gcd_frame_bytes la lb = ok (some 18446744073709551360#u64)

required gcd_frame_bytes_large_first_overflow (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 57646075230342349) ∧
    ∀ la lb : Std.Usize, la.val = 57646075230342349 → lb.val = 57646075230342349 →
      nmod_poly.gcd_frame_bytes la lb = ok none

end L98
