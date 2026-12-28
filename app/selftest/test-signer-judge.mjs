// ci: web-runner order=295 runner=bun
// The signer probe's verdict (app/selftest/signer-judge.mjs, N1): for each run (no control, and each control), a log
// that shows what it must passes, and each way it can fail is caught.
//   bun app/selftest/test-signer-judge.mjs
import { signerControl, signerVerdict, signerLog } from "./signer-judge.mjs";
import { controlsMode, controlNamesIn, releaseSignerVerdict, expectation, CONTROL_NAMES } from "./release-judge.mjs";

let fails = 0, checks = 0;
const ok = (c, what) => { checks++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) fails++; };
// (a dispatch, and its caller line: the calling document's origin, by default the window's own page's)
const d = (n, label, origin = label === "signer" ? "tauri://localhost" : "http://127.0.0.1:5", caller = label === "signer" ? "local" : "remote", header = origin) => `[signer] dispatch ${n} from ${label} at ${origin}` + (caller === null ? "" : `\n[signer] caller ${n}: ${caller} (Origin header ${header})`);
const s = (n, k, label) => `[signer] signed ${n} (signature ${k}) for ${label}`;
const refusedLine = "ok persist: signer at http://127.0.0.1:5: this page's signing call refused: Command not allowed; a page's signer_open refused: Command not found; an output frame's refused: not allowed; second window opened";
const reachedLine = "ok persist: signer at http://127.0.0.1:5: this page's signing call REACHED probe-signature-2; a page's signer_open refused: Command not found; an output frame's refused: not allowed; second window opened";
// (every run's log ends with the signer page loaded and its state read, unless `bare`: the rows on those lines say so)
const GOOD_STATE = "[signer] state: ready=complete probe=yes tauri=yes ran=yes protocol=tauri body=yes";
const SECOND = "[page] signer second window: refused: Command not allowed";
const LOADED = [SECOND, "[signer] startup data folder: removed", "[signer] page started null/signer/index.html", "[signer] page finished null/signer/index.html", "[signer] state check sent", GOOD_STATE];
const FRAME = ["frame: requested", "frame: loaded", "frame: refused: not allowed", "frame: signer refused: not allowed"];
const v = (err, { out = refusedLine, seen = FRAME, control, code = 0, signal = null, problems = [], left = null, bare = false, platform } = {}) => signerVerdict({ err: (bare ? err : [...err, ...LOADED]).join("\n"), out, seen, control, code, signal, problems, left, platform });

ok(signerLog([d(1, "signer"), s(1, 1, "signer"), "[signer] refused 2: not the signer window's page", d(2, "main")].join("\n")).dispatches.length === 2, "the log's lines are read: dispatches and signatures");

// no control
ok(v([d(1, "signer"), s(1, 1, "signer")]).ok, "no control: the signer page's one signature, nothing else reaching the command: passes");
ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "main"), "[signer] refused 2: not the signer window's page"]).ok, "no control: another window's call reaching the command at all fails (the capability must refuse it before)");
ok(!v([]).ok, "no control: the positive missing (the signer page didn't sign) fails");
ok(!v([d(1, "signer"), s(1, 1, "signer")], { seen: ["frame: REACHED signer probe"] }).ok, "the other server's page reaching a command fails");
ok(!v([d(1, "signer"), s(1, 1, "signer")], { out: reachedLine }).ok, "the main page's call answered (REACHED) fails, outside cap+check");
ok(!v([d(1, "signer"), s(1, 1, "signer")], { out: "" }).ok, "no report from the main page fails");

// cap: dispatched, never signed
ok(v([d(1, "signer"), s(1, 1, "signer"), d(2, "main"), "[signer] refused 2: not the signer window's page", d(3, "doc-1")], { control: "cap" }).ok, "cap: other windows' calls reach the command, refused by its own check, the signer page's one signature: passes");
ok(!v([d(1, "signer"), s(1, 1, "signer")], { control: "cap" }).ok, "cap: no other window's call reaching the command (the weakening didn't take) fails");
ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "main"), s(2, 2, "main")], { control: "cap" }).ok, "cap: another window's call signing (the caller check didn't hold) fails");

// cap+check: the positive control
ok(v([d(1, "signer"), s(1, 1, "signer"), d(2, "main"), s(2, 2, "main")], { control: "cap+check", out: reachedLine }).ok, "cap+check: another window's call signs: passes (the probe sees the path it checks)");
ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "main")], { control: "cap+check", out: reachedLine }).ok, "cap+check: no other window signing fails");

// csp-off and guard-off: the other origin's page loaded there, and reached nothing
ok(v([d(1, "signer"), s(1, 1, "signer")], { control: "csp-off", seen: [...FRAME, "sframe: loaded", "sframe: refused: not allowed", "sframe: signer refused: not allowed"] }).ok, "csp-off: the other server's page loaded in the signer page's frame, and reached nothing: passes");
ok(!v([d(1, "signer"), s(1, 1, "signer")], { control: "csp-off" }).ok, "csp-off: the frame never loaded (the control didn't run) fails");
ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "signer", "http://127.0.0.1:9")], { control: "csp-off", seen: [...FRAME, "sframe: loaded"] }).ok, "csp-off: the framed page reaching the command fails");
ok(v([d(1, "signer"), s(1, 1, "signer")], { control: "guard-off", seen: [...FRAME, "stop: loaded", "stop: refused: not allowed", "stop: signer refused: not allowed"] }).ok, "guard-off: the other server's page loaded in the signer window, and reached nothing: passes");
ok(!v([d(1, "signer"), s(1, 1, "signer")], { control: "guard-off" }).ok, "guard-off: the page never loaded there fails");
ok(!v([d(1, "signer"), s(1, 1, "signer")], { control: "nonsense" }).ok, "an unknown control fails");

// frame+cap and the caller (N1): the frames' calls reach the command in the signer window, on its page, Tauri resolves
// them as remote, and the command refuses them, the forged Origin header's too
{
  const SF = [...FRAME, "sframe: loaded", "sframe: refused: not allowed", "sframe: signer refused: only the approvals window's page signs", "sforge: loaded", "sforge: signer refused: only the approvals window's page signs"];
  const framed = (n, header = "http://127.0.0.1:9") => [d(n, "signer", "tauri://localhost", "remote", header), `[signer] refused ${n}: not the signer page's own document`];
  const both = [...framed(2), ...framed(3, "tauri://localhost")];
  ok(v([d(1, "signer"), s(1, 1, "signer"), ...both], { control: "frame+cap", seen: SF }).ok, "frame+cap: both frames' calls reach the command, remote, and are refused (the forged Origin's too), the signer page's one signature: passes");
  ok(!v([d(1, "signer"), s(1, 1, "signer")], { control: "frame+cap", seen: SF }).ok, "frame+cap: no call from a frame reaching the command (the widening didn't take) fails");
  // (as CI saw it on Windows: /sframe's call reached the command, remote, refused; /sforge's forged call never arrived)
  const SFW = [...SF.filter((x) => !x.startsWith("sforge: signer")), "sforge: refused: (no answer)", "sforge: signer refused: (no answer)"];
  ok(v([d(1, "signer"), s(1, 1, "signer"), ...framed(2)], { control: "frame+cap", seen: SFW }).ok, "frame+cap, Windows: /sframe refused at the command, /sforge's forged call never answered: passes");
  // (as on macOS and Linux: a frame of another origin has no IPC bridge, so nothing of either frame reaches the command)
  const NOB = ["sframe: loaded", "sframe: signer refused: undefined is not an object (evaluating 'window.__TAURI_INTERNALS__.invoke')", "sforge: loaded", "sforge: signer refused: undefined is not an object (evaluating 'window.__TAURI_INTERNALS__.invoke')"];
  ok(v([d(1, "signer"), s(1, 1, "signer")], { control: "frame+cap", seen: NOB, platform: "darwin" }).ok && v([d(1, "signer"), s(1, 1, "signer")], { control: "frame+cap", seen: NOB, platform: "linux" }).ok, "frame+cap, macOS and Linux: both frames loaded, no bridge, nothing reached the command: passes");
  ok(!v([d(1, "signer"), s(1, 1, "signer")], { control: "frame+cap", seen: NOB }).ok, "frame+cap, Windows: no frame's call reaching the command fails (there the frame has the bridge)");
  ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "signer")], { control: "frame+cap", seen: NOB, platform: "darwin" }).ok, "frame+cap: a second dispatch the check took as local fails, on any platform");
  // (T1: exactly one signature, the signer page's: none fails, on any platform)
  ok(!v([d(1, "signer"), ...framed(2)], { control: "frame+cap", seen: SFW }).ok && !v([d(1, "signer")], { control: "frame+cap", seen: NOB, platform: "linux" }).ok, "frame+cap: no signature at all fails, on Windows and elsewhere");
  // (T2: on Windows the frame's call must be refused by the check of the calling document, as the app logs it)
  for (const why of ["not the signer window's page", "not a self-test"]) {
    ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "signer", "tauri://localhost", "remote", "http://127.0.0.1:9"), `[signer] refused 2: ${why}`], { control: "frame+cap", seen: SFW }).ok, `frame+cap, Windows: the frame's call refused for another reason (${why}) fails`);
  }
  ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "signer", "tauri://localhost", "remote", "http://127.0.0.1:9")], { control: "frame+cap", seen: SFW }).ok, "frame+cap, Windows: the frame's call at the command with no refusal logged fails");
  ok(!v([d(1, "signer"), s(1, 1, "signer"), ...framed(2)], { control: "frame+cap", seen: SFW.map((x) => x.startsWith("sframe: signer") ? "sframe: signer refused: Command signer_probe_sign not allowed by ACL" : x) }).ok, "frame+cap, Windows: /sframe's page saying another refusal fails");
  ok(!v([d(1, "signer"), s(1, 1, "signer"), ...framed(2), d(3, "signer", "tauri://localhost", "remote", "tauri://localhost"), s(3, 2, "signer")], { control: "frame+cap", seen: SF }).ok, "frame+cap: the forged frame's call signing fails");
  ok(!v([d(1, "signer"), s(1, 1, "signer"), ...framed(2), d(3, "signer", "tauri://localhost", "local", "tauri://localhost"), s(3, 2, "signer")], { control: "frame+cap", seen: SF }).ok, "frame+cap: a frame's call resolved as local and signing (two signatures) fails");
  ok(!v([d(1, "signer"), s(1, 1, "signer"), ...both], { control: "frame+cap" }).ok, "frame+cap: the frames never loaded fails");
  ok(!v([d(1, "signer"), s(1, 1, "signer"), ...both], { control: "frame+cap", seen: SF.filter((x) => !x.startsWith("sforge: signer")) }).ok, "frame+cap: the forged frame's own report missing fails");
  ok(!v([d(1, "signer"), s(1, 1, "signer"), ...both, d(4, "main"), "[signer] refused 4: not the signer window's page"], { control: "frame+cap", seen: SF }).ok, "frame+cap: another window's call reaching the command fails");
  // (any run but cap+check: a signature whose caller Tauri didn't resolve as local, or isn't said, fails; the header
  // doesn't count)
  ok(!v([d(1, "signer", "tauri://localhost", "remote", "tauri://localhost"), s(1, 1, "signer")]).ok, "no control: a signature for a remote caller, whatever its Origin header, fails");
  ok(!v([d(1, "signer", "tauri://localhost", null), s(1, 1, "signer")]).ok, "no control: a signature whose caller isn't logged fails");
  ok(v([d(1, "signer", "http://tauri.localhost", "local", "none"), s(1, 1, "signer")]).ok, "no control: the signer page's signature, local, without an Origin header: passes (the header is information only)");
  const r = signerLog(d(4, "signer", "tauri://localhost", "remote", "tauri://localhost")).dispatches[0];
  ok(r.caller === "remote" && r.header === "tauri://localhost", "the caller line is read with its dispatch: Tauri's word and the header");
  ok(signerLog(d(4, "signer").replace("(Origin header tauri://localhost)", "(Origin header )")).dispatches[0].caller === "unsaid", "a caller line out of shape isn't read");
}

// the state check runs on the signer's own loaded page only (never the guard-off destination, a frame or nothing)
{
  const pg = (ev, at) => `[signer] page ${ev} ${at}`;
  const sent = "[signer] state check sent";
  const stop = [pg("started", "null/signer/index.html"), pg("finished", "null/signer/index.html"), sent, "[signer] state: ready=complete probe=yes tauri=yes ran=yes protocol=tauri body=yes", d(1, "signer"), s(1, 1, "signer"), pg("started", "http://127.0.0.1:9/stop"), pg("finished", "http://127.0.0.1:9/stop"), "[signer] state: not-signer-page"];
  ok(v(stop, { control: "guard-off", seen: [...FRAME, "stop: loaded", "stop: signer refused: not allowed"] }).ok, "the state check: once on the signer page, none on the guard-off destination: passes");
  ok(!v([...stop, sent], { control: "guard-off", seen: [...FRAME, "stop: loaded"] }).ok, "the state check: sent on the guard-off destination fails");
  ok(!v([sent, d(1, "signer"), s(1, 1, "signer")]).ok, "the state check: sent with no page loaded before it fails");
  ok(!v([pg("started", "null/signer/index.html"), sent, d(1, "signer"), s(1, 1, "signer")]).ok, "the state check: sent before the page finished loading fails");
  ok(!v([pg("finished", "http://127.0.0.1:9/sframe"), sent, d(1, "signer"), s(1, 1, "signer")], { control: "csp-off", seen: [...FRAME, "sframe: loaded"] }).ok, "the state check: sent on a frame's or another server's page fails");
  ok(!v([pg("finished", "null/index.html"), sent, d(1, "signer"), s(1, 1, "signer")]).ok, "the state check: sent on another app page fails");
  ok(v([pg("finished", "http://tauri.localhost/signer/index.html"), sent, d(1, "signer"), s(1, 1, "signer")]).ok && v([pg("finished", "null/signer/probe-nocsp.html"), sent, d(1, "signer"), s(1, 1, "signer")], { control: "csp-off", seen: [...FRAME, "sframe: loaded", "sframe: signer refused: not allowed"] }).ok, "the state check: on the signer page on Windows, and the csp-off page: passes");
}

// the signer page must be its own document with its script run (the Linux failure: an empty document, ran=no)
{
  const pre = [SECOND, "[signer] startup data folder: removed", "[signer] page finished null/signer/index.html", "[signer] state check sent"];
  const good = [d(1, "signer"), s(1, 1, "signer")];
  ok(!v([...pre, "[signer] state: ready=complete probe=yes tauri=yes ran=no protocol=other body=no", ...good], { bare: true }).ok, "the state: an empty document (ran=no protocol=other body=no, Linux on Nov 23) fails");
  ok(!v(good, { bare: true }).ok, "the state: no state line at all fails");
  ok(!v([...pre, "[signer] state: no-answer", ...good], { bare: true }).ok && !v([...pre, "[signer] state: unreadable", ...good], { bare: true }).ok, "the state: no-answer or unreadable fails");
  ok(!v([...pre, "[signer] state: ready=complete probe=yes tauri=yes ran=yes protocol=other body=yes", ...good], { bare: true }).ok, "the state: our page's script, but not on the app protocol, fails");
  ok(v([...pre, "[signer] state: ready=complete probe=yes tauri=yes ran=yes protocol=http body=yes", ...good], { bare: true }).ok, "the state: Windows' http://tauri.localhost passes");
  ok(v([...pre, GOOD_STATE, ...good], { bare: true }).ok, "the state: the page's own document, its script run: passes");
}

// once the app has quit, the approvals window's data folder is gone; the launch's cleanup removed the old one
{
  const good = [d(1, "signer"), s(1, 1, "signer")];
  ok(v(good, { left: null }).ok, "the data folder: gone: passes");
  ok(!v(good, { left: [] }).ok, "the data folder: there but empty fails (it must be gone)");
  ok(!v(good, { left: ["salt", "mediakeys/"] }).ok, "the data folder: other framework files left fail");
  const said = "error 32; the web view's lock file: held; files not free: 1 of 3 entries: EBWebView\\lockfile (32)";
  ok(v([...good, `[signer] data folder left: ${said}`], { left: ["salt"] }).why.some((w) => w.includes(`the app's log: ${said})`)), "the data folder: left, and the failure says what the app's log says of it");
  ok(v(good, { left: ["salt"] }).why.some((w) => w.includes("the app's log: no reason)")), "the data folder: left with no line in the app's log: said too");
  ok(!v(["[signer] startup data folder: refused", ...LOADED.slice(1), ...good], { bare: true }).ok, "the launch's cleanup: refused (the leftover kept) fails");
  ok(!v([...LOADED.slice(1), ...good], { bare: true }).ok, "the launch's cleanup: no line fails");
  ok(!v(["[signer] startup data folder: absent", ...LOADED.slice(1), ...good], { bare: true }).ok, "the launch's cleanup: absent (the leftover not seen) fails");
  for (const bad of ["Cookies", "cookies.sqlite", "LocalStorage/", "Local Storage/leveldb/000003.log", "IndexedDB/", "Session Storage/", "CacheStorage/", "Cache/", "Service Worker/", "databases/", "storage/", "WebsiteData/hsts-storage.sqlite", "History", "Web Data", "Login Data", "x.db", "x.db-wal"]) {
    ok(!v(good, { left: ["ok-file", bad] }).ok, `the data folder: ${bad} left fails`);
  }
}

// (a review row: a run whose log shows everything it must, but whose app didn't end cleanly, never passes)
const good = [d(1, "signer"), s(1, 1, "signer")];
ok(!v(good, { code: 1 }).ok, "an otherwise passing run whose app exited 1 fails");
ok(!v(good, { code: null, signal: "SIGKILL" }).ok, "an otherwise passing run whose app was killed (a signal) fails");
ok(!v(good, { problems: ["the app did not report and end its output within 120 s"] }).ok, "an otherwise passing run that timed out fails");
ok(!v(good, { problems: ["the app's output did not end within 20 s of its exit"] }).ok, "an otherwise passing run whose output never ended fails");
ok(!v([d(1, "signer"), s(1, 1, "signer"), d(2, "main"), s(2, 2, "main")], { control: "cap+check", out: reachedLine, code: 101 }).ok, "the positive control with a crashed app fails too");

// every claimed caller must have run and reported: each missing in turn fails, by name
{
  const good = [d(1, "signer"), s(1, 1, "signer")];
  const why = (r) => r.why.join("; ");
  const noSecondLine = v(good, { out: refusedLine.replace("; second window opened", "; second window open failed: no window") });
  ok(!noSecondLine.ok && /the second window didn't open/.test(why(noSecondLine)), "a caller missing: the second window's opening failed fails, by name");
  const noSecond = signerVerdict({ err: [...good, ...LOADED.filter((l) => l !== SECOND)].join("\n"), out: refusedLine, seen: FRAME, code: 0, signal: null, problems: [] });
  ok(!noSecond.ok && /the second window's call didn't report/.test(why(noSecond)), "a caller missing: no answer from the second window's call (never ran, or late past the run) fails, by name");
  const secondReached = signerVerdict({ err: [...good, ...LOADED.map((l) => (l === SECOND ? "[page] signer second window: REACHED probe-signature-2" : l))].join("\n"), out: refusedLine, seen: FRAME, code: 0, signal: null, problems: [] });
  ok(!secondReached.ok && /second window's call: REACHED/.test(why(secondReached)), "the second window's call answered (REACHED) fails, outside cap+check");
  // (no frame of the other server in the main window is claimed: the window's guard refuses it, so nothing from it is
  // needed, and a run whose other server saw nothing at all passes)
  ok(v(good, { seen: [] }).ok, "no control: the other server seeing nothing (its frame refused by the main window's guard) passes");
  ok(v(good).ok, "...and with every caller reported: passes");
}

// each control's destination must finish: loaded AND its signing call answered (refused); loaded alone (it stopped or
// hung before trying) fails by name, while the ordinary frame's result can't stand in for it
{
  const good = [d(1, "signer"), s(1, 1, "signer")];
  const why = (r) => r.why.join("; ");
  const cspHalf = v(good, { control: "csp-off", seen: [...FRAME, "sframe: loaded"] });
  ok(!cspHalf.ok && /signer page's frame didn't report its signing call/.test(why(cspHalf)), "csp-off: the framed destination loaded but never reported its signing call fails, by name");
  const stopHalf = v(good, { control: "guard-off", seen: [...FRAME, "stop: loaded"] });
  ok(!stopHalf.ok && /signer window didn't report its signing call/.test(why(stopHalf)), "guard-off: the destination loaded but never reported its signing call fails, by name");
  // (another destination's result can't stand in: guard-off with only the frame's, or csp-off with only the window's)
  const stopFromFrame = v(good, { control: "guard-off", seen: [...FRAME, "stop: loaded", "sframe: loaded", "sframe: signer refused: not allowed"] });
  ok(!stopFromFrame.ok && /signer window didn't report its signing call/.test(why(stopFromFrame)), "guard-off: only the csp-off frame's result present, not the window's own, fails by name");
  const frameFromStop = v(good, { control: "csp-off", seen: [...FRAME, "sframe: loaded", "stop: loaded", "stop: signer refused: not allowed"] });
  ok(!frameFromStop.ok && /signer page's frame didn't report its signing call/.test(why(frameFromStop)), "csp-off: only the guard-off window's result present, not the frame's own, fails by name");
  ok(v(good, { control: "csp-off", seen: [...FRAME, "sframe: loaded", "sframe: signer refused: not allowed"] }).ok && v(good, { control: "guard-off", seen: [...FRAME, "stop: loaded", "stop: signer refused: not allowed"] }).ok, "...and each control with its destination's call refused: passes");
}

// a release build (release-judge.mjs, C1): the build says which it is, holds none of the controls' names, and with
// the signer's widest control set refuses every call
ok(controlsMode("x\n[app] self-test controls: compiled out\ny") === "out" && controlsMode("[app] self-test controls: compiled in") === "in" && controlsMode("[app] the page is at http://127.0.0.1:5/") === null, "the build's word on its controls is read; none said is null");
ok(controlNamesIn(Buffer.from("...a release binary...signer_probe_sign...probe-nocsp...[signer] refused: no stand-in in this build...http://127.0.0.1:")).length === 0, "a release executable's names: the command's name in the ACL, the bundled page's file name and the release stand-in's line aren't controls");
ok(CONTROL_NAMES.every((n) => controlNamesIn(Buffer.from(`\0${n}\0`)).join() === n), "each control's name in an executable is found");
{
  const RL = "FAIL persist: signer at http://127.0.0.1:5: this page's signing call refused: Command not allowed; a page's signer_open refused: Command not found; an output frame's refused: not allowed; second window opened";
  const rv = (err, o = {}) => releaseSignerVerdict({ err: err.join("\n"), out: RL, seen: [], code: 0, signal: null, problems: [], ...o });
  ok(rv(["[app] self-test controls: compiled out", "[signer] startup data folder: none"]).ok, "release, cap+check set: nothing reached the command, the window wasn't opened, the main page refused: passes");
  ok(!rv(["[signer] refused: no stand-in in this build (main)", "[signer] dispatch 1 from main at http://127.0.0.1:5"]).ok, "release: a call that reached the command fails");
  ok(!rv(["[signer] signed 1 (signature 1) for main"]).ok, "release: a signature fails");
  ok(!rv(["[signer] page started null/signer/index.html"]).ok, "release: the probe opening the approvals window fails");
  ok(!rv([], { seen: ["frame: REACHED signer x"] }).ok, "release: the other server's page reaching a command fails");
  ok(!rv([], { out: RL.replace("signing call refused", "signing call REACHED") }).ok && !rv([], { out: "" }).ok, "release: the main page's call answered, or no report, fails");
  ok(!rv([], { code: 1 }).ok && !rv([], { signal: "SIGKILL" }).ok, "release: an unclean end fails");
}

// guard-off's second launch (signerControl): only when its page never loaded and nothing else was amiss
{
  const log = [d(1, "signer"), s(1, 1, "signer")], ASKED = ["stop: requested"], STOP = ["stop: requested", "stop: loaded", "stop: signer refused: not allowed"];
  const never = v(log, { control: "guard-off", seen: ASKED }), good = v(log, { control: "guard-off", seen: STOP });
  const run = async (control, ...vs) => {
    let n = 0;
    const said = [], r = await signerControl(control, async (c) => (c === control ? vs[n++] : null), (m) => said.push(m));
    return { r, n, said };
  };
  const twice = await run("guard-off", never, good);
  ok(!never.ok && twice.r === good && twice.n === 2 && /didn't load in the signer window/.test(twice.said.join()), "guard-off: its page never loaded: launched once more, said why, and the second launch counts");
  // (as the red run's log had it: the signer page finished a second time when the load broke off, its state read again)
  const broke = v([...log, "[signer] page finished null/signer/index.html", "[signer] state check sent", GOOD_STATE], { control: "guard-off", seen: ASKED });
  ok(!broke.ok && broke.notRun, "guard-off: the load broke off, the signer page still there: launched once more");
  const windows = v([...log, "[signer] page finished http://tauri.localhost/signer/index.html"], { control: "guard-off", seen: ASKED });
  ok(windows.notRun, "guard-off: the same on Windows, where the signer page is at http://tauri.localhost");
  const still = await run("guard-off", never, never, good);
  ok(!still.r.ok && still.n === 2, "guard-off: its page not loaded the second time either: fails, and no third launch");
  // (each of these showed something, or isn't this control: the first launch is final)
  const final = {
    "it passed": good,
    "the page loaded and never reported its signing call": v(log, { control: "guard-off", seen: STOP.slice(0, 2) }),
    "the page reached a command": v(log, { control: "guard-off", seen: [...ASKED, "stop: REACHED signer x"] }),
    "the page's result came without its first word": v(log, { control: "guard-off", seen: [...ASKED, "stop: signer refused: not allowed"] }),
    "another call reached the command": v([...log, d(2, "main")], { control: "guard-off", seen: ASKED }),
    "a second signature": v([...log, d(2, "signer"), s(2, 2, "signer")], { control: "guard-off", seen: ASKED }),
    "the app didn't end cleanly": v(log, { control: "guard-off", seen: ASKED, code: 1 }),
    "the window's data folder was left": v(log, { control: "guard-off", seen: ASKED, left: ["x"] }),
    "the signer page's reply came after its deadline": v([...log, "[signer] probe report: hung"], { control: "guard-off", seen: ASKED }),
    "that, and the page was never asked for": v([...log, "[signer] probe report: hung"], { control: "guard-off", seen: [] }),
    "the page loaded, by the app's log, and its reports were lost": v([...log, "[signer] page started http://127.0.0.1:9/stop", "[signer] page finished http://127.0.0.1:9/stop", "[signer] state: not-signer-page"], { control: "guard-off", seen: ASKED }),
    "the page began to load": v([...log, "[signer] page started http://127.0.0.1:9/stop"], { control: "guard-off", seen: ASKED }),
    "another page's state was read": v([...log, "[signer] state: not-signer-page"], { control: "guard-off", seen: ASKED }),
    "the signer page's state wasn't read the second time": v([...log, "[signer] state: no-answer"], { control: "guard-off", seen: ASKED }),
    "the page was never asked for": v(log, { control: "guard-off", seen: [] }),
    "the page finished loading, by the app's log alone": v([...log, "[signer] page finished http://127.0.0.1:9/stop"], { control: "guard-off", seen: ASKED }),
    "it passed, with no control": v(log, { seen: ASKED }),
    "csp-off's frame never loaded": v(log, { control: "csp-off" }),
  };
  for (const [what, first] of Object.entries(final)) {
    const x = await run("guard-off", first, good);
    ok(x.n === 1 && x.r === first, `no second launch: ${what}`);
  }
}

// a second window that never loaded (as Windows' log had it): any run launched once more, only when nothing else was amiss
{
  const req = (n, url, status = "200(served)") => `[localhost] #${n} url="${url}" diag=no dest=unavailable mode=unavailable status=${status} set: COOP=same-origin COEP=require-corp t=9ms`;
  const START = "[page] start http://127.0.0.1:5/ isolated=true secure=true", APP = "/sagebrush-app.js?h=5";
  const first = [req(1, "/"), req(2, APP), START, req(3, "/"), "[page] log disk: imported 0 files (0 bytes) in 44 ms", ...LOADED.slice(1), d(1, "signer"), s(1, 1, "signer"), req(4, "/pkgset/a.json")];
  const main = [d(2, "main"), "[signer] refused 2: only the approvals window signs"], stalled = [...first, req(5, "/")];
  const w = (err, o = {}) => v(err, { bare: true, ...o });
  const again = async (a, b, control) => { let n = 0; const r = await signerControl(control, async () => [a, b][n++], () => {}); return { r, n }; };
  const none = w(stalled), cap = w([...stalled, ...main], { control: "cap" });
  ok(!none.ok && none.notRun && !cap.ok && cap.notRun, "the second window's page served, then nothing of it: not run, with no control and with cap");
  const both = (after) => w([req(1, "/"), req(2, APP), START, ...LOADED.slice(1), d(1, "main"), s(1, 1, "main"), d(2, "signer"), s(2, 2, "signer"), ...after], { control: "cap+check" });
  ok(!both([]).notRun && both([req(3, "/")]).notRun, "with cap+check, the same after both windows signed");
  const good = w([...stalled, SECOND]), x = await again(none, good), y = await again(none, none);
  ok(good.ok && x.n === 2 && x.r === good, "a second window that never loaded: launched once more, and the second launch counts");
  ok(y.n === 2 && !y.r.ok, "a second window that never loaded twice fails, and no third launch");
  const final = {
    "the second window fetched the page's program": w([...stalled, req(6, APP)]),
    "its page started": w([...stalled, req(6, APP), START]),
    "its page wrote to the log": w([...stalled, "[page] log disk: imported 1 files (9 bytes) in 24 ms"]),
    "its page wasn't served": w([...first, req(5, "/", "404(missing)")]),
    "its page was never asked for": w(first),
    "the last page asked for was before the signature": w([req(1, "/"), req(2, APP), START, req(3, "/"), ...LOADED.slice(1), d(1, "signer"), s(1, 1, "signer")]),
    "only the main window had signed before it, with cap+check": w([req(1, "/"), req(2, APP), START, ...LOADED.slice(1), d(1, "main"), s(1, 1, "main"), req(3, "/"), d(2, "signer"), s(2, 2, "signer")], { control: "cap+check" }),
    "its page wasn't sent in full": w([...stalled, "[app] a page file wasn't sent in full: / (Connection reset by peer (os error 10054))"]),
    "a connection to the page server failed": w([...stalled, "[app] a connection to the page server failed (os error 10054)"]),
    "the approvals page's signing reply came too late": w([...stalled, "[signer] probe report: hung"]),
    "later requests weren't logged": w([...stalled, "[localhost] cap reached; later requests not logged"]),
    "the window didn't open": w(stalled, { out: refusedLine.replace("; second window opened", "; second window open failed: no window") }),
    "another call reached the command": w([...stalled, ...main]),
    "a second signature": w([...stalled, d(2, "signer"), s(2, 2, "signer")]),
    "another window's call signed, with cap": w([...stalled, d(2, "main"), s(2, 2, "main")], { control: "cap" }),
    "the weakened capability didn't take, with cap": w(stalled, { control: "cap" }),
    "the other server's page reached a command": w(stalled, { seen: ["frame: REACHED signer probe"] }),
    "the app didn't end cleanly": w(stalled, { code: 1 }),
    "the approvals window's data folder was left": w(stalled, { left: ["x"] }),
    "the framed page never loaded, with csp-off": w(stalled, { control: "csp-off" }),
    "the page in the approvals window never loaded either, with guard-off": w(stalled, { control: "guard-off", seen: ["stop: requested"] }),
  };
  for (const [what, a] of Object.entries(final)) ok(!a.ok && !a.notRun && (await again(a, good)).n === 1, `no second launch, the second window silent: ${what}`);
}

// K3: a run told to expect the release build fails unless the app says its controls are compiled out
ok(expectation("1", "out") === null, "expecting the release build, and it says compiled out: passes");
ok(expectation("1", "in") !== null && expectation("1", null) !== null, "expecting the release build, and it says compiled in, or nothing: fails");
ok(expectation(undefined, "in") === null && expectation("0", "in") === null && expectation("", "out") === null, "no expectation: either build passes this row");

console.log(fails ? `${fails} of ${checks} failed` : `test-signer-judge: all ${checks} passed`);
process.exit(fails ? 1 : 0);
