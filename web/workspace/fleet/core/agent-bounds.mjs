// The host's agent bound, in core so the services and the host share one value. It is what one signed grant can
// actually carry, so no stated bound is unreachable (Z02): a fleet scales past it with hosts (4,096 agents take 31
// hosts at the bound, or 50 at 81-82), and a grant paged past SIGNED_MAX, for one host with more, is a tracked
// follow-up. lib/fleet/host/host-bounds.mjs re-exports it for the host's modules, beside the registry's own bound.

import { SIGNED_MAX } from "./canonical.mjs";

// How many agents a signed host-grant can list is decided by its bytes (SIGNED_MAX). The two sizes below are the
// smallest a verifiable grant can have: its signed envelope with "agents": [], and one grant_agent entry, each with
// every key of its closed objects present and every value at its shortest (the host config's minimums included).
// test/fleet-agent-bounds.test.mjs builds both from schema/fleet/*.schema.json and pins them, and seals and verifies
// a grant of exactly GRANT_AGENTS_MAX such entries (one more is past SIGNED_MAX).

/** A signed host-grant with no agents, at its shortest. */
export const GRANT_SIGNED_EMPTY_MIN_BYTES = 577;
/** One grant_agent entry, at its shortest. */
export const GRANT_AGENT_MIN_BYTES = 480;

/** The most agents a signed host-grant can list: n entries and n - 1 commas in the empty grant's "[]", within
 * SIGNED_MAX. Also the bound on an acknowledgement's `restarted` (a subset of the grant's agents). */
export const GRANT_AGENTS_MAX = Math.floor((SIGNED_MAX - GRANT_SIGNED_EMPTY_MIN_BYTES + 1) / (GRANT_AGENT_MIN_BYTES + 1));

/** The most agents one host can be granted: what one grant carries. */
export const HOST_MAX_AGENTS = GRANT_AGENTS_MAX;
