-- L86 REQUIRED_THEOREMS (DRAFT, generated from Statements.lean; becomes binding only after statement review).
-- check.sh elaborates each header and requires a Proofs.* theorem of that name with an alpha-equal type.
open Aeneas Aeneas.Std Result ControlFlow
namespace L86

required gcd_u64_loop_body_spec (a b : Std.U64) :
    (b.val = 0 → coprime.gcd_u64_loop.body a b = ok (done a)) ∧
    (b.val ≠ 0 → ∃ r : Std.U64, r.val = a.val % b.val ∧ r.val < b.val ∧
      coprime.gcd_u64_loop.body a b = ok (cont (b, r)))

required gcd_u64_loop_spec (a b : Std.U64) :
    coprime.gcd_u64_loop a b ⦃ g => g.val = Nat.gcd a.val b.val ⦄

required gcd_u64_spec (a b : Std.U64) :
    coprime.gcd_u64 a b ⦃ g => g.val = Nat.gcd a.val b.val ⦄

required gcd_u64_ok (a b : Std.U64) :
    ∃ g : Std.U64, coprime.gcd_u64 a b = ok g ∧ g.val = Nat.gcd a.val b.val

required gcd_u64_never_fails (a b : Std.U64) :
    (∀ e, coprime.gcd_u64 a b ≠ fail e) ∧ coprime.gcd_u64 a b ≠ div

required gcd_u64_zero_zero :
    coprime.gcd_u64 0#u64 0#u64 = ok 0#u64

required gcd_u64_zero_left (n : Std.U64) :
    coprime.gcd_u64 0#u64 n = ok n

required gcd_u64_zero_right (n : Std.U64) :
    coprime.gcd_u64 n 0#u64 = ok n

required gcd_u64_greatest (a b : Std.U64) :
    coprime.gcd_u64 a b ⦃ g => g.val ∣ a.val ∧ g.val ∣ b.val ∧ ∀ d : Nat, d ∣ a.val → d ∣ b.val → d ∣ g.val ⦄

required gcd_u64_eq_zero_iff (a b : Std.U64) :
    coprime.gcd_u64 a b ⦃ g => (g.val = 0 ↔ a.val = 0 ∧ b.val = 0) ⦄

required gcd_u64_comm (a b : Std.U64) :
    coprime.gcd_u64 a b = coprime.gcd_u64 b a

end L86
