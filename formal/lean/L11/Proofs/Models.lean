module
public import Aeneas
public import Mathlib.Data.List.Perm.Basic
public section
open Aeneas Aeneas.Std Result
namespace L11
set_option maxHeartbeats 3000000

def trans {α : Type} [Inhabited α] (v : List α) (x y : Nat) : List α :=
  (v.set x v[y]!).set y v[x]!

@[simp] theorem trans_length {α : Type} [Inhabited α] (v : List α) (x y : Nat) :
    (trans v x y).length = v.length := by simp [trans]

@[simp] theorem trans_self {α : Type} [Inhabited α] (v : List α) (x : Nat) :
    trans v x x = v := by simp only [trans, List.set_getElem!]

theorem trans_frame {α : Type} [Inhabited α] (v : List α) (x y z : Nat)
    (hx : z ≠ x) (hy : z ≠ y) : (trans v x y)[z]! = v[z]! := by
  simp [trans, hx, hy]

@[step] theorem slice_swap_exact {α : Type} [Inhabited α] (a : Slice α) (x y : Usize)
    (hx : x.val < a.length) (hy : y.val < a.length) :
    core.slice.Slice.swap a x y ⦃ b => b.val = trans a.val x.val y.val ⦄ := by
  unfold core.slice.Slice.swap
  step*
  simp_all [trans, Slice.set_val_eq]

def rowRun {α : Type} [Inhabited α] (ld i p : Nat) : Nat → Nat → List α → List α
  | 0, _, v => v
  | n+1, j, v => rowRun ld i p n (j+1) (trans v (i+j*ld) (p+j*ld))

def pivotRun {α : Type} [Inhabited α] (piv : List Usize) : Nat → Nat → List α → List α
  | 0, _, v => v
  | n+1, k, v => pivotRun piv n (k+1) (trans v k piv[k]!.val)

def columnRun {α : Type} [Inhabited α] (ld : Nat) (piv : List Usize) (k0 k1 : Nat) : Nat → Nat → List α → List α
  | 0, _, v => v
  | n+1, j, v =>
      let off := j*ld
      let col := pivotRun piv (k1-k0) k0 (v.drop off)
      columnRun ld piv k0 k1 n (j+1) (v.setSlice! off col)

@[simp] theorem rowRun_length {α : Type} [Inhabited α] (ld i p n j : Nat) (v : List α) :
    (rowRun ld i p n j v).length = v.length := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih => simp [rowRun, ih]

@[simp] theorem pivotRun_length {α : Type} [Inhabited α] (piv : List Usize) (n k : Nat) (v : List α) :
    (pivotRun piv n k v).length = v.length := by
  induction n generalizing k v with
  | zero => rfl
  | succ n ih => simp [pivotRun, ih]

@[simp] theorem columnRun_length {α : Type} [Inhabited α] (ld : Nat) (piv : List Usize) (k0 k1 n j : Nat) (v : List α) :
    (columnRun ld piv k0 k1 n j v).length = v.length := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih => simp [columnRun, ih]

@[simp] theorem rowRun_self {α : Type} [Inhabited α] (ld i n j : Nat) (v : List α) :
    rowRun ld i i n j v = v := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih => simp [rowRun, ih]
end L11
