# Fallback runtimes: what turning them on by default needs · 2026-12-18

This audit asks one question: what has to change before the `?fallback-runtimes` gate can be removed, so that the
notebook and board language menus offer the fallback runtimes to everyone. It covers the two runtimes implemented on
master, "Python (CPython)" and "R (GNU R)". GNU Octave ("MATLAB (GNU Octave)") is not yet integrated at the cited
master, so its integration is a separate prerequisite, outside this audit. Parity of the runtimes themselves (file
I/O, error types, rich display) is ranked separately in the CPython scoreboard's parity list (`gaps.md`, which lands
with the scoreboard and is not yet on master); this file covers everything around them.

**Given** (decisions, not re-opened here): the runtimes stay *explicit*. A person chooses one in the menu, and nothing
switches to one by itself. Runtimes are pinned and hash-checked. Wrong-but-silent output is never acceptable.
"Default-on" therefore means only that the menu offers them without the gate; choosing one stays explicit. Anything
beyond that, such as suggesting CPython when a cell imports a package Sagebrush lacks, is a product question and is
listed at the end, not ranked.

**Reading the table.** *Impact* is what a person who chooses a fallback language today runs into, worst first.
*Effort* is S (under a day), M (a few days) or L (a week or more), for one agent. Owners are roles:
*runtimes* (the fallback runtimes and their frame), *offline* (the service worker and the size budget), *classroom*
(course flows), *apps* (the desktop and mobile builds), and *product* for wording and rulings.

Code references are to master at `5b7d6fe3` (2026-12-18).

## Ranked gaps

| # | Gap | Who hits it | Impact | Owner | Effort |
|---|---|---|---|---|---|
| 1 | No offline use: the runtimes always come from third-party CDNs, and nothing the service worker keeps reaches the sandboxed runtime frame | Anyone offline, on a train or in a lab with a flaky network, after having used the runtime before | Cells fail on a repeat visit that worked yesterday | offline + runtimes | L |
| 2 | Blocked CDN gives a raw error and no way forward | Schools and companies that filter `cdn.jsdelivr.net` or `webr.r-wasm.org` | Every cell fails with a URL and an HTTP or network error | runtimes | M (after #1: S) |
| 3 | A failed load sticks until an interrupt (`i i`), a restart or a reload, and the message doesn't say so | Anyone whose first load hit a transient network error | Every later run repeats "couldn't start"; the toolbar Stop button that would clear it is hidden while idle | runtimes | S |
| 4 | A stalled download waits forever | Slow or filtering networks that accept the connection and never finish | The cell's timer keeps counting ("running… 0.3 s" and up) with no time-out, and nothing says a download is stuck | runtimes | S |
| 5 | Out-of-memory isn't recognised | Large arrays or data frames, small devices (phones, Chromebooks) | The runtime dies or raises a non-`MemoryError` error; no message says what happened or what to do | runtimes | M |
| 6 | The notebook menu shows two "Python"s and two "R"s with no guidance before choosing | Every new user, especially students | People pick the wrong one, then hit missing features or slow loads | product (naming) + runtimes (UI) | S to M |
| 7 | The desktop and mobile apps don't ship the runtimes | App users | Once on by default, the menu would offer languages whose cells fail "available on the website only" | runtimes + apps | S (hide) / L (ship) |
| 8 | Embedded use (LMS / LTI iframe): the runtime frame refuses to load under another site | Courses that embed notebooks in an LMS | The runtime never starts ("couldn't start: its page didn't answer"); once that is fixed, Stop and R's start time may still suffer without cross-origin isolation | runtimes + classroom (measure) | M |
| 9 | Downloads are outside the size budget | Everyone on metered or slow connections | Unbudgeted cold cost: about 6.5 MB for CPython before any package (pending on master), more for packages and R | offline | S to M |
| 10 | Loading isn't announced to assistive technology | Screen-reader users | Download progress isn't announced: the cell's time slot shows a loading label or a running timer, and neither is a live region | runtimes | S |
| 11 | Classroom handouts and grading are unverified with a fallback mode | Instructors and students | Unknown: a handout saved in CPython mode should reopen in it, but the read-only share viewer and any autograding path haven't been checked | classroom | M |

### 1. No offline use

The frame fetches each runtime from its CDN at a pinned version (`web/fallback/index.html`, `PIN`;
`web/csp-policy.mts` `FALLBACK_SOURCES`). The service worker handles same-origin requests only
(`web/sw.js`: `if (url.origin !== scope.origin) return;`), and the frame is an opaque origin, so nothing of a runtime
is ever kept for offline use. The CPython scoreboard measures a repeat visit re-downloading about 6.5 MB (pending
on master, with the scoreboard). Offline, the first cell fails.

Serving the files from our own origin alone does not fix this. The runtime frame is sandboxed without `allow-same-origin`, so its requests
are not served by the page's service worker: with such a file in the cache and the network returning 503, the
page and an ordinary iframe get the cached copy (200), while the sandboxed frame reaches the network and gets the 503.
The frame page itself has the same problem.

*Fix:* serve them from `/vendor/<runtime>/<version>/` on our own origin (the Dec 13 decision), each file checked at build time, which
also closes the gap of runtime files fetched without a hash. *And* add a delivery path that crosses the sandbox
boundary: the page, which the service worker does serve, reads the frame page and the runtime files from its cache and
hands their bytes to the frame (the frame already imports its entry module from checked bytes through a `blob:` URL),
or an equivalent mechanism chosen by the runtimes and offline owners. Cache the files on demand, once a person chooses
the language, not in the shell, so people who never use them don't pay for them.

### 2. Blocked CDN

When a host is blocked, `checked()` throws either `"<url>: HTTP <status>"` or the browser's network error, and the
kernel prints `"Python (CPython) couldn't start: <that text>"` in every waiting cell
(`web/notebook/fallback-kernel.js`, `heard`, `t: "failed"`). Nothing says that a network filter is the likely cause,
or what still works: Sagebrush's own Python and R don't need the download.

*Fix:* map network-level failures to one plain message, for example: *"Python (CPython) is downloaded from
cdn.jsdelivr.net, which this network blocked. Sagebrush's own Python mode works without it."* Serving the files from our own origin (#1) removes
most of this case, since the files then come from the same host as the page.

### 3. A failed load sticks

Once a frame has failed, `f.failed` is set and every later run prints the same failure (`fallback-kernel.js`,
`run`). Running a cell again reuses the failed frame. What clears it: the notebook's interrupt (`i i` in command
mode), which restarts the idle interpreter underneath and drops the fallback frame; a kernel restart (`restart()`:
the notebook's restart command, a history recompute, an evicted interpreter); or a page reload. The toolbar's Stop
button, the obvious thing to try, is hidden while nothing runs. A transient network error therefore looks permanent,
and nothing tells the person how to retry.

*Fix:* on the next run after a failure, drop the failed frame and try again (at most once per run), or add a
"Retry" action to the failure message.

### 4. A stalled download waits forever

The kernel's only timer is `silentMs` (15 s), which waits for the frame page's *first* message. The first
`loading` message clears it, and after that nothing limits how long the download may take. With a connection that
stays open without finishing, a cell on a cold start switches to `running… 0.3 s` and keeps counting; after the
language has been warmed up, the loading label may not appear at all. Either way nothing says that a download is
stuck, and there is no progress (bytes or percentage).

*Fix:* a per-stage time-out with a clear failure (which then feeds #3's retry), and progress in the loading text.

### 5. Out-of-memory

Neither the frame nor the kernel recognises memory exhaustion. In the scoreboard, a too-large array raises
`ValueError` where CPython raises `MemoryError` (pending on master, with the scoreboard). When the WebAssembly heap can't grow, the
runtime may abort or the tab may crash, and nothing says that memory was the cause. Phones and low-end
Chromebooks reach this limit far sooner than a desktop.

*Fix:* catch WebAssembly allocation failures and runtime aborts in the frame and report *"ran out of memory in this
browser tab"*. Restart the runtime cleanly afterwards, as a Stop that times out
does, and mark outputs stale. Measure the practical limits on a phone and a Chromebook and state them in the docs.

### 6. Naming and choosing

The two menus differ. The notebook's language menu would show "Python" next to "Python (CPython)" and "R" next to
"R (GNU R)", and its long titles (`FALLBACK_TITLES`) appear as the select's tooltip only for the language already
chosen. The board's language buttons already carry explanatory tooltips on the unselected CPython and GNU R buttons,
and the board has no separate native R option. In the notebook, a student told to "use Python" has no way to know
which one, and nothing explains the cost of choosing CPython: the download, a slower first run, and the parity gaps.

*Fix (needs a product ruling on the wording):* group the fallback languages under a visible separator such as
"Standard runtimes (downloaded when chosen)", with a one-line description. Show a one-time note when one is first
chosen, saying what it downloads and its size, and that Sagebrush's own mode is the default and works offline. The
explicit-only rule is unchanged.

### 7. The apps

`app/build-frontend.mjs` doesn't include the frame in the desktop and mobile apps ("in the app their cells fail,
saying so"). Turning the gate off everywhere would offer languages that can't run there.

*Fix:* either keep the menu entries hidden in the apps (`fallbackMenus()` false when running inside the app) or ship
the vendored runtimes in the app bundle once #1 exists. Hiding them is the quick step. A notebook already saved in a
fallback mode would then still need its existing failure message, reworded for the app.

### 8. Embedded use

The first problem comes before any channel choice. The frame's response policy has `frame-ancestors 'self'`
(`web/csp-policy.mts`, the fallback policy). Under a cross-origin ancestor, as in an LMS launch, Chromium refuses to
load the frame, and the notebook reports "couldn't start: its page didn't answer". So in an embedded launch neither
runtime starts at all.

Once the frame can load there, a second problem is likely. Pyodide's Stop uses a shared-memory interrupt buffer, and
webR's fast channel needs `SharedArrayBuffer`; both need the frame to be cross-origin isolated
(`web/fallback/index.html`: `self.crossOriginIsolated`, `ChannelType`). An embedding LMS page is usually not isolated,
so Stop may be unable to interrupt CPython, and R would fall back to its PostMessage channel, which the code comment
says takes "a minute and more" to start. This part has not been measured.

*Fix and next step:* the runtimes owner decides which ancestors the frame may load under, for the LTI launch path.
Then classroom runs both runtimes inside that path and records whether the frame is isolated, Stop's latency and R's
start time.

### 9. Size budget

`size-budget.json` has no entry for the fallback frame or the runtime downloads, because they come from CDNs. Measured
cold cost for CPython is about 6.5 MB before any package (pending on master, with the scoreboard); packages such as
numpy and pandas add more, and R has not been measured here.

*Fix:* once the files are vendored (#1), budget them as their own lazy group, outside the shell and loaded on demand.
That way the gate catches a version bump that doubles the download. Record the cold sizes of both runtimes, and of Octave once it is
integrated, next to the scoreboard's timings.

### 10. Accessibility

Loading shows in each waiting cell's time element (`web/notebook/notebook.js`, `k.on("loading")`): a
`loading <runtime>…` label, or a `running… N s` timer (see #4). That element isn't a live region. The page's polite `#announce` region exists but isn't used for
loading, ready or failure. A screen-reader user hears nothing during a download that can take several seconds or
more.

*Fix:* announce "Downloading Python (CPython)…", "Python (CPython) ready" and the failure text through the existing
live region, once per load, not per cell. Also check that the menu separator from #6 is exposed as an option group.

### 11. Classroom flows

What works today: a notebook saved in a fallback mode reopens in that mode even with the preference off
(`fallbackMenus()` and `showMode`). Exported `.ipynb` files carry a standard kernelspec (`python3` / `ir`) together
with Sagebrush's own note of the runtime, so Jupyter opens them and Sagebrush reopens them in the chosen runtime
(`web/notebook/ipynb.js`). A handout an instructor writes in CPython mode should therefore reach students in CPython
mode.

Not yet checked:
- The read-only share viewer (`web/share-client/view.ts`) has no reference to the fallback modes, so a shared
  CPython notebook may show its saved outputs but not run.
- Whether any grading or LTI assignment path runs a submitted notebook. If one does, a fallback-mode notebook needs
  the runtime there too.
- What a student on a filtered school network sees (#2).

*Next step (classroom):* check these three with a generic handout in each fallback mode, and file what fails.

## Not ranked: design questions for product

- **Suggesting a runtime.** Should a cell that fails in Sagebrush's own Python on an unsupported import offer "Run
  this notebook in Python (CPython)?" The decision so far is "explicit only", so this is a ruling, not a gap.
- **Wording and grouping** of the menu (#6).
- **Hide or ship in the apps** (#7).

## Already tracked elsewhere

- Pyodide's `pyodide.asm.wasm` and `python_stdlib.zip` are fetched without a hash (security). Serving the files from our
  own origin (#1) closes it.
- The consent prompt for free-form `pip` installs, and its hardening.
- webR packages come from repo.r-wasm.org, unpinned by decision.
- Interpreters that are evicted already clean up their frames (verified on master).
