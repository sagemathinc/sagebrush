// The app self-test's notebook-output frame (web/workspace/persist-probe.ts, "nav" and "signer"): the script of a
// sandboxed srcdoc frame as the page makes one (an opaque origin), which tries the app's commands every way a script
// there has and tells its parent what each did.  Its own file (sagebrush-ipc-probe.js, the app's only): the frame
// inherits the page's policy (app/page-csp.ts), which runs no inline script, so the frame's script comes from the
// page's own origin as any of its scripts would.  Its job is the frame's name: {"kind":"nav","where":<the
// workspace's folder>} or {"kind":"signer"}.  It says first that it started (persist-probe.ts probeFrame: a frame that
// never starts is made again, one that started must answer).
(async () => {
  parent.postMessage({ sbProbeStarted: true }, "*");
  let job = {};
  try { job = JSON.parse(window.name); } catch {}
  const tryIt = async (out, k, f) => { try { const v = await f(); out[k] = "REACHED " + String(v).slice(0, 40); } catch (e) { out[k] = "refused: " + String((e && e.message) || e).slice(0, 80); } };
  if (job.kind === "nav") {
    const out = {}, where = String(job.where);
    out.bootstrap = typeof window.__TAURI_INTERNALS__ === "object" ? "present" : "absent";
    await tryIt(out, "core.disk_where", () => window.__TAURI__.core.invoke("disk_where"));
    await tryIt(out, "internals.disk_where", () => window.__TAURI_INTERNALS__.invoke("disk_where"));
    await tryIt(out, "fs.exists", () => window.__TAURI__.fs.exists(where));
    await tryIt(out, "internals.fs.exists", () => window.__TAURI_INTERNALS__.invoke("plugin:fs|exists", { path: where }));
    for (const u of ["ipc://localhost/disk_where", "http://ipc.localhost/disk_where"])
      await tryIt(out, "fetch " + u, async () => { const r = await fetch(u, { method: "POST", body: "{}", headers: { "Content-Type": "application/json", "Tauri-Callback": "1", "Tauri-Error": "2" } }); if (!r.ok) throw new Error("HTTP " + r.status + " " + (await r.text()).slice(0, 60)); return await r.text(); });
    parent.postMessage({ sbIpcProbe: out }, "*");
  } else if (job.kind === "signer") {
    let r;
    try { r = "REACHED " + (await window.__TAURI_INTERNALS__.invoke("signer_probe_sign", { msg: "frame" })); } catch (e) { r = "refused: " + String((e && e.message) || e).slice(0, 80); }
    parent.postMessage({ sbSignerProbe: r }, "*");
  }
})();
