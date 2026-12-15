"""Offline controls. No upstream source or compiler required."""
import hashlib
import io
import json
import os
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import build

HERE = Path(__file__).resolve().parent
LOCK = json.loads((HERE / "lock.json").read_bytes())


class BuildTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp.name)

    def test_pins(self):
        sources = json.loads((HERE / "../../web/vendor/octave/sources.json").read_bytes())["sources"]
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
