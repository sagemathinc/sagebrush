// The /linux/ page's script (./dev.ts serves it at /linux/app.js, from ./linux-client.gen.ts: after editing this file, run
// `node web/cloud/linux/gen-linux-client.mjs`). "Start Linux": get a relay token and asset cookie,
// check the browser (JSPI), boot Debian (unkernel, in a worker) with the relay as its network, and connect its
// console to a terminal (xterm). Its disk is the SDK's persistent data disk (in IndexedDB: the home and every change to the
// root file system, /data/distros/debian/), for one tab at a time. "Erase my Linux disk": forget it. "Check the relay": the token, and that the relay accepts it and refuses it changed.
// Neither ever shows the token.
const A = "/linux/assets/";
const SDK = A + "unkernel-0.2.0-261123-8f039c5/web.mjs";
const XTERM_CSS = A + "xterm-6.0.0/xterm.css";
const XTERM = A + "xterm-6.0.0/xterm.mjs";
const DEBIAN = new URL(A + "debian-13.7-08e8344aae97.erofs", location.href).href;
const $ = (id) => document.getElementById(id);
// The relay cannot reach the image's CLI installer. Put the notices first on PATH.
const NOTICES = `for t in claude codex; do printf '#!/bin/sh\\n# Sagebrush /linux/ (DEV): Claude and Codex in this tab come later.\\necho "%s is not available in this tab yet (Claude and Codex in the tab are coming). For now, use it on your own computer." >&2\\nexit 127\\n' "$t" > /usr/local/bin/$t && chmod 755 /usr/local/bin/$t; done`;
const say = (s) => { $("status").textContent = s; };

let refreshing = false;
async function relayToken() {
  const r = await fetch("https://dev.sagebrush.space/api/relay/token", { method: "POST", credentials: "include" });
  if (r.status === 401) throw new Error("Sign in on https://dev.sagebrush.space in another tab, then try again.");
  if (r.status === 403) throw new Error("This account may not use the relay. Sign in on https://dev.sagebrush.space in another tab with a verified, eligible address.");
  if (!r.ok) throw new Error(`The relay token: HTTP ${r.status}.`);
  const { pass, ...token } = await r.json();
  const session = await fetch("/linux/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pass }) });
  if (!session.ok) throw new Error(`Linux session: HTTP ${session.status}.`);
  // Range reads continue after boot. Leave the open relay connection alone.
  if (!refreshing) {
    refreshing = true;
    setInterval(() => relayToken().catch((err) => say(err.message)), 5 * 60 * 1000);
  }
  return token;
}

function terminalStyles() {
  return new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = XTERM_CSS;
    css.onload = resolve;
    css.onerror = () => reject(new Error("Couldn’t load the terminal stylesheet."));
    document.head.append(css);
  });
}
// (the disk: one tab at a time holds it, by a Web Lock kept for the page's life, asked for once (locks aren't reentrant);
//  another tab gets a copy in memory)
const DISK_LOCK = "sagebrush-linux-disk";
let held;
function holdDisk() {
  return (held ??= new Promise((resolve) => {
    navigator.locks.request(DISK_LOCK, { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      return lock ? new Promise(() => {}) : undefined;
    });
  }));
}
let started = false;
// (Start and Erase never overlap: whichever runs takes `busy` at once, and holds it through the kernel's start or the
//  disk's reset; both buttons are disabled meanwhile)
let busy = false;
const setBusy = (b) => { busy = b; $("start").disabled = b || started; $("erase").disabled = b; };

const relayUrl = (t, token = t.token) => t.relay + "?t=" + encodeURIComponent(token);

// (whether the relay opens a Wisp connection with this token: its first message is CONTINUE, 0x03)
function probe(url) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const done = (v) => { try { ws.close(); } catch {} resolve(v); };
    ws.onmessage = (e) => done(new Uint8Array(e.data)[0] === 3 ? "accepted" : "other");
    ws.onerror = () => done("refused");
    setTimeout(() => done("timeout"), 10000);
  });
}

$("check-relay").addEventListener("click", async () => {
  $("check-relay").disabled = true;
  const out = {};
  try {
    const t = await relayToken();
    out.mint = 200;
    out.expiresInS = t.expires - Math.floor(Date.now() / 1000);
    out.relay = await probe(relayUrl(t));
    const [a, e, s] = t.token.split(".");
    out.forgedSignature = await probe(relayUrl(t, `${a}.${e}.${s.slice(0, -2)}${s.endsWith("AA") ? "BB" : "AA"}`));
    out.forgedExpiry = await probe(relayUrl(t, `${a}.${Number(e) + 60}.${s}`));
    out.forgedAccount = await probe(relayUrl(t, `x${a.slice(1)}.${e}.${s}`));
  } catch (err) {
    out.error = err?.message ?? String(err);
  }
  $("check").textContent = JSON.stringify(out);
  $("check-relay").disabled = false;
});

// (the terminal's size in characters, from the box it fills and one character's size)
function fit(term) {
  const probeEl = document.createElement("span");
  probeEl.style.cssText = "position:absolute;visibility:hidden;font:14px monospace";
  probeEl.textContent = "W".repeat(10);
  document.body.append(probeEl);
  const w = probeEl.getBoundingClientRect().width / 10, h = probeEl.getBoundingClientRect().height;
  probeEl.remove();
  const box = $("term").getBoundingClientRect();
  term.resize(Math.max(20, Math.floor((box.width - 4) / w)), Math.max(5, Math.floor(box.height / h)));
}

$("start").addEventListener("click", async () => {
  if (busy || started) return;
  setBusy(true);
  try {
    say("Getting a relay token…");
    const t = await relayToken();
    say("Checking this browser…");
    const uk = await import(SDK);
    const support = await uk.checkSupport();
    if (!support.ok) throw new Error(`This browser can't run Linux in a tab: ${support.problems.join("; ")}. It needs JSPI: Chrome or Edge 137 or later, Firefox 153 or later, Safari 27 or later.`);
    await terminalStyles();
    const { Terminal } = await import(XTERM);
    const term = new Terminal({ cursorBlink: true, fontSize: 14, fontFamily: "monospace", scrollback: 5000 });
    term.open($("term"));
    // Ported from CoCalc packages/frontend/frame-editors/terminal-editor/connected-terminal.ts (SageMath, Inc.; relicensed by the copyright owner, Nov 7 2026)
    // (initKeyHandler, lines 1975-1989 @a06a9ef1, as Sagebrush's terminals have it: Ctrl+C (Cmd+C) with text selected is
    //  the browser's copy, not an interrupt; with nothing selected it is ^C as always; Ctrl+V (Cmd+V) is always the
    //  browser's paste, which xterm takes from the paste event, never a ^V. false: xterm leaves the key to the browser)
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && term.hasSelection()) return false;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") return false;
      return true;
    });
    fit(term);
    say("Starting Linux…");
    const t0 = performance.now();
    started = true;
    const mine = await holdDisk();
    // (ask the browser not to evict it under storage pressure; a refusal changes nothing else)
    navigator.storage?.persist?.().catch(() => {});
    let vm;
    try {
      vm = await uk.createKernel({
        worker: true,
        distro: DEBIAN,
        memoryMiB: 2048,
        gpu: false, // (no virtio-gpu device and no GL renderer: the page loads no virgl code)
        gl: false,
        disks: [{ kind: "data", template: "bundled", mode: mine ? "persistent" : "snapshot" }],
        net: { kind: "net", backend: { kind: "wisp", servers: [relayUrl(t)] } },
      });
    } catch (err) {
      started = false;
      if (/DataDiskFormatError|saved data disk is/.test(`${err?.name} ${err?.message}`)) throw new Error("Your saved Linux disk is from another version of this page. Reload, then press “Erase my Linux disk” to start again with an empty one.");
      throw err;
    }
    // (the guest flushes its file systems every second; this sends what it flushed to IndexedDB: often, and when the tab is hidden or closed)
    const save = () => vm.sync({ timeout: 10000 }).catch(() => {});
    setInterval(save, 15000);
    addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(); });
    addEventListener("pagehide", save);
    await vm.exec("sh", ["-c", NOTICES], { user: "root" }).catch(() => {});
    const reader = vm.output.getReader();
    (async () => { for (;;) { const { value, done } = await reader.read(); if (done) break; term.write(value); } })();
    term.onData((d) => vm.write(d));
    term.onResize(({ cols, rows }) => vm.resize(cols, rows));
    vm.resize(term.cols, term.rows);
    addEventListener("resize", () => fit(term));
    say(`Running (started in ${((performance.now() - t0) / 1000).toFixed(1)} s). ${mine ? "Your files are kept in this browser." : "Another tab has your Linux disk open: what you change in this tab isn't kept."} The network ends after 15 minutes without traffic, or after 6 hours; reload to reconnect.`);
    vm.exited.then((x) => say(`Linux stopped${x?.code !== undefined ? ` (${x.code})` : ""}. Reload to start again.`));
    term.focus();
  } catch (err) {
    say(err?.message ?? String(err));
  } finally {
    setBusy(false);
  }
});

$("erase").addEventListener("click", async () => {
  if (busy) return;
  if (started) return say("Reload this page first (without starting Linux), then erase the disk.");
  if (!confirm("Erase your Linux disk? Your files and everything you installed in this browser are deleted. This can't be undone.")) return;
  if (busy || started) return;
  setBusy(true);
  try {
    if (!(await holdDisk())) return say("Another tab has your Linux disk open: close it first.");
    if (started) return say("Reload this page first (without starting Linux), then erase the disk.");
    await relayToken();
    const uk = await import(SDK);
    await uk.resetDataDisk();
    say("Your Linux disk is erased. The next start begins with an empty one.");
  } catch (err) {
    say(`Couldn't erase the disk: ${err?.message ?? err}`);
  } finally {
    setBusy(false);
  }
});
