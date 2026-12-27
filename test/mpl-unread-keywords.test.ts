import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A keyword that a function of lib/matplotlib, lib/mpl_toolkits or lib/seaborn takes and never reads gives a wrong
// picture without a word.  test/mpl_unread_keywords.py finds them from the source; test/mpl-unread-known.json lists the
// known ones and only shrinks: a new one is to be read or refused by name, a closed one taken out (--write).
const ROOT = join(__dirname, "..", "..");
const run = (root: string, ...args: string[]) => {
  const r = spawnSync("python3", [join(root, "test", "mpl_unread_keywords.py"), ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  return { status: r.status, out: r.stdout + r.stderr };
};

test("matplotlib, seaborn: the unread-keyword analysis on functions whose answer is known", () => {
  const r = run(ROOT, "--self-test");
  assert.equal(r.status, 0, r.out);
});

test("matplotlib, seaborn: no public function takes a keyword it never reads, beyond test/mpl-unread-known.json", () => {
  const r = run(ROOT, "--check");
  assert.equal(r.status, 0, r.out);
});

test("matplotlib, seaborn: a keyword newly dropped fails the check, one newly read has to leave the list, --write adds none", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-unread-"));
  try {
    for (const d of ["matplotlib", "mpl_toolkits", "seaborn", "_graphics.py"]) cpSync(join(ROOT, "lib", d), join(dir, "lib", d), { recursive: true });
    mkdirSync(join(dir, "test"));
    for (const f of ["mpl_unread_keywords.py", "mpl-keywords.json", "mpl-unread-known.json"]) cpSync(join(ROOT, "test", f), join(dir, "test", f));
    const known = join(dir, "test", "mpl-unread-known.json");
    const text = readFileSync(known, "utf8");
    const table = JSON.parse(text);
    // (a function dropping loc=, and a listed gap that is none)
    const lib = join(dir, "lib", "matplotlib", "gridspec.py");
    writeFileSync(lib, readFileSync(lib, "utf8") + "\n\nclass Colorbar:\n    def set_label(self, label, loc=None):\n        self.x = label\n");
    table["Axes.set_ylabel"] += " loc";
    writeFileSync(known, JSON.stringify(table));
    const r = run(dir, "--check", "--only", "Colorbar.set_label,Axes.set_ylabel");
    assert.equal(r.status, 1);
    assert.match(r.out, /^Colorbar\.set_label: loc= is taken and never read/m);
    assert.match(r.out, /^Axes\.set_ylabel: loc= is read or refused now/m);
    const w = run(dir, "--write", "--only", "Colorbar.set_label,Axes.set_ylabel");
    assert.equal(w.status, 1, w.out);
    assert.equal(readFileSync(known, "utf8"), text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
