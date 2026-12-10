# sagebrush

> **Early alpha, pre-launch:** Sagebrush is not yet security-hardened.
> Don't store anything sensitive in it. See [SECURITY.md](https://github.com/sagemathinc/sagebrush/blob/master/SECURITY.md).

Python 3.14 on a JavaScript runtime, aimed at research mathematics.

```
npx sagebrush                 # interactive prompt (tab completion, history)
npx sagebrush script.py       # run a program
npx sagebrush -c 'print(2**200)'
npx sagebrush --sage          # Sage syntax: 2^3 == 8, 2/3 is exact, factor(), ...
npx sagebrush --magma f.mag   # Magma (--matlab: MATLAB)
npx sagebrush --search 'class group'   # search every function's documentation
npx sagebrush notebook        # the Sagebrush notebook in your browser, running Python here
```

`sagebrush --help` lists every option, including the `board` and `latex` commands.

or `npm install -g sagebrush`, then `sagebrush`.

It needs Node 18 or newer (the Node 18 that `apt` installs on Ubuntu 24.04 works). `sagebrush latex render --png`
and `--pdf` need Node 22 or newer, which has WebSocket; everything else runs on 18. With no Node at all, as on a
stock GPU pod, `pip install sagebrush` gives the same engines from Python 3.10 or later.

On Linux with a small user virtual-address range (for example, browser Linux
guests), the Node launcher enables inline WebAssembly bounds checks before
loading the engine. This avoids large wasm guard-region reservations without
raising the JS heap limit. It uses a low highest mapping in `/proc/self/maps`
as a conservative compatibility hint; unreadable or unknown maps leave Node
unchanged. Existing `NODE_OPTIONS` are preserved. If automatic detection is
unavailable, use `NODE_OPTIONS=--disable-wasm-trap-handler npx sagebrush --sage`
with a Node version that supports that option. Bounds checks can be slower.

## A Jupyter kernel

```
npx sagebrush --install-jupyter-kernel                 # "Sagebrush (Sage)"
npx sagebrush --install-jupyter-kernel --mode all      # + "Sagebrush (Python)", "Sagebrush (Magma)", "Sagebrush (MATLAB)", "Sagebrush (R)"
```

It works in JupyterLab, Notebook, VS Code and any other Jupyter client, and
installing it needs neither Python nor ZeroMQ: the kernel speaks the Jupyter
protocol over its own JavaScript ZeroMQ transport. In the notebook you get:
- Sage syntax with Sagebrush's engines: number fields and class groups,
  modular forms, elliptic curves, exact linear algebra;
- plots as SVG, or as a sharp PNG when the SVG would be over 1 MiB
  (`--figures auto|svg|png|both` when installing; default `auto`);
- streamed output, tab completion, and multi-line input checks;
- Stop (interrupt), which also stops the Rust engines.

`--user` (the default), `--sys-prefix` or `--prefix DIR` choose where the
kernelspec goes, and `--uninstall-jupyter-kernel` removes it. The
self-contained `sagebrush` executable, from the
[releases page](https://github.com/sagemathinc/sagebrush/releases), installs the same
kernel.

- The whole thing is one JavaScript file, with its Python library, the
  notebook page and the WebAssembly engines embedded (`sagebrush latex`
  loads a second file). It runs on Node 18+,
  Deno (`deno run -A`) and Bun.
- Measured for version 0.5.0 on Oct 18, 2026 (Node 26.12, an idle Linux VM
  with an AMD EPYC 7B13, the file cache warm):
  - the installed package is 25.7 MB, its script 25.5 MB;
  - `sagebrush -c 'print(1 + 1)'` takes 400 ms from start to exit (the
    median of 15 runs), with a peak resident memory of 166 MB; most of that
    time is V8 reading and compiling the script;
  - with `import numpy` it takes about 480 ms and 185 MB.
- The language is CPython 3.14's own grammar (the parser is generated from
  `Grammar/python.gram`); syntax errors match CPython's.
- Big integers, `fractions`, `complex`/`cmath`, `re`, `json`, `struct`,
  `collections`, `functools`, `pickle`, … are included. Pure-Python
  packages work too: mpmath 1.3 passes its entire test suite.
- Sandboxing comes for free from the runtime:
  `deno run --allow-read $(which sagebrush)` can read but never write, and
  denied operations raise `PermissionError`.

This is an early release of the Python front end of
[Sagebrush](https://github.com/sagemathinc/sagebrush), with its
Rust/WebAssembly mathematics engines built in.

See `NOTICE.md` for licensing.
