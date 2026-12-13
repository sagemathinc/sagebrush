"""The merge train's GitHub access (design: merge-train-step2.md, sections 7 and 12).

The credential path, all on train-1 and never logged or stored:
  1. train-lander's own access token, from the VM's metadata server (no JSON key exists);
  2. an App JWT (RS256) signed by Cloud KMS asymmetricSign with the landing App's key, which never leaves KMS;
  3. an installation token for this repository, minted when needed and kept in memory until shortly before it expires,
     scoped to what the caller's mode needs (shadow: contents write for train/* branches, pull requests read).
Only this module talks to GitHub with a credential. Errors say a fixed text and a status, never a response body.
"""
import base64
import calendar
import hashlib
import json
import time

import requests

API = "https://api.github.com"
KMS = "https://cloudkms.googleapis.com/v1"
METADATA = "http://metadata.google.internal/computeMetadata/v1"


class GitHubError(Exception):
    pass


def b64url(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def metadata_token(session=requests):
    r = session.get(f"{METADATA}/instance/service-accounts/default/token", headers={"Metadata-Flavor": "Google"},
                    timeout=10)
    if r.status_code != 200:
        raise GitHubError(f"metadata token: HTTP {r.status_code}")
    return r.json()["access_token"]


def kms_signer(key_version, session=requests, token=metadata_token):
    """sign(digest bytes) -> signature bytes, by KMS asymmetricSign over a SHA-256 digest."""
    def sign(digest):
        r = session.post(f"{KMS}/{key_version}:asymmetricSign", timeout=20,
                         headers={"Authorization": f"Bearer {token()}"},
                         json={"digest": {"sha256": base64.b64encode(digest).decode()}})
        if r.status_code != 200:
            raise GitHubError(f"KMS sign: HTTP {r.status_code}")
        return base64.b64decode(r.json()["signature"])
    return sign


def app_jwt(app_id, sign, now=time.time):
    if not str(app_id).isdigit():
        raise GitHubError("the App id is a number")
    t = int(now())
    head = b64url(json.dumps({"alg": "RS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = b64url(json.dumps({"iat": t - 60, "exp": t + 540, "iss": str(app_id)}, separators=(",", ":")).encode())
    data = f"{head}.{body}"
    return f"{data}.{b64url(sign(hashlib.sha256(data.encode()).digest()))}"


class GitHub:
    """Installation-token client for one repository. `token_source` is a callable returning (token, expires_epoch);
    tests pass a fake one."""

    def __init__(self, repo, token_source, session=None):
        self.repo, self.token_source = repo, token_source
        self.s = session or requests.Session()
        self._tok, self._exp = None, 0

    @classmethod
    def for_app(cls, repo, app_id, installation_id, key_version, permissions):
        sign = kms_signer(key_version)

        def source():
            jwt = app_jwt(app_id, sign)
            r = requests.post(f"{API}/app/installations/{int(installation_id)}/access_tokens", timeout=20,
                              headers={"Authorization": f"Bearer {jwt}", "Accept": "application/vnd.github+json"},
                              json={"repositories": [repo.split("/")[1]],
                                    "permissions": dict(permissions)})
            if r.status_code != 201:
                raise GitHubError(f"installation token: HTTP {r.status_code}")
            j = r.json()
            exp = calendar.timegm(time.strptime(j["expires_at"], "%Y-%m-%dT%H:%M:%SZ"))
            return j["token"], exp
        return cls(repo, source)

    def token(self):
        if not self._tok or time.time() > self._exp - 300:
            self._tok, self._exp = self.token_source()
        return self._tok

    def _h(self):
        return {"Authorization": f"token {self.token()}", "Accept": "application/vnd.github+json"}

    def get(self, path, **params):
        what = f"GET {path.split('?')[0]}"
        try:
            r = self.s.get(f"{API}{path}", headers=self._h(), params=params, timeout=30)
            if r.status_code != 200:
                raise GitHubError(f"{what}: HTTP {r.status_code}")
            return r.json()
        except (requests.RequestException, ValueError) as e:
            # (a network failure or an unreadable body: its class only, never its text)
            raise GitHubError(f"{what}: {type(e).__name__}") from None

    def patch(self, path, body):
        """PATCH one JSON body; the same error handling as get (a fixed text and a status, never a response body).
        Its one caller is promote.py's fast-forward of refs/heads/master."""
        what = f"PATCH {path.split('?')[0]}"
        try:
            r = self.s.patch(f"{API}{path}", headers=self._h(), json=body, timeout=30)
            if r.status_code != 200:
                raise GitHubError(f"{what}: HTTP {r.status_code}")
            return r.json()
        except (requests.RequestException, ValueError) as e:
            raise GitHubError(f"{what}: {type(e).__name__}") from None

    def graphql(self, query, **variables):
        try:
            r = self.s.post(f"{API}/graphql", headers=self._h(), json={"query": query, "variables": variables},
                            timeout=30)
            j = r.json() if r.status_code == 200 else None
        except (requests.RequestException, ValueError) as e:
            raise GitHubError(f"graphql: {type(e).__name__}") from None
        if not isinstance(j, dict) or "errors" in j or not isinstance(j.get("data"), dict):
            raise GitHubError(f"graphql: HTTP {r.status_code}")
        return j["data"]

    def queue_entries(self, first=20):
        q = """query($o:String!,$n:String!,$k:Int!){repository(owner:$o,name:$n){mergeQueue(branch:"master"){
               entries(first:$k){nodes{position state pullRequest{number headRefOid}}}}}}"""
        o, n = self.repo.split("/")
        mq = (self.graphql(q, o=o, n=n, k=first).get("repository") or {}).get("mergeQueue")
        nodes = ((mq or {}).get("entries") or {}).get("nodes") or []   # (no queue, or an empty one: no entries)
        return [(x["pullRequest"]["number"], x["pullRequest"]["headRefOid"], x["state"])
                for x in sorted(nodes, key=lambda x: x["position"])]

    def pr_state(self, number):
        """(state, merged) of a pull request, for the ledger's queue outcome."""
        j = self.get(f"/repos/{self.repo}/pulls/{int(number)}")
        return j.get("state"), bool(j.get("merged"))

    def check_run(self, sha, name, app_id):
        """The latest check run `name` on exactly sha posted by the App with id `app_id`, or None. Bound by the App's
        numeric id (a slug can be taken by another App) and by head_sha (the API can list runs whose head differs):
        the pretest flip condition F1 (the pretest security re-review, Dec 5)."""
        # (app_id is filtered server-side too, so other Apps' same-name runs can't crowd the one page out)
        runs = self.get(f"/repos/{self.repo}/commits/{sha}/check-runs", check_name=name, app_id=int(app_id),
                        per_page=50)["check_runs"]
        runs = [r for r in runs if (r.get("app") or {}).get("id") == int(app_id) and r.get("head_sha") == sha]
        return max(runs, key=lambda r: r.get("started_at") or "") if runs else None

    def git_env(self):
        """Environment for one `git push` with the installation token: carried in GIT_CONFIG_* (never in argv or a
        URL), as an http.extraHeader for github.com only."""
        basic = base64.b64encode(f"x-access-token:{self.token()}".encode()).decode()
        return {"GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
                "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {basic}", "GIT_TERMINAL_PROMPT": "0"}
