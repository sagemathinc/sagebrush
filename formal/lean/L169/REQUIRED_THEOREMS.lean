-- L169 REQUIRED_THEOREMS (DRAFT, generated from Statements.lean; becomes binding only after statement review).
-- check.sh elaborates each header and requires a Proofs.* theorem of that name with an alpha-equal type.
open Aeneas Aeneas.Std Result
namespace L169

required reductions_exact (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n => n.val = rows.val * (terms.val / batch.val + 1) ⦄

required reductions_ok_iff (rows terms batch : Std.Usize) :
    (∃ n, L169.nmod_mat.reductions rows terms batch = ok n) ↔
      (0 < batch.val ∧ terms.val / batch.val + 1 ≤ Usize.max ∧
        rows.val * (terms.val / batch.val + 1) ≤ Usize.max)

required reductions_add_overflow (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : Usize.max < terms.val / batch.val + 1) :
    L169.nmod_mat.reductions rows terms batch = fail .integerOverflow

required reductions_mul_overflow (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : Usize.max < rows.val * (terms.val / batch.val + 1)) :
    L169.nmod_mat.reductions rows terms batch = fail .integerOverflow

required reductions_div_zero (rows terms : Std.Usize) :
    L169.nmod_mat.reductions rows terms 0#usize = fail .divisionByZero ∧
    L169Release.nmod_mat.reductions rows terms 0#usize = fail .divisionByZero

required reductions_release (rows terms batch : Std.Usize) (hb : 0 < batch.val) :
    L169Release.nmod_mat.reductions rows terms batch ⦃ n =>
      n.val = (rows.val * ((terms.val / batch.val + 1) % (Usize.max + 1))) % (Usize.max + 1) ⦄

required reductions_profiles_agree (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169Release.nmod_mat.reductions rows terms batch = L169.nmod_mat.reductions rows terms batch

required reductions_exact_multiple (rows terms batch : Std.Usize) (k : Nat) (hb : 0 < batch.val)
    (hk : terms.val = k * batch.val) (hq : k + 1 ≤ Usize.max) (hm : rows.val * (k + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n => n.val = rows.val * (k + 1) ⦄

required reductions_lower_bounds (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n =>
      rows.val * ((terms.val + batch.val - 1) / batch.val) ≤ n.val ∧ rows.val ≤ n.val ⦄

required reductions_witnesses :
    L169.nmod_mat.reductions 3#usize 64#usize 32#usize = ok 9#usize ∧
    L169.nmod_mat.reductions 3#usize 65#usize 32#usize = ok 9#usize ∧
    L169.nmod_mat.reductions 5#usize 0#usize 7#usize = ok 5#usize ∧
    L169.nmod_mat.reductions 0#usize 100#usize 1#usize = ok 0#usize

required reductions_rows_zero_add_overflow :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L169.nmod_mat.reductions 0#usize t 1#usize = fail .integerOverflow ∧
      L169Release.nmod_mat.reductions 0#usize t 1#usize = ok 0#usize

required reductions_non_multiple (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hr : terms.val % batch.val ≠ 0) (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n =>
      n.val = rows.val * ((terms.val + batch.val - 1) / batch.val) ⦄

required reductions_caller_domain (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (ht : terms.val + 1 ≤ Usize.max) (hm : rows.val * (terms.val + 1) ≤ Usize.max) :
    (∃ n, L169.nmod_mat.reductions rows terms batch = ok n) ∧
    L169Release.nmod_mat.reductions rows terms batch = L169.nmod_mat.reductions rows terms batch

required reductions_mul_overflow_witness :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L169.nmod_mat.reductions 2#usize t 2#usize = fail .integerOverflow ∧
      L169Release.nmod_mat.reductions 2#usize t 2#usize = ok 0#usize

required reductions_half_witness :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L169.nmod_mat.reductions 1#usize t 2#usize ⦃ n => n.val = (Usize.max + 1) / 2 ⦄ ∧
      L169Release.nmod_mat.reductions 1#usize t 2#usize ⦃ n => n.val = (Usize.max + 1) / 2 ⦄

end L169
