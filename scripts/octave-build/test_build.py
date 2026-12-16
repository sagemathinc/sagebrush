"""Offline controls. No upstream source or compiler required."""
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import build

HERE = Path(__file__).resolve().parent
VENDOR = HERE if (HERE / "sources.json").is_file() else HERE / "../../web/vendor/octave"
LOCK = json.loads((HERE / "lock.json").read_bytes())


class BuildTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp.name)

    def test_pins(self):
        inventory = json.loads((VENDOR / "sources.json").read_bytes())
        sources = inventory["sources"]
        for name, sha in inventory["build"].items():
            self.assertEqual(build.digest(HERE / name), sha, name)
        self.assertEqual(len(LOCK["inputs"]), 233)
        self.assertEqual(len(LOCK["unavailable"]), 3)
        for row in LOCK["inputs"]:
            if row["category"] == "upstream":
                self.assertTrue(any(s.get("url") == row["url"] and s.get("sha256") == row["sha256"]
                                    for s in sources.values()))
            if row["category"] == "recipes":
                self.assertEqual(inventory["snapshot"], {k: row[k] for k in ("url", "sha256")})
        rows = {row["url"].split("/")[-1]: row for row in LOCK["inputs"]}
        self.assertEqual(len(rows), len(LOCK["inputs"]))
        for key, item in sources.items():
            if "package" in item:
                self.assertEqual(rows[LOCK["recipes"][key]]["sha256"], item["packageSha256"])
        for key, name in build.SOURCES.items():
            self.assertEqual(rows[name]["sha256"], sources[key]["sha256"])
        # Published Octave Packages release checksums.
        self.assertEqual(rows["0.6.2.tar.gz"]["sha256"],
                         "804aa3501105d6a6391307ace4e4d1f4dd91d0a248cb53ce3b2365377e900132")
        self.assertEqual(rows["splines-1.3.5.tar.gz"]["sha256"],
                         "af886877797c3a9c8a36ce7d94613c1059f79fab4883429e7b32a3b01e03d7a6")
        for missing in (build.RATTLER, build.TEXINFO):
            with self.assertRaisesRegex(ValueError, "Unpinned"):
                build.check_recipes(LOCK, {k: v for k, v in rows.items() if k != missing})

    def test_mirror_patches(self):
        scripts = HERE if VENDOR == HERE else HERE.parent
        members = runpy.run_path(str(scripts / "octave-recipes.py"))["recipe_members"]
        patches = [f"p{i}.patch" for i in range(19)]
        with tarfile.open("fixture.tar", "w") as fixture:
            for prefix in ("info/recipe/", "recipes-test/recipes/recipes_emscripten/octave/"):
                for name in ["recipe.yaml", "build.sh", *patches, "changed.patch"]:
                    entry = tarfile.TarInfo(prefix + name)
                    data = (prefix if name == "changed.patch" else name).encode()
                    entry.size = len(data)
                    fixture.addfile(entry, io.BytesIO(data))
        with tarfile.open("fixture.tar") as tar:
            def mirror(names):
                return members(tar, tar, "octave", "test", names, Path.cwd(), True)
            rows = mirror(patches)
            self.assertEqual(len(rows), 21)
            self.assertEqual(rows[-1]["path"], "octave/p18.patch")
            for row in rows:
                self.assertEqual(row["sha256"], build.digest(Path(row["file"])))
            for changed in (patches[:-1], patches[:-1] + patches[:1]):
                with self.assertRaisesRegex(ValueError, "19 distinct"):
                    mirror(changed)
            with self.assertRaisesRegex(ValueError, "snapshot mismatch"):
                mirror(patches[:-1] + ["changed.patch"])
            with self.assertRaises(KeyError):
                mirror(patches[:-1] + ["absent.patch"])

    def test_texinfo(self):
        # conda-forge linux-64 repodata and the package index.
        name = "texinfo-7.2-pl5321haa1a288_0.conda"
        url = "https://conda.anaconda.org/conda-forge/linux-64/" + name
        sha = "1ca9c57508555189d48945e320c0d199daa125e4247c68dcec7873769560f228"
        pin, = [p for p in LOCK["inputs"] if p["url"] == url]
        self.assertEqual((pin["category"], pin["size"], pin["sha256"]), ("build", 1704851, sha))
        self.assertEqual(pin["record"]["depends"], [
            "__glibc >=2.17,<3.0.a0", "libgcc >=13", "ncurses >=6.5,<7.0a0",
            "perl >=5.32.1,<5.33.0a0 *_perl5"])
        native = {"resolved": [{"name": n, "fn": n} for n in ("perl", "libgcc")], "specs": []}
        doc = {"build_configuration": {}, "recipe": {"requirements": {"build": []}},
               "finalized_sources": [{}],
               "finalized_dependencies": {"build": native, "host": {"resolved": []}}}
        with self.assertRaisesRegex(ValueError, "Texinfo build environment"):
            build.add_texinfo(doc, pin)
        native["resolved"].append({"name": "ncurses", "fn": "ncurses"})
        build.add_texinfo(doc, pin)
        build.localize(doc, "octave", None)
        dep = native["resolved"][-1]
        self.assertEqual((dep["fn"], dep["sha256"], dep["size"]), (name, sha, 1704851))
        self.assertEqual((dep["name"], dep["subdir"], dep["build_number"]), ("texinfo", "linux-64", 0))
        self.assertEqual(dep["url"], (build.CACHE / name).absolute().as_uri())
        self.assertEqual(native["specs"], [{"source": "texinfo 7.2 pl5321haa1a288_0"}])
        self.assertFalse(doc["finalized_dependencies"]["host"]["resolved"])

    @patch("build.subprocess.run")
    def test_cache_reuse_and_corruption(self, download):
        build.CACHE.mkdir()
        path = build.CACHE / build.TEXINFO
        path.write_bytes(b"abc")
        pin, = [p for p in LOCK["inputs"] if p["url"].endswith("/" + path.name)]
        row = dict(pin, size=3, sha256="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        self.assertEqual(build.inputs({"inputs": [row]}, True), {path.name: row})
        path.write_bytes(b"abd")
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            build.inputs({"inputs": [row]}, True)
        download.assert_not_called()

    def test_kernel_dependency(self):
        package = Path(LOCK["recipes"]["octave"])
        package.write_bytes(b"new")
        dep = {"name": "octave", "fn": package.name, "md5": "old"}
        doc = {"build_configuration": {"channels": ["remote"]}, "recipe": {},
               "finalized_sources": [{"url": "remote"}],
               "finalized_dependencies": {"host": {"resolved": [dep]}, "build": {"resolved": []}}}
        with self.assertRaisesRegex(ValueError, "Unexpected Octave"):
            build.localize(doc, "xeus-octave", None)
        build.localize(doc, "xeus-octave", package)
        self.assertEqual(dep["url"], package.absolute().as_uri())
        self.assertEqual(dep["sha256"], hashlib.sha256(b"new").hexdigest())
        self.assertNotIn("md5", dep)
        self.assertNotIn("remote", json.dumps(doc))

    def test_compiler_wrapper(self):
        build.RUN.mkdir()
        llvm = LOCK["recipes"]["llvm"]
        url = next(p["url"] for p in LOCK["inputs"] if p["url"].endswith("/" + llvm))
        script = f'LLVM_PKG="{llvm}"\nwget --quiet {url.removesuffix(llvm)}$LLVM_PKG\n'
        files = {"build.sh": script.encode()}
        # Stop at the handoff to rattler and inspect the recipe it receives.
        with patch("build.localize"), patch("build.subprocess.run", side_effect=FileNotFoundError):
            with self.assertRaises(FileNotFoundError):
                build.rebuild(LOCK, "octave", ({}, files))
        recipe = build.metadata(build.RUN / LOCK["recipes"]["octave"])["build.sh"].decode()
        wrapper = (build.RUN / "interp-compiler").absolute()
        self.assertIn(f'export EMCC_CFLAGS="$EMCC_CFLAGS --compiler-wrapper={wrapper}"\n', recipe)
        # Observe the invocation without requiring personality(2) in CI.
        tool = Path("setarch")
        tool.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
        tool.chmod(0o755)
        for args, scoped in [
            (["-c", "-olibinterp/octave-value/.libs/mat.o"], True),
            (["-c", "-o", "libinterp/corefcn/a.o"], True),
            (["-Ilibinterp", "-oliboctave/a.o"], False),
            (["libinterp/lib.a", "-olibinterp/.libs/liboctinterp.so"], False),
        ]:
            cmd = ["echo", "two words", *args]
            result = subprocess.check_output([wrapper, *cmd], text=True,
                                             env={"PATH": f"{Path.cwd()}:{os.defpath}"})
            self.assertEqual(result.splitlines(), ["-R", *cmd] if scoped else [" ".join(cmd[1:])])

    def test_manifest(self):
        data = (HERE / "expected.json").read_bytes()
        # SHA-256 of the matching manifests from two clean builds.
        self.assertEqual(hashlib.sha256(data).hexdigest(),
                         "d278417ca4de87dd009149ad7f45cec7280d5782ee74887f088e5c16520d347b")
        expected = json.loads(data)
        self.assertEqual(expected["lockSha256"], build.digest(HERE / "lock.json"))
        runtime = json.loads((VENDOR / "manifest.json").read_bytes())
        self.assertEqual(runtime["lockSha256"], expected["lockSha256"])
        self.assertEqual({k: {"sha256": v["sha256"]} for k, v in runtime["files"].items()}, expected["files"])
        Path("expected.json").write_bytes(data)
        root = build.RUN / "out"
        pins = {root / f: row["sha256"] for f, row in expected["files"].items()}
        for path in pins:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        pins[Path("lock.json")] = expected["lockSha256"]
        for path in pins:
            changed = {**pins, path: "0" * 64}
            with patch("build.digest", changed.__getitem__):
                with self.assertRaisesRegex(ValueError, "expected.json", msg=str(path)):
                    build.finish(root)
                self.assertFalse(Path("out").exists())
                (root / "manifest.json").unlink()
        with patch("build.digest", pins.__getitem__):
            build.finish(root)
        self.assertEqual(Path("out/manifest.json").read_bytes(), data)

    def test_binary_prefix(self):
        self.assertEqual(build.relocate(b"a/build/lib\0b", "/build"), b"a//lib\0" + bytes(5) + b"b")
        with self.assertRaises(ValueError):
            build.relocate(b"/build/unterminated", "/build")

    def test_mount(self):
        tree = build.RUN / "share"
        tree.mkdir(parents=True)
        output = Path("mount.tar.gz")
        for name in ("z", "a"):
            (tree / name).write_bytes(b"abc")
        build.pack("share", output)
        first = output.read_bytes()
        os.utime(tree / "z", (123, 123))
        build.pack("share", output)
        self.assertEqual(first, output.read_bytes())
        self.assertEqual(first[4:8], bytes(4))
        with tarfile.open(output) as tar:
            self.assertEqual(tar.getnames(), ["share", "share/a", "share/z"])
            for m in tar:
                self.assertEqual((m.mtime, m.uid, m.gid), (0, 0, 0))

    def test_library_symlink(self):
        # libz.so in the pinned package is a symlink to a versioned file.
        package = Path("z.tar.bz2")
        row = {"_path": "lib/z", "sha256": hashlib.sha256(b"abc").hexdigest()}
        with tarfile.open(package, "w:bz2") as tar:
            for name, data in [("info/paths.json", json.dumps({"paths": [row]}).encode()), ("lib/z.1", b"abc")]:
                entry = tarfile.TarInfo(name)
                entry.size = len(data)
                tar.addfile(entry, io.BytesIO(data))
            link = tarfile.TarInfo("lib/z")
            link.type = tarfile.SYMTYPE
            link.linkname = "z.1"
            tar.addfile(link)
        build.unpack(package, Path("."), {"lib/z": "out"})
        self.assertEqual(Path("out").read_bytes(), b"abc")


if __name__ == "__main__":
    unittest.main()
