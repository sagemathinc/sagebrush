/- zfactor.a/b/c: `Hex.ZPoly.factorize` (content and square-free parts,
Berlekamp mod a small prime, Hensel lifting, then subset or lattice (LLL)
recombination; hex-berlekamp-zassenhaus Factorization.lean:L1321). The
factors are primitive with positive leading coefficients; `scalar` is the
sign times the content (FactorizationData.lean:L284). -/
import BenchCommon
import HexBerlekampZassenhaus
open Lean Hex Bench

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let f : ZPoly := DensePoly.ofCoeffs (← ints (← field inp "f"))
  let (times, r) ← bench (pure f) ZPoly.factorize
  finish a times (r.map fun F => (Except.ok F : Except String Factorization)) fun F =>
    Json.mkObj [("content", Json.str (toString F.scalar)),
      ("factors", Json.arr (F.factors.map fun (g, e) => Json.arr #[intsJson g.coeffs, Json.num ⟨(e : Int), 0⟩]))]
