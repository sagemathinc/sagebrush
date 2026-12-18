# Fallback runtimes: what turning them on by default needs · 2026-12-18

This audit asks one question: what has to change before the `?fallback-runtimes` gate can be removed, so that the
notebook and board language menus offer "Python (CPython)", "R (GNU R)" and "MATLAB (GNU Octave)" to everyone.
Parity of the runtimes themselves (file I/O, error types, rich display) is ranked in [gaps.md](gaps.md); this file
covers everything around them.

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
| 1 | No offline use: the runtimes always come from third-party CDNs and the service worker never keeps them | Anyone offline, on a train or in a lab with a flaky network, after having used the runtime before | Cells fail on a repeat visit that worked yesterday | offline + runtimes | L |
| 2 | Blocked CDN gives a raw error and no way forward | Schools and companies that filter `cdn.jsdelivr.net` or `webr.r-wasm.org` | Every cell fails with a URL and an HTTP or network error | runtimes | M (after #1: S) |
| 3 | A failed load sticks until a restart or reload, and the message doesn't say so | Anyone whose first load hit a transient network error | Every later run repeats "couldn't start" | runtimes | S |
| 4 | A stalled download waits forever | Slow or filtering networks that accept the connection and never finish | The cell shows "loading …" indefinitely, with no time-out and no progress | runtimes | S |
| 5 | Out-of-memory isn't recognised | Large arrays or data frames, small devices (phones, Chromebooks) | The runtime dies or raises a non-`MemoryError` error; no message says what happened or what to do | runtimes | M |
| 6 | Two "Python"s and two "R"s in one menu with no guidance | Every new user, especially students | People pick the wrong one, then hit missing features or slow loads | product (naming) + runtimes (UI) | S to M |
| 7 | The desktop and mobile apps don't ship the runtimes | App users | Once on by default, the menu would offer languages whose cells fail "available on the website only" | runtimes + apps | S (hide) / L (ship) |
| 8 | Embedded use (LMS / LTI iframe) is probably not cross-origin isolated | Courses that embed notebooks in an LMS | Stop can't interrupt CPython and R falls back to a much slower channel (unmeasured) | classroom (measure) + runtimes | M |
| 9 | Downloads are outside the size budget | Everyone on metered or slow connections | Unbudgeted cold cost: about 6.5 MB for CPython before any package, more for packages, R and Octave | offline | S to M |
| 10 | Loading isn't announced to assistive technology | Screen-reader users | The only progress is the text "loading …" in each waiting cell's time slot, not announced | runtimes | S |
| 11 | Classroom handouts and grading are unverified with a fallback mode | Instructors and students | Unknown: a handout saved in CPython mode should reopen in it, but the read-only share viewer and any autograding path haven't been checked | classroom | M |

### 1. No offline use

The frame fetches each runtime from its CDN at a pinned version (`web/fallback/index.html`, `PIN`;
`web/csp-policy.mts` `FALLBACK_SOURCES`). The service worker handles same-origin requests only
(`web/sw.js`: `if (url.origin !== scope.origin) return;`), and the frame is an opaque origin, so nothing of a runtime
is ever kept for offline use. The scoreboard already measures a repeat visit re-downloading about 6.5 MB
([gaps.md](gaps.md) §4). Offline, the first cell fails.

*Fix:* the Dec 13 decision, self-hosting under `/vendor/<runtime>/<version>/`, each file checked at build time. The
runtime files then become same-origin and can go into the service worker's cache. They should be cached on demand,
once a person chooses the language, not in the shell, so people who never use them don't pay for them. This also
closes the gap of runtime files fetched without a hash: every file is then checked.

### 2. Blocked CDN

When a host is blocked, `checked()` throws either `"<url>: HTTP <status>"` or the browser's network error, and the
kernel prints `"Python (CPython) couldn't start: <that text>"` in every waiting cell
(`web/notebook/fallback-kernel.js`, `heard`, `t: "failed"`). Nothing says that a network filter is the likely cause,
or what still works: Sagebrush's own Python and R don't need the download.

*Fix:* map network-level failures to one plain message, for example: *"Python (CPython) is downloaded from
cdn.jsdelivr.net, which this network blocked. Sagebrush's own Python mode works without it."* Self-hosting (#1) removes
most of this case, since the files then come from the same host as the page.

### 3. A failed load sticks

Once a frame has failed, `f.failed` is set and every later run prints the same failure (`fallback-kernel.js`,
`run`). Stop doesn't clear it: `interrupt()` only acts on frames that have runs, and a failed frame has none. Only
a kernel restart (`restart()`: the notebook's restart command, a history recompute, an evicted interpreter) or a page
reload drops the frame. A transient network error therefore looks permanent, and nothing tells the person that a
restart retries.

*Fix:* on the next run after a failure, drop the failed frame and try again (at most once per run), or add a
"Retry" action to the failure message.

### 4. A stalled download waits forever

The kernel's only timer is `silentMs` (15 s), which waits for the frame page's *first* message. The first
`loading` message clears it, and after that nothing limits how long the download may take. A connection that stays
open without finishing leaves the cell at "loading …" indefinitely, and the text shows no progress (bytes or
percentage).

*Fix:* a per-stage time-out with a clear failure (which then feeds #3's retry), and progress in the loading text.

### 5. Out-of-memory

Neither the frame nor the kernel recognises memory exhaustion. In the scoreboard, a too-large array raises
`ValueError` where CPython raises `MemoryError` ([gaps.md](gaps.md) §5). When the WebAssembly heap can't grow, the
runtime may abort or the tab may crash, and nothing says that memory was the cause. Phones and low-end
Chromebooks reach this limit far sooner than a desktop.

*Fix:* catch WebAssembly allocation failures and runtime aborts in the frame and report *"ran out of memory in this
browser tab"*. Restart the runtime cleanly afterwards, as a Stop that times out does, and mark outputs stale. Measure the practical
limits on a phone and a Chromebook and state them in the docs.

### 6. Naming and choosing

The menu would show "Python" next to "Python (CPython)" and "R" next to "R (GNU R)". The long titles
(`FALLBACK_TITLES`) explain the difference, but only on hover and only after a choice is made. A student told to
"use Python" has no way to know which one, and nothing explains the cost of choosing CPython: the download, a slower
first run, and the gaps in [gaps.md](gaps.md).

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

Pyodide's Stop uses a shared-memory interrupt buffer, and webR's fast channel needs `SharedArrayBuffer`. Both need
the frame to be cross-origin isolated (`web/fallback/index.html`: `self.crossOriginIsolated`, `ChannelType`).
When Sagebrush runs inside another site's iframe, as an LMS launch typically does, the embedding page is usually not
isolated. In that case Stop may be unable to interrupt CPython, and R falls back to its PostMessage channel, which the
code comment says takes "a minute and more" to start. This has not been measured in an embedded launch.

*Next step (classroom):* run both runtimes inside the LTI launch path. Record whether the frame is isolated, Stop's
latency, and R's start time; then decide with the runtimes owner.

### 9. Size budget

`size-budget.json` has no entry for the fallback frame or the runtime downloads, because they come from CDNs. Measured
cold cost for CPython is about 6.5 MB before any package ([gaps.md](gaps.md) §4); packages such as numpy and pandas
add more, and R and Octave have not been measured here.

*Fix:* once the files are vendored (#1), budget them as their own lazy group, outside the shell and loaded on demand.
That way the gate catches a version bump that doubles the download. Record the cold sizes of all three runtimes next
to the scoreboard's timings.

### 10. Accessibility

Loading shows as `loading <runtime>…` in each queued cell's time element (`web/notebook/notebook.js`,
`k.on("loading")`), which isn't a live region. The page's polite `#announce` region exists but isn't used for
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

- Pyodide's `pyodide.asm.wasm` and `python_stdlib.zip` are fetched without a hash (security). Self-hosting (#1)
  closes it.
- The consent prompt for free-form `pip` installs, and its hardening.
- webR packages come from repo.r-wasm.org, unpinned by decision.
- Interpreters that are evicted already clean up their frames (verified on master).
