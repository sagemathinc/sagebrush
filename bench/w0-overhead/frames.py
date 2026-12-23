"""Report sampled stacks below hot() from a Node --cpu-prof run."""
import json
import sys
from collections import Counter
from pathlib import Path


def frames(path):
    data = json.loads(path.read_text())
    nodes = {node["id"]: node for node in data["nodes"]}
    parents = {i: node["id"] for node in nodes.values() for i in node.get("children", [])}
    counts = Counter()
    for leaf in data["samples"]:
        i, stack = leaf, []
        while i in parents:
            frame = nodes[i]["callFrame"]
            name = frame["functionName"].rstrip("$")
            file = frame["url"].split("/")[-1]
            if name == "hot" and file == "study.py":
                counts.update(set(stack))
                break
            if file.endswith(".py") and file != "run.py" and name:
                stack.append((file, name))
            i = parents[i]
    return counts.most_common(12)


for folder in sys.argv[1:]:
    for path in sorted(Path(folder).glob("*.cpuprofile")):
        print(path.stem, frames(path))
