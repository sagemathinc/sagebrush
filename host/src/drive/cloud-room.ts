// How much room there is in the cloud for one more folder of this computer, for disk_room (room.ts): the site is asked (POST room), by the
// grant of a copy that this computer has there already. Signed by this computer's key with a challenge of the site's (signed.ts). It only
// informs: whatever isn't a clear answer is "not known", no grant is dropped for it, and nothing is refused by it.
import { CHALLENGE_RE, type HostKey, keyed, roomLine } from "./signed.ts";

export type Copy = { volume: string; grant: string };
const MIN = 60_000, REPLY_MAX = 1 << 16;
/** `origin`: the site's address, which this computer holds itself. `copies`: those at rest, the best first, as a challenge uses up a copy's last one.
 *  At most once a minute, and one question at a time. Bytes, or null: not known now. It never throws */
export function cloudRoom(o: { origin: string; host: string; key: HostKey; copies: () => Copy[]; /** for the whole question */ ms?: number; now?: () => number }): () => Promise<number | null> {
  const now = o.now ?? Date.now;
  let last: { at: number; for: number; free: number | null } | null = null, asking: Promise<number | null> | null = null, wait = MIN;
  const post = async (c: Copy, signal: AbortSignal, proof: object = {}): Promise<{ status: number; body: Record<string, unknown> }> => {
    const r = await fetch(`${o.origin}/api/drive/v1/room`, { method: "POST", headers: { authorization: `Bearer ${keyed(c.grant)}`, "content-type": "application/json" }, body: JSON.stringify(proof), redirect: "error", signal });
    if (r.status === 429) { const s = Number(r.headers.get("retry-after")); if (s > 0) wait = Math.min(Math.max(wait, s * 1000), 60 * MIN); }
    const t = await r.text();
    let v: unknown = null; if (t.length <= REPLY_MAX) try { v = JSON.parse(t); } catch {}
    // (a sign-in page or a proxy in front of it says nothing)
    return { status: r.status, body: v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {} };
  };
  const ask = async (): Promise<number | null> => {
    const signal = AbortSignal.timeout(o.ms ?? 12_000);
    // (a copy that the site ended says nothing of the others)
    for (const c of o.copies().slice(0, 3)) {
      let a = await post(c, signal);
      for (let signed = 0; a.status === 401 && a.body.code === "sign" && typeof a.body.challenge === "string" && CHALLENGE_RE.test(a.body.challenge) && signed < 3; signed++)
        a = await post(c, signal, { pub: o.key.pub, challenge: a.body.challenge, sig: o.key.sign(roomLine({ site: o.origin, host: o.host, volume: c.volume, grant: c.grant }, a.body.challenge)) });
      if (a.status === 401 && a.body.error === "no such grant") continue;
      return a.status === 200 && Number.isSafeInteger(a.body.free) && (a.body.free as number) >= 0 ? (a.body.free as number) : null;
    }
    return null;
  };
  return () => {
    const t = now();
    if (last && t >= last.at && t - last.at < last.for) return Promise.resolve(last.free);
    return (asking ??= (async () => { wait = MIN; return ask(); })().catch(() => null).then((free) => { last = { at: now(), for: wait, free }; asking = null; return free; }));
  };
}
