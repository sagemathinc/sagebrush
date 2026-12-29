import { recordInto, SCHEMA } from "../../board/history";

/** A whiteboard's TimeTravel for an agent's change (workspace/agent-history.ts): `store` is the page's own, for that
 *  board; `mod`, the history's classes. */
export async function boardHistory(mod: any, store: any): Promise<{ keep(doc: any, meta: unknown): Promise<unknown>; close(): void }> {
  const h = new mod.PatchHistory(store, mod.createImmerDbCodec(SCHEMA));
  await h.init();
  return {
    // (the board as it is, over whatever the history has: its own, brought together from all tabs as it was opened)
    async keep(doc, meta) {
      await store.allowed?.();
      const env = recordInto(h, doc, { noVersions: true }, (_base, _head, local) => ({ records: local }), meta) as any;
      if (env === null) return null;
      const out = env?.time && !h.paused ? await store.appended(env.time) : null;
      if (!out?.kept && !out?.duplicate) throw new Error(String(out?.refused ?? "TimeTravel is paused for this whiteboard").slice(0, 200));
      return env.time;
    },
    close() { h.close(); },
  };
}
