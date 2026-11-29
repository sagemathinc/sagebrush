import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// ModularSymbols(...).dimension() asks the engine's modsym_dim, which reads
// the dimension off the space's presentation (no Hecke operator), and falls
// back to T_2's charpoly while the pinned engine predates modsym_dim.  Both
// paths give Sage 10.10's dimensions; any other engine error is raised.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 300000 });

const CASES = "cases = [((11, 2, 0), 3), ((389, 2, 1), 33), ((389, 4, -1), 97), ((1, 12, 0), 3)]\n" +
  "chi = DirichletGroup(13).gen()^2\n";

test("ModularSymbols.dimension() through modsym_dim, or the pinned engine's fallback", () => {
  const r = run(CASES +
    "print([ModularSymbols(N, k, sign=s).dimension() == d for (N, k, s), d in cases])\n" +
    "print([ModularSymbols(chi, k, sign=s).dimension() for k, s in ((2, 0), (2, 1), (4, 0), (4, 1))])\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "[True, True, True, True]\n[4, 3, 6, 4]");
});

test("the fallback when the engine has no modsym_dim, and other errors raised", () => {
  const r = run(CASES +
    "import _sagebrush_lib._engine as e\n" +
    "orig = e.call\n" +
    "def unknown(fn, **a):\n" +
    "    if fn == 'modsym_dim':\n" +
    "        raise ValueError(\"unknown fn 'modsym_dim'\")\n" +
    "    return orig(fn, **a)\n" +
    "e.call = unknown\n" +
    "print([ModularSymbols(N, k, sign=s).dimension() == d for (N, k, s), d in cases])\n" +
    "print([ModularSymbols(chi, k, sign=s).dimension() for k, s in ((2, 0), (2, 1), (4, 0), (4, 1))])\n" +
    "for msg in ('modsym_dim: 10 bytes refused', \"engine: unknown fn 'modsym_dim' (decorated)\"):\n" +
    "    def other(fn, **a):\n" +
    "        if fn == 'modsym_dim':\n" +
    "            raise ValueError(msg)\n" +
    "        return orig(fn, **a)\n" +
    "    e.call = other\n" +
    "    try:\n" +
    "        ModularSymbols(37).dimension()\n" +
    "        print('no error')\n" +
    "    except ValueError as x:\n" +
    "        print('raised', x)\n");
  assert.equal(r.status, 0, r.stderr);
  // (only the dispatcher's exact text falls back: a decorated one is raised)
  assert.equal(r.stdout.trim(), "[True, True, True, True]\n[4, 3, 6, 4]\nraised modsym_dim: 10 bytes refused\nraised engine: unknown fn 'modsym_dim' (decorated)");
});
