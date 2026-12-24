// DEV only. The guest's disk belongs to the old origin and can only be removed here.
import { CLEANUP } from "./linux-cleanup.gen.ts";

export interface LinuxEnv {
  LINUX_OLD_CLEANUP?: string;
}

const DEST = "https://linux-dev.sagebrush.space/linux/";
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Linux in a tab moved</title></head>
<body>
<h1>Linux in a tab moved</h1>
<p id="notice"></p>
<p id="status">Checking for old guest disks in this browser…</p>
<p><a href="${DEST}">Open Linux in a tab</a></p>
<script type="module" src="/linux/cleanup.js"></script>
</body></html>`;

export function handleLinux(req: Request, env: LinuxEnv): Response | null {
  const path = new URL(req.url).pathname;
  if (path !== "/linux" && !path.startsWith("/linux/")) return null;
  const head = req.method === "HEAD";
  if (!head && req.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  if (env.LINUX_OLD_CLEANUP !== "1" || (path !== "/linux/" && path !== "/linux/cleanup.js")) return Response.redirect(DEST, 301);
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin", "referrer-policy": "no-referrer" };
  if (path === "/linux/cleanup.js") return new Response(head ? null : CLEANUP, { headers: { ...headers, "content-type": "text/javascript; charset=utf-8" } });
  return new Response(head ? null : PAGE, { headers: {
    ...headers, "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  } });
}
