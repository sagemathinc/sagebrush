<!-- description: Machine-checked Lean proofs about Sagebrush's shipped Rust engine: exact contracts for overflow-sensitive helpers, over all inputs, proved on Lean extracted from the unchanged Rust, independently rebuilt, with the trust boundary stated. -->
<!-- disclosure: Written by Claude Opus 5.5, an AI model made by Anthropic, from the proof packets, their statements and source records, and the commit history of the Sagebrush project, led by William Stein (SageMath, Inc.). -->
# Proofs in Lean

Sagebrush's math engines are written in Rust, and some of that Rust now
comes with machine-checked proofs. The proofs are in Lean 4, about the
actual shipped functions, and they are public: every packet's statements,
generated code, proofs and source record are in
[formal/lean](https://github.com/sagemathinc/sagebrush/tree/master/formal/lean)
in the repository, with instructions to check them yourself.

They cover small helpers that larger algorithms rely on: how many
products can be added before a 128-bit accumulator could overflow, which
rows an LU row swap exchanges, how much workspace a solver needs, which
byte ranges the WebAssembly boundary accepts, the remainder a
reciprocal-based reduction returns, a row update in sparse elimination,
borrowing two matrix rows at once, and the length of a multiplication
transform table. Each is stated exactly, for every
input in a stated domain, overflow cases included.

1. [What the Lean proofs prove](01-what-is-proved.md): the helpers and
   their exact contracts; how a proof about Rust is made (Charon and
   Aeneas extract the unchanged code to Lean); how each packet is
   independently rebuilt and its axioms audited; and, as plainly, what
   is not proved.
