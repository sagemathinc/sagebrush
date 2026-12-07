import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A colorbar's label arguments (test/mpl_colorbar_label_args_cases.py), against what Matplotlib 3.11.1 printed for the
// same program (CPython 3.14.10, NumPy 2.5.1): label= always applied, set_label's label required, loc checked.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "cax label=None ''\nlabel=None ''\ncax label='' ''\nlabel='' ''\ncax label=False 'False'\nlabel=False 'False'\ncax label=0 '0'\nlabel=0 '0'\ncax label='new' 'new'\nlabel='new' 'new'\ncax, no label= ''\nset_label() ['TypeError', 'old']\nset_label(None, loc='bogus') ['ValueError', 'old']\nset_label('v', loc='left') on a vertical bar ['ValueError', 'old']\nset_label('v', loc='top') ['ok', 'v']\nhorizontal loc=left ['', 'v']\nhorizontal loc=center ['', 'v']\nhorizontal loc=right ['', 'v']\nhorizontal loc=top \"ValueError: 'top' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nvertical loc=bogus \"ValueError: 'bogus' is not a valid value for loc. Supported values are 'bottom', 'center', 'top'\"\nlabelpad positional ['TypeError', 'old']\nlabelpad keyword ['ok', 'v']\n";

test("a colorbar's label arguments are applied and checked as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_colorbar_label_args_cases.py"]), expected);
});
