"""Record what CPython with matplotlib prints for test/mpl_legend_ticks_cases.py,
test/mpl_invert_cases.py, test/mpl_share_cases.py, test/mpl_normalize_cases.py,
test/mpl_colormap_cases.py, test/mpl_cmap_lookup_cases.py, test/mpl_cmap_extremes_cases.py, test/mpl_norms_cases.py, test/mpl_colormapping_cases.py, test/mpl_limits_cases.py, test/mpl_ticks_cases.py, test/mpl_legend_state_cases.py,
test/mpl_adjust_cases.py, test/mpl_lines_twin_cases.py, test/mpl_errorbar_cases.py, test/mpl_fill_between_cases.py, test/mpl_scatter_facecolors_cases.py, test/mpl_gridspec_cases.py, test/mpl_text_sizes_cases.py, test/mpl_bar_container_cases.py, test/mpl_patch_colorbar_cases.py and test/mpl_artist_rules_cases.py into test/mpl-oracle.json, which test/mpl-legend-ticks.test.ts (and the others) compare
Sagebrush's output with (CI has no matplotlib).

    python3 test/mpl_oracle_gen.py
"""
import json
import os
import subprocess
import sys

import matplotlib

here = os.path.dirname(os.path.abspath(__file__))
out = {"note": "written by test/mpl_oracle_gen.py: CPython %s, matplotlib %s" % (sys.version.split()[0], matplotlib.__version__)}
for name in ("mpl_legend_ticks_cases.py", "mpl_invert_cases.py", "mpl_share_cases.py", "mpl_normalize_cases.py",
             "mpl_colormap_cases.py", "mpl_cmap_lookup_cases.py", "mpl_cmap_extremes_cases.py", "mpl_norms_cases.py", "mpl_colormapping_cases.py", "mpl_limits_cases.py", "mpl_ticks_cases.py", "mpl_legend_state_cases.py",
             "mpl_adjust_cases.py", "mpl_lines_twin_cases.py", "mpl_errorbar_cases.py", "mpl_fill_between_cases.py",
             "mpl_scatter_facecolors_cases.py", "mpl_gridspec_cases.py", "mpl_text_sizes_cases.py", "mpl_patch_colorbar_cases.py", "mpl_bar_container_cases.py", "mpl_artist_rules_cases.py"):
    r = subprocess.run([sys.executable, os.path.join(here, name)], capture_output=True, text=True, cwd=here,
                       env={**os.environ, "MPLBACKEND": "Agg"})
    if r.returncode != 0:
        sys.exit("%s: %s" % (name, r.stderr))
    out[name] = r.stdout
with open(os.path.join(here, "mpl-oracle.json"), "w") as f:
    json.dump(out, f, indent=1)
    f.write("\n")
print("test/mpl-oracle.json:", {k: v.count("\n") for k, v in out.items() if k.endswith(".py")})
