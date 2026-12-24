import Proofs.Matrix
open Aeneas Aeneas.Std Result
namespace L11
set_option maxHeartbeats 4000000

def run {S : Type} (f : Nat → S → S) : Nat → Nat → S → S
  | 0, _, v => v
  | n+1, j, v => run f n (j+1) (f j v)

theorem run_move {S : Type} (f : Nat → S → S) (g : S → S) (n j : Nat)
    (h : ∀ q, j≤q → q<j+n → ∀ v, f q (g v) = g (f q v)) (v : S) :
    run f n j (g v) = g (run f n j v) := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih =>
    rw [run,h j (by omega) (by omega),ih (j+1) (by intro q hq hqn; exact h q (by omega) (by omega))]
    rfl

theorem run_zip {S : Type} (f g : Nat → S → S) (n j : Nat)
    (h : ∀ q, j≤q → q<j+n → ∀ r, j≤r → r<j+n → ∀ v, f q (g r v) = g r (f q v)) (v : S) :
    run g n j (run f n j v) = run (fun q v => g q (f q v)) n j v := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih =>
    simp only [run]
    rw [← run_move f (g j) n (j+1) (by intro q hq hqn v; exact h q (by omega) (by omega) j (by omega) (by omega) v)]
    exact ih (j+1) (by intro q hq hqn r hr hrn; exact h q (by omega) (by omega) r (by omega) (by omega)) _

theorem grid_interchange {S : Type} (f : Nat → Nat → S → S) (nc jc nk kc : Nat)
    (h : ∀ c, jc≤c → c<jc+nc → ∀ d, jc≤d → d<jc+nc → c≠d →
      ∀ k, kc≤k → k<kc+nk → ∀ l, kc≤l → l<kc+nk → ∀ v,
        f c k (f d l v) = f d l (f c k v)) (v : S) :
    run (fun c => run (f c) nk kc) nc jc v =
      run (fun k => run (fun c => f c k) nc jc) nk kc v := by
  induction nc generalizing jc v with
  | zero =>
    clear h
    induction nk generalizing kc v with
    | zero => rfl
    | succ nk ih => simpa [run] using ih (kc+1) v
  | succ nc ih =>
    rw [run,ih (jc+1) (by intro c hc hcn d hd hdn hcd k hk hkn l hl hln; exact h c (by omega) (by omega) d (by omega) (by omega) hcd k hk hkn l hl hln)]
    apply run_zip (f jc) (fun k => run (fun c => f c k) nc (jc+1)) nk kc
    intro k hk hkn l hl hln v
    symm
    apply run_move
    intro d hd hdn v
    exact h d (by omega) (by omega) jc (by omega) (by omega) (by omega) l hl hln k hk hkn v

theorem rowRun_as_run {α : Type} [Inhabited α] (ld i p n j : Nat) (v : List α) :
    rowRun ld i p n j v = run (fun c v => trans v (i+c*ld) (p+c*ld)) n j v := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih => simpa [rowRun,run] using ih (j+1) _

theorem pivotRun_as_run {α : Type} [Inhabited α] (piv : List Usize) (n k : Nat) (v : List α) :
    pivotRun piv n k v = run (fun q v => trans v q piv[q]!.val) n k v := by
  induction n generalizing k v with
  | zero => rfl
  | succ n ih => simpa [pivotRun,run] using ih (k+1) _

theorem run_length {α : Type} (f : Nat → List α → List α) (n j : Nat) (v : List α)
    (h : ∀ q x, (f q x).length=x.length) : (run f n j v).length=v.length := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih => simpa [run,h] using ih (j+1) (f j v)

theorem suffix_pivot_run {α : Type} [Inhabited α] (v : List α) (off : Nat) (piv : List Usize) (n k : Nat)
    (hoff : off≤v.length)
    (hs : ∀ q, k≤q → q<k+n → q<v.length-off ∧ piv[q]!.val<v.length-off) :
    v.setSlice! off (pivotRun piv n k (v.drop off)) =
      run (fun q v => trans v (off+q) (off+piv[q]!.val)) n k v := by
  induction n generalizing k v with
  | zero => simp [pivotRun,run,List.setSlice!_drop]
  | succ n ih =>
    let v' := trans v (off+k) (off+piv[k]!.val)
    have hb := hs k (by omega) (by omega)
    have he : v' = v.setSlice! off (trans (v.drop off) k piv[k]!.val) := (suffix_trans v off k piv[k]!.val hb.1 hb.2).symm
    have hdrop : v'.drop off = trans (v.drop off) k piv[k]!.val := by
      rw [he]
      simp [List.setSlice!, List.take_of_length_le,hoff]
    have hlen : v'.length=v.length := by simp [v']
    have hpref : v'.take off=v.take off := by
      rw [he]
      simp [List.setSlice!,List.take_of_length_le,hoff]
    rw [pivotRun,← hdrop,run,← ih v' (k+1) (by simpa [v'] using hoff) (by intro q hq hqn; simpa [v'] using hs q (by omega) (by omega))]
    simp [List.setSlice!,List.take_of_length_le,hlen,hpref,hoff]


theorem columnRun_as_grid {α : Type} [Inhabited α] (ld : Nat) (piv : List Usize) (k0 k1 n j : Nat) (v : List α)
    (hoff : ∀ c, j≤c → c<j+n → c*ld≤v.length)
    (hs : ∀ c, j≤c → c<j+n → ∀ k, k0≤k → k<k1 → k<v.length-c*ld ∧ piv[k]!.val<v.length-c*ld) :
    columnRun ld piv k0 k1 n j v =
      run (fun c => run (fun k v => trans v (c*ld+k) (c*ld+piv[k]!.val)) (k1-k0) k0) n j v := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih =>
    rw [columnRun,ih (j+1) _ (by intro c hc hcn; simpa using hoff c (by omega) (by omega)) (by intro c hc hcn k hk0 hk1; simpa using hs c (by omega) (by omega) k hk0 hk1)]
    rw [suffix_pivot_run v (j*ld) piv (k1-k0) k0 (hoff j (by omega) (by omega)) (by intro k hk0 hk1; exact hs j (by omega) (by omega) k hk0 (by omega))]
    rfl

theorem columnRun_row_order {α : Type} [Inhabited α] (ld : Nat) (piv : List Usize) (k0 k1 n j : Nat) (v : List α)
    (hoff : ∀ c, j≤c → c<j+n → c*ld≤v.length)
    (hs : ∀ c, j≤c → c<j+n → ∀ k, k0≤k → k<k1 → k<v.length-c*ld ∧ piv[k]!.val<v.length-c*ld)
    (hrows : ∀ k, k0≤k → k<k1 → k<ld ∧ piv[k]!.val<ld) :
    columnRun ld piv k0 k1 n j v =
      run (fun k => rowRun ld k piv[k]!.val n j) (k1-k0) k0 v := by
  rw [columnRun_as_grid ld piv k0 k1 n j v hoff hs]
  rw [grid_interchange]
  · apply congrArg (fun f : Nat → List α → List α => run f (k1-k0) k0 v)
    funext k x
    simp only [rowRun_as_run,Nat.add_comm]
  · intro c hc hcn d hd hdn hcd k hk hkn l hl hln v
    exact (disjoint_column_trans_commute v ld c d k piv[k]!.val l piv[l]!.val hcd
      (hrows k hk (by omega)).1 (hrows k hk (by omega)).2
      (hrows l hl (by omega)).1 (hrows l hl (by omega)).2).symm
end L11
