/-
What every Hex problem executable shares: the command line, reading the
input JSON at run time (so nothing is precomputed at compile time), the
timing rule and writing the answer in the format of ../../README.md.

    .lake/build/bin/<family> INPUTS_DIR OUT_JSON ID

Timing: `IO.monoNanosNow` around the call alone, forced with `IO.lazyPure`;
the minimum of 3 runs, 1 when the first takes over 10 s, none after the runs
add up to 300 s; a first run over 300 s is a timeout. The environment
variable BENCH_CAP (whole seconds) replaces the 300 s.

Untested until the VM run: written against the Hex sources at the pinned
commits without compiling.
-/
import Lean.Data.Json
open Lean

namespace Bench

def capNs : Nat := 300 * 1000000000
/-- The cap: BENCH_CAP seconds when it is set to a natural number, else `capNs`. -/
def capFromEnv : IO Nat := do
  match (← IO.getEnv "BENCH_CAP").bind String.toNat? with
  | some s => pure (s * 1000000000)
  | none => pure capNs

def slowNs : Nat := 10 * 1000000000
def version : String := "hex 7750a15d0c07 (split repos at tag v0.12.0)"

structure Args where
  indir : String
  out : String
  id : String

def getArgs (args : List String) : IO Args :=
  match args with
  | [a, b, c] => pure ⟨a, b, c⟩
  | _ => throw <| IO.userError "usage: EXE INPUTS_DIR OUT_JSON ID"

def ofExcept {α : Type} (e : Except String α) : IO α :=
  match e with
  | .ok v => pure v
  | .error m => throw <| IO.userError m

def readInput (a : Args) : IO Json := do
  let s ← IO.FS.readFile s!"{a.indir}/{a.id}.json"
  ofExcept (Json.parse s)

def field (j : Json) (k : String) : IO Json := ofExcept (j.getObjVal? k)

def toInt (j : Json) : IO Int := do
  let s ← ofExcept j.getStr?
  match s.toInt? with
  | some n => pure n
  | none => throw <| IO.userError s!"not an integer: {s}"

def ints (j : Json) : IO (Array Int) := do
  let a ← ofExcept j.getArr?
  a.mapM toInt

def intRows (j : Json) : IO (Array (Array Int)) := do
  let a ← ofExcept j.getArr?
  a.mapM ints

/-- Seconds as an exact JSON number: `ns * 10^-9`. -/
def secs (ns : Nat) : Json := Json.num ⟨(ns : Int), 9⟩

def intsJson (a : Array Int) : Json := Json.arr (a.map fun c => Json.str (toString c))

def natsJson (a : Array Nat) : Json := Json.arr (a.map fun c => Json.str (toString c))

/-- Runs `run (← setup)` as the timing rule says; the run times in
nanoseconds and the last answer (`none` after a run over the cap). -/
def bench {α β : Type} (setup : IO α) (run : α → β) : IO (Array Nat × Option β) := do
  let cap ← capFromEnv
  let mut times : Array Nat := #[]
  let mut total : Nat := 0
  let mut last : Option β := none
  repeat
    let x ← setup
    let t0 ← IO.monoNanosNow
    let r ← IO.lazyPure fun _ => run x
    let t1 ← IO.monoNanosNow
    let dt := t1 - t0
    times := times.push dt
    total := total + dt
    if dt > cap then
      return (times, none)
    last := some r
    if times.size ≥ 3 ∨ times[0]! > slowNs ∨ total > cap then
      break
  return (times, last)

def write (a : Args) (r : Json) : IO Unit := do
  let doc := Json.mkObj [("system", Json.str "hex"), ("version", Json.str version),
    ("results", Json.mkObj [(a.id, r)])]
  IO.FS.writeFile a.out doc.compress

/-- Writes the answer: `none` is a timeout, `some (.error m)` not supported. -/
def finish {β : Type} (a : Args) (times : Array Nat) (r : Option (Except String β)) (canon : β → Json) :
    IO Unit := do
  let ts := Json.arr (times.map secs)
  let best := times.foldl min (times[0]!)
  match r with
  | none => write a (Json.mkObj [("status", Json.str "timeout"), ("times", ts),
      ("error", Json.str "one run took over the cap (BENCH_CAP, default 300 s)")])
  | some (.error m) => write a (Json.mkObj [("status", Json.str "not supported"), ("times", ts),
      ("error", Json.str m)])
  | some (.ok v) => write a (Json.mkObj [("status", Json.str "ok"), ("time", secs best), ("times", ts),
      ("output", canon v)])

def notSupported (a : Args) (why : String) : IO Unit :=
  write a (Json.mkObj [("status", Json.str "not supported"), ("error", Json.str why)])

end Bench
