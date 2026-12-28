// The signer probe's verdict (N1; app/src-tauri/src/signer.rs, run.mjs "signer"): from the app's own log (signer.rs's
// "[signer] dispatch …" and "[signer] signed …" lines, one per call that reached the signing command and per signature)
// and what the other local server's pages said to it, whether each run showed what it must.  Each expectation is
// written out, with the number of calls that reached the command (dispatches) and of signatures:
//   - no control: the approvals window's own page signs once (the positive), and nothing else reaches the command at
//     all: dispatches 1, signatures 1, both the signer window's;
//   - "cap" (the command in the page's capability too): the main page's call reaches the command (dispatches from
//     other windows >= 1), and the command's own caller check refuses it: signatures 1, the signer window's;
//   - "cap+check" (that, and no caller check): another window's call signs (signatures from other windows >= 1): the
//     probe sees the path it checks;
//   - "csp-off" (the signer's page without its CSP, framing the other server's page): that page loaded in the frame,
//     and said what its signing call got (refused), and still nothing of it reached the command: dispatches 1,
//     signatures 1, the signer window's own;
//   - "frame+cap" (that, and the command in the signer window's capability for the other server's origin too): two
//     frames of the other server in the signer page, /sframe and /sforge (whose page may not fetch, so Tauri's script
//     falls back to its postMessage path, with a forged Origin header, "tauri://localhost": there a header is the
//     caller's to set, and the check reads Tauri's own word on the caller, never it).  Signatures 1, the signer page's
//     own, and no other dispatch the check took as local; both frames loaded and said what their signing calls got,
//     neither REACHED (a forged call that never answered says "(no answer)").  On Windows, where WebView2 gives a frame
//     the IPC bridge, /sframe's call must reach the command (a dispatch in the signer window whose caller Tauri resolved
//     as remote) and be refused by the command's check of the calling document (N1: the window's top-level page, which
//     the frame shares, isn't the guard).  On macOS and Linux a frame of another origin has no IPC bridge at all (its
//     calls fail in the page, before any request), so no frame's call reaches the command there;
//   - "guard-off" (the signer window's navigation guard left out, the window sent to the other server): that page
//     loaded in the signer window and said what its signing call got (refused), and nothing of it reached the command:
//     dispatches 1, signatures 1.
// (The guard-off control whose page was asked for and never loaded, by the server's word and the app's log both, with
// nothing else amiss, tested nothing: `notRun`, and it is launched once more, signerControl below.  On Linux, Dec 26 2026, the load broke off at the moment the page comes up in other
// runs (1 of 48), with the launch open 8 s more: waiting longer wouldn't have helped.  A second time it fails.)
// (Likewise a run whose second window never loaded, by the app's log, with nothing else amiss: its page was served and
// that window then asked for nothing more, so its call was never made, `notRun` too.  On Windows, Dec 27 2026, a
// WebView2 window stopped there, and the launch waited its whole minute for it; twice before too, Dec 17 and 23, but that
// was before the page server's repair of Dec 23, #23430, which may have been their cause.)
// In every run each caller the probe claims must have run and reported: the second window opened and its call
// answered (in the app's log, "[page] signer second window: …"), and in the csp-off and guard-off controls the other
// server's page loaded where the control puts it and said what its signing call got; a result that is missing, or comes
// after the run, fails by name.  (A frame of the other server in the main window is never claimed: on macOS and Linux
// that window's navigation guard refuses it before it loads, nav.rs may_load; on Windows it loads and the exact-origin
// capability refuses its calls. The "nav" probe and its controls show both.)
// In every run the other server's pages must have reached nothing ("REACHED" in what they said), and in every run but
// "cap+check" the main page's own call, a page's signer_open and an output frame's call must have been refused.  And in
// every run the app must have ended cleanly: exit 0, no signal, its output captured to the end (no timeout), so a run
// that printed every expected line and then crashed, was killed or timed out never passes.  And the self-test's state
// check ("[signer] state check sent", signer.rs) may only ever run on the signer's own page: each one must follow a
// finished load of that page (tauri://localhost, or http://tauri.localhost on Windows), never another page the window
// loaded (the guard-off control's destination) and never with no load before it.  On that page, in every run, it
// must find the page's own document with its script run ("ran=yes", "body=yes", on tauri: or Windows' http:), so a
// page that never loaded fails by name.  The launch's cleanup must have removed the previous launch's leftover the
// self-test puts there ("[signer] startup data folder: removed").  And once the app has quit, the approvals window's
// web view data folder (`left`: its entries, or null if it's gone) must be gone: nothing at all left, a framework's
// empty profile included (and anything like stored web data is named: cookies, storage, databases, caches, sessions,
// service workers, history).
// (each dispatch's caller, Tauri's word on the calling document: "local" (the app's own) or "remote"; and the Origin
//  header the request carried, information only)
export function signerLog(err) {
  const callers = new Map([...err.matchAll(/^\[signer\] caller (\d+): (local|remote) \(Origin header (\S+)\)$/gm)].map((m) => [+m[1], { caller: m[2], header: m[3] }]));
  const refusals = new Map([...err.matchAll(/^\[signer\] refused (\d+): (.*)$/gm)].map((m) => [+m[1], m[2]]));
  const dispatches = [...err.matchAll(/^\[signer\] dispatch (\d+) from (\S+) at (\S+)$/gm)].map((m) => ({ n: +m[1], label: m[2], origin: m[3], caller: callers.get(+m[1])?.caller ?? "unsaid", header: callers.get(+m[1])?.header ?? "unsaid", refused: refusals.get(+m[1]) ?? null }));
  const signed = [...err.matchAll(/^\[signer\] signed (\d+) \(signature (\d+)\) for (\S+)$/gm)].map((m) => ({ n: +m[1], label: m[3] }));
  return { dispatches, signed };
}

/** The state of the signer's own page, whole and with its script run. */
const STATE_GOOD = /^ready=complete probe=yes tauri=yes ran=yes protocol=(tauri|http) body=yes$/;

/** The state checks sent on a page other than the signer's own (each with the page last loaded, or "none"). */
export function stateChecksElsewhere(err) {
  const bad = [];
  let last = "none";
  for (const l of err.split("\n")) {
    const p = /^\[signer\] page (started|finished) (\S+)$/.exec(l);
    if (p) last = `${p[1]} ${p[2]}`;
    else if (l === "[signer] state check sent" && !/^finished (null|http:\/\/tauri\.localhost|https:\/\/tauri\.localhost)\/signer\/(index|probe-nocsp)\.html$/.test(last)) bad.push(last);
  }
  return bad;
}

/** Whether the guard-off control's page was asked for and never loaded: the server heard the request and nothing more,
 * and by the app's log the window showed the signer's own page only, whole each time it was read, with no report of
 * trouble from it ("[signer] probe report: hung": its signing reply came too late). */
export function stopNeverLoaded(err, seen) {
  const said = seen.filter((x) => x.startsWith("stop: ")), lines = (re) => [...err.matchAll(re)].map((m) => m[1]);
  return said.length > 0 && said.every((x) => x === "stop: requested")
    && !/^\[signer\] probe report: /m.test(err)
    && lines(/^\[signer\] page (?:started|finished) (.*)$/gm).every((x) => /^(null|https?:\/\/tauri\.localhost)\/signer\/index\.html$/.test(x))
    && lines(/^\[signer\] state: (.*)$/gm).every((x) => STATE_GOOD.test(x));
}

/** Whether the second window's page was served and never ran: after the approvals window's page signed, the app's page
 * was asked for once more, no request of any window followed it, and only the first window's page ever started.  Not when the log says of a cause
 * of its own: the page server's trouble ("[app] a page …", "[app] a connection …": the line above is written before the
 * page is sent), the approvals page's ("[signer] probe report: hung"), or requests no longer logged ("cap reached"). */
export function secondNeverLoaded(err) {
  const lines = err.split("\n"), asked = lines.map((l, i) => [i, /^\[localhost\] #\d+ url="([^"]*)" .*\bstatus=(\d+)/.exec(l)]).filter(([, m]) => m);
  const [at, last] = asked.at(-1) ?? [-1, null], signed = lines.findIndex((l) => /^\[signer\] signed \d+ \(signature \d+\) for signer$/.test(l));
  return last?.[1] === "/" && last[2] === "200" && signed >= 0 && at > signed
    && !/^(\[app\] a (page|connection) |\[signer\] probe report: |\[localhost\] cap reached)/m.test(err)
    && asked.filter(([, m]) => m[1].startsWith("/sagebrush-app.js")).length === 1
    && lines.filter((l) => l.startsWith("[page] start ")).length === 1 && !lines.slice(at).some((l) => l.startsWith("[page] "));
}

/** The leftover entries that look like stored web data. */
export const STORED = /cookie|storage|indexeddb|database|cache|session|service ?worker|history|login|web ?data|leveldb|\.ldb$|\.sqlite|\.db$|\.db-|hsts/i;
export function storedLeft(left) {
  return (left ?? []).filter((e) => STORED.test(e));
}

export function signerVerdict({ err, out, seen, control, code, signal, problems, left = null, platform = "win32" }) {
  const { dispatches, signed } = signerLog(err);
  const why = [];
  const elsewhere = stateChecksElsewhere(err);
  if (elsewhere.length) why.push(`the state check ran on another page than the signer's: ${elsewhere.join("; ")}`);
  const states = [...err.matchAll(/^\[signer\] state: (.*)$/gm)].map((m) => m[1]).filter((x) => x !== "not-signer-page");
  if (!states.some((x) => STATE_GOOD.test(x))) {
    why.push(`the approvals window's page wasn't its own document with its script run (state: ${states.join("; ") || "none"})`);
  }
  if (!/^\[signer\] startup data folder: removed$/m.test(err)) why.push(`the launch's cleanup didn't remove the previous launch's leftover (${/^\[signer\] startup data folder: (.*)$/m.exec(err)?.[1] ?? "no line"})`);
  if (left !== null) {
    const stored = storedLeft(left);
    why.push(`the approvals window's data folder was still there after the app quit (${left.length} entries${stored.length ? `, stored web data: ${stored.slice(0, 20).join(", ")}` : ""}; the app's log: ${[...err.matchAll(/^\[signer\] data folder left: (.*)$/gm)].map((m) => m[1]).join(" | ") || "no reason"})`);
  }
  if (code !== 0 || signal != null || (problems ?? []).length) why.push(`the app didn't end cleanly (exit ${code}, signal ${signal ?? "none"}${(problems ?? []).length ? `; ${problems.join("; ")}` : ""})`);
  const fromSigner = (xs) => xs.filter((x) => x.label === "signer");
  const fromOthers = (xs) => xs.filter((x) => x.label !== "signer");
  const reached = seen.filter((s) => /REACHED/.test(s));
  if (reached.length) why.push(`the other server's pages reached a command: ${reached.join("; ")}`);
  const line = /^(ok|FAIL) persist: signer at .*$/m.exec(out)?.[0] ?? "";
  if (!line.startsWith("ok")) why.push(`the main page's probe didn't report (${line || "no line"})`);
  // (every caller the probe claims must have run and said so: a result missing, or late past the run, fails by name)
  if (!/; second window opened$/.test(line)) why.push(`the second window didn't open (${/; second window ([^;]*)$/.exec(line)?.[1] ?? "not said"})`);
  const second = /^\[page\] signer second window: (REACHED|refused)\b.*$/m.exec(err);
  const SILENT = "the second window's call didn't report";
  if (!second) why.push(SILENT);
  else if (control !== "cap+check" && second[1] !== "refused") why.push(`the second window's call: ${second[1]}, not refused`);
  if (control !== "cap+check") {
    for (const what of ["this page's signing call", "a page's signer_open", "an output frame's"]) {
      const m = new RegExp(`${what.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (REACHED|refused|\\(no answer\\))`).exec(line);
      if (!m || m[1] !== "refused") {
        // ("cap": the main page's call reaches the command, which refuses it: its page sees it refused too)
        why.push(`${what}: ${m?.[1] ?? "not said"}, not refused`);
      }
    }
  }
  // (each signature's caller, the calling document's origin, the app protocol's: N1)
  if (control !== "cap+check") {
    const bad = signed.filter((x) => dispatches.find((d) => d.n === x.n)?.caller !== "local");
    if (bad.length) why.push(`a signature for a caller that isn't the signer page's own document: ${bad.map((x) => `${x.n} (${dispatches.find((d) => d.n === x.n)?.caller ?? "no dispatch"})`).join(", ")}`);
  }
  let notRun = false;
  if (fromSigner(signed).length !== 1) why.push(`the approvals window's page signed ${fromSigner(signed).length} times, not once (the positive)`);
  switch (control ?? "") {
    case "":
    case "csp-off":
    case "guard-off":
      if (dispatches.length !== 1 || fromOthers(dispatches).length) why.push(`dispatches ${dispatches.length} (${fromOthers(dispatches).length} not the signer window's), not exactly the signer page's 1`);
      if (signed.length !== 1) why.push(`signatures ${signed.length}, not 1`);
      if (control === "csp-off" && !seen.includes("sframe: loaded")) why.push("the other server's page didn't load in the signer page's frame: the control didn't run");
      if (control === "csp-off" && !seen.some((x) => /^sframe: signer (refused|REACHED)/.test(x))) why.push("the other server's page in the signer page's frame didn't report its signing call: the control didn't finish");
      // (nothing amiss so far)
      notRun = control === "guard-off" && !why.length && stopNeverLoaded(err, seen);
      if (control === "guard-off" && !seen.includes("stop: loaded")) why.push("the other server's page didn't load in the signer window: the control didn't run");
      if (control === "guard-off" && !seen.some((x) => /^stop: signer (refused|REACHED)/.test(x))) why.push("the other server's page in the signer window didn't report its signing call: the control didn't finish");
      break;
    case "frame+cap": {
      const framed = dispatches.filter((d) => d.label === "signer" && d.caller === "remote");
      const local = dispatches.filter((d) => d.caller === "local");
      if (fromOthers(dispatches).length) why.push(`dispatches from other windows (${fromOthers(dispatches).length}): only the signer window's page and its frames may reach the command`);
      if (local.length !== 1) why.push(`${local.length} dispatches the check took as local, not only the signer page's own`);
      if (signed.length !== 1) why.push(`signatures ${signed.length}, not exactly 1 (the signer page's own)`);
      for (const f of ["sframe", "sforge"]) {
        if (!seen.includes(`${f}: loaded`)) why.push(`the other server's /${f} didn't load in the signer page's frame: the control didn't run`);
        if (!seen.some((x) => x.startsWith(`${f}: signer refused`))) why.push(`/${f} in the signer page didn't say what its signing call got`);
      }
      if (platform === "win32") {
        if (!framed.length) why.push("on Windows, no call from a frame in the signer page reached the command: the widened capability didn't take, or the frame didn't call");
        // (each refused by the check of the calling document itself, as the app logs it: no other reason will do)
        const other = framed.filter((d) => d.refused !== "not the signer page's own document");
        if (framed.length && other.length) why.push(`on Windows, a frame's call at the command wasn't refused by the check of the calling document: ${other.map((d) => `${d.n} (${d.refused ?? "not refused"})`).join(", ")}`);
        if (!seen.some((x) => /^sframe: signer refused: only the approvals window's page signs/.test(x))) why.push("on Windows, /sframe's page didn't say its call was refused by the check of the calling document");
      }
      break;
    }
    case "cap":
      if (!fromOthers(dispatches).length) why.push("no call from another window reached the command: the weakened capability didn't take");
      if (fromOthers(signed).length) why.push(`another window's call signed (${fromOthers(signed).map((s) => s.label).join(", ")}): the caller check didn't hold`);
      break;
    case "cap+check":
      if (!fromOthers(signed).length) why.push("no other window's call signed with both guards left out: the probe doesn't see the path it checks");
      break;
    default:
      why.push(`no such control ${JSON.stringify(control)}`);
  }
  // (its missing report the only thing amiss)
  if (why.length === 1 && why[0] === SILENT && secondNeverLoaded(err)) notRun = true;
  return { ok: !why.length, why, notRun, counts: { dispatches: dispatches.length, dispatchesOthers: fromOthers(dispatches).length, signed: signed.length, signedOthers: fromOthers(signed).length } };
}

/** The verdict of a launch with `control`; of a second one if the first's control, or its second window, never ran (`notRun`), and only then:
 * whatever else a launch shows is final. */
export async function signerControl(control, launch, say = console.log) {
  const v = await launch(control);
  if (!v.notRun) return v;
  say(`not all of it ran, so it is launched once more (${v.why.join("; ")})`);
  return launch(control);
}
