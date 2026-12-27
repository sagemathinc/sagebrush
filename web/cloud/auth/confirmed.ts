// The page a confirming window ends on: a sign-in started by /auth/login?reauth=1&popup=<id> (web/auth-client/request.ts
// opens it) answers its callback with this page, in place of a redirect.  It says on a same-origin BroadcastChannel that
// the dialog <id>'s window is done, and closes itself.  <id> comes from the signed sign-in state alone, never from this
// page's own URL; the message names no account and carries nothing else, since the page that hears it asks the server.

/** A dialog's id: 128 random bits, base64url (request.ts newId). */
export const POPUP_ID = /^[A-Za-z0-9_-]{22}$/;
export const FRESH_CHANNEL = "sb-fresh-auth";

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));

/** The page, its script allowed by its own hash. `headers` are the callback's (its cookies). */
export async function confirmedPage(id: string, headers: Headers): Promise<Response> {
  if (!POPUP_ID.test(id)) throw new Error("not a dialog's id");
  // (the code and state are spent; they leave the address bar and the window's history all the same)
  const js = `history.replaceState(null,"","/auth/callback");const c=new BroadcastChannel("${FRESH_CHANNEL}");c.postMessage({type:"${FRESH_CHANNEL}",id:"${id}",ok:true});c.close();window.close();`;
  const hash = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(js)));
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("content-security-policy", `default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  headers.set("x-content-type-options", "nosniff");
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Confirmed</title></head><body><p>Thanks, it's confirmed. You can close this window and go back to Sagebrush.</p><script>${js}</script></body></html>`, { status: 200, headers });
}
