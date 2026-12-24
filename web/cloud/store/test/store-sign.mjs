// A small SigV4 signer for sb-store's tests, written from the AWS spec with node:crypto (independent of the store's
// own verifier in web/cloud/store/auth.ts).
import { createHash, createHmac } from "node:crypto";

export const sha = (b) => createHash("sha256").update(b).digest("hex");
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/**
 * Sign a request with `cred` ({accessKeyId, secretAccessKey, sessionToken?}). `url` is absolute. Options: headers,
 * body (string), payload (x-amz-content-sha256, default the body's hash), at (ms), host (to sign for another Host),
 * sendUrl (send to another URL than signed). Returns [url, init] for fetch or new Request.
 */
export function signRequest(cred, method, url, { headers = {}, body, payload, at = Date.now(), host, sendUrl } = {}) {
  const u = new URL(url);
  const amz = new Date(at).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const h = { host: host ?? u.host, "x-amz-date": amz, "x-amz-content-sha256": payload ?? sha(body ?? ""), ...headers };
  if (cred.sessionToken) h["x-amz-security-token"] = cred.sessionToken;
  const lc = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const names = Object.keys(lc).sort();
  const q = [...u.searchParams].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] + "=" + a[1] < b[0] + "=" + b[1] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
  const creq = [method, u.pathname, q, names.map((n) => `${n}:${lc[n].trim()}\n`).join(""), names.join(";"), lc["x-amz-content-sha256"]].join("\n");
  const scope = `${amz.slice(0, 8)}/auto/s3/aws4_request`;
  const sts = ["AWS4-HMAC-SHA256", amz, scope, sha(creq)].join("\n");
  let k = createHmac("sha256", "AWS4" + cred.secretAccessKey).update(amz.slice(0, 8)).digest();
  for (const p of ["auto", "s3", "aws4_request"]) k = createHmac("sha256", k).update(p).digest();
  const sig = createHmac("sha256", k).update(sts).digest("hex");
  const { host: _h, ...send } = lc;
  return [sendUrl ?? url, {
    method, body,
    headers: { ...send, ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}), authorization: `AWS4-HMAC-SHA256 Credential=${cred.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${sig}` },
  }];
}

/** The owner's HMAC (the owner key's 32 bytes as the key), base64url. */
export const ownerSig = (ownerKey, msg) => createHmac("sha256", Buffer.from(ownerKey, "base64url")).update(msg).digest("base64url");
