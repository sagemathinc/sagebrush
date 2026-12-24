export const CSS = `body { margin: 0; font: 15px/1.4 system-ui, sans-serif; background: #111; color: #ddd; }
header { padding: 10px 14px; } header h1 { font-size: 17px; margin: 0 0 4px; } header p { margin: 2px 0; color: #aaa; }
button { font: inherit; padding: 5px 12px; margin: 6px 6px 0 0; } code { color: #9cf; }
#status { margin: 6px 0 0; color: #fc6; } #check { white-space: pre-wrap; color: #9c9; margin: 4px 0 0; }
#term { height: calc(100vh - 190px); margin: 0 8px; }
`;

export const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Linux in a tab · DEV</title>
<link rel="stylesheet" href="/linux/app.css"></head>
<body>
<header>
<h1>Linux in a tab · DEV</h1>
<p>Debian running in this tab (unkernel). Its network goes through Sagebrush's relay, to approved package and model hosts only. Sign in on https://dev.sagebrush.space in another tab first.</p>
<p>Try <code>git clone …</code> or <code>pip install …</code>. Your files and what you install are kept in this browser, on this computer, between visits.</p>
<button id="start">Start Linux</button><button id="check-relay">Check the relay</button><button id="erase">Erase my Linux disk</button>
<div id="status"></div><div id="check"></div>
</header>
<div id="term"></div>
<script type="module" src="/linux/app.js"></script>
</body></html>
`;

/** The DEV relay, as the site's /api/relay/token names it (web/cloud/site/src/relay-token.ts RELAY). */
export const RELAY_ORIGIN = "wss://relay-dev.sagebrush.cloud";

// The page owns its framing policy. It never applies to scripts or assets.
export function pageHeaders(ancestors: string): Record<string, string> {
  return {
    "content-security-policy": [
      "default-src 'none'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "worker-src 'self'",
      `connect-src 'self' https://dev.sagebrush.space ${RELAY_ORIGIN}`,
      "img-src 'self' data:",
      "style-src 'self'",
      `frame-ancestors ${ancestors}`,
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; "),
    ...(ancestors === "'none'" ? { "x-frame-options": "DENY" } : {}),
  };
}
