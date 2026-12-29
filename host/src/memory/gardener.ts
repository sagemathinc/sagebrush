// The gardener (P6, part 2): keeps memory tidy where that's reversible, through memory's change log (each of its
// rewrites one entry, undone exactly by the person; what an undo took back is never done again).
//   - a task note whose PR was merged or closed more than `graceMs` ago (its check, run by the one checker): archived;
//   - exact duplicates (the same kind, scope, description, text, name, recipient, PR, checks and triggers, all
//     current): the newer ones archived, the oldest kept. Never the person's confirmed note, a pinned one, or one not written by this host.
// At most `perRun` rewrites a run; the rest waits for the next one. It never deletes and never edits text.
import { type Checker, checkKey } from "../checks/checks.ts";
import { inTurn, type Memory, type Note, type Places } from "./store.ts";

export type GardenRun = { at: number; done: string[]; deferred: number };

export function gardener(o: { mem: Memory; checker?: Checker; log?: (s: string) => void; graceMs?: number; perRun?: number; now?: () => number; /** where a note for every host stands among them */ place?: Places }) {
  const GRACE = o.graceMs ?? 86_400_000, PER_RUN = o.perRun ?? 25, now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  // (a global note is every host's: two hosts' gardeners would each put away the other's copy)
  const current = (n: Note) => !n.archived && !n.superseded_by && n.scope !== "global";
  const touchable = (n: Note) => !n.untrusted && !n.pinned && !(n.provenance === "confirmed");
  let running: Promise<GardenRun> | null = null, stopped = false;

  async function pass(): Promise<GardenRun> {
    const done: string[] = [];
    let deferred = 0;
    const act = (seen: Note, why: string, key: string) => {
      // (stopped meanwhile (the host stopping, memory reopened): nothing more from this pass)
      if (stopped) return;
      if (done.length >= PER_RUN) { deferred++; return; }
      // (the note as it is now: changed since it was looked at (the person edited it meanwhile), it's left alone)
      const n = o.mem.get(seen.id);
      if (!n || n.version !== seen.version || !current(n) || !touchable(n)) return;
      const r = o.mem.garden(`archived ${n.kind} ${n.id}: ${why}`, [{ id: n.id, before: n, after: { ...n, archived: true, updated: now(), version: n.version + 1 } }], key);
      if (r.ok) done.push(r.entry.id); else if (!/undid this once/.test(r.why)) log(`[gardener] ${n.id}: ${r.why}`);
    };
    // (tasks whose PR is done)
    const tasks = o.mem.all().filter((n) => n.kind === "task" && n.pr && current(n) && touchable(n));
    if (o.checker && tasks.length) {
      const results = await o.checker.runAll(tasks.map((n) => ({ kind: "gh-pr" as const, repo: n.pr!.repo, number: n.pr!.number })));
      for (const n of tasks) {
        const r = results.get(checkKey({ kind: "gh-pr", repo: n.pr!.repo, number: n.pr!.number }));
        if (r?.status !== "ok" || !r.fields) continue;
        const st = r.fields.state, at = Date.parse(r.fields.merged_at || r.fields.closed_at || "");
        if ((st === "MERGED" || st === "CLOSED") && Number.isFinite(at) && now() - at > GRACE) act(n, `its PR ${n.pr!.repo}#${n.pr!.number} is ${st.toLowerCase()}`, `task-done:${n.id}`);
      }
    }
    // (exact duplicates: the oldest kept)
    const groups = new Map<string, Note[]>();
    for (const n of o.mem.all().filter((n) => current(n) && !n.untrusted)) {
      const k = JSON.stringify([n.kind, n.scope, n.description.toLowerCase(), n.body, n.name ?? "", n.to ?? "", n.for ?? "", n.pr ?? null, n.checks ?? [], n.triggers ?? []]);
      groups.set(k, [...(groups.get(k) ?? []), n]);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const [keep, ...rest] = inTurn(g, o.place);
      for (const n of rest) if (touchable(n)) act(n, `the same as ${keep.id}`, `dup:${keep.id}:${n.id}`);
    }
    if (done.length) log(`[gardener] ${done.length} tidied${deferred ? `, ${deferred} for next time` : ""}`);
    return { at: now(), done, deferred };
  }
  /** One pass (a pass already running is shared). */
  function run(): Promise<GardenRun> {
    stopped = false;
    if (!running) running = pass().finally(() => { running = null; });
    return running;
  }
  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    run,
    start(everyMs = 3_600_000) { if (!timer) { timer = setInterval(() => { void run().catch((e) => log(`[gardener] a pass failed: ${(e as Error).message}`)); }, everyMs); (timer as any).unref?.(); } },
    /** Stop: no more passes, and a pass under way does nothing more once its checks come back. */
    stop() { stopped = true; if (timer) clearInterval(timer); timer = null; },
  };
}
