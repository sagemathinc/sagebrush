// S2's real connection to a project's files: session.js's `connect` seam ({host, token: () => string, projectId} -> the
// files service's methods, each answering the service's reply or throwing its refusal, plus close()) over CoCalc's files
// client, connectProjectFiles (contract v1.5, Dec 10 2026: @cocalc/conat conat/files/sagebrush-client.ts, protocol
// "sagebrush-files-v1"). web/cocalc/connect.js swaps to `makeConnect(connectProjectFiles)` once that client is pinned.
//
// session.js owns renewing and retrying (one 30 s deadline over each call, a renew and one retry on TOKEN_EXPIRED or
// PLACEMENT_STALE, a reconnect to the renewed host), so the client is never given onTokenNeeded: with none it retries
// nothing and passes those refusals straight through. Its own per-call deadline is shorter than session.js's
// (timeoutMs, 25 s), so the outer deadline stays in charge.
//
// One client per token. A renew that keeps the host changes the token without a reconnect, so each call checks the
// token first: a new token gets a new client, and the old one is closed only once its calls in flight have settled
// (closing it at once would turn another call's request into UNKNOWN_OUTCOME). close() does the same for the last one;
// after it, calls refuse OFFLINE with sent false. Replies pass through unchanged (session.js maps {ok: false, conflict},
// entries and trashed_as); refusals become plain wire objects {code, message, retry_after_ms, sent} for errors.js.

export const CLIENT_TIMEOUT_MS = 25_000;
const METHODS = ["read", "versions", "writeIfUnchanged", "create", "list", "rename", "trash", "mkdir", "unlink"];

// (a refusal as the wire object errors.js reads; a throw with no code of its own (a bug, a non-FilesError) has no code,
//  which errors.js answers as OFFLINE)
const wire = (e) => ({
  code: e?.code,
  message: typeof e?.message === "string" ? e.message : undefined,
  ...(Number.isFinite(e?.retry_after_ms) ? { retry_after_ms: e.retry_after_ms } : {}),
  ...(typeof e?.sent === "boolean" ? { sent: e.sent } : {}),
});

/** session.js's connect seam over connectProjectFiles (CoCalc's files client, contract v1.5). */
export function makeConnect(connectProjectFiles, { timeoutMs = CLIENT_TIMEOUT_MS } = {}) {
  return function connect({ host, token, projectId }) {
    let closed = false;
    let current = null; // {client, token, inflight, retiring}
    // (closed once nothing is in flight on it: at once if idle, else when its last call settles)
    const retire = (c) => { if (c.inflight === 0) c.client.close(); else c.retiring = true; };
    const clientFor = () => {
      const t = token();
      if (!current || current.token !== t) {
        // (the old client retired once, even when making the new one throws and a later call tries again)
        const old = current;
        current = null;
        if (old) retire(old);
        current = { token: t, inflight: 0, retiring: false,
          client: connectProjectFiles({ connect_url: host.connect_url, project_id: projectId, token: t, timeout_ms: timeoutMs }) };
      }
      return current;
    };
    const c = {
      close() {
        if (closed) return;
        closed = true;
        if (current) retire(current);
        current = null;
      },
    };
    for (const name of METHODS) {
      c[name] = async (...args) => {
        if (closed) throw { code: "OFFLINE", message: "this connection is closed", sent: false };
        const k = clientFor();
        k.inflight++;
        try { return await k.client[name](...args); } catch (e) { throw wire(e); } finally {
          k.inflight--;
          if (k.retiring && k.inflight === 0) k.client.close();
        }
      };
    }
    return c;
  };
}
