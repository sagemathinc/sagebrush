import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Figure.to_dict and plotly.io's to_json and write_json (#15191): the figure as plotly's dict (traces' properties in
// plotly's order, plotly express's layout defaults, plotly's default template) and as plotly's JSON, compact or
// pretty, with <, > and / escaped. The fixture program's output is recorded from plotly 7.1.0
// (test/fixtures/plotly/plotly-io.py, plotly-io-7.1.0.txt; not io.py, which would shadow the io module).
const fixtures = join(__dirname, "../../test/fixtures/plotly");

test("Figure.to_dict and plotly.io.to_json / write_json: plotly 7.1.0's output, line for line", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", join(fixtures, "plotly-io.py")], { encoding: "utf8" });
  assert.equal(out, readFileSync(join(fixtures, "plotly-io-7.1.0.txt"), "utf8"));
});

test("Codex review: grouped columns as pandas makes them, strict JSON, dates and arrays, key order, uids, figure recognition, engines, files and renderer names, as plotly 7.1.0's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", join(fixtures, "plotly-io-review.py")], { encoding: "utf8" });
  assert.equal(out, readFileSync(join(fixtures, "plotly-io-review-7.1.0.txt"), "utf8"));
});

test("Codex final round: a validated dict's meta array stays a list (a hover template's %{meta[0]}), its data arrays typed, as plotly 7.1.0's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", join(fixtures, "plotly-io-meta.py")], { encoding: "utf8" });
  assert.equal(out, readFileSync(join(fixtures, "plotly-io-meta-7.1.0.txt"), "utf8"));
});

test("Codex review of the re-land: integers fitting neither int64 nor uint64 together stay exact, a trace's uid kept, as plotly 7.1.0's; an empty renderer name is the default one", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", join(fixtures, "plotly-io-reland.py")], { encoding: "utf8" });
  assert.equal(out, readFileSync(join(fixtures, "plotly-io-reland-7.1.0.txt"), "utf8"));
  const r = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c",
    "import plotly.io as pio\nprint(pio._check_renderer(''), pio._check_renderer(None))\ntry:\n    pio._check_renderer('bogus')\nexcept ValueError as e:\n    print('ValueError', str(e).strip())"], { encoding: "utf8" });
  assert.equal(r, "None None\nValueError Invalid named renderer(s) received: ['bogus']\n");
});

test("write_json of an invalid figure dict (opacity 1.5, an unknown property): plotly's ValueError, raised before the file is opened, so an existing file is unchanged; a valid one written, as plotly 7.1.0's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", join(fixtures, "plotly-io-write.py")], { encoding: "utf8" });
  assert.equal(out, readFileSync(join(fixtures, "plotly-io-write-7.1.0.txt"), "utf8"));
});

test("update_traces(uid=None) clears a uid; a figure dict's marker and line checked a sub-property at a time, per-point arrays an element at a time (Invalid element(s), wrong types first), an invalid one refused before write_json opens the file, as plotly 7.1.0's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", join(fixtures, "plotly-io-followup.py")], { encoding: "utf8" });
  assert.equal(out, readFileSync(join(fixtures, "plotly-io-followup-7.1.0.txt"), "utf8"));
});
