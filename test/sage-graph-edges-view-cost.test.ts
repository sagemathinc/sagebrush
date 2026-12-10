import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// A graph's edges() view follows the graph (Sage's EdgesView) at the cost of one edge-list computation per change, not
// one per read (engine review of #9233: 300 reads E[i] of a 3000-vertex path recomputed and sorted the list each time,
// and edges_incident went through the view). Counted, not timed: the calls to the graph's _edge_list.
const CLI = join(__dirname, "..", "src", "cli.js");

test("edges() recomputes once per change, not per read; edges_incident computes the list once", () => {
  const out = execFileSync(process.execPath, [CLI, "--sage", "-c", `
G = graphs.PathGraph(50)
calls = [0]
_el = G._edge_list
def counting(*a, **k):
    calls[0] += 1
    return _el(*a, **k)
G._edge_list = counting
E = G.edges(sort=True)
for i in range(300):
    E[i % 49]
len(E); list(E); (0, 1, None) in E; E == E
print("reads", calls[0])
G.set_edge_label(0, 1, 'x')
print("after relabel", list(E)[0], calls[0])
for i in range(100):
    E[i % 49]
print("reads after", calls[0])
G.delete_edge(0, 1)
print("after delete", len(E), calls[0])
calls[0] = 0
G.edges_incident(list(range(50)))
print("incident", calls[0])
`], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "reads 1",
    "after relabel (0, 1, 'x') 2",
    "reads after 2",
    "after delete 48 3",
    "incident 1",
  ]);
});
