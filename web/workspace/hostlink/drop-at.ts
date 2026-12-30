// This browser, or all of the account's, taken off a host's list by its own word (device.remove), and how that went: a
// host may refuse one, which it says as an error in its answer, and then that one is still let in.

/** "done": none of them is let in there any more; "refused": the host keeps one or more; "away": it didn't answer; "unsure":
 *  they're off, and it still lets in a browser that never said whose it is, which may be one of them. */
export type Dropped = "done" | "refused" | "away" | "unsure";
type Answer = { result?: unknown; error?: { message: string }; closed?: { code?: number; reason?: string } | null };
type Listed = { key?: unknown; kind?: unknown; identity?: unknown; current?: unknown };

/** What a host answered, as the person reads it. `bad`: something is left for them to do; `run`: what to type on that computer. */
export type HostSaid = { text: string; bad?: true; run?: string };
/** …to see which browsers a host accepts, each with its code, and to end one's pairing. */
export const BROWSERS_RUN = "~/.sagebrush-host/bin/current browsers\n~/.sagebrush-host/bin/current browsers remove CODE";
/** …of a host that's forgotten in all their browsers. */
export const forgotSaid = (host: string, went: Dropped): HostSaid =>
  went === "done" ? { text: `Forgot ${host}: it answered that it no longer accepts your browsers.` }
  : went === "refused" ? { text: `Forgot ${host} in your browsers, but it refused to remove one or more of them, and still accepts those. On that computer, list them and remove each by its code:`, bad: true, run: BROWSERS_RUN }
  : went === "unsure" ? { text: `Forgot ${host} in your browsers. It still accepts a browser that never said whose it is. If that's one of yours, remove it on that computer:`, bad: true, run: BROWSERS_RUN }
  : { text: `Forgot ${host} in your browsers. It gave no answer, so remove them on the host too:`, bad: true, run: BROWSERS_RUN };

/** `identities`: which browsers, by their keys in the account; `removed`: those it removed, which go for good. `forget`:
 *  the host itself is forgotten, so the others may be let in again. */
export async function dropAt(call: (method: string, params: unknown) => Promise<Answer>, identities: string[], forget: boolean, removed: string[] = []): Promise<Dropped> {
  const l = (await call("device.list", {})).result as { devices?: Listed[]; left?: Listed[] } | undefined;
  if (!Array.isArray(l?.devices)) return "away";
  const its = [...l.devices, ...(Array.isArray(l.left) ? l.left : [])].filter((x) => typeof x?.key === "string" && (x.current === true ? identities.length > 0 : [...identities, ...removed].includes(x.identity as string)));
  let refused = false;
  // (this one last: its connection ends with it, perhaps before the answer is here)
  for (const x of its.sort((a, b) => Number(a.current === true) - Number(b.current === true))) {
    const r = await call("device.remove", { key: x.key, ...(forget && !removed.includes(x.identity as string) ? { forget } : {}) });
    if (r.error) refused = true;
    else if (r.result === undefined && !(x.current === true && r.closed?.code === 4403)) return "away";
  }
  // (one paired before browsers said who they are, and not opened since: it isn't removed, as it may be somebody else's)
  const unnamed = l.devices.some((x) => x?.current !== true && typeof x?.identity !== "string" && (x?.kind === "browser" || x?.kind === "app"));
  return refused ? "refused" : unnamed ? "unsure" : "done";
}
