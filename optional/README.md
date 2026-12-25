# Optional packages

The design is plan-modular-packages-r4 (approved Oct 23 2026). Optional packages are Python packages kept outside the core, under `optional/<name>/`.

**They never change the core.**
- Nothing here is an input of the build id, the browser worker's manifest or the CLI bundle.
- A change only under `optional/` runs none of the default CI suites (`scripts/ci-paths.mjs`).
- `scripts/size-budget.mjs` fails a core build that grows, or that contains an optional package.

**A package may stand for a distribution.** `"distribution": "<project name>"` in its manifest (pandas: `"pandas"`; sklearn: `"scikit-learn"`) goes into the set's index with the package's version. With the set in use, `importlib.metadata.version(name)` answers it, by the normalized name, as CPython's does; a set has one package per distribution name.

**They are published as package sets.** A set is content-addressed: its id is the SHA-256 of its index, and the index pins every chunk and file. A notebook pins the set it runs with.

**Hosts.** Every host checks every byte against those pins before using it (`src/pkgset.ts`):
- the browser worker (`web/pkgset-browser.ts`, and the service worker's rule in `web/sw.js`);
- the CLI (`sagebrush --pkgset ID|FILE`, `src/pkgcache.ts`);
- the grader's Dynamic Worker child (`installPackageSet` + `premountPackages`).

## A package

```
optional/<name>/
  sagebrush.json      name "@sagebrush/<name>", version, kind "optional", modes,
                      python {root, modules}, requires (exact ids), optional_requires
                      (exact ids; optional), private_prefix, provides (optional),
                      distribution (optional), oracle (optional),
                      files (every shipped file -> SHA-256)
  py/...              the shipped files (python.root)
  tests/test_*.py     programs whose printed output is checked (tests/test_*.out, or the oracle)
  known.json          accepted differences from the oracle, each with a reason
  contract-declarations.json   reviewed exceptions to the contract lint, one exact line each
  README.md
```

## The contract

Optional packages are **reviewed first-party code**. `scripts/optional-packages.mjs check` is a contract lint, not a sandbox.

**A package may use:**
- the public names in `core-api-surface.json` (modules, their names and their public types' members, with the level each appeared at);
- the documented protocols (`_repr_html_`, `__array__`, the number and sequence dunders, …);
- its own names;
- the public names of the packages it `requires`, at their exact ids: the modules their manifests list, and those modules' public names. Their private modules and names, and any change to them, are findings no declaration waives; so is importing any module of a package it doesn't require at that exact id. A required package's module object may be used only as the base of an attribute (`pd.DataFrame`): bound to another name, passed, returned or stored, it's a hard finding. A name bound from a required package's names, through assignment, destructuring, `for`, `with`, a comprehension or `:=`, counts as that package's: changing its attributes or reading its private names is hard too. In a package that requires another, a private name on anything but `self` or `cls` that isn't the package's own prefix is always hard. The lint follows a required package's names through the bindings above, not into a function they're passed to: a public attribute changed through a parameter is left to the review every optional package gets as first-party code.
- the public names of the packages in its `optional_requires`, under the same rules as `requires`. These are packages it imports only on some calls, as scikit-learn imports pandas only for a DataFrame. They aren't in the set's `requires`, so importing the package doesn't fetch them: they are fetched when first imported, and where the set doesn't hold them, that import raises ImportError.

**Banned whatever their arguments:**
- reflection and dynamic import (`importlib` but its read-only `importlib.resources` and `importlib.metadata`, imported `as` a name or from; `import importlib.resources` alone binds `importlib`; `files(anchor)` imports the module its anchor names, so the anchor is a module, `__name__`, `__package__` or a literal name, checked as an import of it; `__import__`, `builtins`, `eval`/`exec`/`compile`, `getattr`/`setattr`/`hasattr`/`vars`/`dir`, `__dict__`, `sys.modules`), and aliases of them;
- private core names;
- changing core modules or types.

A package-private attribute on anything but `self`/`cls` starts with the package's `private_prefix`.

A reviewed exception is one entry in `contract-declarations.json`: `{file, line, construct, target, reason}`, plus, for a dynamic access, `access` (the core name it reaches) and `call` (the parameter names it passes). A `reference` to a core name outside the Core API is waived the same way, by one exact file, line and target: a reference declaration names its target, and one without a target waives nothing. A declared access counts as a use of `access`, at the level of the parameters in `call`. Without `call`, it takes that name's highest parameter level.

**The lint computes the package's `core_req`:** the highest level its uses need, including the levels of the parameters its calls pass. An older engine refuses a set that needs more.

## Commands

```
node scripts/optional-packages.mjs check [NAME...]
node scripts/optional-packages.mjs pin NAME...
node scripts/optional-packages.mjs build --out DIR [--pre] [--costs FILE] [NAME...]   # prints the set id
node scripts/optional-packages.mjs test --pkgset DIR/pkgset/<id>.json [NAME...]
node build/cli/pyjs.cjs --pkgset DIR/pkgset/<id>.json -c "import hello; print(hello.greet())"
```

The tier is `.github/workflows/optional.yml`. A core change that adds to the public surface doesn't record it: after it merges, master's `core-api-stamp` job records the additions at the next level (`node scripts/core-api-surface.mjs --stamp`, which also sets `CORE_API_LEVEL` in `src/pkgset.ts`) and sends that through the merge queue. A pull request edits `core-api-surface.json` and `CORE_API_LEVEL` only as exactly a stamp (CI's `--pr-check`, and `--verify-stamp`, which recomputes the stamp on CI's own build). A removal or an incompatible change is still a reviewed `core-api-changes.json` entry in the pull request that makes it.

An optional package that uses a newly added core name needs that name recorded first: the package lint reads `core_req` from `core-api-surface.json`, and fails on a name it doesn't record. So it takes three merges in this order: the core addition, then its stamp (master's core-api-stamp job opens it), then the package.
