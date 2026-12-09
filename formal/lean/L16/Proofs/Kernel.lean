import Proofs.Loop
open Aeneas Aeneas.Std Result
namespace L16
set_option maxHeartbeats 1000000

@[step] theorem dense_axpy_exact (a : Slice U64) (c p : U64) (b : Slice U32)
    (hsafe : ∀ j, j< min a.length b.length →
      a.val[j]!.val+c.val*b.val[j]!.val≤ U64.max) :
    Engine.spelim.dense_axpy_u64 a c p b ⦃ v =>
      v.length=a.length ∧ ∀ j, j< a.length →
        v.val[j]!.val = if j< min a.length b.length
          then corr p.val (a.val[j]!.val+c.val*b.val[j]!.val) else a.val[j]!.val ⦄ := by
  unfold Engine.spelim.dense_axpy_u64
  step as ⟨n,hn⟩
  have hnv : n.val=min a.length b.length := by scalar_tac
  step as ⟨a1,back,ha1,hlen1,hback⟩
  step as ⟨b1,hb1,hlenb⟩
  apply WP.spec_bind (axpy_loop_exact {start:=0#usize,«end»:=n} c p a1 b1 (by
    intro j hj0 hj
    dsimp only at hj0 hj
    have hjn : j< min a.length b.length := by scalar_tac
    refine ⟨by omega,by omega,?_⟩
    simpa [ha1,hb1,List.getElem!_slice,show j<n.val by omega] using hsafe j hjn))
  intro v hv
  simp only [WP.spec_ok]
  constructor
  · simp [hback,Slice.length]
  · intro j hj
    by_cases hjn : j< n.val
    · rw [hback,List.getElem!_setSlice!_middle _ _ _ _ (by simp [Slice.length] at *; omega)]
      have h := hv.2 j (by omega)
      simp only [Nat.sub_zero] at *
      have hjm : j< min a.length b.length := by scalar_tac
      simpa [hjn,hjm,ha1,hb1,List.getElem!_slice] using h
    · rw [hback,List.getElem!_setSlice!_suffix _ _ _ _ (by simp [Slice.length] at *; omega)]
      have hjm : ¬j< min a.length b.length := by scalar_tac
      simp [hjm]
end L16
