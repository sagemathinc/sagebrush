// The verbs of what goes into agents' messages by itself (memory/added.ts): the person's page only, over a paired device's
// channel. No agent's tool does any of this.
//   memory.messages.get {}                      -> {notes, folder, broken?, trouble?, pages?, left?}
//   memory.messages.look {folder}               -> {folder: {path, ino, born}, text, pages, left}   (a folder as it would be given)
//   memory.messages.set {notes?, folder?}       -> as get   (folder: as `look` gave it, so that it's the one the person
//                                                  was shown; null: none)
// Notification to every paired client: memory.messages (as get), when any of it changed.
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { ERR } from "../protocol.ts";
import type { Added } from "../memory/added.ts";
import type { Named } from "../memory/pages.ts";
import { type CallContext, CLIENT_KINDS, obj, str, VerbError, type VerbTable } from "../verbs.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const device = (ctx: CallContext | undefined) => { const p = ctx?.peer, c = ctx?.conn; if (!p || !c?.paired || !c.key || c.key !== p.id || !(CLIENT_KINDS as readonly unknown[]).includes(p.kind)) throw new VerbError(ERR.NOT_ALLOWED, "only the person does that, on a page of theirs"); };
const only = (o: Record<string, unknown>, ks: string[]) => { for (const k of Object.keys(o)) if (!ks.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); return o; };
const pathOf = (o: Record<string, unknown>, home: string) => {
  const s = str(o, "folder", { max: 1000 }).trim(), p = /^~\//.test(s) ? join(home, s.slice(2)) : s;
  if (!isAbsolute(p) || /\p{Cc}/u.test(p)) refused("folder: a path from the home folder (~/pages), or a whole one");
  return p;
};
const namedOf = (x: unknown): Named | null => {
  if (x === null) return null;
  const f = only(obj(x), ["path", "ino", "born"]);
  return { path: str(f, "path", { max: 1000 }), ino: str(f, "ino", { max: 40 }), born: str(f, "born", { max: 40 }) };
};

export function registerAddedVerbs(t: VerbTable, a: Added, home = homedir()) {
  t.register({ name: "memory.messages.get", params: () => ({}), handler: (_, ctx) => { device(ctx); return a.settings(); } });
  t.register({
    name: "memory.messages.look",
    params: (raw) => ({ folder: pathOf(only(obj(raw), ["folder"]), home) }),
    handler: async (p, ctx) => { device(ctx); const r = await a.preview(p.folder); if (r.ok === false) return refused(r.why); const { ok: _, ...rest } = r; return rest; },
  });
  t.register({
    name: "memory.messages.set",
    params: (raw) => {
      const o = only(obj(raw), ["notes", "folder"]);
      if (o.notes !== undefined && typeof o.notes !== "boolean") refused("notes: true or false");
      if (o.notes === undefined && o.folder === undefined) refused("notes or folder");
      return { ...(o.notes === undefined ? {} : { notes: o.notes as boolean }), ...(o.folder === undefined ? {} : { folder: namedOf(o.folder) }) };
    },
    handler: async (p, ctx) => { device(ctx); const r = await a.set(p); if (r.ok === false) return refused(r.why); return a.settings(); },
  });
}
