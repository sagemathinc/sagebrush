/- zgcd: Hex has no gcd over Z (no modular or heuristic gcd). The gcd is
built from what exists: the content gcd times the primitive part of the
pseudo-remainder gcd of the primitive parts (`DensePoly.pseudoGcd`, a plain
pseudo-remainder sequence, hex-poly HexPoly/PseudoGcd.lean:L74;
`ZPoly.content`, `ZPoly.primitivePart`, hex-poly-z IntegerPolynomial.lean:L70,
L75). The content's scalar factor is applied when printing. -/
import BenchCommon
import HexPolyZ
open Lean Hex Bench

def zgcd (x : ZPoly × ZPoly) : ZPoly :=
  ZPoly.primitivePart (DensePoly.pseudoGcd (ZPoly.primitivePart x.1) (ZPoly.primitivePart x.2))

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let f : ZPoly := DensePoly.ofCoeffs (← ints (← field inp "f"))
  let g : ZPoly := DensePoly.ofCoeffs (← ints (← field inp "g"))
  let c : Int := (Int.gcd (ZPoly.content f) (ZPoly.content g) : Nat)
  let (times, r) ← bench (pure (f, g)) zgcd
  finish a times (r.map fun p => (Except.ok p : Except String ZPoly)) fun p => intsJson (p.coeffs.map (· * c))
