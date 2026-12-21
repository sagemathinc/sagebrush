"""Mirror opaque release archives, conda recipe metadata and pinned Git snapshots."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile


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


def recipe_members(snapshot, info, key, revision, patches, cache, stage):
    if key == "octave" and (len(patches) != 19 or len(set(patches)) != 19):
        raise ValueError("Expected 19 distinct Octave patches")
    rows = []
    for i, name in enumerate(["recipe.yaml", "build.sh", *patches]):
        path = f"{key}/{name}"
        member = f"recipes-{revision}/recipes/recipes_emscripten/{path}"
        raw = info.extractfile("info/recipe/" + name).read()
        if snapshot.extractfile(member).read() != raw:
            raise ValueError(f"Recipe snapshot mismatch: {path}")
        file = f"{key}-{name}" if i < 2 else f"{key}-{i - 1:02}.patch"
        if stage:
            (cache / file).write_bytes(raw)
        rows.append(dict(path=path, file=file, sha256=hashlib.sha256(raw).hexdigest()))
    return rows


def validate(cache, data, revision, stage):
    import yaml

    snapshot = cache / (revision + ".tar.gz")
    verify(snapshot, data["snapshot"]["sha256"])
    members = []
    sources = data["sources"]
    for key, pin in sources.items():
        if "package" not in pin:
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
                if source["git"] != pin["url"] or source["rev"] != pin.get("installer"):
                    raise ValueError(f"Unverified SDK: {key}")
            else:
                urls = source["url"] if isinstance(source["url"], list) else [source["url"]]
                if pin["url"] not in urls or pin["sha256"] != source["sha256"]:
                    raise ValueError(f"Recipe source mismatch: {key}")
            patches = source.get("patches", [])
            for patch in patches:
                info.getmember("info/recipe/" + patch)
            if key in ("octave", "xeus-octave"):
                with tarfile.open(snapshot) as repo:
                    members.extend(recipe_members(repo, info, key, revision, patches, cache, stage))
            deps = rendered["finalized_dependencies"]
            inputs = {sources[i]["package"] + ".tar.bz2": sources[i]["packageSha256"] for i in pin.get("inputs", [])}
            for dep in (deps.get("host") or {}).get("resolved", []):
                if dep["subdir"] == "emscripten-wasm32" and inputs.get(dep["fn"]) != dep["sha256"]:
                    raise ValueError(f"Missing recipe dependency: {key} / {dep['name']}")
            if key in ("xeus-octave", "octave", "xeus", "xeus-lite", "zlib"):
                compiler, = (p for p in deps["build"]["resolved"] if p["name"] == "emscripten_emscripten-wasm32")
                if inputs.get(compiler["fn"]) != compiler["sha256"]:
                    raise ValueError(f"Compiler package mismatch: {key}")
    return members


if __name__ == "__main__":
    cache = Path(sys.argv[1]).resolve()
    args = json.load(sys.stdin)
    if args["pending"]:
        stage(cache, args["pending"])
    print(json.dumps(validate(cache, args["inventory"], args["revision"], args["stage"])))
