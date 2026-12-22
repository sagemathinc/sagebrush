// Deleting a cloud volume's objects (plans/cloud-drive-interfaces.md §6, A4).  Only the server deletes, only what it
// listed itself, only under v/<vid>/ and up/<vid>/, by name, in batches of S3 DeleteObjects.  Each batch is signed with
// its own one-minute credential that can do nothing but delete under those two prefixes (r2-auth.mjs), so a mistake
// here can't reach another volume: R2 refuses it too.
//
// An answer is never believed: R2 may say 200 and keep an object, or report some keys in <Error>.  What is deleted is
// what a later listing no longer shows (R2 lists are strongly consistent).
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
 * leaves a volume whose HEAD still says what it was).  At most `batches` batches a call.  Resolves to
 * - `{ done: true }`: a listing after the last delete shows nothing under either prefix;
 * - `{ done: false, stuck: false }`: more to do, call again;
 * - `{ done: false, stuck: true }`: a batch was sent and a key of it is still listed (try later; nothing is claimed).
 * `list` is the bucket binding's; `send` one deleteBatch.
 * @param {string} vid
 * @param {(o: { prefix: string, limit: number }) => Promise<{ objects: { key: string }[] }>} list
 * @param {(keys: string[]) => Promise<unknown>} send
 * @param {number} [batches]
 * @returns {Promise<{ done: true } | { done: false, stuck: boolean }>}
 */
export async function deleteVolume(vid, list, send, batches = 20) {
  const head = `v/${vid}/HEAD`;
  /** @type {Set<string>} */
  let last = new Set();
  for (let n = 0; ; n++) {
    let page = (await list({ prefix: `up/${vid}/`, limit: DELETE_BATCH })).objects.map((o) => o.key);
    if (page.length === 0) {
      page = (await list({ prefix: `v/${vid}/`, limit: DELETE_BATCH })).objects.map((o) => o.key);
      if (page.length > 1) page = page.filter((k) => k !== head);
    }
    if (page.length === 0) return { done: true };
    if (page.some((k) => last.has(k))) return { done: false, stuck: true };
    if (n >= batches) return { done: false, stuck: false };
    await send(page);
    last = new Set(page);
  }
}
