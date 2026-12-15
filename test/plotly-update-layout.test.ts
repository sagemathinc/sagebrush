import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Figure.update_layout on a plotly express figure (#4160): its settings merged into the layout as plotly 7.1.0
// merges them (to_dict, to_json), and drawn by the notebook's Plotly.js (the figure's MIME JSON). The fixture's
// output is recorded from plotly 7.1.0 (test/fixtures/plotly/plotly-update-layout.py).
const fixtures = join(__dirname, "../../test/fixtures/plotly");
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("update_layout: scene_camera, magic-underscore paths, dict1 with keywords, overwrite, title/size/legend/margin, plotly's errors: plotly 7.1.0's output, line for line", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", join(fixtures, "plotly-update-layout.py")], { encoding: "utf8" });
  assert.equal(out, readFileSync(join(fixtures, "plotly-update-layout-7.1.0.txt"), "utf8"));
});

test("update_layout's camera reaches the notebook's Plotly JSON; a layout property not kept yet says so", () => {
  assert.equal(py([
    "import json, plotly.express as px",
    "f = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]).update_layout(scene_camera=dict(eye=dict(x=-1.5, y=1.25, z=0.8)))",
    "print(json.loads(f._repr_mimebundle_()['application/vnd.plotly.v1+json'])['layout']['scene']['camera'])",
    "try:",
    "    f.update_layout(paper_bgcolor='red')",
    "except NotImplementedError as e:",
    "    print(e)",
  ].join("\n")), "{'eye': {'x': -1.5, 'y': 1.25, 'z': 0.8}}\nupdate_layout: layout.paper_bgcolor is not in Sagebrush's plotly yet\n");
});
