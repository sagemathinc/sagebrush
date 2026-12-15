"""Mirror opaque release archives, conda recipe metadata and pinned Git snapshots."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

import yaml


def verify(path, expected):
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise ValueError(f"Octave SHA-256 mismatch: {path.name}")


def recipe(package, output):
    # These packages put info first. Never extract the payload or follow links.
    with tarfile.open(package, "r|bz2") as src, tarfile.open(output, "w", format=tarfile.USTAR_FORMAT) as dst:
        for member in src:
            if not member.name.startswith("info/"):
                break
            if member.isdir():
                continue
            if member.name.startswith("info/recipe/") or member.name in ("info/index.json", "info/about.json", "info/paths.json"):
                if not member.isfile() or ".." in Path(member.name).parts:
                    raise ValueError("Unexpected Octave recipe member")
                dst.addfile(member, src.extractfile(member))
        dst.getmember("info/recipe/rendered_recipe.yaml")


def stage(cache, archives):
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        repo = Path(tmp, "recipes")
        commits = [item["commit"] for item in archives if "commit" in item]
        if commits:
            url, = {item["url"] for item in archives if "commit" in item}
            subprocess.run(["git", "init", "-q", "--bare", repo], check=True)
            subprocess.run(["git", "fetch", "-q", "--no-tags", "--depth=1", url, *commits], cwd=repo, check=True)
        for item in archives:
            output = Path(tmp, item["file"])
            if "commit" in item:
                subprocess.run(["git", "-c", "tar.umask=0002", "archive", "--format=tar.gz",
                                "-o", output, item["commit"]], cwd=repo, check=True)
            else:
                package = Path(tmp, "input.tar.bz2") if "packageSha256" in item else output
                subprocess.run(["curl", "-fsSL", "--proto", "=https", "--retry", "2",
                                "-o", package, item["url"]], check=True)
                if package != output:
                    verify(package, item["packageSha256"])
                    recipe(package, output)
            verify(output, item["sha256"])
            output.replace(cache / item["file"])


def validate(cache, data):
    sources = data["sources"]
    for key, pin in sources.items():
        if "package" not in pin:
            if not pin.get("missing"):
                raise ValueError(f"Missing package: {key}")
            continue
        package = pin["package"]
        path = cache / (package + "-recipe.tar")
        verify(path, pin["recipeSha256"])
        with tarfile.open(path, "r:") as info:
            index = json.load(info.extractfile("info/index.json"))
            if package != "{name}-{version}-{build}".format(**index) or index["license"] != pin["license"]:
                raise ValueError(f"Package metadata mismatch: {key}")
            rendered = yaml.safe_load(info.extractfile("info/recipe/rendered_recipe.yaml"))
            source, = rendered["finalized_sources"]
            if "git" in source:
                if source["git"] != pin["url"] or source["rev"] != pin["installer"] or not pin.get("missing"):
                    raise ValueError(f"Unverified SDK: {key}")
            else:
                urls = source["url"] if isinstance(source["url"], list) else [source["url"]]
                if pin["url"] not in urls or pin["sha256"] != source["sha256"]:
                    raise ValueError(f"Recipe source mismatch: {key}")
            for patch in source.get("patches", []):
                info.getmember("info/recipe/" + patch)
            deps = rendered["finalized_dependencies"]
            inputs = {sources[i]["package"] + ".tar.bz2": sources[i]["packageSha256"] for i in pin.get("inputs", [])}
            for dep in (deps.get("host") or {}).get("resolved", []):
                if dep["subdir"] == "emscripten-wasm32" and inputs.get(dep["fn"]) != dep["sha256"]:
                    raise ValueError(f"Missing recipe dependency: {key} / {dep['name']}")
            if key in ("xeus-octave", "octave", "xeus", "xeus-lite", "zlib"):
                compiler, = (p for p in deps["build"]["resolved"] if p["name"] == "emscripten_emscripten-wasm32")
                if inputs.get(compiler["fn"]) != compiler["sha256"]:
                    raise ValueError(f"Compiler package mismatch: {key}")
            for name, entry in data["artifacts"].items():
                if key != entry["components"][0] or entry.get("missing"):
                    continue
                paths = json.load(info.extractfile("info/paths.json"))["paths"]
                if not any(p["_path"] == entry["path"] and p.get("sha256") == entry["sha256"] for p in paths):
                    raise ValueError(f"Package file mismatch: {name}")


if __name__ == "__main__":
    cache = Path(sys.argv[1]).resolve()
    args = json.load(sys.stdin)
    if args["pending"]:
        stage(cache, args["pending"])
    validate(cache, args["inventory"])
