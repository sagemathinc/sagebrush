// The order the person gave the agents of a project or of a host in their list, in this page's copy (host/src/global/records.ts,
// kind order): one record for each, all its ids. Of two made at once the same one counts in every browser, and an agent that
// it doesn't have isn't lost: it stands at the top, as a new one does (page/agent-order.ts).
import { isSigned, topOf } from "../../../host/src/global/records";
import type { Copy } from "./copy";

export function openOrders(copy: Copy) {
  const now = (of: string) => topOf(copy.of(of).filter((k) => k.rec.kind === "order" && k.person && isSigned(k.rec.by)))?.rec.data as { ids: string[] } | undefined;
  return {
    /** All there are, by the project's or the host's id. */
    all(): Map<string, string[]> {
      const out = new Map<string, string[]>();
      for (const of of new Set([...copy.all()].filter((k) => k.rec.kind === "order").map((k) => k.rec.of))) { const d = now(of); if (d) out.set(of.slice(3), d.ids); }
      return out;
    },
    /** null once it's kept, or why not. (What a later version of the page keeps in it stays.) No ids: by the latest activity. */
    set: (id: string, ids: string[]): Promise<string | null> => copy.turn(async () => {
      const of = `or-${id}`, was = now(of);
      if (JSON.stringify(was?.ids ?? []) === JSON.stringify(ids)) return null;
      try { await copy.make("order", of, { ...was, ids }, "person"); return null; } catch (e) { return String((e as Error)?.message ?? e); }
    }),
  };
}
