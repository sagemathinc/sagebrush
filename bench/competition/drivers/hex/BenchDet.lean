/- det: `Hex.Matrix.bareiss` (fraction-free Bareiss with exact division;
hex-bareiss HexBareiss/Bareiss.lean:L1581). Not `Matrix.det`, which is the
Leibniz formula. The size is in the type, so it is fixed here at 100. -/
import BenchCommon
import HexBareiss
open Lean Hex Bench

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let m ← intRows (← field inp "m")
  if m.size != 100 || m.any (·.size != 100) then
    notSupported a "this driver is compiled for 100x100"
    return
  let M : Matrix Int 100 100 := Matrix.ofFn fun i j => m[i.val]![j.val]!
  let (times, r) ← bench (pure M) fun (X : Matrix Int 100 100) => Matrix.bareiss X
  finish a times (r.map fun d => (Except.ok d : Except String Int)) fun d => Json.str (toString d)
