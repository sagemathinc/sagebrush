"""Tests for the merge train controller core: python3 -I ci/train/test_train.py (no network, no credentials)."""
import base64
import json
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    import requests  # noqa: F401
except ModuleNotFoundError:
    # (the CI runners have no requests; train-1 installs python3-requests. These tests never reach the network: every
    #  GitHub call goes through a fake session, so a stand-in with the names github.py uses is enough here.)
    import types

    requests = types.ModuleType("requests")

    class RequestException(Exception):
        pass

    class ConnectionError(RequestException):  # noqa: A001
        pass

    def _no_network(*a, **k):
        raise RequestException("no network in these tests")

    class Session:
        get = post = patch = _no_network

    requests.RequestException, requests.ConnectionError, requests.Session = RequestException, ConnectionError, Session
    requests.get = requests.post = requests.patch = _no_network
    sys.modules["requests"] = requests
import build  # noqa: E402
import github  # noqa: E402


def sh(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True,
                          env=dict(os.environ, **build.IDENTITY)).stdout.strip()


class Repo:
    """A tiny repository: master with a.txt and b.txt, and PR heads branched from it."""

    def __init__(self, d):
        self.d = d
        os.makedirs(d, exist_ok=True)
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

    def run_build(self, prs):
        return build.build(self.r.d, self.r.base, prs, "t1")

    def test_chain_trailer_conflict_and_refused(self):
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
        # (checked on the fetched head's own diff, never on an API file list that may describe a newer revision)
        h1 = self.r.pr(1, {"a.txt": "a1\n", "ci/train/evil.py": "x\n"})
        c = self.run_build([(1, h1)])
        self.assertEqual(c["steps"], [])
        self.assertIn("never lands", c["left_out"][0]["why"])

    def test_conflict_names_and_git_errors(self):
        h1 = self.r.pr(1, {"a.txt": "a1\n", "img.bin": "\x00one\n"})
        h2 = self.r.pr(2, {"a.txt": "a2\n", "img.bin": "\x00two\n"})
        c = self.run_build([(1, h1), (2, h2)])
        self.assertEqual(sorted(c["left_out"][0]["files"]), ["a.txt", "img.bin"])   # (only paths, no git messages)
        # an unrelated history: a git error, not a conflict
        sh(self.r.d, "checkout", "-q", "--orphan", "lonely")
        sh(self.r.d, "rm", "-rfq", ".")
        self.r.write("z.txt", "z\n")
        z = self.r.commit("unrelated")
        sh(self.r.d, "update-ref", "refs/train-src/3", z)
        sh(self.r.d, "checkout", "-q", "master")
        c = self.run_build([(3, z)])
        self.assertIn("git error", c["left_out"][0]["why"])

    def test_missing_ref_is_not_fetched(self):
        h1 = self.r.pr(1, {"a.txt": "a1\n"})
        c = self.run_build([(9, "1" * 40), (1, h1)])
        self.assertEqual(c["left_out"][0]["why"], "not fetched")
        self.assertEqual([s["pr"] for s in c["steps"]], [1])

    def test_moved_head_left_out(self):
        self.r.pr(1, {"a.txt": "a1\n"})
        c = self.run_build([(1, "0" * 40)])
        self.assertEqual(c["steps"], [])
        self.assertEqual(c["left_out"][0]["why"], "head moved")  # (a ref exists, at another commit)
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

    def test_check_run_binds_app_id_and_exact_head(self):
        sha = "a" * 40

        class R:
            status_code = 200

            def json(self):
                return {"check_runs": [
                    {"id": 1, "app": {"id": 999, "slug": "sagebrush-pretest"}, "head_sha": sha, "started_at": "3"},
                    {"id": 2, "app": {"id": 6050750, "slug": "x"}, "head_sha": "b" * 40, "started_at": "4"},
                    {"id": 3, "app": {"id": 6050750, "slug": "sagebrush-pretest"}, "head_sha": sha, "started_at": "1"},
                    {"id": 4, "app": None, "head_sha": sha, "started_at": "5"}]}

        seen = []

        class S:
            def get(self, *a, **k):
                seen.append(k.get("params"))
                return R()
        g = github.GitHub("o/r", lambda: ("T", 4e9), session=S())
        self.assertEqual(g.check_run(sha, "pretest", 6050750)["id"], 3)   # (not the slug impostor or the other head)
        self.assertEqual(seen[0]["app_id"], 6050750)                      # (and asked of GitHub server-side)
        self.assertIsNone(g.check_run(sha, "pretest", 7))

    def test_git_env_keeps_the_token_out_of_argv(self):
        g = github.GitHub("o/r", lambda: ("TOKEN123", 4e9))
        env = g.git_env()
        self.assertEqual(env["GIT_CONFIG_KEY_0"], "http.https://github.com/.extraheader")
        self.assertNotIn("TOKEN123", env["GIT_CONFIG_VALUE_0"])  # base64 inside a header value, not a URL
        self.assertIn(base64.b64encode(b"x-access-token:TOKEN123").decode(), env["GIT_CONFIG_VALUE_0"])


class FakeGH:
    """GitHub stand-in for the controller: a fixed queue, scripted check runs, and no credential."""

    def __init__(self, queue, runs=None):
        self.queue, self.runs, self.check_error = queue, runs or {}, None

    def queue_entries(self, n):
        return self.queue

    def check_run(self, sha, name, app_id):
        if self.check_error:
            raise github.GitHubError("check-runs: HTTP 503")
        return self.runs.get((sha, app_id))

    def pr_state(self, n):
        return "open", False

    def git_env(self):
        return {}


class ControllerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = self.tmp.name
        self.src = Repo(os.path.join(d, "src"))
        self.h1 = self.src.pr(1, {"a.txt": "a1\n"})
        self.remote = os.path.join(d, "remote.git")
        subprocess.run(["git", "clone", "-q", "--bare", self.src.d, self.remote], check=True)
        sh(self.remote, "update-ref", "refs/pull/1/head", self.h1)
        os.environ["TRAIN_STATE_DIR"] = os.path.join(d, "state")
        os.makedirs(os.environ["TRAIN_STATE_DIR"])
        import importlib
        import controller
        self.c = importlib.reload(controller)
        self.cfg = {"mode": "shadow", "repo": "o/r", "remote": self.remote, "pretest_app_id": 6050750}

    def tearDown(self):
        self.tmp.cleanup()

    def branches(self):
        return sh(self.remote, "for-each-ref", "--format=%(refname)", "refs/heads/train")

    def ledger(self):
        with open(os.path.join(os.environ["TRAIN_STATE_DIR"], "ledger.jsonl")) as f:
            return [json.loads(x) for x in f]

    def test_candidate_result_from_the_pretest_app_only_then_cleanup(self):
        gh = FakeGH([(1, self.h1, "QUEUED"), (2, "2" * 40, "UNMERGEABLE")])
        st = self.c.load_state()
        self.c.poll(gh, self.cfg, st)
        cand = st["inflight"]
        self.assertEqual(cand["status"], "pushed")
        self.assertIn(f"refs/heads/train/{cand['id']}", self.branches())
        self.assertEqual(cand["left_out"][-1]["why"], "UNMERGEABLE in GitHub's queue")
        # a same-name check from another App doesn't count
        gh.runs[(cand["tip"], 1234)] = {"status": "completed", "output": {"text": '{"outcome": "green"}'}}
        self.c.poll(gh, self.cfg, st)
        self.assertIsNotNone(st["inflight"])
        summary = "- outcome: red\n- jobs: 1 fail, 0 missing, 9 pass\n- fail: node-tests-1"
        gh.runs[(cand["tip"], 6050750)] = {"status": "completed", "output": {"summary": summary, "text": None}}
        self.c.poll(gh, self.cfg, st)
        self.assertIsNone(st["inflight"])
        res = [e for e in self.ledger() if e["event"] == "result"][0]
        self.assertEqual((res["outcome"], res["fail"], res["queue"]), ("red", ["node-tests-1"], {"1": "open"}))
        self.assertEqual(self.branches(), "")

    def test_restart_after_push_resumes_and_timeout_beats_a_failing_check_api(self):
        gh = FakeGH([(1, self.h1, "QUEUED")])
        st = self.c.load_state()
        self.c.start_candidate(gh, self.cfg, st)
        st2 = self.c.load_state()           # (saved as "pushing" before the push; the push itself happened)
        st2["inflight"]["status"] = "pushing"
        self.c.poll(gh, self.cfg, st2)
        self.assertEqual(st2["inflight"]["status"], "pushed")
        st2["inflight"]["pushed_at"] -= self.c.TIMEOUT + 1
        gh.check_error = True
        self.c.poll(gh, self.cfg, st2)
        self.assertIsNone(st2["inflight"])
        self.assertIn("timeout", [e["event"] for e in self.ledger()])
        self.assertEqual(self.branches(), "")

    def test_read_result_forms(self):
        self.assertEqual(self.c.read_result({"output": {"text": '{"outcome": "green", "jobs": {}}'}})["outcome"], "green")
        self.assertEqual(self.c.read_result({"output": {"text": "null"}})["outcome"], None)
        self.assertEqual(self.c.read_result({"output": None})["outcome"], None)
        r = self.c.read_result({"output": {"summary": "- outcome: red\n- missing: a, b and 3 more"}})
        self.assertEqual(r["missing"], ["a", "b"])


if __name__ == "__main__":
    unittest.main()
