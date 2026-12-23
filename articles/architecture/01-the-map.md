<!-- description: A map of how Sagebrush is built: the Rust engine, pyjs (Python compiled to JavaScript), the browser app, the command line, sync, sharing, the servers and the checks, each with a link to the code that shows it best. -->
<!-- disclosure: Written by Claude Opus 5.5, an AI model made by Anthropic, from the code and design notes of the Sagebrush project, led by William Stein (SageMath, Inc.). -->
<!-- (written from architecture.board.json by scripts/architecture-article.mjs: edit the board, then run it with --write) -->
# The map

Last updated 2026-12-06, at sagebrush [`2fc4941b`](https://github.com/sagemathinc/sagebrush/tree/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d).

This page is the text of the [interactive board](/board/?doc=/articles/architecture/architecture.board.json), region by region. On the board, zoom in on a note for the details shown here under it, and press Play for the reading path.

## Start here

A map of Sagebrush in eight regions, with arrows for the main data flows. Most notes link to the one file that best shows their idea. Zoom in on a note for more, and press **Play** for the reading path.

The reading path: (1) the Principles in the README; (2) the engine's JSON door and Stop; (3) pyjs's value representation; (4) the runner's sandbox; (5) the reactive notebook; (6) the workspace's patch history, then sync; (7) sharing's storage rules; (8) the growth gate. Every link is pinned to the commit above.

Start with [`README.md`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/README.md#principles).

## The three journeys

**A cell:** notebook → pyjs → engine (JSON) → result.

**An edit:** an op (or, for a notebook, a patchflow patch) in the device's outbox → sync client → account object (→ the document's object, for a patch) → the other device, which is told and pulls.

**A share:** upload → D1 and R2 → the public page → its files, from the files domain.

## Browser app

### Code runs where an escape gets nothing

Someone else's code (a shared collection) always runs in a Web Worker inside a sandboxed iframe with an opaque origin and `connect-src 'none'`: no cookies, no IndexedDB, no network. Your own notebooks and boards use the same runner by default. Nothing is sent to a server to compute.

The page fetches only the files Python needs (the engine, library chunks, a shared collection's files) and the frame copies them in through a SharedArrayBuffer, 4 MB at a time, while the worker waits on `Atomics.wait`, since Python's file reads are synchronous. The worker still checks each file's SHA-256. Stop is a shared flag. It costs about 35 ms of startup. If the frame doesn't answer within a few seconds, your own documents fall back to a plain worker; the desktop app and offline pages don't use the runner.

Source: [`design/runner.md`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/design/runner.md)

### The reactive notebook

Jupyter's cells with marimo's semantics. `src/dataflow.ts` finds what each cell defines and reads, and the scheduler reruns the cells that depend on a change and marks stale outputs. The goal: what you see is what the notebook computes.

`src/dataflow.ts` is a port of marimo's `ScopedVisitor` over pyparse's AST. It agrees exactly with marimo on 3,924 cells and on all 13,032 top-level statements of CPython's standard library. The scheduler is pure logic behind a small host interface, so it's tested without a browser. The notebook is plain DOM, about 320 kB minified. R cells run, but aren't reactive yet.

Source: [`src/notebook-reactive.ts, lines 1–20`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/notebook-reactive.ts#L1-L20)

### Boards (like this one)

A board is a JSON file of notes, code, groups and edges. You describe its structure, and it lays itself out. Code items are reactive, like notebook cells.

The renderer mounts DOM only for items near the viewport. Far out, it draws items on a canvas as colored rectangles, and a note's detail appears only when you zoom in. Agents write boards as files: the format is documented for them in `web/board-format.md`.

Source: [`web/board/board.ts, lines 1–11`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/board/board.ts#L1-L11)

### One workspace, kept in this browser

Notebooks (`.ipynb`), boards (`.board.json`) and data files live in one tree in IndexedDB, with one file browser and one File menu. An edit to a notebook or board is also a patchflow patch in a history database: that's TimeTravel, and for notebooks it's what sync sends. If the store refuses a patch (too large, or too many waiting), that version is left out and the history pauses until a later edit is stored, as a new start, or, for a synced document, until the server acknowledges the waiting patches and so frees the room, or another device's change arrives.

patchflow is CoCalc's patch library. A document is a set of records with primary keys, and each change is a patch with its parents, so any version can be rebuilt and two histories merge. Notebooks and boards share this code (`patch-history.js`). A notebook's save is compare-and-swap on a revision, and a conflict is merged three ways; a board's conflicting save is kept as a copy.

Source: [`web/notebook/patch-history.js, lines 1–27`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/notebook/patch-history.js#L1-L27)

### LaTeX as you type

Open a `.tex` file and its preview appears beside the source, in the browser, with no TeX installation and no server. A TeX-like expander reads the source as TeX does, and a renderer turns what it records into HTML, with KaTeX for the mathematics. Beamer talks show as slides, and SageTeX code runs in Sagebrush's Sage.

Both run in a Web Worker. The expander keeps checkpoints of its state: after an edit it resumes from the last one before the edit and stops once its state matches the previous run again. It doesn't typeset: TeX makes the PDF, and the preview says what it can't show. `bench/latex/` measures it against TeX Live on public documents. `sagebrush latex` is the same preview on the command line.

Source: [`web/latex/engine/pipeline.mjs, lines 1–2`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/latex/engine/pipeline.mjs#L1-L2)

## Python layer (pyjs)

### pyjs: Python 3.14 compiled to JavaScript

`src/` is a compiler written in TypeScript. Python source goes through CPython's own grammar, generated into TypeScript (`pyparse`), to a Python AST and then to JavaScript, which V8 or JavaScriptCore runs. `lib/` holds the part of the standard library written in Python; the rest (sys, os, math, re, ...) is native, in `src/runtime/`.

Because the parser is CPython's grammar, syntax errors match CPython's exactly: message, line and offset. pyjs passes 532 of 536 conformance programs, and pure-Python packages such as mpmath pass their own test suites. Strings are JavaScript strings. Ints have no 4300-digit printing limit by default.

Source: [`src/frontend.ts, lines 1–3`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/frontend.ts#L1-L3)

### Why it's fast

A Python `int` is a JS number while it's within $\pm(2^{53}-1)$, and a BigInt beyond that. That's exactly one representation per value, so telling `int` from `float` takes a `typeof` and a `Number.isInteger`, with no allocation. Lists are JS arrays, `None` is `null`, and `str` is a JS string.

Attribute and method call sites carry inline caches keyed by (class, version), so V8's hidden classes stay monomorphic, and method calls create no bound-method objects. A float is boxed only when its value is integral (or −0.0), which is rare in real floating-point work. PLAN.md is the original experiment: can Python semantics on V8 compete with CPython?

Source: [`PLAN.md, lines 155–185`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/PLAN.md?plain=1#L155-L185)

### Sage mode

Sage's preparser is reimplemented in `src/sagepre.ts`, for what Python's grammar can't express: `[1..10]`, `R.<x> = ZZ[]`, `f(x) = x^2`, and `1.5` read as `RealNumber('1.5')`. (`^` as power and exact division `2/3` are handled by the grammar and the runtime instead.) Preparsed code runs on `lib/sage_all.py` and the `_sage_*` modules: a clean-room, Sage-compatible library on the engines.

Printed output is checked byte for byte against recorded Sage output (`sage-tests/`). The library's functions carry Sage-format doctests (`test/doctest-coverage.json` counts 3,208 with examples in 51 modules, and the count may only go up; DOCTESTS.md), which also run in real Sage as an oracle (`scripts/doctest-oracle.py`). `pip install sagebrush` gives the native engines plus `_sagelib`, a synced copy of these modules for ordinary CPython (`scripts/sync-python-package.sh`).

Source: [`src/sagepre.ts, lines 1–14`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/sagepre.ts#L1-L14)

### Magma, by translation

`src/magma.ts` parses Magma and emits Python that runs on `lib/_magma.py`: 1-based sequences with value semantics, `~x` reference arguments, multiple return values, Magma's printing.

So Magma runs wherever pyjs runs (the notebook, the CLI, Node, browsers), with no second interpreter. `magma-tests/` runs each program under `sagebrush --magma`, and its output must equal Magma's own output for the same program, recorded from Magma and committed.

Source: [`src/magma.ts, lines 1–13`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/magma.ts#L1-L13)

### MATLAB, by translation

`src/matlab.ts` parses MATLAB and emits Python that runs on `lib/_matlab.py`, over Sagebrush's NumPy. `sagebrush --matlab` (implied for `.m` files that aren't Magma) runs programs, function files on the search path and a prompt; notebooks and the Jupyter kernel run MATLAB cells.

Every operator is a runtime call (`a + b` is `_m.plus(a, b)`), because it acts on MATLAB's own values (matrices, char arrays, cells). Names resolve statically where MATLAB's do: in a function, a name assigned earlier in the text, or anywhere in an enclosing loop, is a variable, and any other is a function. So in a loop that assigns `pi` near its end, a read of `pi` before that assignment is the variable, not the built-in. The built-ins beyond the core (ODEs, optimization, sparse matrices, signals, plots, `.mat` files, `classdef`) are in `lib/_matlab_*.py`, several loaded only on first use. The emitted Python carries program text only as JSON string literals or checked names, so a program can't inject code into its translation. `matlab-tests/` checks output against GNU Octave, plus outputs written from MATLAB's documented behaviour wherever Octave differs.

Source: [`src/matlab.ts, lines 1–17`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/matlab.ts#L1-L17)

### Rill: R, interpreted

Rill is the R mode: `sagebrush --r` (implied for `.R` files), R notebooks and the Jupyter kernel. R isn't translated, as Magma and MATLAB are: `lib/_rill` is an R interpreter written in Python (lexer, parser, and an evaluator with R's argument matching, environments and conditions), running on pyjs.

The first target is the R that students and teachers write: vectors, data frames, factors, summaries, distributions, linear models and plots. Cases are replayed through Rill and compared with output recorded from R 4.5.3 (`rill-tests/`): stdout, stderr and exit status, byte for byte, except that R's final "Execution halted" line is dropped from stderr. The known differences (167 cases) are pinned in a ratchet: each must still give its recorded output, until it's fixed. R is used only as a black box: its outputs are recorded, its source never read. What isn't implemented yet says so, except for the known differences pinned in `rill-tests/KNOWN.json`: some of those still print a different answer without an error.

Source: [`lib/_rill/__init__.py, lines 1–15`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/lib/_rill/__init__.py#L1-L15)

## Engine (Rust)

### One core, many engines

The mathematics is pure Rust, one cargo workspace in `engine/`. Shared layers (`arith`, `bigint`, `ball`, `poly`, `mpoly`, `sym`) carry the engines: `modsym`, `ap`, `classgroup`, `galois`, `group`, `hmf`, `lfun`. There are no C libraries in the engines, so they all compile to WebAssembly.

`arith` is in the spirit of FLINT's nmod, nmod_poly, fmpz_poly and fmpz_mat layers: word-size moduli, number-theoretic transforms, CRT, dense matrices over $\mathbb{Z}/p$, $\mathbb{Z}$ and $\mathbb{Q}$. It's clean-room: FLINT appears only in the `oracle` and `flint` crates, as a test oracle and benchmark, never as a dependency. `hmf` (Hilbert modular forms over $\mathbb{Q}(\sqrt 5)$) is ported from William Stein's PSAGE code, with his permission.

Source: [`engine/arith/src/lib.rs, lines 1–17`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/arith/src/lib.rs#L1-L17)

### Proven, or labelled

The engine records what a result depends on. The interface checks those dependencies against the requested proof policy. Sage-style calls print the value as Sage does. MCP also reports the status and assumptions.

For modular symbols, a characteristic polynomial is rebuilt by CRT from computations modulo primes below $2^{31}$. A prime counts only if its space has exactly the dimension the formulas predict. The number of primes comes from a proven bound on the coefficients: Deligne's $|a| \le 2\sqrt q$ for cusp forms ($1 + q$ for Eisenstein series), sharpened with the exact sum of squares of the eigenvalues (24–25% fewer primes).

For class groups and regulators, the engine records `certified` and `assumes`. A successful certificate with only GRH recorded is proven by default (see `lib/_erh.py`). MCP reports `proven (ERH)`. Miller's test proves large discriminant factors under GRH. In Sage mode, `proof=False` also accepts a heuristic stopping estimate or factors left unproven by work or memory limits. Use `proof=True, unconditional=True` for the independent class group certificate with the same maximal order checks.

Source: [`README.md`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/README.md#how-proven-is-earned)

### One wasm file, one JSON door

`engine/web` is a plain wasm32 module, with no wasm-bindgen. Write a JSON request `{fn, ...args}` into its memory, call `sb_call`, and read back `{ok}` or `{error}`. In JSON requests, big integers are decimal strings. Three more entry points share its reply buffer: `sb_bin_call` (one binary framing for every binary op, `engine/wire`), `sb_mp_call` (multivariate polynomials, binary) and `sb_sym_call` (the symbolic engine, in its own text framing).

That's why the engine runs anywhere WebAssembly does: a browser worker, Node, a chat artifact that forbids `fetch()`. The same functions are bound natively for CPython (`engine/py`, PyO3: the GIL is released, so threads run computations in parallel) and for Node (`engine/node`).

Source: [`engine/web/src/lib.rs, lines 1–12`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/web/src/lib.rs#L1-L12)

### Stop that leaves nothing broken

Long loops call `check()`. After Stop, it panics with a private payload, so the computation unwinds through every frame, running destructors, up to the binding. The binding reports Python's `KeyboardInterrupt`. Caches stay valid, and the next call works.

Natively, a guard held around an engine call from the main thread routes Ctrl-C to the flag for the duration of the call (SIGINT on Unix, the console handler on Windows). In WebAssembly (in a browser or the CLI), `check` asks the host through the module's one import, `sagebrush.interrupted`; in a browser that reads a flag the page sets in a SharedArrayBuffer. It asks every 128 calls at most, and about once a millisecond when calls are slower than that. During that import the host writes its clock into a slot the engine exports, and the number of checks between two questions, from 1 to 128, follows the time between them. A host that ignores the slot is asked every 1024 calls. A panic is recorded before it traps, so the host can report it as an internal error. Natively, pressing Ctrl-C three times falls back to the default action, for loops that never check. `check_coarse` asks every time, for coarse units of work. WebAssembly can't unwind, so there the engine instance is discarded, and the interpreter's state, which lives outside it, survives.

Source: [`engine/interrupt/src/lib.rs, lines 1–30`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/interrupt/src/lib.rs#L1-L30)

### Memory: refuse before allocating

A computation works out its memory need before it allocates. If the need is too large, it's refused before anything is built. The Python layer's guards raise one `SagebrushMemoryError`, which says what tried to allocate, how much, and which allowance it exceeded. In the engine, a ledger (`engine/ledger`) admits each reservation only if it fits, and refuses with a typed error.

`lib/_capacity.py` is the one place that reads what memory the session can see (pyjs's heap limit; in CPython, the cgroup limits, RLIMIT_AS and RLIMIT_DATA and physical memory, or a Windows job's limit). The engine's ledger takes its total from there and allows itself a quarter of it, reading usage fresh at each admission. The host also pushes a share into the engine before a call (`set_memory_share`, in the interrupt crate), and the engine's default factorization budget follows it. The direction ("no cliffs"): limits follow the memory that's actually there, rather than fixed sizes. Some guards are still fixed sizes, and they say so in their message.

Source: [`lib/_capacity.py, lines 1–39`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/lib/_capacity.py#L1-L39)

### engine/nd: dense kernels, the same bits on any thread count

`engine/nd` is dense f64 linear algebra on column-major matrices: matrix products, LU solves, Cholesky and condition estimates. The blocking is written once, BLIS-style, over one small microkernel per target (portable, WebAssembly SIMD, AVX2+FMA, NEON). It ships as its own wasm module of about 90 kB.

NumPy's `solve`, `det`, `slogdet` and `inv` call it from $n = 256$, `cholesky` from $n = 48$, and so do matrix products whose three dimensions are all at least 256 (but not 64-bit integer ones), on a thread pool in the CLI. Where no shared memory can be made (a page that isn't cross-origin isolated), the runtime's ordinary code runs instead, chosen once per session: for products, the ordinary WebAssembly SIMD kernel where it loads, else TypeScript. Each element of a product is summed in the same order whatever the thread count, so a result is bit-identical across thread counts on one kernel. The host lays out memory, and `boundary.rs` checks every region in safe code before any pointer is read.

Source: [`engine/nd/src/lib.rs, lines 1–10`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/engine/nd/src/lib.rs#L1-L10)

## CLI (npx sagebrush)

### The same runtime, in Node

`src/cli.ts` runs Python, Sage (`--sage`), Magma, MATLAB or R programs, or a prompt, and serves the notebook (`sagebrush notebook`) and the LaTeX preview (`sagebrush latex`) on your computer. The runtime, the engine's wasm included, is bundled into one JavaScript file, and `sagebrush latex` loads a second, `sagebrush-latex.cjs`, from beside it. So it needs neither Python nor native libraries.

It's on npm (`npx sagebrush`), and the same bundles also build as a self-contained executable (`scripts/build-cli.mjs`). A weekly job measures the npm package's install time and startup time.

Source: [`src/cli.ts, lines 43–55`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/cli.ts#L43-L55)

### A Jupyter kernel without Python

`sagebrush --install-jupyter-kernel` installs a kernel that speaks Jupyter's protocol over a pure-JavaScript ZeroMQ transport.

The main thread owns the sockets, and code runs in a worker thread with a shared interrupt flag. So heartbeats and interrupts are answered while a cell runs.

Source: [`src/kernel.ts, lines 1–15`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/kernel.ts#L1-L15)

### Boards for agents

`sagebrush board check | run | render | open`: an agent writes a board as a file, checks it and runs its code. `board open` shows it in your browser and follows the file as it changes; with `--edit`, edits in the page are saved back to the file.

The page is served sandboxed, with the same policy the site uses, so a board's text never runs as the local server's origin.

Source: [`src/board-open.ts, lines 1–14`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/src/board-open.ts#L1-L14)

## Sync (backup and devices)

### Local-first: the device is the truth

Sync is backup and multi-device for a signed-in account. Everything works with it off. The workspace's operations go up in order, and data files go up once each, named by SHA-256; with end-to-end encryption, a file goes up sealed, at an address keyed with the account's secret instead. Notebooks' contents sync as their patch logs; boards don't sync yet.

Slice 1 (the index and files) and notebooks' patch logs, merged by patchflow, are built. End-to-end encryption is decided as the one mode before sync opens to everyone, and is being built: the client already seals index operations, files and notebooks' patches when it has the account's keys. One tab per device holds a Web Lock, opens the account socket and sends the outbox. After a lost ack, a resend is answered with the server's stored decision, so nothing is applied twice.

Source: [`web/workspace/sync-client.ts, lines 1–10`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/workspace/sync-client.ts#L1-L10)

### An open contract

`web/sync-protocol/` (MIT OR Apache-2.0) is the protocol both sides import: message forms, limits and checks. The client and the server are tested against the same rules.

Slice 2's byte encodings (`doc-protocol.ts`) have shared test vectors, made by an independent Python implementation, so the client and every server compute the same bytes and hashes. An in-memory reference server (`reference-server.ts`, for tests only) answers as the protocol says, so the client is tested without the hosted server.

Source: [`web/sync-protocol/protocol.ts, lines 1–7`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/sync-protocol/protocol.ts#L1-L7)

### A Durable Object per account

The account's object keeps its workspace index and the operation log behind it. It decides each device's operations once, in order (a resend gets the same answer), gives each accepted one its place in the log, and counts the files they name, whose bytes are in R2. Every device applies the log in that order with one shared reducer, so all of them reach the same index.

Durable Objects are Cloudflare's single-threaded objects with their own storage: one instance per name, worldwide. A data file's overwrite keeps the old bytes as a version on the server. Under end-to-end encryption the index operations are sealed, so the server stops keeping an index of its own.

Source: [`design/sync-server.md, lines 120–179`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/design/sync-server.md?plain=1#L120-L179)

### A Durable Object per document

Each notebook's, board's or chat's patch log is its own object. It checks the patch graph (each client's patches numbered consecutively, every parent present) but never parses the patches themselves, and stores each batch as one row, with a compare-and-swap on the head when a writer asks for one (an agent's write does).

Since the server never reads document contents, the merge happens on devices, with patchflow, the patch-merge library also used by CoCalc. A batch reaches the document through its owner's account object, which first pins the files the batch names.

Source: [`design/sync-server.md, lines 180–246`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/design/sync-server.md?plain=1#L180-L246)

## Sharing

### Sharing a collection

On sagebrush.space you sign in through a managed identity provider, into a Sagebrush account. The page hashes each file, asks which ones the server lacks, uploads only those, then commits a version `{title, license, files}`. A share is `/s/<id>`, and a frozen version is `/s/<id>@<hash prefix>`.

The older sign-in with CoCalc (OAuth with PKCE) applies only where no provider is configured, as in the MIT sharing server (`web/share/`); a self-hosted site has accounts of its own. Sync uses the same sign-in. Shared code runs in the runner, with no fallback.

Source: [`web/cloud/share/server.ts, lines 1–18`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/cloud/share/server.ts#L1-L18)

### D1 and R2, without a shared transaction

Sharing's records (in D1) and its file bytes (in R2) can't share a transaction. So bytes are reserved before they go up, a write that depends on an earlier check commits whole or not at all, and deletions wait in a queue until the bytes are gone.

So any failure leaves a state that the scheduled job finishes. Each upload is stored on its own, and deduplication is per account, so nobody learns whether someone else has a file. Deleting an account deletes all of its data.

Source: [`web/share/server.ts, lines 24–49`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/share/server.ts#L24-L49)

### A separate domain for user bytes

Shared files are served only from the configured files origin (`web/content-domains.mts`), only through a collection that has them, and always as `application/octet-stream` attachments with a sandboxing CSP. An uploaded `.html` or `.svg` can never become a page.

Files are named by their hash, so a response is marked immutable and may be cached by the browser for a year. Range requests work, so code that reads part of a large file doesn't download it all. "Not shared" and "absent" are the same 404.

Source: [`web/share/files.ts, lines 1–71`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/web/share/files.ts#L1-L71)

## Cloud and deploy

### Open core, source-available servers

Everything that runs in a browser, or on your computer from the CLI or the desktop app, is MIT/Apache, as are the sync protocol and its client. The code for sagebrush.space's own servers is in `web/cloud/`, source-available under MS-RSL, built on that open protocol.

`web/cloud/` also packages a whole site, its sharing and sync servers included, as a self-hosted server: a download and a container image, built from that source-available code, for trying Sagebrush on your own computer. The repository also keeps MIT versions of the sharing and sync servers (`web/share/`, `web/sync/`), which its tests run; most links in Sharing point to them (the sign-in's to the hosted server), and those in Sync to the server's design. What you run from the CLI or the desktop app needs no server at all.

### Cloudflare: Workers, Durable Objects, D1, R2

The site is a Cloudflare Worker that serves static files, the articles and the share API. Shared files have their own Worker, on their own domain. Sharing's records are in D1 (SQLite), and file bytes are in R2 (object storage).

Sync adds Durable Objects, one per account and one per document.

### Engines by content, kept forever

Each build's engine (the worker, the wasm and the library chunks) is published at `/engine/<id>/`, where the id is a hash of its manifest. Files are served as immutable.

A board or notebook saved with one engine can keep running with exactly that engine, years later, and the page checks every file's SHA-256. A downloaded board can even embed its engine and run from a `file://` page.

Source: [`design/engines.md`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/design/engines.md)

## CI and checks

### Gates, not just tests

One `ci` workflow covers Rust, wasm, CPython, Node, browser suites, conformance and the language modes. Pull requests run a fast, path-filtered subset; master takes changes through a merge queue, which runs the full tier on each group on top of the ones ahead of it.

The size gate compares each bundle's bytes at the base and at the tested merge, with pinned toolchains, and fails growth over both 2% and 50,000 bytes; below that, the merger reads every row. Heap checks, offline caps and the check that an optional package never leaks into the core run beside it.

Source: [`design/size-gate.md`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/design/size-gate.md)

### Limits are registered

`test/limit_sites.py` lists every line that looks like a limit or a refusal in `lib/`, `engine/` and `src/`, and checks the list against a reviewed registry. A new cap can't slip in unnoticed.

It's a lexical change detector, not a proof, and it says so itself. The registry gives each site a class. A limit on a user's own computation (work, time or input size) is unlimited by default, and finite only by opt-in through `lib/_limits.py` or a trusted host such as a grader. It pairs with the "no cliffs" work in the engine.

Source: [`test/limit_sites.py, lines 1–14`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/test/limit_sites.py#L1-L14)

### Other systems as oracles, from outside

Sage, Magma, PARI and FLINT are used only from the outside, as black boxes: byte-for-byte output tests (`sage-tests/`, `magma-tests/`, doctests run in Sage), oracles and benchmarks. Their code is never read, translated or copied. GNU Octave (for MATLAB mode) and R (for Rill) are oracles the same way. smalljac is an oracle too; the a_p engine follows its strategy, written from scratch with its author's permission (`engine/ap/PROVENANCE.md`).

When Sagebrush and another system compute the same class group or newform and agree, the answers come from independent implementations. That agreement is strong evidence about both, not a guarantee: independence rules out shared implementation bugs, but shared algorithms, assumptions or reference data can still produce correlated mistakes.

Source: [`CONTRIBUTING.md, lines 10–21`](https://github.com/sagemathinc/sagebrush/blob/2fc4941b3993f9a09cb4a44ab6fccd5b55d5927d/CONTRIBUTING.md?plain=1#L10-L21)
