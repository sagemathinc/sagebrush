/- fpfactor: `Hex.Berlekamp.berlekampFactor` on a monic polynomial over
GF(p), p = 2147483629 < 2^31 (`ZMod64` needs p < 2^31; hex-berlekamp
HexBerlekamp/Factor.lean:L440). The factors are a list with repetition, monic
only up to a unit; check.py makes them monic and counts repeats. The modulus is
fixed at compile time, as `FpPoly p` carries it in its type; the program checks
that the input has the same p. -/
import BenchCommon
import HexBerlekamp
import HexPrimality
open Lean Hex Bench

instance : ZMod64.Bounds 2147483629 := ⟨by decide, by decide⟩
instance : ZMod64.PrimeModulus 2147483629 := ⟨by primality⟩

abbrev F := FpPoly 2147483629

def factorMonic (f : F) : Except String (List F) :=
  if h : f.leadingCoeff = 1 then .ok (Berlekamp.berlekampFactor f h).factors
  else .error "the input is not monic"

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let p ← toInt (← field inp "p")
  if p ≠ 2147483629 then
    notSupported a s!"this driver is compiled for p = 2147483629, not {p}"
    return
  let cs ← ints (← field inp "f")
  let f : F := DensePoly.ofCoeffs (cs.map fun c => ZMod64.ofNat 2147483629 c.toNat)
  let (times, r) ← bench (pure f) factorMonic
  finish a times r fun fs =>
    Json.mkObj [("factors", Json.arr (fs.toArray.map fun g =>
      Json.arr #[natsJson (g.coeffs.map (·.toNat)), Json.num ⟨1, 0⟩]))]
