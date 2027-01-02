// How much there is to save in a folder, before anything is (drive.look), in the saving process (saver.ts): all of it is
// counted, also past what can be saved, so that it's known what to leave out.
import { realpathSync } from "node:fs";
import { under } from "../files/place.ts";
import { type Full, listOf, savedIn } from "./save.ts";
import { FILES_MAX, leaveOut, ruleOf, SKIP_MAX, walk, type Rules, type Walked } from "./walk.ts";

/** (stopped: the folders for which the last save of this one ended; state: the host's place for what's known of its copy) */
export type Look = { folder: string; rules: Rules; ms: number; stopped?: Full[]; state?: string };
/** What the page is told of a folder: when it's more than can be saved, how many can, the folders in it with too many right in
 *  them, and what to leave out so that the rest fits (at most five; none where that isn't enough, or the list has no room). */
export type Looked = Omit<Walked, "unknown" | "big" | "unknownIds" | "full" | "wide" | "made" | "plain"> & { most?: number; full?: Full[]; leave?: { rule: string; files: number }[] };

const LEAVE = 5;
export async function look(l: Look, o: { max?: number; list?: number; over?: number; /** whether files over FILE_MAX are saved here, and so counted */ large?: boolean } = {}): Promise<Looked> {
  const most = o.max ?? FILES_MAX, own = new Map<string, number>(), seen = new Set<string>(), inside = (p: string, d: string) => under(`/${p}`, `/${d}`);
  const saved = l.state ? savedIn(listOf(l.state)) : null;
  const { made: _m, plain: _p, unknown: _u, big: _b, unknownIds: _i, full, wide, ...told } = await walk(realpathSync(l.folder), l.rules, { max: o.max, list: o.list, over: o.over, ...(o.large ? { large: () => {} } : {}), ms: l.ms, ...(saved ? { was: saved.was } : {}), own: (d, n) => own.set(d, n), folder: (_a, rel) => { if (l.stopped?.some((f) => f.path === rel)) seen.add(rel); } }).finally(() => saved?.close());
  // (the last save ended for these, since what was saved of them would leave the copy: so would the next. One that isn't
  //  full by itself was with what's kept in the copy)
  const all = [...new Set([...(l.stopped ?? []).filter((f) => (f.files ? full.has(f.path) : seen.has(f.path))).map((f) => f.path), ...wide])], those = all.filter((d) => !all.some((x) => x !== d && inside(d, x)));
  if (told.stopped !== "files" && !those.length) return told;
  const room = Math.min(LEAVE, SKIP_MAX - l.rules.skip.length), of = (d: string) => [...own, ...full].reduce((n, [p, k]) => (inside(p, d) ? n + k : n), 0);
  const first = those.flatMap((d) => { const rule = ruleOf(d); return rule ? [{ rule, files: of(d) }] : []; });
  let leave: { rule: string; files: number }[] = [];
  if (first.length === those.length && first.length <= room) {
    const rest = new Map([...own].filter(([p]) => !those.some((d) => inside(p, d)))), over = [...rest.values()].reduce((a, b) => a + b, 0) > most, more = leaveOut(rest, most, room - first.length);
    if (more.length || !over) leave = [...first, ...more];
  }
  return { ...told, stopped: "files", most, ...(those.length ? { full: those.slice(0, 20).map((path) => ({ path, files: full.get(path) ?? 0 })) } : {}), leave };
}
