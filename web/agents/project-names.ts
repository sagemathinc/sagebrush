// What the person's projects are called, as this page last knew (page/projects.ts writes it, from the page's copy of the
// global records): for the list as the page starts, and for the windows that are files of their own. A host's word is
// never in it.
import { copyHidden, PROJECTS_KEY } from "../workspace/hostlink/sign-out";

export type Named = { id: string; name: string; gone?: true; /** which chat coordinates it, on which host, and its name there; null: none any more */ coordinator?: { host: string; chat: string; name: string } | null };
let was: string | null = null, l: Named[] = [];
// If the cache is full the open page still has the list from its own copy. Release it when that copy closes.
let uncached: Named[] | null = null;
export function cacheProjectNames(names: Named[] | null) {
  uncached = null;
  if (!names) return;
  try {
    if (names.length) localStorage.setItem(PROJECTS_KEY, JSON.stringify(names));
    else localStorage.removeItem(PROJECTS_KEY);
  } catch { uncached = names; }
}
/** All of them, by name. (None while an account's notes and board are out of sight here, as nobody, or not certainly that
 *  one, is signed in: the names are kept with them.) */
export function projectNames(): Named[] {
  if (copyHidden()) return [];
  if (uncached) return uncached;
  let s: string | null = null;
  try { s = localStorage.getItem(PROJECTS_KEY); } catch {}
  if (s === was) return l;
  was = s;
  try { const v = JSON.parse(s ?? "[]"); l = Array.isArray(v) ? v.filter((x) => typeof x?.id === "string" && typeof x.name === "string") : []; } catch { l = []; }
  return l;
}
/** A tag as the person knows it: a project's name, or the word itself. */
export const calledTag = (tag: string): string => projectNames().find((p) => p.id === tag)?.name ?? tag;
/** A project's id, among a chat's tags (host/src/global/records.ts PROJECT_ID): the first is the project it's in. */
export const PROJECT_TAG = /^pj-[a-z2-7]{16}$/;
/** The project a chat is listed in here: the one it's in, if it has a name here. */
export function listedIn(tags: readonly string[] | undefined): string | undefined { const id = tags?.find((t) => PROJECT_TAG.test(t)); return id !== undefined && projectNames().some((p) => p.id === id) ? id : undefined; }
/** "group algebra", "project Sagebrush": what a scope for the agents of one tag is called; null: it's for all. */
export const calledScope = (scope: string): string | null => { if (!scope.startsWith("group:")) return null; const t = scope.slice(6), n = calledTag(t); return n === t ? `group ${t}` : `project ${n}`; };
