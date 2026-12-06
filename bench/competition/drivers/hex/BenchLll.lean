/- lll40, lll80: `Hex.lllNative b (99/100)`, the exact integer reducer with
eta = 1/2 (hex-lll HexLLL/Native.lean:L556). It never loads the optional
external (fpLLL) reducer. Shapes are in the type: 40x41 and 80x81, and
6x7, 11x12, 21x22 and 31x32 for the small integer-relation lattices. -/
import BenchCommon
import HexLLL
open Lean Hex Bench

def rowsJson {n m : Nat} (B : Matrix Int n m) : Json :=
  Json.arr (B.rows.toArray.map fun r => intsJson r.toArray)

def run40 (a : Args) (m : Array (Array Int)) : IO Unit := do
  let M : Matrix Int 40 41 := Matrix.ofFn fun i j => m[i.val]![j.val]!
  let (times, r) ← bench (pure M) fun (X : Matrix Int 40 41) =>
    lllNative X (99/100) (by native_decide) (by native_decide) (by decide)
  finish a times (r.map fun B => (Except.ok B : Except String (Matrix Int 40 41))) rowsJson

def run80 (a : Args) (m : Array (Array Int)) : IO Unit := do
  let M : Matrix Int 80 81 := Matrix.ofFn fun i j => m[i.val]![j.val]!
  let (times, r) ← bench (pure M) fun (X : Matrix Int 80 81) =>
    lllNative X (99/100) (by native_decide) (by native_decide) (by decide)
  finish a times (r.map fun B => (Except.ok B : Except String (Matrix Int 80 81))) rowsJson

-- The small integer-relation lattices of ../../relations/ (E1-E8, P01-P03, N01),
-- each a copy of run40 at another shape.
def run6 (a : Args) (m : Array (Array Int)) : IO Unit := do
  let M : Matrix Int 6 7 := Matrix.ofFn fun i j => m[i.val]![j.val]!
  let (times, r) ← bench (pure M) fun (X : Matrix Int 6 7) =>
    lllNative X (99/100) (by native_decide) (by native_decide) (by decide)
  finish a times (r.map fun B => (Except.ok B : Except String (Matrix Int 6 7))) rowsJson

def run11 (a : Args) (m : Array (Array Int)) : IO Unit := do
  let M : Matrix Int 11 12 := Matrix.ofFn fun i j => m[i.val]![j.val]!
  let (times, r) ← bench (pure M) fun (X : Matrix Int 11 12) =>
    lllNative X (99/100) (by native_decide) (by native_decide) (by decide)
  finish a times (r.map fun B => (Except.ok B : Except String (Matrix Int 11 12))) rowsJson

def run21 (a : Args) (m : Array (Array Int)) : IO Unit := do
  let M : Matrix Int 21 22 := Matrix.ofFn fun i j => m[i.val]![j.val]!
  let (times, r) ← bench (pure M) fun (X : Matrix Int 21 22) =>
    lllNative X (99/100) (by native_decide) (by native_decide) (by decide)
  finish a times (r.map fun B => (Except.ok B : Except String (Matrix Int 21 22))) rowsJson

def run31 (a : Args) (m : Array (Array Int)) : IO Unit := do
  let M : Matrix Int 31 32 := Matrix.ofFn fun i j => m[i.val]![j.val]!
  let (times, r) ← bench (pure M) fun (X : Matrix Int 31 32) =>
    lllNative X (99/100) (by native_decide) (by native_decide) (by decide)
  finish a times (r.map fun B => (Except.ok B : Except String (Matrix Int 31 32))) rowsJson

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let d ← ofExcept ((← field inp "delta").getStr?)
  if d ≠ "99/100" then
    notSupported a s!"this driver is compiled for delta = 99/100, not {d}"
    return
  let m ← intRows (← field inp "m")
  if m.size == 40 && m.all (·.size == 41) then run40 a m
  else if m.size == 80 && m.all (·.size == 81) then run80 a m
  else if m.size == 6 && m.all (·.size == 7) then run6 a m
  else if m.size == 11 && m.all (·.size == 12) then run11 a m
  else if m.size == 21 && m.all (·.size == 22) then run21 a m
  else if m.size == 31 && m.all (·.size == 32) then run31 a m
  else notSupported a "this driver is compiled for 40x41 and 80x81 (and 6x7, 11x12, 21x22, 31x32)"
