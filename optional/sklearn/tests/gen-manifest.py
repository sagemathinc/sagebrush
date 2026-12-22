"""Write optional/sklearn/sagebrush.json (or optional/sklearn-datasets/sagebrush.json, the bundled datasets' data): the
package's manifest, every shipped file under py/ with its SHA-256 and the Python modules they make. Run after changing
any file under py/:

    python3 -I optional/sklearn/tests/gen-manifest.py optional/sklearn
    python3 -I optional/sklearn/tests/gen-manifest.py optional/sklearn-datasets

sklearn imports pandas (for DataFrame input and as_frame=True) and sklearn-datasets (in the loaders) only on those calls,
as scikit-learn imports pandas: they are optional_requires, fetched when first imported, not with the package.
"""
import hashlib
import json
import os
import sys

root = sys.argv[1]
py = os.path.join(root, "py")
files = {}
modules = []
for dirpath, dirnames, filenames in os.walk(py):
    dirnames.sort()
    for f in sorted(filenames):
        if not f.endswith(".py"):
            continue
        path = os.path.join(dirpath, f)
        rel = os.path.relpath(path, root).replace(os.sep, "/")
        files[rel] = hashlib.sha256(open(path, "rb").read()).hexdigest()
        mod = os.path.relpath(path, py).replace(os.sep, "/")[:-3].replace("/", ".")
        if mod.endswith(".__init__"):
            mod = mod[: -len(".__init__")]
        modules.append(mod)
if os.path.basename(os.path.normpath(root)) == "sklearn-datasets":
    manifest = {
        "name": "@sagebrush/sklearn-datasets",
        "version": "0.1.0",
        "kind": "optional",
        "sagebrush": ">=0.10.0",
        "modes": ["python"],
        "python": {"root": "py", "modules": sorted(modules)},
        "requires": [],
        "private_prefix": "_skd_",
        "files": dict(sorted(files.items())),
    }
else:
    manifest = {
        "name": "@sagebrush/sklearn",
        "version": "0.1.0",
        "kind": "optional",
        "sagebrush": ">=0.10.0",
        "modes": ["python"],
        "python": {"root": "py", "modules": sorted(modules)},
        "requires": [],
        "optional_requires": ["@sagebrush/pandas@0.1.0", "@sagebrush/sklearn-datasets@0.1.0"],
        "private_prefix": "_sk_",
        "distribution": "scikit-learn",
        "files": dict(sorted(files.items())),
    }
with open(os.path.join(root, "sagebrush.json"), "w") as f:
    f.write(json.dumps(manifest, indent=2) + "\n")
print(len(files), "files,", len(modules), "modules")
