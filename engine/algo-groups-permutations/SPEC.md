# groups.permutations: the larger questions about a permutation group

The group is given by generators, permutations of the points 0 .. n-1 as lists of images. The code is `engine/group`'s
(`src/ask.rs` lists the questions); this crate reads a call's numbers and hands them over, so that the code can be in a module of
its own and not in the engine that every page loads. The native engine (`engine/web`, not in WebAssembly) calls the same `ask`.

## What is computed

| question | answer |
|---|---|
| `classes` | a representative and the size of each conjugacy class; `natural`: in the order of a symmetric or alternating group's cycle types |
| `class_index`, `class_members` | the class of an element, the elements of its class |
| `characters` | the irreducible characters, as multiplicities of eigenvalues on cyclic subgroups that cover the classes |
| `centralizer`, `normalizer` | generators of the centralizer or normalizer of a subgroup |
| `sylow` | a Sylow subgroup for the prime `p` |
| `composition_series`, `chief_series`, `lower_central_series`, `upper_central_series` | subgroups from the largest down |
| `minimal_normal`, `solvable_radical` | all minimal normal subgroups; the largest solvable normal subgroup |

A subgroup is its generators and its order. Which representatives, generators and series come (where there is a choice) is this
code's choice, the same in every build and at every call: its random elements come from fixed seeds.

## How an answer can be checked by something simpler

- A Sylow subgroup, a series: orders from a stabilizer chain, normality and membership by sifting, each factor's order. The
  order of a composition factor and its simplicity are checked against the list of orders of simple groups in the tests.
- Centralizers, normalizers and classes: for a group of a few thousand elements, all elements are listed and the definition applied
  (`engine/group/tests`). The sizes of all classes add up to the group's order, which the code itself requires before it answers.
- Characters: the code checks orthogonality before it answers, and the degrees' squares add up to the group's order.

## Memory and Stop

`engine/group` reserves what it can foresee before it takes it, here by asking the module's host (`on_reserve`). What isn't foreseen is asked for where the module's heap comes to its bound
(`algohost::grows`), and the allocation is tried again: half as much again as the call had, and 32 MB. A refusal is the host's MemoryError. Stop is asked for about
once in a millisecond. Both end the call by a trap: the instance is given up.
