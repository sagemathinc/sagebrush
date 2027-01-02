// What a yes to a request for folders is a yes to, as text: the host sums it (away-asks.ts), and the page sums it itself from what it
// shows, so that nobody can say yes to what wasn't on the screen. No Node or Bun module: both use this file.
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
/** One text for one value: its keys sorted, at every depth; what isn't there isn't said. */
const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : isObj(x) ? Object.fromEntries(Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => [k, canon(x[k])])) : x);
export const canonText = (x: unknown) => JSON.stringify(canon(x));
/** Who asks, its words, and everything said of each folder; of a question to close folders (`one`) also the computer and the sums. The
 *  yes names this text's SHA-256, hex. */
export const askText = (r: { id: string; at: number; by: unknown; why: string; put?: unknown; back?: unknown; one?: true; computer?: string; host?: string; sum?: unknown; room?: unknown }) =>
  canonText({ v: 1, id: r.id, at: r.at, by: r.by, why: r.why, put: r.put, back: r.back, ...(r.one ? { one: true, computer: r.computer, host: r.host, sum: r.sum, room: r.room } : {}) });
