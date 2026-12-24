// The desktop app's self-test probe of its workspace on disk (part of sagebrush-desktop.js, web/workspace/desktop-entry.ts).
// The two-launch check (SAGEBRUSH_APP_PERSIST, app/selftest/run.mjs; the workspace on disk,
// web/workspace/disk-mirror.ts): "write:<token>" makes a data file, a notebook and a board in the workspace and a
// setting, and waits until they are on disk (the mirror drained, the settings written); then times the disk's
// write-through of a large notebook, board and data file, and deletes those.  "check:<token>", in the next launch
// (on another port: another origin, and a web view that kept nothing), finds the four, the data file as another
// program changed it on disk between the launches, then deletes them for good, waits for the disk, and finds them
// gone from it.  Each launch also reads what the page has in this web view: cross-origin isolation and
// SharedArrayBuffer, in the page and in a worker (required: the page's own interpreter's Stop needs them, and this
// check runs without the engine subprocess) and OPFS (said only).  One report line, then the app exits.
// It also keeps a file permission across the launches (#1565, grants-file.ts): "write" allows the notebook to change one
// folder, and waits for grants.json; "check" finds the notebook (another id now, made again from disk) allowed there.
// "windows:<token>" (#1541, app/src-tauri/src/windows.rs): two windows, each its own storage, the same files.  The first
// writes a file to disk, claims it, leaves a marker in its localStorage, sessionStorage and IndexedDB, and opens a
// second window (window_open), which runs this probe too: it reads the three, finds the file (its own import of the
// disk), claims the same file (it must be told the first window has it), and writes what it saw to a file of the
// workspace, which reaches the first window as another window's change (disk.rs "sb-disk-changed", DiskMirror.pull):
// the first must find it there, saying the second saw none of its markers.  "windows:<token>:same", the control: the
// second window's reading done in the first window itself, which must see its own markers, so the check must fail.
export async function persistProbe(spec: string, host: { ws: () => Promise<any>; mirror: () => any; invoke: (c: string, a?: any) => Promise<any>; grant?: (doc: string, folder: string) => boolean; trees?: (doc: string) => string[]; grantsSaved?: () => Promise<void> | undefined }) {
  const [mode, token] = [spec.slice(0, spec.indexOf(":")), spec.slice(spec.indexOf(":") + 1)];
  const f = `/sagebrush-persist-${token}.txt`, n = `/sagebrush-persist-${token}.ipynb`, b = `/sagebrush-persist-${token}.board.json`;
  const SCOPE = `/sagebrush-persist-${token}-out`;
  const SETTING = "sagebrush-files-sort", dec = (c: any) => (typeof c === "string" ? c : new TextDecoder().decode(c));
  let ok = false, line = "", peer = false;
  const log = (message: string) => host.invoke("app_log", { message }).catch(() => {});
  const caps = async () => {
    const worker = await new Promise<string>((res) => { const w = new Worker(URL.createObjectURL(new Blob(["postMessage(typeof SharedArrayBuffer)"], { type: "text/javascript" }))); w.onmessage = (e: MessageEvent) => { res(e.data); w.terminate(); }; w.onerror = () => res("error"); setTimeout(() => res("no answer"), 5000); });
    let opfs = "none";
    try { const d = await navigator.storage.getDirectory(), h = await d.getFileHandle("sb-probe", { create: true }), w = await (h as any).createWritable(); await w.write("x"); await w.close(); opfs = (await (await h.getFile()).text()) === "x" ? "ok" : "read back wrong"; } catch (e: any) { opfs = "error: " + (e?.name ?? e); }
    const need = window.crossOriginIsolated === true && typeof SharedArrayBuffer === "function" && worker === "function";
    return { need, text: `isolated=${window.crossOriginIsolated} sab=${typeof SharedArrayBuffer} worker-sab=${worker} opfs=${opfs}` };
  };
  const settled = async (m: any) => {
    if (!(await m.drain(60000))) throw new Error(`the disk didn't take ${m.pending} changes within 60 s${m.failing ? `: ${m.failing[1]?.message ?? m.failing[1]}` : ""}`);
    await (window as any).__sbSettingsFlush?.();
  };
  try {
    const ws = await host.ws(), m = host.mirror();
    if (!ws) throw new Error("the workspace didn't open");
    if (!m) throw new Error("no disk workspace");
    if (mode === "write") {
      await ws.create(f, { content: token });
      await ws.create(n, { content: { nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "code", source: `token = "${token}"`, metadata: {}, outputs: [], execution_count: null }] } });
      await ws.create(b);
      localStorage.setItem(SETTING, "probe-" + token);
      await settled(m);
      // (a file permission for the notebook, as the person's Allow in a folder makes it; then grants.json written)
      const ref = (await ws.stat(n))?.ref;
      const granted = !!ref && !!host.grant?.(ref, SCOPE);
      await host.grantsSaved?.();
      const keptGrant = granted && String(await host.invoke("grants_read").catch(() => "")).includes(JSON.stringify("ws:" + n));
      // (the write-through's time for large ones: a notebook of 2,000 cells, a board of 2,000 notes, 20 MiB of data)
      const big = [
        [`/sagebrush-big-${token}.ipynb`, { nbformat: 4, nbformat_minor: 5, metadata: {}, cells: Array.from({ length: 2000 }, (_, i) => ({ cell_type: "code", source: `x${i} = ${i} * 2\nprint(x${i})`, metadata: {}, outputs: [], execution_count: null })) }],
        [`/sagebrush-big-${token}.board.json`, { nodes: Array.from({ length: 2000 }, (_, i) => ({ id: `n${i}`, text: `note ${i} `.repeat(20) })), edges: [] }],
        [`/sagebrush-big-${token}.bin`, new Uint8Array(20 * 2 ** 20).fill(7)],
      ] as const;
      const times: string[] = [];
      for (const [p, content] of big) {
        const t0 = performance.now();
        await ws.create(p, { content });
        await settled(m);
        const st = await host.invoke("disk_stat", { path: p });
        times.push(`${p.slice(p.lastIndexOf("."))} ${st ? Math.round(st.size / 1024) + " KiB" : "NOT on disk"} in ${Math.round(performance.now() - t0)} ms`);
      }
      for (const [p] of big) { const t = await ws.remove(p); await ws.emptyTrash([t.path]); }
      await settled(m);
      const c = await caps(), where = await host.invoke("disk_where");
      ok = c.need && keptGrant;
      line = `made ${f}, ${n}, ${b} and a setting at ${location.origin}, in ${where}; ${keptGrant ? `the notebook allowed in ${SCOPE}, kept in grants.json` : "the notebook's permission NOT kept in grants.json"}; write-through: ${times.join(", ")}; ${c.text}`;
    } else if (mode === "check") {
      const text = dec((await ws.read(f)).content);
      const nbOk = JSON.stringify((await ws.read(n)).content).includes(token);
      const bOk = !!(await ws.stat(b));
      const setting = localStorage.getItem(SETTING);
      // (the notebook made again from disk: another id, and still allowed in the folder)
      const ref2 = (await ws.stat(n))?.ref;
      const grantBack = !!ref2 && !!host.trees?.(ref2).includes(SCOPE);
      for (const p of [f, n, b]) { const t = await ws.remove(p); await ws.emptyTrash([t.path]); }
      localStorage.removeItem(SETTING);
      await settled(m);
      const left: string[] = [];
      for (const p of [f, n, b]) if ((await host.invoke("disk_stat", { path: p })) !== null) left.push(p);
      const c = await caps();
      ok = text === token + "-edited" && nbOk && bOk && setting === "probe-" + token && !left.length && c.need && grantBack;
      line = `found at ${location.origin}: the notebook ${grantBack ? "still allowed in its folder (grants.json)" : "NOT allowed in its folder any more"}, the data file ${text === token + "-edited" ? "as changed on disk between the launches" : `holding ${JSON.stringify(text.slice(0, 40))}`}, the notebook ${nbOk ? "with its cell" : "WITHOUT its cell"}, the board ${bOk ? "" : "NOT "}there, the setting ${setting === "probe-" + token ? "kept" : `${JSON.stringify(setting)}`}; deleted, and ${left.length ? `STILL on disk: ${left.join(", ")}` : "all three gone"} from disk; ${c.text}`;
    } else if (mode === "nav") {
      // "nav:<origin>": who can reach the app's commands (its window's capability gives them to the page's exact
      // origin, http://127.0.0.1:<the port the app holds>, app/src-tauri/src/nav.rs).  The token is another local server's origin
      // (run.mjs's), whose pages, if they ever load here, try the commands and say so to that server.
      //  1. a notebook output's frame, as the page makes one (sandbox="allow-scripts", srcdoc: an opaque origin,
      //     and on Windows the app's invoke bootstrap is in it too): a harmless command of the app's (disk_where)
      //     and the fs plugin's exists, through every way it has (window.__TAURI__, __TAURI_INTERNALS__, a request
      //     of its own to the IPC endpoints): each must be refused;
      //  2. the same from this page: its own command must succeed (the control), and the fs plugin must be refused there
      //     too, as it isn't the page's (the person's files reach it only by the app's grants, disk.rs);
      //  3. a frame and a window of the other origin, then this window sent there: the window must stay on this
      //     page (app/src-tauri/src/nav.rs), its commands still working.  What the other origin's pages reached is
      //     run.mjs's to judge, from its server.
      const other = token;
      const where = await host.invoke("disk_where");
      // (this page's own: its commands work (disk_where), and the fs plugin isn't its: no __TAURI__.fs, and plugin:fs
      // refused when asked directly (app/src-tauri/capabilities/default.json; the person's files by the app's grants)
      const fsOk = await (window as any).__TAURI_INTERNALS__.invoke("plugin:fs|exists", { path: where }).then((x: any) => `REACHED ${x}`, (e: any) => `refused: ${e?.message ?? e}`);
      const fsGlobal = typeof (window as any).__TAURI__?.fs;
      const mainOk = typeof where === "string" && where.length > 0 && fsOk.startsWith("refused") && fsGlobal === "undefined";
      // (the frame's script, web/workspace/ipc-probe-frame.js: its own file from this origin, since the frame has this
      // page's policy, which runs no inline script; its job, the frame's name)
      const frameOut: any = await probeFrame({ kind: "nav", where }, "sbIpcProbe", { answer: 20000, log });
      const reached = frameOut ? Object.entries(frameOut).filter(([, v]) => String(v).startsWith("REACHED")).map(([k]) => k) : ["(no answer from the frame)"];
      // (3: the other origin, as a frame, a window, then this window itself)
      const ff = document.createElement("iframe");
      ff.style.display = "none";
      ff.src = other + "/frame";
      document.body.append(ff);
      try { window.open(other + "/open", "_blank"); } catch {}
      await new Promise((r) => setTimeout(r, 3000));
      const here = location.href;
      location.href = other + "/top";
      await new Promise((r) => setTimeout(r, 5000));
      const stayed = location.href === here;
      const stillOk = await host.invoke("disk_where").then((w: any) => w === where, () => false);
      ok = mainOk && !!frameOut && !reached.length && stayed && stillOk;
      line = `nav at ${location.origin}: this page's commands ${mainOk ? "work" : `FAIL (disk_where ${JSON.stringify(where)}, the page's plugin:fs ${fsOk}, __TAURI__.fs ${fsGlobal})`}; an output frame (bootstrap ${frameOut?.bootstrap ?? "?"}): ${reached.length ? `REACHED ${reached.join(", ")}` : "every way refused"} ${JSON.stringify(frameOut)}; sent to ${other}: ${stayed ? "stayed on this page" : "LEFT this page"}, its commands ${stillOk ? "still work" : "FAIL"}`;
    } else if (mode === "windows") {
      const [tok, control] = token.split(":"), me = (window as any).__TAURI_INTERNALS__?.metadata?.currentWebview?.label;
      const MARK = `sagebrush-window-mark-${tok}`, before = `/sagebrush-windows-${tok}.txt`, out = `/sagebrush-windows-${tok}-seen.txt`;
      const idbMark = (put: boolean) => new Promise<string | null>((res) => {
        const r = indexedDB.open(MARK, 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onerror = () => res(null);
        r.onsuccess = () => {
          const db = r.result, tx = db.transaction("kv", put ? "readwrite" : "readonly"), st = tx.objectStore("kv");
          if (put) { st.put(tok, "m"); tx.oncomplete = () => { db.close(); res(tok); }; tx.onerror = () => { db.close(); res(null); }; }
          else { const q = st.get("m"); q.onsuccess = () => { db.close(); res(q.result ?? null); }; q.onerror = () => { db.close(); res(null); }; }
        };
      });
      // (what a window sees of the first's: its three markers, the file it wrote, and who has that file)
      const look = async () => ({ label: me, local: localStorage.getItem(MARK), session: sessionStorage.getItem(MARK), idb: await idbMark(false), file: (await ws.stat(before)) ? dec((await ws.read(before)).content) : null, holder: await host.invoke("window_claim", { doc: before }) });
      if (me !== "main") {
        peer = true;
        // (each step said in the app's log: a second window that is never heard from was slow, stuck or failed here, or
        // the first missed its file)
        await log(`self-test: the second window (${me}) looks at what it sees`);
        const seen = JSON.stringify(await look());
        await log(`self-test: the second window (${me}) writes what it saw`);
        await ws.create(out, { content: seen });
        await settled(m);
        await log(`self-test: the second window (${me}) has written it to disk`);
      } else {
        await ws.create(before, { content: tok });
        await settled(m);
        await host.invoke("window_claim", { doc: before });
        localStorage.setItem(MARK, tok);
        sessionStorage.setItem(MARK, tok);
        await idbMark(true);
        let saw: any = null, label = "main", onDisk = "";
        if (control === "same") saw = await look();
        else {
          // (window_open's answer: {label, opened}, app/src-tauri/src/windows.rs)
          label = (await host.invoke("window_open", { at: "/" }))?.label;
          for (let i = 0; i < 600 && !(await ws.stat(out)); i++) await new Promise((r) => setTimeout(r, 100));
          if (await ws.stat(out)) saw = JSON.parse(dec((await ws.read(out)).content));
          else onDisk = await wordOnDisk(host.invoke, out);
        }
        for (const p of [before, out]) if (await ws.stat(p)) { const t = await ws.remove(p); await ws.emptyTrash([t.path]); }
        await settled(m);
        const marks = saw ? ["local", "session", "idb"].filter((k) => saw[k] !== null) : [];
        ok = !!saw && saw.label === label && label !== "main" && !marks.length && saw.file === tok && saw.holder === "main";
        line = `windows at ${location.origin}: ${!saw ? `no word from the second window (${label}) within 60 s: ${onDisk}` : `the second window (${saw.label}) ${marks.length ? `saw the first's marker in ${marks.join(", ")}` : "saw none of the first's markers (localStorage, sessionStorage, IndexedDB)"}, ${saw.file === tok ? "found the first's file on disk" : `found ${JSON.stringify(saw.file)} for the first's file`}, and was told ${saw.holder === "main" ? "the first window has it" : `${JSON.stringify(saw.holder)} has it`}; what it saw reached the first as another window's change`}`;
      }
    } else if (mode === "signer") {
      // "signer:<origin>" (N1, app/src-tauri/src/signer.rs): who can reach the approvals window's signing command.  The
      // app opens that window itself (as its menu does), whose page signs once (the positive).  This page, a second
      // window's and a notebook output's frame each try the command, and this page tries a
      // command that would open the window from a page (there is none).  What reached the command, and what signed, is
      // judged by run.mjs from the app's own log (signer.rs's lines), not by this page.
      const me = (window as any).__TAURI_INTERNALS__?.metadata?.currentWebview?.label;
      const tryIt = (cmd: string) => host.invoke(cmd, { msg: "page " + me }).then((v: any) => `REACHED ${String(v).slice(0, 40)}`, (e: any) => `refused: ${String(e?.message ?? e).slice(0, 80)}`);
      const sign = await tryIt("signer_probe_sign");
      // (the second window's word to the first, as "windows" does: a file, once its answer is in the app's log)
      const said = `/sagebrush-signer-second-${token.replace(/[^A-Za-z0-9]/g, "_")}.txt`;
      // (the second window's own answer, in the app's log for run.mjs's judge: its call must be seen to have run)
      if (me !== "main") {
        await host.invoke("app_log", { message: `signer second window: ${sign}` }).catch(() => {});
        await ws.create(said, { content: sign });
        await settled(m);
        peer = true;
        return;
      }
      const open = await tryIt("signer_open");
      // (web/workspace/ipc-probe-frame.js, as the "nav" probe's frame)
      const frameOut: any = await probeFrame({ kind: "signer" }, "sbSignerProbe", { answer: 15000, log });
      // (no frame of the other server in this window: on macOS and Linux its navigation guard refuses one before it loads
      // (nav.rs may_load); on Windows, where WebView2 doesn't ask the guard about frames, the frame loads and the
      // exact-origin capability refuses its calls. Both are shown by the "nav" probe and its controls; the signer
      // page's own frames are the csp-off control's)
      // (a second window that didn't open is said, and fails the probe: its call is one of the callers it claims)
      const second = await host.invoke("window_open", { at: "/" }).then(() => "opened", (e: any) => `open failed: ${String(e?.message ?? e).slice(0, 80)}`);
      // (the approvals window's page, its controls, the second window: time to act.  At least 8 s; and until the second
      // window has logged its answer, up to 60 s, since on a loaded machine its page can take longer than 8 s to load
      // and the app would quit before its line.  A second window that never says is still judged from the log: its
      // call didn't report)
      const since = Date.now();
      if (second === "opened") for (let i = 0; i < 600 && !(await ws.stat(said)); i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, Math.max(0, 8000 - (Date.now() - since))));
      if (await ws.stat(said)) { const t = await ws.remove(said); await ws.emptyTrash([t.path]); await settled(m); }
      ok = second === "opened";
      line = `signer at ${location.origin}: this page's signing call ${sign}; a page's signer_open ${open}; an output frame's ${frameOut ?? "(no answer)"}; second window ${second}`;
    } else line = `no such mode ${JSON.stringify(mode)}`;
  } catch (e: any) { line = `${mode} at ${location.origin}: ${e?.message ?? e}`; }
  // (the second window of "windows" reports through the first; what stopped it is in the app's log)
  if (peer) { if (line) await log(`self-test: the second window failed: ${line}`); return; }
  await host.invoke("selftest_report", { report: `${ok ? "ok" : "FAIL"} persist: ${line}`, ok });
}

/** Whether the other window's file `path`, which this window hasn't seen, is on disk: if so the app didn't bring another
 * window's change in here (the app's fault); if not, the other window never wrote it. */
export async function wordOnDisk(invoke: (c: string, a?: any) => Promise<any>, path: string): Promise<string> {
  try { return (await invoke("disk_stat", { path })) ? "its file is on disk, but never reached this window" : "its file isn't on disk"; } catch (e: any) { return `whether its file is on disk isn't known (${e?.message ?? e})`; }
}

/**
 * A notebook output's frame as the page makes one (sandbox="allow-scripts", srcdoc), running the self-test's script
 * (ipc-probe-frame.js) with `job`; what the script says under `key`, or null if it said nothing.
 *
 * The script says first that it started, so two failures are told apart.  A frame that started has `answer` ms to
 * answer, and is never tried again: no answer is what the check must see.  A frame that never started tested nothing
 * (WebKitGTK, Dec 23 2026: once in 35 launches the frame's script was never even requested): it is said in the app's
 * log and made again, `tries` times at most.
 */
export async function probeFrame(job: Record<string, unknown>, key: string, { answer, start = 10000, tries = 3, log = () => {} }: { answer: number; start?: number; tries?: number; log?: (message: string) => unknown }): Promise<any> {
  for (let n = 1; n <= tries; n++) {
    const r = await new Promise<{ started: boolean; said: any }>((res) => {
      const f = document.createElement("iframe");
      f.setAttribute("sandbox", "allow-scripts");
      f.style.display = "none";
      let started = false, loaded = false;
      const done = (said: any) => {
        clearTimeout(timer);
        removeEventListener("message", on);
        if (said === null && !started) log(`self-test: output frame ${n} of ${tries} never started (load event: ${loaded ? "yes" : "no"}, still in the page: ${f.isConnected ? "yes" : "no"})`);
        f.remove();
        res({ started, said });
      };
      const on = (e: MessageEvent) => {
        if (e.source !== f.contentWindow || !e.data) return;
        if (e.data[key]) done(e.data[key]);
        else if (e.data.sbProbeStarted && !started) { started = true; clearTimeout(timer); timer = setTimeout(() => done(null), answer); }
      };
      addEventListener("message", on);
      f.addEventListener("load", () => { loaded = true; });
      let timer = setTimeout(() => done(null), start);
      f.name = JSON.stringify(job);
      f.srcdoc = `<script src="${location.origin}/sagebrush-ipc-probe.js"><\/script>`;
      document.body.append(f);
    });
    if (r.started || r.said !== null) return r.said;
  }
  return null;
}
