// The list of the notebooks kept off sync (sync-kept.ts), alone: all that the workspace itself needs of it, so that what
// loads the workspace and no sync (the Terminal's chunk, web/shell/panel-size.mjs) doesn't carry the rest.
import { req } from "./db";

const KEPT = "firstVisit:kept";
/** The notebooks kept off sync, in a transaction with `meta`. */
export const keptIn = async (meta: IDBObjectStore): Promise<string[]> => ((await req(meta.get(KEPT))) as string[] | undefined) ?? [];
export const putKept = (meta: IDBObjectStore, refs: string[]) => { if (refs.length) meta.put(refs, KEPT); else meta.delete(KEPT); };
