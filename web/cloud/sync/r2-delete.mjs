// Deleting a cloud volume's objects (plans/cloud-drive-interfaces.md §6, A4).  Only the server deletes, only what it
// listed itself, only under v/<vid>/ and up/<vid>/, by name, in batches of S3 DeleteObjects.  Each batch is signed with
// its own one-minute credential that can do nothing but delete under those two prefixes (r2-auth.mjs), so a mistake
// here can't reach another volume: R2 refuses it too.
//
// An answer is never believed: R2 may say 200 and keep an object, or report some keys in <Error>.  What is deleted is
// what a later listing no longer shows (R2 lists are strongly consistent).
//
// This is for whole volumes.  Pruning a live one (A1) must also refuse a batch that names anything a kept snapshot still
// references (§6); that check belongs with the prune, which knows them, and isn't here.
import { amzDateOf, authorization, deleteCredential, hex, r2Host, sha256 } from "./r2-auth.mjs";

/** keys in one DeleteObjects at most (S3's limit) */
export const DELETE_BATCH = 1000;

const xml = (s) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * One DeleteObjects of `keys`, all of them volume `vid`'s (a RangeError otherwise, before anything is sent).  Resolves
 * to R2's HTTP status; whether the objects went is the caller's next listing to say.
 */
export async function deleteBatch(c, vid, keys, { fetch: send = fetch, now = Date.now(), md5 = (b) => crypto.subtle.digest("MD5", b) } = {}) {
  if (keys.length < 1 || keys.length > DELETE_BATCH) throw new RangeError("a batch is 1 to 1000 keys");
  const cred = await deleteCredential(c, vid, now); // (checks vid)
  for (const k of keys) if (!k.startsWith(`v/${vid}/`) && !k.startsWith(`up/${vid}/`)) throw new RangeError("a key outside the volume");
  const body = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?><Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Quiet>true</Quiet>${keys.map((k) => `<Object><Key>${xml(k)}</Key></Object>`).join("")}</Delete>`);
  const payloadHash = hex(await sha256(body)), amzDate = amzDateOf(now), host = r2Host(c), path = `/${c.bucket}`;
  const headers = {
    "content-md5": btoa(String.fromCharCode(...new Uint8Array(await md5(body)))),
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    "x-amz-security-token": cred.session_token,
  };
  const auth = await authorization({ method: "POST", path, query: "delete=", headers, payloadHash, region: "auto", amzDate, keyId: cred.access_key_id, secret: cred.secret_access_key });
  const { host: _, ...sent } = headers;
  const r = await send(`https://${host}${path}?delete=`, { method: "POST", headers: { ...sent, authorization: auth, "content-type": "application/xml" }, body });
  await r.body?.cancel();
  return r.status;
}

/**
 * Delete everything volume `vid` has: its staging, then its objects, and its HEAD last of all (so a delete cut short
 * leaves a volume whose HEAD still says what it was); an upload that lands meanwhile goes after them.  At most `batches` batches
 * a call.  Resolves to
 * - `{ done: true }`: listings after the last delete show nothing under either prefix, staging's the last of them (an
 *   upload can land there; only a commit writes under v/, and none runs beside a delete);
 * - `{ done: false, stuck: false }`: more to do, call again;
 * - `{ done: false, stuck: true, status }`: the batch just sent, and a key of it is still listed (R2 answered `status`: a
 *   403 is a credential it no longer takes; a 200, an object it kept).  Nothing is claimed; try later.
 * `list` is the bucket binding's; `send` one deleteBatch.
 * @param {string} vid
 * @param {(o: { prefix: string, limit: number, cursor?: string }) => Promise<{ objects: { key: string }[], truncated: boolean, cursor?: string }>} list
 * @param {(keys: string[]) => Promise<number>} send
 * @param {number} [batches]
 * @returns {Promise<{ done: true } | { done: false, stuck: false } | { done: false, stuck: true, status: number }>}
 */
export async function deleteVolume(vid, list, send, batches = 20) {
  const head = `v/${vid}/HEAD`;
  // (a page may hold fewer keys than its limit, even none, and not be the last: only `truncated` says)
  const next = async (prefix) => {
    let sawHead = false;
    for (let cursor; ; ) {
      const page = await list({ prefix, limit: DELETE_BATCH, cursor });
      const keys = page.objects.map((o) => o.key).filter((k) => k !== head || !(sawHead = true));
      if (keys.length) return keys;
      if (!page.truncated) return sawHead ? [head] : [];
      cursor = page.cursor;
    }
  };
  const up = `up/${vid}/`, own = `v/${vid}/`;
  // (each batch is checked at once, by listing its own prefix again before anything else: an upload that lands meanwhile
  // can't hide a batch that failed)
  let from = up, status = 0;
  /** @type {Set<string>} */
  let last = new Set();
  for (let n = 0; ; n++) {
    let keys = await next(from);
    if (keys.length === 0 && from === up) keys = await next((from = own));
    if (keys.length === 0) keys = await next((from = up)); // (the last listing is staging's: an upload can land there)
    if (keys.length === 0) return { done: true };
    if (keys.some((k) => last.has(k))) return { done: false, stuck: true, status };
    if (n >= batches) return { done: false, stuck: false };
    status = await send(keys);
    last = new Set(keys);
  }
}
