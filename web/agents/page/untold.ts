// Whether the person may have computers that this browser hasn't been told of: a list with none in it says so, not that there
// are none. page/host-follow.ts knows it and says it here; this imports nothing, so any part of the page can ask.
/** What a browser says that has no computer, while another one of the person's hasn't said whether it has any. */
export const UNTOLD = "Open Sagebrush once in the browser where you added your computers: they come from there.";
let is = () => false;
/** What to say of it; "": nothing. */
export const untold = (): string => (is() ? UNTOLD : "");
/** Told as that changes. */
export const onUntold = new Set<() => void>();
/** `f` says whether it's so; what comes back is to be called whenever it may have changed. */
export function untoldBy(f: () => boolean): () => void { is = f; let was = ""; return () => { if (was !== (was = untold())) for (const g of [...onUntold]) try { g(); } catch {} }; }
