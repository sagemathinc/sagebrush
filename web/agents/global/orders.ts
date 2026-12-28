// The order the person gave the agents of a project or of a host in their list, in this page's copy (host/src/global/records.ts,
// kind order): one record for each, all its ids. Of two made at once the same one counts in every browser, and an agent that
// it doesn't have isn't lost: it stands at the top, as a new one does (page/agent-order.ts).
import type { Made } from "../../../host/src/global/marks";
import { isSigned, latestOf } from "../../../host/src/global/records";
import type { Copy } from "./copy";

/** `was`: the order it had, while it goes by the latest activity (no `ids`) */
type Order = { ids: string[]; was?: string[] } & Made;
export function openOrders(copy: Copy) {
  const now = (of: string) => latestOf(copy.of(of).filter((k) => k.rec.kind === "order" && k.person && isSigned(k.rec.by)))?.rec.data as Order | undefined;
  return {
    /** All there are, by the project's or the host's id. */
    all(): Map<string, Order> {
      const out = new Map<string, Order>();
      for (const of of new Set([...copy.all()].filter((k) => k.rec.kind === "order").map((k) => k.rec.of))) { const d = now(of); if (d) out.set(of.slice(3), { ids: d.ids, was: Array.isArray(d.was) ? d.was.filter((x) => typeof x === "string") : undefined }); }
      return out;
    },
    /** null once it's kept, or why not. (What a later version of the page keeps in it stays.) No ids: by the latest activity, and `last` is the order it had. */
    set: (id: string, ids: string[], last: string[] = []): Promise<string | null> => copy.turn(async () => {
      const of = `or-${id}`, { was, last: _l, again: _g, times: _n, added, ...d } = now(of) ?? { ids: [] }, next = !ids.length && last.length ? last : undefined;
      if (JSON.stringify([d.ids, was ?? []]) === JSON.stringify([ids, next ?? []])) return null;
      try { await copy.make("order", of, { ...d, added: added && copy.theirs(added) ? added : copy.key, ids, ...(next ? { was: next } : {}) }, "person"); return null; } catch (e) { return String((e as Error)?.message ?? e); }
    }),
  };
}
