// Who removed this browser, as the account's verified key chain says it: whether that was a browser that had been one of the
// account's for a while. By that alone what was typed here for the account's computers goes at once (hostlink/sign-out.ts
// forgetRemoved); after any other removal it waits here, out of sight, for the account.

const DAY = 86_400_000;
/** …this long before the removal at least */
export const SETTLED_MS = 7 * DAY;
/** …and this long, where it, or one of those that let it in, came in by the recovery code: that step is over then */
export const RECOVERED_MS = 30 * DAY;

type Body = { op?: unknown; remove?: unknown; device?: { id?: unknown } };
type Entry = { body: Body; signer: { kind?: unknown; id?: unknown } };

/** Whether the entry at `at` removes `device` by its name, signed by a browser that was let in SETTLED_MS before it or more. That
 *  time counts from the later of two days: the server's for the entry that let it in (`times`), and when this browser first saw it
 *  in the chain (`seen`). `entries`: verified already (chain.mjs), `times` theirs by place. Anything not known is no. */
export function byOlder(o: { entries: readonly string[]; times: readonly (number | null)[]; at: number; device: string; seen: Readonly<Record<string, number>> | undefined; now?: number }): boolean {
  const day = (i: number) => { const t = o.times[i]; return Number.isSafeInteger(t) ? (t as number) : null; };
  const read = (i: number) => JSON.parse(o.entries[i]!) as Entry;
  try {
    const { body, signer } = read(o.at), said = day(o.at);
    if (body.op !== "remove" || body.remove !== o.device || signer.kind !== "device" || typeof signer.id !== "string" || said === null) return false;
    const then = Math.min(said, o.now ?? Date.now()), first = o.seen && Object.hasOwn(o.seen, signer.id) ? o.seen[signer.id] : undefined;
    if (!Number.isSafeInteger(first) || then - first! < SETTLED_MS) return false;
    // (back from the signer through those that let each other in, to the browser that began the chain or came in by the code)
    for (let i = o.at - 1, id: unknown = signer.id, nearest = true; i >= 0; i--) {
      const x = read(i);
      if (x.body.device?.id !== id) continue;
      const t = day(i);
      if (t === null || (nearest && then - t < SETTLED_MS)) return false;
      nearest = false;
      if (x.body.op === "genesis") return true;
      if (x.body.op !== "add") return then - t >= RECOVERED_MS;
      if (x.signer.kind !== "device") return false;
      id = x.signer.id;
    }
  } catch {}
  return false;
}
