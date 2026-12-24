// Something asked of one of the person's computers by a window of the Agents page: its connection opened first if it
// isn't, and what went wrong in the person's words.
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { HostLink } from "../page/host-live";

export type Computers = {
  /** this browser's computers, or null while it isn't known whose they are */
  hosts: () => HostRecord[] | null;
  link: (r: HostRecord) => HostLink;
  open: (r: HostRecord) => Promise<boolean>;
};
export type Answer<T = any> = { ok: T } | { no: string; /** it may have done it: no answer came */ unsure?: true; /** its host program is too old for it */ old?: true };
export const NO_METHOD = -32601;
export const asker = (o: Computers) => async function call<T = any>(host: string, method: string, params: unknown = {}, ms?: number): Promise<Answer<T>> {
  const r = o.hosts()?.find((x) => x.id === host), l = r && o.link(r);
  if (!r || !l) return { no: "That computer isn't paired with this browser any more." };
  if (!l.client && !(await o.open(r))) return { no: `${r.name} isn't connected${l.down ? ` (${l.down})` : ""}.` };
  if (!l.client) return { no: `${r.name} isn't connected.` };
  const a = await (ms === undefined ? l.client.call(method, params) : l.client.call(method, params, ms));
  if (a.error?.code === NO_METHOD) return { no: `${r.name} runs an older host program, which can't do this. Update it there.`, old: true };
  if (a.error) return { no: a.error.message };
  if (a.closed || a.timeout) return { no: `No answer from ${r.name}: it may have done it, or not.`, unsure: true };
  return { ok: a.result as T };
};
