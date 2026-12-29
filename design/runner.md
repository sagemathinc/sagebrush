# The runner: Python where an escape gets nothing

*Status: the default on the notebook page and on boards, and the only way the shared-collection page runs code. The interpreter in it has no network at all. Every notebook and board browser suite passes with it. It still runs from a path of sagebrush.space; the user-content domain comes next.*

## Why

Python compiled to JavaScript runs in a Web Worker. Without the runner, that worker has the page's origin. Any escape from Python's sandbox into JavaScript (design/security.md lists those found and fixed) would get that origin's power:
- the IndexedDB holding every notebook, board and file kept in the browser;
- requests to any site;
- in an embed, the host site's origin.

The runner moves the interpreter somewhere with **no storage, no page and no network**.

## How

`RunnerWorker` (web/notebook/runner-worker.js) is a drop-in for `new Worker("sagebrush-worker.js")`. `WorkerKernel`, the notebook, boards and the console don't change.

1. **The frame.** It adds a hidden `<iframe sandbox="allow-scripts">` (no `allow-same-origin`) showing web/runner/index.html. The frame's origin is opaque: no cookies, no IndexedDB, no localStorage, and no access to the page. The first thing the frame's page does is tell the page it is there (`{sagebrushRunnerHere: 1}`).
2. **The worker.** The page fetches `sagebrush-worker.js` itself and sends its text with one message carrying a `MessagePort`. The frame starts it as a classic worker from a `blob:` URL. (Chrome refuses a *module* worker from a `blob:` in an opaque origin, and the bundle has no imports or exports.)
   - **WebKit** (Safari, and iOS browsers built on it) refuses any `blob:` worker in this frame, under its Cross-Origin-Embedder-Policy ("Worker load was blocked by Cross-Origin-Embedder-Policy"). There the frame starts a `data:` worker instead: a few lines that run the first message they get (the interpreter's text) by indirect `eval`, so the bundle's own handler takes every message after it.
   - The frame picks `data:` at once in WebKit (by the same test as web/notebook/runner-browser.js). Elsewhere it uses `data:` only when the `blob:` worker fails before its first message: page messages sent until then are kept, and given to the `data:` worker.
   - The `data:` worker has an opaque origin of its own and inherits the frame's CSP. The broker's shared memory, which the frame makes, works in it.
   - **WebKit 27.2** says that a `data:` worker isn't cross-origin isolated, and refuses to send memory that the worker makes. The interpreter then shares none of its own: Stop restarts it (its variables are gone), and nothing that waits on such memory is there (`input()`, a file channel onto the page). In WebKit 26.0 these work.
3. **No network.** The runner's Content-Security-Policy (web/csp-policy.mts, `runnerPolicy`), which its worker inherits (`blob:` or `data:`), is:
   - `default-src 'none'`;
   - scripts: its inline script by hash, `blob:`, `'unsafe-eval'` (compiled Python, and WebKit's `data:` worker's start) and `'wasm-unsafe-eval'`;
   - workers: `blob:` and `data:` (WebKit's) only;
   - **`connect-src 'none'`.**
4. **Files the interpreter needs** (its engine, its precompiled library, the files of a shared collection it was told to mount) are fetched by the page and handed over:
   - the worker asks the frame;
   - the page fetches, but only those files: its own interpreter files, and URLs it mounted;
   - the frame copies the bytes, a 4 MB chunk at a time, into a SharedArrayBuffer while the worker waits on `Atomics.wait`. Python's file reads are synchronous.
   - The worker still checks each file's SHA-256.
5. **Relaying.** Other messages go page ↔ frame ↔ worker.
6. **Stop.** The interrupt flag stays in the frame, which is cross-origin isolated (`allow="cross-origin-isolated *"`, since its origin is opaque, and the site's COOP/COEP). The page asks for Stop by message. KeyboardInterrupt keeps the variables. In WebKit 27.2 the frame's worker can't give the frame its shared memory: there Stop starts a new interpreter, which the button says before it is pressed (web/notebook/stop-guard.js); `input()` says it can't ask; and a cocalc.ai project's files are refused in words, which the page says before anything runs (web/worker.ts, web/notebook/runner-pill.js). The worker's shared progress slots (its `ready` message's `progress`) stay in the frame too: the frame forwards `ready` without them, since a SharedArrayBuffer can't cross to the page.
7. **input().** A run that calls `input()` posts `{id, input: {prompt, max, key}, buffer}` and waits on `buffer` (web/worker.ts's `stdin`):
   - **The buffer:** Int32 `[0]` is the state (0 waiting, 1 a line, 2 end of input) and `[1]` the line's length in bytes; the UTF-8 bytes follow. It is the answer's own SharedArrayBuffer, not the interrupt flag.
   - **The buffer stays in the frame**, like the interrupt flag: the frame keeps it by the request's `key` with its run's id, and forwards the question to the page without it.
   - **The page answers by message:** `{runnerInput: id, key, text}`, where `text` is the line, or null for end of input. The frame writes the line (cut to fit, at a character's boundary) only to the open request with that key and run, and only once.
   - **A request is over** when it is answered, when its run asks another question or ends, and on a Stop. An answer to a request that is over writes nothing: a line typed into a field from before a caught KeyboardInterrupt can't fill the next `input()`. The key is the worker's random tag and a count, so an answer meant for a previous worker matches nothing either.
   - **A Stop wins** over an answer that arrives during the same wait (src/stdin-wait.ts). The page's kernel retires the question's reply on the same events, and the notebook removes its field then.

**Not a secure context.** The worker in the opaque frame has no `crypto.subtle`, so it checks hashes with the synchronous SHA-256 in src/runtime/sha256.ts.

**Where it is used:**
- **Always** on the shared-collection page (someone else's code), with no fallback.
- **By default** on the notebook page and on boards, where the page is cross-origin isolated and not the desktop app. There, a plain worker is used instead only if the frame's page can't be had (below). `?runner=0` turns the runner off, on a loopback host only (for tests): on the site, a link could add it to someone else's code, which would then run with the site's origin, its storage and its sign-in cookie.

- **On the Agents page** (the site's front page), under the same conditions as on the notebook page (web/notebook/page-kernel.ts): the notebooks beside a chat, this browser's and those of another place whose Python runs in this browser, their Console, and the agents' own Python (`run_python`, `notebook_check`), whose files below `/cloud` the page answers through the frame. The frame's address is the site's, whether the page is `/` or `/agents/`.
- **Not in the Terminal's commands and the 3D view** yet. scripts/test-plain-workers.mjs has every place that starts an interpreter outside the frame, in the sources and in the built files.

**When a plain worker is used** (`fallback`, for the person's own notebooks and boards; the shared-collection page's runs nothing):
- **The frame's page can't be had.** Offline, a service worker doesn't serve a sandboxed frame. Either an error page loads in its place, which says nothing in the 3 s after it was sent the interpreter; or, in WebKit and Firefox, whose frame then has no load event, nothing has loaded after 5 s and the page's own request for the frame's page fails. The page shows "Running without the sandbox (offline)" while such an interpreter runs (web/notebook/runner-pill.js). While the browser says it is offline, the next interpreters are plain at once; online, each tries the runner anew. The run that finds out that the frame can't be had isn't run, and says so (the person presses Run again); where the frame before it couldn't be had either, their run goes on in the plain interpreter, so that isn't asked of them after every restart.
- **Only for a person's own Run.** An agent's Python (`run_python`, `notebook_check`) never runs outside the frame: each call is answered "not run", with why and what helps, where the frame's page can't be had and where the page isn't cross-origin isolated (web/notebook/page-worker.js agentWorker). A notebook isn't run for an agent either, by its `run_notebook` or once by itself as the agent has made it, where its interpreter is a plain one or would be (web/notebook/page-kernel.ts `agent`). A person's Run of a notebook that isn't their own is asked about first on the Agents page. By design without the frame: the desktop app, and `?runner=0` on a loopback host.
- **Never otherwise.** Once the frame's page is there, nothing leads to a plain worker:
  - **An error** before the interpreter's first word (a missing ability, a script that can't be had): the page says it, and what waits, or is asked later, is answered as not run. A cell keeps the output it had.
  - **Slow:** the interpreter's download and its start have no time limit, as a slow line or computer can't be told from a stuck one. The status says "Python is starting…" after 3 s, and Stop ends the wait and starts a new interpreter.
  - **A frame that doesn't load though its page can be had** (something in the browser refuses it): said after 30 s more, as an error.
- **Builds that don't match** (a page of one build and a runner page of another, kept by the browser): an older runner page doesn't say it is there, but answers at once when it is sent the interpreter, and the 3 s begin only then. A page of an older build ignores the new word. An interpreter's script older than its page, in a cocalc.ai project and without shared memory, doesn't say that it reaches none of the project's files: the page runs nothing in it, and says to reload (web/index.html projectMayRun). A newer script beside an older page refuses each operation on them in words.

## Measured

In Playwright's WebKit (web/share/test-runner-engines.mjs, in CI's webkit job), from inside each runner's `data:` worker:
- the origin is `null`;
- fetch fails, of the site's pages, its files and elsewhere, as do a WebSocket, IndexedDB and `importScripts` of a site script;
- the same probe in the page's own worker finds the site, its files, IndexedDB and the script, so the probe can tell;
- a browser that doesn't say it is WebKit gets the `blob:` worker first, refused, and then the `data:` one, which runs the notebook.
- Mutants: with `connect-src *` the worker fetches the site's files; without `data:` in `worker-src`, or without the frame's `data:` start, nothing runs.

In headless Chromium (web/test-runner.mjs):
- **Startup:** about 300 ms to ready, against about 265 ms without the runner, so about 35 ms more.
- **Isolation:** from inside the frame and inside its worker:
  - the origin is `null`;
  - localStorage and IndexedDB fail;
  - there's no parent document;
  - fetches elsewhere fail, as do the site's pages and WebSockets;
  - Sagebrush's static files load;
  - each blocked attempt is a CSP report.
- **The test discriminates:** without `?runner`, the same probes find the page's origin and its storage.

## Next

1. **Bound every message from the runner** on the page side: everything from the runner is untrusted. Outputs already are (design/security.md, rules 1–4).
2. **The user-content domain** (the pending `runOrigin` in `web/content-domains.mts`): a second wall. A different site adds process isolation and partitions the HTTP cache. This needs:
   - the page's `frame-src` widened to it;
   - the runner's `frame-ancestors` set to the sites that may embed it.
3. **Startup without V8's code cache:** a `blob:` worker compiles its script afresh each time. It is about 330 ms to ready, against 165 ms for a plain worker.
4. **Then the attribute-read backstop** (`SAGEBRUSH_HARDENED`) can default off: the runner contains what it was guarding against.
