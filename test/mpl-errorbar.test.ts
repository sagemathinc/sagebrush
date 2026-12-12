import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// matplotlib's errorbar (test/mpl_errorbar_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json):
// errorevery, one-sided bars and their carets, the container's order, each end's arithmetic, fmt 'none' in any case,
// broadcasting and the error checks; and, Sagebrush's own, strings and dates refused (matplotlib's unit conversion
// isn't in Sagebrush yet) instead of being drawn as numbers.
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));

test("errorbar as matplotlib's: errorevery, limits, order, endpoints, fmt case, shapes (test/mpl_errorbar_cases.py)", () => {
  const got = execFileSync(process.execPath, [CLI, TEST + "mpl_errorbar_cases.py"], { encoding: "utf8" });
  assert.equal(got, oracle["mpl_errorbar_cases.py"]);
});

test("errorbar: no caps drawn when the y errors are refused after the x bars (matplotlib adds caplines last)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-errorbar-"));
  try {
    const f = join(dir, "t.py");
    writeFileSync(f, [
      "import io",
      "import matplotlib.pyplot as plt",
      "for yerr in (-1, 1):",
      "    fig, ax = plt.subplots()",
      "    try:",
      "        ax.errorbar([0], [1], xerr=2, yerr=yerr, capsize=3, ecolor='red', fmt='none')",
      "    except ValueError:",
      "        pass",
      "    b = io.StringIO()",
      "    fig.savefig(b, format='svg')",
      "    print(sum(1 for p in b.getvalue().split('<path')[1:] if 'V' in p.split('stroke')[0] and 'red' in p))",
    ].join("\n") + "\n");
    const got = execFileSync(process.execPath, [CLI, f], { encoding: "utf8" });
    assert.equal(got, "0\n2\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("errorbar: barsabove draws the bars over the data line, else under it", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-errorbar-"));
  try {
    const f = join(dir, "t.py");
    writeFileSync(f, [
      "import io",
      "import matplotlib.pyplot as plt",
      "for above in (False, True):",
      "    fig, ax = plt.subplots()",
      "    ax.errorbar([0, 1], [1, 2], yerr=1, color='red', ecolor='blue', barsabove=above)",
      "    b = io.StringIO()",
      "    fig.savefig(b, format='svg')",
      "    s = b.getvalue()",
      "    print(above, s.find('red') < s.find('blue'))",
    ].join("\n") + "\n");
    const got = execFileSync(process.execPath, [CLI, f], { encoding: "utf8" });
    assert.equal(got, "False False\nTrue True\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("errorbar: strings, dates and time spans refused, not drawn as numbers", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-errorbar-"));
  try {
    const f = join(dir, "t.py");
    writeFileSync(f, [
      "import datetime",
      "import matplotlib.pyplot as plt",
      "for args in ((['2'], [1]), ([datetime.date(2025, 1, 1)], [1]), ([0], [1], datetime.timedelta(1))):",
      "    fig, ax = plt.subplots()",
      "    try:",
      "        ax.errorbar(*args[:2], yerr=args[2] if len(args) > 2 else 1)",
      "        print('drawn')",
      "    except NotImplementedError:",
      "        print('refused')",
    ].join("\n") + "\n");
    const got = execFileSync(process.execPath, [CLI, f], { encoding: "utf8" });
    assert.equal(got, "refused\nrefused\nrefused\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
