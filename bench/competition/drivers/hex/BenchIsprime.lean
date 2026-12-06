/- isprime: `Hex.Nat.isPrime`, which is a decision (`isPrime_iff`): above
6e6 a fuelled Pocklington / Brillhart-Lehmer-Selfridge certificate search,
falling back to trial division when the search runs out (hex-primality
HexPrimality/Search.lean:L1391). On a 300-digit prime the fallback would not
finish; the per-problem time limit then records a timeout. -/
import BenchCommon
import HexPrimality
open Lean Hex Bench

def main (args : List String) : IO Unit := do
  let a ← getArgs args
  let inp ← readInput a
  let n ← toInt (← field inp "n")
  let (times, r) ← bench (pure n.toNat) Hex.Nat.isPrime
  finish a times (r.map fun b => (Except.ok b : Except String Bool)) fun b => Json.bool b
