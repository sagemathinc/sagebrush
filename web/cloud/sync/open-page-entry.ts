// (test-my-files-open.mjs's /sagebrush-cloud.js: what fetches a file as it is opened is the site's own, bring-from.ts; the
//  volume behind it is the test's server. And the workspace, for the test to list files with)
import type { Entry, Workspace as W } from "../../workspace/api.ts";
import { bringFrom, type Source } from "../../workspace/bring-from.ts";
export { Workspace } from "../../workspace/api.ts";

const repo = {
  loadIndex: async () => {},
  snapshot: async (id: string) => ({ id }),
  read: async (_: unknown, at: string) => {
    const r = await fetch("/in-cloud/" + at);
    if (!r.ok) throw new Error("the server answered " + r.status);
    return new Uint8Array(await r.arrayBuffer());
  },
};
const source = async () => ({ client: { head: async () => ({ index: [] }), read: null }, repo, index: null }) as unknown as Source;
export const bringFile = (ws: W, e: Entry, progress: (bytes: number) => void) => bringFrom(ws, e, source, progress);
