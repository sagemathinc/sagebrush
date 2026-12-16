/- fpmul: `Hex.FpPoly.mulFast` over GF(2147483629): packed C convolution below
8192 terms, CRT-NTT above (hex-poly-fp HexPolyFp/NttMul.lean:L706). -/
import BenchCommon
import HexPolyFp
open Lean Hex Bench

instance : ZMod64.Bounds 2147483629 := ⟨by decide, by decide⟩

abbrev F := FpPoly 2147483629

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let p ← toInt (← field inp "p")
  if p ≠ 2147483629 then
    notSupported a s!"this driver is compiled for p = 2147483629, not {p}"
    return
  let mk (cs : Array Int) : F := DensePoly.ofCoeffs (cs.map fun c => ZMod64.ofNat 2147483629 c.toNat)
  let f := mk (← ints (← field inp "a"))
  let g := mk (← ints (← field inp "b"))
  let (times, r) ← bench (pure (f, g)) fun (x : F × F) => FpPoly.mulFast x.1 x.2
  finish a times (r.map fun h => (Except.ok h : Except String F)) fun h => natsJson (h.coeffs.map (·.toNat))
