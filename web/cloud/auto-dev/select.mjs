// Which sagebrush commit an automatic core.lock bump names (plan-auto-dev-deploy r2 §1 A), or why none this cycle.
// ONE rule: H is master's branch head, nothing older.  It's bumped to when
//   - ci: every push run of ci on master at H is completed, success, on its first attempt (at least one; the API
//     shows a run's LATEST attempt, so a re-run shows run_attempt > 1 and refuses; schedule and workflow_dispatch
//     runs at H are ignored);
//   - app: app.yml's push has a paths filter, so a push touching none of them has no app run.  L is the newest
//     commit in lock..H touching app.yml's push paths (read from app.yml AT H).  No L: app isn't required.  Else
//     X is the newest master push of app whose commit lies between L and H (L ancestor-or-equal of X, X of H), and
//     every app push run at X holds as ci's do;
//   - H descends from core.lock (never sideways or backward) and isn't core.lock;
//   - H's wasm pins are its own source's build (pins.mjs pinsStateAt): a pending core's engine would mix its JavaScript
//     with another source's WebAssembly, and core publishes no such engine.  `pins` is that answer; anything but
//     { state: "current" } is no target.
//   selectTarget({ lock, head, runs, lastAppChange, isAncestor, pins }) -> { target } | { wait } | { none }
// runs: Actions runs (REST fields name, event, head_branch, head_sha, run_attempt, status, conclusion, created_at),
// those at H and app's master pushes; lastAppChange: L or null; isAncestor(a, b): a is an ancestor of b, or b.
// { wait }: a run hasn't finished or doesn't exist yet; { none }: nothing to bump to until master moves.
export const SHA = /^[0-9a-f]{40}$/;

const pushes = (runs, name, sha) => (runs ?? []).filter((r) => r.name === name && r.event === "push" && r.head_branch === "master" && (sha === undefined || r.head_sha === sha));

// every push run of name at sha: { ok } | { wait } | { none }
function greenAt(runs, name, sha) {
  const mine = pushes(runs, name, sha);
  const at = `${name} at ${sha.slice(0, 8)}`;
  if (mine.length === 0) return { wait: `no push run of ${at} yet` };
  for (const r of mine) {
    if (r.run_attempt !== 1) return { none: `${at} was re-run (attempt ${r.run_attempt}): only a first attempt counts` };
    if (r.status !== "completed") return { wait: `${at} is ${r.status}` };
    if (r.conclusion !== "success") return { none: `${at} concluded ${r.conclusion}` };
  }
  return { ok: true };
}

export function selectTarget({ lock, head, runs, lastAppChange, isAncestor, pins }) {
  if (!SHA.test(lock ?? "")) return { none: `core.lock isn't a commit: ${JSON.stringify(lock)}` };
  if (!SHA.test(head ?? "")) return { none: `master's head isn't a commit: ${JSON.stringify(head)}` };
  if (head === lock) return { none: "core.lock is already master's head" };
  if (!isAncestor(lock, head)) return { none: `${head.slice(0, 8)} doesn't descend from core.lock ${lock.slice(0, 8)}` };
  if (pins?.state !== "current") return { none: `${head.slice(0, 8)}'s wasm pins aren't its own build: ${pins?.reason ?? "unknown"}` };
  const ci = greenAt(runs, "ci", head);
  if (!ci.ok) return ci;
  if (lastAppChange !== null) {
    if (!SHA.test(lastAppChange ?? "")) return { none: `the last app-path change isn't a commit: ${JSON.stringify(lastAppChange)}` };
    const between = pushes(runs, "app").filter((r) => SHA.test(r.head_sha) && isAncestor(lastAppChange, r.head_sha) && isAncestor(r.head_sha, head));
    if (between.length === 0) return { wait: `no app push run between ${lastAppChange.slice(0, 8)} (the last app-path change) and ${head.slice(0, 8)}` };
    const newest = between.reduce((a, b) => (b.created_at > a.created_at ? b : a));
    const app = greenAt(runs, "app", newest.head_sha);
    if (!app.ok) return app;
  }
  return { target: head };
}

// app.yml's push `paths`, as git pathspecs: only the inline-list form app.yml uses; anything else fails closed
export function appPushPaths(yml) {
  const lines = String(yml).split("\n");
  const i = lines.findIndex((l) => /^  push:\s*$/.test(l));
  if (i < 0) throw new Error("app.yml has no push trigger");
  const block = [];
  for (const l of lines.slice(i + 1)) {
    if (!/^ {4}/.test(l)) break;
    block.push(l);
  }
  const p = block.filter((l) => /^ {4}paths:/.test(l));
  if (p.length !== 1) throw new Error(`app.yml's push has ${p.length} paths lines`);
  const m = /^ {4}paths:\s*(\[.*\])\s*$/.exec(p[0]);
  if (!m) throw new Error("app.yml's push paths aren't one inline list");
  const list = JSON.parse(m[1]);
  if (!Array.isArray(list) || !list.length || !list.every((x) => typeof x === "string" && x && !x.startsWith("!"))) throw new Error("app.yml's push paths aren't plain patterns");
  return list.map((x) => (/[*?[]/.test(x) ? `:(glob)${x}` : x));
}
