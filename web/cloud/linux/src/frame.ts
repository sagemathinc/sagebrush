// /linux/frame: Claude and Codex in the Agents page run here, on the Linux origin, in a frame the app page holds (launch
// gate O1, #16718: no unkernel guest on the app origin). Its script is ./frame-client.js (served at /linux/frame.js).
// The one origin that may frame it and talk to it is APP_ORIGIN, the Worker's setting: exact, never a pattern. Without
// a valid one the frame isn't served at all.

/** The app origin from the Worker's setting, or null if it isn't exactly an origin (https, or http on loopback). */
export function appOrigin(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let u: URL;
  try { u = new URL(v); } catch { return null; }
  // (exactly an origin, its host plain letters, digits, dots and hyphens: no wildcard, path, user or second origin)
  if (u.origin !== v || !/^[a-z0-9.-]+$/.test(u.hostname)) return null;
  if (u.protocol === "https:") return v;
  return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost") ? v : null;
}

/** The relay's origin from the Worker's setting, or null if it isn't exactly an origin (wss, or ws on loopback). */
export function relayOrigin(v: unknown): string | null {
  const m = typeof v === "string" ? /^(ws|wss)(:\/\/.*)$/.exec(v) : null;
  return m && appOrigin(`${m[1] === "wss" ? "https" : "http"}${m[2]}`) ? v as string : null;
}

export const FRAME_CSS = `html, body { margin: 0; height: 100%; background: var(--bg, #0e1116); color: var(--ink, #e6edf3); font: 13px system-ui, sans-serif; }
body { display: flex; flex-direction: column; overflow: hidden; }
#head { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #161b22; }
#head b { flex: none; } #head .sp { flex: 1; }
#head button { font: inherit; background: #30363d; color: #e6edf3; border: 0; border-radius: 6px; padding: 3px 10px; cursor: pointer; }
#status { padding: 6px 12px 8px; background: #161b22; color: #c9d1d9; }
.bar { height: 6px; background: #30363d; border-radius: 3px; overflow: hidden; margin-top: 6px; }
.bar i { display: block; height: 100%; width: 0; background: #2f81f7; transition: width .4s; }
#net { padding: 0 12px 8px; background: #161b22; color: #8b949e; font-size: 12px; }
#term { flex: 1; min-height: 0; padding: 4px; }
/* (in the page's own terminal panel: that has the head, and says how it's going; here, only what needs reading) */
body.dressed #head, body.dressed #net, body.dressed #status { display: none; }
body.dressed.says #status { display: block; flex: none; max-height: 40%; overflow: auto; background: none; color: inherit; padding: 8px 10px 2px; font-size: 14px; line-height: 1.4; }
body.dressed #term { padding: 6px 4px 6px 10px; }
#keys { flex: none; display: flex; align-items: center; gap: 4px; min-height: 34px; padding: 3px 6px; overflow-x: auto; border-top: 1px solid color-mix(in srgb, var(--ink, #e6edf3) 20%, transparent); }
#keys button { flex: 0 0 auto; min-width: 34px; padding: 4px 6px; font: inherit; color: inherit; background: none; border: 0; border-radius: 6px; }
#keys [hidden] { display: none; }
button.main, a.main { font-weight: 600; color: #fff; background: #1f6feb; border: 0; border-radius: 8px; }
#keys button.main { padding: 4px 12px; color: #fff; background: #1f6feb; border-radius: 8px; }
/* (16px: under that an iPhone zooms the page in as the field is tapped) */
#keys textarea, #signin textarea { flex: 1; min-width: 0; box-sizing: border-box; height: 34px; padding: 5px 8px; font: 16px/20px system-ui, sans-serif; color: inherit; background: none; border: 2px solid #1f6feb; border-radius: 8px; resize: none; }
/* (over the terminal, which keeps its size behind it) */
#signin { position: absolute; inset: 0; z-index: 2; overflow: auto; display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; font: 16px/1.4 system-ui, sans-serif; background: var(--bg, #0e1116); color: var(--ink, #e6edf3); }
body:not(.dressed) #signin { top: 44px; }
#signin p { margin: 0; }
#signin [hidden] { display: none; }
#signin .away { font-size: 14px; } #signin code { user-select: all; -webkit-user-select: all; overflow-wrap: anywhere; } #signin .away button { min-height: 0; }
#signin > * { flex: none; }
#signin a.main, #signin button.main { min-height: 48px; box-sizing: border-box; padding: 12px; text-align: center; text-decoration: none; font-size: 16px; }
#signin a[aria-disabled="true"], #signin textarea:disabled { opacity: .45; }
#signin textarea { flex: none; height: 48px; padding: 12px 10px; }
#signin button:not(.main) { align-self: flex-start; min-height: 40px; padding: 0; font: inherit; font-size: 14px; color: inherit; background: none; border: 0; text-decoration: underline; }
`;

const attr = (s: string) => s.replace(/[&"<>]/g, "");
export const framePage = (app: string, relay: string, { byQuery = false, installs = false } = {}) => `<!doctype html>
<html lang="en" data-app="${attr(app)}" data-relay="${attr(relay)}"${byQuery ? ' data-relay-by="query"' : ""}${installs ? ' data-relay-installs="yes"' : ""}><head><meta charset="utf-8">
<title>Linux in this tab · Sagebrush</title>
<link rel="stylesheet" href="/linux/frame.css"></head>
<body>
<div id="head"><b>Linux in this tab</b><span class="sp"></span><button id="hide" type="button" title="Hide the terminal (>_ shows it again)">Hide</button></div>
<div id="status"><span id="say">Waiting for the Agents page…</span><div class="bar" hidden><i id="bar"></i></div></div>
<div id="net"></div>
<div id="term"></div>
<script type="module" src="/linux/frame.js"></script>
</body></html>
`;

/**
 * The frame's own headers: framed by the app origin only; scripts from here; workers from here and the SDK's own blob
 * workers (unkernel makes its CPU and device workers from blob: URLs); fetches to here, the app origin (the relay token)
 * and the relay; styles from here and inline (xterm writes its own <style> elements); CORP same-site, so the app page,
 * itself cross-origin isolated (COEP require-corp), may embed it.
 */
export function frameHeaders(app: string, relay: string): Record<string, string> {
  return {
    "content-security-policy": [
      "default-src 'none'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "worker-src 'self' blob:",
      `connect-src 'self' ${app} ${relay}`,
      "img-src 'self' data:",
      "style-src 'self' 'unsafe-inline'",
      `frame-ancestors ${app}`,
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; "),
    "cross-origin-resource-policy": "same-site",
  };
}
