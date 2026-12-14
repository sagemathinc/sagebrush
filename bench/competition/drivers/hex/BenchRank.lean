/- rank: `(Hex.Matrix.rowReduce M).rank`, Gauss-Jordan over Lean's `Rat`
(hex-row-reduce HexRowReduce/Loop.lean:L796). Size fixed at 200x200. -/
import BenchCommon
import HexRowReduce
open Lean Hex Bench

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let m ← intRows (← field inp "m")
  if m.size != 200 || m.any (·.size != 200) then
    notSupported a "this driver is compiled for 200x200"
    return
  let M : Matrix Rat 200 200 := Matrix.ofFn fun i j => ((m[i.val]![j.val]! : Int) : Rat)
  let (times, r) ← bench (pure M) fun (X : Matrix Rat 200 200) => (Matrix.rowReduce X).rank
  finish a times (r.map fun k => (Except.ok k : Except String Nat)) fun k => Json.num ⟨(k : Int), 0⟩
