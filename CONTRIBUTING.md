# Contributing to Sagebrush

Sagebrush is MIT OR Apache-2.0 (see [NOTICE.md](NOTICE.md)). Keeping it that
way is the point of the project.

The most useful contributions are often not code: a notebook or program you
want to run that doesn't work yet, or a precise description (a prompt) of
what you would like Sagebrush to do. Open an issue with it.

## Clean room

Do not read, translate or copy the source code of GPL (or other copyleft or
closed) systems such as PARI, Sage, FLINT, NTL or Magma when writing code for
Sagebrush. Using them from the outside is fine and encouraged: as oracles in
tests, as benchmarks, and their documentation and published papers.

Implement from the literature (papers, books) or from code under a permissive
license (keeping its notice in [NOTICE.md](NOTICE.md)), or with the copyright
owner's written permission (record it, as in
[engine/ap/PROVENANCE.md](engine/ap/PROVENANCE.md)). Say in a comment where
an algorithm comes from.

## License of contributions

Unless you explicitly state otherwise, any contribution intentionally
submitted for inclusion in Sagebrush, as defined in the Apache-2.0 license,
is dual licensed as MIT OR Apache-2.0, without any additional terms or
conditions. This doesn't apply to `web/cloud/`: changes to it are accepted only from SageMath, Inc.
A pull request from anyone else that changes a file in `web/cloud/` can't be merged.
Copyright in Sagebrush as a whole is held by SageMath, Inc.;
contributors keep the copyright in their contributions.

## How a pull request is merged

There is no merge queue and nothing to enqueue. Every 20 minutes a batch merger
merges each pull request that is ready:

- its own CI is green at its exact head;
- the reviews its tier needs are CLEAR at that head, with no HOLD open
  (documentation, tests and data only: CI alone; most code: one Codex review;
  security, sync, infrastructure and data-handling code: SEC, TESTS and Codex);
- it merges cleanly with master.

Authors don't merge their own pull requests. A HOLD that needs a ruling goes to
the coordinator, who merges after ruling. To catch up with master, merge master
into the branch (a merge commit, not a rebase): a clean master merge keeps the
reviews, while a rebase or hand edits start them over. Master's CI runs after
each batch; a batch that breaks it is fixed forward or the culprit is reverted.

## Tests

Results are checked against independent systems wherever possible: Sage and
Magma output byte for byte, PARI for class groups, NumPy for numpy. See the
"Tests" section of the [README](README.md).
