"""Tests for the master promoter: python3 -I ci/train/test_promote.py (no network, no credentials)."""
import importlib
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_train  # noqa: E402,F401  (its requests stand-in, when requests isn't installed)
import github  # noqa: E402

API = github.API
S, M, OLD = "a" * 40, "b" * 40, "c" * 40


class R:
    def __init__(self, status, j):
        self.status_code, self.j = status, j

    def json(self):
        return self.j


class Session:
    """GitHub stand-in: scripted GET answers by path, and every PATCH recorded (and answered as GitHub would)."""

    def __init__(self, routes):
        self.routes, self.gets, self.patches = routes, [], []

    def get(self, url, headers=None, params=None, timeout=None):
        path = url[len(API):]
        self.gets.append((path, params))
        route = self.routes.get(path)
        if callable(route):
            route = route()
        return R(200, route) if route is not None else R(404, {"message": "Not Found"})

    def patch(self, url, headers=None, json=None, timeout=None):
        self.patches.append((url[len(API):], json))
        return R(200, {"ref": "refs/heads/master", "object": {"sha": json["sha"]}})


def run(i, sha, conclusion="success", status="completed", created="2026-12-13T10:00:00Z"):
    return {"id": i, "head_sha": sha, "head_branch": "next", "event": "workflow_dispatch", "status": status,
            "conclusion": conclusion, "created_at": created}


def cmp(status, base, behind=0):
    return {"status": status, "behind_by": behind, "base_commit": {"sha": base}, "files": ["never logged"]}


class PromoteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["TRAIN_STATE_DIR"] = self.tmp.name
        import promote
        self.p = importlib.reload(promote)
        self.cfg = {"repo": "o/r", "promote": {"live": True, "poll": 300}}
        self.routes = {
            "/repos/o/r/actions/workflows/ci.yml/runs": {"workflow_runs": [run(11, S)]},
            "/repos/o/r/actions/workflows/app.yml/runs": {"workflow_runs": [run(21, S)]},
            f"/repos/o/r/compare/master...{S}": cmp("ahead", M),
            f"/repos/o/r/compare/{S}...next": cmp("identical", S),
            "/repos/o/r/git/ref/heads/master": {"ref": "refs/heads/master", "object": {"sha": M}},
        }
        self.s = Session(self.routes)
        self.gh = github.GitHub("o/r", lambda: ("TOKEN123", 4e9), session=self.s)
        self.st = self.p.load_state()

    def tearDown(self):
        self.tmp.cleanup()

    def poll(self):
        return self.p.poll(self.gh, self.cfg, self.st)

    def log(self):
        with open(os.path.join(self.tmp.name, "promote.jsonl")) as f:
            return [json.loads(x) for x in f]

    def test_green_green_promotes_with_the_exact_body(self):
        self.assertEqual(self.poll(), "PROMOTED")
        self.assertEqual(self.s.patches, [("/repos/o/r/git/refs/heads/master", {"sha": S, "force": False})])
        self.assertIs(self.s.patches[0][1]["force"], False)
        e = self.log()[-1]
        self.assertEqual((e["decision"], e["S"], e["master_before"], e["ci_run"], e["app_run"]),
                         ("PROMOTED", S, M, 11, 21))
        # the queries asked for what the docstring says
        ci_params = dict(self.s.gets[0][1])
        self.assertEqual(ci_params, {"branch": "next", "event": "workflow_dispatch", "status": "completed",
                                     "per_page": 10})
        self.assertEqual(self.s.gets[1][1]["head_sha"], S)
        # one promotion per S: the next poll writes nothing
        self.assertEqual(self.poll(), "done")
        self.assertEqual(len(self.s.patches), 1)
        # no token and no response body in the log or the state
        with open(os.path.join(self.tmp.name, "promote.jsonl")) as f:
            text = f.read()
        self.p.save_state(self.st)
        with open(os.path.join(self.tmp.name, "promote-state.json")) as f:
            text += f.read()
        self.assertNotIn("TOKEN123", text)
        self.assertNotIn("never logged", text)

    def test_app_missing_or_in_progress_waits(self):
        self.routes["/repos/o/r/actions/workflows/app.yml/runs"] = {"workflow_runs": [run(22, OLD)]}  # another sha
        self.assertEqual(self.poll(), "wait")
        self.routes["/repos/o/r/actions/workflows/app.yml/runs"] = {
            "workflow_runs": [run(21, S), run(23, S, None, "in_progress", "2026-12-13T11:00:00Z")]}
        self.assertEqual(self.poll(), "wait")
        self.assertEqual(self.s.patches, [])

    def test_app_red_no_promotion(self):
        self.routes["/repos/o/r/actions/workflows/app.yml/runs"] = {"workflow_runs": [run(21, S, "failure")]}
        self.assertEqual(self.poll(), "no")
        self.assertEqual(self.log()[-1]["app"], "failure")
        self.assertEqual(self.s.patches, [])

    def test_ci_red_no_promotion(self):
        self.routes["/repos/o/r/actions/workflows/ci.yml/runs"] = {"workflow_runs": [run(11, S, "timed_out")]}
        self.assertEqual(self.poll(), "no")
        self.assertEqual(self.s.patches, [])

    def test_cancelled_newest_ci_run_is_skipped(self):
        self.routes["/repos/o/r/actions/workflows/ci.yml/runs"] = {"workflow_runs": [
            run(12, OLD, "cancelled", created="2026-12-13T12:00:00Z"), run(11, S)]}
        self.assertEqual(self.poll(), "PROMOTED")
        self.assertEqual(self.s.patches[0][1]["sha"], S)
        # and a newer red run wins over an older green one
        self.routes["/repos/o/r/actions/workflows/ci.yml/runs"] = {"workflow_runs": [
            run(13, OLD, "failure", created="2026-12-13T13:00:00Z"), run(11, S)]}
        self.assertEqual(self.poll(), "no")

    def test_runs_on_another_branch_or_event_dont_count(self):
        other = dict(run(11, S), head_branch="master")
        manual = dict(run(12, S), event="push")
        self.routes["/repos/o/r/actions/workflows/ci.yml/runs"] = {"workflow_runs": [other, manual]}
        self.assertEqual(self.poll(), "wait")

    def test_diverged_or_behind_refused(self):
        for c in (cmp("diverged", M), cmp("behind", M), cmp("ahead", M, behind=2), cmp("weird", M)):
            self.routes[f"/repos/o/r/compare/master...{S}"] = c
            self.assertEqual(self.poll(), "REFUSE")
        self.assertEqual([e["compare"] for e in self.log()], ["diverged", "behind", "other", "other"])
        self.assertEqual(self.s.patches, [])

    def test_identical_does_nothing(self):
        self.routes[f"/repos/o/r/compare/master...{S}"] = cmp("identical", S)
        self.assertEqual(self.poll(), "none")
        self.assertEqual(self.s.patches, [])

    def test_master_moved_between_check_and_write_aborts(self):
        self.routes["/repos/o/r/git/ref/heads/master"] = {"ref": "refs/heads/master", "object": {"sha": OLD}}
        self.assertEqual(self.poll(), "abort")
        self.assertEqual(self.s.patches, [])

    def test_s_not_on_next_refused(self):
        for c in (cmp("diverged", S), cmp("behind", S), cmp("ahead", OLD)):
            self.routes[f"/repos/o/r/compare/{S}...next"] = c
            self.assertEqual(self.poll(), "REFUSE")
        self.assertEqual(self.s.patches, [])

    def test_not_live_never_writes(self):
        for live in (False, "true", 1, None):
            self.cfg["promote"]["live"] = live
            self.assertEqual(self.poll(), "would-promote")
        del self.cfg["promote"]["live"]
        self.assertEqual(self.poll(), "would-promote")
        self.assertEqual(self.s.patches, [])
        self.assertEqual(self.st["promoted"], [])

    def test_failed_write_is_retried_at_most_max_attempts(self):
        def fail(url, headers=None, json=None, timeout=None):
            self.s.patches.append((url[len(API):], json))
            return R(422, {"message": "Update is not a fast forward TOKEN123"})
        self.s.patch = fail
        for _ in range(self.p.MAX_ATTEMPTS):
            self.assertEqual(self.poll(), "ERROR")
        self.assertEqual(self.poll(), "gave-up")
        self.assertEqual(len(self.s.patches), self.p.MAX_ATTEMPTS)
        self.assertTrue(all(b == {"sha": S, "force": False} for _, b in self.s.patches))
        self.assertEqual(self.log()[0]["error"], "PATCH /repos/o/r/git/refs/heads/master: HTTP 422")

    def test_write_answering_another_sha_is_an_error(self):
        self.s.patch = lambda url, **k: R(200, {"ref": "refs/heads/master", "object": {"sha": OLD}})
        self.assertEqual(self.poll(), "ERROR")
        self.assertEqual(self.st["promoted"], [])

    def test_bad_sha_from_the_api_never_reaches_a_write(self):
        self.routes["/repos/o/r/actions/workflows/ci.yml/runs"] = {"workflow_runs": [run(11, "../../refs/x")]}
        self.assertEqual(self.poll(), "wait")
        with self.assertRaises(github.GitHubError):
            self.p.fast_forward_master(self.gh, "o/r", "refs/heads/x")
        self.assertEqual(self.s.patches, [])

    def test_the_only_write_is_master_never_forced(self):
        # (a source check: one patch call in the module, on the constant ref, with the literal force False)
        with open(self.p.__file__) as f:
            src = f.read()
        self.assertEqual(src.count("gh.patch("), 1)
        self.assertIn('gh.patch(f"/repos/{repo}/git/{MASTER_REF}", {"sha": S, "force": False})', src)
        self.assertEqual(self.p.MASTER_REF, "refs/heads/master")
        self.assertNotIn("force\": True", src)
        self.assertNotIn(".post(", src)


class PatchHelperTest(unittest.TestCase):
    def test_patch_errors_never_carry_the_body(self):
        s = Session({})
        s.patch = lambda url, **k: R(422, {"message": "secret-ish body"})
        g = github.GitHub("o/r", lambda: ("T", 4e9), session=s)
        with self.assertRaises(github.GitHubError) as e:
            g.patch("/repos/o/r/git/refs/heads/master", {"sha": S, "force": False})
        self.assertEqual(str(e.exception), "PATCH /repos/o/r/git/refs/heads/master: HTTP 422")

        def down(url, **k):
            raise test_train.requests.ConnectionError("boom secret-ish")
        s.patch = down
        with self.assertRaises(github.GitHubError) as e:
            g.patch("/x", {})
        self.assertNotIn("secret-ish", str(e.exception))

    def test_patch_sends_the_body_and_token(self):
        seen = []

        class S2:
            def patch(self, url, headers=None, json=None, timeout=None):
                seen.append((url, headers["Authorization"], json))
                return R(200, {"ok": 1})
        g = github.GitHub("o/r", lambda: ("T", 4e9), session=S2())
        self.assertEqual(g.patch("/p", {"a": 1}), {"ok": 1})
        self.assertEqual(seen, [(f"{API}/p", "token T", {"a": 1})])


class ConfigTest(unittest.TestCase):
    def test_shipped_config_is_not_live_and_controller_mode_untouched(self):
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")) as f:
            c = json.load(f)
        self.assertEqual(c["promote"], {"live": False, "poll": 300})
        self.assertEqual(c["mode"], "shadow")


if __name__ == "__main__":
    unittest.main()
