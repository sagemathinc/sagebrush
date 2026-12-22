import Engine.Funs
open Aeneas Aeneas.Std Result
namespace L17
set_option maxHeartbeats 1000000

theorem write_left {α : Type} (v t : List α) (cut off : Nat)
    (hc : cut≤ v.length) (ho : off+t.length≤ cut) :
    (v.take cut).setSlice! off t ++ v.drop cut = v.setSlice! off t := by
  have hl : (v.take cut).length=cut := by simp [Nat.min_eq_left hc]
  have hq : off+t.length≤(v.take cut).length := by omega
  have ht : (v.take cut).drop (off+t.length) ++ v.drop cut = v.drop (off+t.length) := by
    have h := congrArg (List.drop (off+t.length)) (List.take_append_drop cut v)
    simpa only [List.drop_append,hl,show off+t.length-cut=0 by omega,List.drop_zero] using h
  simp only [List.setSlice!,hl,List.take_take]
  rw [Nat.min_eq_left (show t.length≤ cut-off by omega),Nat.min_eq_left (show t.length≤ v.length-off by omega),
    Nat.min_eq_left (show off≤ cut by omega)]
  simp only [List.take_length,List.append_assoc,ht]

theorem write_right {α : Type} (v t : List α) (cut : Nat)
    (hc : cut+t.length≤ v.length) :
    v.take cut ++ (v.drop cut).setSlice! 0 t = v.setSlice! cut t := by
  simp only [List.setSlice!,List.length_drop,Nat.sub_zero]
  rw [Nat.min_eq_left (show t.length≤ v.length-cut by omega)]
  simp [List.drop_drop,List.append_assoc,Nat.add_comm]

theorem view_left {α : Type} (v : List α) (cut lo hi : Nat) (hh : hi≤ cut) :
    (v.take cut).slice lo hi = v.slice lo hi := by
  simp only [List.slice,List.drop_take,List.take_take]
  rw [Nat.min_eq_left (Nat.sub_le_sub_right hh lo)]

theorem view_right {α : Type} (v : List α) (cut n : Nat) :
    (v.drop cut).slice 0 n = v.slice cut (cut+n) := by
  simp [List.slice]
end L17
