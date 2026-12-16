"""Fetch a frozen package closure and replay two emscripten-forge builds."""
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile

CACHE = Path("cache")
RUN = Path("run")
TARGETS = ("octave", "xeus-octave")
SOURCES = {"octave": "octave-10.3.0.tar.gz", "xeus-octave": "v0.7.0.tar.gz"}
ADDONS = {"fuzzy-logic-toolkit-0.6.2": "0.6.2.tar.gz", "splines-1.3.5": "splines-1.3.5.tar.gz"}
RATTLER = "rattler-build-x86_64-unknown-linux-musl"
TEXINFO = "texinfo-7.2-pl5321haa1a288_0.conda"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def verify(path, row):
    if path.is_symlink() or path.stat().st_size != row["size"] or digest(path) != row["sha256"]:
        raise ValueError(f"Size or SHA-256 mismatch: {path.name}")


def inputs(lock, download):
    CACHE.mkdir(exist_ok=True)
    pins = {}
    for row in lock["inputs"]:
        url = row["url"]
        name = url.split("/")[-1]
        if (not url.startswith("https://") or not re.fullmatch(r"[\w.+-]+", name)
                or name in (".", "..") or name in pins):
            raise ValueError(f"Invalid or duplicate input: {name}")
        pins[name] = row
        path = CACHE / name
        if download and not path.exists():
            with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
                part = Path(tmp) / name
                subprocess.run(["curl", "-qfsSL", "--proto", "=https", "--retry", "3",
                                "--connect-timeout", "30", "-o", part, url], check=True)
                verify(part, row)
                part.replace(path)
        else:
            verify(path, row)
        print(row["sha256"], row["size"], name)
    for group in sorted({p["category"] for p in pins.values()}):
        sizes = [p["size"] for p in pins.values() if p["category"] == group]
        print(group, len(sizes), sum(sizes))
    print("verified", len(pins), sum(p["size"] for p in pins.values()), "bytes")
    return pins


def metadata(path):
    # Read only the recipe preceding the package payload.
    files = {}
    with tarfile.open(path, "r|bz2") as tar:
        for member in tar:
            if not member.name.startswith("info/"):
                break
            if member.isfile() and member.name.startswith("info/recipe/"):
                files[member.name.removeprefix("info/recipe/")] = tar.extractfile(member).read()
    return files


def check_recipes(lock, pins):
    required = {RATTLER, TEXINFO, lock["revision"] + ".tar.gz", *lock["recipes"].values(),
                *SOURCES.values(), *ADDONS.values()}
    if missing := required - pins.keys():
        raise ValueError(f"Unpinned inputs: {sorted(missing)}")
    # Only import the pure Python modules of the already verified wheel.
    wheel, = [name for name in pins if name.endswith(".whl")]
    sys.path.insert(0, str(CACHE / wheel))
    import yaml

    targets = {}
    missing = set()
    for key, name in lock["recipes"].items():
        files = metadata(CACHE / name)
        doc = yaml.safe_load(files["rendered_recipe.yaml"])
        deps = doc["finalized_dependencies"]
        for group in ("build", "host"):
            for dep in (deps.get(group) or {}).get("resolved", []):
                fn = dep["fn"]
                if fn in lock["unavailable"] and key not in TARGETS:
                    missing.add(fn)
                    row = lock["unavailable"][fn]
                else:
                    row = pins[fn]
                if (dep["sha256"] != row["sha256"] or dep["size"] != row["size"]
                        or row["url"] != (None if dep["url"].startswith("file:") else dep["url"])):
                    raise ValueError(f"Dependency mismatch: {key} {group} {fn}")
        if key in TARGETS:
            source, = doc["finalized_sources"]
            row = pins[SOURCES[key]]
            urls = source["url"]
            if row["url"] not in (urls if isinstance(urls, list) else [urls]) or source["sha256"] != row["sha256"]:
                raise ValueError(f"Release mismatch: {key}")
            targets[key] = (doc, files)
    if missing != set(lock["unavailable"]):
        raise ValueError("Unexpected archival exceptions")
    for name in sorted(missing):
        print("Historical dependency unavailable:", name)
    revision = lock["revision"]
    with tarfile.open(CACHE / (revision + ".tar.gz")) as repo:
        for key in TARGETS:
            doc, files = targets[key]
            for name in ["recipe.yaml", "build.sh", *doc["finalized_sources"][0].get("patches", [])]:
                path = f"recipes-{revision}/recipes/recipes_emscripten/{key}/{name}"
                if repo.extractfile(path).read() != files[name]:
                    raise ValueError(f"Recipe snapshot mismatch: {key} {name}")
    # The original rendered recipe has no provider for makeinfo.
    # Extend only the verified native Octave environment, before localization.
    add_texinfo(targets["octave"][0], pins[TEXINFO])
    print("Checked", len(lock["recipes"]), "rendered recipes and both recipe trees")
    return targets


def add_texinfo(doc, pin):
    record = pin["record"]
    native = doc["finalized_dependencies"]["build"]
    installed = {dep["name"] for dep in native["resolved"]}
    required = {spec.split()[0] for spec in record["depends"]} - {"__glibc"}
    if pin["category"] != "build" or "texinfo" in installed or not required <= installed:
        raise ValueError("Unexpected Texinfo build environment")
    spec = f'texinfo {record["version"]} {record["build"]}'
    doc["recipe"]["requirements"]["build"].append(spec)
    native["specs"].append({"source": spec})
    native["resolved"].append(dict(record, fn=TEXINFO, size=pin["size"], sha256=pin["sha256"]))


def localize(doc, key, octave):
    # Rebuild uses the recorded directories verbatim, including the host
    # placeholder that conda will subsequently relocate.
    config = doc["build_configuration"]
    config["channels"] = []
    base = (RUN / key).absolute()
    config["directories"] = {
        "build_dir": str(base), "work_dir": str(base / "work"),
        "build_prefix": str(base / "build_env"),
        "host_prefix": str(base / "host_env_").ljust(255, "x"),
    }
    source, = doc["finalized_sources"]
    source["url"] = (CACHE / SOURCES[key]).absolute().as_uri()
    doc["recipe"]["source"] = [source]
    replaced = False
    for group in ("build", "host"):
        for dep in doc["finalized_dependencies"][group]["resolved"]:
            path = CACHE / dep["fn"]
            if dep["name"] == "octave":
                if group != "host" or octave is None or octave.name != dep["fn"]:
                    raise ValueError("Unexpected Octave dependency")
                path = octave
                dep.pop("md5", None)
                dep.update(size=path.stat().st_size, sha256=digest(path))
                replaced = True
            dep.update(url=path.absolute().as_uri(), channel=path.parent.absolute().as_uri() + "/")
    if key == "xeus-octave" and not replaced:
        raise ValueError("Missing rebuilt Octave dependency")


def compiler_wrapper():
    # LLVM's wasm-cfg-stackify can vary with the compiler's address layout.
    # Keep ASLR everywhere except Clang producing interpreter objects.
    wrapper = RUN / "interp-compiler"
    wrapper.write_text("""#!/bin/sh
for arg do
    case "$arg" in
        -olibinterp/*.o|libinterp/*.o) exec setarch -R "$@" ;;
    esac
done
exec "$@"
""")
    wrapper.chmod(0o755)
    return f'export EMCC_CFLAGS="$EMCC_CFLAGS --compiler-wrapper={wrapper.absolute()}"\n'


def rebuild(lock, key, target, octave=None):
    doc, files = target
    localize(doc, key, octave)
    if key == "octave":
        # Preserve the recipe's installation and flags. Intercept wget.
        llvm = lock["recipes"]["llvm"]
        script = files["build.sh"].decode()
        url = next(p["url"] for p in lock["inputs"] if p["url"].endswith("/" + llvm))
        line = "wget --quiet " + url.removesuffix(llvm) + "$LLVM_PKG"
        if script.count(line) != 1 or f'LLVM_PKG="{llvm}"' not in script:
            raise ValueError("Unexpected LLVM download")
        script = script.replace(line, f'cp "{CACHE.absolute()}/{llvm}" "$LLVM_PKG"')
        script = compiler_wrapper() + script
        # Refuse a PATH fallback before spending hours compiling.
        files["build.sh"] = (b'test "$(command -v makeinfo)" = "$BUILD_PREFIX/bin/makeinfo" || '
                             b'{ echo "Missing build-prefix makeinfo" >&2; exit 1; }\n'
                             b'makeinfo --version || exit 1\n' + script.encode())

    # Pass rattler only the frozen recipe and patches, never the old payload.
    files["build.sh"] = b"export SOURCE_DATE_EPOCH=1773246668\n" + files["build.sh"]
    files["rendered_recipe.yaml"] = json.dumps(doc, default=lambda x: x.isoformat()).encode()
    output = RUN / (key + "-packages")
    output.mkdir()
    name = lock["recipes"][key]
    package = RUN / name
    with tarfile.open(package, "w:bz2") as tar:
        for filename, data in files.items():
            item = tarfile.TarInfo("info/recipe/" + filename)
            item.size = len(data)
            tar.addfile(item, io.BytesIO(data))
    subprocess.run([RUN / RATTLER, "rebuild", "-p", package, "--test", "skip",
                    "--log-style", "plain", "--output-dir", output], check=True)
    result, = output.glob(name.removesuffix(".tar.bz2") + "-rebuilt-*.tar.bz2")
    return result.rename(output / name)


def relocate(data, placeholder):
    # Replace a conda binary prefix inside NUL-terminated strings without
    # moving any subsequent Wasm data. The browser mounts at the FS root.
    prefix = placeholder.encode()

    def replace(match):
        string = match[0]
        return string.replace(prefix, b"/").ljust(len(string), b"\0")

    result = re.sub(re.escape(prefix) + b"[^\0]*\0", replace, data)
    if data == result or prefix in result:
        raise ValueError("Unexpected binary prefix")
    return result


def unpack(package, root, outputs, share=None):
    # Keep installed script trees opaque. Only the two Wasm binaries marked
    # for relocation need prefix processing.
    with tarfile.open(package, "r:bz2") as tar:
        pending = set(outputs)
        for member in tar:
            if member.name == "info/paths.json":
                paths = {p["_path"]: p for p in json.load(tar.extractfile(member))["paths"]}
            elif member.name in pending:
                row = paths[member.name]
                data = tar.extractfile(member).read()
                if hashlib.sha256(data).hexdigest() != row["sha256"]:
                    raise ValueError("Package member mismatch: " + member.name)
                if "prefix_placeholder" in row:
                    if row["file_mode"] != "binary":
                        raise ValueError("Unexpected text relocation")
                    data = relocate(data, row["prefix_placeholder"])
                (root / outputs[member.name]).write_bytes(data)
                pending.remove(member.name)
            elif share and member.name.startswith(share + "/"):
                tar.extract(member, RUN, filter="data")
        if pending:
            raise ValueError(f"Missing artifacts: {pending}")


def addons():
    for package, filename in ADDONS.items():
        dest = RUN / "share/octave/packages" / package
        (dest / "packinfo").mkdir(parents=True)
        with tarfile.open(CACHE / filename) as tar:
            for member in tar:
                if not member.isfile():
                    continue
                path = Path(member.name).relative_to("splines" if package.startswith("splines-") else package)
                if path.parts[0] == "inst":
                    member.name = str(path.relative_to("inst"))
                elif str(path) in ("DESCRIPTION", "COPYING", "NEWS", "INDEX", "ChangeLog", "CITATION"):
                    member.name = "packinfo/" + path.name
                else:
                    continue
                tar.extract(member, dest, filter="data")
        if not (dest / "packinfo/DESCRIPTION").is_file() or not any(dest.glob("*.m")):
            raise ValueError("Incomplete add-on: " + package)


def pack(tree, output):
    with output.open("wb") as f, subprocess.Popen([
        "tar", "--format=gnu", "--sort=name", "--mtime=@0", "--owner=0", "--group=0",
        "--numeric-owner", "--mode=u+rwX,go+rX,go-w", "--hard-dereference",
        "-cf", "-", "-C", RUN, tree,
    ], stdout=subprocess.PIPE) as tar:
        subprocess.run(["gzip", "-n", "-9"], stdin=tar.stdout, stdout=f, check=True)
        if tar.wait():
            raise ValueError("Mount packing failed")


def build(lock, targets):
    RUN.mkdir()
    tool = shutil.copyfile(CACHE / RATTLER, RUN / RATTLER)
    tool.chmod(0o755)
    octave = rebuild(lock, "octave", targets["octave"])
    kernel = rebuild(lock, "xeus-octave", targets["xeus-octave"], octave)
    root = RUN / "out"
    for folder in ("bin", "xoctave", "kernel_packages"):
        (root / folder).mkdir(parents=True)
    unpack(octave, root, {f"lib/octave/10.3.0/{lib}": "xoctave/" + lib
                          for lib in ("liboctinterp.so", "liboctave.so")}, "share/octave")
    unpack(kernel, root, {f: f for f in ("bin/xoctave.js", "bin/xoctave.wasm")}, "share/xeus-octave")
    unpack(CACHE / lock["recipes"]["xeus"], root, {"lib/libxeus.so": "libxeus.so"})
    unpack(CACHE / lock["recipes"]["zlib"], root, {"lib/libz.so": "xoctave/libz.so"})
    addons()
    for index, tree in enumerate(("share/octave", "share/xeus-octave")):
        pack(tree, root / f"kernel_packages/mount_{index}.tar.gz")
    finish(root)


def finish(root):
    files = {str(f.relative_to(root)): {"sha256": digest(f)} for f in sorted(root.rglob("*")) if f.is_file()}
    manifest = {"lockSha256": digest(Path("lock.json")), "files": files}
    (root / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    if manifest != json.loads(Path("expected.json").read_bytes()):
        raise ValueError("Build differs from expected.json. See run/out/manifest.json")
    root.rename("out")
    print("Wrote out/manifest.json")


def main():
    lock = json.loads(Path("lock.json").read_bytes())
    if sys.argv[1:] not in (["offline"], ["fetch"]):
        raise SystemExit("Use build.sh")
    fetch = sys.argv[1] == "fetch"
    pins = inputs(lock, fetch)
    targets = check_recipes(lock, pins)
    if not fetch:
        build(lock, targets)


if __name__ == "__main__":
    main()
