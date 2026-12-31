// ci: checks.3 order=136 test
// What the package's notices file says of the optional packages pandas and sklearn-datasets (scripts/optional-notices.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { optionalNotices } from "./optional-notices.mjs";
const root = fileURLToPath(new URL("..", import.meta.url)), squeezed = (text) => text.replace(/\s+/g, " ").trim();
const shipped = readFileSync(join(root, "packages/sagebrush/THIRD-PARTY-NOTICES.txt"), "utf8");

test("the notices of the optional packages pandas and sklearn-datasets: klib's licence, NumPy's named, each dataset's credit", () => {
  // (read here on its own: the words, not the script's sections)
  const said = squeezed(shipped);
  for (const w of ["Copyright (c) 2008- Attractive Chaos <attractor@live.co.uk> Permission is hereby granted, free of charge", "`object_argsort` in the same package's `py/pandas/_pd_rank.py` is ported from NumPy", "Copyright (c) 2005-2025, NumPy Developers.",
    "https://creativecommons.org/licenses/by/4.0/). It is as scikit-learn ships it, with one change: it is written as Python string literals.", "R. A. Fisher (1936). Iris. UCI Machine Learning Repository. https://doi.org/10.24432/C56C76",
    "Stefan Aeberhard and M. Forina (1992). Wine. UCI Machine Learning Repository. https://doi.org/10.24432/C5PC7J", "William Wolberg, Olvi Mangasarian, Nick Street and W. Street (1993). UCI Machine Learning Repository. https://doi.org/10.24432/C5DW2B",
    "E. Alpaydin and C. Kaynak (1998). UCI Machine Learning Repository. https://doi.org/10.24432/C50P49"]) assert.ok(said.includes(w), w);
  // a text that is missing in a package's NOTICE.md stops the script
  const dir = mkdtempSync(join(tmpdir(), "optional-notices-")), numpy = readFileSync(join(root, "NOTICE.md"), "utf8").split(/\n(?=### )/).find((s) => s.startsWith("### NumPy "));
  try {
    for (const p of ["pandas", "sklearn-datasets"]) cpSync(join(root, "optional", p, "NOTICE.md"), join(dir, "optional", p, "NOTICE.md"));
    assert.ok(said.includes(squeezed(optionalNotices(dir, numpy))), "the file has them as the script makes them");
    for (const [p, gone, problem] of [["pandas", "Attractive Chaos", /lacks klib's licence/], ["pandas", "Permission is hereby granted", /lacks klib's licence/], ["pandas", "\n## klib ", /lacks klib's licence/], ["pandas", "Copyright (c) 2005-2025, NumPy", /lacks NumPy's licence/],
      ["sklearn-datasets", "- **Wine:**", /lacks the credit of Wine/], ["sklearn-datasets", "https://doi.org/10.24432/C50P49", /lacks the credit of Optical/], ["sklearn-datasets", "licenses/by/4.0/", /lacks the address/]]) {
      const f = join(dir, "optional", p, "NOTICE.md"), text = readFileSync(f, "utf8");
      assert.ok(text.includes(gone), gone);
      writeFileSync(f, text.replaceAll(gone, ""));
      assert.throws(() => optionalNotices(dir, numpy), problem);
      writeFileSync(f, text);
    }
    assert.throws(() => optionalNotices(dir, "### NumPy"), /hasn't the licence/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
