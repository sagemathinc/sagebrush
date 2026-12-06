// C12: a scenario the size of Sagebrush's own development: a coordinator with dozens of dev agents, a star of Codex
// workers under it, a swarm of bug hunters and a swarm of Lean formalizers, on six hosts, with 12 Claude and 4 Codex
// logins, 30 days of history, a few hundred memory notes and steady traffic between them. Built from the fleet's own
// ops (the page signs them itself), with the traffic driven from here, so the screens can be tried at that scale.
import type { FleetBackend } from "./fleet-adapter";
import type { Login } from "./usage";

const DEV = ["numeric", "python", "matlab", "r", "sage", "magma", "latex", "sync", "ui", "gpu", "hosting", "auth", "docs", "tests", "size", "queue", "engine", "linalg", "plot", "notebook", "cli", "site", "mac", "classroom"];
const HUNT = ["parser", "numerics", "printing", "coercion", "linalg", "sync", "auth", "sandbox", "notebook", "latex", "regex", "unicode", "dates", "perf"];
const TASKS = ["take B142: matrix rank over GF(p) disagrees with the oracle", "rebase onto master and rerun the size check", "review #2731 (TESTS lane)", "port the remaining numpy.linalg edge cases", "write the docs page for the new usage view", "bisect the flaky sync test", "check the oracle on 200 random cases"];
const DONE = ["done: all 214 cases agree with the oracle", "done: PR is up, CI green", "blocked: the oracle VM is down", "done: 3 findings, posted on the PR", "done: rebased, no conflicts"];
const FOUND = ["found a crash in printing of nested lists; can you reproduce on your side?", "confirmed your parser finding; minimal case attached", "found a wrong result: det of a 0x0 matrix", "no repro here; which commit?"];
const LEAN = ["proved the ring lemma; next: the field case", "stuck on the induction step; any idea?", "your lemma unblocks mine, thanks", "extracted the Rust function; statement reviewed"];
const BODIES = ["Run the oracle on the failing cases before changing anything.", "Rebase onto master first; the size check runs on the merge.", "The flake reproduces about one run in thirty; rerun, never patch.", "Ask the owner before touching shared config.", "The spot VM image has the toolchain; never build on the project.", "Verdicts go on the PR, never in chat."];
const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

let running = false;
export async function sagebrushDev(B: FleetBackend) {
  if (running) return; running = true;
  // ---- hosts
  const hostNames = ["dev-1", "dev-2", "dev-3", "hunt-1", "lean-1"];
  for (const name of hostNames) {
    if (B.fleet.hosts.some((h) => h.name === name)) continue;
    const p = (await B.opPage("pair.start", { kind: "vm" })) as { code: string };
    await B.opPage("pair.host-ran", { code: p.code, name });
    await B.opPage("pair.approve", { code: p.code });
  }
  const hostId = (n: string) => B.fleet.hosts.find((h) => h.name === n)!.id;
  const pools = B.fleet.pools, claude = pools.find((p) => p.harness === "claude")!.sub, codex = pools.find((p) => p.harness === "codex")!.sub;
  // ---- agents: started through the fleet, trusted (a few still ask, so Needs you has something)
  const start = async (name: string, host: string, harness: "claude" | "codex", ask = false) => {
    if (B.fleet.agents.some((a) => a.name === name)) return B.fleet.agents.find((a) => a.name === name)!.id;
    const a = (await B.opPage("agent.start", { host: hostId(host), harness, name, pool: harness === "claude" ? claude : codex })) as { id: string };
    if (!ask) await B.opPage("agent.set-permissions", { agent: a.id, mode: "allow-all" });
    return a.id;
  };
  const hub = await start("sagebrush", hostNames[0], "claude");
  const dev: string[] = [], cx: string[] = [], hunt: string[] = [], lean: string[] = [];
  for (const [i, d] of DEV.entries()) dev.push(await start(`dev-${d}`, hostNames[i % 3], "claude", i % 11 === 5));
  for (let i = 1; i <= 18; i++) cx.push(await start(`cx-${i}`, hostNames[i % 3], "codex"));
  for (const [i, h] of HUNT.entries()) hunt.push(await start(`hunt-${h}`, "hunt-1", i % 3 ? "claude" : "codex", i === 4));
  for (let i = 1; i <= 12; i++) lean.push(await start(`lean-${String(i).padStart(2, "0")}`, "lean-1", "claude"));
  const everyone = [hub, ...dev, ...cx, ...hunt, ...lean];
  const cfgs = ["claude-opus-5-5", "claude-sonnet-5-5"];
  for (const id of dev) B.configure([id], { model: pick(cfgs), effort: pick(["high", "xhigh", "medium"] as const) });
  for (const id of cx) B.configure([id], { model: pick(["gpt-5.5-codex", "gpt-6.1-sol"]), effort: "high", fast: Math.random() < 0.3 });
  B.configure(lean, { model: "claude-opus-5-5", effort: "max" });
  B.configure([hub], { pinned: true, effort: "xhigh" });
  // ---- logins: 12 Claude and 4 Codex (page-side, past the mock's three)
  const now = B.now, D = 86_400_000;
  const add = (sub: string, provider: "Claude" | "Codex", plan: string, from: number, to: number) => {
    for (let i = from; i <= to; i++) {
      const used = Math.random() * 0.9, gain = 0.05 + Math.random() * 0.3;
      const l: Login = { sub, label: `login ${i}`, provider, plan, extra: true, week: { used, resetsAt: now + (0.2 + Math.random() * 6.6) * D }, five: { used: Math.random() * 0.8, resetsAt: now + Math.random() * 5 * 3.6e6 }, samples: [] };
      for (let k = 0; k <= 24; k++) l.samples.push([now - (24 - k) * 3.6e6, Math.max(0, used - gain * (1 - k / 24))]);
      B.usage.logins.push(l);
    }
  };
  add(claude, "Claude", pools.find((p) => p.sub === claude)!.label, 3, 12);
  add(codex, "Codex", pools.find((p) => p.sub === codex)!.label, 2, 4);
  // ---- 30 days of their usage
  const rows = everyone.map((id) => { const a = B.fleet.agents.find((x) => x.id === id)!; return { agent: id, name: a.name, model: B.config(id).model, provider: (a.harness === "codex" ? "Codex" : "Claude") as "Claude" | "Codex", host: B.fleet.hosts.find((h) => h.id === a.host)!.name, sub: a.pool, perDay: id === hub ? 140 : 6 + Math.random() * 30 }; });
  B.usage.seedHistory(now, rows, [], 11);
  // ---- networks
  B.networks.push(
    { id: "n-sb", name: "sagebrush", members: [hub, ...dev, ...hunt, ...lean], rule: "via-coordinator", coordinator: hub },
    { id: "n-cx", name: "codex-workers", members: [hub, ...cx], rule: "via-coordinator", coordinator: hub },
    { id: "n-hunt", name: "bug-hunt", members: hunt, rule: "all" },
    { id: "n-lean", name: "lean", members: lean, rule: "all" },
  );
  // ---- memory: a few hundred notes, some not read in months
  const M = B.memory, topics = ["build", "release", "oracle", "review-lanes", "size-budget", "ci-runners", "sync", "numpy", "matlab", "sage-coercion", "lean-extraction", "gpu", "latex", "auth", "spot-vms", "flaky-tests", "clean-room", "merge-queue"];
  for (const ns of ["sagebrush", "sagebrush-reviews", "sagebrush-lesson"]) if (!M.namespaces.some((x) => x.name === ns)) M.namespaces.push({ name: ns, attached: ["This computer", ...hostNames] });
  const names = everyone.map((id) => B.fleet.agents.find((a) => a.id === id)!.name);
  for (let i = 0; i < 320; i++) {
    const ns = i % 5 === 0 ? "sagebrush-reviews" : i % 3 === 0 ? "sagebrush-lesson" : "sagebrush", t = pick(topics), who = pick(names), age = Math.random() ** 2 * 120;
    const name = `${ns}/${t}-${i}`;
    M.notes.push({ name, description: `${t.replace(/-/g, " ")}: ${pick(["how it works", "a lesson from a mistake", "the current decision", "who owns it", "the steps"])}`, namespace: ns, size: 512 + Math.floor(Math.random() * 6000),
      created: now - (age + 10) * D, updated: now - age * D, by: who, accessed: now - age * Math.random() * D, accessedBy: pick(names), reads: Math.floor(Math.random() * 200), body: `Notes on ${t.replace(/-/g, " ")} kept by ${who}. ${BODIES[i % BODIES.length]}` });
  }
  for (const n of names) M.notes.push({ name: `agent/${n}/state`, description: `What ${n} is waiting on, and how to resume`, namespace: "agent", size: 1500, created: now - 20 * D, updated: now - Math.random() * 3 * D, by: n, accessed: now - Math.random() * D, accessedBy: n, reads: 40, body: "Working state." });
  // ---- two agents wait on the person's answers (F1)
  B.questions.ask(dev[4], "Sage coercion: which way for mixed Integer and Python int?", [
    { id: "rule", header: "Mixed arithmetic", text: "`Integer(3) + 4` in sage mode: which type should the result be?", kind: "single", options: [{ label: "Integer", recommended: true, description: "what Sage does" }, { label: "Python int" }], other: true }]);
  B.questions.ask(lean[2], "Lean: two choices before the field lemmas", [
    { id: "axioms", header: "Classical axioms", text: "May the field lemmas use `Classical.choice`?", kind: "single", options: [{ label: "Yes, standard axioms are fine", recommended: true }, { label: "No, keep it constructive" }], other: false },
    { id: "scope", header: "Which fields first", text: "Which should I formalize first?", kind: "multi", options: [{ label: "Finite fields" }, { label: "Number fields" }, { label: "p-adic fields" }], other: true }], true);
  B.touched();
  // ---- traffic: the hub hands out work and hears back; hunters and Lean agents talk among themselves
  // (a paused network's members still get messages: they wait, and the network's card counts them)
  const post = (from: string, to: string, body: string) => void B.opPage("message.post", { from, to, body }).catch(() => {});
  const assigned = new Set<string>();
  setInterval(() => {
    const sp = B.speed; if (!sp) return;
    let k = 0; const lam = sp * 0.12; while (Math.random() < lam / (k + 1) && k < 6) k++;
    for (let i = 0; i < Math.max(k, Math.random() < lam ? 1 : 0); i++) {
      const r = Math.random();
      // (a worker reports back only on work it was given)
      if (r < 0.3) { const w = pick([...dev, ...cx, ...hunt, ...lean]); assigned.add(w); post(hub, w, `Please ${pick(TASKS)}.`); }
      else if (r < 0.6) { const w = pick([...assigned]); if (w) { assigned.delete(w); post(w, hub, pick(DONE)); } }
      else if (r < 0.85) { const a = pick(hunt); post(a, pick(hunt.filter((x) => x !== a)), pick(FOUND)); }
      else { const a = pick(lean); post(a, pick(lean.filter((x) => x !== a)), pick(LEAN)); }
    }
  }, 500);
}
