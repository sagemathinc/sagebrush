// The person's projects in this page's copy (host/src/global/projects.ts has what one is): what a press of theirs makes,
// each a record signed by this browser.
import { type Coordinator, NAME_MAX, type Project, type ProjectData, projectId, projectName, projectNow, projectsOf, sameName } from "../../../host/src/global/projects";
import type { Copy } from "./copy";

type Done = { id: string } | { why: string };
export function openProjects(copy: Copy) {
  const all = () => projectsOf([...copy.rows()].filter((r) => r.rec.kind === "project").map((r) => copy.get(r.id)!));
  const taken = (name: string, but?: string) => [...all().values()].some((p) => !p.gone && p.id !== but && sameName(p.name, name));
  /** A name as it's typed, or why it can't be one. */
  function named(raw: string, but?: string): { name: string } | { why: string } {
    const name = projectName(raw);
    if (!name) return { why: "Give it a name." };
    return taken(name, but) ? { why: `There is a project called ${name} already.` } : { name };
  }
  const make = async (id: string, data: ProjectData): Promise<Done> => { try { await copy.make("project", id, data, "person"); return { id }; } catch (e) { return { why: String((e as Error)?.message ?? e) }; } };
  /** (what a later version of the page keeps in it stays) */
  const change = async (id: string, what: Partial<ProjectData>): Promise<Done> => {
    const was = projectNow(copy.of(id));
    return was ? make(id, { ...was, again: undefined, times: undefined, ...what }) : { why: "That project isn't in this browser." };
  };
  const next = (id: string, what: Partial<ProjectData>) => copy.turn(() => change(id, what));
  return {
    all,
    create: (raw: string): Promise<Done> => copy.turn(async () => { const n = named(raw); return "why" in n ? n : make(projectId(crypto.getRandomValues(new Uint8Array(10))), { name: n.name }); }),
    // (looked at in its turn: another may take the name meanwhile)
    rename: (id: string, raw: string): Promise<Done> => copy.turn(async () => { const n = named(raw, id); return "why" in n ? n : all().get(id)?.name === n.name ? { id } : change(id, { name: n.name, gone: undefined }); }),
    /** Out of the lists (its notes and threads stay where they are). */
    remove: (id: string) => next(id, { gone: true }),
    /** Which agent coordinates it (host/src/global/coordinator.ts); null: none. */
    coordinate: (id: string, coordinator: Coordinator | null) => next(id, { coordinator }),
  };
}
export { NAME_MAX, type Project };
