"""Tests for the merge train controller core: python3 -I ci/train/test_train.py (no network, no credentials)."""
import base64
import json
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402
import github  # noqa: E402


def sh(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True,
                          env=dict(os.environ, **build.IDENTITY)).stdout.strip()


class Repo:
    """A tiny repository: master with a.txt and b.txt, and PR heads branched from it."""

    def __init__(self, d):
        self.d = d
        sh(d, "init", "-q", "-b", "master")
        self.write("a.txt", "a\n")
        self.write("b.txt", "b\n")
        self.base = self.commit("base")

    def write(self, path, text):
        p = os.path.join(self.d, path)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w") as f:
            f.write(text)

    def commit(self, msg):
        sh(self.d, "add", "-A")
        sh(self.d, "commit", "-q", "-m", msg)
        return sh(self.d, "rev-parse", "HEAD")

    def pr(self, n, changes):
        sh(self.d, "checkout", "-q", self.base)
        for path, text in changes.items():
            self.write(path, text)
        head = self.commit(f"pr {n}")
        sh(self.d, "update-ref", f"refs/train-src/{n}", head)
        sh(self.d, "checkout", "-q", "master")
        return head


class BuildTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.r = Repo(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def files(self, n):
        return self.changes[n]

    def run_build(self, prs):
        return build.build(self.r.d, self.r.base, prs, self.files, "t1")

    def test_chain_trailer_conflict_and_refused(self):
        self.changes = {1: ["a.txt"], 2: ["a.txt"], 3: ["b.txt"], 4: ["ci/train/x.py"], 5: [".github/workflows/ci.yml"]}
        h1 = self.r.pr(1, {"a.txt": "a1\n"})
        h2 = self.r.pr(2, {"a.txt": "a2\n"})          # conflicts with #1 ahead of it
        h3 = self.r.pr(3, {"b.txt": "b3\n"})
        h4 = self.r.pr(4, {"ci/train/x.py": "x\n"})   # the controller's own code: never landed by the train
        h5 = self.r.pr(5, {".github/workflows/ci.yml": "w\n"})
        c = self.run_build([(1, h1), (2, h2), (3, h3), (4, h4), (5, h5)])
        self.assertEqual([s["pr"] for s in c["steps"]], [1, 3])
        why = {o["pr"]: o["why"] for o in c["left_out"]}
        self.assertIn("conflicts", why[2])
        self.assertIn("never lands", why[4])
        self.assertIn("never lands", why[5])
        # the tip: both changes, the trailer, and its parent the first step's commit
        self.assertEqual(sh(self.r.d, "show", f"{c['tip']}:a.txt"), "a1")
        self.assertEqual(sh(self.r.d, "show", f"{c['tip']}:b.txt"), "b3")
        self.assertIn(f"Train-Base: {self.r.base}", sh(self.r.d, "log", "-1", "--format=%B", c["tip"]))
        self.assertEqual(sh(self.r.d, "rev-parse", f"{c['tip']}^"), c["steps"][0]["commit"])
        self.assertEqual(sh(self.r.d, "rev-parse", f"{c['steps'][0]['commit']}^"), self.r.base)
        # each step's tree is its prefix's tree
        self.assertEqual(sh(self.r.d, "rev-parse", f"{c['steps'][0]['commit']}^{{tree}}"), c["steps"][0]["tree"])

    def test_refused_path_caught_on_the_tree_not_the_file_list(self):
        # (the REST file list caps at 3000 files: a pull request whose list omits ci/train is still caught on its tree)
        self.changes = {1: ["a.txt"]}
        h1 = self.r.pr(1, {"a.txt": "a1\n", "ci/train/evil.py": "x\n"})
        c = self.run_build([(1, h1)])
        self.assertEqual(c["steps"], [])
        self.assertIn("never lands", c["left_out"][0]["why"])

    def test_moved_head_left_out(self):
        self.changes = {1: ["a.txt"]}
        self.r.pr(1, {"a.txt": "a1\n"})
        c = self.run_build([(1, "0" * 40)])
        self.assertEqual(c["steps"], [])
        self.assertEqual(c["left_out"][0]["why"], "head moved")
        self.assertEqual(c["tip"], self.r.base)

    def test_refused_prefixes(self):
        self.assertEqual(build.refused(["ci/train/a", ".github/workflows/x.yml", "ci/pretest/a", "src/x"]),
                         [".github/workflows/x.yml", "ci/train/a"])


class GitHubTest(unittest.TestCase):
    def test_app_jwt_shape(self):
        seen = []

        def sign(digest):
            seen.append(digest)
            return b"sig"
        jwt = github.app_jwt(6066122, sign, now=lambda: 1000)
        head, body, sig = jwt.split(".")
        pad = lambda s: s + "=" * (-len(s) % 4)  # noqa: E731
        self.assertEqual(json.loads(base64.urlsafe_b64decode(pad(head))), {"alg": "RS256", "typ": "JWT"})
        self.assertEqual(json.loads(base64.urlsafe_b64decode(pad(body))), {"iat": 940, "exp": 1540, "iss": "6066122"})
        self.assertEqual(len(seen[0]), 32)
        with self.assertRaises(github.GitHubError):
            github.app_jwt("x", sign)

    def test_network_failures_become_github_errors(self):
        import requests

        class Down:
            def get(self, *a, **k):
                raise requests.ConnectionError("boom secret-ish text")

            def post(self, *a, **k):
                raise requests.ConnectionError("boom")
        g = github.GitHub("o/r", lambda: ("T", 4e9), session=Down())
        with self.assertRaises(github.GitHubError) as e:
            g.get("/x")
        self.assertNotIn("secret-ish", str(e.exception))
        with self.assertRaises(github.GitHubError):
            g.queue_entries()

    def test_empty_or_null_queue(self):
        class R:
            status_code = 200

            def __init__(self, j):
                self.j = j

            def json(self):
                return self.j

        class S:
            def __init__(self, j):
                self.j = j

            def post(self, *a, **k):
                return R(self.j)
        for data in ({"repository": {"mergeQueue": None}}, {"repository": {"mergeQueue": {"entries": {"nodes": []}}}}):
            self.assertEqual(github.GitHub("o/r", lambda: ("T", 4e9), session=S({"data": data})).queue_entries(), [])
        with self.assertRaises(github.GitHubError):
            github.GitHub("o/r", lambda: ("T", 4e9), session=S({"data": None})).queue_entries()

    def test_git_env_keeps_the_token_out_of_argv(self):
        g = github.GitHub("o/r", lambda: ("TOKEN123", 4e9))
        env = g.git_env()
        self.assertEqual(env["GIT_CONFIG_KEY_0"], "http.https://github.com/.extraheader")
        self.assertNotIn("TOKEN123", env["GIT_CONFIG_VALUE_0"])  # base64 inside a header value, not a URL
        self.assertIn(base64.b64encode(b"x-access-token:TOKEN123").decode(), env["GIT_CONFIG_VALUE_0"])


if __name__ == "__main__":
    unittest.main()
