import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A name that a group doesn't have: the error says the nearest ones that it has.
const CLI = __dirname + "/../src/cli.js";

test("a missing name on a permutation or matrix group names the nearest there is", () => {
  const program = `
import copy, pickle
G = SymmetricGroup(4); H = GL(2, 3)
for X, name in ((G, 'order_distribution'), (H, 'element_orders'), (G, 'conjugacy_clases'), (H, 'sylow_subgrp'), (G, 'foo'), (G, '_ordr')):
    try:
        getattr(X, name)
    except AttributeError as e:
        print(e, '|', e.name == name, e.obj is X)
try:
    G.gens_orders
except AttributeError as e:
    print(e, '|', repr(e), '|', type(e) is AttributeError, str(pickle.loads(pickle.dumps(e.args[0]))) == str(e))
# asked only whether it is there: no text is made
import _sage_permgroup_more as more
made = []; text = more._Nearest.__str__
more._Nearest.__str__ = lambda self: made.append(self.name) or text(self)
print(hasattr(G, 'conjugacy_clases'), getattr(H, 'element_orders', None), parent(G) is not None, made)
# what the first message says to do
for X in (G, H, AlternatingGroup(5)):
    print(sum(c.cardinality() for c in X.conjugacy_classes() if c.representative().order() == 2) == sum(1 for g in X if g.order() == 2), end=' ')
print(hasattr(G, 'foo'), getattr(H, 'foo', 7), copy.copy(G) == G, pickle.loads(pickle.dumps(G)) == G, copy.deepcopy(H) == H)
`;
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", program], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  const orders = ". The elements by their orders are in conjugacy_classes(): for each class c, c.representative().order() and c.cardinality(), the number of its elements | True True";
  assert.deepEqual(r.stdout.trim().split("\n"), [
    "'SymmetricGroup' object has no attribute 'order_distribution'" + orders,
    "'GL' object has no attribute 'element_orders'" + orders,
    "'SymmetricGroup' object has no attribute 'conjugacy_clases'. The nearest here: conjugacy_classes, conjugacy_class | True True",
    "'GL' object has no attribute 'sylow_subgrp'. The nearest here: sylow_subgroup | True True",
    "'SymmetricGroup' object has no attribute 'foo' | True True",
    "'SymmetricGroup' object has no attribute '_ordr' | True True",
    "'SymmetricGroup' object has no attribute 'gens_orders' | AttributeError(\"'SymmetricGroup' object has no attribute 'gens_orders'\") | True True",
    "False None True []",
    "True True True False 7 True True True",
  ]);
});
