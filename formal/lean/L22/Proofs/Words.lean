import Engine.Funs
open Aeneas Aeneas.Std Result
namespace L22
set_option maxHeartbeats 1000000

theorem tryMk_val (x : Usize) : UScalar.tryMk .Usize x.val=ok x := by
  have hb : UScalar.check_bounds .Usize x.val := by simp; exact x.hmax
  simp only [UScalar.tryMk,UScalar.tryMkOpt,hb,dif_pos,Result.ofOption]
  congr 1

theorem add_eq (x y z : Usize) (hz : z.val=x.val+y.val) : x+y=ok z := by
  change UScalar.tryMk .Usize (x.val+y.val)=ok z
  rw [← hz,tryMk_val]

theorem sub_eq (x y z : Usize) (hxy : y.val≤ x.val) (hz : z.val=x.val-y.val) : x-y=ok z := by
  change UScalar.sub x y=ok z
  simp only [UScalar.sub,show ¬ x.val< y.val from by omega,ite_false]
  congr 1
  apply UScalar.val_eq_imp
  change (BitVec.ofNat UScalarTy.Usize.numBits (x.val-y.val)).toNat=z.val
  rw [BitVec.toNat_ofNat,Nat.mod_eq_of_lt (show x.val-y.val< 2^UScalarTy.Usize.numBits by have := x.hmax; omega)]
  exact hz.symm


theorem tryMk_fail (n : Nat) (h : Usize.max< n) :
    UScalar.tryMk .Usize n=fail .integerOverflow := by
  have hn : ¬ n< 2^System.Platform.numBits := by scalar_tac
  simp [UScalar.tryMk,UScalar.tryMkOpt,UScalar.check_bounds,hn,Result.ofOption]
end L22
