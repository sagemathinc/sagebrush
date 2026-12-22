-- L99 REQUIRED_THEOREMS (DRAFT, generated from Statements.lean; becomes binding only after statement review).
-- check.sh elaborates each header and requires a Proofs.* theorem of that name with an alpha-equal type.
open Aeneas Aeneas.Std Result
namespace L99

required workspace_words_ok (l : Std.U64) :
    ∃ o : Option Std.U64, coprime.workspace_words l = ok o ∧ (o.isSome ↔ 2 * (l.val + 1) ≤ U64.max)

required workspace_words_fits (l : Std.U64) (h : 2 * (l.val + 1) ≤ U64.max) :
    coprime.workspace_words l ⦃ o => ∃ w : Std.U64, o = some w ∧ w.val = 2 * (l.val + 1) ⦄

required workspace_words_overflow (l : Std.U64) (h : U64.max < 2 * (l.val + 1)) :
    coprime.workspace_words l = ok none

required workspace_words_some_iff (l : Std.U64) :
    coprime.workspace_words l ⦃ o => (o.isSome ↔ l.val ≤ 2^63 - 2) ⦄

required workspace_words_steps (l : Std.U64) :
    (l.val = U64.max → coprime.workspace_words l = ok none) ∧
    (l.val < U64.max → ∃ s : Std.U64, s.val = l.val + 1 ∧
      coprime.workspace_words l = ok (U64.checked_mul s 2#u64))

required workspace_words_zero :
    coprime.workspace_words 0#u64 = ok (some 2#u64)

required workspace_words_last_fit :
    coprime.workspace_words 9223372036854775806#u64 = ok (some 18446744073709551614#u64)

required workspace_words_first_mul_overflow :
    coprime.workspace_words 9223372036854775807#u64 = ok none

required workspace_words_max :
    coprime.workspace_words 18446744073709551615#u64 = ok none

end L99
