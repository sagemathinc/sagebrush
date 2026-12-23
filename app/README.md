# Sagebrush desktop app (Tauri 2)

The sagebrush.space notebook as an app for macOS, Linux and Windows. The
page runs in the system's web view (WebKit on macOS and Linux, WebView2 on
Windows). On macOS (Apple silicon) and Linux (x64), notebooks run in an
engine process the app ships (the page's own worker in a pinned Node; see
below); on Windows, and where that engine can't start, Python and the
engines run in the web view as WebAssembly, exactly as on the site. The installers are about 10–15 MB.

The Rust shell (`src-tauri/src/lib.rs` and the modules beside it) adds what a web page cannot do:

- **The computer's files.** File → *Open file…* and *Save as…* use the
  system's dialogs. A notebook opened from disk is its `.ipynb` file and is
  saved there as you work.
  A save that failed is sent again only if the file still holds what the app
  last read or wrote there, and is kept as a copy otherwise. Another program
  that writes the file between that check and the write can't be excluded: the
  systems' file calls have no conditional write.
- **The notebook's folder.** The files next to the notebook (up to 64 MB
  each, 256 MB in all) are Python's files, so `loadmat('data.mat')` works.
  What Python writes in its folder goes back next to the notebook.
- **Opening files.** Double-clicking a `.ipynb` or `.sage` file opens it
  (the installers register the types), and so do paths on the command line
  and `open -a Sagebrush f.ipynb`.
- **Cross-origin isolation.** The page is served with COOP/COEP, so Stop
  raises KeyboardInterrupt and keeps the variables, as on the site.

The page itself is `web/index.html`, in its "app mode" (`window.__TAURI__`).
The service worker is off in the app, since the app's files are local.

## Build

The last step needs the Tauri 2 CLI, which isn't part of Rust or of this
repository's dependencies: install it once, either as CI does (npm) or
with cargo:

```sh
npm install -g @tauri-apps/cli@^2               # as .github/workflows/app.yml does: the `tauri` command
cargo install tauri-cli --version "^2" --locked  # or this: the `cargo tauri` subcommand
```

On Linux, install WebKitGTK and the other libraries Tauri links against
first (as `.github/workflows/app.yml` does), or the build fails at the link
step on missing `glib-2.0`, `atk` and the like:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
```

Then, from the repository's root, `scripts/build-all.sh` builds everything
the app needs and then the app, checking the prerequisites first
(DEVELOPMENT.md). By hand, the steps the app needs are:

```sh
pnpm install --frozen-lockfile
pnpm run build && node scripts/build-cli.mjs   # the Python library
bun web/build.ts                               # the notebook page (web/dist); bun 1.4.4
# (if it stops with "web/js-dependencies.json changed": node scripts/third-party-notices.mjs, then bun web/build.ts again)
node app/build-frontend.mjs                    # app/dist: the page's files for the app
node app/engine/bundle.mjs                     # macOS and Linux: the engine the app ships (below)
cd app/src-tauri && tauri build                # or `cargo tauri build`, or `npx @tauri-apps/cli@2 build`
```

The Tauri command must run in `app/src-tauri` (where `tauri.conf.json` is).
Without the CLI installed, `cargo tauri build` fails with "no such command:
tauri".

The bundles are in
`app/src-tauri/target/release/bundle/` (`.app`/`.dmg`, `.deb`/`.AppImage`/`.rpm`,
`.msi`/`.exe`). They are not signed or notarized. The `mac-release` job in
`.github/workflows/app.yml` (for an `app-v*` tag, or a dispatch with `sign`)
builds the Mac app signed and notarized.

A plain `cargo build` in `app/src-tauri` (no CLI) builds only the binary,
in debug mode, as `target/debug/sagebrush-app`, without any bundle. It is
Tauri's development build (`tauri` without its `custom-protocol` feature),
but since `tauri.conf.json` sets no `devUrl`, it still embeds `app/dist`
(`frontendDist`) when it compiles. So it needs no dev server; build
`app/dist` first, or the compile stops: "The `frontendDist` configuration
is set to ... but this path doesn't exist". Releases use the CLI's build:
optimized, the production `custom-protocol` build, and bundled.

## Self-test

```sh
node app/selftest/run.mjs app/src-tauri/target/release/sagebrush-app
```

This starts the app with `SAGEBRUSH_APP_SELFTEST` pointing at a copy of
`app/selftest/selftest.ipynb`. The page opens that notebook from disk and
runs it: Sage factors $2^{64}+1$, Python reads `data.csv` from the
notebook's folder and writes a file there, and a 3D plot is drawn. It then
checks the file Python wrote and saves the notebook. The app prints the
report and exits. CI (`.github/workflows/app.yml`) builds the app and runs
this self-test on macOS, Linux (under xvfb) and Windows.

On Android, a debug build runs the same notebook when it finds it in the
app's own files directory (`files/selftest/`, put there with `adb shell
run-as`), and writes its report next to it:
`bash app/selftest/android-selftest.sh <the debug APK>` does this on a
connected emulator or device, and
`.github/workflows/app-mobile-selftest.yml` runs it on an emulator (it
reports whether the page is cross-origin isolated in Android's WebView).

## The engine subprocess

`app/engine/` is the engine the desktop app is moving to
(`design/native-desktop.md`): a separate process that the app talks to over
its stdin and stdout, one versioned protocol (`app/engine/serve.mjs`), in
frames (`app/engine/frames.mjs`). Each interpreter in it is the page's own
worker (`web/dist/sagebrush-worker.js`), unchanged, in a Node worker thread,
with most of the computer's memory rather than a browser tab's:

```sh
node app/engine/main.mjs --stdio --root web/dist
node web/test-app-engine.mjs        # its tests
```

The app ships one on macOS (Apple silicon) and Linux (x64)
(`app/engine/bundle.mjs`, before the build): Node 24.22.3, pinned by its
SHA-256 for each, beside the app's executable (`externalBin` in
`tauri.macos.conf.json` and `tauri.linux.conf.json`; on macOS signed with the
app, with `entitlements.plist`: the two JIT entitlements Node needs under the
hardened runtime), and the engine and its interpreter's files in the app's
resources. The app starts it when a notebook runs (`src/engine.rs`), and a
notebook that may change files runs there. Where it can't start (on Linux, a C
library older than Node 24 needs: glibc 2.28), the page runs Python itself.
`SAGEBRUSH_APP_ENGINE=off` runs without it, as on Windows for now;
`SAGEBRUSH_APP_ENGINE=<main.mjs>` (with `SAGEBRUSH_APP_ENGINE_ROOT`, and
`SAGEBRUSH_APP_ENGINE_NODE`) runs another.

## Next

- Signing: an Apple Developer ID with notarization, and Windows code signing.
- Updates: Tauri's updater plugin, fed from get.sagebrush.space.
- Native menus, recent files, and several windows.
- The engine subprocess above in the app, then the Rust engines in it
  natively instead of as WebAssembly, for speed and for computations bigger
  than WebAssembly's 4 GB.
- iOS and Android, from this same project (Tauri 2 mobile). CI already
  builds both and runs the app's self-test on an Android emulator and an
  iPhone simulator; neither is signed for distribution yet.
