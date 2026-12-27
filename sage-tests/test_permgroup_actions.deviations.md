# test_permgroup_actions: differences from Sage 10.10

Every line of test_permgroup_actions.out is Sage 10.10's output of this file.

One input is not in it. A repeated point in a set is no error under a trivial subgroup, stabilizer or intersection: `SymmetricGroup(3).subgroup([]).orbit((1,1), action='OnSets')` is `({1},)`. Sage 10.10 raises GAPError for the same group after `pickle.loads(pickle.dumps(G))`; Sagebrush's unpickled group answers as the original does.
