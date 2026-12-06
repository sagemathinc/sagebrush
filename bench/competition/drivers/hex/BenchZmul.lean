/- zmul: `Hex.ZPoly.mulFast` (Kronecker substitution by size and bit width;
hex-poly-z HexPolyZ/NttMul.lean:L381). Plain `*` would be schoolbook. -/
import BenchCommon
import HexPolyZ
open Lean Hex Bench

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let f ← ints (← field inp "a")
  let g ← ints (← field inp "b")
  let (times, r) ← bench (pure ((DensePoly.ofCoeffs f : ZPoly), (DensePoly.ofCoeffs g : ZPoly)))
    fun (x : ZPoly × ZPoly) => ZPoly.mulFast x.1 x.2
  finish a times (r.map fun p => (Except.ok p : Except String ZPoly)) fun p => intsJson p.coeffs
