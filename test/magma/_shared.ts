// What a file of Magma test rows under test/magma/ needs, so that it stands
// alone: test/magma.test.ts loads every file here (not starting with "_"), in
// sorted order, into its own run, and scripts/test-name-shard.mjs shards
// them with its rows.  New Magma rows go in a file of their area here, never
// appended to test/magma.test.ts, so that two PRs adding rows don't edit the
// same lines.
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

export { test, assert };
export { magmaToPython, MagmaSyntaxError } from "../../src/magma";

// a wall-clock limit or a child process's timeout, scaled by
// SAGEBRUSH_TIME_SCALE as in test/magma.test.ts
export const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

// the built command line (dist/src/cli.js)
export const CLI = join(__dirname, "..", "..", "src", "cli.js");
