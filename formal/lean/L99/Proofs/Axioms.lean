import Proofs.Workspace
#print axioms L99.workspace_words_ok
#print axioms L99.workspace_words_fits
#print axioms L99.workspace_words_overflow
#print axioms L99.workspace_words_some_iff
#print axioms L99.workspace_words_steps
#print axioms L99.workspace_words_zero
#print axioms L99.workspace_words_last_fit
#print axioms L99.workspace_words_first_mul_overflow
#print axioms L99.workspace_words_max
#print axioms L99.u64_max_val
#print axioms L99.u64_one_val
#print axioms L99.u64_two_val
#print axioms L99.workspace_words_eq
#print axioms L99.workspace_words_core

-- Include the private match-equation lemmas generated during elaboration.
open Lean Elab Command in
run_cmd do
  let env ← getEnv
  let mods := env.header.moduleNames
  for i in [0:mods.size] do
    if (`Proofs).isPrefixOf mods[i]! then
      for ci in env.header.moduleData[i]!.constants do
        if let .thmInfo _ := ci then
          if isPrivateName ci.name then
            let axs ← liftCoreM (Lean.collectAxioms ci.name)
            if axs.isEmpty then logInfo m!"'{ci.name}' does not depend on any axioms"
            else logInfo m!"'{ci.name}' depends on axioms: [{", ".intercalate (axs.toList.map toString)}]"
