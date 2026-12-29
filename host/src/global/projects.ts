// The person's projects (docs/global.md, Projects): a tag with an id that never changes, and a name that does. The name is in
// a record of kind "project", signed by a browser of the person's; the id is what chats, notes and threads have, as any tag
// (`group:<id>`), so who sees and writes to what is decided by nothing new. The same in a host and in the page.
import type { ToolTable } from "../tools/table.ts";
import { HANDLE_RE } from "../memory/read.ts";
import { asFirst, beforeThem, inOrder, isSigned, type Kept, PROJECT_ID, tips } from "./records.ts";

/** What a project's record says. Fields that another version knows are kept as they are, in the next version too. */
export type ProjectData = { name: string; /** taken out of the lists: it has no chats */ gone?: boolean; coordinator?: Coordinator | null; [later: string]: unknown };
/** The agent that coordinates it (coordinator.ts): its host, its chat there, and what other agents call it. null: there was
 *  one, and the person took it away. */
export type Coordinator = { host: string; chat: string; name: string };
export type Project = { id: string; name: string; gone?: true; coordinator?: Coordinator | null };

/** A new one's id, of 10 random bytes. */
export const projectId = (random: Uint8Array): string => `pj-${[...random.slice(0, 10).reduce((n, b) => (n << 8n) | BigInt(b), 0n).toString(32).padStart(16, "0")].map((c) => "abcdefghijklmnopqrstuvwxyz234567"[parseInt(c, 32)]).join("")}`;
/** The project a chat is in: the first among its tags. */
export const homeOf = (tags: readonly string[] | undefined): string | undefined => tags?.find((t) => PROJECT_ID.test(t));

/** What counts, of the records about one id: the last version of the person's that no other of theirs comes after. Where two
 *  were made at once, each of its fields is as it was last changed: renamed in one browser and given a coordinator in
 *  another, it has both, and the next version is made of that. */
export function projectNow(l: Kept[]): ProjectData | undefined {
  const all = asFirst(l.filter((k) => k.rec.kind === "project" && k.person && isSigned(k.rec.by))), last = tips(all);
  if (last.length < 2) return last[0]?.rec.data as ProjectData | undefined;
  const of = (k: Kept, f: string) => (k.rec.data as ProjectData)[f], out: Record<string, unknown> = {};
  for (const f of new Set(all.flatMap((k) => Object.keys(k.rec.data)))) {
    // (those that said something else of it than what counted before them)
    const said: Kept[] = [];
    for (const k of inOrder(all)) {
      const before = beforeThem([k], all), was = tips(said.filter((x) => before.has(x.id)), all).at(-1);
      if (JSON.stringify(of(k, f)) !== JSON.stringify(was && of(was, f))) said.push(k);
    }
    const now = tips(said, all).at(-1);
    if (now && of(now, f) !== undefined) out[f] = of(now, f);
  }
  return out as ProjectData;
}
/** One as it should be, or none: a record whose field is something else still names its project. */
function coordinatorIn(d: ProjectData): { coordinator?: Coordinator | null } {
  const c = d.coordinator as Record<string, unknown> | null | undefined, is = (x: unknown, re: RegExp): x is string => typeof x === "string" && re.test(x);
  if (c === undefined) return {};
  return { coordinator: c && typeof c === "object" && is(c.host, /^[a-z2-7]{26}$/) && is(c.chat, /^[a-z2-7]{16}$/) && is(c.name, HANDLE_RE) ? { host: c.host, chat: c.chat, name: c.name } : null };
}
/** The person's projects, by id. What isn't known for the person's here names nothing. */
export function projectsOf(records: Iterable<Kept>): Map<string, Project> {
  const by = new Map<string, Kept[]>(), out = new Map<string, Project>();
  for (const k of records) if (k.rec.kind === "project") { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  for (const [id, l] of by) { const d = projectNow(l); if (d) out.set(id, { id, name: d.name, ...(d.gone ? { gone: true as const } : {}), ...coordinatorIn(d) }); }
  return out;
}
/** The agent that coordinates one: nobody does a project that was removed. */
export function coordinatorOf(all: ReadonlyMap<string, Project> | undefined, id: string): Coordinator | undefined { const p = all?.get(id); return p && !p.gone ? p.coordinator ?? undefined : undefined; }
/** A name as it may be: one line, with nothing in it that can't be seen; "" if nothing is left. */
export const projectName = (s: unknown): string => (typeof s === "string" ? s.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).replace(/[\ud800-\udbff]$/, "").trim() : "");
export const NAME_MAX = 60;
/** Two names that are the same to a person. */
export const sameName = (a: string, b: string) => a.normalize("NFKC").toLowerCase() === b.normalize("NFKC").toLowerCase();

/** A name as an agent writes it: as it was told (`called`, in quotes, with those in the name escaped), or as it reads. */
function unquoted(s: string): string {
  try { const x = JSON.parse(s); if (typeof x === "string") return x; } catch {}
  return s.replace(/^"(.*)"$/s, "$1");
}
/** For what agents read and write: ids as names, and names as ids. `names`: the projects there are; `tags`: a chat's. */
export function openNaming(o: { names: () => ReadonlyMap<string, Project>; tags: (chat: string) => readonly string[]; /** those a chat coordinates */ leads?: (chat: string) => readonly string[]; /** what's said of a name (the host's secrets masked) */ said?: (s: string) => string }) {
  const called = (id: string, names = o.names()) => { const n = names.get(id)?.name; return n === undefined ? undefined : JSON.stringify(o.said ? o.said(n) : n); };
  /** A scope or a tag as an agent is told it: a project by its name. (One without a name here stays its id.) Only what this
   *  host itself says of a note, a thread or an agent goes through this, never text that somebody wrote. */
  function told(x: string): string { const id = x.replace(/^group:/, ""), n = PROJECT_ID.test(id) ? called(id) : undefined; return n ? `project ${n}` : x; }
  /** The scope an agent means: "project" is its own chat's (of several, the one it coordinates), "project:<name>" one of the chat's by its name. */
  function scope(chat: string, x: unknown): { scope: unknown } | { why: string } {
    if (typeof x !== "string") return { scope: x };
    const m = /^project(?::\s*(.*))?$/su.exec(x.trim());
    if (!m) return { scope: x };
    const its = o.tags(chat).filter((t) => PROJECT_ID.test(t)), want = m[1] && unquoted(m[1].trim());
    if (!its.length) return { why: "you're in no project: the person puts a chat in one" };
    if (!want) {
      const led = its.length > 1 ? (o.leads?.(chat) ?? []).filter((t) => its.includes(t)) : [];
      return led.length > 1 ? { why: `you coordinate more than one project, so say which: ${led.map((t) => `project:${called(t) ?? t}`).join(", ")}` } : { scope: `group:${led[0] ?? its[0]}` };
    }
    if (PROJECT_ID.test(want) && its.includes(want)) return { scope: `group:${want}` };
    const l = its.filter((t) => { const n = o.names().get(t)?.name; return n !== undefined && sameName(n, want); });
    if (l.length === 1) return { scope: `group:${l[0]}` };
    return { why: l.length ? `two of your projects have that name: ${l.map((t) => `project:${t}`).join(", ")}` : `you're in no project ${JSON.stringify(want.slice(0, NAME_MAX))}; yours: ${its.map((t) => called(t) ?? t).join(", ")}` };
  }
  return { told, scope, called };
}
export type Naming = ReturnType<typeof openNaming>;
type Registers = Pick<ToolTable, "register">;
/** The tools registered through this read a project's name in what they're given. */
export const inProjects = (t: Registers, n: Naming): Registers => ({
  register: (s) => t.register({
    ...s,
    handler: async (chat, a) => {
      const args = { ...a };
      if (args.scope !== undefined) { const r = n.scope(chat, args.scope); if ("why" in r) return { text: `${s.name}: ${r.why}.`, isError: true }; args.scope = r.scope; }
      if (Array.isArray(args.authority)) {
        const l: unknown[] = [];
        for (const x of args.authority) { const r = n.scope(chat, x); if ("why" in r) return { text: `${s.name}: ${r.why}.`, isError: true }; l.push(typeof r.scope === "string" ? r.scope.replace(/^group:(?=pj-)/, "") : r.scope); }
        args.authority = l;
      }
      return s.handler(chat, args);
    },
  }),
});
