// Who is told of what on the page, where modules import each other in a circle: each list is here, in a module that imports
// nothing, so it is there before anything adds to it, whichever module is loaded first (test-agents-start-order.mjs). Each
// is given on by the module that tells (host-live.ts, global.ts, …), which imports this one first; what it means is said there.
import type { GlobalPart } from "../global/index";
import type { HostLink } from "./host-live";

/** host-live.ts */
export const onOurs = new Set<() => void>(), openings = new Set<(L: HostLink) => void>(), drops = new Set<(L: HostLink) => void>(), breaks = new Set<(L: HostLink, lived: number) => void>();
/** Told of each host's no to this browser; `takes`: it takes a word of who this browser is in the account (host-follow.ts). */
export const onRefused = new Set<(L: HostLink, takes: boolean) => void>();
/** What there is to say of that no (HostLink.no); nothing: the host's own words. */
export const sayRefused: { of?: (L: HostLink) => HostLink["no"]; /** whether that may be known soon */ soon?: (L: HostLink) => boolean } = {};
/** global.ts */
export const onProjects = new Set<(p: GlobalPart | null) => void>(), onMarks = new Set<() => void>(), onOrders = new Set<() => void>(), onShut = new Set<() => void>(), onBack = new Set<() => void>();
/** host-follow.ts */
export const followSubs = new Set<() => void>();
export const onAccountHosts = (f: () => void) => { followSubs.add(f); return () => void followSubs.delete(f); };
/** my-files.ts */
export const myFilesSubs = new Set<() => void>();
/** What one module gives another to call: linux-tab.ts, say.ts */
export const given = { goesOn: () => {}, reading: (_chat: string): boolean => false };
export const onFree = (f: () => void) => { given.goesOn = f; };
export const sayWhileReading = (f: (chat: string) => boolean) => { given.reading = f; };
