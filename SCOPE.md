# Sagebrush scope

**This is the current goal.** William owns it. Scope will shift as opportunities arise; when it does, this file changes first.

Agents: before starting a large piece of work, check it is in scope here. If it isn't listed, ask William with a one-line yes/no question; don't start it on a guess. Propose changes to this file as a PR. William approves every change.

## The goal

A viable alternative to Magma, Sage, MATLAB, R, numerical Python and LaTeX, **covering the 80% needed so an agent can happily do what they need to do**. That means the commonly used surface (what tutorials, docs examples and coursework use), not every corner of each system.

**Math is the boundary.** Where a system reaches beyond mathematics (engineering, databases, general machine-learning infrastructure), that part is out unless listed here.

**Build where the open ecosystem is missing or restrictive; host where it's already good.**
- Math software is mostly closed or restrictively licensed (Magma, MATLAB, Mathematica), so we build it.
- Where free tools are already excellent (the ML stack, TeX Live), we don't rebuild them. We run them, on GPU machines, the user's own computer, or other "Runs in" backends.

**How "the 80%" is measured.** By experiment, not by guessing: Codex and Claude agents are given realistic tasks in each area, and we record where they hit friction (missing functions, wrong results, confusing errors). The friction log defines what's missing, and coverage is the share of those tasks that go smoothly.

The launch target is **Jan 1, 2027**, with a classroom pilot whose instruction starts Jan 4. Pre-launch, speed matters more than hardening for paying customers. Anything that must be fixed before paid use is labelled `block-paid-launch`.

## LaTeX

**Why:** portability, speed, flexibility, and smooth integration with the math software, for example code embedded in documents and run by the engine. It's the obvious next step beyond KaTeX formulas: real documents. It is **not** about production-quality PDF output, 100% of LaTeX, or the long tail of packages; TeX Live already does that well.

- **In:** editing LaTeX documents, a live HTML preview, and math rendering everywhere.
- **In:** the 80% of TikZ: diagrams in real documents render in the preview.
- **In:** real papers from the arXiv. A corpus of actual arXiv papers is the yardstick: the share whose preview comes out right, with their packages, macros and figures.
- **Out:** compiling LaTeX to PDF.

## Math software engine

- **In:** the commonly used 80% of:
  - SageMath and Magma;
  - MATLAB;
  - R;
  - the Python language and standard library;
  - numerical Python: numpy, scipy, pandas, matplotlib, sympy and seaborn.
- **In:** results checked against the real systems as reference implementations. Clean-room: we call the reference systems and record their output, but never read their source.
- **In:** fast core algorithms in the Rust engine, at "world expert" quality, where the 80% needs them (FLINT/PARI-class arithmetic, linear algebra, Gröbner bases and so on).
- **In:** the native engine (N-API) as the priority host engine, shipped as separate per-platform npm packages; wasm in the browser.
- **In (MATLAB toolboxes):** the toolboxes that are mathematics, such as Symbolic Math, Optimization, Statistics, Curve Fitting and PDE. **Out:** engineering, database and machine-learning toolboxes.
- **In: the math of ML, at teaching scale.**
  - What coursework uses: linear regression, PCA, k-means, gradient descent written in numpy.
  - The classical scikit-learn methods: linear models, PCA, clustering, preprocessing and small models.
  - It all runs in the browser on a laptop CPU.
- **Out:** reimplementing ML frameworks (PyTorch, JAX, GPU kernels, training). We host those instead (see GPU hosting).
- **Direction (tentative):** machine-checked proofs (Lean). Mathematics is heading towards "if it isn't formalized, it doesn't count", and the analogue for math software would be proving all of it. That's the long-run direction, ordered by how much each algorithm matters. It is not a launch priority.

## Notebooks and documents (the UI)

- **In:** Jupyter notebooks that run in the browser on Sagebrush's own engine.
- **In:** TimeTravel, as local insurance.
- **In:** print-to-PDF of a notebook (for example for Gradescope). This is printing a notebook, not LaTeX-to-PDF.
- **In:** publishing frozen versions plus a "latest" link.
- **In:** "Runs in" as pluggable backends:
  - the browser (the default);
  - your own computer, as a host (not yet: a notebook opened from a host runs in the browser);
  - your CoCalc project, via the browser bridge, with no stored CoCalc credentials;
  - Colab;
  - GPU machines.
- **In:** the web app, the Mac app, and `npx sagebrush` / `pip install sagebrush`.
- **Out:**
  - real-time co-editing; collaboration is a git-style workflow with explicit commits;
  - running Jupyter inside unkernel: a jupyterlite-style engine is the better technology for notebooks.

## Cloud

- **In:** sync and storage:
  - a git-style workflow with explicit commits and bounded history;
  - end-to-end encrypted storage, in one mode;
  - every CoCalc account, even free ones, gets some sync.
- **In:** accounts and sign-in (WorkOS), with one recovery code per site.
- **In:** billing: $10/month including 5 GB, $0.25/GB beyond that, and a spending cap.
- **In:** teaching:
  - Canvas LTI;
  - student copies made server-side;
  - grading in the browser, including manual grading.
- **In:** support through a support agent with a self-hosted helpdesk.
- **To confirm:** a self-hosted product. Workers-runtime options such as workerd are being watched.

## Agents

- **In:** agents as first-class users. llms.txt and MCP; docs written so agents can use every feature.
- **In:** agents running in a browser tab (unkernel), and agent-host kernels.
- **In:** agents on GPU machines (a goal).

## GPU hosting

- **In:** one GPU machine per student or user. The user fully owns the machine; we protect only what lives off it.
- **In:** multiple providers: RunPod first, then Nebius, Lambda and Hyperstack. No capacity commitments.
- **In:** home directories on R2, backed up with rustic. Stopping a machine means save, then delete it.
- **In:** billing passed through at cost plus a fee, paid as a prepaid deposit, with spending limits that admins can configure.
- **In:** the real ML stack (PyTorch and friends), run as-is on these machines. This is how Sagebrush covers serious machine learning.
- **In:** the GPU class pilot starting Feb 1, 2027.

## Decisions log

Record each scope change here: the date, the decision, and William's words.

- 2026-12-05: LaTeX motivation: portability, speed, flexibility, integration with math software; the next step beyond KaTeX to real documents; not production PDF, not 100% of LaTeX, not the long tail of packages.
- 2026-12-05: Machine learning: build its math at teaching scale; host the real ML stack rather than rebuild it. Principle: build where the open ecosystem is missing or restrictive, host where it's already good.
- 2026-12-05: LaTeX: 80% of TikZ in; real arXiv papers as the yardstick. Math is the boundary; MATLAB's math toolboxes in; the 80% is measured by agent-friction experiments; Lean proofs the long-run direction (tentative).
- 2026-12-04: LaTeX-to-PDF is out: "I don't think we need to do latex-to-pdf at all. It feels out of scope to me."
- 2026-12-04: Jupyter-in-unkernel is out: "jupyterlite can solve the same problem significantly better... Running an agent like claude-code in unkernel does make sense... But that's a very different problem."
