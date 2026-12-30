"""Serve web/dist locally as sagebrush.space does, cross-origin isolated
(COOP/COEP, from web/_headers): python3 web/serve.py [port]

Port 0: the system picks a free port, and the server prints it (one line, on
stdout) once it is listening, for a test that starts it and must not race it.

Another built site, with its own _headers (the CoCalc entry's, web/cocalc-entry.mts): SB_DIST=<dir>.

For a test that must see what reaches the server (G-10, web/test-runner.mjs), two optional variables:
  SB_SERVE_LOG=<file>         each request appended as a JSON line: method, path, and its Cookie and Referer
  SB_SERVE_OVERRIDES=<file>   JSON {path: {"file": <a file served instead>} | {"status": 302, "location": <url>}
                              | {"status": <another status>} (an empty body)
                              | {"file": <a file>, "until": <a path>, "hold": "headers" or "body"} (that file, its headers,
                              or the second half of its bytes, only once there is something at the path)
                              | {"bytes": <n>, "hang": <bool>} (n bytes with no Content-Length, then, if hang, it never ends)},
                              read on each request (so a test can change it), for that exact path, query included
Without them it serves as before."""
import http.server, json, os, posixpath, re, sys, time, urllib.parse

# (absolute: the server changes into it, and reads its _headers on each request)
DIST = os.path.abspath(os.environ.get("SB_DIST") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "dist"))

# (whether that is the site's folder, whose first page is the Agents page: web/build.ts SITE_MOVED)
SITE = os.path.exists(os.path.join(DIST, "notebook.html"))

def rules():
    """The rules of web/dist/_headers: [(path pattern, [(header, value)])],
    one per path, the last given (as Cloudflare keeps them); a "! Name" line,
    which detaches a header, as ("!", name)."""
    out, cur = [], None
    try:
        lines = open(os.path.join(DIST, "_headers")).read().splitlines()
    except OSError:
        return [("/*", [("Cross-Origin-Opener-Policy", "same-origin"), ("Cross-Origin-Embedder-Policy", "require-corp")])]
    for line in lines:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line[0].isspace():
            cur = (line.strip(), [])
            out.append(cur)
        elif cur and line.strip().startswith("! "):
            cur[1].append(("!", line.strip()[2:].strip()))
        elif cur and ":" in line:
            k, v = line.strip().split(":", 1)
            cur[1].append((k.strip(), v.strip()))
    return list({p: (p, h) for p, h in out}.values())

def matches(pattern, path):
    """Whether a _headers path matches, as the host has it (web/csp.ts matches): a splat, *, is any
    characters, none too; a placeholder, :name, one or more but '/' (/examples/latex/:slug/)."""
    return re.fullmatch(".*".join(re.sub(r":[A-Za-z]\w*", "[^/]+", re.escape(s)) for s in pattern.split("*")), path) is not None

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".webmanifest": "application/manifest+json",
                      ".wasm": "application/wasm", ".js": "text/javascript"}

    def end_headers(self):
        # the headers web/dist/_headers gives this path (as the site's host applies them)
        # (the path as the file is found by: decoded and normalized, so that
        # no spelling of a path, /%66rame/ say, escapes its rules; HARD-A75-4)
        raw = urllib.parse.unquote(self.path.split("?")[0].split("#")[0])
        path = posixpath.normpath(raw) + ("/" if raw.endswith("/") and raw != "/" else "")
        # (every matching rule in order, as Cloudflare does: its "! Name" lines first, which take away that header
        # as the rules before it gave it (the site-wide /* rule's), then its headers, added to what is left)
        sent = []
        for pattern, headers in rules():
            if matches(pattern, path):
                gone = {v.lower() for k, v in headers if k == "!"}
                sent = [(k, v) for k, v in sent if k.lower() not in gone] + [(k, v) for k, v in headers if k != "!"]
        for k, v in sent:
            self.send_header(k, v)
        super().end_headers()

    def log_message(self, *a):
        pass

    def _record(self):
        log = os.environ.get("SB_SERVE_LOG")
        if log:
            with open(log, "a") as f:
                f.write(json.dumps({"method": self.command, "path": self.path, "cookie": self.headers.get("Cookie"),
                                    "referer": self.headers.get("Referer")}) + "\n")

    def _override(self):
        o = os.environ.get("SB_SERVE_OVERRIDES")
        if not o:
            return False
        try:
            rule = json.load(open(o)).get(self.path)
        except (OSError, ValueError):
            return False
        if not isinstance(rule, dict):
            return False
        if rule.get("status") == 302:
            self.send_response(302)
            self.send_header("Location", rule["location"])
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True
        if isinstance(rule.get("bytes"), int):
            self.close_connection = True
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(self.path.split("?")[0]))
            self.send_header("Connection", "close")
            self.end_headers()
            try:
                left = rule["bytes"]
                while left > 0:
                    n = min(left, 1 << 20)
                    self.wfile.write(b"x" * n)
                    left -= n
                self.wfile.flush()
                if rule.get("hang"):
                    time.sleep(600)
            except OSError:
                pass
            return True
        if isinstance(rule.get("status"), int):
            # (a stub error: never the site's caching headers, so nothing may keep it)
            self.send_response(rule["status"])
            self.send_header("Content-Length", "0")
            self.send_header("Cache-Control", "no-store")
            http.server.SimpleHTTPRequestHandler.end_headers(self)
            return True
        if "file" in rule:
            body = open(rule["file"], "rb").read()

            def hold(what):
                while rule.get("hold") == what and not os.path.exists(rule["until"]):
                    time.sleep(0.05)
            hold("headers")
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(self.path.split("?")[0]))
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body[:len(body) // 2])
                self.wfile.flush()
                hold("body")
                self.wfile.write(body[len(body) // 2:])
            return True
        return False

    def translate_path(self, path):
        # (a public GitHub repository's notebook or folder, /gh/...: the /s/ page, as the site's Worker serves it)
        if urllib.parse.urlsplit(path).path.startswith("/gh/"):
            path = "/s/index.html"
        # (the site's own folder, SB_DIST=web/site/public: the notebook page, /notebook)
        elif SITE and urllib.parse.urlsplit(path).path == "/notebook":
            path = "/notebook.html"
        return super().translate_path(path)

    def _moved(self):
        # (…and /agents/ is sent on to /: web/agents-moved.ts)
        at = urllib.parse.urlsplit(self.path)
        if not (SITE and at.path in ("/agents", "/agents/", "/agents/index.html")):
            return False
        self.send_response(302)
        self.send_header("Location", "/" + ("?" + at.query if at.query else ""))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        http.server.SimpleHTTPRequestHandler.end_headers(self)
        return True

    def do_GET(self):
        self._record()
        if not self._override() and not self._moved():
            super().do_GET()

    def do_HEAD(self):
        self._record()
        if not self._override() and not self._moved():
            super().do_HEAD()

os.chdir(DIST)
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)  # (bound and listening from here)
if port == 0:
    print(server.server_address[1], flush=True)
server.serve_forever()
