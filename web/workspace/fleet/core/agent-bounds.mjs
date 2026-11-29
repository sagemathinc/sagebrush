// The host's structural agent bound, in core so the services and the host share one value (William, Nov 28 2026:
// "hundreds of agents ... no tiny limits"). lib/fleet/host/host-bounds.mjs re-exports it for the host's modules.

/** The most agents one host can be granted (the grant's and the host records' bound). */
export const HOST_MAX_AGENTS = 4096;
