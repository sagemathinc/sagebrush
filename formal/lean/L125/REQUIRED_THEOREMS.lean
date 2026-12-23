-- L125 REQUIRED_THEOREMS (DRAFT, generated from Statements.lean; becomes binding only after statement review).
-- check.sh elaborates each header and requires a Proofs.* theorem of that name with an alpha-equal type.
open Aeneas Aeneas.Std Result
namespace L125

required gcd_table_len_small (la lb : Std.Usize) (h : min la.val lb.val ≤ 1000) :
    L125.nmod_poly.gcd_table_len la lb = ok 0#usize

required gcd_table_len_large (la lb : Std.Usize) (h : 1000 < min la.val lb.val)
    (hfit : 2 * max la.val lb.val ≤ Usize.max) :
    L125.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2 * max la.val lb.val ⦄

required gcd_table_len_overflow (la lb : Std.Usize) (h : 1000 < min la.val lb.val)
    (hov : Usize.max < 2 * max la.val lb.val) :
    L125.nmod_poly.gcd_table_len la lb = fail .integerOverflow

required gcd_table_len_ok_iff (la lb : Std.Usize) :
    (∃ n, L125.nmod_poly.gcd_table_len la lb = ok n) ↔
      (min la.val lb.val ≤ 1000 ∨ 2 * max la.val lb.val ≤ Usize.max)

required gcd_table_len_release_small (la lb : Std.Usize) (h : min la.val lb.val ≤ 1000) :
    L125Release.nmod_poly.gcd_table_len la lb = ok 0#usize

required gcd_table_len_release_large (la lb : Std.Usize) (h : 1000 < min la.val lb.val) :
    L125Release.nmod_poly.gcd_table_len la lb ⦃ n => n.val = (2 * max la.val lb.val) % (Usize.max + 1) ⦄

required gcd_table_len_release_ok (la lb : Std.Usize) :
    ∃ n, L125Release.nmod_poly.gcd_table_len la lb = ok n

required gcd_table_len_profiles_agree (la lb : Std.Usize)
    (h : min la.val lb.val ≤ 1000 ∨ 2 * max la.val lb.val ≤ Usize.max) :
    L125Release.nmod_poly.gcd_table_len la lb = L125.nmod_poly.gcd_table_len la lb

required gcd_table_len_comm (la lb : Std.Usize) :
    L125.nmod_poly.gcd_table_len la lb = L125.nmod_poly.gcd_table_len lb la ∧
    L125Release.nmod_poly.gcd_table_len la lb = L125Release.nmod_poly.gcd_table_len lb la

required gcd_table_len_u64_slices (la lb : Std.Usize)
    (ha : 8 * la.val ≤ Usize.max / 2) (hb : 8 * lb.val ≤ Usize.max / 2) :
    L125Release.nmod_poly.gcd_table_len la lb = L125.nmod_poly.gcd_table_len la lb ∧
    L125.nmod_poly.gcd_table_len la lb ⦃ n =>
      n.val = if min la.val lb.val ≤ 1000 then 0 else 2 * max la.val lb.val ⦄

required gcd_table_len_crate_tests :
    L125.nmod_poly.gcd_table_len 16384#usize 1000#usize = ok 0#usize ∧
    L125.nmod_poly.gcd_table_len 1001#usize 16384#usize = ok 32768#usize

required gcd_table_len_cutoff :
    L125.nmod_poly.gcd_table_len 1000#usize 5000#usize = ok 0#usize ∧
    L125.nmod_poly.gcd_table_len 1001#usize 1001#usize = ok 2002#usize

required gcd_table_len_last_fit_64 (h : System.Platform.numBits = 64) :
    (∃ x : Std.Usize, x.val = 2^63 - 1) ∧
    ∀ la lb : Std.Usize, la.val = 2^63 - 1 → lb.val = 2^63 - 1 →
      L125.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^64 - 2 ⦄ ∧
      L125Release.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^64 - 2 ⦄

required gcd_table_len_first_overflow_64 (h : System.Platform.numBits = 64) :
    (∃ x : Std.Usize, x.val = 2^63) ∧
    ∀ la lb : Std.Usize, la.val = 2^63 → lb.val = 2^63 →
      L125.nmod_poly.gcd_table_len la lb = fail .integerOverflow ∧
      L125Release.nmod_poly.gcd_table_len la lb = ok 0#usize

required gcd_table_len_last_fit_32 (h : System.Platform.numBits = 32) :
    (∃ x : Std.Usize, x.val = 2^31 - 1) ∧
    ∀ la lb : Std.Usize, la.val = 2^31 - 1 → lb.val = 2^31 - 1 →
      L125.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^32 - 2 ⦄ ∧
      L125Release.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^32 - 2 ⦄

required gcd_table_len_first_overflow_32 (h : System.Platform.numBits = 32) :
    (∃ x : Std.Usize, x.val = 2^31) ∧
    ∀ la lb : Std.Usize, la.val = 2^31 → lb.val = 2^31 →
      L125.nmod_poly.gcd_table_len la lb = fail .integerOverflow ∧
      L125Release.nmod_poly.gcd_table_len la lb = ok 0#usize

required gcd_table_len_max_overflow :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L125.nmod_poly.gcd_table_len 1001#usize t = fail .integerOverflow ∧
      L125Release.nmod_poly.gcd_table_len 1001#usize t ⦃ n => n.val = Usize.max - 1 ⦄

required gcd_table_len_max_at_cutoff :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L125.nmod_poly.gcd_table_len 1000#usize t = ok 0#usize ∧
      L125Release.nmod_poly.gcd_table_len 1000#usize t = ok 0#usize

end L125
