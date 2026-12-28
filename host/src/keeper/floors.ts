// Which keepers and agents' programs this release lets go on, when a host of it takes up what one before it left running.
//   now       one below it is ended at once, its turn is cut off and goes on in a program started anew; the chat says why
//   replace   one below it finishes its turn, and is ended then
// Raised in the pull request that repairs the fault, by whoever repairs it: host/keeper/README.md, "At a release".
import type { Floors } from "./side.ts";

/** The keeper's own version, the same as VERSION in host/keeper/src/step.rs (test-keepers.mjs looks). */
export const KEEPER_VERSION = 1;
export const FLOORS: Floors = { keeper: { replace: 0, now: 0 }, programs: { /* claude: { now: "2.1.400" } */ } };

export const REPAIRED = "This host was updated to repair a security fault, and this agent's program had to be ended and started again for it. The reply was cut off here, and goes on below.";
