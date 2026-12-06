// Scripted turns for the pilot's mock fleet: each step plays as TurnEvents (web/workspace/agent-chat/events.ts) on the fake clock. A "permission"
// step waits for your answer (act "agent.answer"); a "report" step is a rate-limit report, the advisor's cost measure; a
// "message" step is one agent writing to another of this fleet.
import type { Harness } from "./types.ts";

export type Step =
  | { after: number; kind: "text"; text: string }
  | { after: number; kind: "thinking"; text: string }
  | { after: number; kind: "tool"; tool: string; name: string; summary: string; output: string; ms: number; diff?: { path: string; before: string; after: string } }
  | { after: number; kind: "permission"; tool: string; title: string; summary: string; detail: string }
  | { after: number; kind: "report"; util: number }
  | { after: number; kind: "message"; to: string; body: string }
  | { after: number; kind: "silence"; ms: number };

/** The turn an agent runs for a message, by harness; `text` is the message that woke it. */
export function scriptFor(harness: Harness, text: string, opts: { team?: { role: "coordinator" | "worker"; peers: string[] } } = {}): Step[] {
  const ask = text.length > 60 ? text.slice(0, 57) + "..." : text;
  if (opts.team?.role === "coordinator") {
    const [a, b] = opts.team.peers;
    return [
      { after: 400, kind: "thinking", text: "Split the work: one agent on the parser, one on the tests; I review and merge." },
      { after: 600, kind: "text", text: `Plan for "${ask}":\n1. ${a ?? "worker 1"}: implement the change in src/\n2. ${b ?? "worker 2"}: write the tests\n3. I'll review both and run the suite.` },
      { after: 500, kind: "tool", tool: "write_file", name: "plan.md", summary: "Write the plan to the shared project", output: "wrote plan.md (12 lines)", ms: 120 },
      ...(a ? [{ after: 300, kind: "message" as const, to: a, body: "Please implement step 1 from plan.md in src/parse.ts. Tell me when the tests can run." }] : []),
      ...(b ? [{ after: 300, kind: "message" as const, to: b, body: "Please write tests for step 1 in test/parse.test.ts (see plan.md)." }] : []),
      { after: 400, kind: "report", util: 0.004 },
      { after: 300, kind: "text", text: "Both workers have their tasks. I'll wait for their messages." },
    ];
  }
  if (opts.team?.role === "worker") {
    const [lead] = opts.team.peers;
    return [
      { after: 500, kind: "tool", tool: "read_file", name: "plan.md", summary: "Read the shared plan", output: "1. implement the change\n2. write the tests\n3. review", ms: 40 },
      { after: 700, kind: "tool", tool: "edit_file", name: "src/parse.ts", summary: "Implement the parser change", output: "1 hunk applied", ms: 90,
        diff: { path: "src/parse.ts", before: "export function parse(s) {\n  return s.split(',');\n}\n", after: "export function parse(s) {\n  return s.split(',').map((x) => x.trim());\n}\n" } },
      { after: 800, kind: "tool", tool: "bash", name: "npm test -- parse", summary: "Run the parser tests", output: "PASS test/parse.test.ts (4 tests)", ms: 2400 },
      { after: 300, kind: "report", util: 0.006 },
      ...(lead ? [{ after: 300, kind: "message" as const, to: lead, body: "Done: src/parse.ts trims fields; npm test -- parse passes (4 tests)." }] : []),
      { after: 200, kind: "text", text: "Done, and I told the coordinator." },
    ];
  }
  const tool = harness === "codex" ? "shell" : "bash";
  return [
    { after: 300, kind: "thinking", text: `The request: "${ask}". Look at the project first.` },
    { after: 500, kind: "text", text: "I'll start by looking at the project layout." },
    { after: 400, kind: "tool", tool, name: "ls -la", summary: "List the project", output: "README.md\npackage.json\nsrc/\ntest/", ms: 60 },
    { after: 600, kind: "tool", tool: "read_file", name: "src/index.ts", summary: "Read the entry point", output: "export function main() { /* ... */ }", ms: 30 },
    { after: 300, kind: "report", util: 0.003 },
    { after: 500, kind: "permission", tool, title: `Run: npm install`, summary: "Install the project's dependencies (network access)", detail: `${tool}: npm install\ncwd: ~/project` },
    { after: 300, kind: "tool", tool, name: "npm install", summary: "Install dependencies", output: "added 212 packages in 9s", ms: 9000 },
    { after: 500, kind: "tool", tool: "edit_file", name: "src/index.ts", summary: "Make the change", output: "1 hunk applied", ms: 80,
      diff: { path: "src/index.ts", before: "export function main() { /* ... */ }\n", after: "export function main() {\n  console.log('hello');\n}\n" } },
    { after: 600, kind: "tool", tool, name: "npm test", summary: "Run the tests", output: "Tests: 12 passed, 12 total", ms: 3100 },
    { after: 300, kind: "report", util: 0.005 },
    { after: 400, kind: "text", text: `Done: I made the change for "${ask}", and all 12 tests pass.` },
  ];
}

/** A turn that goes silent (the stalled error scenario): no output after its first steps. */
export function stallingScript(): Step[] {
  return [
    { after: 300, kind: "text", text: "Starting a long build..." },
    { after: 300, kind: "tool", tool: "bash", name: "make all", summary: "Build everything", output: "", ms: 0 },
    { after: 0, kind: "silence", ms: 10 * 60_000 },
  ];
}
