// My files in Claude's and Codex's Linux, at /cloud: the page's side of agent-frame-host.ts `cloud` (page/linux.ts gives it
// what it needs of the page). The operations are answered by om/linux-cloud.ts, one for as long as any turn is at work.
//
// That Linux is one machine for every chat here, and a program in it isn't one chat's: so an operation may do what every
// chat at work may (the least of them), and while both agents are at work nothing is written (a change is credited to the
// agent that made it, and which it was couldn't be told).
import type { AtWork, FileAnswer, FileOp } from "../../workspace/agent-frame-host";
import type { FileLocation } from "../../workspace/locations";
import { MY_FILES_AT } from "../../workspace/cloud-at";
import type { LinuxCloud } from "../om/linux-cloud";
import { least, type Level } from "./may-use";

export const CLOUD_SAYS = `The person's Sagebrush files are also in this Linux, at "${MY_FILES_AT}": browser:/x.csv is "${MY_FILES_AT}/x.csv" there (quote it: the name has a space). Programs here can read them, and write files there when this chat may change My files; what they write is saved as they close it, and kept. A notebook or a board is only read there (as .ipynb or .board.json): change it with write or edit. A file that was there before you isn't renamed or removed there. Do your scratch work, git clones and installs in your home folder, not there.`;

export type LinuxCloudDeps = {
  /** My files is on in this browser, and is the signed-in person's */
  on(): boolean;
  /** this browser's files */
  mine(): FileLocation | null;
  may(chat: string, loc: FileLocation, path: string): Level;
  /** what an agent is told when My files is off for its chat */
  how(): string;
  save(by: AtWork, path: string, bytes: Uint8Array, base: string | null): Promise<{ shown: string; ok: boolean; why?: string }>;
  make(...a: ConstructorParameters<typeof LinuxCloud>): Promise<LinuxCloud>;
  told(text: string): void;
};
export function linuxCloudSide(d: LinuxCloudDeps) {
  let who: AtWork[] = [], by: AtWork | null = null;
  let now: { cloud: Promise<LinuxCloud>; off: () => void } | null = null;
  // (a turn is being stopped: its programs may be ended in the middle of a file)
  let cutting = false;
  const key = (w: AtWork[]) => w.map((x) => `${x.chat} ${x.actor}`).sort().join("\n");
  const alone = (w: AtWork[]) => new Set(w.map((x) => x.actor)).size === 1;
  const may = (loc: FileLocation, path: string): Level => (!d.on() || !who.length ? "off" : who.map((w) => d.may(w.chat, loc, path)).reduce(least, alone(who) ? "write" : "read"));
  const open = () => {
    if (now) return now.cloud;
    const cloud = d.make({
      location: () => { const l = d.mine(); return l && may(l, "/") !== "off" ? l : null; },
      may, folder: null,
      closed: () => `My files is off for ${who.length > 1 ? "a chat at work here" : "this chat"}. ${d.how()}`,
      // (credited to the agent that wrote it, also when it is saved as another starts)
      save: (path, bytes, base) => (by ? d.save(by, path, bytes, base) : Promise.resolve({ shown: path, ok: false, why: "no agent is at work" })),
    }, d.told).then((c) => { if (cutting) c.stopping(true); return c; });
    const off = d.mine()?.onChange(() => void cloud.then((c) => c.fresh(), () => {})) ?? (() => {});
    const me = (now = { cloud, off });
    cloud.catch(() => { off(); if (now === me) now = null; });
    return cloud;
  };
  /** What was written so far, saved (before the page answers a tool: it reads those files). */
  const flush = async () => { const n = now; if (n) await n.cloud.then((c) => c.flush(), () => {}); };
  return {
    on: d.on, says: CLOUD_SAYS, flush,
    async op(f: FileOp, at: AtWork[]): Promise<FileAnswer> {
      // (who is at work changed: what was written before is saved as theirs first)
      if (key(at) !== key(who)) { if (who.length) await flush(); who = at; if (alone(at)) by = at[0]; }
      return (await open()).serve(f.op, f.args, f.body);
    },
    stopping() { cutting = true; void now?.cloud.then((c) => c.stopping(true), () => {}); },
    ended(cut: boolean, left: AtWork[], more: boolean) {
      cutting = more;
      if (left.length || more) return void now?.cloud.then((c) => c.stopping(more), () => {});
      const n = now;
      now = null;
      if (n) void n.cloud.then((c) => c.end(cut), () => {}).finally(n.off);
    },
  };
}
